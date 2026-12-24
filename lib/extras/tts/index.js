/**
 * tts — 调用 edge-tts（微软神经语音）把文本合成为 mp3。
 * 只负责生成文件并返回绝对路径与字节数，实际发送交给 qqbot_send_file。
 */
import { execFile } from 'node:child_process'
import { mkdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

export const name = 'qqbot-tts-tool'
export const inject = ['tools']

const TOOL_NAME = 'tts_speak'

/** 以 Promise 包装 execFile；失败时把 stderr 前 300 字符拼进错误信息 */
function execTts(binary, argv, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(binary, argv, { timeout: timeoutMs, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const tail = stderr ? ` | ${String(stderr).slice(0, 300)}` : ''
        reject(new Error(`tts_speak: ${err.message}${tail}`))
        return
      }
      resolve({ stdout: String(stdout), stderr: String(stderr) })
    })
  })
}

export function apply(ctx, config = {}) {
  const tools = ctx.get('tools')
  if (!tools?.register) {
    ctx.logger?.warn('[qqbot-tts-tool] tools 服务不可用，工具未注册')
    return
  }
  const settings = {
    edgeTts: String(config.edgeTts ?? process.env.EDGE_TTS_BIN ?? 'edge-tts'),
    outDir: String(config.outDir ?? join(process.cwd(), 'downloads', 'tts')),
    voice: String(config.voice ?? 'zh-CN-XiaoyiNeural'),
    rate: String(config.rate ?? '+5%'),
    pitch: String(config.pitch ?? '+12Hz'),
    maxChars: Number(config.maxChars ?? 500),
    timeoutMs: Number(config.timeoutMs ?? 60000),
  }

  tools.register({
    name: TOOL_NAME,
    description: 'Synthesize a short Chinese voice message with Microsoft Edge neural TTS and return the absolute mp3 path. '
      + 'Use this whenever the user asks for a voice message / 语音 / 声音. Then send it with '
      + 'qqbot_send_file({ file_path: <returned path> })（工具名可能带 __ 后缀，以工具列表为准）. Do NOT use macOS `say` — it sounds robotic.',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Text to speak. Keep it short (1-3 sentences).' },
        voice: { type: 'string', description: 'Optional edge-tts voice id. Default zh-CN-XiaoyiNeural (lively/sweet).' },
        rate: { type: 'string', description: 'Optional rate, e.g. "+5%". Default from config.' },
        pitch: { type: 'string', description: 'Optional pitch, e.g. "+12Hz". Default from config.' },
      },
      required: ['text'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          voice: { type: 'string' },
          bytes: { type: 'integer' },
        },
        required: ['path', 'voice', 'bytes'],
        additionalProperties: false,
      },
      render: (_args, value) => [{ type: 'text', text: `语音文件已生成: ${value.path}` }],
    },
    async execute(args) {
      const text = String(args.text ?? '').trim()
      if (!text) throw new Error('tts_speak: `text` must be non-empty')
      const charCount = [...text].length
      if (charCount > settings.maxChars) {
        throw new Error(`tts_speak: text too long (${charCount} > ${settings.maxChars})`)
      }
      const voice = String(args.voice ?? settings.voice)
      const rate = String(args.rate ?? settings.rate)
      const pitch = String(args.pitch ?? settings.pitch)

      await mkdir(settings.outDir, { recursive: true })
      const outputPath = join(settings.outDir, `tts-${Date.now()}-${randomUUID().slice(0, 8)}.mp3`)
      await execTts(settings.edgeTts, [
        '--voice', voice,
        `--rate=${rate}`,
        `--pitch=${pitch}`,
        '--text', text,
        '--write-media', outputPath,
      ], settings.timeoutMs)

      const info = await stat(outputPath)
      if (!info.isFile() || info.size === 0) throw new Error('tts_speak: edge-tts produced no file')
      return { path: outputPath, voice, bytes: info.size }
    },
  })
  console.log(`[qqbot-tts-tool] ${TOOL_NAME} 已注册 (edge-tts, default ${settings.voice})`)
  ctx.logger?.info(`[qqbot-tts-tool] ${TOOL_NAME} 已注册 (default ${settings.voice})`)
}
