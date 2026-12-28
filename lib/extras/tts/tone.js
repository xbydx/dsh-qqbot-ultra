/**
 * tone.js — 语音「语气 / 情绪」目录（v0.11.0）
 *
 * 供智能体工具 tts_tone / tts_speak({ tone }) 与各 TTS 引擎共用。
 * 每个语气条目包含两层信息：
 *   1) 跨引擎通用参数：rateMul（语速倍率）、pitchHz（Edge 音高偏移）、semitone（豆包音高 -12~12）、
 *      volume（音量倍率 0.5~2.0）、instruction（自然语言表达指令，给豆包 instructions / MiMo、百炼、OpenAI 指令用）
 *   2) 适用说明：desc / usage（什么时候适合用）
 *
 * 各引擎怎么落地：
 *   edge       原生 --rate / --pitch / --volume（按表中的 rateMul / pitchHz / volume 近似）
 *   doubao     原生 voice_settings.instructions + pitch + volume + speed
 *   mimo       写进自然语言指令（自然度最好）
 *   bailian    qwen-audio-* / cosyvoice-* → input.instruction；qwen3-tts-instruct-* → input.instructions；
 *              普通 qwen3-tts-flash 无原生语气，仅语速近似（并在 note 注明）
 *   gptsovits  无语气参数，按语速倍率近似（语气靠参考音频本身的情绪）
 *   openai     /v1/audio/speech 传 instructions（gpt-4o-mini-tts 等支持；被拒时自动去掉重试并注明）
 */

export const TTS_TONES = [
  {
    id: 'neutral', label: '中性',
    aliases: ['自然', '正常', '普通', '默认', '日常', '原声', 'neutral', 'normal', 'default'],
    desc: '不加额外语气，按音色本身自然朗读',
    usage: '日常聊天、普通说明，默认就是它',
    rateMul: 1, pitchHz: 0, semitone: 0, volume: 1, instruction: '',
  },
  {
    id: 'happy', label: '开心',
    aliases: ['高兴', '快乐', '愉快', '喜悦', '欢快', '乐呵呵', 'happy', 'joyful'],
    desc: '语调轻快上扬，带笑意',
    usage: '好消息、道喜、打招呼、夸人',
    rateMul: 1.06, pitchHz: 8, semitone: 2, volume: 1.08,
    instruction: '用开心愉悦、轻快上扬的语气说',
  },
  {
    id: 'excited', label: '激动',
    aliases: ['兴奋', '亢奋', '热情', '嗨', '激动万分', 'excited'],
    desc: '音调更高、语速偏快、音量偏大，情绪饱满',
    usage: '中奖、庆祝、安利、起哄、热闹场合',
    rateMul: 1.12, pitchHz: 12, semitone: 4, volume: 1.15,
    instruction: '用激动兴奋、充满热情的语气说',
  },
  {
    id: 'gentle', label: '温柔',
    aliases: ['柔和', '轻柔', '亲切', '温声细语', 'gentle', 'soft'],
    desc: '语速略慢、声音轻柔亲切',
    usage: '关心人、安慰、哄睡、哄小孩、说晚安',
    rateMul: 0.94, pitchHz: 2, semitone: 1, volume: 0.94,
    instruction: '用温柔亲切、轻声细语的语气说',
  },
  {
    id: 'sweet', label: '撒娇',
    aliases: ['卖萌', '可爱', '软萌', '甜', '甜腻', 'cute', 'sweet'],
    desc: '音调明显偏高、语速略慢，软萌带点尾音',
    usage: '求帮忙、撒娇、卖萌、和熟人耍赖',
    rateMul: 0.95, pitchHz: 14, semitone: 3, volume: 1,
    instruction: '用撒娇卖萌、软糯可爱、尾音微微上扬的语气说',
  },
  {
    id: 'angry', label: '生气',
    aliases: ['愤怒', '恼火', '发火', '气呼呼', '凶', 'angry'],
    desc: '音量偏大、语调偏冲，语气严厉',
    usage: '吐槽、警告、假装发火、表达不满',
    rateMul: 1.08, pitchHz: 5, semitone: 2, volume: 1.18,
    instruction: '用生气愤怒、语气严厉的口气说',
  },
  {
    id: 'sad', label: '悲伤',
    aliases: ['难过', '伤心', '失落', '低落', '忧伤', 'sad'],
    desc: '语速放慢、音调低沉、音量偏小',
    usage: '安慰人、倾诉、表达遗憾、伤感话题',
    rateMul: 0.86, pitchHz: -8, semitone: -3, volume: 0.88,
    instruction: '用悲伤难过、低沉缓慢的语气说',
  },
  {
    id: 'serious', label: '严肃',
    aliases: ['郑重', '正经', '正式', '认真', 'strict', 'serious'],
    desc: '语速略慢、音调偏沉，庄重认真',
    usage: '通知、提醒、安全警告、正事讨论',
    rateMul: 0.95, pitchHz: -4, semitone: -1, volume: 1.04,
    instruction: '用严肃认真、沉稳庄重的语气说',
  },
  {
    id: 'calm', label: '平静',
    aliases: ['冷静', '沉稳', '淡定', '从容', '平淡', 'calm'],
    desc: '不紧不慢、情绪平稳',
    usage: '解释原理、念稿、睡前、让人冷静下来',
    rateMul: 0.94, pitchHz: -2, semitone: -1, volume: 0.95,
    instruction: '用平静沉稳、不急不缓的语气说',
  },
  {
    id: 'whisper', label: '耳语',
    aliases: ['悄悄话', '低声', '小声', '轻声', '悄悄', 'whisper'],
    desc: '音量压得很低，像在耳边说悄悄话',
    usage: '秘密、八卦、哄睡、怕被别人听到',
    rateMul: 0.9, pitchHz: -3, semitone: -2, volume: 0.55,
    instruction: '用低声耳语、悄悄说话的语气说',
  },
  {
    id: 'shy', label: '害羞',
    aliases: ['羞涩', '腼腆', '不好意思', '娇羞', 'shy'],
    desc: '语速略慢、音调略高、音量偏小，带点迟疑',
    usage: '被夸、表白、不好意思、害羞回应',
    rateMul: 0.93, pitchHz: 3, semitone: 1, volume: 0.88,
    instruction: '用害羞腼腆、略带迟疑的语气说',
  },
  {
    id: 'surprised', label: '惊讶',
    aliases: ['吃惊', '惊喜', '震惊', '惊呆', '意外', 'surprised'],
    desc: '音调明显上扬、语速偏快',
    usage: '「真的吗？」「哇」、遇到意外消息',
    rateMul: 1.08, pitchHz: 14, semitone: 4, volume: 1.08,
    instruction: '用惊讶吃惊、语调上扬的语气说',
  },
  {
    id: 'playful', label: '活泼',
    aliases: ['俏皮', '调皮', '幽默', '搞怪', '欢脱', 'playful'],
    desc: '语速偏快、音调偏高，带点俏皮调皮',
    usage: '讲段子、开玩笑、活跃气氛、逗人',
    rateMul: 1.08, pitchHz: 10, semitone: 2, volume: 1.05,
    instruction: '用活泼俏皮、带点调皮的语气说',
  },
  {
    id: 'comforting', label: '安慰',
    aliases: ['治愈', '暖心', '安抚', '心疼', '体贴', 'comforting'],
    desc: '语速慢、音调柔和，充满耐心',
    usage: '对方难过、累了、受委屈时的安抚',
    rateMul: 0.9, pitchHz: -1, semitone: 0, volume: 0.94,
    instruction: '用温柔安慰、充满耐心的语气说',
  },
  {
    id: 'cold', label: '冷漠',
    aliases: ['冷淡', '高冷', '不屑', '冷冰冰', 'cold'],
    desc: '音调压平、没有起伏，带点疏离',
    usage: '吐槽、拒绝、高冷人设、阴阳怪气',
    rateMul: 0.96, pitchHz: -6, semitone: -2, volume: 0.96,
    instruction: '用冷淡平静、没有起伏的语气说',
  },
  {
    id: 'tired', label: '疲惫',
    aliases: ['困倦', '有气无力', '累', '没精神', '犯困', 'tired'],
    desc: '语速慢、音调低、音量小，有气无力',
    usage: '下班了、熬夜了、困了、不想动',
    rateMul: 0.85, pitchHz: -5, semitone: -2, volume: 0.86,
    instruction: '用疲惫困倦、有气无力的语气说',
  },
  {
    id: 'crying', label: '哭腔',
    aliases: ['哽咽', '委屈', '想哭', '带哭腔', 'crying'],
    desc: '语速偏慢、带哭腔和委屈感',
    usage: '委屈巴巴、求原谅、假装哭诉',
    rateMul: 0.9, pitchHz: 2, semitone: 0, volume: 0.9,
    instruction: '用带哭腔、委屈哽咽的语气说',
  },
  {
    id: 'bored', label: '无聊',
    aliases: ['乏味', '懒得理', '敷衍', '没兴趣', 'bored'],
    desc: '语速偏慢、音调偏低，提不起劲',
    usage: '敷衍、吐槽无聊、不想说话',
    rateMul: 0.93, pitchHz: -3, semitone: -1, volume: 0.92,
    instruction: '用无聊敷衍、提不起劲的语气说',
  },
]

export const DEFAULT_TONE = 'neutral'

const TONE_BY_ID = new Map(TTS_TONES.map((t) => [t.id, t]))

const TONE_LOOKUP = (() => {
  const map = new Map()
  for (const t of TTS_TONES) {
    map.set(t.id.toLowerCase(), t.id)
    map.set(t.label.toLowerCase(), t.id)
    for (const a of t.aliases || []) map.set(String(a).toLowerCase(), t.id)
  }
  return map
})()

/** 把用户/智能体给的语气词解析为语气 id；不认识返回 null */
export function findTone(value) {
  const key = String(value ?? '').trim().toLowerCase()
  if (!key) return null
  return TONE_LOOKUP.get(key) || (TONE_BY_ID.has(key) ? key : null)
}

/** 归一化为语气 id；不认识时回落到 fallback（默认 neutral） */
export function normalizeTone(value, fallback = DEFAULT_TONE) {
  return findTone(value) || fallback
}

/** 取语气元数据（任何输入都返回一条，兜底 neutral） */
export function toneMeta(value) {
  const id = findTone(value) || DEFAULT_TONE
  return TONE_BY_ID.get(id) || TONE_BY_ID.get(DEFAULT_TONE)
}

/** 语气列表文本（tts_tone({ tone: "list" }) 用） */
export function toneCatalogText() {
  const lines = ['可用语气（tts_tone 传 tone 设置，tts_speak 也可单次传 tone 覆盖）：']
  for (const t of TTS_TONES) {
    const extra = t.id === 'neutral' ? '' : `（语速×${t.rateMul}）`
    lines.push(`- ${t.id}｜${t.label}｜${t.desc}｜适合：${t.usage}${extra}`)
  }
  lines.push(`别名也认：如 高兴→happy、撒娇/卖萌→sweet、悄悄话→whisper、委屈→crying 等。重置：tts_tone({ reset: true })。`)
  return lines.join('\n')
}

/** Edge 音高：基础值（如 "+12Hz"）叠加语气偏移，范围 -50Hz ~ +50Hz */
export function edgeTonePitch(basePitch, tone) {
  const m = String(basePitch ?? '').trim().match(/^([+-]?\d+)\s*Hz$/i)
  const base = m ? Number(m[1]) : 0
  const hz = Math.max(-50, Math.min(50, base + (tone?.pitchHz || 0)))
  return `${hz >= 0 ? '+' : ''}${hz}Hz`
}

/** Edge 音量：语气 volume 倍率 → edge-tts --volume 的百分比字符串（如 "+8%" / "-12%"） */
export function edgeToneVolume(tone) {
  const vol = tone?.volume ?? 1
  const pct = Math.round((vol - 1) * 100)
  return `${pct >= 0 ? '+' : ''}${pct}%`
}

/** 语气在各引擎的落地方式说明（写进 tts_speak 返回的 note） */
export function toneNote(tone, providerId) {
  if (!tone || tone.id === 'neutral') return ''
  const how = {
    edge: '按音高/语速/音量近似表达',
    doubao: '豆包 instructions 表达指令 + 音高/音量',
    mimo: 'MiMo 自然语言指令（近似效果）',
    bailian: '百炼自然语言指令',
    gptsovits: 'GPT-SoVITS 无语气参数，按语速近似（语气取决于参考音频）',
    openai: 'OpenAI instructions 指令',
  }[providerId] || ''
  return `语气「${tone.label}」${how ? `：${how}` : ''}`
}