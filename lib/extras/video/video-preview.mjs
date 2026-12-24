#!/usr/bin/env node
/**
 * video-preview.mjs — capture nine evenly spaced moments from a self-contained
 * HTML canvas animation and tile them into one 3x3 JPEG contact sheet.
 *
 * Usage:
 *   node video-preview.mjs --html <index.html> --out <sheet.jpg> \
 *     [--width 1920] [--height 1080] [--duration 12]
 *
 * The last stdout line is always one JSON object:
 *   { ok, path, framesDir, frames: 9, width, height, size }
 * On failure a single { ok: false, error } object is written to stderr and
 * the process exits non-zero.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import puppeteer from 'puppeteer-core'

const GRID_COLUMNS = 3
const GRID_ROWS = 3
const SHOTS = GRID_COLUMNS * GRID_ROWS
const TILE_FILTER = 'scale=640:360'
const DEFAULT_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const DEFAULT_FFMPEG = '/opt/homebrew/bin/ffmpeg'

const CHROME_FLAGS = [
  '--no-sandbox',
  '--enable-unsafe-swiftshader',
  '--allow-file-access-from-files',
  '--hide-scrollbars',
  '--disable-extensions',
  '--no-first-run',
]

/** Parse `--name value` command-line switches into an object. */
function parseSwitches(tokens) {
  const map = {}
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (!token.startsWith('--')) continue
    if (index + 1 >= tokens.length) break
    map[token.slice(2)] = tokens[index + 1]
    index += 1
  }
  return map
}

/** Clamp a numeric switch into [low, high], falling back to `fallback`. */
function boundedNumber(raw, fallback, low, high) {
  const parsed = Number(raw)
  const value = Number.isFinite(parsed) && parsed !== 0 ? parsed : fallback
  return Math.min(Math.max(value, low), high)
}

/** Resolve the frame timestamp for slot `index`, stopping just short of the end. */
function timestampFor(index, duration) {
  const fraction = index / (SHOTS - 1)
  return duration * fraction * 0.999
}

/** Ask the page to jump to `t` seconds and wait for two animation frames. */
async function seekPage(page, seconds) {
  await page.evaluate(async (target) => {
    window.__seek(target)
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  }, seconds)
}

/** Run ffmpeg with argv, resolve with its numeric exit code. */
function runTool(binary, argv) {
  return new Promise((resolve) => {
    const child = spawn(binary, argv, { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', (chunk) => { stderr += String(chunk) })
    child.on('error', () => resolve({ code: 127, stderr }))
    child.on('close', (code) => {
      if (code !== 0) console.error(stderr.slice(-500))
      resolve({ code, stderr })
    })
  })
}

async function captureSheet(settings, browserHolder) {
  const { html, out, width, height, duration } = settings
  const frameDir = out.replace(/\.jpg$/i, '') + '.frames'
  await fs.rm(frameDir, { recursive: true, force: true })
  await fs.mkdir(frameDir, { recursive: true })

  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || DEFAULT_CHROME,
    headless: true,
    args: [...CHROME_FLAGS, `--window-size=${width},${height}`],
  })
  browserHolder.current = browser

  const page = await browser.newPage()
  await page.setViewport({ width, height, deviceScaleFactor: 1 })
  await page.goto('file://' + path.resolve(html), { waitUntil: 'load', timeout: 20000 })
  await page.waitForFunction(() => Boolean(document.querySelector('canvas')), { timeout: 8000 })
  await page.evaluate(async () => {
    if (document.fonts?.ready) await document.fonts.ready
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  }).catch(() => {})

  const canSeek = await page
    .evaluate(() => typeof window.__seek === 'function')
    .catch(() => false)

  for (let shot = 0; shot < SHOTS; shot += 1) {
    const at = timestampFor(shot, duration)
    if (canSeek) {
      await seekPage(page, at)
    } else {
      // Live animations have no seek hook: give each slot a little wall-clock time.
      await new Promise((done) => setTimeout(done, Math.min(300, (duration * 1000) / 9)))
    }
    const jpeg = await page.screenshot({ type: 'jpeg', quality: 90, captureBeyondViewport: false })
    await fs.writeFile(path.join(frameDir, `${String(shot).padStart(2, '0')}.jpg`), jpeg)
  }

  const binary = process.env.FFMPEG_BIN || DEFAULT_FFMPEG
  const { code } = await runTool(binary, [
    '-y',
    '-framerate', '1',
    '-i', path.join(frameDir, '%02d.jpg'),
    '-vf', `${TILE_FILTER},tile=${GRID_COLUMNS}x${GRID_ROWS}`,
    '-frames:v', '1',
    out,
  ])
  if (code !== 0) throw new Error('contact sheet failed')

  const stats = await fs.stat(out)
  return { ok: true, path: out, framesDir: frameDir, frames: SHOTS, width: 1920, height: 1080, size: stats.size }
}

async function main() {
  const switches = parseSwitches(process.argv.slice(2))
  const html = switches.html
  const out = switches.out
  if (!html || !out) process.exit(2)

  const settings = {
    html,
    out,
    width: Number(switches.width) || 1920,
    height: Number(switches.height) || 1080,
    duration: boundedNumber(switches.duration, 12, 1, 90),
  }

  const browserHolder = { current: null }
  try {
    await fs.mkdir(path.dirname(out), { recursive: true })
    const report = await captureSheet(settings, browserHolder)
    console.log(JSON.stringify(report))
  } catch (error) {
    console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }))
    process.exitCode = 1
  } finally {
    if (browserHolder.current) await browserHolder.current.close().catch(() => {})
  }
}

await main()
