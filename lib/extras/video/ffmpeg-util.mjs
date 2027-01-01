// Locate the externally installed ffmpeg/ffprobe and run it with an argument array.
// FFmpeg is NOT bundled with the plugin anymore: resolveFfmpegPath resolves the configured
// path/env override first, then system install dirs and PATH.
import { spawn } from 'node:child_process'
import { resolveFfmpegPath, resolveFfprobePath } from '../../shared/runtime-tools.js'

export async function locateFfmpeg() {
  return resolveFfmpegPath(process.env.FFMPEG_BIN || process.env.QQBOT_FFMPEG || '')
}

export async function locateFfprobe() {
  return resolveFfprobePath(process.env.FFPROBE_BIN || '', process.env.FFMPEG_BIN || '')
}

/**
 * @returns {Promise<{code:number, log:string, timedOut:boolean}>}
 */
export function runFfmpeg(binary, argv, timeoutMs = 180000) {
  return new Promise((finish) => {
    if (!binary) {
      finish({ code: 127, log: '未检测到外部安装的 FFmpeg：请先安装 FFmpeg 并加入 PATH（Windows：winget install --id Gyan.FFmpeg -e；macOS：brew install ffmpeg；Ubuntu/Debian：sudo apt-get install -y ffmpeg），或在「格式转换与解码 → 自定义 ffmpeg 路径（全局统一）」配置路径后重试。', timedOut: false })
      return
    }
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
      const hint = '无法启动外部 FFmpeg（路径无效或文件不可执行）：请检查「格式转换与解码 → 自定义 ffmpeg 路径（全局统一）」是否指向本机真实的 ffmpeg 可执行文件，或重新安装外部 FFmpeg。原始原因：' + String(error?.code || error?.message || error)
      finish({ code: 127, log: `${log.join('')}${hint}`, timedOut })
    })
    child.once('close', (code) => {
      clearTimeout(alarm)
      finish({ code: code ?? 1, log: log.join(''), timedOut })
    })
  })
}
