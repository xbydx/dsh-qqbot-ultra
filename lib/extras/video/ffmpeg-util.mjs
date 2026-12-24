// Locate an ffmpeg executable and run it to completion, keeping the tail of
// stderr because callers surface the last few hundred characters on failure.
import { spawn } from 'node:child_process'
import { access } from 'node:fs/promises'

const LIKELY_LOCATIONS = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg']

export async function locateFfmpeg() {
  if (process.env.FFMPEG_BIN) return process.env.FFMPEG_BIN
  for (const location of LIKELY_LOCATIONS) {
    try {
      await access(location)
      return location
    } catch {
      // try the next candidate
    }
  }
  try {
    const optional = await import('@ffmpeg-installer/ffmpeg')
    if (optional.default?.path) return optional.default.path
  } catch {
    // the npm ffmpeg bundle is optional
  }
  return 'ffmpeg'
}

/**
 * @returns {Promise<{code:number, log:string, timedOut:boolean}>}
 */
export function runFfmpeg(binary, argv, timeoutMs = 180000) {
  return new Promise((finish) => {
    const child = spawn(binary, argv, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
    const log = []
    let timedOut = false
    const alarm = setTimeout(() => {
      timedOut = true
      try { child.kill('SIGKILL') } catch { /* already gone */ }
    }, timeoutMs)
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (text) => {
      log.push(text)
      if (log.length > 120) log.shift()
    })
    child.once('error', (error) => {
      clearTimeout(alarm)
      finish({ code: 127, log: `${log.join('')}${error.message}`, timedOut })
    })
    child.once('close', (code) => {
      clearTimeout(alarm)
      finish({ code: code ?? 1, log: log.join(''), timedOut })
    })
  })
}
