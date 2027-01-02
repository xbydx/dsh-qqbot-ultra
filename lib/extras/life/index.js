import { createManagedInterval, stopManagedTimer, createManagedService, isGroupEnabled } from '../../process/supervisor.js';
/**
 * life — 效率与记忆工具箱（v0.39.0）：
 *  1) 番茄专注计时（专注 / 休息 / 统计）
 *  2) 记忆闪卡（通用问答卡， Leitner / 艾宾浩斯间隔复习，每日到期提醒）
 *  3) 倒数日 / 纪念日（单次与每年重复，提前提醒）
 *  4) 数据自动备份与恢复（ZIP 快照、保留策略、恢复前自动留底）
 *  5) 重复文件扫描与清理（只扫描 downloads / exports / tts，默认预览）
 *  6) 临时文件分享站（本地 HTTP 下载链接，过期时间、次数限制、令牌随机）
 * 数据目录：<dir>/life-state.json、flashcards.json、countdown.json、shares.json、backups/
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve, sep } from 'node:path';
import { readJson, writeJson, textOutput, parseTargetString } from '../common.js';
import { makeZip, readZip, collectFiles } from './zip.js';
import { createShareServer, shareUrl, shareHosts } from './share.js';

export const name = 'qqbot-life';
export const inject = ['tools'];
const TAG = '[qqbot-life]';

export const DEFAULT_LIFE = {
  enabled: true,
  tickSeconds: 20,
  focus: { enabled: true, defaultMinutes: 25, breakMinutes: 5 },
  flashcards: { enabled: true, reviewTime: '19:00', remind: true, target: '' },
  countdown: { enabled: true, briefTime: '08:00', remindDays: 3, target: '' },
  backup: { enabled: true, auto: true, intervalHours: 24, keep: 7, includeMedia: false, maxMB: 200, target: '' },
  dedupe: { enabled: true, minSizeKB: 100 },
  share: { enabled: true, host: '127.0.0.1', port: 18791, maxExpireHours: 24, maxDownloads: 5 }
};

export const FC_INTERVALS = [1, 2, 4, 7, 15, 30];

function mergeDefaults(base, raw) {
  const out = { ...base };
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) out[k] = mergeDefaults(base[k], v);
    else if (v !== undefined) out[k] = v;
  }
  return out;
}
const pad2 = (n) => String(n).padStart(2, '0');
const clampInt = (v, min, max, fallback) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
};
export function hhmmOf(raw, fallback = '08:00') {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(raw ?? '').trim());
  if (!m) return fallback;
  const h = Number(m[1]), mi = Number(m[2]);
  if (h < 0 || h > 23 || mi < 0 || mi > 59) return fallback;
  return `${pad2(h)}:${pad2(mi)}`;
}
export function dayKeyOf(d = new Date()) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
export function fmtTime(ts) {
  if (!ts) return '';
  const d = ts instanceof Date ? ts : new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
export function fmtBytes(n) {
  const v = Math.max(0, Number(n) || 0);
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  if (v < 1024 * 1024 * 1024) return `${(v / 1024 / 1024).toFixed(1)} MB`;
  return `${(v / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
function clip(s, n = 80) { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; }
function normalizeTags(raw) {
  if (Array.isArray(raw)) return [...new Set(raw.map((x) => String(x).trim().replace(/^#/, '')).filter(Boolean))].slice(0, 10);
  return [...new Set(String(raw ?? '').split(/[,，\s]+/).map((x) => x.trim().replace(/^#/, '')).filter(Boolean))].slice(0, 10);
}
function stampSlug(d = new Date()) {
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
}
export function resolveSettings(config = {}) {
  const r = config && typeof config === 'object' ? config : {};
  const cfg = mergeDefaults(DEFAULT_LIFE, {
    enabled: r.enabled, tickSeconds: r.tickSeconds, focus: r.focus, flashcards: r.flashcards,
    countdown: r.countdown, backup: r.backup, dedupe: r.dedupe, share: r.share
  });
  cfg.tickSeconds = clampInt(cfg.tickSeconds, 5, 600, 20);
  cfg.focus.defaultMinutes = clampInt(cfg.focus.defaultMinutes, 1, 240, 25);
  cfg.focus.breakMinutes = clampInt(cfg.focus.breakMinutes, 0, 120, 5);
  cfg.flashcards.reviewTime = hhmmOf(cfg.flashcards.reviewTime, '19:00');
  cfg.countdown.briefTime = hhmmOf(cfg.countdown.briefTime, '08:00');
  cfg.countdown.remindDays = clampInt(cfg.countdown.remindDays, 0, 30, 3);
  cfg.backup.intervalHours = clampInt(cfg.backup.intervalHours, 1, 720, 24);
  cfg.backup.keep = clampInt(cfg.backup.keep, 1, 50, 7);
  cfg.backup.maxMB = clampInt(cfg.backup.maxMB, 10, 2000, 200);
  cfg.dedupe.minSizeKB = clampInt(cfg.dedupe.minSizeKB, 0, 100000, 100);
  cfg.share.host = String(cfg.share.host || '127.0.0.1').trim();
  const rawPort = Number(cfg.share.port);
  cfg.share.port = Number.isFinite(rawPort) ? clampInt(rawPort, 0, 65535, 18791) : 18791;
  cfg.share.maxExpireHours = clampInt(cfg.share.maxExpireHours, 1, 168, 24);
  cfg.share.maxDownloads = clampInt(cfg.share.maxDownloads, 1, 100, 5);
  cfg.dir = resolve(String(r.dir || join(process.env.HOME || '.', '.dsh-qqbot', 'life')));
  cfg.appId = String(r.appId ?? '');
  cfg.botDataDir = resolve(String(r.botDataDir || cfg.dir));
  cfg.workspace = resolve(String(r.workspace || join(cfg.dir, 'workspace')));
  cfg.downloads = resolve(String(r.downloads || join(cfg.workspace, 'downloads')));
  cfg.exportsDir = resolve(String(r.exportsDir || join(cfg.dir, 'exports')));
  cfg.toolSuffix = String(r.toolSuffix ?? '');
  return cfg;
}

// ── 倒数日日期计算 ──
function validYMD(y, m, d) {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}
export function normalizeCountdownDate(raw) {
  let s = String(raw ?? '').trim();
  if (!s) return null;
  const pre = /^--(\d{2})-(\d{2})$/.exec(s);
  if (pre) return validYMD(2024, Number(pre[1]), Number(pre[2])) ? s : null;
  let m = /^(\d{1,2})月(\d{1,2})[日号]?$/.exec(s);
  if (m) s = `${m[1]}-${m[2]}`;
  s = s.replace(/[./]/g, '-');
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) {
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (!validYMD(y, mo, d)) return null;
    return `${y}-${pad2(mo)}-${pad2(d)}`;
  }
  m = /^(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) {
    const mo = Number(m[1]), d = Number(m[2]);
    if (!validYMD(2024, mo, d)) return null;
    return `--${pad2(mo)}-${pad2(d)}`;
  }
  return null;
}
function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function validOccurrence(year, month, day) {
  let y = year;
  for (let i = 0; i < 8; i += 1) {
    const dt = new Date(y, month - 1, day);
    if (dt.getFullYear() === y && dt.getMonth() === month - 1 && dt.getDate() === day) return dt;
    y += 1;
  }
  return null;
}
export function computeCountdown(raw, yearly = false, now = new Date()) {
  const norm = normalizeCountdownDate(raw);
  if (!norm) return null;
  const today = startOfDay(now);
  let m, d, recurring = yearly === true;
  let baseYear;
  if (norm.startsWith('--')) {
    m = Number(norm.slice(2, 4)); d = Number(norm.slice(5, 7)); recurring = true;
  } else {
    [baseYear, m, d] = norm.split('-').map(Number);
  }
  let target;
  if (recurring) {
    target = validOccurrence(today.getFullYear(), m, d);
    if (!target || target < today) target = validOccurrence(today.getFullYear() + 1, m, d);
  } else {
    target = new Date(baseYear, m - 1, d);
  }
  if (!target) return null;
  const y = target.getFullYear();
  const daysLeft = Math.round((startOfDay(target).getTime() - today.getTime()) / 86400000);
  return { date: `${y}-${pad2(target.getMonth() + 1)}-${pad2(target.getDate())}`, daysLeft, yearly: recurring, past: daysLeft < 0 };
}

// ── 闪卡间隔计算 ──
export function flashcardNextDue(box, remembered, now = Date.now()) {
  if (!remembered) return { box: 0, due: now + 10 * 60 * 1000 };
  const nextBox = Math.min(FC_INTERVALS.length, Math.max(0, Number(box) || 0) + 1);
  return { box: nextBox, due: now + FC_INTERVALS[nextBox - 1] * 86400000 };
}
export function pickFlashcards(cards, { count = 5, tag = '', now = Date.now(), dueOnly = true } = {}) {
  const tagL = String(tag || '').trim().toLowerCase();
  const list = (cards || []).filter((c) => !tagL || (c.tags || []).some((t) => String(t).toLowerCase() === tagL))
    .filter((c) => !dueOnly || Number(c.due || 0) <= now)
    .sort((a, b) => (Number(a.due || 0) - Number(b.due || 0)) || (Number(a.createdAt || 0) - Number(b.createdAt || 0)));
  return list.slice(0, clampInt(count, 1, 30, 5));
}

// ── 路径限制 ──
function isInside(root, p) {
  const rel = relative(root, p);
  return rel === '' || (!rel.startsWith('..') && !rel.startsWith(sep) && !/^[A-Za-z]:/.test(rel));
}
export function resolveInsideRoots(input, roots) {
  const raw = String(input ?? '').trim();
  if (!raw) throw new Error('path 不能为空');
  const rootList = (roots || []).filter(Boolean).map((r) => resolve(r));
  if (!rootList.length) throw new Error('没有允许的目录');
  let p;
  if (raw === '~' || raw.startsWith('~/') || raw.startsWith('~\\')) {
    p = resolve(String(raw).replace(/^~(?=$|[\\/])/, process.env.HOME || '.').replace(/^~\\/, ''));
  } else if (raw.startsWith('/') || /^[A-Za-z]:/.test(raw)) {
    p = resolve(raw);
  } else {
    p = resolve(join(rootList[0], raw));
  }
  if (!rootList.some((r) => isInside(r, p))) throw new Error(`路径不在允许目录内：${raw}`);
  return p;
}

// ── 重复文件扫描 ──
function collectPlainFiles(root, out = []) {
  if (!root || !existsSync(root)) return out;
  let st;
  try { st = statSync(root); } catch { return out; }
  if (!st.isDirectory()) { if (st.isFile()) out.push({ path: root, size: st.size, mtimeMs: st.mtimeMs }); return out; }
  let entries = [];
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.isSymbolicLink()) continue;
    const abs = join(root, e.name);
    if (e.isDirectory()) collectPlainFiles(abs, out);
    else if (e.isFile()) {
      try { const s = statSync(abs); out.push({ path: abs, size: s.size, mtimeMs: s.mtimeMs }); } catch { /* ignore */ }
    }
  }
  return out;
}
function sha256File(file) {
  return new Promise((resolvePromise, reject) => {
    const h = createHash('sha256');
    const s = createReadStream(file);
    s.on('data', (d) => h.update(d));
    s.on('error', reject);
    s.on('end', () => resolvePromise(h.digest('hex')));
  });
}
export async function scanDuplicateFiles(roots, { minBytes = 0 } = {}) {
  const all = [];
  for (const root of [...new Set((roots || []).filter(Boolean))]) collectPlainFiles(root, all);
  const bySize = new Map();
  for (const f of all) {
    if (f.size < Math.max(0, minBytes)) continue;
    if (!bySize.has(f.size)) bySize.set(f.size, []);
    bySize.get(f.size).push(f);
  }
  const groups = [];
  for (const [size, list] of bySize) {
    if (list.length < 2) continue;
    const byHash = new Map();
    for (const f of list) {
      let h = '';
      try { h = await sha256File(f.path); } catch { continue; }
      if (!byHash.has(h)) byHash.set(h, []);
      byHash.get(h).push(f);
    }
    for (const [hash, files] of byHash) {
      if (files.length < 2) continue;
      const sorted = [...files].sort((a, b) => (a.mtimeMs - b.mtimeMs) || a.path.localeCompare(b.path));
      groups.push({ hash, size, keep: sorted[0], duplicates: sorted.slice(1), files: sorted });
    }
  }
  groups.sort((a, b) => (b.size * (b.duplicates.length)) - (a.size * (a.duplicates.length)));
  return groups;
}

function normalizeZipEntryName(name) {
  const n = String(name ?? '').replace(/\\/g, '/');
  if (!n || n.startsWith('/') || /^[A-Za-z]:/.test(n)) throw new Error(`不安全的 ZIP 路径：${name}`);
  const parts = n.split('/');
  if (parts.some((p) => p === '..' || p === '')) throw new Error(`不安全的 ZIP 路径：${name}`);
  return n;
}

export function apply(ctx, config = {}, deps = {}) {
  const registry = ctx.get('tools');
  if (!registry?.register) { ctx.logger?.warn?.(`${TAG} tools 服务不可用`); return undefined; }
  const cfg = resolveSettings(config);
  const dataDir = resolve(cfg.dir);
  const backupsDir = join(dataDir, 'backups');
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(cfg.exportsDir, { recursive: true });
  mkdirSync(cfg.downloads, { recursive: true });
  const logger = ctx.logger ?? console;
  const sender = deps.sender;
  const manager = deps.manager;
  const permissions = deps.permissions;
  const suffix = cfg.toolSuffix ? `_${cfg.toolSuffix}` : '';
  const T = (n) => `${n}${suffix}`;
  const out = textOutput();
  const register = (def) => { try { registry.register(def); } catch (err) { logger.warn?.(`${TAG} 工具 ${def.name} 注册失败: ${err instanceof Error ? err.message : err}`); } };

  const stateFile = join(dataDir, 'life-state.json');
  const flashcardsFile = join(dataDir, 'flashcards.json');
  const countdownFile = join(dataDir, 'countdown.json');
  const sharesFile = join(dataDir, 'shares.json');
  const state = readJson(stateFile, {});
  if (!Array.isArray(state.focusHistory)) state.focusHistory = [];
  if (!state.markers || typeof state.markers !== 'object') state.markers = {};
  if (!state.fcReviews || typeof state.fcReviews !== 'object') state.fcReviews = {};
  if (!state.focus || typeof state.focus !== 'object') state.focus = null;
  const persist = () => writeJson(stateFile, state);

  const loadFlashcards = () => { const d = readJson(flashcardsFile, { cards: [] }); if (!Array.isArray(d.cards)) d.cards = []; return d; };
  const saveFlashcards = (d) => writeJson(flashcardsFile, d);
  const loadCountdown = () => { const d = readJson(countdownFile, { items: [] }); if (!Array.isArray(d.items)) d.items = []; return d; };
  const saveCountdown = (d) => writeJson(countdownFile, d);
  const loadShares = () => { const d = readJson(sharesFile, { shares: [] }); if (!Array.isArray(d.shares)) d.shares = []; return d; };
  const saveShares = (d) => writeJson(sharesFile, d);

  const targetOfExec = (exec) => deps.resolveTarget?.(exec?.agent) ?? manager?.findByAgent?.(exec?.agent)?.replyTarget ?? state.lastTarget ?? null;
  const targetTo = (raw, fallback) => {
    const t = raw ? parseTargetString(raw) : null;
    return t?.targetId ? t : (fallback?.targetId ? { scope: fallback.scope || 'c2c', targetId: fallback.targetId } : null);
  };
  const scopeKeyOf = (target) => target?.targetId ? `${target.scope || 'c2c'}:${target.targetId}` : 'c2c:unknown';
  const sendTo = async (target, text) => {
    if (!target?.targetId || typeof sender?.sendMarkdown !== 'function') return false;
    try { await sender.sendMarkdown({ scope: target.scope || 'c2c', targetId: target.targetId }, text); return true; } catch (err) { logger.warn?.(`${TAG} 发送失败: ${err instanceof Error ? err.message : err}`); return false; }
  };
  const senderInfoOfExec = (exec) => {
    const rec = manager?.findByAgent?.(exec?.agent);
    const meta = rec?.turnMeta || {};
    const s = exec?.session || {};
    // [v0.52-bugfix-P2] 与 hub 对齐：turnMeta 未命中时回退 exec.session/exec.senderId
    return { senderId: String(meta.senderId ?? s.senderId ?? exec?.senderId ?? ''), senderName: String(meta.senderName ?? meta.senderId ?? s.senderName ?? s.senderId ?? exec?.senderName ?? '我').slice(0, 40) };
  };
  const isAdminExec = (exec) => {
    // [v0.52-bugfix-P2] 与 pluginhub 同款 fail-open 修复：缺少 senderId 或未知角色一律按非管理员处理。
    if (exec?.trustedAdmin === true) return true;
    const { senderId } = senderInfoOfExec(exec);
    const sid = String(senderId || '').trim();
    if (!sid) return false;
    const role = permissions?.roleOf?.(sid);
    return role === 'admin' || role === 'superadmin';
  };
  const requireAdminExec = (exec, what) => { if (!isAdminExec(exec)) throw new Error(`${what} 仅管理员可用`); };
  const featureOn = (key) => cfg.enabled !== false && cfg[key]?.enabled !== false;
  // v0.50.0：备份和恢复已独立为设置页栏目，只受 backup.enabled 控制，不再被「效率与记忆」总开关连带停用
  const backupOn = () => cfg.backup?.enabled !== false;
  const isQuietNow = () => {
    try { return deps.services?.pro?.isQuietNow?.() === true; } catch { return false; }
  };
  const recordInbound = (messageCtx) => {
    const t = messageCtx?.replyTarget;
    if (!t?.targetId) return;
    const next = { scope: t.scope === 'group' ? 'group' : 'c2c', targetId: String(t.targetId) };
    const prev = state.lastTarget;
    if (!prev || prev.scope !== next.scope || prev.targetId !== next.targetId) { state.lastTarget = next; persist(); }
  };

  // ══════════════ 1 番茄专注 ══════════════
  const focusedSecondsToday = (now = new Date()) => {
    const today = dayKeyOf(now);
    const rows = state.focusHistory.filter((r) => dayKeyOf(new Date(r.startedAt || r.endedAt || 0)) === today);
    return rows.reduce((n, r) => n + Math.max(0, Number(r.focusedSeconds ?? (Number(r.minutes || 0) * 60)) || 0), 0);
  };
  const focusStatusText = () => {
    const f = state.focus;
    const stats = `今日已专注 ${Math.round(focusedSecondsToday() / 60)} 分钟，完成 ${state.focusHistory.filter((r) => dayKeyOf(new Date(r.endedAt || 0)) === dayKeyOf() && r.completed).length} 个番茄`;
    if (!f) return `当前没有进行中的专注。${stats}`;
    const leftMs = Math.max(0, Number(f.endsAt || 0) - Date.now());
    const leftMin = Math.max(1, Math.ceil(leftMs / 60000));
    if (f.phase === 'break') return `☕ 正在休息（${f.label || '专注'}）：约 ${leftMin} 分钟后结束。`;
    return `🍅 正在专注：${f.label || '专注'}｜已进行 ${Math.max(0, Number(f.minutes || 0) - leftMin)}/${f.minutes} 分钟，还剩约 ${leftMin} 分钟。${stats}`;
  };

  // ══════════════ 2 闪卡 ══════════════
  const flashcardDueCount = (now = Date.now()) => loadFlashcards().cards.filter((c) => Number(c.due || 0) <= now).length;
  const flashcardSelect = (args, now = Date.now()) => pickFlashcards(loadFlashcards().cards, { count: args?.count ?? 5, tag: args?.tag ?? '', now, dueOnly: args?.due_only !== false });

  // ══════════════ 3 倒数日 ══════════════
  const countdownListRows = (now = new Date()) => {
    const d = loadCountdown();
    const rows = [];
    for (const it of d.items) {
      const c = computeCountdown(it.date, it.yearly, now);
      if (!c) continue;
      rows.push({ ...it, ...c, remindDays: it.remindDays ?? cfg.countdown.remindDays });
    }
    rows.sort((a, b) => a.daysLeft - b.daysLeft || a.title.localeCompare(b.title));
    return rows;
  };
  const countdownLine = (r) => {
    const left = r.daysLeft === 0 ? '就是今天' : (r.daysLeft > 0 ? `还有 ${r.daysLeft} 天` : `已过去 ${-r.daysLeft} 天`);
    const badge = r.daysLeft === 0 ? '🎉' : r.daysLeft > 0 && r.daysLeft <= 7 ? '⏳' : '📅';
    return `${badge} ${r.title}｜${r.date}${r.yearly ? '（每年）' : ''}｜${left}${r.note ? ` · ${r.note}` : ''}`;
  };

  // ══════════════ 4 备份与恢复 ══════════════
  const backupFiles = () => {
    const list = [];
    try {
      for (const n of readdirSync(backupsDir)) {
        if (!n.toLowerCase().endsWith('.zip')) continue;
        const abs = join(backupsDir, n);
        try { const st = statSync(abs); if (st.isFile()) list.push({ name: n, size: st.size, mtimeMs: st.mtimeMs, path: abs }); } catch { /* ignore */ }
      }
    } catch { /* ignore */ }
    return list.sort((a, b) => b.mtimeMs - a.mtimeMs);
  };
  const pruneBackups = (keep = cfg.backup.keep) => {
    const files = backupFiles();
    const removed = [];
    for (const f of files.slice(Math.max(1, keep))) {
      try { unlinkSync(f.path); removed.push(f.name); } catch { /* ignore */ }
    }
    return { kept: files.length - removed.length, removed };
  };
  function createBackup({ includeMedia = cfg.backup.includeMedia === true, label = '', prune = true, updateLastAt = true, now = new Date() } = {}) {
    if (cfg.backup.enabled === false) throw new Error('备份功能未启用');
    mkdirSync(backupsDir, { recursive: true });
    const mediaDirs = new Set(['tts', 'qqface', 'cache', 'downloads', 'videos', 'images', 'papers', 'media', 'voice']);
    const skip = (rel, isDir) => {
      if (rel === 'life/backups' || rel.startsWith('life/backups/')) return true;
      if (!includeMedia) {
        const top = rel.split('/')[0];
        if (mediaDirs.has(top)) return true;
      }
      if (!isDir && (rel.endsWith('.tmp') || rel.endsWith('.lock'))) return true;
      return false;
    };
    const maxTotal = cfg.backup.maxMB * 1024 * 1024;
    const collected = collectFiles(cfg.botDataDir, { skip, maxFileBytes: Math.min(maxTotal, 32 * 1024 * 1024), maxTotalBytes: maxTotal });
    const meta = { format: 'qqbot-life-backup-v1', appId: cfg.appId, createdAt: now.toISOString(), files: collected.files.length, bytes: collected.bytes, includeMedia, skippedFiles: collected.skippedFiles, skippedBytes: collected.skippedBytes };
    const zip = makeZip([{ name: 'backup-meta.json', data: Buffer.from(JSON.stringify(meta, null, 2), 'utf8') }, ...collected.files]);
    const safeLabel = String(label || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
    const fname = `backup-${stampSlug(now)}${safeLabel ? `-${safeLabel}` : ''}.zip`;
    const abs = join(backupsDir, fname);
    writeFileSync(abs, zip);
    if (prune) pruneBackups(cfg.backup.keep);
    if (updateLastAt) { state.lastBackupAt = now.getTime(); persist(); }
    return { name: fname, path: abs, size: zip.length, files: collected.files.length, bytes: collected.bytes, skippedFiles: collected.skippedFiles, skippedBytes: collected.skippedBytes, meta };
  }

  // ══════════════ 5 重复文件 ══════════════
  const dedupeRoots = () => {
    const roots = [cfg.downloads, cfg.exportsDir, join(cfg.botDataDir, 'tts')].map((p) => resolve(p));
    const seen = new Set();
    return roots.filter((p) => { const k = p; if (seen.has(k)) return false; seen.add(k); return existsSync(p); });
  };
  const scanDup = async (args = {}) => {
    if (!featureOn('dedupe')) throw new Error('重复文件扫描未启用');
    const minKB = args?.min_kb !== undefined ? clampInt(args.min_kb, 0, 100000, cfg.dedupe.minSizeKB) : cfg.dedupe.minSizeKB;
    return scanDuplicateFiles(dedupeRoots(), { minBytes: minKB * 1024 });
  };
  const dupText = (groups, preview = false) => {
    if (!groups.length) return `没有发现重复文件（扫描目录：downloads / exports / tts，最小 ${cfg.dedupe.minSizeKB} KB）。`;
    const totalDup = groups.reduce((n, g) => n + g.duplicates.length, 0);
    const reclaim = groups.reduce((n, g) => n + g.size * g.duplicates.length, 0);
    const lines = groups.slice(0, 12).map((g, i) => `#${i + 1} 相同文件 ${g.files.length} 份 · 每份 ${fmtBytes(g.size)} · 可释放 ${fmtBytes(g.size * g.duplicates.length)}\n  保留：${g.keep.path}\n` + g.duplicates.map((d) => `  重复：${d.path}`).join('\n'));
    return `【${preview ? '重复文件预览' : '重复文件扫描'}】共 ${groups.length} 组、${totalDup} 个多余副本，可释放约 ${fmtBytes(reclaim)}\n` + lines.join('\n') + (groups.length > 12 ? '\n… 其余组请用 dup_scan 查看数量' : '') + (preview ? '\n\n确认删除请调用 dup_clean({ confirm:true })。' : '');
  };

  // ══════════════ 6 临时文件分享 ══════════════
  const shareRoots = () => [cfg.workspace, cfg.downloads, cfg.exportsDir, cfg.botDataDir];
  let shareServer = null;
  let shareStarting = null;
  const resolveShareRequest = (token, { headOnly = false } = {}) => {
    const d = loadShares();
    const s = d.shares.find((x) => x.token === token);
    if (!s) return { ok: false, status: 404, error: 'not_found' };
    const now = Date.now();
    if (Number(s.expiresAt || 0) <= now) return { ok: false, status: 410, error: 'expired' };
    if (Number(s.downloads || 0) >= Number(s.maxDownloads || 1)) return { ok: false, status: 410, error: 'download_limit_reached' };
    if (!existsSync(s.path) || !statSync(s.path).isFile()) return { ok: false, status: 404, error: 'file_missing' };
    if (!headOnly) {
      s.downloads = Number(s.downloads || 0) + 1;
      s.lastDownloadAt = now;
      saveShares(d);
    }
    return { ok: true, filePath: s.path, filename: s.name || basename(s.path), title: s.title || '' };
  };
  const ensureShareServer = async () => {
    if (!isGroupEnabled('servers')) {
      return { listening: false, host: cfg.share.host, port: cfg.share.port, error: '本地服务端口组件已停用', urls: [] };
    }
    if (!shareServer) {
      shareServer = createShareServer({ host: cfg.share.host, port: cfg.share.port, resolve: resolveShareRequest, logger });
    }
    if (shareServer.listening) return shareServer.status();
    if (!shareStarting) {
      shareStarting = shareService.activate().then(() => shareServer?.status?.() ?? { listening: false, error: 'share service unavailable' }).finally(() => { shareStarting = null; });
    }
    return shareStarting;
  };

  // ══════════════ 定时 tick ══════════════
  let disposed = false;
  async function tickOnce(now = new Date()) {
    if (disposed) return;
    const ts = now.getTime();
    const today = dayKeyOf(now);
    const hhmm = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
    const quiet = isQuietNow();
    const defaultTarget = targetTo('', state.lastTarget);
    let dirty = false;

    // 番茄钟结束/休息结束
    if (state.focus && Number(state.focus.endsAt || 0) <= ts) {
      const f = state.focus;
      if (f.phase === 'focus') {
        const record = { id: f.id, label: f.label || '专注', minutes: f.minutes, focusedSeconds: f.minutes * 60, startedAt: f.startedAt, endedAt: f.endsAt || ts, completed: true, scope: f.scope || '' };
        state.focusHistory.push(record);
        state.focusHistory = state.focusHistory.slice(-500);
        dirty = true;
        void sendTo(targetTo(f.target, defaultTarget), `🍅 专注完成！「${record.label}」${record.minutes} 分钟已到。${f.breakMinutes > 0 ? `休息 ${f.breakMinutes} 分钟吧，到点会再提醒你。` : '辛苦了，起身活动一下。'}`);
        if (f.breakMinutes > 0) { f.phase = 'break'; f.endsAt = ts + f.breakMinutes * 60000; }
        else state.focus = null;
      } else {
        const label = f.label || '专注';
        state.focus = null;
        dirty = true;
        void sendTo(targetTo(f.target, defaultTarget), `☕ 休息结束，准备开始下一轮专注吧（上一轮：${label}）。`);
      }
    }

    // 闪卡每日到期提醒
    if (featureOn('flashcards') && cfg.flashcards.remind !== false && cfg.flashcards.reviewTime === hhmm && !state.markers[`fc:${today}`]) {
      state.markers[`fc:${today}`] = ts; dirty = true;
      if (!quiet) {
        const due = flashcardDueCount(ts);
        const target = targetTo(cfg.flashcards.target, defaultTarget);
        if (due > 0 && target) {
          const cards = loadFlashcards().cards.filter((c) => Number(c.due || 0) <= ts).slice(0, 3);
          void sendTo(target, `🃏 记忆闪卡：今天有 ${due} 张到期\n` + cards.map((c, i) => `${i + 1}. ${clip(c.front, 40)}`).join('\n') + '\n发送「复习闪卡」或让我出题即可。');
        }
      }
    }

    // 倒数日每日摘要
    if (featureOn('countdown') && cfg.countdown.briefTime === hhmm && !state.markers[`cd:${today}`]) {
      state.markers[`cd:${today}`] = ts; dirty = true;
      if (!quiet) {
        const rows = countdownListRows(now).filter((r) => r.daysLeft >= 0 && r.daysLeft <= Math.max(0, Number(r.remindDays ?? cfg.countdown.remindDays) || 0));
        const target = targetTo(cfg.countdown.target, defaultTarget);
        if (rows.length && target) void sendTo(target, '⏳ 倒数日提醒\n' + rows.map(countdownLine).join('\n'));
      }
    }

    // 自动备份
    if (backupOn() && cfg.backup.auto === true) {
      const interval = cfg.backup.intervalHours * 3600000;
      if (!state.lastBackupAt || ts - state.lastBackupAt >= interval) {
        try {
          const r = createBackup({ now, updateLastAt: true });
          dirty = true;
          const target = targetTo(cfg.backup.target, defaultTarget);
          if (target) void sendTo(target, `💾 自动备份完成：${r.name}（${r.files} 个文件，${fmtBytes(r.size)}）${r.skippedFiles ? `，超限跳过 ${r.skippedFiles} 个文件` : ''}`);
        } catch (err) {
          state.lastBackupAt = ts; dirty = true;
          logger.warn?.(`${TAG} 自动备份失败: ${err instanceof Error ? err.message : err}`);
        }
      }
    }

    // 清理过期分享记录（不删除原文件）
    const sd = loadShares();
    const before = sd.shares.length;
    sd.shares = sd.shares.filter((s) => Number(s.expiresAt || 0) > ts && Number(s.downloads || 0) < Number(s.maxDownloads || 1));
    if (sd.shares.length !== before) saveShares(sd);

    if (dirty) persist();
  }
  const timer = createManagedInterval('tasks', () => { void tickOnce(new Date()).catch((err) => logger.warn?.(`${TAG} tick: ${err instanceof Error ? err.message : err}`)); }, cfg.tickSeconds * 1000, { label: 'life' });
  const shareService = createManagedService('servers', {
    label: 'life/share',
    start: async () => { if (!shareServer) shareServer = createShareServer({ host: cfg.share.host, port: cfg.share.port, resolve: resolveShareRequest, logger }); await shareServer.start(); },
    stop: async () => { await shareServer?.close?.(); },
  });
  if (cfg.enabled !== false && cfg.share.enabled !== false) void shareService.activate();
  if (typeof ctx.effect === 'function') {
    try { ctx.effect(() => () => { disposed = true; stopManagedTimer(timer); void shareService.deactivate(); }, 'im-qqbot.extras.life'); } catch { /* ignore */ }
  }

  // ══════════════ 工具注册 ══════════════
  // 1 番茄专注
  register({
    name: T('focus_start'), description: 'Start a Pomodoro/focus timer for this QQ conversation. Default 25 minutes; sends a QQ reminder when focus ends and when break ends.',
    parameters: { type: 'object', properties: { minutes: { type: 'integer', minimum: 1, maximum: 240 }, label: { type: 'string' }, break_minutes: { type: 'integer', minimum: 0, maximum: 120 }, target: { type: 'string', description: '可选：c2c:OpenID 或 group:群OpenID' } }, additionalProperties: false }, output: out,
    async execute(args, exec) {
      if (!featureOn('focus')) throw new Error('番茄专注未启用');
      const now = Date.now();
      if (state.focus) {
        const f = state.focus;
        if (f.phase === 'break') return { text: `正在休息中（约 ${Math.max(1, Math.ceil((f.endsAt - now) / 60000))} 分钟后结束），可以先结束休息再开始新的专注。当前：${focusStatusText()}` };
        return { text: `已有一个专注进行中：${focusStatusText()} 如需重新开始请先 focus_stop。` };
      }
      const minutes = clampInt(args?.minutes, 1, 240, cfg.focus.defaultMinutes);
      const breakMinutes = args?.break_minutes !== undefined ? clampInt(args.break_minutes, 0, 120, cfg.focus.breakMinutes) : cfg.focus.breakMinutes;
      const target = targetTo(args?.target, targetOfExec(exec) ?? state.lastTarget);
      const label = clip(args?.label || '专注', 40) || '专注';
      state.focus = { id: `fo_${randomUUID().slice(0, 8)}`, phase: 'focus', label, minutes, breakMinutes, startedAt: now, endsAt: now + minutes * 60000, target, scope: scopeKeyOf(target) };
      persist();
      return { text: `🍅 开始专注：${label}，${minutes} 分钟后提醒你${breakMinutes > 0 ? `（之后休息 ${breakMinutes} 分钟）` : ''}。${focusStatusText()}` };
    }
  });
  register({
    name: T('focus_status'), description: 'Show current Pomodoro/focus timer status and today\'s focus totals.',
    parameters: { type: 'object', properties: {}, additionalProperties: false }, output: out,
    async execute() { return { text: focusStatusText() }; }
  });
  register({
    name: T('focus_stop'), description: 'Stop the current focus or break timer. By default an unfinished focus is recorded as stopped early; cancel=true discards it.',
    parameters: { type: 'object', properties: { cancel: { type: 'boolean' } }, additionalProperties: false }, output: out,
    async execute(args) {
      if (!featureOn('focus')) throw new Error('番茄专注未启用');
      const f = state.focus;
      if (!f) return { text: '当前没有进行中的番茄钟。' };
      const now = Date.now();
      state.focus = null;
      if (f.phase === 'break') { persist(); return { text: '☕ 已结束休息。' }; }
      if (args?.cancel === true) { persist(); return { text: `已取消专注「${f.label}」。` }; }
      const elapsed = Math.max(0, Math.min(f.minutes * 60, Math.round((now - f.startedAt) / 1000)));
      const rec = { id: f.id, label: f.label, minutes: Math.round(elapsed / 60), focusedSeconds: elapsed, startedAt: f.startedAt, endedAt: now, completed: false, scope: f.scope || '' };
      state.focusHistory.push(rec);
      state.focusHistory = state.focusHistory.slice(-500);
      persist();
      return { text: `已结束专注「${f.label}」，本次专注 ${Math.round(elapsed / 60)} 分钟（未满 ${f.minutes} 分钟，已记录）。` };
    }
  });
  register({
    name: T('focus_stats'), description: 'Show focus/Pomodoro statistics for the last N days (default 7).',
    parameters: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 90 } }, additionalProperties: false }, output: out,
    async execute(args) {
      const days = clampInt(args?.days, 1, 90, 7);
      const from = startOfDay(new Date()).getTime() - (days - 1) * 86400000;
      const rows = state.focusHistory.filter((r) => Number(r.startedAt || 0) >= from);
      const totalSec = rows.reduce((n, r) => n + Math.max(0, Number(r.focusedSeconds ?? (Number(r.minutes || 0) * 60)) || 0), 0);
      const completed = rows.filter((r) => r.completed).length;
      if (!rows.length) return { text: `最近 ${days} 天还没有专注记录。用 focus_start 开始一个番茄钟吧。` };
      const byDay = {};
      for (const r of rows) {
        const k = dayKeyOf(new Date(r.startedAt || r.endedAt || 0));
        byDay[k] = (byDay[k] || 0) + Math.max(0, Number(r.focusedSeconds ?? (Number(r.minutes || 0) * 60)) || 0);
      }
      const lines = Object.entries(byDay).sort((a, b) => a[0].localeCompare(b[0])).slice(-days).map(([k, sec]) => `· ${k}：${Math.round(sec / 60)} 分钟`);
      return { text: `【专注统计 · 最近 ${days} 天】共 ${rows.length} 次（完成 ${completed} 次），合计 ${Math.round(totalSec / 60)} 分钟\n` + lines.join('\n') };
    }
  });

  // 2 闪卡
  register({
    name: T('flashcard_add'), description: 'Add flashcards (front/back Q&A cards) to the bot\'s general memory deck. Use items lines "front|back" to add many at once, or front+back for one card.',
    parameters: { type: 'object', properties: { front: { type: 'string' }, back: { type: 'string' }, items: { type: 'string', description: '多行：正面|背面 或 正面=背面' }, tags: { type: 'string' }, tag: { type: 'string' } }, additionalProperties: false }, output: out,
    async execute(args) {
      if (!featureOn('flashcards')) throw new Error('记忆闪卡未启用');
      const pairs = [];
      if (args?.items) {
        for (const line of String(args.items).split(/\r?\n/)) {
          const t = line.trim(); if (!t) continue;
          let i = t.indexOf('|'); if (i <= 0) i = t.indexOf('=');
          if (i <= 0) continue;
          const f = t.slice(0, i).trim(), b = t.slice(i + 1).trim();
          if (f && b) pairs.push({ front: f, back: b });
        }
      }
      if (args?.front && args?.back) pairs.push({ front: String(args.front).trim(), back: String(args.back).trim() });
      if (!pairs.length) throw new Error('请提供 front/back，或 items（每行「正面|背面」）');
      const d = loadFlashcards();
      const tags = normalizeTags(args?.tags ?? args?.tag ?? '');
      const now = Date.now();
      let added = 0, skipped = 0;
      for (const p of pairs) {
        if (!p.front || !p.back) { skipped += 1; continue; }
        if (d.cards.length >= 5000) throw new Error('闪卡数量已达上限 5000 张，请先删除旧卡');
        if (d.cards.some((c) => c.front === p.front && c.back === p.back)) { skipped += 1; continue; }
        d.cards.push({ id: `fc_${randomUUID().slice(0, 8)}`, front: p.front.slice(0, 1000), back: p.back.slice(0, 2000), tags, box: 0, due: now, createdAt: now, correct: 0, wrong: 0 });
        added += 1;
      }
      if (added) saveFlashcards(d);
      return { text: `已添加 ${added} 张闪卡${skipped ? `，跳过重复/无效 ${skipped} 条` : ''}；当前共 ${d.cards.length} 张，待复习 ${d.cards.filter((c) => Number(c.due || 0) <= now).length} 张。${tags.length ? `标签：${tags.join('、')}` : ''}` };
    }
  });
  register({
    name: T('flashcard_list'), description: 'List flashcards with id, box level, due date and front/back. Filter by tag or due_only=true.',
    parameters: { type: 'object', properties: { tag: { type: 'string' }, due_only: { type: 'boolean' }, limit: { type: 'integer', minimum: 1, maximum: 50 } }, additionalProperties: false }, output: out,
    async execute(args) {
      const now = Date.now();
      const tagL = String(args?.tag || '').trim().toLowerCase();
      const limit = clampInt(args?.limit, 1, 50, 20);
      const cards = loadFlashcards().cards.filter((c) => !tagL || (c.tags || []).some((t) => String(t).toLowerCase() === tagL))
        .filter((c) => args?.due_only !== true || Number(c.due || 0) <= now)
        .sort((a, b) => (Number(a.due || 0) - Number(b.due || 0)) || (Number(a.createdAt || 0) - Number(b.createdAt || 0)));
      if (!cards.length) return { text: '没有符合条件的闪卡。用 flashcard_add 添加，或去掉筛选条件再看看。' };
      return { text: `共 ${cards.length} 张闪卡（显示前 ${Math.min(limit, cards.length)} 张）：\n` + cards.slice(0, limit).map((c) => `· ${c.id}｜盒 ${c.box}/6｜到期 ${fmtTime(c.due)}${(c.tags || []).length ? `｜#${c.tags.join(' #')}` : ''}\n  问：${clip(c.front, 60)}\n  答：${clip(c.back, 80)}`).join('\n') };
    }
  });
  register({
    name: T('flashcard_quiz'), description: 'Pick due flashcards for quizzing. Returns numbered questions and (by default) the answer key; then grade with flashcard_grade.',
    parameters: { type: 'object', properties: { count: { type: 'integer', minimum: 1, maximum: 30 }, tag: { type: 'string' }, due_only: { type: 'boolean' }, with_answers: { type: 'boolean' } }, additionalProperties: false }, output: out,
    async execute(args) {
      if (!featureOn('flashcards')) throw new Error('记忆闪卡未启用');
      const cards = flashcardSelect(args);
      if (!cards.length) return { text: args?.due_only === false ? '闪卡本还是空的，先用 flashcard_add 添加卡片吧。' : '今天没有到期的闪卡了，明天再来复习吧 🎉（也可以传 due_only:false 随机抽卡）。' };
      return { text: `【闪卡抽题】共 ${cards.length} 题（请先只发给用户题目，用户作答后再批改；已掌握调用 flashcard_grade remembered:true，没记住填 false）\n` + cards.map((c, i) => `${i + 1}. [${c.id}] ${c.front}`).join('\n') + (args?.with_answers === false ? '\n（答案已隐藏，需要时再调用 flashcard_quiz 带 with_answers:true）' : '\n\n答案（批改用，不要提前发给用户）：\n' + cards.map((c, i) => `${i + 1}. ${c.back}`).join('\n')) };
    }
  });
  register({
    name: T('flashcard_grade'), description: 'Grade one or more flashcards: remembered=true advances box and next review interval; false resets box and retries in 10 minutes. Pass grades array or id+remembered.',
    parameters: { type: 'object', properties: { id: { type: 'string' }, remembered: { type: 'boolean' }, grades: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, remembered: { type: 'boolean' } }, required: ['id', 'remembered'], additionalProperties: false } } }, additionalProperties: false }, output: out,
    async execute(args) {
      if (!featureOn('flashcards')) throw new Error('记忆闪卡未启用');
      const list = Array.isArray(args?.grades) && args.grades.length ? args.grades : (args?.id ? [{ id: args.id, remembered: args.remembered === true }] : []);
      if (!list.length) throw new Error('请提供 id + remembered，或 grades 数组');
      const d = loadFlashcards(); const now = Date.now(); const today = dayKeyOf();
      const rev = state.fcReviews[today] || { reviewed: 0, correct: 0 };
      const lines = [];
      let n = 0;
      for (const g of list) {
        const card = d.cards.find((c) => c.id === g.id);
        if (!card) { lines.push(`· ${g.id}：未找到`); continue; }
        const ok = g.remembered === true;
        const next = flashcardNextDue(card.box, ok, now);
        card.box = next.box; card.due = next.due; card.lastReviewedAt = now;
        if (ok) card.correct = (card.correct || 0) + 1; else card.wrong = (card.wrong || 0) + 1;
        rev.reviewed += 1; if (ok) rev.correct += 1; n += 1;
        lines.push(`· ${g.id}「${clip(card.front, 24)}」${ok ? '✅ 记住了' : '❌ 没记住'} → 盒 ${card.box}/6，下次 ${fmtTime(card.due)}`);
      }
      saveFlashcards(d);
      state.fcReviews[today] = rev;
      // keep only last 60 days of review stats
      const keys = Object.keys(state.fcReviews).sort();
      if (keys.length > 60) for (const k of keys.slice(0, keys.length - 60)) delete state.fcReviews[k];
      persist();
      return { text: `已批改 ${n} 张闪卡：\n` + lines.join('\n') };
    }
  });
  register({
    name: T('flashcard_remove'), description: 'Remove flashcards by id, or remove all cards with a given tag.',
    parameters: { type: 'object', properties: { id: { type: 'string' }, tag: { type: 'string' } }, additionalProperties: false }, output: out,
    async execute(args) {
      const d = loadFlashcards(); const before = d.cards.length;
      if (args?.id) d.cards = d.cards.filter((c) => c.id !== String(args.id));
      else if (args?.tag) { const t = String(args.tag).toLowerCase(); d.cards = d.cards.filter((c) => !(c.tags || []).some((x) => String(x).toLowerCase() === t)); }
      else throw new Error('请提供 id 或 tag');
      const removed = before - d.cards.length;
      if (removed) saveFlashcards(d);
      return { text: removed ? `已删除 ${removed} 张闪卡，剩余 ${d.cards.length} 张。` : '没有找到匹配的闪卡。' };
    }
  });
  register({
    name: T('flashcard_stats'), description: 'Show flashcard deck statistics: total, due today, box distribution, tags and today\'s review accuracy.',
    parameters: { type: 'object', properties: {}, additionalProperties: false }, output: out,
    async execute() {
      const d = loadFlashcards(); const now = Date.now();
      if (!d.cards.length) return { text: '闪卡本还是空的，用 flashcard_add 添加第一张卡片吧。' };
      const due = d.cards.filter((c) => Number(c.due || 0) <= now).length;
      const boxes = Array.from({ length: 7 }, (_, i) => d.cards.filter((c) => Number(c.box || 0) === i).length);
      const tags = {};
      for (const c of d.cards) for (const t of c.tags || []) tags[t] = (tags[t] || 0) + 1;
      const rev = state.fcReviews[dayKeyOf()] || { reviewed: 0, correct: 0 };
      const rate = rev.reviewed ? Math.round(rev.correct / rev.reviewed * 100) : 0;
      return { text: `【闪卡统计】共 ${d.cards.length} 张，今日到期 ${due} 张\n盒子分布（0=新卡/错题 → 6=最熟）：${boxes.map((n, i) => `${i}:${n}`).join(' ')}\n今日复习 ${rev.reviewed} 张，记住 ${rev.correct} 张（正确率 ${rate}%）\n` + (Object.keys(tags).length ? '标签：' + Object.entries(tags).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k}(${v})`).join('、') : '还没有标签') };
    }
  });

  // 3 倒数日
  register({
    name: T('countdown_add'), description: 'Add a countdown / anniversary item. date accepts YYYY-MM-DD or MM-DD (no year = yearly repeating, e.g. birthday). remind_days controls how many days before to include in daily reminders.',
    parameters: { type: 'object', properties: { title: { type: 'string' }, date: { type: 'string' }, yearly: { type: 'boolean' }, remind_days: { type: 'integer', minimum: 0, maximum: 365 }, note: { type: 'string' } }, required: ['title', 'date'], additionalProperties: false }, output: out,
    async execute(args) {
      if (!featureOn('countdown')) throw new Error('倒数日未启用');
      const title = String(args?.title ?? '').trim();
      if (!title) throw new Error('title 不能为空');
      const norm = normalizeCountdownDate(args?.date);
      if (!norm) throw new Error('日期格式不对，请用 YYYY-MM-DD 或 MM-DD（例如 2027-06-07 或 12-25）');
      const yearly = args?.yearly !== undefined ? args.yearly === true : norm.startsWith('--');
      const calc = computeCountdown(norm, yearly, new Date());
      if (!calc) throw new Error('日期无效，请检查月份和天数');
      if (!yearly && calc.past) throw new Error('该日期已经过去；如果是纪念日，请设置 yearly:true');
      const d = loadCountdown();
      const dup = d.items.find((x) => x.title === title && x.date === norm && x.yearly === yearly);
      if (dup) return { text: `已经在倒数日里了：${countdownLine({ ...dup, ...calc, remindDays: dup.remindDays ?? cfg.countdown.remindDays })}` };
      const item = { id: `cd_${randomUUID().slice(0, 8)}`, title: title.slice(0, 80), date: norm, yearly, remindDays: args?.remind_days !== undefined ? clampInt(args.remind_days, 0, 365, cfg.countdown.remindDays) : cfg.countdown.remindDays, note: clip(args?.note || '', 200), createdAt: Date.now() };
      d.items.push(item);
      saveCountdown(d);
      return { text: `已添加倒数日：${countdownLine({ ...item, ...calc })}\n每日 ${cfg.countdown.briefTime} 会在提前 ${item.remindDays} 天范围内提醒（安静时段跳过）。` };
    }
  });
  register({
    name: T('countdown_list'), description: 'List all countdown / anniversary items sorted by days left.',
    parameters: { type: 'object', properties: {}, additionalProperties: false }, output: out,
    async execute() {
      const rows = countdownListRows();
      if (!rows.length) return { text: '还没有倒数日。用 countdown_add 添加考试、生日或截止日期吧。' };
      return { text: `【倒数日】共 ${rows.length} 项：\n` + rows.map((r) => `· ${countdownLine(r)}（${r.id}）`).join('\n') };
    }
  });
  register({
    name: T('countdown_remove'), description: 'Remove a countdown item by id or title.',
    parameters: { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' } }, additionalProperties: false }, output: out,
    async execute(args) {
      const d = loadCountdown(); const before = d.items.length;
      if (args?.id) d.items = d.items.filter((x) => x.id !== String(args.id));
      else if (args?.title) { const t = String(args.title).trim().toLowerCase(); d.items = d.items.filter((x) => x.title.toLowerCase() !== t); }
      else throw new Error('请提供 id 或 title');
      const removed = before - d.items.length;
      if (removed) saveCountdown(d);
      return { text: removed ? `已删除 ${removed} 项倒数日，剩余 ${d.items.length} 项。` : '没有找到匹配的倒数日。' };
    }
  });

  // 4 备份
  register({
    name: T('backup_create'), description: 'Admin-only: create a ZIP backup of this bot\'s data directory (memory, stickers, knowledge, module data, etc.). include_media controls whether big media dirs such as tts/qqface are included.',
    parameters: { type: 'object', properties: { include_media: { type: 'boolean' }, label: { type: 'string' } }, additionalProperties: false }, output: out,
    async execute(args, exec) {
      requireAdminExec(exec, 'backup_create');
      if (!backupOn()) throw new Error('备份功能未启用');
      const r = createBackup({ includeMedia: args?.include_media === true, label: args?.label });
      return { text: `💾 备份完成：${r.name}\n包含 ${r.files} 个文件，压缩包 ${fmtBytes(r.size)}（原始 ${fmtBytes(r.bytes)}）${r.skippedFiles ? `；超限/超大小跳过 ${r.skippedFiles} 个文件（${fmtBytes(r.skippedBytes)}）` : ''}\n保存位置：${r.path}` };
    }
  });
  register({
    name: T('backup_list'), description: 'List available ZIP backups with size and time.',
    parameters: { type: 'object', properties: {}, additionalProperties: false }, output: out,
    async execute() {
      const files = backupFiles();
      if (!files.length) return { text: '还没有备份。用 backup_create 创建第一份备份吧。' };
      return { text: `共有 ${files.length} 份备份（最多保留 ${cfg.backup.keep} 份）：\n` + files.map((f) => `· ${f.name}｜${fmtBytes(f.size)}｜${fmtTime(f.mtimeMs)}`).join('\n') };
    }
  });
  register({
    name: T('backup_restore'), description: 'Admin-only: restore a backup ZIP (merge overwrite) into this bot\'s data directory. Requires confirm=true; a pre-restore snapshot is created automatically. Restart/reload the plugin to apply in-memory state.',
    parameters: { type: 'object', properties: { name: { type: 'string' }, confirm: { type: 'boolean' } }, required: ['name'], additionalProperties: false }, output: out,
    async execute(args, exec) {
      requireAdminExec(exec, 'backup_restore');
      if (!backupOn()) throw new Error('备份功能未启用');
      const name = basename(String(args?.name ?? '').trim());
      if (!name || !name.toLowerCase().endsWith('.zip')) throw new Error('name 必须是备份文件名（.zip）');
      const path = join(backupsDir, name);
      if (!existsSync(path)) throw new Error(`没有找到备份：${name}`);
      if (args?.confirm !== true) {
        const entries = readZip(readFileSync(path));
        return { text: `恢复预览：${name} 包含 ${entries.length} 个条目。确认覆盖恢复到本机器人数据目录，请调用 backup_restore({ name:"${name}", confirm:true })。恢复前会自动再创建一份当前数据快照。` };
      }
      let pre = null;
      try { pre = createBackup({ includeMedia: true, label: 'pre-restore', prune: false, updateLastAt: false }); } catch (err) { logger.warn?.(`${TAG} 恢复前快照失败: ${err instanceof Error ? err.message : err}`); }
      const entries = readZip(readFileSync(path));
      const root = cfg.botDataDir;
      let restored = 0, skipped = 0, bytes = 0;
      for (const e of entries) {
        let rel;
        try { rel = normalizeZipEntryName(e.name); } catch { skipped += 1; continue; }
        if (rel === 'backup-meta.json' || rel === 'life/backups' || rel.startsWith('life/backups/')) { skipped += 1; continue; }
        const target = resolve(join(root, rel));
        if (!isInside(root, target)) { skipped += 1; continue; }
        mkdirSync(join(target, '..'), { recursive: true });
        writeFileSync(target, e.data);
        restored += 1; bytes += e.data.length;
      }
      return { text: `♻️ 恢复完成：从 ${name} 写回 ${restored} 个文件（${fmtBytes(bytes)}），跳过 ${skipped} 个。${pre ? `恢复前快照：${pre.name}。` : ''}\n已合并覆盖到数据目录（不删除备份中不存在的现有文件）；部分模块的内存状态需重载/重启插件后生效。` };
    }
  });
  register({
    name: T('backup_prune'), description: 'Admin-only: delete old backups beyond the given keep count.',
    parameters: { type: 'object', properties: { keep: { type: 'integer', minimum: 1, maximum: 50 } }, additionalProperties: false }, output: out,
    async execute(args, exec) {
      requireAdminExec(exec, 'backup_prune');
      const keep = clampInt(args?.keep, 1, 50, cfg.backup.keep);
      const r = pruneBackups(keep);
      return { text: r.removed.length ? `已清理 ${r.removed.length} 份旧备份，保留 ${r.kept} 份：${r.removed.join('、')}` : `没有超出保留数量的旧备份（当前保留 ${r.kept} 份）。` };
    }
  });

  // 5 重复文件
  register({
    name: T('dup_scan'), description: 'Scan cleanable directories (downloads / exports / tts) for duplicate files by SHA-256 and report reclaimable space.',
    parameters: { type: 'object', properties: { min_kb: { type: 'integer', minimum: 0, maximum: 100000 } }, additionalProperties: false }, output: out,
    async execute(args) {
      const groups = await scanDup(args);
      return { text: dupText(groups, false) };
    }
  });
  register({
    name: T('dup_clean'), description: 'Delete duplicate copies (keeps oldest file per group). Dry-run requires confirm=false/omitted; pass confirm:true to actually delete. Only touches downloads/exports/tts.',
    parameters: { type: 'object', properties: { confirm: { type: 'boolean' }, min_kb: { type: 'integer', minimum: 0, maximum: 100000 } }, additionalProperties: false }, output: out,
    async execute(args, exec) {
      requireAdminExec(exec, 'dup_clean');
      const groups = await scanDup(args);
      if (!groups.length) return { text: '没有发现重复文件，无需清理。' };
      if (args?.confirm !== true) return { text: dupText(groups, true) };
      const roots = dedupeRoots();
      let deleted = 0, bytes = 0, failed = 0;
      for (const g of groups) {
        for (const f of g.duplicates) {
          const abs = resolve(f.path);
          if (!roots.some((r) => isInside(r, abs))) { failed += 1; continue; }
          try { unlinkSync(abs); deleted += 1; bytes += f.size; } catch { failed += 1; }
        }
      }
      return { text: `🧹 重复文件清理完成：删除 ${deleted} 个副本，释放 ${fmtBytes(bytes)}${failed ? `，跳过/失败 ${failed} 个（可能不在可清理目录）` : ''}。` };
    }
  });

  // 6 临时文件分享
  register({
    name: T('share_create'), description: 'Admin-only: create a time-limited download link for a file under workspace/downloads/exports/bot data. Returns localhost and LAN URLs when listening on 0.0.0.0.',
    parameters: { type: 'object', properties: { path: { type: 'string' }, title: { type: 'string' }, expires_minutes: { type: 'integer', minimum: 1, maximum: 10080 }, max_downloads: { type: 'integer', minimum: 1, maximum: 100 } }, required: ['path'], additionalProperties: false }, output: out,
    async execute(args, exec) {
      requireAdminExec(exec, 'share_create');
      if (!featureOn('share')) throw new Error('临时文件分享未启用');
      const abs = resolveInsideRoots(args?.path, shareRoots());
      if (!existsSync(abs) || !statSync(abs).isFile()) throw new Error(`文件不存在：${args?.path}`);
      const maxMin = cfg.share.maxExpireHours * 60;
      const expiresMin = clampInt(args?.expires_minutes, 1, maxMin, Math.min(60, maxMin));
      const maxDl = clampInt(args?.max_downloads, 1, cfg.share.maxDownloads, Math.min(3, cfg.share.maxDownloads));
      const status = await ensureShareServer();
      if (!status.listening) throw new Error(`临时文件站未监听（${status.error || '端口被占用或已关闭'}）；请检查端口 ${cfg.share.port} 或改端口后重试`);
      const st = statSync(abs);
      const token = randomBytes(12).toString('hex');
      const d = loadShares();
      const now = Date.now();
      const item = { token, name: basename(abs), path: abs, title: clip(args?.title || '', 80), size: st.size, createdAt: now, expiresAt: now + expiresMin * 60000, maxDownloads: maxDl, downloads: 0 };
      d.shares.push(item);
      saveShares(d);
      const urls = shareHosts(cfg.share.host).map((h) => shareUrl(h, status.port, token, item.name));
      return { text: `🔗 分享链接已生成（${expiresMin} 分钟内有效，最多下载 ${maxDl} 次，文件 ${fmtBytes(st.size)}）：\n${urls.map((u) => `· ${u}`).join('\n')}\n令牌：${token}\n到期：${fmtTime(item.expiresAt)}。可在 share_list 查看，share_revoke 撤销。` };
    }
  });
  register({
    name: T('share_list'), description: 'Admin-only: list active temporary file share links.',
    parameters: { type: 'object', properties: {}, additionalProperties: false }, output: out,
    async execute(args, exec) {
      requireAdminExec(exec, 'share_list');
      const now = Date.now();
      const list = loadShares().shares.filter((s) => Number(s.expiresAt || 0) > now && Number(s.downloads || 0) < Number(s.maxDownloads || 1));
      if (!list.length) return { text: '当前没有有效的临时分享链接。' };
      const port = shareServer?.port || cfg.share.port;
      return { text: `有效分享 ${list.length} 条：\n` + list.map((s) => `· ${s.name}${s.title ? `（${s.title}）` : ''}｜下载 ${s.downloads}/${s.maxDownloads}｜到期 ${fmtTime(s.expiresAt)}\n  ${shareUrl(shareHosts(cfg.share.host)[0], port, s.token, s.name)}`).join('\n') };
    }
  });
  register({
    name: T('share_revoke'), description: 'Admin-only: revoke a temporary share link by token.',
    parameters: { type: 'object', properties: { token: { type: 'string' } }, required: ['token'], additionalProperties: false }, output: out,
    async execute(args, exec) {
      requireAdminExec(exec, 'share_revoke');
      const token = String(args?.token ?? '').trim();
      if (!token) throw new Error('token 不能为空');
      const d = loadShares(); const before = d.shares.length;
      d.shares = d.shares.filter((s) => s.token !== token);
      if (d.shares.length === before) throw new Error(`没有找到分享令牌 ${token}`);
      saveShares(d);
      return { text: `已撤销分享链接（${token}），原链接立即失效。` };
    }
  });

  register({
    name: T('life_help'), description: 'List all features and tools of the 效率与记忆 (life) module.',
    parameters: { type: 'object', properties: {}, additionalProperties: false }, output: out,
    async execute() {
      return { text: `效率与记忆工具一览：\n· 番茄专注：focus_start / focus_status / focus_stop / focus_stats\n· 记忆闪卡：flashcard_add / flashcard_list / flashcard_quiz / flashcard_grade / flashcard_remove / flashcard_stats\n· 倒数日：countdown_add / countdown_list / countdown_remove\n· 备份与恢复：backup_create / backup_list / backup_restore / backup_prune\n· 重复文件：dup_scan / dup_clean（默认预览）\n· 临时文件分享：share_create / share_list / share_revoke（HTTP ${cfg.share.host}:${cfg.share.port}）` };
    }
  });

  logger.info?.(`${TAG} 工具已注册（番茄专注/记忆闪卡/倒数日/备份恢复/重复文件/临时文件分享）`);
  return {
    tickOnce,
    recordInbound,
    get settings() { return cfg; },
    get shareServer() { return shareServer; },
    dispose() { disposed = true; stopManagedTimer(timer); void shareService.deactivate(); }
  };
}

export default { name, inject, apply, resolveSettings };
