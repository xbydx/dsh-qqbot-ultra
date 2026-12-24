/**
 * qqbot-rebang-tool — 今日热榜聚合工具。
 *
 * 非 B 站平台走 rebang.today 的公开列表接口；B 站单独走官方热门/排行榜接口，
 * 并带有 5 分钟内存缓存。结果按平台分节输出：编号、标题、（热度）、链接。
 */
export const name = 'qqbot-rebang-tool'
export const inject = ['tools']

const TOOL_NAME = 'rebang_hot'
const REBANG_ENDPOINT = 'https://rebang.today/api/latest-list'
const MOBILE_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36'
const CACHE_TTL_MS = 5 * 60_000
const MIN_ITEMS = 3

// 各平台对应的 rebang.today tab 参数；bilibili 标记 official，走独立抓取
const PLATFORMS = {
  weibo: { name: '微博', params: { tab: 'weibo', sub_tab: 'search' } },
  zhihu: { name: '知乎', params: { tab: 'zhihu' } },
  douyin: { name: '抖音', params: { tab: 'douyin' } },
  bilibili: { name: 'B站', official: true },
  baidu: { name: '百度', params: { tab: 'baidu', sub_tab: 'realtime' } },
  toutiao: { name: '今日头条', params: { tab: 'toutiao' } },
  'tencent-news': { name: '腾讯新闻', params: { tab: 'tencent-news', sub_tab: 'hot' } },
  'douban-community': { name: '豆瓣', params: { tab: 'douban-community', sub_tab: 'discussion' } },
  ithome: { name: 'IT之家', params: { tab: 'ithome', sub_tab: 'today' } },
  '36kr': { name: '36氪', params: { tab: '36kr', sub_tab: 'hotlist' } },
  sspai: { name: '少数派', params: { tab: 'sspai', sub_tab: 'hottest' } },
  thepaper: { name: '澎湃新闻', params: { tab: 'thepaper', sub_tab: 'hot' } },
}

// 最近一次 B 站抓取实际命中的榜单名称（用于输出数据源说明）
let biliFeedLabel = 'B站官方热门'
const responseCache = new Map()

function squash(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

/** rebang.today 的 list 字段可能是数组，也可能是 JSON 字符串 */
function listFromPayload(data) {
  const raw = data?.list
  if (Array.isArray(raw)) return raw
  if (typeof raw !== 'string') return []
  try {
    return JSON.parse(raw)
  } catch {
    return []
  }
}

/** 从条目里挑一个可读的热度文本 */
function heatText(item) {
  if (item?.heat_str) return squash(item.heat_str)
  if (item?.label) return squash(item.label)
  if (Number.isFinite(Number(item?.heat_num))) {
    const value = Number(item.heat_num)
    return value >= 10000 ? `${(value / 10000).toFixed(1)}万` : String(value)
  }
  if (item?.hot_num !== undefined) return `${item.hot_num}`
  if (Number.isFinite(Number(item?.view))) {
    const views = Number(item.view)
    return views >= 10000 ? `${(views / 10000).toFixed(1)}万播放` : `${views} 播放`
  }
  if (Number.isFinite(Number(item?.danmaku))) return `${Number(item.danmaku)} 弹幕`
  return ''
}

/** 直接请求 B 站官方接口，按 mode 决定热门优先还是排行榜优先，另一个作为兜底 */
async function fetchBilibili(limit, timeoutMs, mode = 'popular') {
  const headers = { 'user-agent': MOBILE_UA, referer: 'https://www.bilibili.com/', accept: 'application/json' }
  const call = async (url) => {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) throw new Error(`bilibili HTTP ${res.status}`)
    const payload = await res.json()
    if (payload?.code !== 0) throw new Error(`bilibili code ${payload?.code ?? '?'}`)
    return payload?.data?.list ?? []
  }
  const shape = (rows) => rows.slice(0, Math.max(limit, MIN_ITEMS)).map((v) => ({
    title: squash(v.title),
    url: v.bvid ? `https://www.bilibili.com/video/${v.bvid}` : '',
    heat: (v.stat?.view ?? v.play) ? `${(Number(v.stat?.view ?? v.play) / 10000).toFixed(1)}万播放` : '',
  })).filter((x) => x.title)

  const fromPopular = async () => {
    const items = shape(await call('https://api.bilibili.com/x/web-interface/popular?ps=20&pn=1'))
    if (items.length >= MIN_ITEMS) {
      biliFeedLabel = 'B站官方热门'
      return items
    }
    return []
  }
  const fromRanking = async () => {
    // 优先旧的 3 日榜接口，被风控/无数据时再试 v2
    try {
      const items = shape(await call('https://api.bilibili.com/x/web-interface/ranking?rid=0&day=3'))
      if (items.length >= MIN_ITEMS) {
        biliFeedLabel = 'B站官方排行榜'
        return items
      }
    } catch { /* fall through to v2 */ }
    try {
      const items = shape(await call('https://api.bilibili.com/x/web-interface/ranking/v2?rid=0&type=all'))
      if (items.length >= MIN_ITEMS) {
        biliFeedLabel = 'B站官方排行榜'
        return items
      }
    } catch { /* give up */ }
    return []
  }

  if (mode === 'ranking') {
    const ranked = await fromRanking()
    if (ranked.length) return ranked
    return fromPopular()
  }
  const popular = await fromPopular()
  if (popular.length) return popular
  return fromRanking()
}

async function loadSource(key, cfg, limit, timeoutMs, options = {}) {
  if (cfg.official) {
    const mode = options.biliMode === 'ranking' ? 'ranking' : 'popular'
    const cacheKey = `${key}:${mode}`
    const cached = responseCache.get(cacheKey)
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.items
    const items = await fetchBilibili(Math.max(limit, MIN_ITEMS), timeoutMs, mode)
    if (items.length >= MIN_ITEMS) responseCache.set(cacheKey, { at: Date.now(), items })
    return items
  }
  const cached = responseCache.get(key)
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.items

  const query = new URLSearchParams({ ...cfg.params, page: '1', page_size: '20', list_mode: '2' })
  const url = `${REBANG_ENDPOINT}?${query}`
  const request = () => fetch(url, {
    headers: { 'user-agent': MOBILE_UA, accept: 'application/json' },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  })

  const first = await request()
  if (!first.ok) throw new Error(`HTTP ${first.status}`)
  const payload = await first.json()
  if (payload?.code !== 200) throw new Error(`code ${payload?.code ?? '?'} ${payload?.msg ?? ''}`)

  const shape = (data) => listFromPayload(data).slice(0, Math.max(limit, MIN_ITEMS)).map((it) => ({
    title: squash(it.title || it.word || it.name),
    url: squash(it.www_url || it.url || it.link || (it.bvid ? `https://www.bilibili.com/video/${it.bvid}` : '')),
    heat: heatText(it),
  })).filter((x) => x.title)

  let items = shape(payload.data)
  // 聚合接口偶尔只返回 1~2 条，等一会儿重试一次，避免把残缺列表缓存 5 分钟
  if (items.length < MIN_ITEMS) {
    await new Promise((done) => setTimeout(done, 800))
    try {
      const second = await request()
      if (second.ok) {
        const again = await second.json()
        if (again?.code === 200) items = shape(again.data)
      }
    } catch { /* 保留首次结果 */ }
  }
  if (items.length >= MIN_ITEMS) responseCache.set(key, { at: Date.now(), items })
  return items
}

function renderReport(collected, limit, keys, label) {
  const lines = [`【今日热榜】${new Date().toLocaleDateString('zh-CN')}`]
  let total = 0
  for (const [key, cfg] of Object.entries(PLATFORMS)) {
    const items = collected[key]
    if (!items?.length) continue
    lines.push('', `## ${cfg.name}`)
    items.slice(0, limit).forEach((it, idx) => {
      total += 1
      lines.push(`${idx + 1}. ${it.title}${it.heat ? `（${it.heat}）` : ''}`)
      if (it.url) lines.push(`   ${it.url}`)
    })
  }
  if (total === 0) lines.push('', '没有拉到热榜数据，可能是接口临时不可用。')

  const onlyBili = keys.length === 1 && keys[0] === 'bilibili'
  const rankingEndpoint = 'https://api.bilibili.com/x/web-interface/ranking?rid=0&day=3'
  const popularEndpoint = 'https://api.bilibili.com/x/web-interface/popular'
  const biliApi = label.includes('排行榜') ? rankingEndpoint : popularEndpoint
  const hasBili = keys.includes('bilibili')
  lines.push('', onlyBili
    ? `数据源：${label}\n接口：${biliApi}`
    : hasBili
      ? `数据源：B站=${label}（${biliApi}）；其它平台=rebang.today`
      : '数据源：rebang.today')
  return lines.join('\n')
}

export function apply(ctx) {
  const tools = ctx.get('tools')
  if (!tools?.register) {
    ctx.logger?.warn('[qqbot-rebang-tool] tools 服务不可用，工具未注册')
    return
  }
  const TIMEOUT_MS = 12000

  tools.register({
    name: TOOL_NAME,
    description: 'Read today\'s aggregated hot lists from rebang.today (Weibo, Zhihu, Douyin, Bilibili (official popular feed by default; optional ranking), Baidu, Toutiao, Tencent News, Douban, ITHome, 36Kr, SSPAI, ThePaper). Use this when the user asks for 今日热榜/全网热搜/热点榜单. Optionally pass source (weibo/zhihu/douyin/bilibili/baidu/toutiao/...) to read one platform. Returns titles, heat and links. For Bilibili, popular is the official hot feed (closest to the app); ranking uses the official 3-day ranking when the newer ranking endpoint is risk-controlled.',
    parameters: {
      type: 'object',
      properties: {
        source: { type: 'string', description: 'Optional platform key: weibo, zhihu, douyin, bilibili, baidu, toutiao, tencent-news, douban-community, ithome, 36kr, sspai, thepaper. Default=all.' },
        limit: { type: 'integer', description: 'Items per platform (minimum 3, default 3 for all, 5 for one platform; max 10).' },
        bili_mode: { type: 'string', enum: ['popular', 'ranking'], description: 'Bilibili mode: popular=official hot feed (default, closer to the app), ranking=official ranking (3-day when v2 is risk-controlled).' },
      },
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
      render: (_args, value) => [{ type: 'text', text: value.text }],
    },
    async execute(args) {
      const source = squash(args.source).toLowerCase()
      const biliMode = args.bili_mode === 'ranking' ? 'ranking' : 'popular'
      const single = Boolean(source) && source !== 'all'
      const keys = single ? [source] : Object.keys(PLATFORMS)
      const defaultLimit = single ? 5 : 3
      const limit = Math.min(Math.max(Number(args.limit) || defaultLimit, 3), 10)
      for (const key of keys) {
        if (!PLATFORMS[key]) throw new Error(`未知来源：${key}。可用：${Object.keys(PLATFORMS).join(', ')}`)
      }
      const settled = await Promise.all(keys.map(async (key) => {
        try {
          const items = await loadSource(key, PLATFORMS[key], limit, TIMEOUT_MS, { biliMode })
          return [key, items]
        } catch {
          // 单个平台失败不影响其它平台
          return [key, []]
        }
      }))
      return { text: renderReport(Object.fromEntries(settled), limit, keys, biliFeedLabel) }
    },
  })
  console.log(`[qqbot-rebang-tool] ${TOOL_NAME} 已注册`)
  ctx.logger?.info(`[qqbot-rebang-tool] ${TOOL_NAME} 已注册`)
}
