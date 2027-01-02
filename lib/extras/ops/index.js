import { createManagedInterval, stopManagedTimer } from '../../process/supervisor.js';
/**
 * ops — 运维与群洞察（v0.36.0）：
 *  1) 群聊内容安全提醒（广告/刷屏检测，仅提醒管理员，不踢人/不撤回）
 *  2) 群聊待办自动提取（显式「待办：… / 记得…」→ todo 任务板 + @负责人）
 *  3) 群聊关键词自动收藏表情（配图 + 「存表情/收藏表情」→ 表情包库）
 *  4) 版本更新检查（npm + GitHub，发现新版本通知管理员）
 *  5) 机器人健康周报（消息量/用量/存储/失败任务等，每周定时发送）
 * 数据目录：<dir>/state.json、security-events.jsonl
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { expandHome, readJson, writeJson, textOutput, todayKey, parseTargetString } from '../common.js';
import { addTodo, listTodos, resolveSettings as resolveTodoSettings } from '../todo/index.js';
import { addSticker, autoLabelImage, loadIndex } from '../sticker/index.js';

export const name = 'qqbot-ops';
export const inject = ['tools'];

const DEFAULT_AD_WORDS = '加微信,加V,加v,兼职刷单,刷单返利,日结兼职,免费领取,点击领取,贷款秒批,无抵押贷款,代开发票,内部渠道,稳赚不赔';
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']);

export function resolveSettings(config = {}) {
  const r = config && typeof config === 'object' ? config : {};
  const home = process.env.HOME || process.env.USERPROFILE || '.';
  const sec = r.security && typeof r.security === 'object' ? r.security : {};
  const todo = r.todoExtract && typeof r.todoExtract === 'object' ? r.todoExtract : {};
  const collect = r.stickerCollect && typeof r.stickerCollect === 'object' ? r.stickerCollect : {};
  const ver = r.version && typeof r.version === 'object' ? r.version : {};
  const health = r.health && typeof r.health === 'object' ? r.health : {};
  const dir = resolve(expandHome(r.dir || join(home, '.dsh-qqbot', 'ops')));
  const rawTime = String(health.time ?? '').trim();
  const timeMatch = /^(\d{1,2})[:：](\d{2})$/.exec(rawTime);
  let healthTime = '09:00';
  if (timeMatch) {
    const h = Number(timeMatch[1]), m = Number(timeMatch[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) healthTime = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  const rawWeekday = Number(health.weekday ?? 1);
  const healthWeekday = Number.isFinite(rawWeekday) ? Math.max(0, Math.min(6, Math.trunc(rawWeekday))) : 1;
  return {
    enabled: r.enabled !== false,
    dir,
    appId: String(r.appId ?? ''),
    todoDir: resolve(expandHome(r.todoDir || join(home, '.dsh-qqbot', 'todo'))),
    groupReportDir: resolve(expandHome(r.groupReportDir || join(home, '.dsh-qqbot', 'group-report'))),
    stickerDir: resolve(expandHome(r.stickerDir || join(home, '.dsh-qqbot', 'stickers'))),
    knowledgeDir: resolve(expandHome(r.knowledgeDir || join(home, '.dsh-qqbot', 'knowledge'))),
    memoryDir: resolve(expandHome(r.memoryDir || join(home, '.dsh-qqbot', 'memory'))),
    stickerConfig: r.stickerConfig && typeof r.stickerConfig === 'object' ? r.stickerConfig : { dir: r.stickerDir || join(home, '.dsh-qqbot', 'stickers') },
    security: {
      enabled: sec.enabled !== false,
      floodEnabled: sec.floodEnabled !== false,
      floodCount: Math.max(3, Math.min(100, Number(sec.floodCount ?? 8) || 8)),
      floodWindowSeconds: Math.max(2, Math.min(120, Number(sec.floodWindowSeconds ?? 10) || 10)),
      adEnabled: sec.adEnabled !== false,
      adWords: String(sec.adWords ?? DEFAULT_AD_WORDS).split(/[,，\n]+/).map((x) => x.trim()).filter(Boolean).slice(0, 100),
      cooldownSeconds: Math.max(10, Math.min(86400, Number(sec.cooldownSeconds ?? 600) || 600)),
      notify: sec.notify !== false,
      target: String(sec.target ?? '').trim(),
    },
    todoExtract: { enabled: todo.enabled !== false },
    stickerCollect: {
      enabled: collect.enabled !== false,
      keywords: String(collect.keywords ?? '存表情,收藏表情,收表情,存一下,表情包+1,攒表情').split(/[,，\n]+/).map((x) => x.trim()).filter(Boolean),
    },
    version: {
      enabled: ver.enabled !== false,
      intervalHours: Math.max(1, Math.min(168, Number(ver.intervalHours ?? 12) || 12)),
      target: String(ver.target ?? '').trim(),
    },
    health: {
      enabled: health.enabled !== false,
      weekday: healthWeekday,
      time: healthTime,
      target: String(health.target ?? '').trim(),
    },
    tickMs: Math.max(10000, Math.min(600000, Number(r.tickMs ?? 60000) || 60000)),
  };
}

function clip(s, n) { const t = String(s ?? '').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; }
function readPkgVersion() {
  try {
    const p = new URL('../../../package.json', import.meta.url);
    return JSON.parse(readFileSync(p, 'utf8')).version || '0.0.0';
  } catch { return '0.0.0'; }
}
export function compareVersions(a, b) {
  const parse = (v) => String(v ?? '').replace(/^v/i, '').split(/[.-]/).slice(0, 3).map((x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; });
  const pa = parse(a), pb = parse(b);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

/** 版本比较纯函数（供单测/工具） */
export function decideVersionUpdate(current, npmLatest, githubLatest) {
  const candidates = [npmLatest, githubLatest].filter(Boolean).map((v) => String(v).replace(/^v/i, ''));
  const latest = candidates.sort((a, b) => compareVersions(b, a))[0] || String(current || '');
  return { latest, updateAvailable: compareVersions(latest, current) > 0 };
}

export async function checkLatestVersion(fetchImpl = globalThis.fetch) {
  const current = readPkgVersion();
  const out = { current, npmLatest: '', githubLatest: '', latest: current, updateAvailable: false, releaseUrl: '', releaseNotes: '' };
  if (typeof fetchImpl !== 'function') return out;
  try {
    const r = await fetchImpl('https://registry.npmjs.org/dsh-qqbot-ultra/latest', { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
    if (r.ok) { const j = await r.json(); out.npmLatest = String(j.version || ''); }
  } catch { /* ignore */ }
  try {
    const r = await fetchImpl('https://api.github.com/repos/xbydx/dsh-qqbot-ultra/releases/latest', { headers: { accept: 'application/vnd.github+json', 'user-agent': 'dsh-qqbot-ultra' }, signal: AbortSignal.timeout(12000) });
    if (r.ok) {
      const j = await r.json();
      out.githubLatest = String(j.tag_name || '').replace(/^v/i, '');
      out.releaseUrl = String(j.html_url || '');
      out.releaseNotes = String(j.body || '').slice(0, 1200);
    }
  } catch { /* ignore */ }
  const d = decideVersionUpdate(current, out.npmLatest, out.githubLatest);
  out.latest = d.latest;
  out.updateAvailable = d.updateAvailable;
  return out;
}

export function parseChineseDue(text, now = Date.now()) {
  const s = String(text ?? '');
  const d = new Date(now);
  const setTime = (dayOffset, hh = 18, mm = 0) => {
    const x = new Date(now); x.setDate(x.getDate() + dayOffset); x.setHours(hh, mm, 0, 0); return x.getTime();
  };
  let target = null;
  const cnNum = (raw) => {
    if (/^\d+$/.test(raw)) return Number(raw);
    const digits = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    let total = 0;
    let current = 0;
    for (const ch of raw) {
      if (ch === '十') { total += (current || 1) * 10; current = 0; }
      else if (digits[ch] !== undefined) current = digits[ch];
      else return NaN;
    }
    return total + current;
  };
  let tm = /(\d{1,2})[:：点](\d{1,2})?/.exec(s);
  if (!tm) tm = /([一二两三四五六七八九十]{1,3})[点时]([一二三四五六七八九十\d]{1,3})?分?/.exec(s);
  let hh = tm ? (tm[1] !== undefined ? (/\d/.test(tm[1]) ? Number(tm[1]) : cnNum(tm[1])) : 18) : 18;
  let mm = tm && tm[2] !== undefined ? Math.min(59, cnNum(tm[2])) : 0;
  if (!Number.isFinite(hh) || hh > 23) hh = 18;
  if (!Number.isFinite(mm)) mm = 0;
  if (/点半/.test(s) && tm && tm[2] === undefined) mm = 30;
  // 识别中文时段：下午/晚上/傍晚/今晚/明晚 → 12 小时制加 12；中午 1 点 → 13 点
  if ((/下午|晚上|傍晚|今晚|明晚/.test(s) || /中午/.test(s)) && hh < 12) hh += 12;
  if (/今天|今晚/.test(s)) target = setTime(0, hh, mm);
  else if (/明天|明晚/.test(s)) target = setTime(1, hh, mm);
  else if (/后天/.test(s)) target = setTime(2, hh, mm);
  else {
    const wd = /(?:下周|本周|这周)?(?:周|星期)([一二三四五六日天])/.exec(s);
    if (wd) {
      const map = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
      const wanted = map[wd[1]];
      let delta = (wanted - d.getDay() + 7) % 7;
      if (/下周/.test(wd[0])) delta += 7;
      if (delta === 0 && new Date(now).getHours() >= hh) delta = 7;
      target = setTime(delta, hh, mm);
    }
  }
  const md = /(\d{1,2})月(\d{1,2})[日号]?/.exec(s);
  if (!target && md) {
    const x = new Date(now); x.setMonth(Number(md[1]) - 1, Number(md[2])); x.setHours(hh, mm, 0, 0);
    if (x.getTime() < now) x.setFullYear(x.getFullYear() + 1);
    target = x.getTime();
  }
  const dateRe = /(\d{4}-\d{1,2}-\d{1,2})(?:\s+(\d{1,2}:\d{2}))?/.exec(s);
  if (!target && dateRe) {
    const x = new Date(`${dateRe[1]}T${dateRe[2] || '18:00'}:00`);
    if (!Number.isNaN(x.getTime())) target = x.getTime();
  }
  if (!target) return null;
  return { dueAt: target, dueText: new Date(target).toLocaleString('zh-CN', { hour12: false }) };
}

function dirSizeBytes(dir, maxFiles = 2000) {
  let total = 0, seen = 0;
  const walk = (d) => {
    if (seen > maxFiles) return;
    let list;
    try { list = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const ent of list) {
      if (seen++ > maxFiles) return;
      const p = join(d, ent.name);
      try {
        if (ent.isDirectory()) walk(p);
        else if (ent.isFile()) total += statSync(p).size;
      } catch { /* ignore */ }
    }
  };
  walk(dir);
  return total;
}
function fmtBytes(n) {
  const v = Number(n) || 0;
  if (v >= 1024 ** 3) return `${(v / 1024 ** 3).toFixed(2)} GB`;
  if (v >= 1024 ** 2) return `${(v / 1024 ** 2).toFixed(1)} MB`;
  if (v >= 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${v} B`;
}

/** 组装健康周报（纯函数 + 读取本地数据，供工具/定时任务共用） */
export function buildHealthReport(cfg, services = {}, now = Date.now()) {
  const start = now - 7 * 86400000;
  let groupMessages = 0, archiveDays = 0;
  try {
    const histDir = join(cfg.groupReportDir, 'history');
    for (const f of readdirSync(histDir)) {
      if (!f.endsWith('.jsonl')) continue;
      const p = join(histDir, f);
      const st = statSync(p);
      if (st.mtimeMs >= start) archiveDays += 1;
      try {
        const lines = readFileSync(p, 'utf8').split('\n').filter(Boolean);
        for (const line of lines) {
          try { const o = JSON.parse(line); if ((Number(o.at) || 0) >= start) groupMessages += 1; } catch { /* skip */ }
        }
      } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
  let usageText = '暂无用量统计';
  let cost = 0;
  try {
    if (services?.usage?.summarize) {
      const s = services.usage.summarize('week', now);
      cost = Number(s.cost) || 0;
      usageText = `本周请求 ${Number(s.total?.requests) || 0} 次，Token ${Number(s.totalTokens) || 0}，估算费用 ${cost.toFixed(2)} 元`;
    }
  } catch { /* ignore */ }
  const todoCfg = resolveTodoSettings({ dir: cfg.todoDir });
  let openTodos = 0, overdueTodos = 0;
  try {
    const todos = listTodos(todoCfg, { status: 'open' });
    openTodos = todos.length;
    overdueTodos = todos.filter((t) => t.dueAt && t.dueAt < now).length;
  } catch { /* ignore */ }
  let memories = 0, knowledgeDocs = 0, stickers = 0;
  try { memories = readJson(join(cfg.memoryDir, 'memory.json'), { items: [] }).items?.length ?? 0; } catch { /* ignore */ }
  try { knowledgeDocs = readJson(join(cfg.knowledgeDir, 'knowledge.json'), { docs: [] }).docs?.length ?? 0; } catch { /* ignore */ }
  try { stickers = loadIndex(cfg.stickerDir).items.length; } catch { /* ignore */ }
  let failedJobs = 0, aiJobs = 0;
  try {
    const jobs = services?.aiJobs?.list?.() ?? [];
    aiJobs = jobs.length;
    failedJobs = jobs.reduce((n, j) => n + (Array.isArray(j.history) ? j.history.filter((h) => h.status === 'error' && (Number(h.at) || 0) >= start).length : 0), 0);
  } catch { /* ignore */ }
  const retryPending = services?.retryQueue?.size?.() ?? 0;
  const storage = dirSizeBytes(cfg.dir) + dirSizeBytes(cfg.knowledgeDir) + dirSizeBytes(cfg.stickerDir) + dirSizeBytes(cfg.groupReportDir);
  const upMin = Math.floor(process.uptime() / 60);
  const lines = [
    `🩺 机器人健康周报 · ${todayKey(new Date(now))}`,
    `统计周期：最近 7 天${archiveDays ? `（已归档 ${archiveDays} 天群聊）` : ''}`,
    '',
    '📨 消息：' + (groupMessages > 0 ? `群聊归档 ${groupMessages} 条` : '暂无群聊归档数据'),
    '🤖 模型用量：' + usageText,
    `📋 待办：未完成 ${openTodos} 条${overdueTodos ? `（其中逾期 ${overdueTodos} 条）` : ''}`,
    `🧠 数据：长期记忆 ${memories} 条 · 知识库 ${knowledgeDocs} 篇 · 表情包 ${stickers} 张`,
    `⏱ 定时任务：AI 任务 ${aiJobs} 个${failedJobs ? `，本周失败 ${failedJobs} 次` : '，本周无失败'} · 待重试消息 ${retryPending} 条`,
    `💾 存储占用：约 ${fmtBytes(storage)}`,
    `🔌 运行时长：${upMin >= 1440 ? `${(upMin / 60).toFixed(1)} 小时` : `${upMin} 分钟`}`,
  ];
  return { text: lines.join('\n'), stats: { groupMessages, openTodos, overdueTodos, memories, knowledgeDocs, stickers, failedJobs, aiJobs, retryPending, storageBytes: storage, cost } };
}

export function listSecurityEvents(cfg, limit = 50) {
  const file = join(cfg.dir, 'security-events.jsonl');
  if (!existsSync(file)) return [];
  try {
    return readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-Math.max(1, Math.min(500, limit))).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse();
  } catch { return []; }
}
export function appendSecurityEvent(cfg, event) {
  try {
    mkdirSync(cfg.dir, { recursive: true });
    const file = join(cfg.dir, 'security-events.jsonl');
    appendFileSync(file, JSON.stringify(event) + '\n', 'utf8');
    try {
      const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean);
      if (lines.length > 500) writeFileSync(file, lines.slice(-400).join('\n') + '\n', 'utf8');
    } catch { /* ignore */ }
  } catch { /* ignore */ }
}

export const apply = (ctx, config = {}, deps = {}) => {
  const cfg = resolveSettings(config);
  const logger = ctx.logger ?? console;
  const stateFile = join(cfg.dir, 'state.json');
  const state = (() => {
    const raw = readJson(stateFile, {});
    return raw && typeof raw === 'object' ? raw : {};
  })();
  const saveState = () => { try { writeJson(stateFile, state); } catch { /* ignore */ } };
  let disposed = false;
  const sender = deps.sender ?? {};
  const sendTo = async (target, text) => {
    try {
      if (!target?.targetId) return false;
      if (typeof sender.sendMarkdown === 'function') await sender.sendMarkdown(target, text);
      else if (typeof sender.sendText === 'function') await sender.sendText(target, text);
      else return false;
      return true;
    } catch (err) { logger.warn?.(`[qqbot-ops] 发送提醒失败：${err instanceof Error ? err.message : String(err)}`); return false; }
  };
  const explicitTarget = (rawTarget) => {
    const raw = String(rawTarget ?? '').trim();
    if (!raw) return null;
    const t = parseTargetString(raw);
    return t?.targetId ? t : null;
  };
  const targetFor = (rawTarget, fallback = state.lastTarget) => {
    const t = explicitTarget(rawTarget);
    return t || (fallback?.targetId ? { scope: fallback.scope || 'c2c', targetId: fallback.targetId } : null);
  };
  let stickerCfg = { ...cfg.stickerConfig, dir: cfg.stickerDir };
  if (stickerCfg.autoLabel !== false && stickerCfg.labelProvider && stickerCfg.labelModel) {
    // DSH 0.4 的 llm / attachments 服务晚于工具就绪，用嵌套注入拿最新服务；拿不到时入库仍成功，仅跳过 AI 命名
    const labelServices = {};
    try {
      labelServices.llm = ctx.get?.('llm');
      labelServices.attachments = ctx.get?.('attachments');
      if (typeof ctx.inject === 'function') {
        ctx.inject(['llm', 'attachments'], (scopedCtx) => {
          try {
            labelServices.llm = scopedCtx.get('llm') ?? labelServices.llm;
            labelServices.attachments = scopedCtx.get('attachments') ?? labelServices.attachments;
          } catch { /* 服务不可用时保持原状 */ }
        });
      }
    } catch { /* 宿主不支持嵌套注入时忽略 */ }
    const labelCfg = { ...stickerCfg, services: labelServices };
    stickerCfg = { ...stickerCfg, labeler: (srcPath) => autoLabelImage(labelCfg, srcPath) };
  }
  const todoCfg = resolveTodoSettings({ dir: cfg.todoDir });
  const rateMap = new Map();
  const cooldown = new Map();

  const securityCheck = async (messageCtx) => {
    const s = cfg.security;
    if (!cfg.enabled || !s.enabled) return;
    const msg = messageCtx?.message ?? {};
    const target = messageCtx?.replyTarget ?? {};
    if (msg.kind !== 'group' || !msg.groupOpenid) return;
    const gid = msg.groupOpenid;
    const senderId = String(msg.senderId ?? '');
    const senderName = String(msg.senderName ?? msg.member_openid ?? senderId ?? '群友').slice(0, 40);
    const text = String(msg.content ?? '').trim();
    const now = Date.now();
    const events = [];
    if (s.floodEnabled && senderId) {
      const key = `${gid}:${senderId}`;
      const arr = (rateMap.get(key) ?? []).filter((t) => now - t < s.floodWindowSeconds * 1000);
      arr.push(now);
      rateMap.set(key, arr);
      if (rateMap.size > 500) rateMap.delete(rateMap.keys().next().value);
      if (arr.length >= s.floodCount) {
        const ck = `flood:${gid}:${senderId}`;
        if (now - (cooldown.get(ck) ?? 0) > s.cooldownSeconds * 1000) {
          cooldown.set(ck, now);
          events.push(`疑似刷屏（${s.floodWindowSeconds} 秒内 ${arr.length} 条）`);
        }
      }
    }
    if (s.adEnabled && text) {
      const hit = s.adWords.find((w) => w && text.toLowerCase().includes(w.toLowerCase()));
      if (hit) {
        const ck = `ad:${gid}:${senderId}`;
        if (now - (cooldown.get(ck) ?? 0) > s.cooldownSeconds * 1000) {
          cooldown.set(ck, now);
          events.push(`疑似广告（命中「${hit}」）`);
        }
      }
    }
    if (events.length === 0) return;
    const event = { at: new Date(now).toISOString(), groupId: gid, senderId, senderName, text: clip(text, 200), events };
    appendSecurityEvent(cfg, event);
    if (!s.notify) return;
    const notice = `🛡️ 群内容安全提醒\n检测到 ${senderName}：${events.join('；')}。\n内容：${clip(text, 160) || '（非文本）'}\n（仅提醒管理员关注，未自动撤回或踢人）`;
    await sendTo(targetFor(s.target, { scope: 'group', targetId: gid }), notice);
  };

  const todoExtract = async (messageCtx) => {
    if (!cfg.enabled || !cfg.todoExtract.enabled) return;
    const msg = messageCtx?.message ?? {};
    if (msg.kind !== 'group' || !msg.groupOpenid) return;
    if (String(msg.senderId ?? '') === cfg.appId) return;
    const text = String(msg.content ?? '').trim();
    if (!text) return;
    const m = /^(?:待办|任务|TODO)\s*[:：]\s*(.+)$/i.exec(text) || /(?:记得|别忘了|别忘记|不要忘了)\s*[:：]?\s*(.+)$/.exec(text);
    if (!m) return;
    let title = String(m[1] ?? '').trim();
    if (!title) return;
    let assignee = '';
    const mentions = Array.isArray(msg.mentions) ? msg.mentions : (Array.isArray(msg.mentions?.users) ? msg.mentions.users : []);
    for (const mm of mentions) {
      const id = typeof mm === 'string' ? mm : String(mm?.id ?? mm?.user_openid ?? mm?.member_openid ?? '');
      if (id && id !== cfg.appId) { assignee = String(mm?.username ?? mm?.nickname ?? id); break; }
    }
    const at = /@([^\s@，,。:：;；]+)/.exec(title);
    if (!assignee && at) { assignee = at[1]; title = title.replace(at[0], '').trim(); }
    title = clip(title, 240);
    if (!title) return;
    const now = Date.now();
    const exists = listTodos(todoCfg, { status: 'open', scope: 'group', targetId: msg.groupOpenid }).some((t) => t.title === title && now - (t.createdAt || 0) < 10 * 60 * 1000);
    if (exists) return;
    const due = parseChineseDue(title, now);
    const senderName = String(msg.senderName ?? msg.senderId ?? '群友').slice(0, 40);
    const todo = addTodo(todoCfg, {
      title,
      note: `自动提取自群聊消息（${senderName}：${clip(text, 180)}）`,
      assignee,
      due: due?.dueAt ?? undefined,
      scope: 'group',
      targetId: msg.groupOpenid,
      createdBy: String(msg.senderId ?? ''),
    });
    const notice = `📌 已记录群待办 ${todo.id}：${todo.title}${todo.assignee ? `｜负责人 @${todo.assignee}` : ''}${todo.dueAt ? `｜截止 ${new Date(todo.dueAt).toLocaleString('zh-CN', { hour12: false })}` : ''}\n需要认领可直接说「认领 ${todo.id}」，完成后说「完成 ${todo.id}」。`;
    await sendTo({ scope: 'group', targetId: msg.groupOpenid }, notice);
  };

  const stickerCollect = async (messageCtx) => {
    if (!cfg.enabled || !cfg.stickerCollect.enabled) return;
    const msg = messageCtx?.message ?? {};
    const text = String(msg.content ?? '').trim();
    if (!text || !cfg.stickerCollect.keywords.some((k) => k && text.includes(k))) return;
    const attachments = Array.isArray(msg.attachments) ? msg.attachments : [];
    const images = attachments.filter((a) => String(a?.content_type ?? '').startsWith('image') || String(a?.contentType ?? '').startsWith('image') || IMAGE_EXTS.has(String(a?.filename ?? '').toLowerCase().slice(String(a?.filename ?? '').lastIndexOf('.'))));
    if (images.length === 0) return;
    const downloaded = Array.isArray(messageCtx?.state?.downloadedFiles) ? messageCtx.state.downloadedFiles : [];
    for (const img of images.slice(0, 3)) {
      const d = downloaded.find((x) => x.filename === img.filename || (x.name && x.name === img.filename)) ?? (downloaded.length === 1 ? downloaded[0] : null);
      if (!d?.localPath) continue;
      try {
        const res = await addSticker({ ...stickerCfg, autoLabel: false }, {
          path: d.localPath,
          name: `自动收藏表情（${todayKey()}）`,
          emotion: '',
          scene: '',
          tags: ['自动收藏'],
          note: `群聊关键词自动收藏：${clip(text, 80)}`,
          force: true,
        });
        if (res?.status === 'added') logger.info?.(`[qqbot-ops] 已自动收藏表情 ${res.item?.id}`);
      } catch (err) { logger.warn?.(`[qqbot-ops] 自动收藏表情失败：${err instanceof Error ? err.message : String(err)}`); }
    }
  };

  let lastHealthCheckMinute = '';
  const checkVersion = async (force = false, notify = true) => {
    if ((!cfg.enabled || !cfg.version.enabled) && !force) return null;
    const now = Date.now();
    if (!force && now - (state.version?.lastCheckAt ?? 0) < cfg.version.intervalHours * 3600000) return null;
    const info = await checkLatestVersion();
    state.version = state.version && typeof state.version === 'object' ? state.version : {};
    state.version.lastCheckAt = now;
    state.version.current = info.current;
    state.version.latest = info.latest;
    saveState();
    if (!info.updateAvailable) return info;
    const already = state.version.lastNotifiedVersion === info.latest;
    if (notify && !already) {
      // 定时检查：仅使用设置里显式填写的推送目标（留空不主动推送）；强制手动检查才回退到最近活跃会话
      const target = explicitTarget(cfg.version.target) || (force && state.lastTarget?.targetId ? { scope: state.lastTarget.scope || 'c2c', targetId: state.lastTarget.targetId } : null);
      if (target) {
        const lines = [`🚀 发现 QQBot Ultra 新版本：v${info.latest}（当前 v${info.current}）`];
        if (info.releaseNotes) lines.push('', clip(info.releaseNotes, 600));
        if (info.releaseUrl) lines.push('', `Release：${info.releaseUrl}`);
        lines.push('', '可在设置页或项目目录更新后重启 DeepSeek Harness。');
        if (await sendTo(target, lines.join('\n'))) {
          state.version.lastNotifiedVersion = info.latest;
          saveState();
        }
      }
    }
    return info;
  };
  const maybeHealthReport = async (force = false, send = true) => {
    if ((!cfg.enabled || !cfg.health.enabled) && !force) return null;
    const report = buildHealthReport(cfg, deps.services ?? {});
    if (!send) return report;
    // 定时发送只认设置里的显式目标；强制手动调用才回退最近活跃会话
    const target = explicitTarget(cfg.health.target) || (force && state.lastTarget?.targetId ? { scope: state.lastTarget.scope || 'c2c', targetId: state.lastTarget.targetId } : null);
    if (!target) return report;
    const ok = await sendTo(target, report.text);
    if (ok) { state.health = state.health && typeof state.health === 'object' ? state.health : {}; state.health.lastSentDay = todayKey(); saveState(); }
    return report;
  };
  const tick = async () => {
    if (disposed || !cfg.enabled) return;
    try { await checkVersion(false, true); } catch { /* ignore */ }
    try {
      if (cfg.health.enabled) {
        const now = new Date();
        const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        const day = todayKey(now);
        const key = `${day}:${hm}`;
        if (key !== lastHealthCheckMinute && now.getDay() === cfg.health.weekday && hm === cfg.health.time && state.health?.lastSentDay !== day) {
          lastHealthCheckMinute = key;
          await maybeHealthReport(false, true);
        }
      }
    } catch { /* ignore */ }
  };
  const timer = cfg.enabled ? createManagedInterval('tasks', () => { void tick(); }, cfg.tickMs, { label: 'ops' }) : null;
  if (typeof ctx.effect === 'function') { try { ctx.effect(() => () => { disposed = true; if (timer) stopManagedTimer(timer); }, 'im-qqbot.extras.ops'); } catch { /* ignore */ } }

  const registry = ctx.get('tools');
  const base = { type: 'object', additionalProperties: false };
  const register = (def) => { try { registry?.register?.(def); } catch (err) { logger.warn?.(`[qqbot-ops] 工具 ${def.name} 注册失败：${err instanceof Error ? err.message : String(err)}`); } };
  register({
    name: 'bot_health_report',
    description: 'Generate a bot health report (group message count, token usage/cost, todos, memory/knowledge/sticker counts, failed jobs, retry queue, storage usage, uptime). Use when user asks 机器人状态/健康报告/运行周报.',
    parameters: { ...base, properties: { send: { type: 'boolean', description: 'Also send this report to the current conversation or configured target' } } },
    output: textOutput(),
    execute: async (args, exec) => {
      const report = buildHealthReport(cfg, deps.services ?? {});
      if (args?.send) {
        const target = deps.resolveTarget?.(exec?.agent) ?? targetFor(cfg.health.target);
        await sendTo(target, report.text);
      }
      return { text: report.text };
    },
  });
  register({
    name: 'version_check',
    description: 'Check whether a newer version of dsh-qqbot-ultra is available on npm/GitHub and optionally notify the current chat.',
    parameters: { ...base, properties: { notify: { type: 'boolean' } } },
    output: textOutput(),
    execute: async (args, exec) => {
      const info = await checkLatestVersion();
      if (info.updateAvailable && args?.notify) {
        const target = deps.resolveTarget?.(exec?.agent) ?? targetFor(cfg.version.target);
        if (target) await sendTo(target, `🚀 发现 QQBot Ultra 新版本：v${info.latest}（当前 v${info.current}）${info.releaseUrl ? `\n${info.releaseUrl}` : ''}`);
      }
      const lines = [`当前版本：v${info.current}`, `npm 最新：${info.npmLatest ? 'v' + info.npmLatest : '获取失败'}`, `GitHub 最新：${info.githubLatest ? 'v' + info.githubLatest : '获取失败'}`, info.updateAvailable ? `发现新版本：v${info.latest}` : '已是最新版本'];
      if (info.releaseUrl) lines.push(`Release：${info.releaseUrl}`);
      if (info.releaseNotes) lines.push('', clip(info.releaseNotes, 600));
      return { text: lines.join('\n') };
    },
  });
  register({
    name: 'security_events',
    description: 'List recent group content safety reminder events (suspected ads/flooding) recorded by THIS bot. Does not remove messages or ban users.',
    parameters: { ...base, properties: { limit: { type: 'number', description: '默认 20，最多 100' } } },
    output: textOutput(),
    execute: async (args) => {
      const rows = listSecurityEvents(cfg, Math.max(1, Math.min(100, Number(args?.limit ?? 20) || 20)));
      if (rows.length === 0) return { text: '暂无群内容安全提醒记录。' };
      return { text: `【最近安全提醒事件】${rows.length} 条\n` + rows.map((e) => `· ${e.at}｜${e.senderName || e.senderId}｜${(e.events || []).join('；')}｜${clip(e.text, 60)}`).join('\n') };
    },
  });

  logger.info?.(`[qqbot-ops] 运维与洞察已启用（dir=${cfg.dir}）`);
  return {
    recordInbound(messageCtx) {
      try {
        const target = messageCtx?.replyTarget ?? {};
        const scope = target.scope === 'group' ? 'group' : 'c2c';
        const targetId = String(target.targetId ?? '');
        if (targetId) {
          const changed = state.lastTarget?.scope !== scope || state.lastTarget?.targetId !== targetId;
          state.lastTarget = { scope, targetId };
          if (changed) saveState();
        }
        // 总开关关闭后只保留最近会话记录（供网盘发送等默认目标使用），不执行任何安全/待办/收藏动作
        if (!cfg.enabled) return;
        void securityCheck(messageCtx).catch(() => {});
        void todoExtract(messageCtx).catch(() => {});
        void stickerCollect(messageCtx).catch(() => {});
      } catch (err) { logger.warn?.(`[qqbot-ops] recordInbound：${err instanceof Error ? err.message : String(err)}`); }
    },
    getLastTarget() { return state.lastTarget ?? null; },
    checkVersion,
    maybeHealthReport,
    tick,
    __testing: { parseChineseDue, buildHealthReport, listSecurityEvents, appendSecurityEvent, decideVersionUpdate, compareVersions },
  };
};

export const __testing = { resolveSettings, decideVersionUpdate, compareVersions, buildHealthReport, listSecurityEvents, parseChineseDue };
