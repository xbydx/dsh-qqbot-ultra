#!/usr/bin/env node
/**
 * video-render.mjs — turn a self-contained HTML canvas animation into an
 * H.264/AAC MP4 with headless Chrome and ffmpeg.
 *
 * Two capture strategies are supported:
 *   frames        The page exposes window.__seek(t). Every frame is rendered
 *                 deterministically and screenshotted as JPEG, then encoded
 *                 with libx264 (High@4.1, CRF 18, yuv420p, faststart).
 *   mediarecorder The page has no seek hook. Its canvas stream is recorded in
 *                 real time via MediaRecorder (WebM), then transcoded.
 *
 * Usage:
 *   node video-render.mjs --html <index.html> --out <out.mp4> \
 *     [--width 1920] [--height 1080] [--duration 12] [--fps 30] \
 *     [--quality 95] [--audio <track>]
 *
 * Environment: CHROME_PATH, FFMPEG_BIN, QQBOT_PYTHON (or SKILL_PYTHON),
 * QQBOT_VIDEO_QC (defaults to the video-qc.py beside this script).
 *
 * The last stdout line is one JSON result:
 *   { ok, path, framesDir?, mode, frames?, fps, duration, width, height, size, ... }
 */
import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const SILENT_INPUT = ['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000']
const FONT_PROBES = {
  pingfang: '20px "PingFang SC"',
  songti: '20px "Songti SC"',
}

/* ------------------------------------------------------------------ */
/* CLI                                                                 */
/* ------------------------------------------------------------------ */

/** Collect `--flag value` pairs. A flag without a following value is kept as undefined. */
function collectArgs(tokens) {
  const collected = {}
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (token.startsWith('--')) {
      collected[token.slice(2)] = tokens[index + 1]
      index += 1
    }
  }
  return collected
}

/** Number in [low, high] or the fallback when absent/zero/NaN. */
function within(raw, fallback, low, high) {
  return Math.max(low, Math.min(Number(raw) || fallback, high))
}

const switches = collectArgs(process.argv.slice(2))
const htmlPath = switches.html
const outPath = switches.out
const width = Number(switches.width) || 1920
const height = Number(switches.height) || 1080
const duration = within(switches.duration, 12, 1, 60)
const audioPath = switches.audio || ''
const fps = within(switches.fps, 30, 15, 60)
const jpegQuality = within(switches.quality, 95, 60, 100)

if (!htmlPath || !outPath) {
  console.error(JSON.stringify({ ok: false, error: 'html and out are required' }))
  process.exit(2)
}

/* ------------------------------------------------------------------ */
/* External tools                                                      */
/* ------------------------------------------------------------------ */

/** Pick an ffmpeg binary: env override, Homebrew on macOS, npm bundle, PATH. */
async function resolveFfmpeg() {
  if (process.env.FFMPEG_BIN) return process.env.FFMPEG_BIN
  const homebrew = '/opt/homebrew/bin/ffmpeg'
  try {
    await fs.access(homebrew)
    return homebrew
  } catch {
    // keep looking
  }
  try {
    const installer = await import('@ffmpeg-installer/ffmpeg')
    return installer.default?.path || 'ffmpeg'
  } catch {
    return 'ffmpeg'
  }
}

/** Spawn ffmpeg and resolve with { code, stderr }; kills it after timeoutMs. */
function invokeFfmpeg(binary, argv, timeoutMs) {
  return new Promise((resolve) => {
    const proc = spawn(binary, ['-hide_banner', '-nostats', ...argv], { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    const timer = setTimeout(() => { try { proc.kill('SIGKILL') } catch { /* already gone */ } }, timeoutMs)
    proc.stderr.on('data', (chunk) => { stderr += String(chunk) })
    proc.on('error', () => { clearTimeout(timer); resolve({ code: 127, stderr }) })
    proc.on('close', (code) => { clearTimeout(timer); resolve({ code, stderr }) })
  })
}

/** Decode the finished file end-to-end; a non-zero exit means the MP4 is broken. */
async function assertDecodable(binary, file) {
  const check = await invokeFfmpeg(binary, ['-v', 'error', '-i', file, '-f', 'null', '-'], 120000)
  if (check.code !== 0) throw new Error(`MP4 解码校验失败: ${check.stderr.slice(-400)}`)
}

/** Run video-qc.py over the captured frames; any failure degrades to null. */
async function inspectFrames(binary, framesDir, frameRate) {
  if (!framesDir) return null
  const python = process.env.QQBOT_PYTHON || process.env.SKILL_PYTHON || 'python3'
  const script = process.env.QQBOT_VIDEO_QC || path.join(HERE, 'video-qc.py')
  return new Promise((resolve) => {
    execFile(python, [script, framesDir, String(frameRate)], { timeout: 60000, maxBuffer: 1024 * 1024 }, (err, stdout) => {
      if (err) {
        resolve({ ok: false, error: err.message })
        return
      }
      try {
        resolve(JSON.parse(String(stdout).trim()))
      } catch {
        resolve(null)
      }
    })
  })
}

/* ------------------------------------------------------------------ */
/* Browser session                                                     */
/* ------------------------------------------------------------------ */

const ffmpegBinary = await resolveFfmpeg()
const browserSession = { current: null }

/** Best-effort teardown: close politely, then hard-kill the child after 3 s. */
async function shutdownBrowser() {
  const instance = browserSession.current
  if (!instance) return
  browserSession.current = null
  try {
    const child = instance.process?.()
    await Promise.race([
      instance.close().catch(() => {}),
      new Promise((done) => setTimeout(done, 3000)),
    ])
    try { child?.kill('SIGKILL') } catch { /* already exited */ }
  } catch {
    // teardown is best-effort
  }
}

const CHROME_SWITCHES = [
  '--no-sandbox',
  '--enable-unsafe-swiftshader',
  '--allow-file-access-from-files',
  '--autoplay-policy=no-user-gesture-required',
  '--hide-scrollbars',
  '--disable-extensions',
  '--no-first-run',
  '--disable-dev-shm-usage',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--force-device-scale-factor=1',
  `--window-size=${width},${height}`,
]

/** Open the HTML file, wait for a canvas to exist, and let fonts settle. */
async function openAnimation(browser) {
  const page = await browser.newPage()
  await page.setViewport({ width, height, deviceScaleFactor: 1 })
  await page.goto('file://' + path.resolve(htmlPath), { waitUntil: 'load', timeout: 20000 })
  await page.waitForFunction(() => Boolean(document.querySelector('canvas')), { timeout: 8000 })
  await page.evaluate(async () => {
    if (document.fonts?.ready) await document.fonts.ready
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  }).catch(() => {})
  return page
}

/* ------------------------------------------------------------------ */
/* Capture strategies                                                  */
/* ------------------------------------------------------------------ */

/**
 * Deterministic path: screenshot `round(duration * fps)` frames by calling
 * window.__seek(t) with t = i / fps, then encode the JPEG sequence.
 */
async function captureFrames(browser, page, probe) {
  const framesDir = outPath.replace(/\.mp4$/i, '') + '.frames'
  await fs.rm(framesDir, { recursive: true, force: true })
  await fs.mkdir(framesDir, { recursive: true })

  const total = Math.max(1, Math.round(duration * fps))
  const started = Date.now()
  for (let index = 0; index < total; index += 1) {
    const seconds = index / fps
    await page.evaluate(async (target) => {
      window.__seek(target)
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    }, seconds)
    const jpeg = await page.screenshot({ type: 'jpeg', quality: jpegQuality, captureBeyondViewport: false })
    await fs.writeFile(path.join(framesDir, `${String(index).padStart(5, '0')}.jpg`), jpeg)

    if (index % 60 === 0 || index === total - 1) {
      const elapsed = (Date.now() - started) / 1000
      const remaining = (elapsed / (index + 1)) * (total - index - 1)
      process.stderr.write(`\r帧 ${index + 1}/${total}  ${elapsed.toFixed(1)}s  预计剩余 ${remaining.toFixed(0)}s   `)
    }
  }
  process.stderr.write('\n')

  const encodeArgs = ['-y', '-framerate', String(fps), '-i', path.join(framesDir, '%05d.jpg')]
  if (audioPath) encodeArgs.push('-i', audioPath)
  else encodeArgs.push(...SILENT_INPUT)
  encodeArgs.push(
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18',
    '-profile:v', 'high', '-level', '4.1', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart', '-g', '60',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
    '-shortest', outPath,
  )
  const encoded = await invokeFfmpeg(ffmpegBinary, encodeArgs, 240000)
  if (encoded.code !== 0) throw new Error(`ffmpeg 编码失败: ${encoded.stderr.slice(-500)}`)

  await assertDecodable(ffmpegBinary, outPath)
  const stats = await fs.stat(outPath)
  const qc = await inspectFrames(ffmpegBinary, framesDir, fps)
  return {
    ok: true,
    path: outPath,
    framesDir,
    mode: 'frames',
    frames: total,
    fps,
    duration,
    width,
    height,
    size: stats.size,
    fonts: probe.fonts,
    qc,
  }
}

/**
 * Real-time path for third-party pages that only animate on their own:
 * record the canvas stream with MediaRecorder, save the WebM, then transcode.
 * Returns { result } on success or { ffmpegFailed, webm, code } when the
 * transcode fails (the WebM is still a usable artifact).
 */
async function captureStream(page) {
  const recording = await page.evaluate(async ({ seconds, frameRate }) => {
    const canvas = document.querySelector('canvas')
    if (!canvas) throw new Error('canvas not found')
    const stream = canvas.captureStream(frameRate)
    const mimeCandidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
    const mimeType = mimeCandidates.find(
      (candidate) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(candidate),
    ) || ''
    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 10_000_000 })
      : new MediaRecorder(stream)
    const parts = []
    let stopped = false
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size) parts.push(event.data)
    }
    recorder.onstop = () => { stopped = true }
    recorder.start(200)
    await new Promise((done) => setTimeout(done, seconds * 1000 + 700))
    recorder.stop()
    while (!stopped) await new Promise((done) => setTimeout(done, 100))
    const blob = new Blob(parts, { type: recorder.mimeType || 'video/webm' })
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let binary = ''
    const chunkSize = 0x8000
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
    }
    return {
      b64: btoa(binary),
      size: bytes.length,
      mime: recorder.mimeType || 'video/webm',
      canvas: [canvas.width, canvas.height],
    }
  }, { seconds: duration, frameRate: fps })

  const webmPath = outPath.replace(/\.mp4$/i, '') + '.webm'
  await fs.writeFile(webmPath, Buffer.from(recording.b64, 'base64'))

  const encodeArgs = ['-y', '-i', webmPath]
  if (audioPath) encodeArgs.push('-i', audioPath)
  else encodeArgs.push(...SILENT_INPUT)
  encodeArgs.push(
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20',
    '-pix_fmt', 'yuv420p', '-profile:v', 'main', '-level', '4.0',
    '-r', '30', '-vsync', 'cfr', '-g', '60',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2',
    '-movflags', '+faststart', '-video_track_timescale', '90000',
    '-shortest', outPath,
  )
  const encoded = await invokeFfmpeg(ffmpegBinary, encodeArgs, 180000)
  if (encoded.code !== 0) {
    return { ffmpegFailed: true, webm: webmPath, code: encoded.code }
  }

  await assertDecodable(ffmpegBinary, outPath)
  const stats = await fs.stat(outPath)
  return {
    result: {
      ok: true,
      path: outPath,
      webm: webmPath,
      mode: 'mediarecorder',
      fps,
      duration,
      width: recording.canvas?.[0] || width,
      height: recording.canvas?.[1] || height,
      size: stats.size,
    },
  }
}

/* ------------------------------------------------------------------ */
/* Entry                                                               */
/* ------------------------------------------------------------------ */

async function main() {
  await fs.mkdir(path.dirname(outPath), { recursive: true })
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || DEFAULT_CHROME,
    headless: true,
    args: CHROME_SWITCHES,
  })
  browserSession.current = browser

  const page = await openAnimation(browser)
  const hasSeek = await page.evaluate(() => typeof window.__seek === 'function').catch(() => false)
  const fonts = await page.evaluate((probes) => {
    const out = {}
    for (const [key, spec] of Object.entries(probes)) {
      out[key] = document.fonts ? document.fonts.check(spec) : null
    }
    return out
  }, FONT_PROBES).catch(() => null)

  let result
  if (hasSeek) {
    result = await captureFrames(browser, page, { fonts })
  } else {
    const captured = await captureStream(page)
    if (captured.ffmpegFailed) {
      console.error(JSON.stringify({ ok: true, path: captured.webm, fallback: 'ffmpeg-failed', code: captured.code }))
      await browser.close().catch(() => {})
      process.exit(0)
    }
    result = captured.result
  }

  console.log(JSON.stringify(result))
  await shutdownBrowser()
  process.exit(0)
}

try {
  await main()
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }))
  await shutdownBrowser()
  process.exit(1)
}
