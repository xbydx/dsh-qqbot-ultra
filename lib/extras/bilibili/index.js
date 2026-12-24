/**
 * Bilibili integration layer for the QQ bot.
 *
 * Layout:
 *   - transport: paced HTTP access, cookie handling and Bilibili envelopes
 *   - readers:   stateless helpers that turn API payloads/XML into plain data
 *   - views:     presentation helpers shared by the registered tools
 *   - apply():   binds per-plugin configuration and exposes the tool schemas
 */
import { setTimeout as delay } from 'node:timers/promises'
import { createUserMessage, BlockAssembler } from '@deepseek-ai/dsh-llm'

export const name = 'qqbot-bilibili-tool'
export const inject = ['tools']

const PLUGIN = 'qqbot-bilibili-tool'
const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
const SITE_ROOT = 'https://www.bilibili.com/'
const API_ROOT = 'https://api.bilibili.com'

const MATCHERS = {
  bv: /BV[0-9A-Za-z]{10}/,
  av: /av(\d+)/i,
  shortLink: /https?:\/\/b23\.tv\/[A-Za-z0-9]+/i,
  videoHref: /href="([^"]*?\/video\/(BV[0-9A-Za-z]{10})[^"]*)"/g,
  danmakuTag: /<d p="([^"]*)">([\s\S]*?)<\/d>/g,
}

const ROUTES = {
  view: `${API_ROOT}/x/web-interface/view`,
  danmaku: `${API_ROOT}/x/v1/dm/list.so`,
  replies: `${API_ROOT}/x/v2/reply`,
  replyThread: `${API_ROOT}/x/v2/reply/reply`,
  player: `${API_ROOT}/x/player/v2`,
  videoshot: `${API_ROOT}/x/player/videoshot`,
  search: 'https://search.bilibili.com/all',
  ranking: `${API_ROOT}/x/web-interface/ranking/v2`,
}

const MAX_SNAPSHOT_COUNT = 4000
const MAX_SPRITE_BYTES = 8 * 1024 * 1024

/**
 * One transport object lives for the module lifetime so that pacing and the
 * acquired buvid cookie are shared by every caller, including exported helpers.
 */
class BiliTransport {
  constructor() {
    this.lastRequestAt = 0
    this.buvidCookie = ''
  }

  async waitForTurn(intervalMs = 400) {
    const sleepFor = this.lastRequestAt + intervalMs - Date.now()
    if (sleepFor > 0) await delay(sleepFor)
    this.lastRequestAt = Date.now()
  }

  composeHeaders(extra = {}) {
    const headers = {
      'user-agent': BROWSER_UA,
      referer: SITE_ROOT,
      'accept-language': 'zh-CN,zh;q=0.9',
      accept: 'application/json, text/plain, */*',
      ...extra,
    }
    const cookies = []
    const session = process.env.BILIBILI_SESSDATA || ''
    if (session) cookies.push(`SESSDATA=${session}`)
    if (this.buvidCookie) cookies.push(this.buvidCookie)
    if (cookies.length) headers.cookie = cookies.join('; ')
    return headers
  }

  /** Issue one paced GET; callers decide how to interpret the response. */
  async get(url, timeoutMs, accept) {
    await this.waitForTurn()
    const headers = accept ? this.composeHeaders({ accept }) : this.composeHeaders()
    return fetch(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) })
  }

  async json(url, timeoutMs) {
    const response = await this.get(url, timeoutMs)
    if (!response.ok) throw new Error(`B站接口 HTTP ${response.status}`)
    const envelope = await response.json()
    if (typeof envelope?.code !== 'number') throw new Error('B站接口返回非 JSON 信封')
    if (envelope.code !== 0) throw new Error(`B站接口错误 ${envelope.code}: ${envelope.message || ''}`)
    return envelope.data
  }

  async text(url, timeoutMs) {
    const response = await this.get(url, timeoutMs, 'application/xml,text/xml,*/*')
    if (!response.ok) throw new Error(`B站接口 HTTP ${response.status}`)
    return await response.text()
  }

  /** Best-effort buvid3 acquisition for the public search page. */
  async acquireBuvid(timeoutMs) {
    if (this.buvidCookie) return
    try {
      const response = await this.get(SITE_ROOT, timeoutMs)
      const raw = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : []
      const entry = raw.find(cookie => String(cookie).startsWith('buvid3='))
      if (entry) this.buvidCookie = String(entry).split(';')[0]
    } catch {
      // Searching without buvid3 is still worth a try.
    }
  }
}

const transport = new BiliTransport()

function decodeXml(input) {
  const table = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#x27;': "'" }
  let decoded = String(input)
  for (const entity of Object.keys(table)) decoded = decoded.split(entity).join(table[entity])
  return decoded
}

const pad2 = value => String(value).padStart(2, '0')

function formatDuration(rawSeconds) {
  const total = Number(rawSeconds) || 0
  const parts = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
  return parts[0] > 0 ? `${parts[0]}:${pad2(parts[1])}:${pad2(parts[2])}` : `${parts[1]}:${pad2(parts[2])}`
}

function formatDate(rawTimestamp) {
  const stamp = Number(rawTimestamp) * 1000
  if (!Number.isFinite(stamp)) return ''
  const date = new Date(stamp)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10)
}

function formatCount(rawCount) {
  const scale = [[1e8, '亿'], [1e4, '万']].find(([unit]) => (Number(rawCount) || 0) >= unit)
  if (!scale) return String(Number(rawCount) || 0)
  return `${((Number(rawCount) || 0) / scale[0]).toFixed(1)}${scale[1]}`
}

/** Resolve any accepted video identifier into { kind, id }. */
export async function resolveTarget(input, timeoutMs) {
  let value = String(input ?? '').trim()
  if (!value) throw new Error('请给 B 站视频链接、BV 号或 av 号')
  if (/^b23\.tv\//i.test(value)) value = `https://${value}`
  const shortUrl = value.match(MATCHERS.shortLink)?.[0]
  if (shortUrl) {
    const landing = await transport.get(shortUrl, timeoutMs)
    value = landing.url || value
  }
  const bvid = value.match(MATCHERS.bv)?.[0]
  if (bvid) return { kind: 'bvid', id: bvid }
  const aid = value.match(MATCHERS.av)?.[1]
  if (aid) return { kind: 'aid', id: String(aid) }
  throw new Error('没能从输入里找到 BV 号 / av 号 / B 站视频链接')
}

export async function getVideo(target, timeoutMs) {
  const key = target.kind === 'bvid' ? 'bvid' : 'aid'
  const url = `${ROUTES.view}?${key}=${encodeURIComponent(target.id)}`
  return await transport.json(url, timeoutMs)
}

function foldTitle(text) {
  return String(text ?? '').replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase()
}

/** Share of the query's non-overlapping bigrams found in the title. */
function titleScore(query, title) {
  const needle = foldTitle(query)
  const candidate = foldTitle(title)
  if (!needle || !candidate) return 0
  if (candidate.includes(needle) || needle.includes(candidate)) return 1
  const bigrams = new Set()
  for (let offset = 0; offset < needle.length - 1; offset += 2) {
    bigrams.add(needle.slice(offset, offset + 2))
  }
  if (bigrams.size === 0) return 0
  const hits = [...bigrams].filter(pair => candidate.includes(pair)).length
  return hits / bigrams.size
}

export async function searchBili(keyword, limit, timeoutMs) {
  const query = String(keyword ?? '').trim()
  if (!query) throw new Error('bili_search: keyword 不能为空')
  await transport.acquireBuvid(timeoutMs)
  const html = await transport.text(`${ROUTES.search}?keyword=${encodeURIComponent(query)}`, timeoutMs)

  const discovered = []
  const visited = new Set()
  for (const match of html.matchAll(MATCHERS.videoHref)) {
    const bvid = match[2]
    if (!bvid || visited.has(bvid)) continue
    visited.add(bvid)
    discovered.push(bvid)
  }
  if (discovered.length === 0) return []

  const maxLookups = Math.min(Math.max(limit + 4, 6), 12)
  const settled = []
  for (const bvid of discovered.slice(0, maxLookups)) {
    try {
      const info = await getVideo({ kind: 'bvid', id: bvid }, timeoutMs)
      settled.push({
        bvid,
        title: info.title,
        up: info.owner?.name ?? '',
        view: Number(info.stat?.view) || 0,
        score: titleScore(query, info.title),
      })
    } catch {
      // Skip the candidate; the remaining lookups still run sequentially.
    }
  }
  return settled
    .sort((a, b) => b.score - a.score || b.view - a.view)
    .slice(0, limit)
}

function choosePage(video, target) {
  const entries = Array.isArray(video.pages) ? video.pages : []
  const ordinal = Number(target.page) || 1
  const selected = entries[ordinal - 1] || entries[0]
  return { cid: selected?.cid ?? video.cid, page: selected?.page ?? 1, part: selected?.part ?? '' }
}

function clampInt(raw, fallback, lower, upper) {
  return Math.min(Math.max(Number(raw) || fallback, lower), upper)
}

export async function getDanmaku(cid, limit, mode, timeoutMs) {
  const xml = await transport.text(`${ROUTES.danmaku}?oid=${encodeURIComponent(cid)}`, timeoutMs)
  const captured = []
  for (const match of xml.matchAll(MATCHERS.danmakuTag)) {
    const content = decodeXml(match[2]).trim()
    if (content) captured.push({ text: content, p: match[1] })
    if (captured.length >= MAX_SNAPSHOT_COUNT) break
  }

  const occurrences = new Map()
  for (const entry of captured) {
    occurrences.set(entry.text, (occurrences.get(entry.text) || 0) + 1)
  }
  const wanted = clampInt(limit, 25, 1, 50)
  const frequent = [...occurrences.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, wanted)
    .map(([text, count]) => ({ text, count }))
  const recent = captured.slice(-Math.min(10, wanted)).map(entry => entry.text)
  const includeAll = mode === 'full' || (mode !== 'sample' && captured.length <= 300)
  const result = { total: captured.length, top: frequent, recent, full: includeAll ? captured.map(entry => entry.text) : undefined, mode: includeAll ? 'full' : 'sample' }
  return result
}

function replyText(reply) {
  return reply?.content?.message ?? ''
}

function replyAuthor(reply) {
  return reply?.member?.uname ?? ''
}

async function nestedReplies(aid, rootId, replyLimit, timeoutMs) {
  const url = `${ROUTES.replyThread}?type=1&oid=${encodeURIComponent(aid)}&root=${encodeURIComponent(rootId)}&ps=${Math.min(replyLimit, 10)}&pn=1`
  const thread = await transport.json(url, timeoutMs)
  const rows = (thread.replies || []).slice(0, replyLimit)
  return rows.map(child => ({ user: replyAuthor(child), text: replyText(child), like: Number(child.like) || 0 }))
}

export async function getComments(aid, limit, replyLimit, timeoutMs) {
  const pageSize = Math.min(limit, 50)
  const listUrl = `${ROUTES.replies}?type=1&oid=${encodeURIComponent(aid)}&sort=2&ps=${pageSize}&pn=1`
  const firstPage = await transport.json(listUrl, timeoutMs)
  const feed = [...(firstPage.top_replies || []), ...(firstPage.replies || [])]
  const knownIds = new Set()
  const collected = []

  for (const reply of feed) {
    const rpid = String(reply.rpid ?? '')
    if (rpid) {
      if (knownIds.has(rpid)) continue
      knownIds.add(rpid)
    }
    const entry = {
      user: replyAuthor(reply),
      text: replyText(reply),
      like: Number(reply.like) || 0,
      replies: Number(reply.rcount) || 0,
    }
    entry.nested = []
    if (replyLimit > 0 && Number(reply.rcount) > 0) {
      // Thread failures are tolerated; the top-level comment stays.
      entry.nested = await nestedReplies(aid, rpid, replyLimit, timeoutMs).catch(() => [])
    }
    collected.push(entry)
  }

  collected.sort((a, b) => b.like - a.like)
  const total = Number(firstPage.page?.count) || collected.length
  return { total, list: collected.slice(0, limit) }
}

function subtitleUnavailable(reason) {
  return { available: false, reason }
}

export async function getSubtitles(aid, cid, lang, maxChars, timeoutMs) {
  const playerUrl = `${ROUTES.player}?aid=${encodeURIComponent(aid)}&cid=${encodeURIComponent(cid)}`
  const info = await transport.json(playerUrl, timeoutMs)
  const tracks = info.subtitle?.subtitles || []
  if (tracks.length === 0) return subtitleUnavailable('没有可访问的字幕轨（可能视频没字幕，或需要登录 BILIBILI_SESSDATA）')
  const wantedLang = String(lang || 'zh-CN').toLowerCase()
  const chosen = tracks.find(track => String(track.lan || '').toLowerCase() === wantedLang) || tracks[0]
  let trackUrl = String(chosen.subtitle_url || '')
  if (trackUrl.startsWith('//')) trackUrl = `https:${trackUrl}`
  if (!trackUrl) return subtitleUnavailable('字幕轨没有下载地址')

  const response = await transport.get(trackUrl, timeoutMs, 'application/json,*/*')
  if (!response.ok) return subtitleUnavailable(`字幕下载 HTTP ${response.status}`)
  const document = await response.json()
  const cues = (document.body || [])
    .map(cue => String(cue.content ?? '').trim())
    .filter(Boolean)
  const joined = cues.join('\n')
  const clipped = joined.length > maxChars
  const text = clipped ? joined.slice(0, maxChars) : joined
  return { available: true, language: chosen.lan_doc || chosen.lan || '', text, truncated: clipped, lines: cues.length }
}

export async function getVideoShot(aid, cid, timeoutMs) {
  const shotUrl = `${ROUTES.videoshot}?aid=${encodeURIComponent(aid)}&cid=${encodeURIComponent(cid)}&index=1`
  const shot = await transport.json(shotUrl, timeoutMs)
  const images = (shot.image || []).map(path => String(path).startsWith('//') ? `https:${path}` : String(path))
  return { images, xLen: shot.img_x_len, yLen: shot.img_y_len, xSize: shot.img_x_size, ySize: shot.img_y_size }
}

export async function fetchJson(url, timeoutMs) {
  return await transport.json(url, timeoutMs)
}

function renderIdentity(video, page) {
  const output = [
    `【视频】${video.title}`,
    `BV: ${video.bvid}  AV: ${video.aid}  分P: ${page.page}${page.part ? ` ${page.part}` : ''}  时长: ${formatDuration(video.duration)}  发布: ${formatDate(video.pubdate)}`,
    `UP: ${video.owner?.name ?? ''}  分区: ${video.tname || video.tname_v2 || ''}`,
  ]
  const stat = video.stat
  output.push(
    `播放: ${formatCount(stat?.view)}  弹幕: ${formatCount(stat?.danmaku)}  评论: ${formatCount(stat?.reply)}  点赞: ${formatCount(stat?.like)}  投币: ${formatCount(stat?.coin)}  收藏: ${formatCount(stat?.favorite)}  分享: ${formatCount(stat?.share)}`,
  )
  if (video.desc) output.push(`简介: ${String(video.desc).trim().slice(0, 900)}`)
  if (Array.isArray(video.pages) && video.pages.length > 1) {
    const labels = video.pages.slice(0, 10).map(entry => `P${entry.page} ${entry.part || ''}`).join(' | ')
    output.push(`分P: ${labels}${video.pages.length > 10 ? ' ...' : ''}`)
  }
  return output
}

function renderDanmaku(danmaku) {
  const label = danmaku.mode === 'full' ? '全量' : '样本'
  const block = ['', `【弹幕】共 ${danmaku.total} 条（${label}）`]
  if (danmaku.full) {
    block.push(danmaku.full.join(' ｜ ').slice(0, 9000))
    return block
  }
  const frequent = danmaku.top
    .map(item => `${item.text}${item.count > 1 ? `×${item.count}` : ''}`)
    .join(' ｜ ')
  block.push(`高频: ${frequent || '（无）'}`)
  if (danmaku.recent.length) block.push(`近期: ${danmaku.recent.join(' ｜ ')}`)
  return block
}

function squashWhitespace(value) {
  return String(value).replace(/\s+/g, ' ')
}

function renderComments(comments) {
  const block = ['', `【热评】共 ${formatCount(comments.total)} 条，取前 ${comments.list.length} 条（含楼中楼样本）`]
  for (const comment of comments.list) {
    block.push(`- ${comment.user}（👍${formatCount(comment.like)}）: ${squashWhitespace(comment.text).slice(0, 220)}`)
    for (const reply of comment.nested || []) {
      block.push(`  ↳ ${reply.user}（👍${formatCount(reply.like)}）: ${squashWhitespace(reply.text).slice(0, 160)}`)
    }
  }
  return block
}

function renderSubtitles(subtitles) {
  const block = ['', '【字幕】']
  if (subtitles.available) {
    const clipped = subtitles.truncated ? '，已截断' : ''
    block.push(`(${subtitles.language || '字幕'}，${subtitles.lines} 行${clipped})`, subtitles.text)
  } else {
    block.push(subtitles.reason)
  }
  return block
}

function renderRead(video, page, details, include) {
  const lines = renderIdentity(video, page)
  if (include.includes('danmaku') && details.danmaku) lines.push(...renderDanmaku(details.danmaku))
  if (include.includes('comments') && details.comments) lines.push(...renderComments(details.comments))
  if (include.includes('subtitles') && details.subtitles) lines.push(...renderSubtitles(details.subtitles))
  return lines.join('\n').slice(0, 18000)
}

const DEFAULT_FRAME_PROMPT = '这是 B 站视频的低分辨率缩略图拼图，按时间顺序排列（可能为 10x10 网格）。只描述你能明确看到的画面/人物/场景/大块文字；看不清的名单、比分、具体数字一律说“看不清”，不要猜。不要逐格复述。'

function streamFailure(finish) {
  if (finish?.kind === 'error' || finish?.kind === 'aborted') {
    return new Error(finish.failure?.message || 'vision call failed')
  }
  return undefined
}

function isVisionReady(services) {
  return Boolean(services?.llm?.stream && services?.attachments?.saveImage)
}

async function inspectFrames(args, exec, settings, services) {
  const { llm, attachments } = services
  if (!isVisionReady(services)) return { text: '当前宿主没有 llm/attachments 服务，无法调用视觉模型。' }

  const target = await resolveTarget(args.target, settings.timeoutMs)
  const video = await getVideo(target, settings.timeoutMs)
  const page = choosePage(video, target)
  const shot = await getVideoShot(video.aid, page.cid, settings.timeoutMs)
  if (shot.images.length === 0) return { text: '这个视频没有可用的缩略图拼图（videoshot 为空）。' }

  const sprite = await transport.get(shot.images[0], settings.timeoutMs, 'image/jpeg,image/*,*/*')
  if (!sprite.ok) return { text: `缩略图下载失败 HTTP ${sprite.status}` }
  const bytes = await sprite.arrayBuffer()
  if (bytes.byteLength > MAX_SPRITE_BYTES) return { text: '缩略图拼图过大，已跳过。' }
  const imageRef = await attachments.saveImage({
    data: new Uint8Array(bytes),
    mediaType: 'image/jpeg',
    name: 'bili-videoshot.jpg',
  })

  const content = [{ type: 'image', attachment: imageRef }, { type: 'text', text: String(args.prompt || DEFAULT_FRAME_PROMPT) }]
  const request = createUserMessage({ content, source: { kind: 'plugin', plugin: 'im-qqbot' } })
  const assembler = new BlockAssembler()
  const chunks = llm.stream({
    provider: settings.visionProvider,
    model: settings.visionModel,
    messages: [request],
    maxTokens: settings.visionMaxTokens,
    signal: exec.signal,
  })
  for await (const chunk of chunks) assembler.push(chunk)

  const failure = streamFailure(assembler.finish)
  if (failure) throw failure
  const description = assembler.blocks()
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join(' ')
    .trim()
  const notice = '【注意】以下是低分辨率缩略图拼图的视觉概述，画面文字/比分/名单可能看不清，不要当作事实。\n\n'
  return { text: notice + (description || '视觉模型没有返回文字。') }
}

function formatSearch(keyword, hits) {
  if (hits.length === 0) return `【B站搜索】${keyword}\n没搜到匹配视频。`
  const rows = hits.map((hit, position) => {
    const score = (hit.score * 100).toFixed(0)
    return `${position + 1}. ${hit.title} ｜ ${hit.bvid} ｜ UP ${hit.up} ｜ 播放 ${formatCount(hit.view)} ｜ 匹配 ${score}%`
  })
  if (hits[0].score < 0.6) {
    rows.push('', '匹配度偏低：建议用卡片标题里更完整的片段（保留“第几集/节目名/关键词”）再搜一次。')
  }
  return [`【B站搜索】${keyword}`, ...rows].join('\n')
}

function formatRanking(videos) {
  const rows = videos.map(video => {
    const stat = video.stat
    return `- ${video.title} ｜ ${video.bvid} ｜ UP ${video.owner?.name ?? ''} ｜ 播放 ${formatCount(stat?.view)} ｜ 弹幕 ${formatCount(stat?.danmaku)} ｜ ${formatDuration(video.duration)}`
  })
  return [`【B站热门榜】取前 ${videos.length} 条`, ...rows].join('\n')
}

const outputSchema = Object.freeze({ additionalProperties: false, type: 'object', properties: { text: { type: 'string' } }, required: ['text'] })
const OUTPUT_SCHEMA = Object.freeze({
  schema: outputSchema,
  render: (_args, result) => [{ type: 'text', text: result.text }],
})

const TARGET_FIELD = {
  type: 'string',
  description: 'Bilibili video URL, b23.tv short link, BV id or av id.',
}

function declaredTool(definition) {
  const { id, summary, properties, required = [], handler } = definition
  const parameters = { required, additionalProperties: false, type: 'object', properties }
  return { execute: handler, output: OUTPUT_SCHEMA, parameters, description: summary, name: id }
}

function resolveSettings(config) {
  return {
    timeoutMs: Number(config.timeoutMs ?? 20000),
    danmakuLimit: Number(config.danmakuLimit ?? 25),
    commentLimit: Number(config.commentLimit ?? 10),
    replyLimit: Number(config.replyLimit ?? 5),
    subtitleLang: String(config.subtitleLang ?? 'zh-CN'),
    subtitleMaxChars: Number(config.subtitleMaxChars ?? 8000),
    visionProvider: String(config.visionProvider ?? 'zhipu'),
    visionModel: String(config.visionModel ?? 'aliyun/qwen3-vl-plus'),
    visionMaxTokens: Number(config.visionMaxTokens ?? 1024),
  }
}

export function apply(ctx, config = {}) {
  const tools = ctx.get('tools')
  if (!tools?.register) {
    ctx.logger?.warn(`[${PLUGIN}] tools 服务不可用，工具未注册`)
    return
  }

  const services = { llm: ctx.get('llm'), attachments: ctx.get('attachments') }
  const visionReady = isVisionReady(services)
  const settings = resolveSettings(config)

  async function readVideo(args) {
    const wanted = Array.isArray(args.include) && args.include.length > 0
      ? args.include
      : ['video', 'danmaku', 'comments']
    const target = await resolveTarget(args.target, settings.timeoutMs)
    let video
    try {
      video = await getVideo(target, settings.timeoutMs)
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : String(failure)
      if (/-400|-404|请求错误/.test(message)) {
        return {
          text: `这个视频号无效或不存在：${args.target}\n如果它来自 QQ 卡片，请改用 bili_search 按卡片标题搜索（不要用 message id 里的 BV 片段）。`,
        }
      }
      throw failure
    }

    const page = choosePage(video, target)
    const details = {}
    if (wanted.includes('danmaku')) {
      const sampleSize = args.danmaku_limit || settings.danmakuLimit
      details.danmaku = await getDanmaku(page.cid, sampleSize, args.danmaku_mode || 'auto', settings.timeoutMs)
        .catch(failure => ({ total: 0, top: [], recent: [], error: failure.message }))
    }
    if (wanted.includes('comments')) {
      const topCount = Math.min(Number(args.comment_limit) || settings.commentLimit, 30)
      const threadCount = Math.min(Number(args.reply_limit) ?? settings.replyLimit, 10)
      details.comments = await getComments(video.aid, topCount, threadCount, settings.timeoutMs)
        .catch(failure => ({ total: 0, list: [], error: failure.message }))
    }
    if (wanted.includes('subtitles')) {
      const language = args.subtitle_lang || settings.subtitleLang
      details.subtitles = await getSubtitles(video.aid, page.cid, language, settings.subtitleMaxChars, settings.timeoutMs)
        .catch(failure => ({ available: false, reason: failure.message }))
    }
    return { text: renderRead(video, page, details, wanted) }
  }

  async function describeFrames(args, exec) {
    return await inspectFrames(args, exec, settings, services)
  }

  async function searchVideos(args) {
    const limit = clampInt(args.limit, 5, 1, 10)
    const hits = await searchBili(args.keyword, limit, settings.timeoutMs)
    return { text: formatSearch(args.keyword, hits) }
  }

  async function listPopular(args) {
    const limit = clampInt(args.limit, 10, 1, 20)
    const ranking = await fetchJson(`${ROUTES.ranking}?rid=0&type=all`, settings.timeoutMs)
    return { text: formatRanking((ranking.list || []).slice(0, limit)) }
  }

  const definitions = [
    declaredTool({
      id: 'bili_read',
      summary: 'Read a Bilibili video by URL, b23.tv short link, BV id or av id. Returns metadata, danmaku (full for short videos), hot comments with nested replies, and subtitles when available. Use this whenever a QQ message shares a Bilibili video, then join the discussion based on the returned content. If subtitles are unavailable and you need the visual content, call bili_frames.',
      required: ['target'],
      properties: {
        target: TARGET_FIELD,
        include: {
          type: 'array',
          items: { type: 'string', enum: ['video', 'danmaku', 'comments', 'subtitles'] },
          description: 'Sections to include. Default: video, danmaku, comments. Add subtitles when the video has a public subtitle track.',
        },
        danmaku_mode: {
          type: 'string',
          enum: ['auto', 'full', 'sample'],
          description: 'auto=full when <=300 danmaku, else sample; full/sample force one mode.',
        },
        danmaku_limit: {
          type: 'integer',
          description: 'Sample size for high-frequency danmaku (default 25, max 50).',
        },
        comment_limit: {
          type: 'integer',
          description: 'Top-level comments (default 10, max 30).',
        },
        reply_limit: {
          type: 'integer',
          description: 'Nested replies per top comment (default 5, max 10; 0=off).',
        },
        subtitle_lang: {
          type: 'string',
          description: 'Preferred subtitle language, default zh-CN.',
        },
      },
      handler: readVideo,
    }),
    ...(visionReady ? [declaredTool({
      id: 'bili_frames',
      summary: 'Fetch Bilibili video snapshot sprites (a grid of frames) and ask the vision model to describe the visuals. Use this when subtitles are unavailable but you need to know what happens on screen, who appears, or what text is shown. Read-only; no video download.',
      required: ['target'],
      properties: {
        target: TARGET_FIELD,
        prompt: {
          type: 'string',
          description: 'What to look for in the frames (default: overview of scenes/people/on-screen text).',
        },
      },
      handler: describeFrames,
    })] : []),
    declaredTool({
      id: 'bili_search',
      summary: 'Search Bilibili videos by keyword or a card title, and return matching BV ids with titles/UP/play counts. Use this when a QQ Bilibili share card has no URL/BV: pass the card title here, then call bili_read on the best match. Only returns public search results.',
      required: ['keyword'],
      properties: {
        keyword: {
          type: 'string',
          description: 'Search keywords or the card title.',
        },
        limit: {
          type: 'integer',
          description: 'How many matches to return (default 5, max 10).',
        },
      },
      handler: searchVideos,
    }),
    declaredTool({
      id: 'bili_hot',
      summary: 'Read the current Bilibili trending/ranking list (rid=0, all). Useful when the user wants you to browse Bilibili for something worth sharing. Returns title, BV, UP and stats.',
      required: [],
      properties: {
        limit: {
          type: 'integer',
          description: 'How many videos (default 10, max 20).',
        },
      },
      handler: listPopular,
    }),
  ]

  for (const definition of definitions) tools.register(definition)
  const visionSuffix = visionReady ? ' / bili_frames' : ''
  console.log(`[${PLUGIN}] bili_read / bili_search / bili_hot${visionSuffix} 已注册`)
  ctx.logger?.info(`[${PLUGIN}] bili_read / bili_hot 已注册`)
}
