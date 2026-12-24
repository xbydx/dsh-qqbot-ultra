#!/usr/bin/env node
// video-render.mjs — turn a self-contained HTML animation into an MP4.
//
// Frame-accurate route (preferred): the page defines window.__seek(t); a
// headless canvas is stepped through N = round(duration * fps) frames, each
// saved as JPEG, then ffmpeg assembles H.264 High@4.1 (CRF 18) + AAC.
//
// Live route (no __seek): the canvas is recorded in-page with MediaRecorder
// into WebM, then ffmpeg transcodes it to H.264 Main@4.0 (CRF 20).
//
// Job (flags or --job FILE, see job-io.mjs):
//   html, out, width=1920, height=1080, duration=12 (1..60),
//   fps=30 (15..60), quality=95 (60..100), audio=<optional track>
//
// The final stdout line is a JSON report:
//   {ok, path, framesDir, mode, frames, fps, duration, width, height, size, fonts, qc}
// Failures print a JSON error on stderr and exit 1 (exit 2 = incomplete job).
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchChromium, openCanvas, seekAndPaint, settleBrowser } from './browser-kit.mjs'
import { locateFfmpeg, runFfmpeg } from './ffmpeg-util.mjs'
import { readJob } from './job-io.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SILENCE = 'anullsrc=channel_layout=stereo:sample_rate=48000'
const PROGRESS_INTERVAL = 60

function normalize(job) {
  const num = (raw, fallback, lo, hi) => Math.min(Math.max(Number(raw) || fallback, lo), hi)
  return {
    html: job.html,
    out: job.out,
    audio: job.audio || '',
    width: Number(job.width) || 1920,
    height: Number(job.height) || 1080,
    duration: num(job.duration, 12, 1, 60),
    fps: num(job.fps, 30, 15, 60),
    quality: num(job.quality, 95, 60, 100),
  }
}

/** Contact-sheet QC through the sibling python script (QQBOT_VIDEO_QC overrides). */
async function auditFrames(framesDir, fps) {
  const script = process.env.QQBOT_VIDEO_QC || path.join(HERE, 'video-qc.py')
  const python = process.env.QQBOT_PYTHON || process.env.SKILL_PYTHON || 'python3'
  return new Promise((resolve) => {
    execFile(python, [script, framesDir, String(fps)], {
      timeout: 60000, maxBuffer: 1024 * 1024, windowsHide: true,
    }, (failure, stdout) => {
      if (failure) return resolve({ ok: false, error: failure.message })
      try {
        resolve(JSON.parse(String(stdout).trim()))
      } catch {
        resolve(null)
      }
    })
  })
}

/** Decode the finished file end-to-end; a broken MP4 fails here rather than downstream. */
async function confirmPlayable(binary, file) {
  const check = await runFfmpeg(binary, ['-v', 'error', '-i', file, '-f', 'null', '-'], 120000)
  if (check.code !== 0) throw new Error(`MP4 解码校验失败: ${check.log.slice(-400)}`)
}

/** Audio input selection shared by both routes: an external track or silence. */
function audioInputs(audio) {
  return audio ? ['-i', audio] : ['-f', 'lavfi', '-i', SILENCE]
}

/* --------------------------- frame-accurate route -------------------------- */

async function captureFrames(tab, settings, framesDir) {
  const count = Math.max(1, Math.round(settings.duration * settings.fps))
  const startedAt = Date.now()
  for (let index = 0; index < count; index += 1) {
    await seekAndPaint(tab, index / settings.fps)
    const jpeg = await tab.screenshot({ type: 'jpeg', quality: settings.quality, captureBeyondViewport: false })
    await fs.writeFile(path.join(framesDir, `${String(index).padStart(5, '0')}.jpg`), jpeg)
    const due = index % PROGRESS_INTERVAL === 0 || index === count - 1
    if (due) {
      const spent = (Date.now() - startedAt) / 1000
      const left = (spent / (index + 1)) * (count - index - 1)
      process.stderr.write(`\r帧 ${index + 1}/${count}  ${spent.toFixed(1)}s  预计剩余 ${left.toFixed(0)}s   `)
    }
  }
  process.stderr.write('\n')
  return count
}

function frameEncodeArgs(settings, framesDir) {
  return [
    '-y', '-framerate', String(settings.fps), '-i', path.join(framesDir, '%05d.jpg'),
    ...audioInputs(settings.audio),
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18',
    '-profile:v', 'high', '-level', '4.1', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart', '-g', '60',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
    '-shortest', settings.out,
  ]
}

async function renderBySeek(tab, browser, settings, binary) {
  const framesDir = settings.out.replace(/\.mp4$/i, '') + '.frames'
  await fs.rm(framesDir, { recursive: true, force: true })
  await fs.mkdir(framesDir, { recursive: true })
  const frames = await captureFrames(tab, settings, framesDir)

  const encoded = await runFfmpeg(binary, frameEncodeArgs(settings, framesDir), 240000)
  if (encoded.code !== 0) throw new Error(`ffmpeg 编码失败: ${encoded.log.slice(-500)}`)
  await confirmPlayable(binary, settings.out)

  const info = await fs.stat(settings.out)
  const qc = await auditFrames(framesDir, settings.fps)
  const fonts = await readFontProbe(tab)
  await settleBrowser(browser)
  return {
    ok: true, path: settings.out, framesDir, mode: 'frames', frames,
    fps: settings.fps, duration: settings.duration, width: settings.width,
    height: settings.height, size: info.size, fonts, qc,
  }
}

async function readFontProbe(tab) {
  return tab.evaluate(() => ({
    pingfang: document.fonts?.check('20px "PingFang SC"') ?? null,
    songti: document.fonts?.check('20px "Songti SC"') ?? null,
  })).catch(() => null)
}

/* ------------------------------- live route -------------------------------- */

/** Record the canvas in-page until `duration` (+ grace) has elapsed. */
function recordCanvas(tab, duration, fps) {
  return tab.evaluate(async (limits) => {
    const canvas = document.querySelector('canvas')
    if (!canvas) throw new Error('canvas not found')
    const stream = canvas.captureStream(limits.fps)
    const encodings = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
    const mimeType = encodings.find((type) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) || ''
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 10_000_000 } : undefined)
    const parts = []
    let halted = false
    recorder.ondataavailable = (event) => { if (event.data && event.data.size) parts.push(event.data) }
    recorder.onstop = () => { halted = true }
    recorder.start(200)
    await new Promise((wake) => setTimeout(wake, limits.duration * 1000 + 700))
    recorder.stop()
    while (!halted) await new Promise((wake) => setTimeout(wake, 100))
    const blob = new Blob(parts, { type: recorder.mimeType || 'video/webm' })
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let latin = ''
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      latin += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
    }
    return { b64: btoa(latin), size: bytes.length, canvas: [canvas.width, canvas.height] }
  }, { duration, fps })
}

function liveEncodeArgs(settings, webm) {
  return [
    '-y', '-i', webm, ...audioInputs(settings.audio),
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20',
    '-pix_fmt', 'yuv420p', '-profile:v', 'main', '-level', '4.0',
    '-r', '30', '-vsync', 'cfr', '-g', '60',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2',
    '-movflags', '+faststart', '-video_track_timescale', '90000',
    '-shortest', settings.out,
  ]
}

async function renderByRecording(tab, browser, settings, binary) {
  const shot = await recordCanvas(tab, settings.duration, settings.fps)
  const webm = settings.out.replace(/\.mp4$/i, '') + '.webm'
  await fs.writeFile(webm, Buffer.from(shot.b64, 'base64'))
  await settleBrowser(browser)

  const encoded = await runFfmpeg(binary, liveEncodeArgs(settings, webm), 180000)
  if (encoded.code !== 0) {
    return { ok: true, path: webm, fallback: 'ffmpeg-failed', code: encoded.code }
  }
  await confirmPlayable(binary, settings.out)
  const info = await fs.stat(settings.out)
  return {
    ok: true, path: settings.out, webm, mode: 'mediarecorder', fps: settings.fps,
    duration: settings.duration, width: shot.canvas?.[0] || settings.width,
    height: shot.canvas?.[1] || settings.height, size: info.size,
  }
}

/* ---------------------------------- main ----------------------------------- */

async function run() {
  let settings
  try {
    const job = await readJob(process.argv.slice(2))
    if (!job.html || !job.out) {
      console.error(JSON.stringify({ ok: false, error: 'html and out are required' }))
      return 2
    }
    settings = normalize(job)
  } catch (error) {
    console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }))
    return 1
  }

  let browser
  try {
    await fs.mkdir(path.dirname(settings.out), { recursive: true })
    browser = await launchChromium(settings)
    const tab = await openCanvas(browser, settings.html, settings)
    const seekable = await tab.evaluate(() => typeof window.__seek === 'function').catch(() => false)
    const binary = await locateFfmpeg()
    const report = seekable
      ? await renderBySeek(tab, browser, settings, binary)
      : await renderByRecording(tab, browser, settings, binary)
    console.log(JSON.stringify(report))
    return 0
  } catch (error) {
    console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }))
    return 1
  } finally {
    await settleBrowser(browser)
  }
}

process.exitCode = await run()
