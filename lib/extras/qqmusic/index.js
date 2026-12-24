/**
 * qqbot-qqmusic-tool — 读取 QQ 音乐分享卡片 / 歌曲元数据与歌词。
 *
 * 只调用 QQ 音乐公开 Web 接口（无需登录）：
 *   - fcg_play_single_song.fcg  → 歌名、歌手、专辑、时长、发行日期
 *   - fcg_query_lyric_new.fcg   → LRC 歌词
 * 不下载、不绕过任何版权音频或付费播放。
 */
export const name = 'qqbot-qqmusic-tool'
export const inject = ['tools']

const TOOL_NAME = 'qqmusic_read'
const REQUEST_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'
const SONG_API = 'https://c.y.qq.com/v8/fcg-bin/fcg_play_single_song.fcg'
const LYRIC_API = 'https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg'

// 歌词里常见的制作人员信息行，展示时过滤掉
const CREDIT_PREFIX = /^(作词|作曲|词|曲|编曲|制作人|制作|吉他|贝斯|鼓手|和声|弦乐|弦乐团|录音|录音师|主唱|人声|配唱|混音|母带|监制|出品|发行|OP|SP|音乐总监|统筹|企划|封面|设计|演唱|词曲)[：:]/;
const RECORDIST_PREFIX = /^(主唱|乐器|弦乐|人声)?录音师[：:]/;
const MIX_MASTER_PREFIX = /^混音\s*[\/／]\s*母带[：:]/;

function normalize(raw) {
  return String(raw ?? '').replace(/\s+/g, ' ').trim()
}

/** 从分享链接查询参数或裸 songmid / songid 中提取标识 */
function identifyTarget(raw) {
  const s = String(raw ?? '').trim()
  if (!s) return {}
  let parsed = null
  try { parsed = new URL(s) } catch { parsed = null }
  if (parsed) {
    const params = parsed.searchParams
    return {
      songmid: normalize(params.get('songmid') || params.get('media_mid') || ''),
      songid: normalize(params.get('songid') || ''),
      url: s,
    }
  }
  return {
    songmid: /^[0-9A-Za-z]{10,20}$/.test(s) ? s : '',
    songid: /^\d+$/.test(s) ? s : '',
    url: '',
  }
}

async function fetchJson(url, timeoutMs) {
  const res = await fetch(url, {
    headers: { 'user-agent': REQUEST_UA, referer: 'https://y.qq.com/', accept: 'application/json' },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.json()
}

/** 把 LRC 文本拆成纯歌词行：去掉时间轴、空行与制作人员署名 */
function extractLyrics(lrc) {
  return String(lrc ?? '')
    .split('\n')
    .map((line) => line.replace(/^\[[^\]]+\]\s*/, '').trim())
    .filter((line) => {
      if (!line) return false
      if (CREDIT_PREFIX.test(line)) return false
      if (RECORDIST_PREFIX.test(line)) return false
      if (MIX_MASTER_PREFIX.test(line)) return false
      return true
    })
}

function clock(seconds) {
  const total = Number(seconds) || 0
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export function apply(ctx) {
  const tools = ctx.get('tools')
  if (!tools?.register) {
    ctx.logger?.warn('[qqbot-qqmusic-tool] tools 服务不可用，工具未注册')
    return
  }
  const TIMEOUT_MS = 20000

  tools.register({
    name: TOOL_NAME,
    description: 'Read a QQ Music share card or song link. Extracts songmid/songid, then returns title, singers, album, release date, duration and a lyrics excerpt. Use this when a QQ message contains a i.y.qq.com / QQ Music card. It does not download copyrighted audio or bypass paid playback.',
    parameters: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'QQ Music share URL, songmid (003xIl0w0kepGm), or numeric songid.' },
        lyrics_limit: { type: 'integer', description: 'Max lyric lines (default 40, max 80; 0=no lyrics).' },
      },
      required: ['target'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
      render: (_args, value) => [{ type: 'text', text: value.text }],
    },
    async execute(args) {
      const target = String(args.target ?? '').trim()
      if (!target) throw new Error('qqmusic_read: target 不能为空')
      const found = identifyTarget(target)
      let songmid = found.songmid
      const songid = found.songid

      // 优先用 songmid 查歌曲信息；只有数字 songid 时，用 songid 参数再试一次（失败不抛错）
      let song = null
      if (songmid) {
        const info = await fetchJson(
          `${SONG_API}?songmid=${encodeURIComponent(songmid)}&format=json`,
          TIMEOUT_MS,
        )
        song = info?.data?.[0]
      }
      if (!song && songid) {
        const info = await fetchJson(
          `${SONG_API}?songid=${encodeURIComponent(songid)}&format=json`,
          TIMEOUT_MS,
        ).catch(() => null)
        song = info?.data?.[0]
      }
      if (!song) {
        return { text: `没有解析出 QQ 音乐歌曲信息：${target}\n请确认是 i.y.qq.com/v8/playsong.html 分享链接，或提供 songmid。` }
      }

      songmid = String(song.mid || songmid || '')
      const title = normalize(song.title || song.name || '(无标题)')
      const subtitle = normalize(song.subtitle || '')
      const singers = (song.singer ?? []).map((s) => normalize(s.name)).filter(Boolean)
      const album = song.album ?? {}
      const albumName = normalize(album.name || album.title || '')
      const release = normalize(album.time_public || song.time_public || '')
      const duration = clock(song.interval)

      const lines = [`【QQ音乐】${title}${subtitle ? `（${subtitle}）` : ''}`]
      if (singers.length) lines.push(`歌手：${singers.join(' / ')}`)
      if (albumName) lines.push(`专辑：${albumName}${release ? `（${release}）` : ''}`)
      lines.push(`时长：${duration}`)
      if (songmid) lines.push(`songmid：${songmid}`)
      lines.push(`链接：https://i.y.qq.com/v8/playsong.html?songmid=${encodeURIComponent(songmid)}`)

      // 与旧行为一致：未传或传 0 时回落到默认 40 行，上限 80 行
      const limit = Math.min(Math.max(Number(args.lyrics_limit) || 40, 0), 80)
      if (limit > 0 && songmid) {
        try {
          const lyricJson = await fetchJson(
            `${LYRIC_API}?songmid=${encodeURIComponent(songmid)}&format=json&nobase64=1`,
            TIMEOUT_MS,
          )
          const all = extractLyrics(lyricJson?.lyric)
          if (all.length) {
            lines.push('')
            lines.push(`歌词（前 ${Math.min(limit, all.length)} 行）：`)
            lines.push(all.slice(0, limit).join('\n'))
          }
        } catch { /* 歌词属于可选内容，拿不到就省略 */ }
      }

      lines.push('')
      lines.push('注：只读取公开元数据/歌词，不下载版权音频，也不绕过付费播放。')
      return { text: lines.join('\n') }
    },
  })
  console.log(`[qqbot-qqmusic-tool] ${TOOL_NAME} 已注册`)
  ctx.logger?.info(`[qqbot-qqmusic-tool] ${TOOL_NAME} 已注册`)
}
