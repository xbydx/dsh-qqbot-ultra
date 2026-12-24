/**
 * qqbot-qqmusic-tool — 读取 QQ 音乐分享卡片 / 歌曲信息与歌词。
 *
 * 仅访问 QQ 音乐公开 Web 接口（免登录）：
 *   - fcg_play_single_song.fcg  → 歌名、歌手、专辑、发行日期、时长
 *   - fcg_query_lyric_new.fcg   → LRC 歌词
 * 不下载也不绕过任何受版权保护的音频或付费播放。
 *
 * 数据流：identifyTarget（目标识别）→ locateSong（元数据）→
 *         fetchLyricLines（可选歌词）→ composeCard（最终文本）。
 */
export const name = 'qqbot-qqmusic-tool'
export const inject = ['tools']

const TAG = '[qqbot-qqmusic-tool]'
const HTTP_TIMEOUT = 20000
const AGENT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'
const SONG_ENDPOINT = 'https://c.y.qq.com/v8/fcg-bin/fcg_play_single_song.fcg'
const LYRIC_ENDPOINT = 'https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg'
const SHARE_PAGE = 'https://i.y.qq.com/v8/playsong.html'
const DEFAULT_LYRIC_LINES = 40
const MAX_LYRIC_LINES = 80

const TOOL_DESCRIPTION = 'Read a QQ Music share card or song link. Extracts songmid/songid, then returns title, singers, album, release date, duration and a lyrics excerpt. Use this when a QQ message contains a i.y.qq.com / QQ Music card. It does not download copyrighted audio or bypass paid playback.'
const EMPTY_TARGET = 'qqmusic_read: target 不能为空'
const EMPTY_RESULT_HINT = '\n请确认是 i.y.qq.com/v8/playsong.html 分享链接，或提供 songmid。'
const FOOTNOTE = '注：只读取公开元数据/歌词，不下载版权音频，也不绕过付费播放。'

// 参数用 [JSON 类型, 说明] 的紧凑写法描述，注册时再转成标准 JSON Schema
const FIELD_SPECS = {
  target: ['string', 'QQ Music share URL, songmid (003xIl0w0kepGm), or numeric songid.'],
  lyrics_limit: ['integer', 'Max lyric lines (default 40, max 80; 0=no lyrics).'],
}
const PARAMETERS = {
  type: 'object',
  properties: Object.fromEntries(Object.entries(FIELD_SPECS).map(([key, [type, description]]) => [key, { type, description }])),
  required: ['target'],
  additionalProperties: false,
}
const TEXT_SCHEMA = { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false }

// 歌词中的制作人员署名行，输出时剔除
const CREDIT_TAGS = '作词|作曲|词|曲|编曲|制作人|制作|吉他|贝斯|鼓手|和声|弦乐|弦乐团|录音|录音师|主唱|人声|配唱|混音|母带|监制|出品|发行|OP|SP|音乐总监|统筹|企划|封面|设计|演唱|词曲'
const CREDIT_LINE = new RegExp(`^(?:${CREDIT_TAGS})[：:]`)
const RECORDING_LINE = /^(?:主唱|乐器|弦乐|人声)?录音师[：:]/
const MIX_MASTER_LINE = /^混音\s*[\/／]\s*母带[：:]/

const squeeze = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()

/** 把 URL 查询参数折叠成 { songmid, songid, url } */
const fromShareUrl = (input) => {
  const q = new URL(input).searchParams
  return { songmid: squeeze(q.get('songmid') || q.get('media_mid') || ''), songid: squeeze(q.get('songid') || ''), url: input }
}

/** 从链接参数或裸 songmid / 数字 songid 里提取定位信息 */
const identifyTarget = (raw) => {
  const input = String(raw ?? '').trim()
  if (!input) return {}
  try { return fromShareUrl(input) } catch { /* 不是 URL，按裸标识处理 */ }
  return { songmid: /^[0-9A-Za-z]{10,20}$/.test(input) ? input : '', songid: /^\d+$/.test(input) ? input : '', url: '' }
}

/** GET 一个 JSON 接口；非 2xx 抛错 */
const readJson = async (endpoint) => {
  const headers = { 'user-agent': AGENT, referer: 'https://y.qq.com/', accept: 'application/json' }
  const response = await fetch(endpoint, { headers, signal: AbortSignal.timeout(HTTP_TIMEOUT) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

/**
 * 依次尝试 songmid / songid 两种查询方式，返回歌曲对象或 null。
 * songmid 请求失败向上抛；songid 兜底请求失败被吞掉。
 */
const locateSong = async (located) => {
  const single = (param, value) => readJson(`${SONG_ENDPOINT}?${param}=${encodeURIComponent(value)}&format=json`)
  if (located.songmid) {
    const hit = (await single('songmid', located.songmid))?.data?.[0]
    if (hit) return hit
  }
  if (!located.songid) return null
  return (await single('songid', located.songid).catch(() => null))?.data?.[0] ?? null
}

/** LRC → 纯歌词行：去时间戳、空行与制作署名 */
const cleanLrc = (raw) => String(raw ?? '').split('\n')
  .map((line) => line.replace(/^\[[^\]]+\]\s*/, '').trim())
  .filter((line) => line && !CREDIT_LINE.test(line) && !RECORDING_LINE.test(line) && !MIX_MASTER_LINE.test(line))

/** 获取并清洗歌词；任何异常都返回空数组（歌词是可选内容） */
const fetchLyricLines = async (songmid, limit) => {
  if (!(limit > 0) || !songmid) return []
  try {
    const payload = await readJson(`${LYRIC_ENDPOINT}?songmid=${encodeURIComponent(songmid)}&format=json&nobase64=1`)
    return cleanLrc(payload?.lyric).slice(0, limit)
  } catch { return [] }
}

/** 秒数 → m:ss */
const formatDuration = (seconds) => {
  const total = Number(seconds) || 0
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** 由歌曲对象与歌词行组装最终文本 */
const composeCard = (song, located, lyricLimit, lyricLines) => {
  const songmid = String(song.mid || located.songmid || '')
  const title = squeeze(song.title || song.name || '(无标题)')
  const subtitle = squeeze(song.subtitle || '')
  const singers = (song.singer ?? []).map((s) => squeeze(s.name)).filter(Boolean)
  const albumInfo = song.album || {}
  const albumName = squeeze(albumInfo.name || albumInfo.title || '')
  const release = squeeze(albumInfo.time_public || song.time_public || '')

  const rows = [`【QQ音乐】${title}${subtitle ? `（${subtitle}）` : ''}`]
  if (singers.length) rows.push(`歌手：${singers.join(' / ')}`)
  if (albumName) rows.push(`专辑：${albumName}${release ? `（${release}）` : ''}`)
  rows.push(`时长：${formatDuration(song.interval)}`)
  if (songmid) rows.push(`songmid：${songmid}`)
  rows.push(`链接：${SHARE_PAGE}?songmid=${encodeURIComponent(songmid)}`)

  if (lyricLines.length > 0) {
    rows.push('', `歌词（前 ${Math.min(lyricLimit, lyricLines.length)} 行）：`, ...lyricLines)
  }
  rows.push('', FOOTNOTE)
  return rows.join('\n')
}

export const apply = (ctx) => {
  const registry = ctx.get('tools')
  if (!registry?.register) { ctx.logger?.warn(`${TAG} tools 服务不可用，工具未注册`); return }

  registry.register({
    name: 'qqmusic_read',
    description: TOOL_DESCRIPTION,
    parameters: PARAMETERS,
    output: {
      schema: TEXT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: String(value.text) }],
    },
    async execute(args) {
      const rawTarget = String(args.target ?? '').trim()
      if (!rawTarget) throw new Error(EMPTY_TARGET)
      const located = identifyTarget(rawTarget)
      const song = await locateSong(located)
      if (!song) return { text: `没有解析出 QQ 音乐歌曲信息：${rawTarget}${EMPTY_RESULT_HINT}` }

      const mid = String(song.mid || located.songmid || '')
      // 与旧行为保持一致：缺省/0 视作默认 40 行，上限 80
      const lyricLimit = Math.min(Math.max(Number(args.lyrics_limit) || DEFAULT_LYRIC_LINES, 0), MAX_LYRIC_LINES)
      const lyricLines = await fetchLyricLines(mid, lyricLimit)
      return { text: composeCard(song, located, lyricLimit, lyricLines) }
    },
  })

  const ready = `${TAG} qqmusic_read 已注册`
  console.log(ready)
  ctx.logger?.info(ready)
}
