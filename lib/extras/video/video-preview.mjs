#!/usr/bin/env node
// Render a 3x3 contact sheet from nine snapshots of a canvas animation.
//
// Job keys (JSON via --job FILE / --job - / piped stdin, or loose --flags):
//   html, out, width (1920), height (1080), duration (12, clamped 1..90)
//
// The nine moments are evenly spaced across the clip, with the last one placed
// just before the loop restarts. Frames land next to the sheet in
// ``<out minus .jpg>.frames/00.jpg .. 08.jpg``. Success prints one JSON line:
//   {ok, path, framesDir, frames, width, height, size}
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { launchChromium, openCanvas, seekAndPaint, settleBrowser } from './browser-kit.mjs'
import { locateFfmpeg } from './ffmpeg-util.mjs'
import { readJob } from './job-io.mjs'

const SHOTS = 9
const SHEET_COLS = 3
const SHEET_ROWS = 3

function settingsFrom(job) {
  const numeric = (value, fallback) => Number(value) || fallback
  const duration = Math.min(Math.max(numeric(job.duration, 12), 1), 90)
  return {
    html: job.html,
    out: job.out,
    width: numeric(job.width, 1920),
    height: numeric(job.height, 1080),
    duration,
  }
}

/** Use ffmpeg to pack 9 JPEGs into a 3x3 grid at 640x360 per cell. */
function tileSheet(binary, sourcePattern, destination) {
  return new Promise((resolve) => {
    const argv = [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-framerate', '1', '-i', sourcePattern,
      '-vf', `scale=640:360,tile=${SHEET_COLS}x${SHEET_ROWS}`,
      '-frames:v', '1', destination,
    ]
    const child = spawn(binary, argv, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
    let diagnostic = ''
    child.stderr.on('data', (part) => { diagnostic = (diagnostic + part).slice(-4000) })
    child.once('error', (error) => {
      console.error(`video-preview: cannot start ffmpeg: ${error.message}`)
      resolve(127)
    })
    child.once('close', (status) => {
      if (status !== 0) console.error(diagnostic.slice(-500))
      resolve(status ?? 1)
    })
  })
}

async function makeSheet(settings) {
  const frameDir = settings.out.replace(/\.jpg$/i, '') + '.frames'
  await fs.rm(frameDir, { recursive: true, force: true })
  await fs.mkdir(frameDir, { recursive: true })

  const browser = await launchChromium({ width: settings.width, height: settings.height })
  try {
    const tab = await openCanvas(browser, settings.html, { width: settings.width, height: settings.height })
    const canSeek = await tab.evaluate(() => typeof window.__seek === 'function').catch(() => false)
    const livePause = Math.min(300, (settings.duration * 1000) / SHOTS)

    for (let shot = 0; shot < SHOTS; shot += 1) {
      if (canSeek) {
        await seekAndPaint(tab, settings.duration * (shot / (SHOTS - 1)) * 0.999)
      } else {
        await new Promise((wake) => setTimeout(wake, livePause))
      }
      const jpeg = await tab.screenshot({ type: 'jpeg', quality: 90, captureBeyondViewport: false })
      await fs.writeFile(path.join(frameDir, `${String(shot).padStart(2, '0')}.jpg`), jpeg)
    }
  } finally {
    await settleBrowser(browser)
  }

  const binary = await locateFfmpeg()
  const status = await tileSheet(binary, path.join(frameDir, '%02d.jpg'), settings.out)
  if (status !== 0) throw new Error(`contact sheet failed (ffmpeg exit ${status})`)

  const info = await fs.stat(settings.out)
  return {
    ok: true,
    path: settings.out,
    framesDir: frameDir,
    frames: SHOTS,
    width: 1920,
    height: 1080,
    size: info.size,
  }
}

async function main() {
  let settings
  try {
    const job = await readJob(process.argv.slice(2))
    if (!job.html || !job.out) {
      process.exitCode = 2
      return
    }
    settings = settingsFrom(job)
    await fs.mkdir(path.dirname(settings.out), { recursive: true })
    console.log(JSON.stringify(await makeSheet(settings)))
  } catch (error) {
    console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }))
    process.exitCode = 1
  }
}

await main()
