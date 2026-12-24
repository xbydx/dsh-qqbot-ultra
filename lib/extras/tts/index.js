/**
 * tts — 用 edge-tts（微软神经语音）合成 mp3。
 * 只生成文件并返回绝对路径/字节数；发送由 qqbot_send_file 完成。
 *
 * 流程：合并配置 → 校验请求 → 调子进程（promisify 包装 execFile）→ 核对产物。
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

export const name = 'qqbot-tts-tool'
export const inject = ['tools']

const TOOL = 'tts_speak'
const TAG = '[qqbot-tts-tool]'
const DEFAULT_VOICE = 'zh-CN-XiaoyiNeural'
const execFileAsync = promisify(execFile)

const TOOL_DESCRIPTION = 'Synthesize a short Chinese voice message with Microsoft Edge neural TTS and return the absolute mp3 path. Use this whenever the user asks for a voice message / 语音 / 声音. Then send it with qqbot_send_file({ file_path: <returned path> })（工具名可能带 __ 后缀，以工具列表为准）. Do NOT use macOS `say` — it sounds robotic.'

// 参数表：[字段名, JSON 类型, 说明]；注册时转成标准 JSON Schema
const INPUT_FIELDS = [
  ['text', 'string', 'Text to speak. Keep it short (1-3 sentences).'],
  ['voice', 'string', 'Optional edge-tts voice id. Default zh-CN-XiaoyiNeural (lively/sweet).'],
  ['rate', 'string', 'Optional rate, e.g. "+5%". Default from config.'],
  ['pitch', 'string', 'Optional pitch, e.g. "+12Hz". Default from config.'],
]
const OUTPUT_FIELDS = [['path', 'string'], ['voice', 'string'], ['bytes', 'integer']]

/** 字段表 → JSON Schema properties；带说明的生成 { type, description }，否则只有 { type } */
const schemaFields = (rows) => Object.fromEntries(rows.map(([key, type, description]) => [
  key,
  description === undefined ? { type } : { type, description },
]))
const INPUT_SCHEMA = {
  type: 'object',
  properties: schemaFields(INPUT_FIELDS),
  required: ['text'],
  additionalProperties: false,
}
const OUTPUT_SCHEMA = { type: 'object', properties: schemaFields(OUTPUT_FIELDS), required: ['path', 'voice', 'bytes'], additionalProperties: false }

/** 配置键与默认值：edgeTts / outDir / voice / rate / pitch / maxChars / timeoutMs */
const resolveSettings = (config) => {
  const raw = config && typeof config === 'object' ? config : {}
  return {
    binary: String(raw.edgeTts ?? process.env.EDGE_TTS_BIN ?? 'edge-tts'),
    directory: String(raw.outDir ?? join(process.cwd(), 'downloads', 'tts')),
    voice: String(raw.voice ?? DEFAULT_VOICE),
    rate: String(raw.rate ?? '+5%'),
    pitch: String(raw.pitch ?? '+12Hz'),
    limit: Number(raw.maxChars ?? 500),
    timeout: Number(raw.timeoutMs ?? 60000),
  }
}

/** 缺省字段回落到配置值，并校验文本非空且不超过 charLimit */
const acceptRequest = (args, settings) => {
  const spoken = String(args.text ?? '').trim()
  if (!spoken) throw new Error('tts_speak: `text` must be non-empty')
  const length = [...spoken].length
  if (length > settings.limit) throw new Error(`tts_speak: text too long (${length} > ${settings.limit})`)
  const pick = (supplied, fallback) => String(supplied ?? fallback)
  return { text: spoken, voice: pick(args.voice, settings.voice), rate: pick(args.rate, settings.rate), pitch: pick(args.pitch, settings.pitch) }
}

/** 执行 edge-tts；失败时把 stderr 前 300 字附进错误消息 */
const spawnEdgeTts = async (binary, argv, timeout) => {
  try {
    await execFileAsync(binary, argv, { timeout, maxBuffer: 1024 * 1024 })
  } catch (failure) {
    const stderr = failure?.stderr ? ` | ${String(failure.stderr).slice(0, 300)}` : ''
    throw new Error(`tts_speak: ${failure.message}${stderr}`)
  }
}

async function synthesize(args, settings) {
  const request = acceptRequest(args, settings)
  await mkdir(settings.directory, { recursive: true })
  const mediaPath = join(settings.directory, `tts-${Date.now()}-${randomUUID().slice(0, 8)}.mp3`)
  const argv = ['--voice', request.voice, `--rate=${request.rate}`, `--pitch=${request.pitch}`, '--text', request.text, '--write-media', mediaPath]
  await spawnEdgeTts(settings.binary, argv, settings.timeout)
  const info = await stat(mediaPath)
  if (!(info.isFile() && info.size > 0)) throw new Error('tts_speak: edge-tts produced no file')
  return { path: mediaPath, voice: request.voice, bytes: info.size }
}

export const apply = (ctx, config = {}) => {
  const registry = ctx.get('tools')
  if (!registry?.register) {
    ctx.logger?.warn(`${TAG} tools 服务不可用，工具未注册`)
    return
  }
  const settings = resolveSettings(config)
  registry.register({
    name: TOOL,
    description: TOOL_DESCRIPTION,
    parameters: INPUT_SCHEMA,
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: `语音文件已生成: ${value.path}` }],
    },
    execute: (args) => synthesize(args, settings),
  })
  const ready = `${TAG} ${TOOL} 已注册 (edge-tts, default ${settings.voice})`
  console.log(ready)
  ctx.logger?.info(ready)
}
