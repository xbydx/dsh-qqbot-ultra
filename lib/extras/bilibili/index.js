/**
 * Bilibili helper plugin.
 *
 * Registered tools:
 *   - bili_read: video metadata, danmaku sample/full dump, popular comments
 *     (optionally with replies), and subtitles.
 *   - bili_frames: download the videoshot sprite sheet and hand it to the
 *     vision model for a short description.
 *   - bili_search: title-based search fallback for share cards without a URL.
 *   - bili_hot: current all-category ranking list.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import { BlockAssembler, createUserMessage } from '@deepseek-ai/dsh-llm'

export const name = 'qqbot-bilibili-tool'
export const inject = ['tools']

const USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
const ORIGIN = 'https://www.bilibili.com/'
const BV_PATTERN = /BV[0-9A-Za-z]{10}/
const AV_PATTERN = /av(\d+)/i
const SHORT_LINK_PATTERN = /https?:\/\/b23\.tv\/[A-Za-z0-9]+/i

const API = {
  view: 'https://api.bilibili.com/x/web-interface/view',
  danmaku: 'https://api.bilibili.com/x/v1/dm/list.so',
  replies: 'https://api.bilibili.com/x/v2/reply',
  subReplies: 'https://api.bilibili.com/x/v2/reply/reply',
  player: 'https://api.bilibili.com/x/player/v2',
  videoshot: 'https://api.bilibili.com/x/player/videoshot',
  search: 'https://search.bilibili.com/all',
  ranking: 'https://api.bilibili.com/x/web-interface/ranking/v2',
}

const requestState = {
  lastAt: 0,
  buvid: '',
}

/** Space out outgoing requests so Bilibili does not rate-limit us. */
async function pace(minGap = 400) {
  const remaining = requestState.lastAt + minGap - Date.now()
  if (remaining > 0) await sleep(remaining)
  requestState.lastAt = Date.now()
}

function requestHeaders(overrides = {}) {
  const result = {
    'user-agent': USER_AGENT,
    referer: ORIGIN,
    accept: 'application/json, text/plain, */*',
    'accept-language': 'zh-CN,zh;q=0.9',
    ...overrides,
  }
  const session = process.env.BILIBILI_SESSDATA || ''
  const jar = []
  if (session) jar.push(`SESSDATA=${session}`)
  if (requestState.buvid) jar.push(requestState.buvid)
  if (jar.length) result.cookie = jar.join('; ')
  return result
}

/** Try once to acquire a buvid3 cookie; failure is non-fatal. */
async function primeBuvid(timeoutMs) {
  if (requestState.buvid) return
  try {
    await pace()
    const response = await fetch(ORIGIN, {
      headers: requestHeaders(),
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    })
    const list = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : []
    const buvid3 = list.find(entry => String(entry).startsWith('buvid3='))
    if (buvid3) requestState.buvid = String(buvid3).split(';')[0]
  } catch {
    // Continue without the optional cookie.
  }
}

async function fetchJson(url, timeoutMs) {
  await pace()
  const response = await fetch(url, {
    headers: requestHeaders(),
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) throw new Error(`B站接口 HTTP ${response.status}`)
  const payload = await response.json()
  if (typeof payload?.code !== 'number') throw new Error('B站接口返回非 JSON 信封')
  if (payload.code !== 0) throw new Error(`B站接口错误 ${payload.code}: ${payload.message || ''}`)
  return payload.data
}

async function fetchText(url, timeoutMs) {
  await pace()
  const response = await fetch(url, {
    headers: requestHeaders({ accept: 'application/xml,text/xml,*/*' }),
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) throw new Error(`B站接口 HTTP ${response.status}`)
  return await response.text()
}

const XML_ENTITIES = [
  ['&amp;', '&'],
  ['&lt;', '<'],
  ['&gt;', '>'],
  ['&quot;', '"'],
  ['&#39;', "'"],
  ['&#x27;', "'"],
]

function unescapeXml(value) {
  let output = String(value)
  for (const [entity, char] of XML_ENTITIES) output = output.split(entity).join(char)
  return output
}

function formatDuration(seconds) {
  const total = Number(seconds) || 0
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
    : `${minutes}:${String(secs).padStart(2, '0')}`
}

function formatDate(unixSeconds) {
  try {
    return new Date(Number(unixSeconds) * 1000).toISOString().slice(0, 10)
  } catch {
    return ''
  }
}

function formatCount(value) {
  const n = Number(value) || 0
  if (n >= 100000000) return (n / 100000000).toFixed(1) + '亿'
  if (n >= 10000) return (n / 10000).toFixed(1) + '万'
  return String(n)
}

async function resolveTarget(input, timeoutMs) {
  let text = String(input ?? '').trim()
  if (!text) throw new Error('请给 B 站视频链接、BV 号或 av 号')
  if (/^b23\.tv\//i.test(text)) text = 'https://' + text
  const shortLink = text.match(SHORT_LINK_PATTERN)?.[0]
  if (shortLink) {
    await pace()
    const response = await fetch(shortLink, {
      headers: requestHeaders(),
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    })
    text = response.url || text
  }
  const bv = text.match(BV_PATTERN)?.[0]
  const av = text.match(AV_PATTERN)?.[1]
  if (bv) return { kind: 'bvid', id: bv }
  if (av) return { kind: 'aid', id: String(av) }
  throw new Error('没能从输入里找到 BV 号 / av 号 / B 站视频链接')
}

async function getVideo(target, timeoutMs) {
  const query = target.kind === 'bvid'
    ? `bvid=${encodeURIComponent(target.id)}`
    : `aid=${encodeURIComponent(target.id)}`
  return await fetchJson(`${API.view}?${query}`, timeoutMs)
}

function canonicalText(value) {
  return String(value ?? '').replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase()
}

function titleSimilarity(query, title) {
  const needle = canonicalText(query)
  const haystack = canonicalText(title)
  if (!needle || !haystack) return 0
  if (haystack.includes(needle) || needle.includes(haystack)) return 1
  const pairs = new Set()
  for (let i = 0; i < needle.length - 1; i += 2) pairs.add(needle.slice(i, i + 2))
  if (pairs.size === 0) return 0
  let matched = 0
  for (const pair of pairs) if (haystack.includes(pair)) matched += 1
  return matched / pairs.size
}

async function searchBili(keyword, limit, timeoutMs) {
  const query = String(keyword ?? '').trim()
  if (!query) throw new Error('bili_search: keyword 不能为空')
  await primeBuvid(timeoutMs)
  const html = await fetchText(`${API.search}?keyword=` + encodeURIComponent(query), timeoutMs)
  const seen = new Set()
  const discovered = []
  const linkPattern = /href="([^"]*?\/video\/(BV[0-9A-Za-z]{10})[^"]*)"/g
  for (const match of html.matchAll(linkPattern)) {
    const bvid = match[2]
    if (!bvid || seen.has(bvid)) continue
    seen.add(bvid)
    discovered.push(bvid)
  }
  if (discovered.length === 0) return []
  const probeCount = Math.min(Math.max(limit + 4, 6), 12)
  const found = []
  for (const bvid of discovered.slice(0, probeCount)) {
    try {
      const video = await getVideo({ kind: 'bvid', id: bvid }, timeoutMs)
      found.push({
        bvid,
        title: video.title,
        up: video.owner?.name ?? '',
        view: Number(video.stat?.view) || 0,
        score: titleSimilarity(query, video.title),
      })
    } catch {
      // A single failed lookup should not abort the whole search.
    }
  }
  found.sort((left, right) => right.score - left.score || right.view - left.view)
  return found.slice(0, limit)
}

function selectPart(video, target) {
  const pages = Array.isArray(video.pages) ? video.pages : []
  const wanted = Number(target.page) || 1
  const page = pages[wanted - 1] || pages[0]
  return {
    cid: page?.cid ?? video.cid,
    page: page?.page ?? 1,
    part: page?.part ?? '',
  }
}

async function getDanmaku(cid, limit, mode, timeoutMs) {
  const xml = await fetchText(`${API.danmaku}?oid=${encodeURIComponent(cid)}`, timeoutMs)
  const entries = []
  const itemPattern = /<d p="([^"]*)">([\s\S]*?)<\/d>/g
  for (let match = itemPattern.exec(xml); match !== null; match = itemPattern.exec(xml)) {
    const text = unescapeXml(match[2]).trim()
    if (text) entries.push({ text, p: match[1] })
    if (entries.length >= 4000) break
  }
  const frequency = new Map()
  for (const entry of entries) frequency.set(entry.text, (frequency.get(entry.text) || 0) + 1)
  const sampleSize = Math.min(Math.max(Number(limit) || 25, 1), 50)
  const ranked = [...frequency.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, sampleSize)
    .map(([text, count]) => ({ text, count }))
  const tailSize = Math.min(10, sampleSize)
  const latest = entries.slice(-tailSize).map(entry => entry.text)
  const wantsFull = mode === 'full' || (mode !== 'sample' && entries.length <= 300)
  const all = wantsFull ? entries.map(entry => entry.text) : undefined
  return {
    total: entries.length,
    top: ranked,
    recent: latest,
    full: all,
    mode: all ? 'full' : 'sample',
  }
}

async function getComments(aid, limit, replyLimit, timeoutMs) {
  const encodedAid = encodeURIComponent(aid)
  const pageSize = Math.min(limit, 50)
  const data = await fetchJson(`${API.replies}?type=1&oid=${encodedAid}&sort=2&ps=${pageSize}&pn=1`, timeoutMs)
  const raw = [...(data.top_replies || []), ...(data.replies || [])]
  const seenIds = new Set()
  const collected = []
  for (const reply of raw) {
    const rpid = String(reply.rpid ?? '')
    if (rpid && seenIds.has(rpid)) continue
    if (rpid) seenIds.add(rpid)
    const record = {
      user: reply.member?.uname ?? '',
      text: reply.content?.message ?? '',
      like: Number(reply.like) || 0,
      replies: Number(reply.rcount) || 0,
      nested: [],
    }
    if (replyLimit > 0 && Number(reply.rcount) > 0) {
      try {
        const children = await fetchJson(
          `${API.subReplies}?type=1&oid=${encodedAid}&root=${encodeURIComponent(rpid)}&ps=${Math.min(replyLimit, 10)}&pn=1`,
          timeoutMs,
        )
        record.nested = (children.replies || []).slice(0, replyLimit).map(child => ({
          user: child.member?.uname ?? '',
          text: child.content?.message ?? '',
          like: Number(child.like) || 0,
        }))
      } catch {
        // Reply-thread failures are tolerated; keep the parent comment.
      }
    }
    collected.push(record)
  }
  collected.sort((left, right) => right.like - left.like)
  return {
    total: Number(data.page?.count) || collected.length,
    list: collected.slice(0, limit),
  }
}

async function getSubtitles(aid, cid, lang, maxChars, timeoutMs) {
  const data = await fetchJson(
    `${API.player}?aid=${encodeURIComponent(aid)}&cid=${encodeURIComponent(cid)}`,
    timeoutMs,
  )
  const tracks = data.subtitle?.subtitles || []
  if (!tracks.length) {
    return { available: false, reason: '没有可访问的字幕轨（可能视频没字幕，或需要登录 BILIBILI_SESSDATA）' }
  }
  const preferred = String(lang || 'zh-CN').toLowerCase()
  const track = tracks.find(item => String(item.lan || '').toLowerCase() === preferred) || tracks[0]
  let sourceUrl = String(track.subtitle_url || '')
  if (sourceUrl.startsWith('//')) sourceUrl = 'https:' + sourceUrl
  if (!sourceUrl) return { available: false, reason: '字幕轨没有下载地址' }
  await pace()
  const response = await fetch(sourceUrl, {
    headers: requestHeaders({ accept: 'application/json,*/*' }),
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) return { available: false, reason: `字幕下载 HTTP ${response.status}` }
  const body = await response.json()
  const lines = (body.body || [])
    .map(entry => String(entry.content ?? '').trim())
    .filter(Boolean)
  let text = lines.join('\n')
  let truncated = false
  if (text.length > maxChars) {
    text = text.slice(0, maxChars)
    truncated = true
  }
  return {
    available: true,
    language: track.lan_doc || track.lan || '',
    text,
    truncated,
    lines: lines.length,
  }
}

async function getVideoShot(aid, cid, timeoutMs) {
  const data = await fetchJson(
    `${API.videoshot}?aid=${encodeURIComponent(aid)}&cid=${encodeURIComponent(cid)}&index=1`,
    timeoutMs,
  )
  const images = (data.image || []).map(item => {
    const text = String(item)
    return text.startsWith('//') ? 'https:' + text : text
  })
  return {
    images,
    xLen: data.img_x_len,
    yLen: data.img_y_len,
    xSize: data.img_x_size,
    ySize: data.img_y_size,
  }
}

function collapseSpaces(value) {
  return String(value).replace(/\s+/g, ' ')
}

function buildReadReport(video, page, danmaku, comments, subtitles, sections) {
  const lines = []
  lines.push(`【视频】${video.title}`)
  lines.push(`BV: ${video.bvid}  AV: ${video.aid}  分P: ${page.page}${page.part ? ` ${page.part}` : ''}  时长: ${formatDuration(video.duration)}  发布: ${formatDate(video.pubdate)}`)
  lines.push(`UP: ${video.owner?.name ?? ''}  分区: ${video.tname || video.tname_v2 || ''}`)
  const stat = video.stat
  lines.push(`播放: ${formatCount(stat?.view)}  弹幕: ${formatCount(stat?.danmaku)}  评论: ${formatCount(stat?.reply)}  点赞: ${formatCount(stat?.like)}  投币: ${formatCount(stat?.coin)}  收藏: ${formatCount(stat?.favorite)}  分享: ${formatCount(stat?.share)}`)
  if (video.desc) lines.push(`简介: ${String(video.desc).trim().slice(0, 900)}`)
  if (Array.isArray(video.pages) && video.pages.length > 1) {
    const parts = video.pages.slice(0, 10).map(entry => `P${entry.page} ${entry.part || ''}`).join(' | ')
    lines.push(`分P: ${parts}${video.pages.length > 10 ? ' ...' : ''}`)
  }
  if (sections.includes('danmaku') && danmaku) {
    lines.push('', `【弹幕】共 ${danmaku.total} 条（${danmaku.mode === 'full' ? '全量' : '样本'}）`)
    if (danmaku.full) {
      lines.push(danmaku.full.join(' ｜ ').slice(0, 9000))
    } else {
      const frequent = danmaku.top
        .map(entry => `${entry.text}${entry.count > 1 ? `×${entry.count}` : ''}`)
        .join(' ｜ ')
      lines.push('高频: ' + (frequent || '（无）'))
      if (danmaku.recent.length) lines.push('近期: ' + danmaku.recent.join(' ｜ '))
    }
  }
  if (sections.includes('comments') && comments) {
    lines.push('', `【热评】共 ${formatCount(comments.total)} 条，取前 ${comments.list.length} 条（含楼中楼样本）`)
    for (const comment of comments.list) {
      lines.push(`- ${comment.user}（👍${formatCount(comment.like)}）: ${collapseSpaces(comment.text).slice(0, 220)}`)
      for (const reply of comment.nested || []) {
        lines.push(`  ↳ ${reply.user}（👍${formatCount(reply.like)}）: ${collapseSpaces(reply.text).slice(0, 160)}`)
      }
    }
  }
  if (sections.includes('subtitles') && subtitles) {
    lines.push('', '【字幕】')
    if (subtitles.available) {
      lines.push(`(${subtitles.language || '字幕'}，${subtitles.lines} 行${subtitles.truncated ? '，已截断' : ''})`)
      lines.push(subtitles.text)
    } else {
      lines.push(subtitles.reason)
    }
  }
  return lines.join('\n').slice(0, 18000)
}

const TEXT_OUTPUT = {
  schema: {
    type: 'object',
    properties: { text: { type: 'string' } },
    required: ['text'],
    additionalProperties: false,
  },
  render: (_args, value) => [{ type: 'text', text: value.text }],
}

function toolSpec(name, description, properties, required, execute) {
  return {
    name,
    description,
    parameters: { type: 'object', properties, required, additionalProperties: false },
    output: TEXT_OUTPUT,
    execute,
  }
}

const TARGET_PROPERTY = {
  type: 'string',
  description: 'Bilibili video URL, b23.tv short link, BV id or av id.',
}

const FRAME_PROMPT = '这是 B 站视频的低分辨率缩略图拼图，按时间顺序排列（可能为 10x10 网格）。只描述你能明确看到的画面/人物/场景/大块文字；看不清的名单、比分、具体数字一律说“看不清”，不要猜。不要逐格复述。'

function toError(finish) {
  if (finish?.kind === 'error' || finish?.kind === 'aborted') {
    return new Error(finish.failure?.message || 'vision call failed')
  }
  return undefined
}

export function apply(ctx, config = {}) {
  const tools = ctx.get('tools')
  if (!tools?.register) {
    ctx.logger?.warn('[qqbot-bilibili-tool] tools 服务不可用，工具未注册')
    return
  }
  const llm = ctx.get('llm')
  const attachments = ctx.get('attachments')
  const canVision = !!llm?.stream && !!attachments?.saveImage

  const settings = {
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

  async function readVideo(args) {
    const sections = Array.isArray(args.include) && args.include.length
      ? args.include
      : ['video', 'danmaku', 'comments']
    const target = await resolveTarget(args.target, settings.timeoutMs)
    let video
    try {
      video = await getVideo(target, settings.timeoutMs)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (/-400|-404|请求错误/.test(message)) {
        return {
          text: `这个视频号无效或不存在：${args.target}\n如果它来自 QQ 卡片，请改用 bili_search 按卡片标题搜索（不要用 message id 里的 BV 片段）。`,
        }
      }
      throw error
    }
    const part = selectPart(video, target)
    let danmaku
    let comments
    let subtitles
    if (sections.includes('danmaku')) {
      danmaku = await getDanmaku(
        part.cid,
        args.danmaku_limit || settings.danmakuLimit,
        args.danmaku_mode || 'auto',
        settings.timeoutMs,
      ).catch(error => ({ total: 0, top: [], recent: [], error: error.message }))
    }
    if (sections.includes('comments')) {
      const topLevel = Math.min(Number(args.comment_limit) || settings.commentLimit, 30)
      const nestedPerThread = Math.min(Number(args.reply_limit) ?? settings.replyLimit, 10)
      comments = await getComments(video.aid, topLevel, nestedPerThread, settings.timeoutMs)
        .catch(error => ({ total: 0, list: [], error: error.message }))
    }
    if (sections.includes('subtitles')) {
      subtitles = await getSubtitles(
        video.aid,
        part.cid,
        args.subtitle_lang || settings.subtitleLang,
        settings.subtitleMaxChars,
        settings.timeoutMs,
      ).catch(error => ({ available: false, reason: error.message }))
    }
    return { text: buildReadReport(video, part, danmaku, comments, subtitles, sections) }
  }

  async function describeFrames(args, exec) {
    if (!canVision) return { text: '当前宿主没有 llm/attachments 服务，无法调用视觉模型。' }
    const target = await resolveTarget(args.target, settings.timeoutMs)
    const video = await getVideo(target, settings.timeoutMs)
    const part = selectPart(video, target)
    const shot = await getVideoShot(video.aid, part.cid, settings.timeoutMs)
    if (!shot.images.length) return { text: '这个视频没有可用的缩略图拼图（videoshot 为空）。' }
    await pace()
    const response = await fetch(shot.images[0], {
      headers: requestHeaders({ accept: 'image/jpeg,image/*,*/*' }),
      redirect: 'follow',
      signal: AbortSignal.timeout(settings.timeoutMs),
    })
    if (!response.ok) return { text: `缩略图下载失败 HTTP ${response.status}` }
    const imageBytes = Buffer.from(await response.arrayBuffer())
    if (imageBytes.length > 8 * 1024 * 1024) return { text: '缩略图拼图过大，已跳过。' }
    const attachment = await attachments.saveImage({
      data: new Uint8Array(imageBytes),
      mediaType: 'image/jpeg',
      name: 'bili-videoshot.jpg',
    })
    const question = String(args.prompt || FRAME_PROMPT)
    const message = createUserMessage({
      content: [{ type: 'image', attachment }, { type: 'text', text: question }],
      source: { kind: 'plugin', plugin: 'im-qqbot' },
    })
    const assembler = new BlockAssembler()
    const stream = llm.stream({
      provider: settings.visionProvider,
      model: settings.visionModel,
      messages: [message],
      maxTokens: settings.visionMaxTokens,
      signal: exec.signal,
    })
    for await (const chunk of stream) assembler.push(chunk)
    const failure = toError(assembler.finish)
    if (failure) throw failure
    const answer = assembler.blocks()
      .filter(block => block.type === 'text')
      .map(block => block.text)
      .join(' ')
      .trim()
    return {
      text: '【注意】以下是低分辨率缩略图拼图的视觉概述，画面文字/比分/名单可能看不清，不要当作事实。\n\n' + (answer || '视觉模型没有返回文字。'),
    }
  }

  async function runSearch(args) {
    const limit = Math.min(Math.max(Number(args.limit) || 5, 1), 10)
    const matches = await searchBili(args.keyword, limit, settings.timeoutMs)
    if (!matches.length) return { text: `【B站搜索】${args.keyword}\n没搜到匹配视频。` }
    const lines = [`【B站搜索】${args.keyword}`]
    matches.forEach((match, index) => {
      lines.push(`${index + 1}. ${match.title} ｜ ${match.bvid} ｜ UP ${match.up} ｜ 播放 ${formatCount(match.view)} ｜ 匹配 ${(match.score * 100).toFixed(0)}%`)
    })
    if (matches[0].score < 0.6) {
      lines.push('', '匹配度偏低：建议用卡片标题里更完整的片段（保留“第几集/节目名/关键词”）再搜一次。')
    }
    return { text: lines.join('\n') }
  }

  async function runHot(args) {
    const limit = Math.min(Math.max(Number(args.limit) || 10, 1), 20)
    const data = await fetchJson(`${API.ranking}?rid=0&type=all`, settings.timeoutMs)
    const list = (data.list || []).slice(0, limit)
    const lines = [`【B站热门榜】取前 ${list.length} 条`]
    for (const video of list) {
      lines.push(`- ${video.title} ｜ ${video.bvid} ｜ UP ${video.owner?.name ?? ''} ｜ 播放 ${formatCount(video.stat?.view)} ｜ 弹幕 ${formatCount(video.stat?.danmaku)} ｜ ${formatDuration(video.duration)}`)
    }
    return { text: lines.join('\n') }
  }

  const readTool = toolSpec(
    'bili_read',
    'Read a Bilibili video by URL, b23.tv short link, BV id or av id. Returns metadata, danmaku (full for short videos), hot comments with nested replies, and subtitles when available. Use this whenever a QQ message shares a Bilibili video, then join the discussion based on the returned content. If subtitles are unavailable and you need the visual content, call bili_frames.',
    {
      target: TARGET_PROPERTY,
      include: {
        type: 'array',
        items: { type: 'string', enum: ['video', 'danmaku', 'comments', 'subtitles'] },
        description: 'Sections to include. Default: video, danmaku, comments. Add subtitles when the video has a public subtitle track.',
      },
      danmaku_mode: { type: 'string', enum: ['auto', 'full', 'sample'], description: 'auto=full when <=300 danmaku, else sample; full/sample force one mode.' },
      danmaku_limit: { type: 'integer', description: 'Sample size for high-frequency danmaku (default 25, max 50).' },
      comment_limit: { type: 'integer', description: 'Top-level comments (default 10, max 30).' },
      reply_limit: { type: 'integer', description: 'Nested replies per top comment (default 5, max 10; 0=off).' },
      subtitle_lang: { type: 'string', description: 'Preferred subtitle language, default zh-CN.' },
    },
    ['target'],
    readVideo,
  )

  const framesTool = toolSpec(
    'bili_frames',
    'Fetch Bilibili video snapshot sprites (a grid of frames) and ask the vision model to describe the visuals. Use this when subtitles are unavailable but you need to know what happens on screen, who appears, or what text is shown. Read-only; no video download.',
    {
      target: TARGET_PROPERTY,
      prompt: { type: 'string', description: 'What to look for in the frames (default: overview of scenes/people/on-screen text).' },
    },
    ['target'],
    describeFrames,
  )

  const searchTool = toolSpec(
    'bili_search',
    'Search Bilibili videos by keyword or a card title, and return matching BV ids with titles/UP/play counts. Use this when a QQ Bilibili share card has no URL/BV: pass the card title here, then call bili_read on the best match. Only returns public search results.',
    {
      keyword: { type: 'string', description: 'Search keywords or the card title.' },
      limit: { type: 'integer', description: 'How many matches to return (default 5, max 10).' },
    },
    ['keyword'],
    runSearch,
  )

  const hotTool = toolSpec(
    'bili_hot',
    'Read the current Bilibili trending/ranking list (rid=0, all). Useful when the user wants you to browse Bilibili for something worth sharing. Returns title, BV, UP and stats.',
    {
      limit: { type: 'integer', description: 'How many videos (default 10, max 20).' },
    },
    [],
    runHot,
  )

  tools.register(readTool)
  if (canVision) tools.register(framesTool)
  tools.register(searchTool)
  tools.register(hotTool)
  console.log(`[qqbot-bilibili-tool] bili_read / bili_search / bili_hot${canVision ? ' / bili_frames' : ''} 已注册`)
  ctx.logger?.info('[qqbot-bilibili-tool] bili_read / bili_hot 已注册')
}

export { resolveTarget, getVideo, getDanmaku, getComments, getSubtitles, getVideoShot, searchBili, fetchJson }
