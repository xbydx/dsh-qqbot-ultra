import { createManagedInterval, stopManagedTimer } from '../../process/supervisor.js';
/**
 * plus（v0.24.0）：新增的 10 项增强能力合集（按功能独立开关，单个失败不影响其它）。
 * 1 自动记忆提炼 · 2 网页变化监控 · 3 群报名接龙/简易记账（投票沿用 qqbot_poll）
 * 4 聊天周报/月报 · 5 AI 自动化规则 · 6 知识库文件夹增量同步
 * 7 多角色音色预设 · 9 日常工具箱 · 10 表情包以图搜索入口（10 在 sticker 模块）
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join, resolve, basename, extname, dirname } from 'node:path';
import { homedir } from 'node:os';
import { randomUUID, createHash } from 'node:crypto';
import { completeText, parseTargetString } from '../common.js';
import { loadStore, saveStore, saveMemory, resolveSettings as resolveMemorySettings } from '../memory/index.js';
import { addDocument, loadStore as loadKStore, resolveSettings as resolveKSettings } from '../knowledge/index.js';
import { setVoicePref } from '../tts/prefs.js';
import { loadIndex as loadStickerIndex, searchStickers } from '../sticker/index.js';

export const name = 'qqbot-plus-toolkit';
export const inject = ['tools', 'llm'];
const TAG = '[qqbot-plus]';

function expandHome(p) {
  const s = String(p ?? '').trim();
  if (s === '~') return homedir();
  if (s.startsWith('~/') || s.startsWith('~\\')) return join(homedir(), s.slice(2));
  return s;
}
function readJson(file, fallback) {
  try { return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback; } catch { return fallback; }
}
function writeJson(file, data) {
  try {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 1), 'utf8');
    renameSync(tmp, file);
  } catch { /* 持久化失败不影响内存态 */ }
}
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const nowIso = () => new Date().toISOString();
const clip = (s, n) => { const t = String(s ?? '').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };

// ── 配置解析 ──
export function parseVoicePresets(raw) {
  const out = [];
  const lines = Array.isArray(raw) ? raw : String(raw ?? '').split(/\r?\n/);
  for (const line of lines) {
    const s = String(line ?? '').trim();
    if (!s || s.startsWith('#')) continue;
    const eq = s.indexOf('=');
    if (eq <= 0) continue;
    const label = s.slice(0, eq).trim();
    const parts = s.slice(eq + 1).split('|').map((x) => x.trim());
    const [provider = '', voice = '', speed = '', tone = ''] = parts;
    const sp = Number(speed);
    out.push({ name: label, provider, voice, speed: Number.isFinite(sp) && sp >= 0.5 && sp <= 2 ? sp : undefined, tone: tone || undefined });
  }
  return out;
}
export function parseAutomationRules(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return [];
  let arr;
  try { arr = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(arr)) return [];
  const whenOk = ['keyword', 'schedule', 'file_change', 'web_change'];
  const actionOk = ['reply', 'ai', 'notify'];
  const out = [];
  arr.forEach((r, i) => {
    if (!r || typeof r !== 'object') return;
    const when = String(r.when ?? '').trim();
    if (!whenOk.includes(when)) return;
    const action = actionOk.includes(r.action) ? r.action : 'reply';
    const text = String(r.text ?? r.prompt ?? r.match ?? '').trim();
    if (!text) return;
    out.push({
      id: String(r.id || `cfg-${i + 1}`), when, action,
      match: String(r.match ?? '').trim(),
      time: /^\d{1,2}:\d{2}$/.test(String(r.time ?? '')) ? String(r.time) : '09:00',
      weekday: Number.isFinite(Number(r.weekday)) ? Math.max(0, Math.min(6, Number(r.weekday))) : undefined,
      day: Number.isFinite(Number(r.day)) ? Math.max(1, Math.min(31, Number(r.day))) : undefined,
      target: String(r.target ?? '').trim(),
      text
    });
  });
  return out;
}

// ── 工具箱纯函数 ──
const UNITS = {
  length: { m: 1, km: 1000, cm: 0.01, mm: 0.001, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344 },
  weight: { kg: 1, g: 0.001, mg: 0.000001, t: 1000, lb: 0.45359237, oz: 0.028349523 },
  data: { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3, tb: 1024 ** 4 },
};
export function convertUnit(value, from, to) {
  const f = String(from ?? '').toLowerCase().trim(), t = String(to ?? '').toLowerCase().trim(), n = Number(value);
  if (!Number.isFinite(n)) throw new Error('unit: value 必须是数字');
  if (f === 'c' && t === 'f') return n * 9 / 5 + 32;
  if (f === 'f' && t === 'c') return (n - 32) * 5 / 9;
  if (f === 'c' && t === 'k') return n + 273.15;
  if (f === 'k' && t === 'c') return n - 273.15;
  for (const cat of Object.values(UNITS)) if (f in cat && t in cat) return n * cat[f] / cat[t];
  throw new Error(`unit: 不支持 ${from} → ${to}（支持温度 c/f/k，长度 m/km/cm/mm/in/ft/yd/mi，重量 kg/g/mg/t/lb/oz，数据 b/kb/mb/gb/tb）`);
}
export async function runToolbox(args = {}) {
  const action = String(args.action ?? '').trim();
  const text = String(args.text ?? '');
  if (action === 'timestamp') {
    const raw = args.text ?? args.value;
    if (raw === undefined || raw === null || String(raw).trim() === '') return { text: `当前时间戳：${Math.floor(Date.now() / 1000)}（毫秒 ${Date.now()}）\n${new Date().toLocaleString('zh-CN', { hour12: false })}` };
    const s = String(raw).trim();
    const n = Number(s);
    const d = Number.isFinite(n) && /^\d+$/.test(s) ? new Date(s.length >= 13 ? n : n * 1000) : new Date(s);
    if (Number.isNaN(d.getTime())) throw new Error('timestamp: 无法识别时间，请给 Unix 秒/毫秒时间戳或 ISO/常见日期字符串');
    return { text: `时间：${d.toLocaleString('zh-CN', { hour12: false })}\nUnix 秒：${Math.floor(d.getTime() / 1000)}\nUnix 毫秒：${d.getTime()}\nISO：${d.toISOString()}` };
  }
  if (action === 'unit') return { text: `${args.value} ${args.from} = ${Number(convertUnit(args.value, args.from, args.to)).toPrecision(10).replace(/\.?0+$/, '')} ${args.to}` };
  if (action === 'json') {
    const parsed = JSON.parse(text);
    return { text: args.pretty === false ? JSON.stringify(parsed) : JSON.stringify(parsed, null, 2) };
  }
  if (action === 'password') {
    const len = Math.max(6, Math.min(128, Number(args.length) || 16));
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_=+';
    const bytes = new Uint8Array(len); (await import('node:crypto')).webcrypto.getRandomValues(bytes);
    return { text: Array.from(bytes, (b) => chars[b % chars.length]).join('') };
  }
  if (action === 'uuid') return { text: randomUUID() };
  if (action === 'base64_encode') return { text: Buffer.from(text, 'utf8').toString('base64') };
  if (action === 'base64_decode') return { text: Buffer.from(text, 'base64').toString('utf8') };
  if (action === 'url_encode') return { text: encodeURIComponent(text) };
  if (action === 'url_decode') return { text: decodeURIComponent(text) };
  if (action === 'hash') {
    const alg = ['md5', 'sha1', 'sha256', 'sha512'].includes(String(args.algo ?? '').toLowerCase()) ? String(args.algo).toLowerCase() : 'sha256';
    return { text: createHash(alg).update(text).digest('hex') };
  }
  if (action === 'qrcode') {
    const data = text.trim(); if (!data) throw new Error('qrcode: text 不能为空');
    return { text: `二维码图片链接（打开或发到 QQ 即可扫码）：https://quickchart.io/qr?size=320&text=${encodeURIComponent(data)}` };
  }
  if (action === 'shorten') {
    const url = text.trim(); if (!/^https?:\/\//i.test(url)) throw new Error('shorten: 需要 http(s) 链接');
    try {
      const resp = await fetch(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(8000) });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const short = (await resp.text()).trim();
      if (!/^https?:\/\//i.test(short)) throw new Error('返回异常');
      return { text: short };
    } catch (e) { return { text: `短链服务不可用（${e instanceof Error ? e.message : e}），原链接：${url}` }; }
  }
  throw new Error('toolbox: action 不支持；可选 timestamp/unit/json/password/uuid/base64_encode/base64_decode/url_encode/url_decode/hash/qrcode/shorten');
}

// ── 群报名接龙 / 简易记账 ──
export function boardOp(store, action, args, sender = {}) {
  const key = args.targetKey || 'default';
  const boards = store[ key ] ?? (store[key] = { signups: {}, ledgers: {} });
  if (action === 'signup_create') {
    const title = String(args.title ?? '').trim() || '报名接龙';
    const id = `sg-${Object.keys(boards.signups).length + 1}`;
    boards.signups[id] = { id, title, note: String(args.note ?? '').trim(), slots: Number(args.slots) > 0 ? Number(args.slots) : 0, entries: [], closed: false, createdAt: Date.now() };
    return { text: `已发起报名接龙「${title}」（${id}）${boards.signups[id].slots ? `，限 ${boards.signups[id].slots} 人` : ''}。让大家调用 group_board({action:"signup_join", id:"${id}", name:"…"}) 报名。` };
  }
  if (action === 'signup_join') {
    const id = String(args.id ?? '').trim() || Object.keys(boards.signups).slice(-1)[0];
    const s = boards.signups[id]; if (!s) throw new Error('找不到报名接龙，请先 group_board signup_create 或用 signup_list 查看');
    if (s.closed) throw new Error('该报名接龙已结束');
    const name = String(args.name ?? '').trim() || sender.senderName || sender.senderId || '群友';
    if (s.entries.some((e) => e.name === name || (sender.senderId && e.senderId === sender.senderId))) return { text: `${name} 已经在「${s.title}」里报过名了。` };
    if (s.slots && s.entries.length >= s.slots) return { text: `「${s.title}」名额已满（${s.slots} 人）。` };
    s.entries.push({ name, senderId: sender.senderId || '', at: Date.now() });
    return { text: `✅ ${name} 已报名「${s.title}」（${s.entries.length}/${s.slots || '不限'}）\n` + (args.print !== false ? formatSignup(s) : '') };
  }
  if (action === 'signup_list') {
    const id = String(args.id ?? '').trim() || Object.keys(boards.signups).slice(-1)[0];
    const s = boards.signups[id]; if (!s) throw new Error('还没有任何报名接龙');
    return { text: formatSignup(s) };
  }
  if (action === 'signup_close') {
    const id = String(args.id ?? '').trim() || Object.keys(boards.signups).slice(-1)[0];
    const s = boards.signups[id]; if (!s) throw new Error('找不到报名接龙');
    s.closed = true; return { text: `已结束「${s.title}」：\n` + formatSignup(s) };
  }
  if (action === 'ledger_add') {
    const amount = Number(args.amount); if (!Number.isFinite(amount) || amount === 0) throw new Error('ledger_add: amount 必须是非零数字');
    const id = String(args.id ?? '').trim() || Object.keys(boards.ledgers).slice(-1)[0] || 'default';
    const l = boards.ledgers[id] ?? (boards.ledgers[id] = { id, title: String(args.title ?? '记账本').trim(), entries: [], createdAt: Date.now() });
    const item = { id: `e${l.entries.length + 1}`, payer: String(args.payer ?? '').trim() || sender.senderName || sender.senderId || '我', amount: Math.round(amount * 100) / 100, note: String(args.note ?? '').trim(), at: Date.now() };
    l.entries.push(item);
    return { text: `已记账（${l.title}）：${item.payer} 垫付 ${item.amount} 元${item.note ? ` · ${item.note}` : ''}\n` + formatLedger(l) };
  }
  if (action === 'ledger_list') {
    const id = String(args.id ?? '').trim() || Object.keys(boards.ledgers).slice(-1)[0];
    if (!id || !boards.ledgers[id]) return { text: '记账本还是空的。' };
    return { text: formatLedger(boards.ledgers[id]) };
  }
  if (action === 'ledger_reset') {
    const id = String(args.id ?? '').trim() || Object.keys(boards.ledgers).slice(-1)[0];
    if (id) delete boards.ledgers[id];
    return { text: id ? `已清空记账本 ${id}` : '没有可清空的记账本' };
  }
  throw new Error('group_board: action 可选 signup_create / signup_join / signup_list / signup_close / ledger_add / ledger_list / ledger_reset');
}
function formatSignup(s) {
  const lines = [`📝 ${s.title}（${s.entries.length}${s.slots ? `/${s.slots}` : ''} 人）${s.closed ? ' · 已结束' : ''}`];
  if (s.note) lines.push(s.note);
  if (!s.entries.length) lines.push('（暂无人报名）');
  s.entries.forEach((e, i) => lines.push(`${i + 1}. ${e.name}`));
  return lines.join('\n');
}
export function formatLedger(l) {
  const total = l.entries.reduce((n, e) => n + e.amount, 0);
  const byPayer = new Map();
  for (const e of l.entries) byPayer.set(e.payer, (byPayer.get(e.payer) || 0) + e.amount);
  const lines = [`💰 ${l.title}（共 ${l.entries.length} 笔，合计 ${total.toFixed(2)} 元）`];
  for (const e of l.entries) lines.push(`- ${e.payer} 垫付 ${e.amount.toFixed(2)} 元${e.note ? ` · ${e.note}` : ''}`);
  if (l.entries.length) {
    const per = total / l.entries.length;
    lines.push(`按 ${l.entries.length} 笔均摊：每人 ${per.toFixed(2)} 元`);
    if (byPayer.size > 1) {
      const balances = [...byPayer.entries()].map(([p, paid]) => ({ p, paid, net: paid - per }));
      lines.push('结算参考：' + balances.map((b) => `${b.p} ${b.net >= 0 ? '应收' : '应付'} ${Math.abs(b.net).toFixed(2)} 元`).join('；'));
    }
  }
  return lines.join('\n');
}

// ── 聊天统计与周报/月报 ──
export function buildChatReport(stats, period = 'week', now = Date.now()) {
  const days = period === 'month' ? 30 : 7;
  const since = dayKey(new Date(now - (days - 1) * 86400000));
  const today = dayKey(new Date(now));
  let messages = 0; const speakers = new Map(); const hours = new Array(24).fill(0); const words = new Map(); let activeDays = 0;
  for (const [d, v] of Object.entries(stats?.days ?? {})) {
    if (d < since || d > today) continue;
    let dayTotal = 0;
    for (const [h, n] of Object.entries(v.hours ?? {})) { hours[Number(h)] += n; dayTotal += n; }
    messages += dayTotal; if (dayTotal > 0) activeDays += 1;
    for (const [s, n] of Object.entries(v.speakers ?? {})) speakers.set(s, (speakers.get(s) || 0) + n);
    for (const [w, n] of Object.entries(v.words ?? {})) words.set(w, (words.get(w) || 0) + n);
  }
  const topSpeakers = [...speakers.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const topWords = [...words.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  const peak = hours.map((n, h) => ({ h, n })).sort((a, b) => b.n - a.n).slice(0, 3).filter((x) => x.n > 0);
  const lines = [
    `# ${period === 'month' ? '聊天月报' : '聊天周报'}（${since} ~ ${today}）`,
    '',
    `- 消息总数：${messages} 条（活跃 ${activeDays} 天，日均 ${activeDays ? Math.round(messages / activeDays) : 0} 条）`,
    `- 活跃成员：${speakers.size} 人`,
    topSpeakers.length ? '- 发言排行：' + topSpeakers.map(([s, n], i) => `${i + 1}. ${s}（${n} 条）`).join('、') : '- 发言排行：暂无',
    peak.length ? '- 活跃时段：' + peak.map((x) => `${String(x.h).padStart(2, '0')}:00（${x.n} 条）`).join('、') : '- 活跃时段：暂无',
    topWords.length ? '- 热门话题词：' + topWords.join('、') : '- 热门话题词：暂无（多聊几句再来看）',
  ];
  return { text: lines.join('\n'), messages, speakers: speakers.size };
}
function tokenizeForStats(text) {
  const out = [];
  const clean = String(text ?? '').replace(/https?:\/\/\S+/g, ' ').replace(/\[[^\]]*\]/g, ' ');
  const cjk = clean.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  for (const seg of cjk) { if (seg.length <= 4) out.push(seg); else for (let i = 0; i + 1 < seg.length; i += 2) out.push(seg.slice(i, i + 2)); }
  const latin = clean.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
  out.push(...latin);
  return out.slice(0, 40);
}
/** 网页正文抽取与变化摘要 */
export function htmlToText(html) {
  return String(html ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ').trim();
}
export function diffSummary(oldText, newText) {
  const oldLines = new Set(String(oldText ?? '').split(/\n+/).map((s) => s.trim()).filter(Boolean));
  const novel = String(newText ?? '').split(/\n+/).map((s) => s.trim()).filter((s) => s && !oldLines.has(s));
  if (novel.length) return clip(novel.slice(0, 5).join('\n'), 500);
  return `内容有变化：${clip(newText, 300)}`;
}

// ── 主体 ──
export function apply(ctx, cfg = {}, deps = {}) {
  const registry = ctx.get('tools');
  if (!registry?.register) { ctx.logger?.warn(`${TAG} tools 服务不可用`); return undefined; }
  const extras = cfg.extras ?? {};
  const dataDir = cfg.dataDir;
  mkdirSync(dataDir, { recursive: true });
  const logger = ctx.logger ?? console;
  const stateFile = join(dataDir, 'state.json');
  const statsFile = join(dataDir, 'stats.json');
  const boardsFile = join(dataDir, 'boards.json');
  const monitorsFile = join(dataDir, 'web-monitors.json');
  const rulesFile = join(dataDir, 'automation-rules.json');
  const syncFile = join(dataDir, 'knowledge-sync.json');
  const state = readJson(stateFile, { lastTarget: null, memoryDay: '', memoryCount: 0, lastReportDay: '', fired: {}, autoClassified: {} });
  if (!state.saved) state.saved = {};
  const stats = readJson(statsFile, { conversations: {} });
  const memoryBuffers = new Map();
  const memoryCfg = resolveMemorySettings({ ...(extras.memory ?? {}), dir: cfg.memoryDir });
  const knowledgeCfg = resolveKSettings({ ...(extras.knowledge ?? {}), dir: cfg.knowledgeDir, pythonBin: cfg.pythonBin });
  const ttsDir = cfg.ttsDir || '';
  const sender = deps.sender;
  const targetOfExec = (exec) => deps.resolveTarget?.(exec?.agent) ?? deps.manager?.findByAgent?.(exec?.agent)?.replyTarget;
  const send = async (target, markdown) => {
    if (!target?.targetId || typeof sender?.sendMarkdown !== 'function') return false;
    try { await sender.sendMarkdown({ scope: target.scope || 'c2c', targetId: target.targetId }, markdown); return true; } catch (err) { logger.warn?.(`${TAG} 发送失败: ${err instanceof Error ? err.message : err}`); return false; }
  };
  const flushState = () => writeJson(stateFile, state);
  const flushStats = () => writeJson(statsFile, stats);

  // 配置开关
  const block = (k) => (extras[k] && typeof extras[k] === 'object' ? extras[k] : {});
  const on = (k, def = true) => block(k).enabled !== undefined ? block(k).enabled === true : def;

  async function callLLM(prompt, maxTokens = 600) {
    return completeText(ctx, prompt, { maxTokens, timeoutMs: 45000, plugin: 'qqbot-plus' });
  }

  // ── 1 自动记忆提炼 ──
  const autoMemoryPrompt = `你是记忆整理助手。请从下面的 QQ 聊天片段中提炼值得长期记住的信息（用户偏好、身份事实、计划约定、重要事件、群聊梗）。\n只输出 JSON 数组，不要解释。每项格式：{"content":"一句自包含的中文记忆","kind":"fact|preference|event|profile|group","importance":1-5,"subject":"相关的人名或群名，可空"}。\n最多 {MAX} 条；没有值得记住的就输出 []。\n\n聊天片段：\n{CHAT}`;
  async function extractMemories(key, items) {
    if (!items.length || !on('autoMemory', true)) return 0;
    const am = block('autoMemory');
    const max = Math.max(1, Math.min(10, Number(am.maxPerRun ?? am.maxItemsPerRun ?? 5) || 5));
    const today = dayKey();
    if (state.memoryDay !== today) { state.memoryDay = today; state.memoryCount = 0; }
    const limit = Math.max(1, Math.min(200, Number(am.maxItemsPerDay ?? 30) || 30));
    if (state.memoryCount >= limit) return 0;
    const chat = items.map((m) => `${m.sender}: ${m.text}`).join('\n').slice(-6000);
    const res = await callLLM(autoMemoryPrompt.replace('{MAX}', String(max)).replace('{CHAT}', chat), 800);
    if (!res.ok || !res.text) return 0;
    let arr = [];
    const m = res.text.match(/\[[\s\S]*\]/);
    try { arr = JSON.parse(m ? m[0] : res.text); } catch { return 0; }
    if (!Array.isArray(arr)) return 0;
    const store = loadStore(memoryCfg.dir);
    let n = 0;
    for (const it of arr.slice(0, max)) {
      if (state.memoryCount >= limit) break;
      const content = String(it?.content ?? '').trim();
      if (!content || content.length > 500) continue;
      saveMemory(store, { content, kind: ['fact', 'preference', 'event', 'profile', 'group'].includes(it?.kind) ? it.kind : 'fact', importance: Math.max(1, Math.min(5, Number(it?.importance) || 3)), subject: String(it?.subject ?? '').trim(), tags: ['auto'], scope: key }, memoryCfg);
      n += 1; state.memoryCount += 1;
    }
    if (n > 0) { saveStore(memoryCfg.dir, store); logger.info?.(`${TAG} 自动提炼记忆 ${n} 条（${key}）`); }
    flushState();
    return n;
  }
  async function flushMemoryBuffers(force = false) {
    for (const [key, buf] of [...memoryBuffers.entries()]) {
      if (!buf.length) { memoryBuffers.delete(key); continue; }
      const last = buf[buf.length - 1]?.at ?? 0;
      if (force || buf.length >= Math.max(5, Number(block('autoMemory').everyMessages ?? 20) || 20) || Date.now() - last > 90000) {
        memoryBuffers.set(key, []);
        void extractMemories(key, buf.slice(-40));
      }
    }
  }

  // ── 5 自动化规则 ──
  function allRules() {
    const fromCfg = parseAutomationRules(block('automation').rules);
    const fromFile = readJson(rulesFile, []);
    const seen = new Set();
    return [...fromFile, ...fromCfg].filter((r) => { if (!r?.id || seen.has(r.id)) return false; seen.add(r.id); return true; });
  }
  function resolveRuleTarget(rule, fallback) {
    if (rule.target) return parseTargetString(rule.target);
    return fallback || state.lastTarget;
  }
  async function runRule(rule, vars = {}) {
    if (!on('automation', true)) return;
    const target = resolveRuleTarget(rule, vars.target);
    if (!target?.targetId) return;
    if (rule.action === 'reply' || rule.action === 'notify') {
      const text = String(rule.text ?? '').replace(/\{name\}/g, vars.name || '').replace(/\{text\}/g, vars.text || '').replace(/\{path\}/g, vars.path || '').replace(/\{event\}/g, vars.event || '');
      if (text.trim()) await send(target, text.trim());
      return;
    }
    if (rule.action === 'ai') {
      const prompt = `你是 QQ 机器人的自动化助手。请按规则要求处理下面的触发事件，直接输出要发送到 QQ 的最终内容（简洁中文，可用 Markdown）。\n规则要求：${rule.text}\n触发内容：${clip(vars.text || vars.path || vars.event || '', 1500)}`;
      const res = await callLLM(prompt, 900);
      if (res.ok && res.text.trim()) await send(target, res.text.trim());
    }
  }
  async function onKeyword(text, vars) {
    if (!on('automation', true)) return;
    const lower = String(text ?? '').toLowerCase();
    let fired = 0;
    for (const rule of allRules()) {
      if (fired >= 3) break;
      if (rule.when !== 'keyword' || !rule.match) continue;
      if (lower.includes(rule.match.toLowerCase())) { fired += 1; await runRule(rule, { ...vars, text }); }
    }
  }

  // ── 2 网页监控 ──
  const monitorDefaults = () => {
    const wm = block('webMonitor');
    const items = [];
    for (const line of String(wm.urls ?? '').split(/\r?\n/)) {
      const s = line.trim(); if (!s || s.startsWith('#')) continue;
      const parts = s.split('|').map((x) => x.trim());
      const url = parts.find((x) => /^https?:\/\//i.test(x));
      if (!url) continue;
      const hasName = parts[0] && parts[0] !== url;
      items.push({ id: `cfg-${url}`, name: hasName ? parts[0] : url, url, target: wm.target ? parseTargetString(wm.target) : null, enabled: true, intervalMs: Math.max(60000, Number(wm.tickMs ?? 300000) || 300000) });
    }
    return items;
  };
  function monitorItems() {
    const custom = readJson(monitorsFile, { items: [] }).items ?? [];
    return [...custom, ...monitorDefaults()];
  }
  async function checkMonitor(item, force = false) {
    const store = readJson(monitorsFile, { version: 1, items: [], snapshots: {} });
    const now = Date.now();
    if (!force && item.nextCheckAt && now < item.nextCheckAt) return null;
    const target = item.target || state.lastTarget;
    let resp;
    try { resp = await fetch(item.url, { redirect: 'follow', signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Mozilla/5.0 dsh-qqbot-ultra' } }); }
    catch (err) { logger.warn?.(`${TAG} 网页监控抓取失败 ${item.url}: ${err instanceof Error ? err.message : err}`); return null; }
    if (!resp.ok) { logger.warn?.(`${TAG} 网页监控 HTTP ${resp.status} ${item.url}`); return null; }
    const text = htmlToText(await resp.text()).slice(0, 20000);
    const hash = createHash('sha256').update(text).digest('hex');
    const prev = store.snapshots[item.url] || store.snapshots[item.id];
    const snap = { hash, text, at: now };
    if (!prev) {
      store.snapshots[item.url] = snap; writeJson(monitorsFile, store);
      return { changed: false, first: true, item };
    }
    if (prev.hash === hash) {
      store.snapshots[item.url] = { ...prev, at: now };
      if (store.items?.some((x) => x.id === item.id)) { item.lastCheckAt = now; item.nextCheckAt = now + (item.intervalMs || 300000); writeJson(monitorsFile, store); }
      return { changed: false, first: false, item };
    }
    const summary = diffSummary(prev.text, text);
    store.snapshots[item.url] = snap;
    if (store.items?.some((x) => x.id === item.id)) { const it = store.items.find((x) => x.id === item.id); it.lastCheckAt = now; it.nextCheckAt = now + (it.intervalMs || 300000); }
    writeJson(monitorsFile, store);
    if (target) await send(target, `🔔 **网页有更新：${item.name}**\n${item.url}\n\n${summary}`);
    void onWebChange(item, text);
    return { changed: true, first: false, item, summary };
  }
  async function onWebChange(item, text) {
    if (!on('automation', true)) return;
    for (const rule of allRules()) {
      if (rule.when !== 'web_change') continue;
      if (rule.match && !`${item.name} ${item.url}`.toLowerCase().includes(rule.match.toLowerCase())) continue;
      await runRule(rule, { text: `${item.name} 更新：${clip(text, 400)}`, path: item.url, event: 'web_change', target: item.target || state.lastTarget });
    }
  }

  // ── 6 知识库文件夹增量同步 ──
  const TEXT_EXT = new Set(['.txt', '.md', '.markdown', '.json', '.csv', '.tsv', '.html', '.htm', '.xml', '.yaml', '.yml', '.log', '.ini', '.toml']);
  function syncDirs() {
    return String(block('knowledgeSync').dirs ?? '').split(/\r?\n/).map((s) => expandHome(s.trim())).filter(Boolean);
  }
  function walkFiles(root, rel = '', depth = 0, out = []) {
    if (depth > 5 || out.length > 500) return out;
    let entries = [];
    try { entries = readdirSync(join(root, rel), { withFileTypes: true }); } catch { return out; }
    for (const e of entries) {
      if (e.name.startsWith('.') || ['node_modules', '__pycache__'].includes(e.name)) continue;
      const r = rel ? join(rel, e.name) : e.name;
      if (e.isDirectory()) walkFiles(root, r, depth + 1, out);
      else if (e.isFile() && TEXT_EXT.has(extname(e.name).toLowerCase())) out.push(r);
    }
    return out;
  }
  async function syncKnowledgeNow(force = false) {
    if (!on('knowledgeSync', false)) return { text: '知识库增量同步未启用（请先在设置页打开并填写要同步的文件夹）。', added: 0, updated: 0, removed: 0 };
    const ks = block('knowledgeSync');
    const interval = Math.max(60000, Number(ks.tickMs ?? 300000) || 300000);
    if (!force && state.knowledgeSyncAt && Date.now() - state.knowledgeSyncAt < interval) return { text: '尚未到下一次同步时间。', added: 0, updated: 0, removed: 0 };
    state.knowledgeSyncAt = Date.now(); flushState();
    const dirs = syncDirs();
    if (!dirs.length) return { text: '还没有填写要同步的本地文件夹。', added: 0, updated: 0, removed: 0 };
    const prev = readJson(syncFile, { files: {} });
    const next = { files: {} };
    let added = 0, updated = 0, removed = 0; const errors = [];
    const maxBytes = 5 * 1024 * 1024;
    for (const dir of dirs) {
      const root = resolve(dir);
      if (!existsSync(root)) { errors.push(`${dir} 不存在`); continue; }
      for (const rel of walkFiles(root)) {
        const abs = join(root, rel);
        let st; try { st = statSync(abs); } catch { continue; }
        if (!st.isFile() || st.size > maxBytes) continue;
        const sig = `${st.size}:${Math.floor(st.mtimeMs)}`;
        next.files[abs] = sig;
        const old = prev.files[abs];
        if (old === sig) continue;
        try {
          await addDocument(knowledgeCfg, { file_path: abs, source: abs, title: basename(abs), tags: ['folder-sync'] });
          if (old) updated += 1; else added += 1;
          await onFileChange(abs, old ? 'updated' : 'added');
        } catch (err) { errors.push(`${basename(abs)}: ${err instanceof Error ? err.message : err}`); }
      }
    }
    // 删除已不存在的文件对应文档
    try {
      const store = loadKStore(knowledgeCfg);
      const before = store.docs.length;
      store.docs = store.docs.filter((d) => !(d.tags ?? []).includes('folder-sync') || existsSync(d.source));
      removed = before - store.docs.length;
      if (removed > 0) writeJson(join(knowledgeCfg.dir, 'knowledge.json'), store);
    } catch { /* 忽略 */ }
    writeJson(syncFile, next);
    return { text: `知识库文件夹同步完成：新增 ${added}、更新 ${updated}、移除 ${removed}${errors.length ? `；跳过 ${errors.length} 个文件（${clip(errors.slice(0, 3).join('；'), 200)}）` : ''}`, added, updated, removed };
  }
  async function onFileChange(path, event) {
    if (!on('automation', true)) return;
    for (const rule of allRules()) {
      if (rule.when !== 'file_change') continue;
      if (rule.match && !path.toLowerCase().includes(rule.match.toLowerCase())) continue;
      await runRule(rule, { text: `${event} ${path}`, path, event, target: state.lastTarget });
    }
  }

  // ── 4 聊天周报/月报 ──
  async function maybeAutoReport(now = new Date()) {
    const cr = block('chatReport');
    if (!on('chatReport', true) || cr.auto !== true) return;
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    if (cr.time && hhmm !== cr.time) return;
    const period = cr.period === 'month' || cr.schedule === 'monthly' ? 'month' : 'week';
    const dayKeyNow = dayKey(now);
    const marker = `${period}:${dayKeyNow}`;
    if (state.lastReportDay === marker) return;
    if (period === 'week') {
      const wd = Number(cr.weekday ?? 1); if (now.getDay() !== (Number.isFinite(wd) ? wd : 1)) return;
    } else {
      const dom = Math.max(1, Math.min(28, Number(cr.day ?? 1) || 1)); if (now.getDate() !== dom) return;
    }
    const target = cr.target ? parseTargetString(cr.target) : state.lastTarget;
    if (!target) return;
    state.lastReportDay = marker; flushState();
    const conv = stats.conversations[`${target.scope}:${target.targetId}`];
    const report = buildChatReport(conv ?? { days: {} }, period, now.getTime());
    await send(target, report.text);
  }

  // ── 定时 tick ──
  let disposed = false;
  async function tick() {
    if (disposed) return;
    try { await flushMemoryBuffers(false); } catch (err) { logger.warn?.(`${TAG} memory flush: ${err}`); }
    try {
      if (on('webMonitor', true)) {
        for (const it of monitorItems()) {
          const store = readJson(monitorsFile, { version: 1, items: [], snapshots: {} });
          const custom = store.items?.find((x) => x.id === it.id);
          const lastCheck = custom?.lastCheckAt ?? state.saved[`wm:${it.url}`] ?? 0;
          if (!(it.intervalMs && Date.now() - lastCheck >= it.intervalMs)) continue;
          state.saved[`wm:${it.url}`] = Date.now();
          await checkMonitor({ ...it, nextCheckAt: 0 }, true);
        }
        flushState();
      }
    } catch (err) { logger.warn?.(`${TAG} webMonitor: ${err}`); }
    try { await syncKnowledgeNow(false); } catch (err) { logger.warn?.(`${TAG} knowledgeSync: ${err}`); }
    try {
      if (on('automation', true)) {
        const now = new Date();
        const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        for (const rule of allRules()) {
          if (rule.when !== 'schedule' || rule.time !== hhmm) continue;
          if (rule.weekday !== undefined && now.getDay() !== rule.weekday) continue;
          if (rule.day !== undefined && now.getDate() !== rule.day) continue;
          const stamp = `${dayKey(now)}:${rule.id}`;
          if (state.fired[stamp]) continue;
          state.fired[stamp] = true; flushState();
          await runRule(rule, { target: parseTargetString(rule.target) });
        }
      }
    } catch (err) { logger.warn?.(`${TAG} automation schedule: ${err}`); }
    try { await maybeAutoReport(new Date()); } catch (err) { logger.warn?.(`${TAG} chatReport: ${err}`); }
  }
  const interval = Math.max(15000, Number(block('webMonitor').tickMinMs ?? 30000) || 30000);
  const timer = createManagedInterval('tasks', () => { void tick(); }, interval, { label: 'plus' });
  // 防止测试/卸载时悬挂
  const effectApi = ctx.effect;
  if (typeof effectApi === 'function') {
    try { ctx.effect(() => () => { disposed = true; stopManagedTimer(timer); }, 'im-qqbot.extras.plus'); } catch { /* ignore */ }
  }

  const OUT = { schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false }, render: (_a, v) => [{ type: 'text', text: v.text }] };
  const register = (def) => { try { registry.register(def); } catch (err) { logger.warn?.(`${TAG} 工具 ${def.name} 注册失败: ${err instanceof Error ? err.message : err}`); } };

  // ── 工具注册 ──
  const suffix = cfg.toolSuffix ? `_${cfg.toolSuffix}` : '';
  const T = (n) => `${n}${suffix}`;

  register({
    name: T('memory_auto_extract'),
    description: 'Immediately run AI extraction on the buffered recent QQ messages of THIS conversation and save useful long-term memories (name preferences, promises, profiles). Normally runs automatically every few messages when auto-memory is enabled; use this to force a pass now.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: OUT,
    async execute(_args, exec) {
      const target = targetOfExec(exec);
      if (!target?.targetId) throw new Error('无法确定当前 QQ 会话');
      const key = `${target.scope}:${target.targetId}`;
      const buf = memoryBuffers.get(key) ?? [];
      memoryBuffers.set(key, []);
      const n = await extractMemories(key, buf);
      return { text: buf.length === 0 ? '当前会话还没有缓存的新消息，等大家多聊几句再提炼。' : (n > 0 ? `已从 ${buf.length} 条消息中提炼并保存 ${n} 条长期记忆。` : '这几条消息里没有发现值得长期记住的内容。') };
    },
  });

  register({
    name: T('web_monitor_add'),
    description: 'Monitor a web page or RSS/Atom feed for changes and push a summary to THIS QQ conversation (or target) when it changes. Use for "帮我盯着这个网页/公告/博客有没有更新".',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '显示名称，如「学校官网公告」' },
        url: { type: 'string', description: 'http(s) 链接' },
        interval_minutes: { type: 'number', description: '检查间隔分钟，默认 5，最小 1' },
        target: { type: 'string', description: '可选，推送目标 group:群openid 或 c2c:用户openid；默认当前会话' },
      },
      required: ['url'], additionalProperties: false,
    },
    output: OUT,
    async execute(args, exec) {
      const url = String(args?.url ?? '').trim();
      if (!/^https?:\/\//i.test(url)) throw new Error('web_monitor_add: url 必须是 http(s) 链接');
      const cur = targetOfExec(exec);
      const target = args?.target ? parseTargetString(args.target) : (cur ? { scope: cur.scope, targetId: cur.targetId } : null);
      const store = readJson(monitorsFile, { version: 1, items: [], snapshots: {} });
      if (store.items.some((x) => x.url === url)) throw new Error('这个网址已经在监控列表里了');
      const item = { id: `wm-${randomUUID().slice(0, 8)}`, name: String(args?.name ?? '').trim() || url, url, target, enabled: true, intervalMs: Math.max(60000, (Number(args?.interval_minutes) || 5) * 60000), createdAt: Date.now(), lastCheckAt: 0 };
      store.items.push(item); writeJson(monitorsFile, store);
      void checkMonitor(item, true);
      return { text: `已开始监控「${item.name}」：${url}（每 ${Math.max(1, Math.round(item.intervalMs / 60000))} 分钟检查一次，首次已记录当前内容）` };
    },
  });
  register({
    name: T('web_monitor_list'),
    description: 'List web pages currently being monitored by this bot.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: OUT,
    async execute() {
      const rows = monitorItems();
      if (!rows.length) return { text: '还没有监控中的网页。' };
      return { text: `监控中的网页共 ${rows.length} 个：\n` + rows.map((x) => `- ${x.id}｜${x.name}｜${x.url}｜每 ${Math.round((x.intervalMs || 300000) / 60000)} 分钟`).join('\n') };
    },
  });
  register({
    name: T('web_monitor_remove'),
    description: 'Remove a monitored web page by id (or url).',
    parameters: { type: 'object', properties: { id: { type: 'string' }, url: { type: 'string' } }, additionalProperties: false },
    output: OUT,
    async execute(args) {
      const store = readJson(monitorsFile, { version: 1, items: [], snapshots: {} });
      const before = store.items.length;
      store.items = store.items.filter((x) => !(x.id === args?.id || (args?.url && x.url === args.url) || (args?.id && x.url === args.id)));
      if (store.items.length === before) return { text: '没有找到对应的监控项（设置页 urls 里的配置项请在设置页删除）。' };
      const removed = [...store.snapshots.keys()].filter((k) => ![...store.items, ...monitorDefaults()].some((x) => x.url === k));
      for (const k of removed) delete store.snapshots[k];
      writeJson(monitorsFile, store);
      return { text: `已取消监控 ${before - store.items.length} 个网页。` };
    },
  });
  register({
    name: T('web_monitor_check'),
    description: 'Immediately check one monitored page (by url or id) or all pages, and return whether it changed.',
    parameters: { type: 'object', properties: { id: { type: 'string' }, url: { type: 'string' } }, additionalProperties: false },
    output: OUT,
    async execute(args) {
      const rows = monitorItems().filter((x) => (!args?.url || x.url === args.url) && (!args?.id || x.id === args.id || x.url === args.id));
      if (!rows.length) return { text: '没有匹配的监控项。' };
      const out = [];
      for (const it of rows) { const r = await checkMonitor(it, true); out.push(r ? `${it.name}：${r.changed ? '有更新，已推送' : (r.first ? '首次记录，已保存快照' : '暂无变化')}` : `${it.name}：抓取失败`); }
      return { text: out.join('\n') };
    },
  });

  register({
    name: T('group_board'),
    description: 'QQ group collaboration board: signup chain (报名接龙) and simple expense ledger (AA 记账). Actions: signup_create{title,slots?,note?}, signup_join{id?,name?}, signup_list{id?}, signup_close{id?}, ledger_add{amount,note?,payer?,id?,title?}, ledger_list{id?}, ledger_reset{id?}. For polls (投票) use qqbot_poll instead.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['signup_create', 'signup_join', 'signup_list', 'signup_close', 'ledger_add', 'ledger_list', 'ledger_reset'] },
        id: { type: 'string' }, title: { type: 'string' }, note: { type: 'string' }, slots: { type: 'number' },
        name: { type: 'string' }, amount: { type: 'number' }, payer: { type: 'string' }, print: { type: 'boolean' },
      },
      required: ['action'], additionalProperties: false,
    },
    output: OUT,
    async execute(args, exec) {
      if (!on('groupBoard', true)) throw new Error('群报名接龙/记账未启用');
      const target = targetOfExec(exec);
      const key = target?.targetId ? `${target.scope || 'c2c'}:${target.targetId}` : 'default';
      const store = readJson(boardsFile, {});
      // 从 context 无法直接取 senderName，用 reply target 的 key 当作用户标识兜底
      const who = deps.manager?.findByAgent?.(exec?.agent)?.replyTarget;
      const res = boardOp(store, args.action, { ...args, targetKey: key }, { senderName: '', senderId: exec?.agent?.id || who?.targetId || '' });
      writeJson(boardsFile, store);
      return res;
    },
  });

  register({
    name: T('chat_report'),
    description: 'Generate a chat report (聊天周报/月报) for THIS QQ conversation or target: message count, active members, top speakers, active hours and hot keywords. Optional period=week|month and send=true to send the report to the chat.',
    parameters: { type: 'object', properties: { period: { type: 'string', enum: ['week', 'month'] }, target: { type: 'string' }, send: { type: 'boolean' } }, additionalProperties: false },
    output: OUT,
    async execute(args, exec) {
      if (!on('chatReport', true)) throw new Error('聊天周报/月报未启用');
      const target = args?.target ? parseTargetString(args.target) : targetOfExec(exec);
      if (!target?.targetId) throw new Error('chat_report: 无法确定当前 QQ 会话');
      const key = `${target.scope || 'c2c'}:${target.targetId}`;
      const report = buildChatReport(stats.conversations[key] ?? { days: {} }, args?.period === 'month' ? 'month' : 'week');
      if (args?.send === true) await send(target, report.text);
      return { text: report.text };
    },
  });

  register({
    name: T('automation_trigger'),
    description: 'Manually fire automation rules for an event (member_join / cold_topic / keyword) with optional target and text. Useful for testing welcome messages or cold-start topics.',
    parameters: { type: 'object', properties: { when: { type: 'string', enum: ['member_join', 'cold_topic', 'keyword'] }, text: { type: 'string' }, name: { type: 'string' }, target: { type: 'string' } }, required: ['when'], additionalProperties: false },
    output: OUT,
    async execute(args, exec) {
      if (!on('automation', true)) throw new Error('自动化规则已关闭');
      const target = args?.target ? parseTargetString(args.target) : targetOfExec(exec) || state.lastTarget;
      let fired = 0;
      for (const rule of allRules()) {
        if (rule.when !== args.when) continue;
        if (args.when === 'keyword' && rule.match && !String(args.text || '').toLowerCase().includes(rule.match.toLowerCase())) continue;
        await runRule(rule, { target, name: args?.name || '', text: args?.text || '', event: args.when });
        fired += 1;
      }
      return { text: fired ? `已触发 ${fired} 条 ${args.when} 自动化规则` : `没有匹配的 ${args.when} 自动化规则` };
    },
  });
  register({
    name: T('automation_list'),
    description: 'List automation rules configured by settings and by automation_add, plus last fired triggers.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: OUT,
    async execute() {
      const rows = allRules();
      if (!rows.length) return { text: '还没有自动化规则。可在设置页「群聊与增强 → AI 自动化规则」填写，或让我用 automation_add 添加。' };
      return { text: `共 ${rows.length} 条自动化规则：\n` + rows.map((r) => `- ${r.id}｜当 ${r.when}${r.match ? ` 匹配「${r.match}」` : ''}${r.when === 'schedule' ? ` ${r.time}` : ''} → ${r.action}：${clip(r.text, 80)}`).join('\n') };
    },
  });
  register({
    name: T('automation_add'),
    description: 'Add an automation rule (stored separately from settings textarea). when: keyword|schedule|file_change|web_change|member_join|cold_topic; action: reply|ai|notify; text is reply text or AI instruction; match is keyword/path/url keyword; time HH:MM for schedule; weekday 0-6; target "group:openid" or "c2c:openid".',
    parameters: {
      type: 'object',
      properties: {
        when: { type: 'string', enum: ['keyword', 'schedule', 'file_change', 'web_change', 'member_join', 'cold_topic'] },
        action: { type: 'string', enum: ['reply', 'ai', 'notify'] },
        text: { type: 'string' }, match: { type: 'string' }, time: { type: 'string' }, weekday: { type: 'number' }, day: { type: 'number' }, target: { type: 'string' },
      },
      required: ['when', 'action', 'text'], additionalProperties: false,
    },
    output: OUT,
    async execute(args) {
      if (!on('automation', true)) throw new Error('自动化规则已关闭');
      if (args.when === 'keyword' && !String(args.match ?? '').trim()) throw new Error('keyword 规则必须填写 match 关键词');
      if (args.when === 'schedule' && !/^\d{1,2}:\d{2}$/.test(String(args.time ?? ''))) throw new Error('schedule 规则必须填写 time（HH:MM）');
      const items = readJson(rulesFile, []);
      const rule = { id: `ar-${randomUUID().slice(0, 8)}`, when: args.when, action: args.action, match: String(args.match ?? '').trim(), time: /^\d{1,2}:\d{2}$/.test(String(args.time ?? '')) ? String(args.time) : '09:00', weekday: args.weekday !== undefined ? Math.max(0, Math.min(6, Number(args.weekday))) : undefined, day: args.day !== undefined ? Math.max(1, Math.min(31, Number(args.day))) : undefined, target: String(args.target ?? '').trim(), text: String(args.text ?? '').trim() };
      items.push(rule); writeJson(rulesFile, items);
      return { text: `已添加自动化规则 ${rule.id}：当 ${rule.when}${rule.match ? `「${rule.match}」` : ''}${rule.when === 'schedule' ? ` ${rule.time}` : ''} → ${rule.action}` };
    },
  });
  register({
    name: T('automation_remove'),
    description: 'Remove an automation rule added by automation_add (by id). Rules written in the settings textarea must be removed there.',
    parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
    output: OUT,
    async execute(args) {
      const items = readJson(rulesFile, []);
      const next = items.filter((r) => r.id !== args?.id);
      if (next.length === items.length) return { text: '没有找到由 automation_add 添加的规则（设置框里的规则请到设置页删除）。' };
      writeJson(rulesFile, next);
      return { text: `已删除自动化规则 ${args.id}` };
    },
  });

  register({
    name: T('knowledge_sync_now'),
    description: 'Scan the configured knowledge-sync folders now: add new text files into the knowledge base, update changed files, and remove deleted files. Returns counts.',
    parameters: { type: 'object', properties: { force: { type: 'boolean' } }, additionalProperties: false },
    output: OUT,
    async execute(args) { return syncKnowledgeNow(args?.force !== false); },
  });
  register({
    name: T('knowledge_sync_status'),
    description: 'Show knowledge folder sync configuration and last synced file count.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: OUT,
    async execute() {
      const status = readJson(syncFile, { files: {} });
      const dirs = syncDirs();
      return { text: `知识库增量同步：${on('knowledgeSync', false) ? '已启用' : '未启用'}\n同步文件夹：${dirs.length ? dirs.join('；') : '（未填写）'}\n已同步文件：${Object.keys(status.files ?? {}).length} 个` };
    },
  });

  register({
    name: T('voice_preset_list'),
    description: 'List configured multi-role voice presets (设置页「语音与对话 → 多角色音色预设」). Use voice_preset_use to apply one to THIS conversation.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: OUT,
    async execute() {
      if (!on('voicePresets', true)) throw new Error('多角色音色预设未启用');
      const presets = parseVoicePresets(block('voicePresets').items);
      if (!presets.length) return { text: '还没有配置音色预设。在设置页「语音与对话 → 多角色音色预设」按「名称=引擎|音色|语速|语气」每行一个填写。' };
      return { text: `可用音色预设 ${presets.length} 个：\n` + presets.map((p) => `- ${p.name}：引擎 ${p.provider || '默认'}｜音色 ${p.voice || '默认'}｜语速 ${p.speed ?? '默认'}｜语气 ${p.tone || '默认'}`).join('\n') };
    },
  });
  register({
    name: T('voice_preset_use'),
    description: 'Apply a named voice preset to THIS QQ conversation (per-conversation voice/provider/speed/tone), so future tts_speak and auto voice replies sound like that role. Pass name="" or reset:true to clear.',
    parameters: { type: 'object', properties: { name: { type: 'string' }, reset: { type: 'boolean' } }, additionalProperties: false },
    output: OUT,
    async execute(args, exec) {
      if (!on('voicePresets', true)) throw new Error('多角色音色预设未启用');
      const target = targetOfExec(exec);
      if (!target?.targetId) throw new Error('voice_preset_use: 无法确定当前 QQ 会话');
      if (args?.reset === true || !String(args?.name ?? '').trim()) { setVoicePref(ttsDir, target, { reset: true }); return { text: '已清除本会话音色预设，恢复使用默认音色/语速/语气。' }; }
      const presets = parseVoicePresets(block('voicePresets').items);
      const hit = presets.find((p) => p.name === String(args.name).trim());
      if (!hit) throw new Error(`没有找到音色预设「${args.name}」，可用：${presets.map((p) => p.name).join('、') || '（暂无）'}`);
      const patch = {};
      if (hit.provider) patch.provider = hit.provider;
      if (hit.voice) patch.voice = hit.voice;
      if (hit.speed !== undefined) patch.speed = hit.speed;
      if (hit.tone) patch.tone = hit.tone;
      setVoicePref(ttsDir, target, patch);
      return { text: `本会话已切换音色预设「${hit.name}」：引擎 ${hit.provider || '默认'}｜音色 ${hit.voice || '默认'}｜语速 ${hit.speed ?? '默认'}｜语气 ${hit.tone || '默认'}。之后 tts_speak 与自动语音回复都会使用它。` };
    },
  });

  register({
    name: T('toolbox'),
    description: 'Local utility toolbox (no LLM tokens, kept for backward compatibility; new format conversion/encoding requests should prefer decoder_convert): timestamp, unit, json format, random password, uuid, base64_encode/base64_decode, url_encode/url_decode, hash, qrcode, shorten.',
    parameters: {
      type: 'object',
      properties: { action: { type: 'string' }, text: { type: 'string' }, value: { type: 'number' }, from: { type: 'string' }, to: { type: 'string' }, length: { type: 'number' }, algo: { type: 'string' }, pretty: { type: 'boolean' } },
      required: ['action'], additionalProperties: false,
    },
    output: OUT,
    async execute(args) { if (!on('toolbox', true)) throw new Error('日常工具箱未启用'); return runToolbox(args); },
  });
  register({
    name: T('sticker_find_by_image'),
    description: 'Find the closest stickers in the local sticker library for an image the user sent (local image path). Uses the configured sticker management model to describe the image, then searches tags/emotion/scene and returns up to 5 sticker file paths; send the chosen one with qqbot_send_file.',
    parameters: { type: 'object', properties: { image_path: { type: 'string', description: '本地图片绝对路径' }, limit: { type: 'integer', minimum: 1, maximum: 5 } }, required: ['image_path'], additionalProperties: false },
    output: OUT,
    async execute(args) {
      if (!on('stickerFinder', true)) throw new Error('以图找表情包未启用');
      return findStickerByImage(String(args?.image_path ?? '').trim(), Number(args?.limit) || 3);
    },
  });

  async function findStickerByImage(imagePath, limit) {
    if (!imagePath || !existsSync(imagePath)) throw new Error('sticker_find_by_image: 图片文件不存在');
    const index = loadStickerIndex(cfg.stickerDir);
    if (!index.items.length) return { text: '表情包库为空，无法匹配。' };
    const sl = extras.sticker ?? {};
    if (!sl.labelProvider || !sl.labelModel) throw new Error('以图找表情包需要先在设置页配置「表情包管理模型」');
    let query = ''; let emotion = ''; let scene = '';
    try {
      const { autoLabelImage } = await import('../sticker/index.js');
      let attachments = null;
      try { attachments = ctx.get('attachments'); } catch { /* 可选服务 */ }
      const services = { llm: ctx.get('llm'), attachments };
      const labeled = await autoLabelImage({ ...resolveStickerCfg(sl, cfg.stickerDir), labelProvider: sl.labelProvider, labelModel: sl.labelModel, services, pythonBin: cfg.pythonBin }, imagePath);
      query = [labeled.name, labeled.emotion, labeled.scene, ...(labeled.tags || [])].filter(Boolean).join(' ');
      emotion = labeled.emotion || ''; scene = labeled.scene || '';
    } catch (err) {
      return { text: `识别图片失败（${err instanceof Error ? err.message : err}）。可让模型先调用 qqbot_describe_image 看图，再用 sticker_search 搜索。` };
    }
    let rows = searchStickers(index, query, emotion, scene, limit);
    if (!rows.length) rows = searchStickers(index, emotion, emotion, scene, limit);
    if (!rows.length) return { text: `没有找到与这张图相近的表情包（识别结果：${clip(query, 80)}）。` };
    const lines = [`根据图片识别结果「${clip(query, 100)}」找到 ${rows.length} 个相近表情包：`];
    rows.forEach((r) => lines.push(`- [${r.item.id}] ${r.item.name}${r.item.folder ? `（📁 ${r.item.folder}）` : ''}｜匹配分 ${Math.round(r.score)}｜${join(cfg.stickerDir, r.item.folder || '', r.item.file)}`));
    lines.push('选最合适的一个，用 qqbot_send_file({ file_path }) 发出。');
    return { text: lines.join('\n') };
  }
  function resolveStickerCfg(sl, dir) { return { ...sl, dir, groupFolders: sl.groupFolders !== false }; }

  const ready = `${TAG} plus 工具已注册（自动记忆/网页监控/群报名记账/聊天报告/自动化规则/知识库同步/音色预设/工具箱/以图找表情）`;
  logger.info?.(ready);

  return {
    recordInbound(messageCtx) {
      try {
        const m = messageCtx?.message ?? {};
        const target = messageCtx?.replyTarget ?? {};
        const scope = target.scope === 'group' ? 'group' : 'c2c';
        const targetId = String(target.targetId ?? '');
        const text = String(m.content ?? '').trim();
        const evType = String(messageCtx?.event?.type || m.eventType || '').trim();
        if (targetId && evType && on('automation', true)) {
          const convEv = { scope, targetId };
          void (async () => {
            for (const rule of allRules()) {
              if (rule.when === evType) await runRule(rule, { target: convEv, name: String(messageCtx?.event?.name || m.senderName || '新成员'), text, event: evType });
            }
          })().catch(() => {});
        }
        if (!targetId || !text) return;
        const key = `${scope}:${targetId}`;
        const convTarget = { scope, targetId };
        // 冷场抛话题：群聊间隔超过 coldMinutes（默认 120 分钟）后再次有人说话时触发 cold_topic 规则
        if (scope === 'group' && on('automation', true)) {
          state.lastGroupMsg ??= {};
          const prevAt = Number(state.lastGroupMsg[key] || 0);
          const gapMin = Math.max(10, Number(block('automation').coldMinutes ?? 120) || 120);
          if (prevAt && Date.now() - prevAt >= gapMin * 60000) {
            void (async () => { for (const rule of allRules()) if (rule.when === 'cold_topic') await runRule(rule, { target: convTarget, text: `群聊冷场 ${Math.round((Date.now() - prevAt) / 60000)} 分钟后由 ${String(m.senderName ?? '群友')} 重新开口`, event: 'cold_topic' }); })().catch(() => {});
          }
          state.lastGroupMsg[key] = Date.now();
        }
        state.lastTarget = convTarget;
        // 统计
        const perKey = stats.conversations[key] ?? (stats.conversations[key] = { days: {} });
        const d = dayKey();
        const day = perKey.days[d] ?? (perKey.days[d] = { messages: 0, speakers: {}, hours: {}, words: {} });
        day.messages += 1;
        const speaker = String(m.senderName ?? m.senderId ?? '群友').slice(0, 40);
        day.speakers[speaker] = (day.speakers[speaker] || 0) + 1;
        const hour = new Date(Number(m.timestamp) || Date.now()).getHours();
        day.hours[hour] = (day.hours[hour] || 0) + 1;
        for (const w of tokenizeForStats(text)) if (w.length >= 2) day.words[w] = (day.words[w] || 0) + 1;
        const words = Object.entries(day.words); if (words.length > 300) day.words = Object.fromEntries(words.sort((a, b) => b[1] - a[1]).slice(0, 200));
        if (!state.counter) state.counter = 0;
        state.counter += 1;
        if (state.counter % 10 === 0) { flushStats(); flushState(); }
        // 自动记忆缓冲
        if (on('autoMemory', true)) {
          const buf = memoryBuffers.get(key) ?? [];
          buf.push({ sender: speaker, text: text.slice(0, 400), at: Date.now() });
          if (buf.length > 60) buf.splice(0, buf.length - 60);
          memoryBuffers.set(key, buf);
          if (buf.length >= Math.max(5, Number(block('autoMemory').everyMessages ?? 20) || 20)) {
            memoryBuffers.set(key, []);
            void extractMemories(key, buf.slice(-40));
          }
        }
        // 关键词自动化（异步，不阻塞入站）
        void onKeyword(text, { name: speaker, target: convTarget }).catch(() => {});
      } catch (err) { logger.warn?.(`${TAG} recordInbound: ${err instanceof Error ? err.message : err}`); }
    },
    tick,
    __testing: { parseVoicePresets, parseAutomationRules, runToolbox, convertUnit, boardOp, formatLedger, buildChatReport, htmlToText, diffSummary, allRules, monitorItems, syncKnowledgeNow, findStickerByImage },
  };
}

export const __testing = { parseVoicePresets, parseAutomationRules, runToolbox, convertUnit, boardOp, formatLedger, buildChatReport, htmlToText, diffSummary };
