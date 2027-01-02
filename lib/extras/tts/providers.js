/**
 * TTS 多引擎实现（v0.10.0）
 *
 * 引擎：
 *   edge       微软 Edge 神经网络语音（内置 msedge-tts 纯 JS 库，免费，无需 edge-tts CLI/Python）
 *   doubao     豆包语音大模型 3.0（火山引擎 HTTP 单向流式 JSONL，X-Api-Key）
 *   mimo       小米 MiMo-V2.5-TTS（OpenAI 兼容 /v1/chat/completions，api-key）
 *   bailian    阿里云百炼（DashScope）Qwen-TTS / CosyVoice / Qwen-Audio-TTS
 *   gptsovits  本地 GPT-SoVITS api_v2（POST /tts）
 *   openai     OpenAI 兼容 /v1/audio/speech（本地或自建服务）
 *
 * 每个引擎导出两件事：合成到本地文件、向服务器/内置表查询音色列表。
 * 语速统一为 speed 倍率（0.5–2.0）：能原生支持的传原生参数；MiMo 走自然语言指令；
 * 百炼没有语速参数，用本机 ffmpeg atempo 变速（缺 ffmpeg 时按原速输出并在 note 说明）。
 */
import { execFile } from '../../process/child-processes.js'
import { promisify } from 'node:util'
import { rm, stat, writeFile } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { basename } from 'node:path'
import { createHash, createHmac, randomUUID } from 'node:crypto'
import {
  TTS_PROVIDERS, providerMeta, defaultVoiceFor, speedModeFor, normalizeProvider,
  EDGE_BUILTIN_VOICES, EDGE_FRIENDLY_NAMES, DOUBAO_VOICES, MIMO_VOICES, BAILIAN_VOICES, OPENAI_VOICES,
  localeLabel,
} from './catalog.js'
import { toneMeta, edgeTonePitch, edgeToneVolume, toneNote } from './tone.js'

const execFileAsync = promisify(execFile)
const VOICE_CACHE_TTL = 6 * 60 * 60 * 1000
const voiceCache = new Map()
export function clearVoiceCache() { voiceCache.clear() }

export function clampSpeed(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 1
  return Math.min(2, Math.max(0.5, n))
}

const errText = (err) => (err instanceof Error ? err.message : String(err))

function readCache(key, refresh) {
  if (refresh) return null
  const hit = voiceCache.get(key)
  if (!hit) return null
  if (Date.now() - hit.at > VOICE_CACHE_TTL) { voiceCache.delete(key); return null }
  return hit.value
}
function writeCache(key, value) { voiceCache.set(key, { at: Date.now(), value }) }

async function fetchTimed(url, opts, timeout) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), Math.max(1000, timeout || 60000))
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal })
  } catch (err) {
    if (err?.name === 'AbortError') throw new Error(`请求超时（${Math.round((timeout || 60000) / 1000)}s）`)
    const cause = err?.cause?.code || err?.cause?.message || ''
    throw new Error(`网络请求失败：${errText(err)}${cause ? `（${cause}）` : ''}`)
  } finally {
    clearTimeout(timer)
  }
}

async function bodySnippet(res) {
  try { return (await res.text()).replace(/\s+/g, ' ').trim().slice(0, 400) } catch { return '' }
}

/** 从 JSON 里抠出可读错误信息（各家错误体结构不同） */
function jsonErrorHint(text) {
  try {
    const j = JSON.parse(text)
    const candidates = [
      j?.error?.message, typeof j?.error === 'string' ? j.error : '', j?.message, j?.msg,
      j?.ResponseMetadata?.Error?.Message, j?.output?.message, j?.error?.code,
    ]
    const hit = candidates.find((v) => typeof v === 'string' && v.trim())
    return hit ? hit.trim().slice(0, 300) : ''
  } catch { return '' }
}

function sortVoices(voices) {
  const rank = (v) => {
    const l = String(v.lang || '').toLowerCase()
    if (l === 'zh-cn' || l.includes('普通话') || l.includes('中文')) return 0
    if (l.startsWith('zh')) return 1
    return 2
  }
  return [...voices].sort((a, b) => rank(a) - rank(b) || String(a.lang || '').localeCompare(String(b.lang || '')) || String(a.id).localeCompare(String(b.id)))
}

// ═══════════════════════════ 1. 微软 Edge（免费） ═══════════════════════════

const BING_VOICES_URL = 'https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/voices/list?trustedclienttoken=6A5AA1D4EAFF4E9FB37E23D68491D6F4'

function edgeVoiceEntry(id, gender, descParts) {
  const locale = String(id).split('-').slice(0, 2).join('-')
  const shortRaw = String(id).split('-').slice(-1)[0] || id
  const short = shortRaw.replace(/Neural$/, '')
  const friendly = EDGE_FRIENDLY_NAMES[shortRaw]
  const tags = descParts.join(' ').split(/[,，;；/]\s*/).map((s) => s.trim()).filter(Boolean)
  return {
    id,
    name: friendly ? `${friendly} · ${short}` : short,
    gender: gender === 'Female' ? '女' : gender === 'Male' ? '男' : '',
    lang: locale,
    langLabel: localeLabel(locale),
    desc: descParts.join(' / '),
    tags: [...new Set([localeLabel(locale), ...tags])].filter(Boolean),
  }
}

export function parseEdgeCliVoices(stdout) {
  const out = []
  const seen = new Set()
  for (const line of String(stdout || '').split(/\r?\n/)) {
    const m = line.match(/^(\S+Neural)\s+(Female|Male)\s+(.*)$/)
    if (!m || seen.has(m[1])) continue
    seen.add(m[1])
    const parts = m[3].trim().split(/\s{2,}/).map((s) => s.trim()).filter(Boolean)
    out.push(edgeVoiceEntry(m[1], m[2], parts))
  }
  return out
}

export function parseBingVoices(json) {
  const out = []
  const seen = new Set()
  for (const item of Array.isArray(json) ? json : []) {
    const id = String(item?.ShortName || '')
    if (!id || seen.has(id)) continue
    seen.add(id)
    const cats = Array.isArray(item?.VoiceTag?.ContentCategories) ? item.VoiceTag.ContentCategories : []
    const pers = Array.isArray(item?.VoiceTag?.VoicePersonalities) ? item.VoiceTag.VoicePersonalities : []
    out.push(edgeVoiceEntry(id, item?.Gender, [...cats, ...pers].map(String)))
  }
  return out
}

async function synthesizeEdge(req, settings, paths) {
  const pct = Math.round((clampSpeed(req.speed) - 1) * 100)
  const rate = `${pct >= 0 ? '+' : ''}${pct}%`
  const tone = toneMeta(req.tone)
  const pitch = edgeTonePitch(settings.pitch || '+0Hz', tone)
  const volume = tone.id !== 'neutral' ? edgeToneVolume(tone) : '+0%'
  let msedge
  try {
    msedge = await import('msedge-tts')
  } catch (err) {
    throw new Error(`内置 msedge-tts 语音库加载失败，请重新安装插件（无需安装 edge-tts / Python）：${errText(err)}`)
  }
  const { MsEdgeTTS, OUTPUT_FORMAT } = msedge
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 20000, synthesisTimeoutMs: Math.max(20000, settings.timeout || 60000) })
  try {
    await tts.setMetadata(req.voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3)
    const { audioStream } = tts.toStream(req.text, { rate, pitch, volume })
    await pipeline(audioStream, createWriteStream(paths.mp3))
  } catch (failure) {
    throw new Error(`内置 Edge 语音合成失败：${errText(failure)}（请检查网络能否访问微软语音服务，或临时切换其他语音引擎）`)
  } finally {
    try { tts.close() } catch { /* ignore */ }
  }
  const info = await stat(paths.mp3).catch(() => null)
  if (!info || !info.isFile() || info.size === 0) throw new Error('内置 Edge 语音合成没有产出音频文件，请检查网络后重试')
  return { path: paths.mp3, ext: '.mp3', note: toneNote(tone, 'edge') }
}

async function listEdgeVoices(settings, { refresh } = {}) {
  const cached = readCache('edge', refresh)
  if (cached) return cached
  let voices = null
  const reasons = []
  try {
    const { MsEdgeTTS } = await import('msedge-tts')
    const tts = new MsEdgeTTS({ connectionTimeoutMs: 15000, synthesisTimeoutMs: 30000 })
    try {
      const raw = await tts.getVoices()
      voices = (Array.isArray(raw) ? raw : []).map((item) => edgeVoiceEntry(
        String(item?.ShortName || ''),
        item?.Gender,
        [...(Array.isArray(item?.VoiceTag?.ContentCategories) ? item.VoiceTag.ContentCategories : []), ...(Array.isArray(item?.VoiceTag?.VoicePersonalities) ? item.VoiceTag.VoicePersonalities : [])].map(String),
      )).filter((v) => v.id)
    } finally { try { tts.close() } catch { /* ignore */ } }
  } catch (err) {
    reasons.push(errText(err).slice(0, 120))
  }
  if (!voices || voices.length === 0) {
    try {
      const res = await fetchTimed(BING_VOICES_URL, { method: 'GET' }, 15000)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      voices = parseBingVoices(await res.json())
    } catch (err) {
      reasons.push(errText(err).slice(0, 120))
    }
  }
  let value
  if (voices && voices.length > 0) {
    const sorted = sortVoices(voices)
    const zh = sorted.filter((v) => String(v.lang || '').toLowerCase().startsWith('zh')).length
    value = {
      provider: 'edge', source: 'server', total: sorted.length, zhCount: zh, voices: sorted,
      note: `已通过内置 msedge-tts 向微软实时查询音色列表：共 ${sorted.length} 个音色，其中中文 ${zh} 个。可把任意 id 传给 voice，或输入关键字筛选（如 粤语 / 东北 / en-US）。`,
    }
  } else {
    value = {
      provider: 'edge', source: 'builtin', total: EDGE_BUILTIN_VOICES.length, zhCount: EDGE_BUILTIN_VOICES.length, voices: EDGE_BUILTIN_VOICES,
      note: `无法连接微软音色服务（${reasons.filter(Boolean).join('；') || '未知原因'}），已回退内置 ${EDGE_BUILTIN_VOICES.length} 个常用中文音色。`,
    }
  }
  writeCache('edge', value)
  return value
}

// ═══════════════════════════ 2. 豆包语音（火山引擎） ═══════════════════════════

const DOUBAO_DEFAULT_MODEL = 'doubao-seed-tts-3.0'
const DOUBAO_DEFAULT_BASE = 'https://voice.cn-beijing.volces.com'

function doubaoUrl(baseRaw, voice) {
  const base = String(baseRaw || DOUBAO_DEFAULT_BASE).trim().replace(/\/+$/, '')
  if (/\/streaming$/i.test(base)) return base
  if (base.includes('{voice}')) return base.replace('{voice}', encodeURIComponent(voice))
  if (/\/text-to-speech$/i.test(base)) return `${base}/${encodeURIComponent(voice)}/streaming`
  if (/\/text-to-speech\/[^/]+$/i.test(base)) return `${base}/streaming`
  return `${base}/api/v3/text-to-speech/${encodeURIComponent(voice)}/streaming`
}

export function buildDoubaoBody(req, settings) {
  const body = {
    text: req.text,
    model_id: String(settings.doubao?.model || DOUBAO_DEFAULT_MODEL),
    output_format: { format: 'mp3', sample_rate: 24000, bit_rate: 64000 },
    enable_subtitle: false,
  }
  const speed = clampSpeed(req.speed)
  const tone = toneMeta(req.tone)
  const vs = {}
  if (Math.abs(speed - 1) > 0.001) vs.speed = Number(speed.toFixed(2))
  if (tone.id !== 'neutral') {
    // 豆包 3.0 HTTP 流式 voice_settings：instructions 表达指令数组 / pitch(-12~12) / volume(0.5~2.0) / speed
    if (tone.instruction) vs.instructions = [tone.instruction]
    if (Number.isFinite(tone.semitone) && tone.semitone !== 0) vs.pitch = Math.max(-12, Math.min(12, Math.round(tone.semitone)))
    if (Number.isFinite(tone.volume) && Math.abs(tone.volume - 1) > 0.001) vs.volume = Math.max(0.5, Math.min(2, Number(tone.volume.toFixed(2))))
  }
  if (Object.keys(vs).length > 0) body.voice_settings = vs
  return body
}

/** 解析豆包 HTTP 单向流式 JSONL：audio 事件逐块 base64，拼接成完整 mp3 */
export function parseDoubaoJsonl(text) {
  const chunks = []
  let error = ''
  let audioEvents = 0
  for (const line of String(text || '').split(/\r?\n/)) {
    const t = line.trim()
    if (!t) continue
    let ev
    try { ev = JSON.parse(t) } catch { continue }
    if (ev.event === 'audio' && typeof ev.audio === 'string' && ev.audio) {
      chunks.push(Buffer.from(ev.audio, 'base64'))
      audioEvents += 1
    } else if (ev.event === 'error') {
      error = ev?.error?.message || ev?.message || JSON.stringify(ev).slice(0, 300)
    }
  }
  return { audio: Buffer.concat(chunks), audioEvents, error }
}

async function synthesizeDoubao(req, settings, paths) {
  const cfg = settings.doubao || {}
  if (!cfg.key) throw new Error('豆包语音未配置 API Key：请到设置页「语音合成」→ 选择「豆包语音（火山引擎）」→ 填写 API Key（火山引擎语音控制台获取）')
  const url = doubaoUrl(cfg.baseUrl, req.voice)
  const body = buildDoubaoBody(req, settings)
  const res = await fetchTimed(url, {
    method: 'POST',
    headers: { 'X-Api-Key': cfg.key, 'Content-Type': 'application/json', 'X-Request-Id': randomUUID() },
    body: JSON.stringify(body),
  }, settings.timeout)
  const text = await res.text()
  if (!res.ok) {
    const parsed = parseDoubaoJsonl(text)
    const hint = parsed.error || jsonErrorHint(text) || text.replace(/\s+/g, ' ').slice(0, 300)
    throw new Error(`豆包语音合成失败（HTTP ${res.status}）：${hint}`)
  }
  const parsed = parseDoubaoJsonl(text)
  if (parsed.error && parsed.audio.length === 0) throw new Error(`豆包语音合成失败：${parsed.error}`)
  if (parsed.audio.length === 0) {
    const hint = jsonErrorHint(text)
    throw new Error(`豆包语音没有返回音频${hint ? `：${hint}` : '（请确认音色 id 是 3.0 音色且账号已开通）'}`)
  }
  await writeFile(paths.mp3, parsed.audio)
  return { path: paths.mp3, ext: '.mp3', note: toneNote(toneMeta(req.tone), 'doubao') }
}

// ── 火山引擎 OpenAPI 签名（ListSpeakers 音色列表） ──
function hmacSha256(key, data) { return createHmac('sha256', key).update(data).digest() }
function sha256Hex(data) { return createHash('sha256').update(data).digest('hex') }

export function buildVolcSignedRequest({ accessKey, secretKey, action, version, body, region = 'cn-beijing', service = 'speech_saas_prod', host = 'open.volcengineapi.com', now = new Date() }) {
  const payload = JSON.stringify(body)
  const xDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const shortDate = xDate.slice(0, 8)
  const contentType = 'application/json; charset=utf-8'
  const payloadHash = sha256Hex(payload)
  const canonicalHeaders = `content-type:${contentType}\nhost:${host}\nx-content-sha256:${payloadHash}\nx-date:${xDate}\n`
  const signedHeaders = 'content-type;host;x-content-sha256;x-date'
  const query = `Action=${action}&Version=${version}`
  const canonicalRequest = ['POST', '/', query, canonicalHeaders, signedHeaders, payloadHash].join('\n')
  const scope = `${shortDate}/${region}/${service}/request`
  const stringToSign = ['HMAC-SHA256', xDate, scope, sha256Hex(canonicalRequest)].join('\n')
  const kDate = hmacSha256(secretKey, shortDate)
  const kRegion = hmacSha256(kDate, region)
  const kService = hmacSha256(kRegion, service)
  const kSigning = hmacSha256(kService, 'request')
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex')
  const authorization = `HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
  return {
    url: `https://${host}/?${query}`,
    headers: { 'Content-Type': contentType, 'X-Date': xDate, 'X-Content-Sha256': payloadHash, Authorization: authorization },
    body: payload,
  }
}

async function fetchDoubaoServerVoices(cfg, settings) {
  const resourceSets = [['seed-tts-3.0'], ['seed-tts-2.0'], ['seed-tts-1.0']]
  let lastErr = ''
  for (const ResourceIDs of resourceSets) {
    try {
      const signed = buildVolcSignedRequest({
        accessKey: cfg.accessKey, secretKey: cfg.secretKey, action: 'ListSpeakers', version: '2025-05-20',
        body: { ResourceIDs, Page: 1, Limit: 100 },
      })
      const res = await fetchTimed(signed.url, { method: 'POST', headers: signed.headers, body: signed.body }, 20000)
      const text = await res.text()
      if (!res.ok) { lastErr = `HTTP ${res.status} ${jsonErrorHint(text) || text.slice(0, 120)}`; continue }
      const json = JSON.parse(text)
      const apiErr = json?.ResponseMetadata?.Error
      if (apiErr) { lastErr = apiErr.Message || apiErr.Code || 'OpenAPI 返回错误'; continue }
      const speakers = Array.isArray(json?.Result?.Speakers) ? json.Result.Speakers : []
      if (speakers.length === 0) { lastErr = `ResourceIDs=${ResourceIDs.join(',')} 返回 0 个音色`; continue }
      const voices = speakers.map((s) => {
        const id = String(s?.VoiceType || '').trim()
        const labels = [...(Array.isArray(s?.NormalLabels) ? s.NormalLabels : []), ...(Array.isArray(s?.SpecialLabels) ? s.SpecialLabels : [])].map(String)
        const langCode = String(s?.Languages?.[0]?.Language || '')
        return {
          id, name: String(s?.Name || id), gender: String(s?.Gender || ''),
          lang: langCode, langLabel: langCode.startsWith('zh') ? '中文' : langCode || '',
          desc: [String(s?.Description || ''), labels.join('、')].filter(Boolean).join('；').slice(0, 120),
          tags: ['豆包', String(s?.ResourceID || ResourceIDs[0]), ...labels].filter(Boolean),
        }
      }).filter((v) => v.id)
      return { voices, total: Number(json?.Result?.Total) || voices.length, resource: ResourceIDs[0] }
    } catch (err) { lastErr = errText(err).slice(0, 160) }
  }
  throw new Error(lastErr || '未知错误')
}

async function listDoubaoVoices(settings, { refresh } = {}) {
  const cfg = settings.doubao || {}
  const hasAk = Boolean(cfg.accessKey && cfg.secretKey)
  const cacheKey = hasAk ? `doubao:${cfg.accessKey.slice(0, 8)}` : 'doubao'
  const cached = readCache(cacheKey, refresh)
  if (cached) return cached
  let value
  if (hasAk) {
    try {
      const r = await fetchDoubaoServerVoices(cfg, settings)
      value = {
        provider: 'doubao', source: 'server', total: r.total, voices: sortVoices(r.voices),
        note: `已通过火山引擎 OpenAPI（ListSpeakers，${r.resource}）查询账号可用音色，本页展示前 ${r.voices.length} 个（共 ${r.total} 个）。`,
      }
    } catch (err) {
      value = {
        provider: 'doubao', source: 'builtin', total: DOUBAO_VOICES.length, voices: DOUBAO_VOICES,
        note: `向火山引擎查询音色失败（${errText(err).slice(0, 160)}），已回退内置豆包 3.0 音色表；也可直接手动输入任意 3.0 音色 id。`,
      }
    }
  } else {
    value = {
      provider: 'doubao', source: 'builtin', total: DOUBAO_VOICES.length, voices: DOUBAO_VOICES,
      note: `未填火山引擎 AccessKey / SecretKey，展示内置豆包 3.0 热门音色（${DOUBAO_VOICES.length} 个）；填上后可向服务器查询账号全部可用音色，也可直接手动输入任意 3.0 音色 id。`,
    }
  }
  writeCache(cacheKey, value)
  return value
}

// ═══════════════════════════ 3. 小米 MiMo ═══════════════════════════

const MIMO_DEFAULT_BASE = 'https://api.xiaomimimo.com/v1/chat/completions'
const MIMO_DEFAULT_MODEL = 'mimo-v2.5-tts'

function mimoUrl(baseRaw) {
  const base = String(baseRaw || MIMO_DEFAULT_BASE).trim().replace(/\/+$/, '')
  if (/\/chat\/completions$/i.test(base)) return base
  if (/\/v1$/i.test(base)) return `${base}/chat/completions`
  return `${base}/v1/chat/completions`
}

export function buildMimoInstruction(speed, tone) {
  const s = clampSpeed(speed)
  const pace = s >= 1.2 ? '语速明显偏快，像急着分享好消息。' : s >= 1.06 ? '语速略快一点。' : s <= 0.8 ? '语速明显放慢，慢慢地说。' : s <= 0.94 ? '语速稍微放慢一点。' : ''
  const t = toneMeta(tone)
  const mood = t.id !== 'neutral' && t.instruction ? `语气要求：${t.instruction}，把这种情绪自然地表现出来。` : ''
  return `用自然、口语化的日常聊天语气朗读下面这段话，就像给朋友发一条语音消息一样亲切。${pace}${mood}`
}

export function buildMimoBody(req, settings) {
  const model = String(settings.mimo?.model || MIMO_DEFAULT_MODEL)
  const isDesign = /voicedesign/i.test(model)
  const isClone = /voiceclone/i.test(model)
  const voice = req.voice || 'mimo_default'
  const instruction = buildMimoInstruction(req.speed, req.tone)
  const userContent = isDesign ? `${voice && voice !== 'mimo_default' ? `音色描述：${voice}。` : ''}${instruction}` : instruction
  const audio = isDesign ? { format: 'mp3' } : { format: 'mp3', voice }
  const messages = [{ role: 'user', content: userContent }]
  // voiceclone 模型需要 voice 字段为音频样本 base64，这里不做在线复刻，保持最小可用
  if (isClone) audio.voice = voice
  messages.push({ role: 'assistant', content: req.text })
  return { model, messages, audio, stream: false }
}

async function synthesizeMimo(req, settings, paths) {
  const cfg = settings.mimo || {}
  if (!cfg.key) throw new Error('小米 MiMo 未配置 API Key：请到设置页「语音合成」→ 选择「小米 MiMo」→ 填写 API Key（Xiaomi MiMo 开放平台获取）')
  const url = mimoUrl(cfg.baseUrl)
  const body = buildMimoBody(req, settings)
  const res = await fetchTimed(url, {
    method: 'POST',
    headers: { 'api-key': cfg.key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }, settings.timeout)
  const text = await res.text()
  if (!res.ok) throw new Error(`MiMo 语音合成失败（HTTP ${res.status}）：${jsonErrorHint(text) || text.replace(/\s+/g, ' ').slice(0, 300)}`)
  let json
  try { json = JSON.parse(text) } catch { throw new Error('MiMo 返回的不是 JSON：' + text.slice(0, 200)) }
  const data = json?.choices?.[0]?.message?.audio?.data
  if (typeof data !== 'string' || data.length === 0) {
    const hint = json?.error?.message || json?.message || ''
    throw new Error(`MiMo 没有返回音频数据${hint ? `：${hint}` : '（请检查模型 id 与音色是否匹配）'}`)
  }
  await writeFile(paths.mp3, Buffer.from(String(data).replace(/^data:[^,]*,/, ''), 'base64'))
  const tone = toneMeta(req.tone)
  const notes = []
  if (Math.abs(clampSpeed(req.speed) - 1) > 0.001) notes.push('MiMo 语速由自然语言指令控制，为近似效果（未做 ffmpeg 二次变速）')
  if (tone.id !== 'neutral') notes.push(toneNote(tone, 'mimo'))
  return { path: paths.mp3, ext: '.mp3', note: notes.join('；') }
}

async function listMimoVoices() {
  return {
    provider: 'mimo', source: 'builtin', total: MIMO_VOICES.length, voices: MIMO_VOICES,
    note: '小米 MiMo 官方预置音色共 9 项（含默认 mimo_default），官方没有开放音色列表接口；使用 voicedesign 模型时，voice 可填任意音色描述文字。',
  }
}

// ═══════════════════════════ 4. 阿里云百炼（DashScope） ═══════════════════════════

const BAILIAN_DEFAULT_BASE = 'https://dashscope.aliyuncs.com'
const BAILIAN_DEFAULT_MODEL = 'qwen3-tts-flash'

function bailianEndpoint(cfg, model) {
  const base = String(cfg.baseUrl || BAILIAN_DEFAULT_BASE).trim().replace(/\/+$/, '')
  if (/\/services\//i.test(base)) return base
  if (/^(cosyvoice|qwen-audio)/i.test(model)) return `${base}/api/v1/services/audio/tts/SpeechSynthesizer`
  return `${base}/api/v1/services/aigc/multimodal-generation/generation`
}

/** 该百炼模型用什么字段传「语气」：qwen-audio/cosyvoice→input.instruction；带 instruct 的 qwen3 模型→input.instructions；其余不传 */
export function bailianToneKind(model) {
  const m = String(model || '')
  if (/^(cosyvoice|qwen-audio)/i.test(m)) return 'instruction'
  if (/instruct/i.test(m)) return 'instructions'
  return ''
}

export function buildBailianRequest(cfg, req) {
  const model = String(cfg.model || BAILIAN_DEFAULT_MODEL)
  const voice = req.voice || 'Cherry'
  const url = bailianEndpoint(cfg, model)
  const legacy = /^(cosyvoice|qwen-audio)/i.test(model)
  const body = legacy
    ? { model, input: { text: req.text, voice, format: 'wav', sample_rate: 24000 } }
    : { model, input: { text: req.text, voice, language_type: 'Auto' } }
  const tone = toneMeta(req.tone)
  const kind = bailianToneKind(model)
  if (tone.id !== 'neutral' && tone.instruction && kind) body.input[kind] = tone.instruction
  return { url, body, legacy, toneKind: tone.id !== 'neutral' ? kind : '' }
}

/** 用 ffmpeg atempo 对音频做变速（输出 mp3） */
async function ffmpegTempo(srcPath, outPath, speed, settings) {
  if (!settings.ffmpeg) throw new Error('未检测到外部安装的 FFmpeg，无法执行 atempo 变速（可在「格式转换与解码」配置外部 FFmpeg 路径）')
  await execFileAsync(settings.ffmpeg, [
    '-y', '-hide_banner', '-loglevel', 'error', '-i', srcPath,
    '-filter:a', `atempo=${clampSpeed(speed).toFixed(3)}`,
    '-codec:a', 'libmp3lame', '-q:a', '4', outPath,
  ], { timeout: Math.max(settings.timeout || 60000, 60000), maxBuffer: 4 * 1024 * 1024 })
  const info = await stat(outPath).catch(() => null)
  if (!info || !info.isFile() || info.size === 0) throw new Error('ffmpeg 变速输出为空')
}

async function synthesizeBailian(req, settings, paths) {
  const cfg = settings.bailian || {}
  if (!cfg.key) throw new Error('阿里云百炼未配置 API Key：请到设置页「语音合成」→ 选择「阿里云百炼 Qwen-TTS」→ 填写 DashScope API Key')
  const { url, body, legacy, toneKind } = buildBailianRequest(cfg, req)
  const post = async (payload) => {
    const r = await fetchTimed(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }, settings.timeout)
    return { res: r, text: await r.text() }
  }
  let payload = body
  let first = await post(payload)
  let toneFallbackNote = ''
  if (!first.res.ok && toneKind) {
    // 语气指令被接口拒绝（如 cosyvoice-v3-plus 系统音色要求固定格式指令）→ 去掉语气字段重试一次，保证还能出声
    const failStatus = first.res.status
    const retryBody = { ...body, input: { ...body.input } }
    delete retryBody.input.instruction
    delete retryBody.input.instructions
    const second = await post(retryBody)
    if (second.res.ok) {
      payload = retryBody
      first = second
      toneFallbackNote = `语气「${toneMeta(req.tone).label}」未生效：该模型/音色不接受自然语言语气指令（HTTP ${failStatus}），已按默认语气合成`
    }
  }
  void payload
  const { res, text } = first
  if (!res.ok) throw new Error(`百炼语音合成失败（HTTP ${res.status}）：${jsonErrorHint(text) || text.replace(/\s+/g, ' ').slice(0, 300)}`)
  let json
  try { json = JSON.parse(text) } catch { throw new Error('百炼返回的不是 JSON：' + text.slice(0, 200)) }
  if (json?.code && !json?.output) throw new Error(`百炼语音合成失败：${json.message || json.code}`)
  const audio = json?.output?.audio
  let buf = Buffer.alloc(0)
  let ext = legacy ? '.wav' : '.wav'
  if (audio && typeof audio.data === 'string' && audio.data.length > 0) {
    buf = Buffer.from(audio.data.replace(/^data:[^,]*,/, ''), 'base64')
  } else if (audio && typeof audio.url === 'string' && audio.url) {
    const audioRes = await fetchTimed(audio.url, { method: 'GET' }, settings.timeout)
    if (!audioRes.ok) throw new Error(`下载百炼返回的音频失败（HTTP ${audioRes.status}）`)
    buf = Buffer.from(await audioRes.arrayBuffer())
    const ct = String(audioRes.headers.get('content-type') || '').toLowerCase()
    if (ct.includes('mpeg') || ct.includes('mp3') || /\.mp3(\?|$)/i.test(audio.url)) ext = '.mp3'
    else if (ct.includes('ogg') || /\.ogg(\?|$)/i.test(audio.url)) ext = '.ogg'
    else ext = '.wav'
  }
  if (buf.length === 0) throw new Error('百炼没有返回音频（output.audio 为空）')
  const dest = ext === '.mp3' ? paths.mp3 : paths.base + ext
  await writeFile(dest, buf)
  const tone = toneMeta(req.tone)
  let tonePart = ''
  if (tone.id !== 'neutral') {
    if (toneFallbackNote) tonePart = toneFallbackNote
    else if (toneKind) tonePart = toneNote(tone, 'bailian')
    else tonePart = `语气「${tone.label}」未原生生效：模型 ${cfg.model || BAILIAN_DEFAULT_MODEL} 不支持语气指令，仅以语速近似（改用 qwen-audio-* / cosyvoice-* / qwen3-tts-instruct-* 模型可原生表达）`
  }
  const speed = clampSpeed(req.speed)
  if (Math.abs(speed - 1) > 0.001) {
    try {
      await ffmpegTempo(dest, paths.mp3, speed, settings)
      if (dest !== paths.mp3) await rm(dest, { force: true }).catch(() => {})
      return { path: paths.mp3, ext: '.mp3', note: [`语速 ${speed.toFixed(2)}x 已用 ffmpeg atempo 处理`, tonePart].filter(Boolean).join('；') }
    } catch (err) {
      return { path: dest, ext, note: [`语速 ${speed.toFixed(2)}x 未生效：ffmpeg 变速失败（${errText(err).slice(0, 120)}），已按原速输出`, tonePart].filter(Boolean).join('；') }
    }
  }
  return { path: dest, ext, note: tonePart }
}

async function listBailianVoices() {
  return {
    provider: 'bailian', source: 'builtin', total: BAILIAN_VOICES.length, voices: BAILIAN_VOICES,
    note: `百炼 Qwen-TTS 系统音色（整理自官方音色表，共 ${BAILIAN_VOICES.length} 个；官方没有开放音色列表接口）；复刻/设计音色的 voice id 可直接手动填入。`,
  }
}

// ═══════════════════════════ 5. 本地 GPT-SoVITS ═══════════════════════════

const GPT_DEFAULT_URL = 'http://127.0.0.1:9880'

export function looksLikeAudioPath(value) {
  const v = String(value || '').trim()
  return /[\\/]/.test(v) || /\.(wav|mp3|flac|ogg|m4a|aac)$/i.test(v)
}

/**
 * 解析 GPT-SoVITS 多音色预设。
 * 支持 JSON 数组：[{ "name": "猫娘", "refAudio": "D:\\ref\\cat.wav", "promptText": "…", "promptLang": "zh", "textLang": "zh" }]
 * 也支持逐行文本（| 或 ｜ 分隔）：音色名|参考音频路径|参考文本（可空）|参考语言（可空，默认 zh）
 */
export function parseGptPresets(raw, cfg = {}) {
  const presets = []
  const push = (p) => {
    const name = String(p.name ?? '').trim()
    const refAudio = String(p.refAudio ?? '').trim()
    if (!name || !refAudio) return
    if (presets.some((x) => x.name === name)) return
    presets.push({
      name, refAudio,
      promptText: String(p.promptText ?? '').trim(),
      promptLang: String(p.promptLang || cfg.promptLang || 'zh').trim() || 'zh',
      textLang: String(p.textLang || cfg.textLang || 'zh').trim() || 'zh',
    })
  }
  const text = String(raw ?? '').trim()
  if (text) {
    let parsedJson = null
    if (text.startsWith('[') || text.startsWith('{')) {
      try { parsedJson = JSON.parse(text) } catch { parsedJson = null }
    }
    if (Array.isArray(parsedJson)) {
      for (const e of parsedJson) {
        if (!e || typeof e !== 'object') continue
        push({
          name: e.name ?? e.id ?? e.voice ?? '', refAudio: e.refAudio ?? e.ref_audio_path ?? e.ref ?? e.audio ?? '',
          promptText: e.promptText ?? e.prompt_text ?? '', promptLang: e.promptLang ?? e.prompt_lang ?? '',
          textLang: e.textLang ?? e.text_lang ?? '',
        })
      }
    } else {
      for (const line of text.split(/\r?\n/)) {
        const t = line.trim()
        if (!t || t.startsWith('#')) continue
        const parts = t.split(/[|｜]/).map((s) => s.trim())
        if (parts.length < 2) continue
        push({ name: parts[0], refAudio: parts[1], promptText: parts[2] ?? '', promptLang: parts[3] ?? '', textLang: parts[4] ?? '' })
      }
    }
  }
  if (cfg.refAudio && !presets.some((p) => p.refAudio === String(cfg.refAudio).trim())) {
    presets.unshift({
      name: presets.some((p) => p.name === '默认') ? '预设1' : '默认',
      refAudio: String(cfg.refAudio).trim(),
      promptText: String(cfg.promptText ?? '').trim(),
      promptLang: String(cfg.promptLang || 'zh').trim() || 'zh',
      textLang: String(cfg.textLang || 'zh').trim() || 'zh',
    })
  }
  return presets
}

export function resolveGptVoice(voice, cfg) {
  const presets = parseGptPresets(cfg.voicesRaw, cfg)
  const wanted = String(voice ?? '').trim()
  if (wanted) {
    const hit = presets.find((p) => p.name === wanted)
    if (hit) return hit
    if (looksLikeAudioPath(wanted)) {
      return {
        name: basename(wanted), refAudio: wanted,
        promptText: String(cfg.promptText ?? ''), promptLang: String(cfg.promptLang || 'zh'), textLang: String(cfg.textLang || 'zh'),
      }
    }
    if (presets.length > 0 && wanted !== '默认') {
      throw new Error(`GPT-SoVITS 没有名为「${wanted}」的音色预设；已配置：${presets.map((p) => p.name).join('、')}（也可以用 tts_voices 查看）`)
    }
  }
  if (presets.length > 0) return presets[0]
  if (cfg.refAudio) {
    return { name: '默认', refAudio: String(cfg.refAudio), promptText: String(cfg.promptText ?? ''), promptLang: String(cfg.promptLang || 'zh'), textLang: String(cfg.textLang || 'zh') }
  }
  throw new Error('GPT-SoVITS 未配置参考音频：请在设置页「语音合成」→「本地 GPT-SoVITS」里填写「参考音频路径」，或在「多音色预设」里逐行添加「音色名|参考音频路径|参考文本」')
}

function gptUrl(baseRaw) {
  const base = String(baseRaw || GPT_DEFAULT_URL).trim().replace(/\/+$/, '')
  if (/\/tts$/i.test(base)) return base
  return `${base}/tts`
}

export function buildGptRequest(req, cfg, preset) {
  return {
    text: req.text,
    text_lang: preset.textLang || cfg.textLang || 'zh',
    ref_audio_path: preset.refAudio,
    prompt_text: preset.promptText ?? cfg.promptText ?? '',
    prompt_lang: preset.promptLang || cfg.promptLang || 'zh',
    text_split_method: 'cut5',
    batch_size: 1,
    media_type: 'wav',
    speed_factor: Number(clampSpeed(req.speed).toFixed(2)),
    streaming_mode: false,
  }
}

async function synthesizeGptSovits(req, settings, paths) {
  const cfg = settings.gptSovits || {}
  const preset = resolveGptVoice(req.voice, cfg)
  const url = gptUrl(cfg.url)
  const body = buildGptRequest(req, cfg, preset)
  let res
  try {
    res = await fetchTimed(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, settings.timeout)
  } catch (err) {
    throw new Error(`连接本地 GPT-SoVITS 失败（${url}）：${errText(err)}。请确认 api_v2.py 已启动且地址端口正确`)
  }
  const ct = String(res.headers.get('content-type') || '').toLowerCase()
  if (!res.ok) {
    const t = await bodySnippet(res)
    throw new Error(`GPT-SoVITS 合成失败（HTTP ${res.status}）：${jsonErrorHint(t) || t}`)
  }
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length === 0) throw new Error('GPT-SoVITS 没有返回音频数据')
  if (ct.includes('json') || ct.includes('text/')) {
    const t = buf.toString('utf8').slice(0, 300)
    throw new Error(`GPT-SoVITS 返回的不是音频：${jsonErrorHint(t) || t}`)
  }
  let ext = '.wav'
  if (ct.includes('mpeg') || ct.includes('mp3')) ext = '.mp3'
  else if (ct.includes('ogg')) ext = '.ogg'
  const dest = ext === '.mp3' ? paths.mp3 : paths.base + ext
  await writeFile(dest, buf)
  const tone = toneMeta(req.tone)
  return { path: dest, ext, note: [`GPT-SoVITS 音色预设：${preset.name}`, toneNote(tone, 'gptsovits')].filter(Boolean).join('；') }
}

async function listGptVoices(settings) {
  const cfg = settings.gptSovits || {}
  const presets = parseGptPresets(cfg.voicesRaw, cfg)
  const voices = presets.map((p) => ({
    id: p.name, name: p.name, gender: '', lang: p.textLang || 'zh', langLabel: p.textLang || 'zh',
    desc: `参考音频：${p.refAudio}${p.promptText ? `｜参考文本：${p.promptText.slice(0, 24)}` : ''}`,
    tags: ['本地', 'GPT-SoVITS', p.name],
  }))
  const note = voices.length > 0
    ? `GPT-SoVITS 没有音色列表接口，这里展示你在设置页配置的 ${voices.length} 个参考音频预设；voice 也可以直接填参考音频文件路径。`
    : '还没有配置 GPT-SoVITS 音色：请在设置页「语音合成」→「本地 GPT-SoVITS」填写参考音频路径，或在「多音色预设」里按「音色名|参考音频路径|参考文本（可空）|语言（可空）」逐行添加。'
  return { provider: 'gptsovits', source: 'config', total: voices.length, voices, note }
}

// ═══════════════════════════ 6. OpenAI 兼容（本地/自建） ═══════════════════════════

const OPENAI_DEFAULT_URL = 'http://127.0.0.1:8000/v1'

function openaiUrl(baseRaw) {
  const base = String(baseRaw || OPENAI_DEFAULT_URL).trim().replace(/\/+$/, '')
  if (/\/audio\/speech$/i.test(base)) return base
  if (/\/v1$/i.test(base)) return `${base}/audio/speech`
  return `${base}/v1/audio/speech`
}

export function buildOpenaiRequest(req, cfg) {
  const body = {
    model: String(cfg.model || 'tts-1'),
    input: req.text,
    voice: req.voice || 'alloy',
    response_format: 'mp3',
  }
  const speed = clampSpeed(req.speed)
  if (Math.abs(speed - 1) > 0.001) body.speed = Number(speed.toFixed(2))
  const tone = toneMeta(req.tone)
  if (tone.id !== 'neutral' && tone.instruction) body.instructions = tone.instruction
  return body
}

async function synthesizeOpenai(req, settings, paths) {
  const cfg = settings.openai || {}
  const url = openaiUrl(cfg.url)
  const headers = { 'Content-Type': 'application/json' }
  if (cfg.key) headers.Authorization = `Bearer ${cfg.key}`
  const post = async (payload) => {
    try {
      const r = await fetchTimed(url, { method: 'POST', headers, body: JSON.stringify(payload) }, settings.timeout)
      return { res: r, text: r.ok ? '' : await bodySnippet(r) }
    } catch (err) {
      throw new Error(`连接 OpenAI 兼容语音接口失败（${url}）：${errText(err)}。请确认本地服务已启动且地址正确`)
    }
  }
  let body = buildOpenaiRequest(req, cfg)
  let toneFallbackNote = ''
  let first = await post(body)
  if (!first.res.ok && body.instructions && (first.res.status === 400 || first.res.status === 422)) {
    // 很多本地 OpenAI 兼容服务不认 instructions 字段 → 去掉重试一次，保证还能出声
    const failStatus = first.res.status
    const { instructions: _drop, ...rest } = body
    const second = await post(rest)
    if (second.res.ok) {
      body = rest
      first = second
      toneFallbackNote = `语气「${toneMeta(req.tone).label}」未生效：该接口不接受 instructions 字段（HTTP ${failStatus}），已按默认语气合成`
    }
  }
  const { res } = first
  if (!res.ok) throw new Error(`OpenAI 兼容接口合成失败（HTTP ${res.status}）：${jsonErrorHint(first.text) || first.text}`)
  const ct = String(res.headers.get('content-type') || '').toLowerCase()
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length === 0) throw new Error('OpenAI 兼容接口没有返回音频数据')
  if (ct.includes('json')) {
    const t = buf.toString('utf8').slice(0, 300)
    throw new Error(`OpenAI 兼容接口返回的不是音频：${jsonErrorHint(t) || t}`)
  }
  let ext = '.mp3'
  if (ct.includes('wav')) ext = '.wav'
  else if (ct.includes('ogg') || ct.includes('opus')) ext = '.ogg'
  const dest = ext === '.mp3' ? paths.mp3 : paths.base + ext
  await writeFile(dest, buf)
  const tone = toneMeta(req.tone)
  let note = ''
  if (tone.id !== 'neutral' && body.instructions) note = toneNote(tone, 'openai')
  else if (tone.id !== 'neutral') note = toneFallbackNote
  return { path: dest, ext, note }
}

export function listOpenaiVoices(settings) {
  const cfg = settings.openai || {}
  const custom = String(cfg.voicesRaw || '').split(/[,，\n]/).map((s) => s.trim()).filter(Boolean)
  const voices = []
  const seen = new Set()
  for (const id of custom) {
    if (seen.has(id)) continue
    seen.add(id)
    const builtin = OPENAI_VOICES.find((v) => v.id.toLowerCase() === id.toLowerCase())
    voices.push(builtin ? { ...builtin, tags: ['自定义', ...builtin.tags] } : { id, name: id, gender: '', lang: '', langLabel: '自定义', desc: '自定义音色（来自设置页）', tags: ['自定义'] })
  }
  for (const v of OPENAI_VOICES) if (!seen.has(v.id)) voices.push(v)
  return {
    provider: 'openai', source: custom.length > 0 ? 'config' : 'builtin', total: voices.length, voices,
    note: custom.length > 0
      ? `已合并设置页填写的 ${custom.length} 个自定义音色与 OpenAI 通用音色名；OpenAI 兼容协议没有统一的音色列表接口。`
      : 'OpenAI 兼容协议没有统一的音色列表接口，这里展示通用音色名（实际以你的本地服务支持为准）；可在设置页「自定义音色」里补充，或在 voice 里直接填任意音色名。',
  }
}

// ═══════════════════════════ 路由 ═══════════════════════════

export function providerNeedsConfig(providerId, settings) {
  switch (providerId) {
    case 'edge': return { ready: true, missing: '' }
    case 'doubao': return settings.doubao?.key ? { ready: true, missing: '' } : { ready: false, missing: '缺少 API Key' }
    case 'mimo': return settings.mimo?.key ? { ready: true, missing: '' } : { ready: false, missing: '缺少 API Key' }
    case 'bailian': return settings.bailian?.key ? { ready: true, missing: '' } : { ready: false, missing: '缺少 API Key' }
    case 'gptsovits': {
      const cfg = settings.gptSovits || {}
      const hasPreset = parseGptPresets(cfg.voicesRaw, cfg).length > 0 || Boolean(cfg.refAudio)
      return hasPreset ? { ready: true, missing: '' } : { ready: false, missing: '未配置参考音频' }
    }
    case 'openai': {
      const cfg = settings.openai || {}
      const configured = Boolean(cfg.key || cfg.hasCustomUrl || (cfg.url && cfg.url !== 'http://127.0.0.1:8000/v1'))
      return configured ? { ready: true, missing: '' } : { ready: false, missing: '未配置接口地址或 API Key' }
    }
    default: return { ready: false, missing: '未知引擎' }
  }
}

/**
 * 合成入口：返回落盘文件路径（mp3 / wav / ogg），silk 转码由调用方完成。
 * @param {string} providerRaw
 * @param {{ text: string, voice?: string, speed?: number }} req
 * @param {object} settings resolveSettings() 输出
 * @param {{ base: string, stamp: string }} paths base=不含扩展名的输出路径前缀
 */
export async function synthesizeRaw(providerRaw, req, settings, paths) {
  const providerId = normalizeProvider(providerRaw, settings.provider || 'edge')
  const meta = providerMeta(providerId)
  if (!meta) throw new Error(`未知的语音引擎：${providerRaw}（可选：${TTS_PROVIDERS.map((p) => p.id).join(' / ')}）`)
  const voice = String(req.voice ?? '').trim() || defaultVoiceFor(providerId)
  const speed = clampSpeed(req.speed ?? settings.speed)
  const tone = toneMeta(req.tone)
  const fullPaths = { ...paths, mp3: `${paths.base}.mp3` }
  const request = { text: req.text, voice, speed, tone: tone.id }
  switch (providerId) {
    case 'edge': return { provider: providerId, voice, ...(await synthesizeEdge(request, settings, fullPaths)) }
    case 'doubao': return { provider: providerId, voice, ...(await synthesizeDoubao(request, settings, fullPaths)) }
    case 'mimo': return { provider: providerId, voice, ...(await synthesizeMimo(request, settings, fullPaths)) }
    case 'bailian': return { provider: providerId, voice, ...(await synthesizeBailian(request, settings, fullPaths)) }
    case 'gptsovits': return { provider: providerId, voice, ...(await synthesizeGptSovits(request, settings, fullPaths)) }
    case 'openai': return { provider: providerId, voice, ...(await synthesizeOpenai(request, settings, fullPaths)) }
    default: throw new Error(`未知的语音引擎：${providerId}`)
  }
}

export async function listVoices(providerRaw, settings, opts = {}) {
  const providerId = normalizeProvider(providerRaw, settings.provider || 'edge')
  const meta = providerMeta(providerId)
  if (!meta) throw new Error(`未知的语音引擎：${providerRaw}（可选：${TTS_PROVIDERS.map((p) => p.id).join(' / ')}）`)
  let res
  switch (providerId) {
    case 'edge': res = await listEdgeVoices(settings, opts); break
    case 'doubao': res = await listDoubaoVoices(settings, opts); break
    case 'mimo': res = await listMimoVoices(settings, opts); break
    case 'bailian': res = await listBailianVoices(settings, opts); break
    case 'gptsovits': res = await listGptVoices(settings, opts); break
    case 'openai': res = listOpenaiVoices(settings, opts); break
    default: throw new Error(`未知的语音引擎：${providerId}`)
  }
  return { provider: providerId, label: meta.label, speedMode: speedModeFor(providerId), speedNote: meta.speedNote, ...res }
}

export { TTS_PROVIDERS, defaultVoiceFor, speedModeFor, providerMeta, normalizeProvider }