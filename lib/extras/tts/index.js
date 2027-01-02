/**
 * tts — 多引擎语音合成（v0.10.0 多引擎 / v0.11.0 语气 + 语速风格）
 *
 * 支持六个引擎（在设置页「语音合成」切换，或调用时用 provider 参数临时指定）：
 *   edge       微软 Edge 神经网络语音（edge-tts，免费，默认）
 *   doubao     豆包语音大模型 3.0（火山引擎 HTTP 单向流式）
 *   mimo       小米 MiMo-V2.5-TTS（OpenAI 兼容）
 *   bailian    阿里云百炼 Qwen-TTS / CosyVoice / Qwen-Audio-TTS
 *   gptsovits  本地 GPT-SoVITS（api_v2 /tts）
 *   openai     OpenAI 兼容 /v1/audio/speech（本地或自建）
 *
 * 流程：合并配置 → 校验请求 → 路由到对应引擎合成 →（可选）ffmpeg + silk-wasm 转 silk → 核对产物。
 * 只生成文件并返回绝对路径/字节数；发送由 qqbot_send_file 完成（send-media.js 会把 .mp3/.wav/.silk 交给 bot.sendVoice）。
 *
 * 工具：
 *   tts_speak   合成语音（voice / provider / speed / tone / format 均可选）
 *   tts_voices  查音色：当前或指定引擎的音色列表（edge / 豆包(填 AK/SK) 向服务器实时查询；其余用官方音色表或设置页预设）；
 *               provider="list" 时列出全部引擎及当前配置状态
 *   tts_tone    改变智能体说话的语气（情绪）和语速：tts_tone({ tone: "温柔", speed: 0.9 })，
 *               设置后对后续 tts_speak 持续生效；reset:true 恢复默认；tone:"list" 查看全部语气说明
 */
import { execFile } from '../../process/child-processes.js'
import { promisify } from 'node:util'
import { copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import {
  TTS_PROVIDERS, providerMeta, defaultVoiceFor, normalizeProvider, clampSpeed,
  synthesizeRaw, listVoices, providerNeedsConfig,
} from './providers.js'
import { TTS_TONES, DEFAULT_TONE, findTone, normalizeTone, toneMeta, toneCatalogText } from './tone.js'
import { loadVoicePrefs, applyVoicePref, setVoicePref } from './prefs.js'
import { splitTextForVoice } from './segment.js'
import { resolveFfmpegPath } from '../../shared/runtime-tools.js'

export { TTS_PROVIDERS, normalizeProvider, defaultVoiceFor, providerMeta, listVoices, providerNeedsConfig, clampSpeed }
export { synthesizeRaw }
export { TTS_TONES, DEFAULT_TONE, findTone, normalizeTone, toneMeta, toneCatalogText }

export const name = 'qqbot-tts-tool'
export const inject = ['tools']

const TOOL = 'tts_speak'
const VOICES_TOOL = 'tts_voices'
const TONE_TOOL = 'tts_tone'
const TAG = '[qqbot-tts-tool]'
const DEFAULT_SILK_RATE = 24000
const execFileAsync = promisify(execFile)

const PROVIDER_LIST_TEXT = TTS_PROVIDERS.map((p) => `${p.id}（${p.label}）`).join('、')
const TONE_LIST_TEXT = TTS_TONES.map((t) => `${t.id}（${t.label}）`).join('、')

const TOOL_DESCRIPTION = `Synthesize a short Chinese voice message with the configured TTS engine and return the absolute audio path (mp3/wav, or silk when format=silk). Use this whenever the user asks for a voice message / 语音 / 声音. Providers: ${PROVIDER_LIST_TEXT}. The default engine is set in settings; pass \`provider\` to switch for one call (e.g. provider:"doubao" or "mimo"), pass \`voice\` to pick a voice (use tts_voices to list voices of any provider, e.g. tts_voices({provider:"edge", query:"粤语"}) or tts_voices({provider:"list"}) to see which engines are configured), \`speed\` (0.5–2.0, 1=normal) to adjust pace, and \`tone\` to set the emotion/tone of this line (e.g. happy / gentle / sweet / sad / angry / whisper / excited / serious / shy / comforting / playful / calm / surprised / cold / tired / crying / bored / neutral; Chinese names like "开心" "温柔" also work). To change how the bot sounds from now on (tone + speed persist for later tts_speak calls), call tts_tone({ tone, speed }) when the mood or pace of the conversation calls for it. Then send the speech with qqbot_send_file({ file_path: <returned path> })（工具名可能带 __ 后缀，以工具列表为准）. Do NOT use macOS \`say\` — it sounds robotic.`

// 参数表：[字段名, JSON 类型, 说明]；注册时转成标准 JSON Schema
const INPUT_FIELDS = [
  ['text', 'string', 'Text to speak. Keep it short (1-3 sentences).'],
  ['voice', 'string', 'Optional voice id for the chosen provider (see tts_voices). Defaults to the voice configured in settings for that provider.'],
  ['provider', 'string', `Optional engine override for this call: ${TTS_PROVIDERS.map((p) => p.id).join(' | ')}. Default: the engine selected in settings.`],
  ['speed', 'number', 'Optional speaking rate multiplier 0.5–2.0 (1 = normal, 1.2 = 20% faster, 0.8 = slower). Default from settings / tts_tone.'],
  ['rate', 'string', 'Legacy edge-style rate string like "+10%" / "-5%" (used only when speed is not given).'],
  ['tone', 'string', `Optional tone/emotion for this call only (overrides the current tone set by tts_tone): ${TTS_TONES.map((t) => t.id).join(' | ')} (Chinese names like 开心/温柔/撒娇 also accepted; "neutral" forces a neutral tone for this call).`],
  ['pitch', 'string', 'Optional pitch for edge engine only, e.g. "+12Hz" or "-5Hz". (Tone adds its own pitch offset on top.)'],
  ['format', 'string', 'Optional output format override: mp3 or silk (QQ voice bubble). Default from config.'],
  ['split', 'boolean', 'When true, split a long text into multiple short voice segments (each <= maxChars) and return all paths in `paths` (also `path` = first). Use for long replies that should be spoken as several voice messages.'],
]
const OUTPUT_FIELDS = [['path', 'string'], ['paths', 'array'], ['segments', 'integer'], ['voice', 'string'], ['bytes', 'integer'], ['format', 'string'], ['provider', 'string'], ['speed', 'number'], ['tone', 'string'], ['toneLabel', 'string'], ['note', 'string']]

const schemaFields = (rows) => Object.fromEntries(rows.map(([key, type, description]) => [
  key,
  description === undefined ? (type === 'array' ? { type, items: { type: 'string' } } : { type }) : { type, description },
]))
const INPUT_SCHEMA = {
  type: 'object',
  properties: schemaFields(INPUT_FIELDS),
  required: ['text'],
  additionalProperties: false,
}
const OUTPUT_SCHEMA = { type: 'object', properties: schemaFields(OUTPUT_FIELDS), required: ['path', 'voice', 'bytes', 'format'], additionalProperties: false }

const VOICES_SCHEMA = {
  type: 'object',
  properties: {
    query: { type: 'string', description: 'Optional keyword to filter voices, e.g. 女声 / 男声 / 粤语 / 东北 / 温柔 / en-US…' },
    provider: { type: 'string', description: `Engine id: ${TTS_PROVIDERS.map((p) => p.id).join(' | ')}. Default: the engine selected in settings. Use "list" to list all engines and whether each is configured.` },
    refresh: { type: 'boolean', description: 'Force re-query server voice list (edge / doubao with AccessKey+SecretKey), bypassing the 6h cache.' },
  },
  additionalProperties: false,
}
const VOICES_OUTPUT = {
  schema: { type: 'object', properties: { text: { type: 'string' }, count: { type: 'integer' }, provider: { type: 'string' } }, required: ['text', 'count'], additionalProperties: false },
  render: (_args, value) => [{ type: 'text', text: value.text }],
}

const str = (v, d = '') => (typeof v === 'string' ? v.trim() : v === undefined || v === null ? d : String(v).trim())

/** 配置键扁平 → 归一化设置对象（所有引擎的凭据/地址都在 extras.tts 下以扁平键保存） */
export const resolveSettings = (config) => {
  const raw = config && typeof config === 'object' ? config : {}
  const provider = normalizeProvider(raw.provider, 'edge')
  const rawSpeed = raw.speed
  const speed = rawSpeed === undefined || rawSpeed === null || rawSpeed === '' ? 1 : clampSpeed(rawSpeed)
  return {
    tone: str(raw.tone) ? normalizeTone(raw.tone, DEFAULT_TONE) : DEFAULT_TONE,
    provider,
    voice: str(raw.voice) || defaultVoiceFor(provider),
    speed,
    pitch: str(raw.pitch) || '+12Hz',
    limit: Number(raw.maxChars ?? 500),
    timeout: Number(raw.timeoutMs ?? 90000),
    format: str(raw.format, 'mp3').toLowerCase() === 'silk' ? 'silk' : 'mp3',
    // v0.15.0：主引擎失败自动回退（默认开）；自动语音回复（off / c2c / all）
    fallback: raw.fallback !== false,
    // v0.16.0：相同文本+音色+参数命中本地缓存，不重复请求云端
    cacheEnabled: raw.cacheEnabled !== false,
    cacheDir: str(raw.cacheDir) || join(str(raw.outDir) || join(process.cwd(), 'downloads', 'tts'), 'cache'),
    autoVoice: ['off', 'c2c', 'all'].includes(str(raw.autoVoice).toLowerCase()) ? str(raw.autoVoice).toLowerCase() : 'off',
    autoVoiceMaxChars: Math.max(10, Math.min(300, Number(raw.autoVoiceMaxChars ?? 60) || 60)),
    ffmpeg: resolveFfmpegPath(str(raw.ffmpegPath), str(raw.decoderFfmpegPath)),
    directory: str(raw.outDir) || join(process.cwd(), 'downloads', 'tts'),
    binary: str(raw.edgeTts) || process.env.EDGE_TTS_BIN || 'edge-tts',
    doubao: {
      key: str(raw.doubaoKey),
      model: str(raw.doubaoModel) || 'doubao-seed-tts-3.0',
      baseUrl: str(raw.doubaoBaseUrl),
      accessKey: str(raw.doubaoAccessKey),
      secretKey: str(raw.doubaoSecretKey),
    },
    mimo: {
      key: str(raw.mimoKey),
      model: str(raw.mimoModel) || 'mimo-v2.5-tts',
      baseUrl: str(raw.mimoBaseUrl),
    },
    bailian: {
      key: str(raw.bailianKey),
      model: str(raw.bailianModel) || 'qwen3-tts-flash',
      baseUrl: str(raw.bailianBaseUrl),
    },
    gptSovits: {
      url: str(raw.gptUrl) || 'http://127.0.0.1:9880',
      refAudio: str(raw.gptRefAudio),
      promptText: str(raw.gptPromptText),
      promptLang: str(raw.gptPromptLang) || 'zh',
      textLang: str(raw.gptTextLang) || 'zh',
      voicesRaw: typeof raw.gptVoices === 'string' ? raw.gptVoices : '',
    },
    openai: {
      url: str(raw.openaiUrl) || 'http://127.0.0.1:8000/v1',
      hasCustomUrl: Boolean(str(raw.openaiUrl)),
      key: str(raw.openaiKey),
      model: str(raw.openaiModel) || 'tts-1',
      voicesRaw: typeof raw.openaiVoices === 'string' ? raw.openaiVoices : '',
    },
  }
}

/** 解析旧版 rate 字符串（"+10%" / "-5%"）为倍率 */
export function rateStringToSpeed(rate) {
  const m = String(rate ?? '').trim().match(/^([+-]?\d+(?:\.\d+)?)\s*%$/)
  if (!m) return null
  return clampSpeed(1 + Number(m[1]) / 100)
}

/**
 * 缺省字段回落到配置值/tts_tone 设置的当前风格，并校验文本非空且不超过 charLimit。
 * style: { tone: 语气 id | null, speed: 倍率 | null }，由 tts_tone 工具维护，传 null 表示用配置默认。
 */
const acceptRequest = (args, settings, style) => {
  const spoken = String(args.text ?? '').trim()
  if (!spoken) throw new Error('tts_speak: `text` must be non-empty')
  const length = [...spoken].length
  if (length > settings.limit) throw new Error(`tts_speak: text too long (${length} > ${settings.limit})`)
  const provider = args.provider !== undefined && String(args.provider).trim() !== ''
    ? normalizeProvider(args.provider, '')
    : settings.provider
  if (!provider) throw new Error(`tts_speak: 未知的语音引擎「${args.provider}」，可选：${PROVIDER_LIST_TEXT}`)
  const meta = providerMeta(provider)
  let voice = str(args.voice)
  if (!voice) voice = provider === settings.provider ? settings.voice : meta.defaultVoice
  const st = style && typeof style === 'object' ? style : {}
  // 语气：单次参数 tone 优先，其次 tts_tone 设置的当前语气，最后是设置页默认语气
  let toneId
  if (args.tone !== undefined && args.tone !== null && String(args.tone).trim() !== '') {
    const hit = findTone(args.tone)
    if (!hit) throw new Error(`tts_speak: 未知的语气「${args.tone}」，可选：${TONE_LIST_TEXT}`)
    toneId = hit
  } else {
    toneId = normalizeTone(st.tone || settings.tone || DEFAULT_TONE, DEFAULT_TONE)
  }
  const tone = toneMeta(toneId)
  // 语速：单次参数 speed/rate 优先，其次 tts_tone 设置的当前语速，最后是设置页默认语速
  let baseSpeed = settings.speed
  if (args.speed !== undefined && args.speed !== null && String(args.speed).trim() !== '') {
    const n = Number(args.speed)
    if (!Number.isFinite(n)) throw new Error('tts_speak: `speed` 必须是 0.5–2.0 的数字（1 为正常语速）')
    baseSpeed = clampSpeed(n)
  } else if (args.rate !== undefined && String(args.rate).trim() !== '') {
    const fromRate = rateStringToSpeed(args.rate)
    if (fromRate !== null) baseSpeed = fromRate
  } else if (st.speed !== undefined && st.speed !== null) {
    baseSpeed = clampSpeed(st.speed)
  }
  // 语气自带的语速倾向（如 悲伤 0.86x / 激动 1.12x）叠加到语速倍率上
  const speed = clampSpeed(baseSpeed * (Number.isFinite(tone.rateMul) ? tone.rateMul : 1))
  const wantsSilk = String(args.format ?? settings.format).toLowerCase() === 'silk'
  return {
    text: spoken,
    provider,
    voice,
    speed,
    baseSpeed,
    tone: tone.id,
    pitch: args.pitch !== undefined ? String(args.pitch) : settings.pitch,
    format: wantsSilk ? 'silk' : 'mp3',
  }
}

/**
 * 任意音频 → silk：ffmpeg 解出单声道 24k PCM，再交给 silk-wasm 编码。
 * v0.52.0：silk-wasm 随插件内置（vendor 兜底），无需用户另装；转码失败时由调用方回退原格式。
 */
const toSilk = async (srcPath, silkPath, settings) => {
  let mod
  try {
    const { loadSilk } = await import('../decoder/silk.js')
    mod = await loadSilk()
  } catch (err) {
    throw new Error(`silk-wasm 加载失败：${err instanceof Error ? err.message : String(err)}（插件内置组件缺失，请重新安装插件）`)
  }
  if (!settings.ffmpeg) {
    throw new Error('未检测到外部安装的 FFmpeg：语音转 SILK 需要先解码音频。请安装 FFmpeg 并加入 PATH（Windows 执行 winget install --id Gyan.FFmpeg -e；macOS 执行 brew install ffmpeg；Ubuntu/Debian 执行 sudo apt-get install -y ffmpeg），或在「格式转换与解码 → 自定义 ffmpeg 路径（全局统一）」填写路径；也可以先把语音输出格式改为 mp3。')
  }
  const pcmPath = `${silkPath}.pcm`
  try {
    await execFileAsync(settings.ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-i', srcPath, '-f', 's16le', '-ac', '1', '-ar', String(DEFAULT_SILK_RATE), pcmPath], { timeout: settings.timeout, maxBuffer: 1024 * 1024 })
    const pcm = await readFile(pcmPath)
    if (pcm.length === 0) throw new Error('ffmpeg 输出的 PCM 为空')
    const encoded = await mod.encode(new Uint8Array(pcm), DEFAULT_SILK_RATE)
    const bytes = encoded?.data ?? encoded
    await writeFile(silkPath, Buffer.from(bytes))
  } finally {
    await rm(pcmPath, { force: true }).catch(() => {})
  }
}

/**
 * 合成并落盘。settings 可来自 resolveSettings(config.extras.tts)；RPC 试听时传入临时目录。
 */
async function cacheLookup(settings, request) {
  if (settings.cacheEnabled === false) return null
  try {
    const key = createHash('sha256').update(JSON.stringify([request.text, request.provider, request.voice, request.speed, request.tone, request.pitch, request.format])).digest('hex').slice(0, 40)
    const metaPath = join(settings.cacheDir, key + '.json')
    const meta = JSON.parse(await readFile(metaPath, 'utf8'))
    if (!meta?.file) return null
    const info = await stat(meta.file).catch(() => null)
    if (!info?.isFile() || info.size === 0) return null
    return { ...meta, path: meta.file, file: meta.file, bytes: info.size, cached: true, note: [meta.note || '', '缓存命中'].filter(Boolean).join('；') }
  } catch { return null }
}
async function cacheStore(settings, request, result) {
  if (settings.cacheEnabled === false || !result?.path) return
  try {
    const key = createHash('sha256').update(JSON.stringify([request.text, request.provider, request.voice, request.speed, request.tone, request.pitch, request.format])).digest('hex').slice(0, 40)
    await mkdir(settings.cacheDir, { recursive: true })
    const ext = result.format || 'mp3'
    const dst = join(settings.cacheDir, key + '.' + ext)
    await copyFile(result.path, dst)
    const info = await stat(dst)
    await writeFile(join(settings.cacheDir, key + '.json'), JSON.stringify({ ...result, file: dst, bytes: info.size, cached: false }), 'utf8')
  } catch { /* 缓存写入失败不影响本次合成 */ }
}
export async function synthesize(args, settings, logger, style) {
  const request = acceptRequest(args, settings, style)
  const tone = toneMeta(request.tone)
  const cached = await cacheLookup(settings, request)
  if (cached) return cached
  await mkdir(settings.directory, { recursive: true })
  const stamp = `${Date.now()}-${randomBytes(4).toString('hex')}`
  const base = join(settings.directory, `tts-${stamp}`)
  const effective = { ...settings, pitch: request.pitch }
  let result
  let fallbackNote = ''
  const primaryReady = providerNeedsConfig(request.provider, effective).ready
  try {
    result = await synthesizeRaw(request.provider, { text: request.text, voice: request.voice, speed: request.speed, tone: request.tone }, effective, { base, stamp })
  } catch (err) {
    if (settings.fallback === false) throw err
    // v0.15.0：主引擎失败 → 按 edge / 豆包 / MiMo / 百炼 / GPT-SoVITS / OpenAI 顺序找已配置的引擎兜底（最多试 3 个）
    const primaryLabel = providerMeta(request.provider)?.label || request.provider
    const primaryErr = err instanceof Error ? err.message : String(err)
    // 明显是音色/参数写错（例如主引擎返回 invalid voice）时不自动回退，避免悄悄换成别的引擎的默认音色
    // 主引擎本身就没配置好（缺 Key/地址）或明显是音色写错时不自动回退：属于配置问题，回退只会掩盖问题、悄悄换掉用户选的引擎
    if (settings.fallback === false || !primaryReady || /invalid voice|没有名为|未知的语音引擎|must be non-empty|text too long|未配置/i.test(primaryErr)) throw err
    const candidates = ['edge', 'doubao', 'mimo', 'bailian', 'gptsovits', 'openai']
      .filter((id) => id !== request.provider && providerNeedsConfig(id, effective).ready)
      .slice(0, 3)
    const fallbackErrs = []
    for (const id of candidates) {
      try {
        const fb = await synthesizeRaw(id, { text: request.text, voice: '', speed: request.speed, tone: request.tone }, effective, { base: `${base}-fallback-${id}`, stamp })
        // 回退引擎沿用主引擎的合成结果结构；provider 字段返回实际出力的引擎
        result = fb
        fallbackNote = `主引擎「${primaryLabel}」失败（${primaryErr}），已自动回退到「${providerMeta(id)?.label || id}」`
        logger?.warn?.(`${TAG} ${fallbackNote}`)
        break
      } catch (fbErr) {
        fallbackErrs.push(`${providerMeta(id)?.label || id}: ${fbErr instanceof Error ? fbErr.message : String(fbErr)}`)
      }
    }
    // 回退全失败时优先抛出主引擎的原始错误，避免把兜底引擎（如默认的本地 OpenAI 地址）的报错误当成根因
    if (!result) {
      const extra = fallbackErrs.length > 0 ? `；自动回退也失败：${fallbackErrs.join(' | ').slice(0, 400)}` : ''
      throw new Error(primaryErr + extra)
    }
  }
  const info = await stat(result.path).catch(() => null)
  if (!info || !info.isFile() || info.size === 0) throw new Error('tts_speak: 合成没有产出音频文件')
  const srcExt = (result.ext || '.mp3').replace(/^\./, '')
  const meta0 = providerMeta(result.provider)
  const baseNote = [result.note || '', fallbackNote].filter(Boolean).join('；')
  const toneInfo = { tone: tone.id, toneLabel: tone.label }
  if (request.format === 'silk') {
    const silkPath = `${base}.silk`
    try {
      await toSilk(result.path, silkPath, settings)
      const silkInfo = await stat(silkPath)
      await rm(result.path, { force: true }).catch(() => {})
      const outSilk = {
        path: silkPath, voice: result.voice, bytes: silkInfo.size, format: 'silk', provider: result.provider, speed: request.speed, ...toneInfo,
        note: [baseNote, `${meta0?.label || result.provider}`].filter(Boolean).join('；'),
      }
      await cacheStore(settings, request, outSilk)
      return outSilk
    } catch (err) {
      const note = `silk 转码失败，已回退 ${srcExt}：${err instanceof Error ? err.message : String(err)}`
      console.warn(`${TAG} ${note}`)
      logger?.warn?.(note)
      const outFb = { path: result.path, voice: result.voice, bytes: info.size, format: srcExt, provider: result.provider, speed: request.speed, ...toneInfo, note: [baseNote, note].filter(Boolean).join('；') }
      await cacheStore(settings, request, outFb)
      return outFb
    }
  }
  const out = { path: result.path, voice: result.voice, bytes: info.size, format: srcExt, provider: result.provider, speed: request.speed, ...toneInfo, note: baseNote }
  await cacheStore(settings, request, out)
  return out
}

const TONE_SCHEMA = {
  type: 'object',
  properties: {
    tone: { type: 'string', description: `Tone / emotion to use from now on (persists for later tts_speak calls until changed or reset): ${TTS_TONES.map((t) => `${t.id}（${t.label}）`).join('、')}. Chinese names like "开心" "温柔" "撒娇" and aliases are accepted; "neutral" / "中性" resets the tone to neutral; "list" lists every tone with what it sounds like and when to use it.` },
    speed: { type: 'number', description: 'Speaking rate multiplier to use from now on: 0.5–2.0 (1 = normal, 1.2 = 20% faster, 0.8 = slower). Combined with the tone\'s natural pace tendency when speaking.' },
    reset: { type: 'boolean', description: 'true = restore neutral tone and the default speed from settings (ignores tone/speed in the same call).' },
  },
  additionalProperties: false,
}
const TONE_OUTPUT = {
  schema: {
    type: 'object',
    properties: { tone: { type: 'string' }, toneLabel: { type: 'string' }, speed: { type: 'number' }, text: { type: 'string' } },
    required: ['tone', 'toneLabel', 'speed', 'text'],
    additionalProperties: false,
  },
  render: (_args, value) => [{ type: 'text', text: value.text }],
}

const currentStyle = (settings, style) => {
  const st = style && typeof style === 'object' ? style : {}
  return {
    tone: toneMeta(st.tone || settings.tone || DEFAULT_TONE),
    speed: st.speed !== undefined && st.speed !== null ? clampSpeed(st.speed) : settings.speed,
  }
}

/** tts_tone 工具实现：设置 / 查询 / 重置「当前语气 + 语速」 */
function applyTone(args, settings, style) {
  const a = args && typeof args === 'object' ? args : {}
  const rawTone = a.tone !== undefined && a.tone !== null ? String(a.tone).trim() : ''
  const lower = rawTone.toLowerCase()
  if (lower === 'list' || lower === 'tones' || rawTone === '列表') {
    const cur = currentStyle(settings, style)
    return {
      tone: cur.tone.id, toneLabel: cur.tone.label, speed: cur.speed,
      text: `当前语音风格：语气「${cur.tone.label}」｜语速 ${cur.speed.toFixed(2)}x\n${toneCatalogText()}`,
    }
  }
  const hasSpeed = a.speed !== undefined && a.speed !== null && String(a.speed).trim() !== ''
  if (a.reset === true) {
    style.tone = null
    style.speed = null
  } else {
    if (rawTone !== '') {
      const hit = findTone(rawTone)
      if (!hit) throw new Error(`tts_tone: 未知的语气「${rawTone}」。可选：${TONE_LIST_TEXT}；传 tone:"list" 可查看每种语气的说明`)
      style.tone = hit
    }
    if (hasSpeed) {
      const n = Number(a.speed)
      if (!Number.isFinite(n)) throw new Error('tts_tone: `speed` 必须是 0.5–2.0 的数字（1 为正常语速）')
      if (n < 0.5 || n > 2) throw new Error('tts_tone: `speed` 超出范围（0.5–2.0，1 为正常语速）')
      style.speed = clampSpeed(n)
    }
  }
  const cur = currentStyle(settings, style)
  const changed = a.reset === true || rawTone !== '' || hasSpeed
  const head = changed
    ? `已切换语音风格：语气「${cur.tone.label}」｜语速 ${cur.speed.toFixed(2)}x`
    : `当前语音风格：语气「${cur.tone.label}」｜语速 ${cur.speed.toFixed(2)}x（未改动，传 tone / speed 才会修改）`
  const effectiveSpeed = clampSpeed(cur.speed * (Number.isFinite(cur.tone.rateMul) ? cur.tone.rateMul : 1))
  const lines = [
    head,
    `语气说明：${cur.tone.label}——${cur.tone.desc}；适合：${cur.tone.usage}。${cur.tone.id === 'neutral' ? '' : `实际合成语速约 ${effectiveSpeed.toFixed(2)}x（含语气自带语速倾向 ×${cur.tone.rateMul}）。`}`,
    '接下来调用 tts_speak 会自动使用这个语气和语速；tts_speak 里临时传 tone / speed 只影响那一条，不会改这里；tts_tone({ reset: true }) 恢复默认。',
  ]
  return { tone: cur.tone.id, toneLabel: cur.tone.label, speed: cur.speed, text: lines.join('\n') }
}

const SOURCE_LABEL = { server: '服务器实时查询', config: '设置页配置', builtin: '内置音色表' }

function formatProviderList(settings) {
  const lines = ['可用语音引擎（tts_speak 传 provider 切换；当前默认：' + settings.provider + '）：']
  for (const p of TTS_PROVIDERS) {
    const st = providerNeedsConfig(p.id, settings)
    const cur = p.id === settings.provider ? '（当前使用）' : ''
    lines.push(`- ${p.id}｜${p.label}${cur}｜${st.ready ? '已就绪' : '未就绪：' + st.missing}｜默认音色 ${p.defaultVoice}｜语速：${p.speedNote}`)
  }
  lines.push('提示：用 tts_voices({ provider: "<id>" }) 查看某个引擎的音色；tts_speak({ text, provider, voice, speed }) 可在单次调用里切换引擎/音色/语速。')
  return { text: lines.join('\n'), count: TTS_PROVIDERS.length, provider: 'list' }
}

async function formatVoices(providerArg, query, settings, opts = {}) {
  const wanted = str(providerArg).toLowerCase()
  if (wanted === 'list' || wanted === 'providers' || wanted === 'all') return formatProviderList(settings)
  const res = await listVoices(wanted || settings.provider, settings, opts)
  const q = String(query ?? '').trim().toLowerCase()
  const hay = (v) => [v.id, v.name, v.gender, v.lang, v.langLabel, v.desc, ...(Array.isArray(v.tags) ? v.tags : [])].filter(Boolean).join(' ').toLowerCase()
  const matched = q ? res.voices.filter((v) => hay(v).includes(q)) : res.voices
  const header = `${res.label}（${res.provider}）音色：匹配 ${matched.length} 个 / 共 ${res.total} 个｜来源：${SOURCE_LABEL[res.source] || res.source}｜语速：${res.speedNote}`
  if (matched.length === 0) {
    return { text: `${header}\n「${query}」没有匹配的音色。可去掉关键字查看全部，或换关键词（如 女声 / 男声 / 中文 / 粤语 / 英语 / 活泼）。\n${res.note}`, count: 0, provider: res.provider }
  }
  const cap = q ? 60 : 40
  const shown = matched.slice(0, cap)
  const lines = [header]
  for (const v of shown) {
    const gender = v.gender ? `${v.gender}｜` : ''
    lines.push(`- ${v.id}｜${v.name}｜${gender}${v.langLabel || v.lang || ''}｜${v.desc || ''}`)
  }
  if (matched.length > shown.length) lines.push(`（仅列出前 ${shown.length} 个，共匹配 ${matched.length} 个；用 query 缩小范围或直接在 voice 里填音色 id）`)
  lines.push(res.note)
  lines.push(`用法：tts_speak({ text: "…", voice: "${shown[0].id}", provider: "${res.provider}" })`)
  return { text: lines.join('\n'), count: matched.length, provider: res.provider }
}

export const apply = (ctx, config = {}, deps = {}) => {
  const registry = ctx.get('tools')
  if (!registry?.register) {
    ctx.logger?.warn(`${TAG} tools 服务不可用，工具未注册`)
    return
  }
  const settings = resolveSettings(config)
  // tts_tone 维护的「当前风格」：只生效于当前进程，不写回配置文件；null 表示用设置页默认
  const style = { tone: null, speed: null }
  const targetOf = (exec) => { try { return deps?.resolveTarget?.(exec?.agent) ?? managerTarget(exec) } catch { return undefined } }
  const managerTarget = (exec) => deps?.manager?.findByAgent?.(exec?.agent)?.replyTarget
  registry.register({
    name: TOOL,
    description: TOOL_DESCRIPTION,
    parameters: INPUT_SCHEMA,
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{
        type: 'text',
        text: `语音文件已生成: ${value.path}（${value.provider || 'edge'}｜${value.voice}｜${value.format ?? 'mp3'}，约 ${Math.max(1, Math.round((value.bytes ?? 0) / 1024))}KB${value.note ? `；${value.note}` : ''}）；请用 qqbot_send_file 发送`,
      }],
    },
    execute: async (args, exec) => {
      const target = targetOf(exec)
      let eff = settings
      if (target) {
        const pref = loadVoicePrefs(settings.directory)[`${target.scope || 'c2c'}:${target.targetId}`]
        if (pref) eff = resolveSettings({ ...config, ...pref })
      }
      if (args?.split === true) {
        const segs = splitTextForVoice(args.text, Math.min(eff.limit, 150), 8)
        if (segs.length === 0) throw new Error('tts_speak: `text` must be non-empty')
        if (segs.length === 1) return synthesize({ ...args, split: undefined }, eff, ctx.logger, style)
        const results = []
        for (const seg of segs) results.push(await synthesize({ ...args, text: seg, split: undefined }, eff, ctx.logger, style))
        return { ...results[0], path: results[0].path, paths: results.map((r) => r.path), segments: results.length, bytes: results.reduce((n, r) => n + (r.bytes || 0), 0), note: [results[0].note, `长文本已拆成 ${results.length} 段语音，用 qqbot_send_file 依次发送 paths 里的文件`].filter(Boolean).join('；') }
      }
      return synthesize(args, eff, ctx.logger, style)
    },
  })
  registry.register({
    name: VOICES_TOOL,
    description: `List voices for a TTS engine: id, name, gender, language and style/scene, to choose a voice for tts_speak. Defaults to the engine selected in settings; pass provider (${TTS_PROVIDERS.map((p) => p.id).join(' | ')}) to list another engine's voices, provider:"list" to list all engines and whether each is configured, query to filter by keyword, refresh:true to re-query the server list.`,
    parameters: VOICES_SCHEMA,
    output: VOICES_OUTPUT,
    execute: async (args) => formatVoices(args?.provider, args?.query, settings, { refresh: args?.refresh === true }),
  })
  registry.register({
    name: TONE_TOOL,
    description: `Change how the bot SOUNDS in voice messages: set the speaking tone/emotion and speaking speed. Call it on your own whenever the mood of the conversation calls for it (e.g. the user is sad → tts_tone({ tone: "gentle", speed: 0.9 }); telling good news → tts_tone({ tone: "happy" }); whispering a secret → tts_tone({ tone: "whisper" }); back to normal → tts_tone({ reset: true })). It persists for all following tts_speak calls until changed again; tts_speak({ tone, speed }) can still override a single message. Tones: ${TTS_TONES.map((t) => `${t.id}（${t.label}）`).join('、')} (Chinese names / aliases accepted). Pass tone:"list" to see every tone with its description and suitable scenes. After changing, just call tts_speak as usual — no need to repeat tone/speed there.`,
    parameters: TONE_SCHEMA,
    output: TONE_OUTPUT,
    execute: async (args) => applyTone(args, settings, style),
  })
  registry.register({
    name: 'tts_profile',
    description: 'Remember a voice preference (voice / provider / speed) for THIS QQ conversation so later tts_speak and auto voice replies use it automatically (e.g. one group likes a lively voice, another user prefers slower speech). Pass reset:true to clear.',
    parameters: {
      type: 'object',
      properties: {
        voice: { type: 'string', description: 'Voice id (use tts_voices to list).' },
        provider: { type: 'string', description: 'Engine id: ' + TTS_PROVIDERS.map((p) => p.id).join(' | ') },
        speed: { type: 'number', description: 'Speaking rate 0.5–2.0 (1 = normal).' },
        reset: { type: 'boolean', description: 'true = clear this conversation preference.' },
      },
      additionalProperties: false,
    },
    output: { schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false }, render: (_a, v) => [{ type: 'text', text: v.text }] },
    async execute(args, exec) {
      const target = targetOf(exec)
      if (!target?.targetId) throw new Error('tts_profile: 无法确定当前 QQ 会话')
      if (args?.provider !== undefined && String(args.provider).trim() && !normalizeProvider(args.provider, '')) throw new Error('tts_profile: 未知的语音引擎「' + args.provider + '」')
      const saved = setVoicePref(settings.directory, target, args || {})
      return { text: saved ? `已记住本会话语音偏好：引擎 ${saved.provider || settings.provider}｜音色 ${saved.voice || settings.voice}｜语速 ${(saved.speed ?? settings.speed).toFixed(2)}x` : '已清除本会话语音偏好，恢复使用设置页默认值。' }
    },
  })
  const ready = `${TAG} ${TOOL} / ${VOICES_TOOL} / ${TONE_TOOL} / tts_profile 已注册（多引擎：${TTS_PROVIDERS.map((p) => p.id).join('/')}；默认 ${settings.provider}，voice=${settings.voice}，tone=${settings.tone}，speed=${settings.speed}，format=${settings.format}）`
  console.log(ready)
  ctx.logger?.info?.(ready)
}

export const __testing = {
  resolveSettings, acceptRequest, synthesize, formatVoices, rateStringToSpeed, applyTone, currentStyle, loadVoicePrefs, applyVoicePref, setVoicePref, splitTextForVoice,
}