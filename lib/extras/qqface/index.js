/**
 * qqface — QQ 系统表情库（QFace QQNT 离线档案，546 个 QQ 原生表情）。
 *
 * 两种发送方式：
 *   1. 图片模式（mode="image"，默认）：随插件打包了 QQ 系统表情的静态 PNG（404 张，
 *      来自 QFace QQNT 表情库离线档案），选中后返回本地图片路径，模型再调用
 *      qqbot_send_file({ file_path }) 把表情图发到聊天里。
 *   2. 原生模式（mode="native"）：不图片，而是用 QQ 机器人官方的内嵌格式
 *      `<emoji:id>` 把真正的 QQ 系统表情塞进一条**纯文本消息**（msg_type=0 的
 *      content 字段）发出去。id 取自官方《Emoji 列表》（data/bot-emoji.json），
 *      按表情名称与档案对应——注意官方 ID（得意=4）和 QFace 档案的 QQ 表情编号
 *      （得意=104）不是同一套编号。官方文档写明内嵌格式只在 content 中生效、
 *      且“仅频道可用”，群聊/单聊是否解析由平台决定；若不解析，消息里会显示
 *      字面文本，此时应改用图片模式。官方列表没有的系统表情退回近似 Unicode emoji。
 *
 * 并注册两个工具：
 *   - qqface_list: 按名称 / QQ 代码 / 表情代码 / 情绪场景查表情
 *   - qqface_send: 选表情并发送（图片模式返回路径 / 原生模式直接发送）
 *
 * 图片懒拷贝：bundled 资源在插件目录（不在 qqbot_send_file 的路径白名单内），
 * 首次发送某个表情时才复制到 outDir（默认 <agent cwd>/downloads/qqface，位于白名单内）。
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

export const name = 'qqbot-qqface-tool';
export const inject = ['tools'];

const TAG = '[qqbot-qqface-tool]';
const LIST_TOOL = 'qqface_list';
const SEND_TOOL = 'qqface_send';
const HERE = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(HERE, 'data');
const DATA_INDEX = join(DATA_DIR, 'index.json');
const BOT_EMOJI_INDEX = join(DATA_DIR, 'bot-emoji.json');
const BUNDLED_IMG_DIR = join(DATA_DIR, 'img');
const DEFAULT_OUT_DIR = join(homedir(), '.dsh-qqbot', 'qqface');

/** 经典 > Unicode/Lottie > 互动/活动：同名多版本时优先用经典黄脸 */
const KIND_PREF = { classic: 3, unicode: 2, lottie: 2, interactive: 1, game: 1, activity: 1 };

const TYPE_ALIASES = {
  classic: 'classic',
  经典: 'classic',
  经典表情: 'classic',
  小黄脸: 'classic',
  lottie: 'lottie',
  动画: 'lottie',
  动画表情: 'lottie',
  lottie动画表情: 'lottie',
  unicode: 'unicode',
  符号: 'unicode',
  符号表情: 'unicode',
  unicode符号表情: 'unicode',
  activity: 'activity',
  活动: 'activity',
  活动限定: 'activity',
  活动限定动画: 'activity',
  game: 'game',
  玩法: 'game',
  互动玩法: 'game',
  interactive: 'interactive',
  互动表情: 'interactive',
};

let cache = null;
let botCache = null;

/** 官方机器人 Emoji 列表（仅 type=1 系统表情，id 即 <emoji:id> 的 id） */
export function loadBotEmoji() {
  if (botCache) return botCache;
  const parsed = JSON.parse(readFileSync(BOT_EMOJI_INDEX, 'utf8'));
  botCache = (Array.isArray(parsed.emoji) ? parsed.emoji : [])
    .filter(e => e && Number.isFinite(Number(e.id)) && typeof e.name === 'string')
    .map(e => ({ id: Number(e.id), name: e.name }));
  return botCache;
}

export function loadFaces() {
  if (cache) return cache;
  const parsed = JSON.parse(readFileSync(DATA_INDEX, 'utf8'));
  const faces = Array.isArray(parsed.faces) ? parsed.faces : [];
  // 按名称挂上官方 <emoji:id> 的 ID（同名的多个版本共用一个官方 ID）
  try {
    const botByName = new Map(loadBotEmoji().map(e => [e.name.toLowerCase(), e]));
    for (const face of faces) {
      const hit = botByName.get(String(face.name ?? '').trim().toLowerCase());
      if (hit) face.botId = hit.id;
    }
  } catch { /* 官方列表缺失不影响图片模式 */ }
  cache = {
    source: parsed.source ?? '',
    syncedAt: parsed.syncedAt ?? '',
    faces,
  };
  return cache;
}

const normalize = (input) => String(input ?? '').trim().toLowerCase();

function matchType(face, typeFilter) {
  const q = normalize(typeFilter);
  if (!q) return true;
  const mapped = TYPE_ALIASES[q];
  if (mapped) return face.kind === mapped;
  // 中文「互动」同时覆盖互动玩法与互动表情
  if (q === '互动') return face.kind === 'game' || face.kind === 'interactive';
  return face.kind === q || face.type.toLowerCase().includes(q);
}

/** 打分：名称/代码/QQ代码完全匹配 > 名称包含 > 含义/关键词包含 > 逐字命中 */
export function scoreFace(face, term) {
  if (!term) return 1;
  const faceName = face.name.toLowerCase();
  const code = (face.code ?? '').toLowerCase();
  const codeBare = code.replace(/^\//, '');
  const qq = String(face.qq ?? '');
  const meaning = (face.meaning ?? '').toLowerCase();
  const keywords = (face.keywords ?? []).join(' ').toLowerCase();
  // v0.9.4：每张表情都人工审图打了情绪 / 场合 / 标签，作为高频检索词参与打分
  const tags = (face.tags ?? []).join(' ').toLowerCase();
  const mood = `${face.emotion ?? ''} ${face.scene ?? ''}`.toLowerCase();
  const emoji = (face.emoji ?? '').toLowerCase();

  if (faceName === term || code === term || codeBare === term || qq === term) return 120;
  if (emoji && term === emoji) return 110;
  let score = 0;
  if (faceName.includes(term) || (faceName.length >= 2 && term.includes(faceName))) score = Math.max(score, 70);
  if (term.length >= 2 && (codeBare.includes(term) || (face.code ?? '').includes(String(term).trim()))) score = Math.max(score, 60);
  if (meaning.includes(term) || keywords.includes(term)) score = Math.max(score, 50);
  if (mood.includes(term)) score = Math.max(score, 46);
  if (tags.includes(term)) score = Math.max(score, 44);
  if (score > 0) return score;
  // 逐字命中（如「无语」不能整词命中「冒汗：无语、无奈」时不会走到这里，此分支兜底长句乱配）
  if (term.length < 2) return 0;
  let hit = 0;
  for (const ch of term) {
    if (ch.trim() && (faceName.includes(ch) || meaning.includes(ch) || keywords.includes(ch) || mood.includes(ch) || tags.includes(ch))) hit += 1;
  }
  return hit >= Math.max(2, Math.ceil(term.length * 0.6)) ? hit * 5 : 0;
}

const prefOf = (face) => (face.file ? 10 : 0) + (KIND_PREF[face.kind] ?? 0);

export function findFace(term, opts = {}) {
  const q = normalize(term);
  if (!q) return null;
  const { faces } = loadFaces();
  let best = null;
  let bestScore = 0;
  let bestPref = -1;
  for (const face of faces) {
    if (!matchType(face, opts.type)) continue;
    if (opts.onlyWithImage && !face.file) continue;
    const s = scoreFace(face, q);
    if (s <= 0) continue;
    const p = prefOf(face);
    if (s > bestScore || (s === bestScore && p > bestPref)) {
      best = face;
      bestScore = s;
      bestPref = p;
    }
  }
  return best;
}

/**
 * 按名称在官方机器人 Emoji 列表里找系统表情（只按名字，不按数字——官方 ID 与 QFace
 * 的 QQ 表情编号是两套编号，数字走 findFace 的旧语义）。
 */
export function findBotEmoji(term) {
  const q = normalize(term).replace(/^\/+/, '');
  if (!q) return null;
  let list;
  try {
    list = loadBotEmoji();
  } catch {
    return null;
  }
  const exact = list.find(e => e.name.toLowerCase() === q);
  if (exact) return exact;
  let best = null;
  let bestScore = 0;
  for (const e of list) {
    const n = e.name.toLowerCase();
    let s = 0;
    if (n.startsWith(q) || (q.length >= 2 && q.startsWith(n))) s = 60;
    else if (n.includes(q) || (q.length >= 2 && q.includes(n))) s = 40;
    if (s > bestScore) {
      best = e;
      bestScore = s;
    }
  }
  return best;
}

/**
 * 原生表情解析：返回 { face, bot, name, token }；token 是写进文本消息 content 的片段
 * （官方系统表情为 `<emoji:id>`，官方列表没有的退回近似 Unicode emoji）；都没有则 null。
 */
export function resolveNative(term) {
  const q = normalize(term);
  if (!q) return null;
  let archive = null;
  try {
    archive = findFace(term);
  } catch {
    archive = null;
  }
  const botDirect = () => {
    const hit = findBotEmoji(term);
    if (!hit) return null;
    const sameName = archive && String(archive.name ?? '').toLowerCase() === hit.name.toLowerCase();
    return { face: sameName ? archive : null, bot: hit, name: hit.name, token: `<emoji:${hit.id}>` };
  };
  // 0) 用户给的名字与官方列表里的表情同名：直接用官方那个（如「加油抱抱」= 246，不让档案的「抱抱」截胡）
  const qName = q.replace(/^\/+/, '');
  const exactBot = loadBotEmoji().find(e => e.name.toLowerCase() === qName);
  if (exactBot) {
    const sameName = archive && String(archive.name ?? '').toLowerCase() === exactBot.name.toLowerCase();
    return { face: sameName ? archive : null, bot: exactBot, name: exactBot.name, token: `<emoji:${exactBot.id}>` };
  }
  // 1) 档案里有强匹配（同名 / 同代码 / 名字直接包含）时，以档案选中的那个表情为准：
  //    先按它的名字对官方列表，对不上再用它的近似 Unicode emoji。
  if (archive && scoreFace(archive, q) >= 60) {
    const byName = loadBotEmoji().find(e => e.name.toLowerCase() === String(archive.name ?? '').toLowerCase());
    if (byName) return { face: archive, bot: byName, name: archive.name, token: `<emoji:${byName.id}>` };
    const emoji = String(archive.emoji ?? '').trim();
    if (emoji) return { face: archive, bot: null, name: archive.name, token: emoji };
    // 档案选中的表情既没官方 ID 也没近似符号（多为 Lottie 独有表情）：再试官方列表按名字兜底
    return botDirect();
  }
  // 2) 档案只有弱匹配（靠含义/关键词命中）：优先用官方列表直查的名字（如「加油」→ 315）
  return botDirect() ?? (archive ? fallbackFromArchive(archive) : null);
}

function fallbackFromArchive(archive) {
  const byName = loadBotEmoji().find(e => e.name.toLowerCase() === String(archive.name ?? '').toLowerCase());
  if (byName) return { face: archive, bot: byName, name: archive.name, token: `<emoji:${byName.id}>` };
  const emoji = String(archive.emoji ?? '').trim();
  if (emoji) return { face: archive, bot: null, name: archive.name, token: emoji };
  return null;
}

export function listFaces(query, limit = 12, opts = {}) {
  const q = normalize(query);
  const cap = Math.max(1, Math.min(50, Number.isFinite(limit) ? Math.floor(limit) : 12));
  const { faces } = loadFaces();
  const rows = [];
  for (const face of faces) {
    if (!matchType(face, opts.type)) continue;
    if (opts.onlyWithImage && !face.file) continue;
    const s = scoreFace(face, q);
    if (q && s < 5) continue;
    rows.push({ face, score: s, pref: prefOf(face) });
  }
  rows.sort((a, b) => b.score - a.score || b.pref - a.pref);
  return rows.slice(0, cap).map(r => r.face);
}

const formatFace = (face) => {
  const emoji = face.emoji ? `${face.emoji} ` : '';
  const img = face.file ? '有图' : '无图';
  const bot = face.botId !== undefined ? `官方表情ID ${face.botId}｜` : '无官方原生ID｜';
  const note = face.meaning ? ` — ${face.meaning}` : '';
  const semantic = [];
  if (face.emotion) semantic.push(`情绪:${face.emotion}`);
  if (face.scene) semantic.push(`场景:${face.scene}`);
  if (Array.isArray(face.tags) && face.tags.length > 0) semantic.push(`标签:${face.tags.slice(0, 8).join('/')}`);
  const tagNote = semantic.length > 0 ? `｜${semantic.join('｜')}` : '';
  return `${emoji}${face.name}（QQ代码 ${face.qq}｜${bot}${face.code}｜${face.type}｜${img}）${note}${tagNote}`;
};

const LIST_DESCRIPTION = 'Search the built-in QQ system face library (546 official QQ faces: classic yellow faces, Lottie/animated faces, Unicode symbol faces, activity and interactive faces) by face name, QQ face code/number (e.g. 114 / 白眼 122), /code (e.g. /微笑) or mood/scene keyword. Every face has been reviewed and tagged with emotion / scene / tags (7+ Chinese keywords like 无语, 开心, 晚安, 吃瓜, 摸鱼, 加油, 抱抱, 干杯), so you can search by what you want to express (e.g. 无语 / 开心 / 被夸 / 求安慰 / 上班摸鱼 / 端午 / 过年). Returns QQ code, official bot emoji ID (官方表情ID), /code, type, whether the picture is bundled (有图/无图), meaning, emotion, scene and tags. To send one: call qqface_send with the chosen name, then call qqbot_send_file({ file_path }) with the returned picture path.';
const SEND_DESCRIPTION = 'Send one QQ system face to the current QQ chat. Returns the absolute path of the official QQ face picture; you MUST then call qqbot_send_file({ file_path }) with that path to send it as an image. Always use this tool for QQ faces — do NOT type raw "<emoji:...>" tags in replies: QQ private/group chats do not parse them and users only see plain literal text (verified in real chat). Accepts a face name (e.g. 微笑, doge, 裂开, 无语, 吃瓜, 流泪, 加油), a QQ face code/number (e.g. 122), a /code (e.g. /白眼) or a mood description. If a face has no bundled picture, the result suggests a close Unicode emoji to use instead or another face to pick.';

const LIST_PARAMS = {
  type: 'object',
  properties: {
    query: { type: 'string', description: 'Optional filter: face name, /code, QQ face number, or mood/scene keyword (Chinese preferred, e.g. 微笑 / 无语 / 吃瓜 / 晚安 / 裂开).' },
    type: { type: 'string', description: 'Optional type filter: 经典表情 (classic) / Lottie 动画表情 (lottie) / Unicode 符号表情 (unicode) / 活动限定动画 (activity) / 互动玩法 (game) / 互动表情 (interactive).' },
    only_with_image: { type: 'boolean', description: 'If true, only return faces whose picture is bundled (可直接发送图片). Default false.' },
    limit: { type: 'integer', description: 'Max rows to return (default 12, max 50).', minimum: 1, maximum: 50 },
  },
  additionalProperties: false,
};

const SEND_PARAMS = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Face name (e.g. 微笑 / doge / 裂开 / 无语 / 吃瓜 / 加油), /code (e.g. /白眼), QQ face number (e.g. 122), or a mood description such as 无语 / 晚安 / 开心.' },
    mode: { type: 'string', enum: ['image', 'native'], description: 'Leave unset. "native" is disabled by default: QQ private/group chats do not parse <emoji:id> inline tags and show plain text instead (verified); the tool falls back to image mode unless the plugin config explicitly sets extras.qqface.allowNative=true.' },
    text: { type: 'string', description: 'Only used when native mode is explicitly enabled via extras.qqface.allowNative=true; otherwise ignored.' },
  },
  required: ['name'],
  additionalProperties: false,
};

const LIST_OUTPUT = {
  schema: {
    type: 'object',
    properties: {
      text: { type: 'string' },
      count: { type: 'integer' },
    },
    required: ['text', 'count'],
    additionalProperties: false,
  },
  render: (_args, value) => [{ type: 'text', text: value.text }],
};

const SEND_OUTPUT = {
  schema: {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      name: { type: 'string' },
      emoji: { type: 'string' },
      meaning: { type: 'string' },
      text: { type: 'string' },
      qqCode: { type: 'string' },
      code: { type: 'string' },
      type: { type: 'string' },
      status: { type: 'string' },
      path: { type: 'string' },
      mode: { type: 'string' },
      native: { type: 'boolean' },
      sent: { type: 'boolean' },
      content: { type: 'string' },
      botEmojiId: { type: 'integer' },
    },
    required: ['id', 'name', 'emoji', 'meaning', 'text'],
    additionalProperties: false,
  },
  render: (_args, value) => [{ type: 'text', text: value.text }],
};

function expandHome(p) {
  const s = String(p ?? '').trim();
  if (s === '~') return homedir();
  if (s.startsWith('~/') || s.startsWith('~\\')) return join(homedir(), s.slice(2));
  return s;
}

/** 把随插件打包的 PNG 懒拷贝到可发送目录，返回绝对路径 */
function materialize(face, outDir) {
  const dest = resolve(join(outDir, face.file));
  if (existsSync(dest)) return dest;
  const src = join(BUNDLED_IMG_DIR, face.file);
  if (!existsSync(src)) throw new Error(`内置表情图片缺失: ${face.file}`);
  mkdirSync(outDir, { recursive: true });
  copyFileSync(src, dest);
  return dest;
}

function isNativeArg(input) {
  const m = normalize(input);
  return m === 'native' || m === '原生' || m === '原生表情' || m === '真表情';
}

/**
 * 解析发送模式。
 *
 * v0.9.3 起：原生模式（<emoji:id> 纯文本内嵌）在 QQ 群聊/单聊**实测不解析**，
 * 对方只会看到普通文字（如「<emoji:4>」），所以默认停用——无论参数还是配置，
 * 只有显式设置 extras.qqface.allowNative=true（仅频道场景调试用）才会真的发原生消息；
 * 否则一律回退图片模式，绝不发字面 tag。
 */
function resolveMode(input, cfg) {
  const m = normalize(input);
  const wantsNative = isNativeArg(input) || (cfg.allowNative === true && cfg.preferNative === true && m === '');
  if (cfg.allowNative !== true) return 'image';
  if (wantsNative) return 'native';
  return 'image';
}

export const apply = (ctx, config = {}) => {
  const registry = ctx.get('tools');
  if (typeof registry?.register !== 'function') {
    ctx.logger?.warn(`${TAG} tools 服务不可用，工具未注册`);
    return;
  }
  const cfg = config && typeof config === 'object' ? config : {};
  const outDir = resolve(expandHome(cfg.outDir ?? DEFAULT_OUT_DIR));
  const allowNative = cfg.allowNative === true;

  let faces;
  let botCount = 0;
  try {
    faces = loadFaces().faces;
    botCount = loadBotEmoji().length;
  } catch (err) {
    ctx.logger?.warn(`${TAG} QQ 表情数据加载失败: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }

  /** 原生模式：把 <emoji:id>（或近似 Unicode emoji）写进纯文本消息直接发出去 */
  const sendNative = async (term, textArg, exec) => {
    const resolved = resolveNative(term);
    if (!resolved) {
      throw new Error(`qqface_send: 没找到「${term}」对应的 QQ 原生表情（官方 Emoji 列表与表情档案里都没有），可先用 qqface_list 查询，或改用 mode=image 发送图片`);
    }
    const { face, bot, name: faceName, token } = resolved;
    const base = {
      id: face && Number.isFinite(face.qq) ? face.qq : 0,
      name: faceName,
      emoji: face?.emoji ?? '',
      meaning: face?.meaning ?? '',
      qqCode: String(face?.qq ?? ''),
      code: face?.code ?? '',
      type: bot ? 'QQ 机器人系统表情' : (face?.type ?? 'Unicode 符号表情'),
      status: bot ? '原生' : '近似符号',
      mode: 'native',
      native: true,
      botEmojiId: bot ? bot.id : 0,
    };
    if (typeof cfg.sendText !== 'function') {
      return {
        ...base,
        sent: false,
        content: '',
        text: `当前插件实例没有注入纯文本发送通道，无法发送原生表情。请改用 mode="image" 取图片路径，再调用 qqbot_send_file 发送。`,
      };
    }
    const target = typeof cfg.resolveTarget === 'function' ? cfg.resolveTarget(exec?.agent) : undefined;
    if (!target || !target.targetId) {
      return {
        ...base,
        sent: false,
        content: '',
        text: `当前不在 QQ 聊天会话里（无法确定发送目标），原生表情没有发出。请在 QQ 对话中调用，或改用 mode="image" 取图片路径再由模型交付。`,
      };
    }
    const rawText = typeof textArg === 'string' ? textArg : '';
    const content = rawText.includes('{face}') ? rawText.split('{face}').join(token) : rawText + token;
    try {
      await cfg.sendText(target, content);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`qqface_send: 原生表情发送失败（${reason}）。如果平台不支持 <emoji:id> 内嵌格式，请改用 mode="image" 取图片路径再 qqbot_send_file 发送`);
    }
    const via = bot
      ? `官方 Emoji 列表 ID ${bot.id}，文本消息内嵌 ${token}`
      : `官方 Emoji 列表里没有同名系统表情，退回近似 Unicode 符号「${token}」`;
    return {
      ...base,
      sent: true,
      content,
      text: [
        `已按 QQ 原生表情发送：${faceName}（${via}）`,
        `实际发送的文本消息：${content}`,
        '提示：官方文档写明 <emoji:id> 仅保证在频道消息生效；如果 QQ 里看到的是字面 <emoji:…> 文本而不是表情，说明当前单聊/群聊不解析该格式，请改用 mode="image" 发图片。',
      ].join('\n'),
    };
  };

  registry.register({
    name: LIST_TOOL,
    description: LIST_DESCRIPTION,
    parameters: LIST_PARAMS,
    output: LIST_OUTPUT,
    execute: async (args) => {
      const rows = listFaces(args?.query, args?.limit ?? 12, {
        type: args?.type,
        onlyWithImage: args?.only_with_image === true,
      });
      const countRows = rows.length;
      const nativeCount = faces.filter(f => f.botId !== undefined).length;
      const text = countRows === 0
        ? '没有找到匹配的 QQ 系统表情，试试直接说表情名（如 微笑、doge、裂开、吃瓜、无语），或去掉类型 / 仅看有图 的限制。'
        : [`QQ 系统表情库（共 ${faces.length} 个，有图 ${faces.filter(f => f.file).length} 个）：`, ...rows.map(formatFace), '', '发送：qqface_send({ name }) 返回图片路径，再调 qqbot_send_file 发出去。不要用 <emoji:id> 原生内嵌格式——QQ 群聊/私聊不解析，实测只会显示成普通文字。'].join('\n');
      return { text, count: countRows };
    },
  });

  registry.register({
    name: SEND_TOOL,
    description: SEND_DESCRIPTION,
    parameters: SEND_PARAMS,
    output: SEND_OUTPUT,
    execute: async (args, exec) => {
      const term = String(args?.name ?? '').trim();
      if (!term) throw new Error('qqface_send: name 不能为空');
      const mode = resolveMode(args?.mode, cfg);
      const blockedNote = isNativeArg(args?.mode) && !allowNative
        ? '【说明】QQ 群聊/私聊不解析 <emoji:id> 原生内嵌格式（实测显示为普通文字），原生模式已停用，本次自动改用图片模式：\n'
        : '';

      if (mode === 'native') {
        return sendNative(term, args?.text, exec);
      }

      const face = findFace(term);
      if (!face) throw new Error(`qqface_send: 没找到「${term}」对应的 QQ 系统表情，可先用 qqface_list 查询`);
      const base = {
        id: Number.isFinite(face.qq) ? face.qq : 0,
        name: face.name,
        emoji: face.emoji ?? '',
        meaning: face.meaning ?? '',
        qqCode: String(face.qq ?? ''),
        code: face.code ?? '',
        type: face.type ?? '',
        status: face.status ?? '',
        mode: 'image',
        native: false,
        botEmojiId: face.botId ?? 0,
      };
      if (face.file) {
        let path;
        try {
          path = materialize(face, outDir);
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err);
          const fallback = face.emoji ? `可改用近似 emoji「${face.emoji}」原样嵌进回复文本。` : '换一个表情（qqface_list 指定 only_with_image=true）再试。';
          return {
            ...base,
            text: `${blockedNote}QQ 系统表情「${face.name}」图片准备失败（${reason}）。${fallback}`,
          };
        }
        return {
          ...base,
          path,
          text: [
            `${blockedNote}已选 QQ 系统表情：${face.name}（QQ代码 ${face.qq}｜表情代码 ${face.code}｜${face.type}）`,
            `图片：${path}`,
            `请调用 qqbot_send_file({ file_path: ${JSON.stringify(path)} }) 发送这张 QQ 表情图片。`,
          ].join('\n'),
        };
      }
      const fallback = face.emoji
        ? `该表情在 QQNT 表情库中资源暂缺（没有图片文件），可用近似 emoji「${face.emoji}」原样嵌进文本回复发送，或换一个同义的有图表情（qqface_list）。`
        : '该表情在 QQNT 表情库中资源暂缺（没有图片文件），也没有可替代的 emoji；请用 qqface_list({ query, only_with_image: true }) 换一个同义的有图表情。';
      return { ...base, text: `${blockedNote}已选 QQ 系统表情：${face.name}（QQ代码 ${face.qq}｜表情代码 ${face.code}｜${face.type}）。${fallback}` };
    },
  });

  const ready = `${TAG} ${LIST_TOOL} / ${SEND_TOOL} 已注册（表情库 ${faces.length} 条，有图 ${faces.filter(f => f.file).length} 条，官方原生表情 ${botCount} 条，输出目录 ${outDir}）`;
  console.log(ready);
  ctx.logger?.info(ready);
};

export const __testing = { loadFaces, loadBotEmoji, findFace, findBotEmoji, resolveNative, listFaces, scoreFace };