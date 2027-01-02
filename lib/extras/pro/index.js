import { createManagedInterval, stopManagedTimer, createManagedService } from '../../process/supervisor.js';
/**
 * pro — 实用增强与远程控制（v0.38.0）：
 *  1) 课表/日历订阅提醒（v0.55.0 多方案网格课程表：自定义上课日/节数/时间点 + 旧版简易课表文本 + ICS 导入 + 课前提醒 + 课表查询工具）
 *  2) 学习助手（错题本 + 艾宾浩斯复习 + 听写 / 古诗文抽背）
 *  3) 安静时段 / 免打扰（非管理员消息静默、冷场冒泡与定时提醒跳过）
 *  4) 存储与缓存清理中心（按目录统计、预览、按保留天数清理）
 *  5) 消息收藏夹 / 稍后处理（引用消息收藏、标签、搜索、Markdown 导出）
 *  6) 文件收集箱 / 作业提交箱（收集任务、去重归档、未交名单、打包 ZIP）
 *  7) 模型故障自动兜底 + 预算熔断（辅助 AI 调用故障切换 + 用量预算超限拦截）
 *  8) 群习惯打卡 / 连续天数统计（关键词打卡、排行榜、补卡）
 *  9) 安卓 App 远程控制桥（HTTP/JSON + 配对码 + Bearer 令牌 + 审计 + opt-in shell/写文件）
 * 数据目录：<dir>/state.json、calendar.json、study.json、bookmarks.json、collect.json、habits.json、audit.jsonl
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve, dirname, extname, basename, relative, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { spawn } from '../../process/child-processes.js';
import { readJson, writeJson, textOutput, parseTargetString, completeText } from '../common.js';
import { dayKey, parseHHMM, inQuietWindow, isoWeekday, parseTimetableItems, eventsOnDate, parseICS, nextReviewAt, fmtTime, addDays, pad2, minutesOf, parseDateKey, REVIEW_INTERVALS } from './time.js';
import { ttNormalizeTimetables, ttResolveActive, ttSchemeEvents } from './timetable.js';
import { createRemoteBridge, newPairCode, commandPolicy } from './remote.js';
import { resolveDataLocation, probeWritableDir, probeCloudRoot, syncDirMirror } from '../../shared/data-location.js';
import { syncStorageDriveToCloud, getEffectiveStorageProvider, readStorageSkillState } from './storage-skills.js';

export const name = 'qqbot-pro';
export const inject = ['tools'];
const TAG = '[qqbot-pro]';

function parseQuietGroups(raw) {
  const out = [];
  for (const line of String(raw ?? '').split(/\r?\n/)) {
    const s = line.trim(); if (!s || s.startsWith('#')) continue;
    const p = s.split('|').map((x) => x.trim());
    if (p.length < 3) continue;
    const start = parseHHMM(p[1], ''), end = parseHHMM(p[2], '');
    if (!start || !end) continue;
    const t = p[0].replace(/^(group|c2c):/i, '');
    out.push({ scope: /^group:/i.test(p[0]) ? 'group' : 'c2c', targetId: t, start, end });
  }
  return out;
}


export const DEFAULT_PRO = {
  enabled: true,
  tickSeconds: 30,
  calendar: { enabled: true, items: '', briefTime: '07:00', remindMinutes: 10, target: '', timetables: [], activeSchemeId: '' },
  study: { enabled: true, reviewTime: '20:00', remind: true, target: '', words: '', poems: '' },
  quiet: { enabled: false, start: '23:00', end: '07:00', blockInbound: true, allowAdmin: true, groups: '', morningDigest: true },
  storage: { enabled: true, autoClean: false, retainDays: 30, intervalHours: 24, locationMode: 'local', localDir: '', cloudDir: '', syncIntervalMinutes: 5, driveTarget: 'local' },
  bookmarks: { enabled: true },
  collect: { enabled: true, members: '', remindHours: 24, target: '' },
  modelGuard: { enabled: true, primary: '', fallbacks: '', cooldownMinutes: 5, timeoutMs: 45000 },
  budget: { enabled: true, dailyLimit: 0, monthlyLimit: 0, pauseOnExceed: true, alertTarget: '', degrade: true, degradeRatio: 0.8, cheapModel: '', disableVideo: true },
  habit: { enabled: true, keywords: '打卡', remindTime: '21:00', target: '' },
  remote: { enabled: true, host: '127.0.0.1', port: 18790, allowShell: false, allowWrite: false, token: '' }
};

function mergeDefaults(base, raw) {
  const out = { ...base };
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) out[k] = mergeDefaults(base[k], v);
    else if (v !== undefined) out[k] = v;
  }
  return out;
}
export function resolveSettings(config = {}) {
  const r = config && typeof config === 'object' ? config : {};
  const cfg = mergeDefaults(DEFAULT_PRO, {
    enabled: r.enabled,
    tickSeconds: r.tickSeconds,
    calendar: r.calendar, study: r.study, quiet: r.quiet, storage: r.storage, bookmarks: r.bookmarks,
    collect: r.collect, modelGuard: r.modelGuard, budget: r.budget, habit: r.habit, remote: r.remote
  });
  cfg.calendar.briefTime = parseHHMM(cfg.calendar.briefTime, '07:00');
  cfg.calendar.remindMinutes = Math.max(0, Math.min(240, Number(cfg.calendar.remindMinutes) || 0));
  // v0.55.0 多方案课程表：归一化并校准当前使用方案
  cfg.calendar.timetables = ttNormalizeTimetables(cfg.calendar.timetables);
  const activeTt = ttResolveActive(cfg.calendar.timetables, cfg.calendar.activeSchemeId);
  cfg.calendar.activeSchemeId = activeTt ? activeTt.id : '';
  cfg.study.reviewTime = parseHHMM(cfg.study.reviewTime, '20:00');
  cfg.quiet.start = parseHHMM(cfg.quiet.start, '23:00');
  cfg.quiet.end = parseHHMM(cfg.quiet.end, '07:00');
  cfg.storage.retainDays = Math.max(1, Math.min(3650, Number(cfg.storage.retainDays) || 30));
  cfg.storage.intervalHours = Math.max(1, Math.min(720, Number(cfg.storage.intervalHours) || 24));
  cfg.storage.locationMode = cfg.storage.locationMode === 'cloud' ? 'cloud' : 'local';
  cfg.storage.driveTarget = ['local', 'cmcloud'].includes(cfg.storage.driveTarget) ? cfg.storage.driveTarget : 'local';
  cfg.storage.localDir = String(cfg.storage.localDir ?? '').trim();
  cfg.storage.cloudDir = String(cfg.storage.cloudDir ?? '').trim();
  cfg.storage.syncIntervalMinutes = Math.max(1, Math.min(1440, Number(cfg.storage.syncIntervalMinutes) || 5));
  cfg.modelGuard.cooldownMinutes = Math.max(1, Math.min(1440, Number(cfg.modelGuard.cooldownMinutes) || 5));
  cfg.modelGuard.timeoutMs = Math.max(5000, Math.min(300000, Number(cfg.modelGuard.timeoutMs) || 45000));
  cfg.budget.dailyLimit = Math.max(0, Number(cfg.budget.dailyLimit) || 0);
  cfg.budget.monthlyLimit = Math.max(0, Number(cfg.budget.monthlyLimit) || 0);
  cfg.budget.degradeRatio = Math.max(0.1, Math.min(1, Number(cfg.budget.degradeRatio) || 0.8));
  cfg.budget.cheapModel = String(cfg.budget.cheapModel ?? '').trim();
  cfg.collect.remindHours = Math.max(1, Math.min(720, Number(cfg.collect.remindHours) || 24));
  cfg.habit.remindTime = parseHHMM(cfg.habit.remindTime, '21:00');
  cfg.tickSeconds = Math.max(5, Math.min(600, Number(cfg.tickSeconds) || 30));
  cfg.remote.host = String(cfg.remote.host || '127.0.0.1').trim();
  const rawPort = Number(cfg.remote.port ?? 18790);
  cfg.remote.port = Number.isFinite(rawPort) ? Math.max(0, Math.min(65535, Math.trunc(rawPort))) : 18790;
  cfg.remote.allowShell = cfg.remote.allowShell === true;
  cfg.remote.allowWrite = cfg.remote.allowWrite === true;
  cfg.remote.token = String(cfg.remote.token ?? '').trim();
  cfg.dir = resolve(String(r.dir || join(process.env.HOME || '.', '.dsh-qqbot', 'pro')));
  cfg.appId = String(r.appId ?? '');
  cfg.pluginHome = resolve(String(r.pluginHome || join(process.env.HOME || '.', '.dsh-qqbot')));
  cfg.botDataDir = resolve(String(r.botDataDir || cfg.dir));
  cfg.workspace = resolve(String(r.workspace || join(cfg.dir, 'workspace')));
  cfg.downloads = resolve(String(r.downloads || join(cfg.workspace, 'downloads')));
  cfg.exportsDir = resolve(String(r.exportsDir || join(cfg.dir, 'exports')));
  cfg.usageDir = resolve(String(r.usageDir || join(process.env.HOME || '.', '.dsh-qqbot', 'usage')));
  cfg.extras = r.extras && typeof r.extras === 'object' ? r.extras : {};
  cfg.toolSuffix = String(r.toolSuffix ?? '');
  return cfg;
}

function clip(s, n) { const t = String(s ?? '').trim(); return t.length > n ? `${t.slice(0, n)}…` : t; }
function splitLines(raw) { return String(raw ?? '').split(/[\r\n,，;；]+/).map((x) => x.trim()).filter(Boolean); }
function bullet(items) { return items.map((x) => `· ${x}`).join('\n'); }
function dirStat(dir) {
  let bytes = 0, files = 0, newest = 0, oldest = 0;
  const walk = (d) => {
    let entries;
    try { entries = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = join(d, e.name);
      try {
        const st = statSync(p);
        if (e.isDirectory()) walk(p);
        else { bytes += st.size; files += 1; newest = Math.max(newest, st.mtimeMs); if (!oldest || st.mtimeMs < oldest) oldest = st.mtimeMs; }
      } catch { /* ignore */ }
    }
  };
  walk(dir);
  return { bytes, files, newest, oldest };
}
export function fmtBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return `${v} B`;
  if (v < 1024 ** 2) return `${(v / 1024).toFixed(1)} KB`;
  if (v < 1024 ** 3) return `${(v / 1024 / 1024).toFixed(2)} MB`;
  return `${(v / 1024 ** 3).toFixed(2)} GB`;
}
/** 将相对/绝对路径限制在允许根目录内（阻止 ../ 与符号链接逃逸到根外） */
export function resolveInsideRoots(inputPath, roots) {
  const raw = String(inputPath ?? '').trim();
  if (!raw) throw new Error('path 不能为空');
  const abs = raw.startsWith('~') ? resolve(process.env.HOME || '.', raw.slice(1).replace(/^[/\\]/, '')) : (raw.startsWith('/') || /^[A-Za-z]:[\\/]/.test(raw) ? resolve(raw) : resolve(roots[0] || '.', raw));
  for (const root of roots) {
    const r = resolve(root);
    const rel = relative(r, abs);
    if (rel === '' || (!rel.startsWith('..') && !rel.startsWith(sep) && rel !== '..')) return abs;
  }
  throw new Error('路径不在允许目录内');
}
/** 纯 JS ZIP（store 模式），避免依赖外部 zip 命令 */
export function makeZip(files = []) {
  const parts = [];
  const central = [];
  let offset = 0;
  const crcTable = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) { let c = i; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; }
    return t;
  })();
  const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  for (const f of files) {
    const nameBuf = Buffer.from(String(f.name).replace(/\\/g, '/'), 'utf8');
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data ?? '');
    const crc = crc32(data);
    const comp = deflateRawSync(data);
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10); local.writeUInt16LE(0, 12); local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28); nameBuf.copy(local, 30);
    parts.push(local, comp);
    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(0x0800, 8); cd.writeUInt16LE(8, 10);
    cd.writeUInt16LE(0, 12); cd.writeUInt16LE(0, 14); cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28); cd.writeUInt16LE(0, 30); cd.writeUInt16LE(0, 32); cd.writeUInt16LE(0, 34); cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38); cd.writeUInt32LE(offset, 42); nameBuf.copy(cd, 46);
    central.push(cd);
    offset += local.length + comp.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(0, 4); end.writeUInt16LE(0, 6); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12); end.writeUInt32LE(offset, 16); end.writeUInt16LE(0, 20);
  return Buffer.concat([...parts, centralBuf, end]);
}

export function cleanStorageFiles(roots, olderThanDays, { dryRun = true, now = Date.now() } = {}) {
    const cutoff = now - Math.max(0, Number(olderThanDays) || 0) * 86400000;
    const removed = [], skipped = [];
    let bytes = 0, files = 0;
    const walk = (root, keepRoot = true) => {
      if (!existsSync(root)) return;
      const st = statSync(root);
      if (!st.isDirectory()) {
        if (st.mtimeMs < cutoff) {
          bytes += st.size; files += 1;
          if (dryRun) removed.push(root);
          else { try { unlinkSync(root); removed.push(root); } catch { skipped.push(root); } }
        }
        return;
      }
      let entries = [];
      try { entries = readdirSync(root, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const p = join(root, e.name);
        if (e.isDirectory()) { walk(p, false); if (!dryRun) { try { if (readdirSync(p).length === 0) rmSync(p, { recursive: true, force: true }); } catch { /* ignore */ } } }
        else walk(p, false);
      }
      if (!keepRoot && !dryRun) { try { if (existsSync(root) && readdirSync(root).length === 0) rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ } }
    };
    for (const r of roots) walk(resolve(r), true);
    return { dryRun, olderThanDays, files, bytes, removedCount: removed.length, skippedCount: skipped.length, removed: removed.slice(0, 30), skipped: skipped.slice(0, 10) };
  }

export async function runWithFallback({ candidates, state: st, call, cooldownMs, now = Date.now() }) {
    const errors = [];
    let lastText = '';
    for (let i = 0; i < candidates.length; i += 1) {
      const c = candidates[i];
      const label = `${c.provider || '默认'}/${c.model || '默认'}`;
      const until = Number(st?.failedRoutes?.[label] || 0);
      if (until > now) { errors.push(`${label}：冷却中`); continue; }
      try {
        const res = await call(c);
        if (res?.ok && res.text) { if (st?.failedRoutes) delete st.failedRoutes[label]; return { ok: true, text: res.text, used: label, fallback: i > 0, attempts: i + 1, errors }; }
        throw new Error(res?.error || 'empty response');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${label}：${clip(msg, 120)}`);
        if (st?.failedRoutes) st.failedRoutes[label] = now + cooldownMs;
      }
    }
    return { ok: false, error: errors.join('；') || '没有可用模型', errors, attempts: Math.max(1, candidates.length) };
  }

export function apply(ctx, config = {}, deps = {}) {
  const registry = ctx.get('tools');
  if (!registry?.register) { ctx.logger?.warn?.(`${TAG} tools 服务不可用`); return undefined; }
  const cfg = resolveSettings(config);
  const dataDir = resolve(cfg.dir);
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(cfg.exportsDir, { recursive: true });
  const logger = ctx.logger ?? console;
  const sender = deps.sender;
  const manager = deps.manager;
  const permissions = deps.permissions;
  const stateFile = join(dataDir, 'state.json');
  const calendarFile = join(dataDir, 'calendar.json');
  const studyFile = join(dataDir, 'study.json');
  const bookmarksFile = join(dataDir, 'bookmarks.json');
  const collectFile = join(dataDir, 'collect.json');
  const habitsFile = join(dataDir, 'habits.json');
  const auditFile = join(dataDir, 'audit.jsonl');
  const state = readJson(stateFile, {});
  let initTimer = null;
  if (!state.devices) state.devices = [];
  if (!state.remoteHistory) state.remoteHistory = [];
  if (!state.failedRoutes || typeof state.failedRoutes !== 'object') state.failedRoutes = {};
  if (!state.markers || typeof state.markers !== 'object') state.markers = {};
  const persist = () => writeJson(stateFile, state);
  const auditAppend = (action, detail) => {
    try { appendFileSync(auditFile, `${JSON.stringify({ at: new Date().toISOString(), action, ...detail })}\n`, 'utf8'); } catch { /* ignore */ }
  };
  const audit = (action, detail) => auditAppend(action, detail || {});
  const out = textOutput();
  const suffix = cfg.toolSuffix ? `_${cfg.toolSuffix}` : '';
  const T = (n) => `${n}${suffix}`;
  const register = (def) => { try { registry.register(def); } catch (err) { logger.warn?.(`${TAG} 工具 ${def.name} 注册失败: ${err instanceof Error ? err.message : err}`); } };
  const targetOfExec = (exec) => deps.resolveTarget?.(exec?.agent) ?? manager?.findByAgent?.(exec?.agent)?.replyTarget ?? state.lastTarget ?? null;
  const targetTo = (raw, fallback) => {
    const t = raw ? parseTargetString(raw) : null;
    return t?.targetId ? t : (fallback?.targetId ? { scope: fallback.scope || 'c2c', targetId: fallback.targetId } : null);
  };
  const sendTo = async (target, text) => {
    if (!target?.targetId || typeof sender?.sendMarkdown !== 'function') return false;
    try { await sender.sendMarkdown({ scope: target.scope || 'c2c', targetId: target.targetId }, text); return true; } catch (err) { logger.warn?.(`${TAG} 发送失败: ${err instanceof Error ? err.message : err}`); return false; }
  };
  const recordOfExec = (exec) => manager?.findByAgent?.(exec?.agent);
  const senderInfoOfExec = (exec) => {
    const rec = recordOfExec(exec);
    const meta = rec?.turnMeta || {};
    const s = exec?.session || {};
    // [v0.52-bugfix-P2] 与 hub 对齐：turnMeta 未命中时回退 exec.session/exec.senderId，避免合法管理员被误判
    return { senderId: String(meta.senderId ?? s.senderId ?? exec?.senderId ?? ''), senderName: String(meta.senderName ?? meta.senderId ?? s.senderName ?? s.senderId ?? '我').slice(0, 40) };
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
  const scopeKeyOf = (target) => target?.targetId ? `${target.scope || 'c2c'}:${target.targetId}` : 'c2c:unknown';

  // ── 9 远程控制桥（先创建，供工具读取状态） ──
  let bridge = null;
  let remoteService = null;
  const remoteStatus = () => bridge?.getStatus?.() ?? { enabled: cfg.remote.enabled !== false, listening: false, host: cfg.remote.host, port: cfg.remote.port, devices: state.devices.length, capabilities: ['ping', 'status', 'features', 'list_files', 'read_file', 'qq_send', 'audit_list'] };
  const handleRemoteCommand = async ({ command, args, device, ip, cfg: rcfg }) => {
    const allowed = commandPolicy(rcfg);
    if (!allowed.has(command)) return { ok: false, status: 'forbidden', error: `command_not_allowed: ${command}` };
    const workspace = cfg.workspace;
    const roots = [cfg.workspace, cfg.downloads, cfg.exportsDir, cfg.botDataDir, dataDir];
    if (command === 'ping') return { ok: true, pong: true, time: Date.now(), echo: args?.echo ?? null };
    if (command === 'status') {
      const cats = storageCategories();
      return { ok: true, device: { appId: cfg.appId, version: readVersion() }, features: featureFlags(), storage: Object.fromEntries(Object.entries(cats).map(([k, v]) => [k, { files: v.files, bytes: v.bytes }])), platform: process.platform, arch: process.arch };
    }
    if (command === 'features') return { ok: true, features: featureFlags() };
    if (command === 'list_files') {
      const p = resolveInsideRoots(args?.path || workspace, roots);
      if (!existsSync(p) || !statSync(p).isDirectory()) return { ok: false, error: 'not_a_directory' };
      const entries = readdirSync(p, { withFileTypes: true }).slice(0, 300).map((e) => {
        let size = 0, mtime = 0;
        try { const st = statSync(join(p, e.name)); size = st.size; mtime = st.mtimeMs; } catch { /* ignore */ }
        return { name: e.name, type: e.isDirectory() ? 'dir' : 'file', size, mtime };
      }).sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
      return { ok: true, path: p, entries };
    }
    if (command === 'read_file') {
      const p = resolveInsideRoots(args?.path, roots);
      if (!existsSync(p) || statSync(p).isDirectory()) return { ok: false, error: 'not_a_file' };
      const st = statSync(p);
      if (st.size > 1024 * 1024) return { ok: false, error: 'file_too_large' };
      const buf = readFileSync(p);
      if (buf.includes(0)) return { ok: false, error: 'binary_file' };
      return { ok: true, path: p, size: st.size, content: buf.toString('utf8').slice(0, 200000) };
    }
    if (command === 'write_file') {
      const p = resolveInsideRoots(args?.path, [workspace]);
      const content = String(args?.content ?? '');
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, content, 'utf8');
      return { ok: true, path: p, bytes: Buffer.byteLength(content) };
    }
    if (command === 'run_shell') {
      const shellCmd = String(args?.command ?? '').trim();
      if (!shellCmd) return { ok: false, error: 'command_required' };
      const timeoutMs = Math.max(1000, Math.min(15000, Number(args?.timeoutMs) || 8000));
      const result = await new Promise((resolvePromise) => {
        const child = spawn(process.platform === 'win32' ? 'cmd' : '/bin/sh', process.platform === 'win32' ? ['/c', shellCmd] : ['-c', shellCmd], { cwd: workspace, env: { ...process.env }, windowsHide: true });
        let stdout = '', stderr = '';
        child.stdout.on('data', (d) => { stdout = (stdout + d.toString('utf8')).slice(0, 8000); });
        child.stderr.on('data', (d) => { stderr = (stderr + d.toString('utf8')).slice(0, 4000); });
        const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } }, timeoutMs);
        child.on('error', (err) => { clearTimeout(timer); resolvePromise({ ok: false, error: err.message }); });
        child.on('close', (code) => { clearTimeout(timer); resolvePromise({ ok: code === 0, code, stdout, stderr, timedOut: code === null }); });
      });
      return result;
    }
    if (command === 'qq_send') {
      const target = parseTargetString(args?.target);
      const text = String(args?.text ?? '').trim();
      if (!target?.targetId || !text) return { ok: false, error: 'target_and_text_required' };
      const sent = await sendTo(target, text.slice(0, 4000));
      return sent ? { ok: true, sent: true } : { ok: false, error: 'send_failed' };
    }
    if (command === 'audit_list') {
      const limit = Math.max(1, Math.min(100, Number(args?.limit) || 30));
      return { ok: true, entries: state.remoteHistory.slice(-limit).reverse() };
    }
    return { ok: false, error: 'unknown_command' };
  };
  function featureFlags() {
    return Object.fromEntries(['calendar', 'study', 'quiet', 'storage', 'bookmarks', 'collect', 'modelGuard', 'budget', 'habit'].map((k) => [k, cfg[k]?.enabled !== false]));
  }
  function readVersion() { try { return JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')).version || '0.0.0'; } catch { return '0.0.0'; } }
  if (cfg.remote.enabled !== false) {
    bridge = createRemoteBridge({
      config: cfg.remote, state, persist, logger, version: readVersion(), status: () => ({ appId: cfg.appId, version: readVersion(), platform: process.platform }),
      handleCommand: handleRemoteCommand, audit
    });
    remoteService = createManagedService('servers', { label: 'pro/remote', start: () => bridge?.start?.(), stop: () => bridge?.close?.() });
    void remoteService.activate();
  }

  // ── 1 日历/课表（v0.55.0：多方案网格课表） ──
  const weekdayLabel = (wd) => `周${'一二三四五六日'[wd - 1] || '?'}`;
  /** 机器人当前使用的课程表方案（配置里 activeSchemeId 缺失/失效时回退第一个）。 */
  function activeTimetable() { return ttResolveActive(cfg.calendar.timetables, cfg.calendar.activeSchemeId); }
  /** 按 id / 名称查方案（忽略大小写）；不传 key 返回当前使用方案；找不到返回 null。 */
  function findTimetable(key) {
    const k = String(key ?? '').trim();
    if (!k) return activeTimetable();
    const low = k.toLowerCase();
    const list = Array.isArray(cfg.calendar.timetables) ? cfg.calendar.timetables : [];
    return list.find((t) => t.id.toLowerCase() === low || t.name.toLowerCase() === low) || null;
  }
  function requireTimetable(key) {
    const list = Array.isArray(cfg.calendar.timetables) ? cfg.calendar.timetables : [];
    if (!list.length) throw new Error('还没有课程表方案：请先在设置页「实用增强与远控 → 课表 / 日历提醒」新建课表方案并填写课程格子');
    const sch = findTimetable(key);
    if (!sch) throw new Error(`没有找到课程表方案「${String(key ?? '').trim()}」。可用方案：${list.map((t) => t.name).join('、')}`);
    return sch;
  }
  function allCalendarEvents(scheme) {
    const store = readJson(calendarFile, { events: [] });
    const custom = Array.isArray(store.events) ? store.events : [];
    const sch = scheme === undefined ? activeTimetable() : scheme;
    const ttEvents = cfg.calendar.enabled !== false && sch ? ttSchemeEvents(sch) : [];
    const cfgEvents = cfg.calendar.enabled !== false ? parseTimetableItems(cfg.calendar.items) : [];
    const untilFiltered = custom.filter((e) => !e.until || !e.date || e.date <= e.until);
    return [...ttEvents, ...cfgEvents, ...untilFiltered];
  }
  function formatEvent(e) {
    const loc = e.location ? ` @${e.location}` : '';
    const teacher = e.teacher ? `（${e.teacher}）` : '';
    const period = e.periodIndex ? `第${e.periodIndex}节 ` : '';
    return `${period}${e.start}${e.end ? `-${e.end}` : ''} ${e.title}${loc}${teacher}`;
  }
  function calendarTextForDate(date, opts = {}) {
    const sch = opts.scheme === undefined ? activeTimetable() : opts.scheme;
    const events = eventsOnDate(allCalendarEvents(sch), date);
    if (!events.length) return '';
    const wd = '一二三四五六日'[isoWeekday(date) - 1];
    const withScheme = sch && events.some((e) => e.kind === 'timetable') ? ` · ${sch.name}` : '';
    return `【今日日程 ${date.getMonth() + 1}月${date.getDate()}日 周${wd}${withScheme}】\n` + events.map((e) => `· ${formatEvent(e)}`).join('\n');
  }
  /** 解析工具参数里的日期表达式：today/今天/tomorrow/明天/后天/YYYY-MM-DD → Date（失败抛错）。 */
  function resolveTtDate(raw) {
    const s = String(raw ?? '').trim();
    if (!s) return null;
    if (/^(today|今天|今日)$/i.test(s)) return new Date();
    if (/^(tomorrow|明天)$/i.test(s)) return addDays(new Date(), 1);
    if (/^(dayafter|后天)$/i.test(s)) return addDays(new Date(), 2);
    const d = parseDateKey(s);
    if (d) return d;
    throw new Error(`日期格式无法识别：${s}（可用 YYYY-MM-DD / today / tomorrow / 今天 / 明天 / 后天）`);
  }
  function formatTimetableDay(scheme, wd, date) {
    const head = `【${date ? `${date.getMonth() + 1}月${date.getDate()}日 ` : ''}${weekdayLabel(wd)} · ${scheme.name}】`;
    if (!scheme.weekDays.includes(wd)) {
      return `${head}\n这一天不是「${scheme.name}」的上课日（上课日：${scheme.weekDays.map(weekdayLabel).join('、')}）。`;
    }
    const events = ttSchemeEvents(scheme).filter((e) => e.weekday === wd);
    if (!events.length) return `${head}\n当天没有排课（方案共 ${scheme.periods.length} 节可排，可在设置页课表网格中填格子）。`;
    return `${head}\n` + events.map((e) => `· ${formatEvent(e)}`).join('\n');
  }

  // ── 2 学习助手 ──
  const loadStudy = () => { const s = readJson(studyFile, { mistakes: [] }); if (!Array.isArray(s.mistakes)) s.mistakes = []; return s; };
  const saveStudy = (s) => writeJson(studyFile, s);
  function studyScopeOfExec(exec) { return scopeKeyOf(targetOfExec(exec)); }

  // ── 4 存储 ──
  function storageCategories() {
    const defs = {
      tts: join(cfg.botDataDir, 'tts'),
      exports: cfg.exportsDir,
      downloads: cfg.downloads,
      cache: join(cfg.botDataDir, 'cache'),
      knowledge: join(cfg.botDataDir, 'knowledge'),
      stickers: join(cfg.botDataDir, 'stickers'),
      memory: join(cfg.botDataDir, 'memory'),
      usage: cfg.usageDir,
      knowledge2: join(cfg.botDataDir, 'knowledge'),
      ops: join(cfg.botDataDir, 'ops'),
      plus: join(cfg.botDataDir, 'plus'),
      translate: join(cfg.botDataDir, 'translate'),
      pro: dataDir
    };
    delete defs.knowledge2;
    const outCat = {};
    for (const [k, dir] of Object.entries(defs)) {
      if (!existsSync(dir)) { outCat[k] = { dir, bytes: 0, files: 0, protected: ['knowledge', 'stickers', 'memory', 'usage', 'pro', 'ops', 'plus', 'translate'].includes(k) }; continue; }
      outCat[k] = { dir, ...dirStat(dir), protected: ['knowledge', 'stickers', 'memory', 'usage', 'pro', 'ops', 'plus', 'translate'].includes(k) };
    }
    return outCat;
  }
  const CLEANABLE = new Set(['tts', 'exports', 'downloads', 'cache']);
    function cleanStorage({ categories, olderThanDays, dryRun = true }) {
    const cats = storageCategories();
    const wanted = (Array.isArray(categories) && categories.length ? categories : [...CLEANABLE]).filter((c) => CLEANABLE.has(c));
    if (!wanted.length) throw new Error('没有可清理的目录（只能清理 tts / exports / downloads / cache，配置、记忆、表情包、知识库受保护）');
    const roots = wanted.map((c) => cats[c]?.dir).filter((p) => p && existsSync(p));
    const res = cleanStorageFiles(roots, olderThanDays, { dryRun });
    return { ...res, categories: wanted, freedText: fmtBytes(res.bytes) };
  }

  // ── 4.1 数据存储位置（v0.40.0：本地根目录 + 云盘镜像，云盘断连自动回退本地） ──
  function locationInfo() {
    const loc = resolveDataLocation(cfg.storage, { pluginHome: cfg.pluginHome, appId: cfg.appId });
    let localError = loc.localError;
    if (!localError) {
      const p = probeWritableDir(loc.localRoot, { create: true });
      if (!p.ok) localError = `本地存储位置不可写：${p.error}`;
    }
    let cloudAvailable = false;
    let cloudError = loc.cloudError;
    if (!cloudError) {
      if (!loc.cloudRoot) cloudError = '未配置云盘存储位置';
      else {
        const p = probeCloudRoot(loc.cloudRoot);
        cloudAvailable = p.ok;
        if (!p.ok) cloudError = p.error;
      }
    }
    const fallback = loc.cloudEnabled && !cloudAvailable;
    return { ...loc, localError, cloudAvailable, cloudError, fallback };
  }
  function syncStorage() {
    const now = Date.now();
    const loc = locationInfo();
    const base = { at: now, mode: loc.mode, localRoot: loc.localRoot, cloudRoot: loc.cloudRoot, botCloudDir: loc.botCloudDir };
    if (loc.localError) {
      state.cloudSync = { ...base, ok: false, fallback: loc.cloudEnabled, copied: 0, skipped: 0, bytes: 0, error: loc.localError };
    } else if (!loc.cloudEnabled) {
      state.cloudSync = { ...base, ok: true, notSynced: true, fallback: false, copied: 0, skipped: 0, bytes: 0, reason: '仅本地模式，不向云盘同步' };
    } else if (!loc.cloudRoot || loc.cloudError || !loc.cloudAvailable) {
      const error = loc.cloudError || '云盘目录不可用';
      state.cloudSync = { ...base, ok: false, fallback: true, copied: 0, skipped: 0, bytes: 0, error: `云盘不可用，已回退本地继续使用：${error}` };
    } else {
      try {
        mkdirSync(cfg.botDataDir, { recursive: true });
        mkdirSync(loc.botCloudDir, { recursive: true });
        const res = syncDirMirror(cfg.botDataDir, loc.botCloudDir);
        const errText = res.errors?.[0] ? `${res.errors[0].path ? `${res.errors[0].path}: ` : ''}${res.errors[0].error}` : '';
        state.cloudSync = {
          ...base, ok: res.ok, fallback: !res.ok, copied: res.copied, skipped: res.skipped, bytes: res.bytes,
          error: res.ok ? '' : `云盘写入失败，已回退本地继续使用：${errText}`
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        state.cloudSync = { ...base, ok: false, fallback: true, copied: 0, skipped: 0, bytes: 0, error: `云盘同步异常，已回退本地继续使用：${msg}` };
      }
    }
    state.lastCloudSyncAt = now;
    return state.cloudSync;
  }
  function locationSummaryText() {
    const loc = locationInfo();
    const lines = [
      `【数据存储位置】模式：${loc.cloudEnabled ? '云盘优先（本地热数据 + 云盘镜像，断连自动回退本地）' : '仅本地'}`,
      `· 本地根目录：${loc.localRoot}${loc.localError ? `（不可用：${loc.localError}）` : ''}`,
      `· 当前机器人数据目录：${cfg.botDataDir}`,
      `· 云盘目录：${loc.cloudRoot || '未配置'}${loc.cloudEnabled ? (loc.cloudAvailable ? '（可用，已启用增量同步）' : `（不可用，已回退本地：${loc.cloudError || '未知原因'}）`) : '（仅本地模式，未启用同步）'}`
    ];
    const stSkill = readStorageSkillState({ appId: cfg.appId });
    if (stSkill.selectedProvider && stSkill.selectedProvider !== 'local') {
      const label = '中国移动云盘（官方 Skill）';
      lines.push(`· 官方 Skill 云盘存储位置：${label}${stSkill.effectiveProvider === stSkill.selectedProvider ? '（已启用，按间隔打包备份到云盘）' : '（已回退本地）'}${stSkill.fallbackReason ? `；回退原因：${stSkill.fallbackReason}` : ''}`);
    }
    const last = state.cloudSync;
    if (last) {
      const detail = last.notSynced ? `未同步（${last.reason || '仅本地模式'}）` : last.ok ? `成功，复制 ${last.copied || 0} 个文件，跳过 ${last.skipped || 0} 个` : `失败，已回退本地：${last.error || ''}`;
      lines.push(`· 最近同步：${detail}（${fmtTime(last.at)}）`);
    }
    return lines.join('\n');
  }

  // ── 5 收藏夹 ──
  const loadBookmarks = () => { const b = readJson(bookmarksFile, { items: [] }); if (!Array.isArray(b.items)) b.items = []; return b; };
  const saveBookmarks = (b) => writeJson(bookmarksFile, b);
  function saveBookmark({ text, url = '', tags = [], scope = 'global', author = '' }) {
    const t = String(text ?? '').trim();
    const u = String(url ?? '').trim();
    if (!t && !u) throw new Error('收藏内容不能为空');
    const b = loadBookmarks();
    const same = b.items.find((x) => x.text === t && (x.url || '') === u && x.scope === scope);
    if (same) return { item: same, duplicate: true };
    const item = { id: `bm-${randomUUID().slice(0, 8)}`, text: t || u, url: u, tags: Array.isArray(tags) ? tags.map((x) => String(x).trim()).filter(Boolean).slice(0, 10) : [], scope, author: String(author || '').slice(0, 40), createdAt: Date.now() };
    b.items.push(item);
    if (b.items.length > 5000) b.items = b.items.slice(-5000);
    saveBookmarks(b);
    return { item, duplicate: false };
  }
  function bookmarkLine(it) {
    return `- [${it.id}] ${clip(it.text, 160)}${it.url ? `\n  链接：${it.url}` : ''}${it.tags?.length ? `\n  标签：${it.tags.join('、')}` : ''}（${fmtTime(it.createdAt)}）`;
  }

  // ── 6 文件收集箱 ──
  const loadCollect = () => { const c = readJson(collectFile, { tasks: [], submissions: [] }); if (!Array.isArray(c.tasks)) c.tasks = []; if (!Array.isArray(c.submissions)) c.submissions = []; return c; };
  const saveCollect = (c) => writeJson(collectFile, c);
  const taskDir = (task) => join(dataDir, 'collect', task.id);
  function resolveTask(c, id, target) {
    if (id) { const t = c.tasks.find((x) => x.id === id); if (!t) throw new Error(`没有找到收集任务 ${id}`); return t; }
    const scope = scopeKeyOf(target);
    const active = c.tasks.filter((t) => t.status === 'open' && t.scope === scope);
    const t = active[active.length - 1] ?? c.tasks.filter((t) => t.status === 'open').slice(-1)[0];
    if (!t) throw new Error('当前没有进行中的收集任务，请先 collect_create');
    return t;
  }
  function collectMissing(c, task) {
    const submittedNames = new Set(c.submissions.filter((s) => s.taskId === task.id).map((s) => String(s.name || '').trim()));
    const members = Array.isArray(task.members) ? task.members : [];
    return members.filter((m) => !submittedNames.has(String(m).trim()));
  }

  // ── 8 习惯打卡 ──
  const loadHabits = () => { const h = readJson(habitsFile, { groups: {} }); if (!h.groups || typeof h.groups !== 'object') h.groups = {}; return h; };
  const saveHabits = (h) => writeJson(habitsFile, h);
  function habitCheckin({ scope, userId, name, date = dayKey(), backfill = false }) {
    const h = loadHabits();
    const g = h.groups[scope] ?? (h.groups[scope] = { users: {} });
    const u = g.users[userId] ?? (g.users[userId] = { name, lastDay: '', streak: 0, best: 0, total: 0, days: [] });
    if (name) u.name = name;
    const today = dayKey();
    if (u.days.includes(date)) return { ok: true, already: true, streak: u.streak, best: u.best, total: u.total, name: u.name, date };
    u.days.push(date);
    u.days.sort();
    u.days = u.days.slice(-120);
    u.total += 1;
    // 计算连续天数（从 date 往前推）
    let streak = 0;
    let cur = date;
    const set = new Set(u.days);
    while (set.has(cur)) { streak += 1; cur = dayKey(addDays(new Date(`${cur}T12:00:00`), -1)); }
    u.streak = date === today || backfill ? streak : u.streak;
    if (date === today || backfill) u.lastDay = date;
    u.best = Math.max(u.best || 0, streak);
    saveHabits(h);
    return { ok: true, already: false, streak: u.streak, best: u.best, total: u.total, name: u.name, date, backfill };
  }
  function habitBoard(scope) {
    const h = loadHabits();
    const users = Object.values(h.groups[scope]?.users ?? {});
    const today = dayKey();
    const checkedToday = users.filter((u) => u.days.includes(today));
    const ranking = [...users].sort((a, b) => b.streak - a.streak || b.best - a.best || b.total - a.total);
    return { today, total: users.length, checkedToday, ranking };
  }

  // ── 7 模型兜底 + 预算 ──
  function parseModelRef(raw) {
    const s = String(raw ?? '').trim();
    if (!s) return null;
    const idx = s.indexOf('/');
    if (idx <= 0) return { provider: '', model: s };
    return { provider: s.slice(0, idx).trim(), model: s.slice(idx + 1).trim() };
  }
  function modelGuardCandidates() {
    const list = [];
    if (cfg.modelGuard.primary) { const p = parseModelRef(cfg.modelGuard.primary); if (p) list.push(p); }
    for (const line of splitLines(cfg.modelGuard.fallbacks)) { const p = parseModelRef(line); if (p?.model) list.push(p); }
    return list;
  }
  async function callLLMExplicit(prompt, route, maxTokens = 800) {
    const llm = (() => { try { return ctx.get('llm'); } catch { return null; } })();
    if (!llm?.stream) return { ok: false, error: '当前宿主未提供 LLM 服务' };
    let createUserMessage, BlockAssembler;
    try { const mod = await import('@deepseek-ai/dsh-llm'); createUserMessage = mod.createUserMessage; BlockAssembler = mod.BlockAssembler; } catch (err) { return { ok: false, error: String(err?.message ?? err) }; }
    try {
      const message = createUserMessage({ content: [{ type: 'text', text: String(prompt ?? '') }], source: { kind: 'plugin', plugin: 'qqbot-pro' } });
      const request = { messages: [message], maxTokens, signal: AbortSignal.timeout(cfg.modelGuard.timeoutMs) };
      if (route.provider) request.provider = route.provider;
      if (route.model) request.model = route.model;
      const assembler = new BlockAssembler();
      for await (const chunk of llm.stream(request)) assembler.push(chunk);
      const finish = assembler.finish;
      if (finish?.kind === 'error') return { ok: false, error: String(finish.error?.message ?? finish.error ?? 'llm error') };
      if (finish?.kind === 'aborted') return { ok: false, error: 'timeout' };
      const text = assembler.blocks().filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      return text ? { ok: true, text } : { ok: false, error: 'empty response' };
    } catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) }; }
  }
  function usageCost(period, now = Date.now()) {
    const usage = cfg.extras?.usage ?? {};
    const prices = {
      input: Number(usage.inputPricePerM ?? 2) || 0, output: Number(usage.outputPricePerM ?? 8) || 0,
      cacheRead: Number(usage.cacheReadPricePerM ?? 0.5) || 0, cacheWrite: Number(usage.cacheWritePricePerM ?? 2) || 0
    };
    const store = readJson(join(cfg.usageDir, 'usage.json'), { days: {} });
    const days = store.days && typeof store.days === 'object' ? store.days : {};
    const today = dayKey(new Date(now));
    const month = today.slice(0, 7);
    const keys = Object.keys(days).filter((d) => (period === 'month' ? d.startsWith(`${month}-`) : d === today || period === 'all'));
    const b = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, requests: 0 };
    for (const k of keys) {
      const x = days[k] || {};
      for (const f of Object.keys(b)) if (f !== 'requests') b[f] += Number(x[f]) || 0;
      b.requests += Number(x.requests) || 0;
    }
    const cost = (b.input * prices.input + b.output * prices.output + b.cacheRead * prices.cacheRead + b.cacheWrite * prices.cacheWrite) / 1e6;
    return { period, cost, bucket: b, currency: usage.currency || 'CNY' };
  }
  function budgetLimits() {
    const usage = cfg.extras?.usage ?? {};
    const daily = cfg.budget.dailyLimit > 0 ? cfg.budget.dailyLimit : Math.max(0, Number(usage.dailyBudget) || 0);
    const monthly = cfg.budget.monthlyLimit > 0 ? cfg.budget.monthlyLimit : Math.max(0, Number(usage.monthlyBudget) || 0);
    return { daily, monthly };
  }
  function budgetCheck(now = Date.now()) {
    if (cfg.budget.enabled === false) return { exceeded: false, level: 'off', ratio: 0, daily: { limit: 0, cost: 0 }, monthly: { limit: 0, cost: 0 } };
    const lim = budgetLimits();
    const d = usageCost('today', now), m = usageCost('month', now);
    const dailyHit = lim.daily > 0 && d.cost >= lim.daily;
    const monthlyHit = lim.monthly > 0 && m.cost >= lim.monthly;
    const ratio = Math.max(lim.daily > 0 ? d.cost / lim.daily : 0, lim.monthly > 0 ? m.cost / lim.monthly : 0);
    const exceeded = dailyHit || monthlyHit;
    const level = exceeded ? 'exceeded' : (cfg.budget.degrade !== false && ratio >= (cfg.budget.degradeRatio || 0.8) ? 'degrade' : 'ok');
    return { exceeded, level, ratio, degraded: level !== 'ok', dailyHit, monthlyHit, daily: { limit: lim.daily, cost: d.cost }, monthly: { limit: lim.monthly, cost: m.cost }, currency: d.currency };
  }

  // ── 入站处理：安静时段 / 预算熔断 / 自动打卡 / 收藏引用 ──
  function preInbound(messageCtx) {
    const m = messageCtx?.message ?? {};
    const target = messageCtx?.replyTarget ?? {};
    if (target.targetId) { state.lastTarget = { scope: target.scope === 'group' ? 'group' : 'c2c', targetId: String(target.targetId) }; persist(); }
    const targetObj = { scope: target.scope === 'group' ? 'group' : 'c2c', targetId: String(target.targetId || '') };
    const senderId = String(m.senderId ?? '');
    const senderName = String(m.senderName ?? senderId ?? '群友').slice(0, 40);
    const text = String(m.content ?? '').trim();
    const role = permissions?.roleOf?.(senderId);
    // [v0.52-bugfix-P2] 缺少 senderId 时不再默认视为管理员，避免无发送者字段的事件绕过安静时段规则
    const isAdmin = !!senderId && (role === 'admin' || role === 'superadmin' || role === 'trusted');
    // 安静时段（设置页配置 + quiet_set 运行时覆盖）；支持按群/用户静默规则与积压摘要
    {
      const q = { ...cfg.quiet, ...(state.quietOverride ?? {}) };
      const perTarget = parseQuietGroups(q.groups).find((x) => (x.scope === 'group' ? `group:${targetObj.targetId}` : `c2c:${targetObj.targetId}`) === `${targetObj.scope}:${targetObj.targetId}` || x.targetId === targetObj.targetId);
      const activeRule = perTarget ? { ...q, start: perTarget.start, end: perTarget.end } : q;
      const inWindow = perTarget ? inQuietWindow(new Date(), perTarget.start, perTarget.end) : (q.enabled && inQuietWindow(new Date(), q.start, q.end));
      if (inWindow && q.blockInbound !== false && !(q.allowAdmin !== false && isAdmin)) {
        if (q.morningDigest !== false && text) {
          const k = `${targetObj.scope}:${targetObj.targetId}`;
          state.quietBacklog ??= {};
          state.quietBacklog[k] ??= [];
          state.quietBacklog[k].push({ sender: senderName, text: clip(text, 180), at: Date.now() });
          state.quietBacklog[k] = state.quietBacklog[k].slice(-50);
          persist();
        }
        return true;
      }
    }
    // 预算熔断
    if (cfg.budget.enabled !== false) {
      const bc = budgetCheck();
      if (bc.degraded && !(role === 'admin' || role === 'superadmin')) {
        state.budgetDegraded = bc.level; state.budgetDegradedAt = Date.now();
        const today = dayKey();
        const marker = `budgetWarn:${today}:${bc.level}`;
        if (state.markers[marker] !== true) {
          state.markers[marker] = true; persist();
          const cheap = cfg.budget.cheapModel || '未设置';
          const msg = bc.exceeded ? `【预算自动降级】费用已超过预算（今日 ${bc.daily.cost.toFixed(4)}/${bc.daily.limit || '未设'}，本月 ${bc.monthly.cost.toFixed(4)}/${bc.monthly.limit || '未设'} ${bc.currency}），已进入${cfg.budget.pauseOnExceed !== false ? '熔断暂停普通消息' : '降级模式'}；建议模型：${cheap}${cfg.budget.disableVideo ? '；建议暂停视频/图片等高消耗工具' : ''}。`
            : `【预算预警】费用已接近预算（${Math.round(bc.ratio * 100)}%），已进入自动降级：建议切换便宜模型 ${cfg.budget.cheapModel || '未设置'}${cfg.budget.disableVideo ? '，并减少视频/图片等高消耗工具调用' : ''}。管理员可正常使用。`;
          void sendTo(targetTo(cfg.budget.alertTarget, state.lastTarget), msg);
          audit('budget.degrade', { level: bc.level, ratio: bc.ratio, daily: bc.daily, monthly: bc.monthly });
        }
      }
      if (bc.exceeded && cfg.budget.pauseOnExceed !== false && !(role === 'admin' || role === 'superadmin')) {
        const today = dayKey();
        if (state.budgetAlertDay !== today) {
          state.budgetAlertDay = today; persist();
          const msg = `【预算熔断】今日/本月模型费用已超过预算（今日 ${bc.daily.cost.toFixed(4)}/${bc.daily.limit || '未设'}，本月 ${bc.monthly.cost.toFixed(4)}/${bc.monthly.limit || '未设'} ${bc.currency}），普通消息暂时不处理；管理员仍可正常使用，请调整预算或等待次日/月初重置。`;
          void sendTo(targetTo(cfg.budget.alertTarget, state.lastTarget), msg);
          audit('budget.exceeded', { daily: bc.daily, monthly: bc.monthly });
        }
        return true;
      }
    }
    // 自动打卡
    if (cfg.habit.enabled !== false && targetObj.scope === 'group' && targetObj.targetId && senderId) {
      const kws = splitLines(cfg.habit.keywords);
      const hit = kws.some((kw) => kw && (text === kw || text.startsWith(`${kw} `) || text.startsWith(`${kw}：`) || text.startsWith(`${kw}:`) || (text.length <= 24 && text.includes(kw))));
      if (hit) {
        const res = habitCheckin({ scope: `${targetObj.scope}:${targetObj.targetId}`, userId: senderId, name: senderName });
        const body = res.already ? `✅ ${senderName} 今天已经打过卡了（连续 ${res.streak} 天）` : `✅ ${senderName} 打卡成功！已连续 ${res.streak} 天，历史最佳 ${res.best} 天，累计 ${res.total} 次`;
        void sendTo(targetObj, body);
        return true;
      }
    }
    // 引用消息收藏 / 收藏关键词
    if (cfg.bookmarks.enabled !== false) {
      const bm = /^(?:收藏|收藏夹|存一下|稍后读)[:：\s]*(.*)$/.exec(text);
      if (bm) {
        const q = messageCtx?.state?.quote?.text || messageCtx?.state?.quote?.entry?.content || '';
        const rest = bm[1].trim();
        const quoted = q.trim();
        let content = '', tags = [];
        if (quoted) {
          content = quoted;
          if (rest) tags = splitLines(rest);
        } else if (rest) {
          content = rest.replace(/#\S+/g, (x) => { tags.push(x.slice(1)); return ''; }).trim() || rest;
        }
        if (content) {
          const urlMatch = /https?:\/\/\S+/.exec(content);
          const r = saveBookmark({ text: content, url: urlMatch ? urlMatch[0] : '', tags, scope: scopeKeyOf(targetObj), author: senderName });
          void sendTo(targetObj, r.duplicate ? `这条内容已经在收藏夹里了（${r.item.id}）` : `⭐ 已收藏到本会话收藏夹（${r.item.id}）${tags.length ? `，标签：${tags.join('、')}` : ''}`);
          return true;
        }
      }
    }
    return false;
  }

  // ── 定时 tick ──
  let disposed = false;
  let skillDriveSyncInflight = false;
  let lastSkillDriveSyncAt = 0;
  async function tickOnce(now = new Date()) {
    if (disposed) return;
    const ts = now.getTime();
    const today = dayKey(now);
    const hhmm = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
    const quietOn = (() => { const q = { ...cfg.quiet, ...(state.quietOverride ?? {}) }; return q.enabled && inQuietWindow(now, q.start, q.end); })();
    const targetDefault = targetTo('', state.lastTarget);
    // 安静时段结束后的早间积压摘要
    try {
      const q = { ...cfg.quiet, ...(state.quietOverride ?? {}) };
      const endHHMM = q.end || cfg.quiet.end;
      if (q.morningDigest !== false && q.enabled && endHHMM && hhmm === endHHMM && !quietOn) {
        const marker = `quietDigest:${today}`;
        if (state.markers[marker] !== true && state.quietBacklog && Object.keys(state.quietBacklog).length) {
          state.markers[marker] = true; persist();
          for (const [k, list] of Object.entries(state.quietBacklog)) {
            if (!list?.length) continue;
            const [scope, targetId] = k.split(':');
            const lines = list.slice(-20).map((x) => `· ${x.sender}：${x.text}`);
            void sendTo({ scope: scope === 'group' ? 'group' : 'c2c', targetId }, `☀️ 早间摘要：安静时段内共有 ${list.length} 条消息未打扰你\n${lines.join('\n')}`);
          }
          state.quietBacklog = {}; persist();
        }
      }
    } catch (err) { logger.warn?.(`${TAG} quiet digest: ${err}`); }
    // 日历课前提醒 + 每日课表
    if (cfg.calendar.enabled !== false) {
      const events = eventsOnDate(allCalendarEvents(), now);
      const nowMin = now.getHours() * 60 + now.getMinutes();
      for (const e of events) {
        if (e.date && e.date !== today) continue;
        const startMin = minutesOf(e.start);
        const remind = cfg.calendar.remindMinutes;
        const marker = `cal:${today}:${e.id}:${e.start}`;
        if (remind >= 0 && nowMin >= startMin - remind && nowMin < startMin && !state.markers[marker]) {
          const target = targetTo(cfg.calendar.target, targetDefault);
          if (target) {
            state.markers[marker] = ts; persist();
            const lead = nowMin === startMin - remind ? `${remind} 分钟后` : '即将';
            if (e.kind === 'timetable') void sendTo(target, `⏰ 上课提醒：${lead}上课\n${formatEvent(e)}`);
            else void sendTo(target, `⏰ 日程提醒：${lead}开始\n${formatEvent(e)}`);
          }
        }
      }
      if (cfg.calendar.briefTime === hhmm && !state.markers[`calbrief:${today}`]) {
        const txt = calendarTextForDate(now);
        const target = targetTo(cfg.calendar.target, targetDefault);
        if (txt && target && !quietOn) { state.markers[`calbrief:${today}`] = ts; persist(); void sendTo(target, txt); }
        else if (!txt) { state.markers[`calbrief:${today}`] = ts; persist(); }
      }
    }
    // 学习复习提醒
    if (cfg.study.enabled !== false && cfg.study.remind !== false && cfg.study.reviewTime === hhmm && !state.markers[`study:${today}`]) {
      state.markers[`study:${today}`] = ts; persist();
      if (!quietOn) {
        const s = loadStudy();
        const due = s.mistakes.filter((x) => !x.mastered && (x.nextReviewAt || 0) <= ts);
        const target = targetTo(cfg.study.target, targetDefault);
        if (due.length && target) {
          const bySub = {};
          for (const x of due) bySub[x.subject || '未分类'] = (bySub[x.subject || '未分类'] || 0) + 1;
          void sendTo(target, `📚 学习助手：今天有 ${due.length} 道错题到期复习\n` + Object.entries(bySub).map(([k, v]) => `· ${k}：${v} 题`).join('\n') + '\n发送「复习错题」或让我开始复习即可。');
        }
      }
    }
    // 收集箱截止提醒
    if (cfg.collect.enabled !== false) {
      const c = loadCollect();
      for (const t of c.tasks.filter((x) => x.status === 'open' && x.deadline)) {
        const dl = new Date(t.deadline).getTime();
        if (!Number.isFinite(dl)) continue;
        const marker = `collect:${t.id}:${today}`;
        if (ts >= dl - cfg.collect.remindHours * 3600000 && ts < dl + 86400000 && !state.markers[marker]) {
          state.markers[marker] = ts; persist();
          const missing = collectMissing(c, t);
          if (missing.length && !quietOn) {
            const target = targetTo(t.target || cfg.collect.target, targetDefault);
            if (target) void sendTo(target, `📥 收集箱提醒：「${t.title}」将于 ${fmtTime(dl)} 截止，还有 ${missing.length} 人未提交：${missing.join('、')}`);
          }
        }
      }
    }
    // 习惯打卡提醒
    if (cfg.habit.enabled !== false && cfg.habit.remindTime === hhmm && !state.markers[`habit:${today}`]) {
      state.markers[`habit:${today}`] = ts; persist();
      if (!quietOn) {
        const groups = loadHabits().groups || {};
        for (const [scope, g] of Object.entries(groups)) {
          const users = Object.values(g.users || {});
          if (!users.length) continue;
          const done = users.filter((u) => u.days.includes(today)).length;
          const target = targetTo(cfg.habit.target, state.lastTarget);
          if (target && scopeKeyOf(target) === scope) void sendTo(target, `📅 今日打卡：${done}/${users.length} 人已完成\n` + (done < users.length ? `还没打卡：${users.filter((u) => !u.days.includes(today)).map((u) => u.name).join('、')}` : '全员完成，太棒了！'));
        }
      }
    }
    // 云盘镜像同步（仅云盘优先模式；云盘不可用只在状态里记录并回退本地）
    if (cfg.storage.enabled !== false && cfg.storage.locationMode === 'cloud' && cfg.storage.cloudDir) {
      const syncIntervalMs = cfg.storage.syncIntervalMinutes * 60000;
      if (!state.lastCloudSyncAt || ts - state.lastCloudSyncAt >= syncIntervalMs) {
        try {
          const r = syncStorage();
          if (r.ok && !r.notSynced) logger.info?.(`${TAG} 云盘同步完成：复制 ${r.copied} 个文件，跳过 ${r.skipped} 个`);
          else if (r.fallback) logger.warn?.(`${TAG} 云盘同步回退本地：${r.error}`);
        } catch (err) { logger.warn?.(`${TAG} 云盘同步失败: ${err instanceof Error ? err.message : err}`); }
      }
    }
    // 官方 Skill 云盘（夸克 / 中国移动云盘）定时备份同步：仅对已授权可用且当前生效的机器人启用，失败在模块内部自动回退本地
    const skillDriveTarget = getEffectiveStorageProvider({ appId: cfg.appId });
    if (!skillDriveSyncInflight && skillDriveTarget === 'cmcloud') {
      const syncMs = (cfg.storage.syncIntervalMinutes || 5) * 60000;
      if (!lastSkillDriveSyncAt || ts - lastSkillDriveSyncAt >= syncMs) {
        lastSkillDriveSyncAt = ts;
        skillDriveSyncInflight = true;
        void syncStorageDriveToCloud({ appId: cfg.appId, botDataDir: cfg.botDataDir }, skillDriveTarget, { logger })
          .then((r) => {
            if (r && r.ok) logger.info?.(`${TAG} 官方 Skill 云盘备份完成：${r.message || r.filename || ''}`);
            else if (r && r.fallback) logger.warn?.(`${TAG} 官方 Skill 云盘已自动回退本地：${r.fallbackReason || r.error || ''}`);
          })
          .catch((err) => logger.warn?.(`${TAG} 官方 Skill 云盘备份异常（保持本地）：${err instanceof Error ? err.message : err}`))
          .finally(() => { skillDriveSyncInflight = false; });
      }
    }
    // 存储自动清理
    if (cfg.storage.enabled !== false && cfg.storage.autoClean === true) {
      const intervalMs = cfg.storage.intervalHours * 3600000;
      if (!state.autoCleanAt || ts - state.autoCleanAt >= intervalMs) {
        state.autoCleanAt = ts; persist();
        try {
          const res = cleanStorage({ categories: ['tts', 'exports', 'downloads', 'cache'], olderThanDays: cfg.storage.retainDays, dryRun: false });
          if (res.files) { audit('storage.autoClean', { files: res.files, bytes: res.bytes }); logger.info?.(`${TAG} 自动清理完成：${res.files} 个文件，释放 ${res.fmtBytes ?? fmtBytes(res.bytes)}`); }
        } catch (err) { logger.warn?.(`${TAG} 自动清理失败: ${err instanceof Error ? err.message : err}`); }
      }
    }
  }
  const timer = createManagedInterval('tasks', () => { void tickOnce(new Date()).catch((err) => logger.warn?.(`${TAG} tick: ${err instanceof Error ? err.message : err}`)); }, cfg.tickSeconds * 1000, { label: 'pro' });
  if (cfg.storage.enabled !== false && cfg.storage.locationMode === 'cloud' && cfg.storage.cloudDir) {
    initTimer = setTimeout(() => {
      if (disposed) return;
      try { const r = syncStorage(); if (r.fallback) logger.warn?.(`${TAG} 启动云盘同步回退本地：${r.error}`); }
      catch (err) { logger.warn?.(`${TAG} 启动云盘同步失败: ${err instanceof Error ? err.message : err}`); }
    }, 800);
    initTimer.unref?.();
  }
  if (typeof ctx.effect === 'function') {
    try { ctx.effect(() => () => { disposed = true; stopManagedTimer(timer); if (initTimer) clearTimeout(initTimer); void remoteService?.deactivate?.(); }, 'im-qqbot.extras.pro'); } catch { /* ignore */ }
  }

  // ══════════════ 工具注册 ══════════════
  // 1 日历
  register({
    name: T('calendar_add'), description: 'Add a calendar/schedule event for this bot. Either a concrete date (YYYY-MM-DD) or a repeating weekday (1=Mon…7=Sun). Times are 24h HH:MM.',
    parameters: { type: 'object', properties: { title: { type: 'string' }, date: { type: 'string' }, weekday: { type: 'integer', minimum: 1, maximum: 7 }, start: { type: 'string' }, end: { type: 'string' }, location: { type: 'string' }, note: { type: 'string' } }, required: ['title'], additionalProperties: false },
    output: out,
    async execute(args) {
      if (cfg.calendar.enabled === false) throw new Error('课表/日历提醒未启用');
      const title = String(args?.title ?? '').trim(); if (!title) throw new Error('title 不能为空');
      const date = String(args?.date ?? '').trim(); const weekday = Number(args?.weekday);
      if (!/^\d{4}-\d{1,2}-\d{1,2}$/.test(date) && !(weekday >= 1 && weekday <= 7)) throw new Error('需要提供 date（YYYY-MM-DD）或 weekday（1-7）');
      const start = parseHHMM(args?.start, '09:00'); const end = args?.end ? parseHHMM(args.end, '') : '';
      const store = readJson(calendarFile, { events: [] }); if (!Array.isArray(store.events)) store.events = [];
      const ev = { id: `ev-${randomUUID().slice(0, 8)}`, title, ...(date ? { date: date.replace(/\//g, '-') } : { weekday }), start, end: end || '', location: String(args?.location ?? '').trim(), note: String(args?.note ?? '').trim() };
      store.events.push(ev); writeJson(calendarFile, store);
      return { text: `已添加日程：[${ev.id}] ${formatEvent(ev)}${ev.date ? `（${ev.date}）` : `（每周${'一二三四五六日'[weekday - 1]}）`}` };
    }
  });
  register({
    name: T('calendar_list'), description: 'List schedule/calendar events for the next N days (default 7), including today and tomorrow.',
    parameters: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 60 } }, additionalProperties: false }, output: out,
    async execute(args) {
      if (cfg.calendar.enabled === false) throw new Error('课表/日历提醒未启用');
      const days = Math.max(1, Math.min(60, Number(args?.days) || 7));
      const lines = [];
      for (let i = 0; i < days; i += 1) {
        const d = addDays(new Date(), i);
        const evs = eventsOnDate(allCalendarEvents(), d);
        if (evs.length) lines.push(`【${dayKey(d)} 周${'一二三四五六日'[isoWeekday(d) - 1]}】\n` + evs.map((e) => `· ${formatEvent(e)}`).join('\n'));
      }
      return { text: lines.length ? lines.join('\n') : `未来 ${days} 天没有日程。可在设置页「实用增强 → 课表/日历提醒」填写课表，或用 calendar_add/calendar_import_ics 添加。` };
    }
  });
  register({
    name: T('calendar_import_ics'), description: 'Import an iCalendar (.ics) text (pasted from a school/calendar export). Supports single events and simple weekly RRULE(BYDAY).',
    parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false }, output: out,
    async execute(args) {
      if (cfg.calendar.enabled === false) throw new Error('课表/日历提醒未启用');
      const parsed = parseICS(String(args?.text ?? ''));
      if (!parsed.length) throw new Error('没有从 ICS 中解析到有效 VEVENT（需要 BEGIN:VEVENT / SUMMARY / DTSTART）');
      const store = readJson(calendarFile, { events: [] }); if (!Array.isArray(store.events)) store.events = [];
      store.events = [...store.events.filter((e) => !String(e.id).startsWith('ics-')), ...parsed];
      writeJson(calendarFile, store);
      return { text: `已导入 ${parsed.length} 个日程事件（ICS）。用 calendar_list 查看。` };
    }
  });
  register({
    name: T('calendar_remove'), description: 'Remove an event added by calendar_add / calendar_import_ics by id.',
    parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false }, output: out,
    async execute(args) {
      const id = String(args?.id ?? '').trim();
      const store = readJson(calendarFile, { events: [] });
      const before = Array.isArray(store.events) ? store.events.length : 0;
      store.events = (store.events || []).filter((e) => e.id !== id);
      writeJson(calendarFile, store);
      if (store.events.length === before) return { text: `没有找到事件 ${id}（设置页填写的课表行请在设置页修改）。` };
      return { text: `已删除事件 ${id}` };
    }
  });
  register({
    name: T('calendar_today'), description: 'Show today\'s schedule/classes as a concise list (structured timetable of the active scheme + legacy items + date events). Optional scheme: scheme id/name to preview another timetable.',
    parameters: { type: 'object', properties: { scheme: { type: 'string', description: 'Optional timetable scheme id or name; default = active scheme' } }, additionalProperties: false }, output: out,
    async execute(args) {
      if (cfg.calendar.enabled === false) throw new Error('课表/日历提醒未启用');
      let sch;
      if (args?.scheme !== undefined && String(args.scheme).trim() !== '') sch = requireTimetable(args.scheme);
      const txt = calendarTextForDate(new Date(), { scheme: sch });
      if (txt) return { text: txt };
      const cur = sch || activeTimetable();
      return { text: cur ? `今天没有日程安排（当前课表方案「${cur.name}」今天没有排课）。` : '今天没有日程安排。' };
    }
  });
  // ── v0.55.0 多方案网格课表工具（给机器人查询用） ──
  register({
    name: T('timetable_schemes'), description: 'List all timetable schemes (multi-scheme support): name, id, class days, periods per day, filled cells, and which scheme the bot currently uses.',
    parameters: { type: 'object', properties: {}, additionalProperties: false }, output: out,
    async execute() {
      if (cfg.calendar.enabled === false) throw new Error('课表/日历提醒未启用');
      const list = Array.isArray(cfg.calendar.timetables) ? cfg.calendar.timetables : [];
      if (!list.length) return { text: '还没有课程表方案。请在设置页「实用增强与远控 → 课表 / 日历提醒 → 课程表方案」新建方案并填写课程格子。' };
      const cur = activeTimetable();
      const rows = list.map((t) => {
        const cells = Object.values(t.grid || {}).reduce((n, row) => n + (row && typeof row === 'object' ? Object.keys(row).length : 0), 0);
        const days = t.weekDays.map(weekdayLabel).join('、');
        return `· ${t.name}（id: ${t.id}）｜${days}｜每天 ${t.periods.length} 节｜已排 ${cells} 格${cur && cur.id === t.id ? '｜★ 当前使用' : ''}`;
      });
      return { text: `【课程表方案】共 ${list.length} 个（机器人当前使用：${cur ? cur.name : '无'}）\n${rows.join('\n')}\n切换当前方案请在设置页课表编辑器里点「设为当前方案」；查询时也可用 scheme 参数临时指定其他方案。` };
    }
  });
  register({
    name: T('timetable_day'), description: 'Show one day\'s classes from a timetable scheme (default active scheme). Give either date (YYYY-MM-DD / today / tomorrow / 今天 / 明天 / 后天) or weekday (1=Mon…7=Sun); defaults to today.',
    parameters: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD or today/tomorrow/今天/明天/后天' }, weekday: { type: 'integer', minimum: 1, maximum: 7, description: '1=Monday … 7=Sunday' }, scheme: { type: 'string', description: 'Optional scheme id or name' } }, additionalProperties: false }, output: out,
    async execute(args) {
      if (cfg.calendar.enabled === false) throw new Error('课表/日历提醒未启用');
      const sch = requireTimetable(args?.scheme);
      const d = resolveTtDate(args?.date);
      let wd;
      if (Number.isInteger(args?.weekday) && args.weekday >= 1 && args.weekday <= 7) wd = args.weekday;
      else wd = isoWeekday(d || new Date());
      return { text: formatTimetableDay(sch, wd, d) };
    }
  });
  register({
    name: T('timetable_week'), description: 'Show the whole weekly timetable of a scheme (default active scheme), day by day with periods, times, rooms and teachers.',
    parameters: { type: 'object', properties: { scheme: { type: 'string', description: 'Optional scheme id or name' } }, additionalProperties: false }, output: out,
    async execute(args) {
      if (cfg.calendar.enabled === false) throw new Error('课表/日历提醒未启用');
      const sch = requireTimetable(args?.scheme);
      const events = ttSchemeEvents(sch);
      const head = `【${sch.name} · 每周课表】上课日：${sch.weekDays.map(weekdayLabel).join('、')}｜每天 ${sch.periods.length} 节（${sch.periods[0]?.start || '—'} 起）`;
      if (!events.length) return { text: `${head}\n还没有排课：请在设置页课表网格中填写课程。` };
      const blocks = [];
      for (const wd of sch.weekDays) {
        const list = events.filter((e) => e.weekday === wd);
        blocks.push(`${weekdayLabel(wd)}：` + (list.length ? '\n' + list.map((e) => `· ${formatEvent(e)}`).join('\n') : '（无课）'));
      }
      return { text: head + '\n' + blocks.join('\n') };
    }
  });
  register({
    name: T('timetable_current'), description: 'Tell whether a class is happening right now and which class is next for a scheme (default active scheme, current time). Optional date/time overrides for querying another moment.',
    parameters: { type: 'object', properties: { scheme: { type: 'string', description: 'Optional scheme id or name' }, date: { type: 'string', description: 'Optional YYYY-MM-DD or today/tomorrow' }, time: { type: 'string', description: 'Optional HH:MM 24h clock to evaluate instead of now' } }, additionalProperties: false }, output: out,
    async execute(args) {
      if (cfg.calendar.enabled === false) throw new Error('课表/日历提醒未启用');
      const sch = requireTimetable(args?.scheme);
      const base = resolveTtDate(args?.date) || new Date();
      const tOverride = String(args?.time ?? '').trim() ? parseHHMM(args.time, '') : '';
      if (String(args?.time ?? '').trim() && !tOverride) throw new Error('time 格式应为 HH:MM（24 小时制），例如 08:05');
      const nowMin = tOverride ? minutesOf(tOverride) : base.getHours() * 60 + base.getMinutes();
      const clock = tOverride || `${pad2(base.getHours())}:${pad2(base.getMinutes())}`;
      const wd = isoWeekday(base);
      const todayEvents = ttSchemeEvents(sch).filter((e) => e.weekday === wd);
      const cur = todayEvents.find((e) => minutesOf(e.start) <= nowMin && nowMin < minutesOf(e.end));
      const next = todayEvents.find((e) => minutesOf(e.start) > nowMin);
      const lines = [`【${sch.name} · ${clock} 周${'一二三四五六日'[wd - 1]}】`];
      if (cur) {
        lines.push(`· 正在上课：${formatEvent(cur)}（还有 ${minutesOf(cur.end) - nowMin} 分钟下课）`);
      } else {
        lines.push('· 现在没有正在上的课');
      }
      if (next) lines.push(`· 下一节：${formatEvent(next)}（${minutesOf(next.start) - nowMin} 分钟后开始）`);
      else if (!cur) {
        // 找未来 7 天内最近的一节（从明天开始）
        let found = null;
        for (let i = 1; i <= 7 && !found; i += 1) {
          const d = addDays(base, i);
          const list = ttSchemeEvents(sch).filter((e) => e.weekday === isoWeekday(d));
          if (list.length) found = { d, e: list[0] };
        }
        if (found) lines.push(`· 下一节：${found.d.getMonth() + 1}月${found.d.getDate()}日 ${weekdayLabel(isoWeekday(found.d))} ${formatEvent(found.e)}`);
        else lines.push('· 接下来一周都没有排课');
      }
      return { text: lines.join('\n') };
    }
  });

  // 2 学习助手
  register({
    name: T('mistake_add'), description: 'Save a wrong question into this conversation\'s mistake notebook with subject, question, answer and analysis. Automatically schedules an Ebbinghaus review.',
    parameters: { type: 'object', properties: { subject: { type: 'string' }, question: { type: 'string' }, answer: { type: 'string' }, analysis: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } } }, required: ['subject', 'question'], additionalProperties: false }, output: out,
    async execute(args, exec) {
      if (cfg.study.enabled === false) throw new Error('学习助手未启用');
      const subject = String(args?.subject ?? '').trim() || '未分类';
      const question = String(args?.question ?? '').trim();
      if (!question) throw new Error('question 不能为空');
      const s = loadStudy();
      const scope = studyScopeOfExec(exec);
      const now = new Date();
      const item = { id: `ms-${randomUUID().slice(0, 8)}`, scope, subject, question, answer: String(args?.answer ?? '').trim(), analysis: String(args?.analysis ?? '').trim(), tags: Array.isArray(args?.tags) ? args.tags.map(String).slice(0, 10) : [], wrongCount: 1, reviewCount: 0, mastered: false, createdAt: now.getTime(), nextReviewAt: nextReviewAt(1, now) };
      s.mistakes.push(item); saveStudy(s);
      return { text: `已录入错题 [${item.id}]（${subject}），首次复习安排在 ${fmtTime(item.nextReviewAt)}。` };
    }
  });
  register({
    name: T('mistake_list'), description: 'List saved mistakes in this conversation, optionally filtered by subject or only due for review.',
    parameters: { type: 'object', properties: { subject: { type: 'string' }, due_only: { type: 'boolean' }, keyword: { type: 'string' } }, additionalProperties: false }, output: out,
    async execute(args, exec) {
      const scope = studyScopeOfExec(exec);
      const now = Date.now();
      const list = loadStudy().mistakes.filter((x) => x.scope === scope && !x.mastered)
        .filter((x) => !args?.subject || x.subject === String(args.subject).trim())
        .filter((x) => !args?.due_only || (x.nextReviewAt || 0) <= now)
        .filter((x) => !args?.keyword || `${x.question} ${x.tags?.join(' ')}`.includes(String(args.keyword)));
      if (!list.length) return { text: '当前会话没有匹配的错题。' };
      return { text: `当前会话共 ${list.length} 道错题：\n` + list.slice(0, 30).map((x) => `· [${x.id}] ${x.subject}｜${clip(x.question, 40)}｜复习 ${x.mastered ? '已掌握' : fmtTime(x.nextReviewAt)}`).join('\n') };
    }
  });
  register({
    name: T('mistake_review'), description: 'Start a review quiz from due mistakes in this conversation: returns question prompts WITHOUT answers. Use study_check afterwards to grade.',
    parameters: { type: 'object', properties: { subject: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 20 } }, additionalProperties: false }, output: out,
    async execute(args, exec) {
      const scope = studyScopeOfExec(exec);
      const now = Date.now();
      const due = loadStudy().mistakes.filter((x) => x.scope === scope && !x.mastered && (x.nextReviewAt || 0) <= now && (!args?.subject || x.subject === String(args.subject).trim())).slice(0, Math.max(1, Math.min(20, Number(args?.limit) || 5)));
      if (!due.length) return { text: '当前没有到期需要复习的错题。' };
      return { text: `开始复习 ${due.length} 道题（先别看答案）：\n` + due.map((x, i) => `${i + 1}. [${x.id}]（${x.subject}）${clip(x.question, 120)}`).join('\n') + '\n\n答完后把每题 id 和是否答对发给机器人，用 study_check 批改并安排下次复习。' };
    }
  });
  register({
    name: T('study_check'), description: 'Grade a reviewed mistake (correct=true/false). Shows the correct answer/analysis and schedules the next Ebbinghaus review.',
    parameters: { type: 'object', properties: { id: { type: 'string' }, correct: { type: 'boolean' } }, required: ['id', 'correct'], additionalProperties: false }, output: out,
    async execute(args) {
      const s = loadStudy();
      const it = s.mistakes.find((x) => x.id === String(args?.id ?? '').trim());
      if (!it) throw new Error(`没有找到错题 ${args?.id}`);
      const now = new Date();
      const correct = args?.correct === true;
      if (correct) { it.reviewCount = Math.min(REVIEW_INTERVALS.length, (it.reviewCount || 0) + 1); it.nextReviewAt = now.getTime() + REVIEW_INTERVALS[Math.min(REVIEW_INTERVALS.length - 1, it.reviewCount)] * 86400000; if (it.reviewCount >= REVIEW_INTERVALS.length) it.mastered = true; }
      else { it.reviewCount = 0; it.wrongCount = (it.wrongCount || 1) + 1; it.nextReviewAt = nextReviewAt(it.wrongCount, now); }
      saveStudy(s);
      return { text: `【${correct ? '答对' : '答错'}】${it.subject}｜${clip(it.question, 80)}\n正确答案：${it.answer || '（未填写）'}\n解析：${it.analysis || '（未填写）'}\n${it.mastered ? '已连续掌握，移出错题本复习队列 🎉' : `下次复习：${fmtTime(it.nextReviewAt)}`}` };
    }
  });
  register({
    name: T('mistake_mastered'), description: 'Mark a mistake as mastered (no longer scheduled).',
    parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false }, output: out,
    async execute(args) {
      const s = loadStudy(); const it = s.mistakes.find((x) => x.id === String(args?.id ?? '').trim());
      if (!it) throw new Error(`没有找到错题 ${args?.id}`);
      it.mastered = true; saveStudy(s);
      return { text: `已标记 [${it.id}] 为掌握。` };
    }
  });
  register({
    name: T('dictation_make'), description: 'Generate an English dictation / Chinese recitation quiz from the word/poem lists configured in settings (study.words / study.poems) or the argument items (lines like "apple=苹果"). Returns questions and answers.',
    parameters: { type: 'object', properties: { mode: { type: 'string', enum: ['dictation', 'poem'] }, count: { type: 'integer', minimum: 1, maximum: 30 }, items: { type: 'string', description: '可选，每行 题目=答案' } }, additionalProperties: false }, output: out,
    async execute(args) {
      if (cfg.study.enabled === false) throw new Error('学习助手未启用');
      const mode = args?.mode === 'poem' ? 'poem' : 'dictation';
      const raw = String(args?.items ?? (mode === 'poem' ? cfg.study.poems : cfg.study.words) ?? '');
      const pairs = raw.split(/\r?\n/).map((line) => { const i = line.indexOf('='); if (i <= 0) return null; return { q: line.slice(0, i).trim(), a: line.slice(i + 1).trim() }; }).filter((x) => x && x.q && x.a);
      if (!pairs.length) throw new Error(mode === 'poem' ? '还没有古诗文抽背题库，请在设置页「实用增强 → 学习助手」填写「上句=下句」每行一条，或传入 items。' : '还没有英语听写词表，请在设置页「实用增强 → 学习助手」填写「word=中文」每行一条，或传入 items。');
      const count = Math.max(1, Math.min(pairs.length, Number(args?.count) || 10));
      const shuffled = [...pairs].sort(() => Math.random() - 0.5).slice(0, count);
      const qLines = shuffled.map((p, i) => `${i + 1}. ${p.q}`);
      const aLines = shuffled.map((p, i) => `${i + 1}. ${p.a}`);
      return { text: `${mode === 'poem' ? '【古诗文抽背】' : '【英语听写】'}共 ${count} 题\n题目：\n${qLines.join('\n')}\n\n答案（批改用，读题时不要念出来）：\n${aLines.join('\n')}` };
    }
  });

  // 3 安静时段
  register({
    name: T('quiet_status'), description: 'Show quiet hours (免打扰) configuration and whether the quiet window is active right now.',
    parameters: { type: 'object', properties: {}, additionalProperties: false }, output: out,
    async execute() {
      const q = { ...cfg.quiet, ...(state.quietOverride ?? {}) };
      const active = q.enabled && inQuietWindow(new Date(), q.start, q.end);
      return { text: `安静时段：${q.enabled ? '已启用' : '未启用'}｜时间 ${q.start}–${q.end}｜当前${active ? '处于安静时段' : '不在安静时段'}\n非管理员消息${q.blockInbound !== false ? '会被静默忽略' : '仍然处理'}｜管理员${q.allowAdmin !== false ? '不受限制' : '同样受限'}｜冷场冒泡与定时提醒在安静时段跳过。` };
    }
  });
  register({
    name: T('quiet_set'), description: 'Enable/disable or change quiet hours runtime settings (overrides settings page). Admin only.',
    parameters: { type: 'object', properties: { enabled: { type: 'boolean' }, start: { type: 'string' }, end: { type: 'string' }, blockInbound: { type: 'boolean' }, allowAdmin: { type: 'boolean' } }, additionalProperties: false }, output: out,
    async execute(args, exec) {
      requireAdminExec(exec, 'quiet_set');
      const patch = { ...(state.quietOverride ?? {}) };
      if (typeof args?.enabled === 'boolean') patch.enabled = args.enabled;
      if (args?.start !== undefined) patch.start = parseHHMM(args.start, patch.start || cfg.quiet.start);
      if (args?.end !== undefined) patch.end = parseHHMM(args.end, patch.end || cfg.quiet.end);
      if (typeof args?.blockInbound === 'boolean') patch.blockInbound = args.blockInbound;
      if (typeof args?.allowAdmin === 'boolean') patch.allowAdmin = args.allowAdmin;
      state.quietOverride = patch; persist();
      return { text: `安静时段已更新：${JSON.stringify({ ...cfg.quiet, ...patch })}` };
    }
  });

  // 4 存储清理
  register({
    name: T('storage_overview'), description: 'Report disk usage of this bot\'s data directories (knowledge, stickers, memory, tts, exports, downloads, cache…) and mark protected vs cleanable.',
    parameters: { type: 'object', properties: {}, additionalProperties: false }, output: out,
    async execute() {
      const cats = storageCategories();
      const rows = Object.entries(cats).sort((a, b) => b[1].bytes - a[1].bytes);
      const total = rows.reduce((n, [, v]) => n + v.bytes, 0);
      return { text: `${locationSummaryText()}\n\n【存储占用统计】合计 ${fmtBytes(total)}\n` + rows.map(([k, v]) => `· ${k}：${fmtBytes(v.bytes)}（${v.files} 个文件）${v.protected ? '🔒 数据/配置（受保护）' : '🧹 可清理'}\n  ${v.dir}`).join('\n') + '\n清理只支持 tts / exports / downloads / cache，默认不删配置、记忆、表情包、知识库。' };
    }
  });
  register({
    name: T('storage_sync'), description: 'Show current data storage location (local root / cloud dir / fallback status). In cloud mode, immediately sync this bot\'s local data to the cloud mirror; if the cloud dir is missing/unmounted/read-only it falls back to local and reports the error.',
    parameters: { type: 'object', properties: {}, additionalProperties: false }, output: out,
    async execute(_args, exec) {
      if (exec) requireAdminExec(exec, 'storage_sync');
      const r = syncStorage();
      const head = locationSummaryText();
      if (r.notSynced) return { text: `${head}\n本次未同步：${r.reason || '仅本地模式'}` };
      if (r.ok) return { text: `${head}\n本次同步完成：复制 ${r.copied || 0} 个文件（${fmtBytes(r.bytes || 0)}），跳过 ${r.skipped || 0} 个已是最新的文件；本地数据保持不变。` };
      return { text: `${head}\n本次同步未完成：${r.error || '云盘不可用'}。机器人仍正常使用本地目录，云盘恢复后会自动补齐。` };
    }
  });
  register({
    name: T('storage_clean'), description: 'Preview or clean old generated files (tts / exports / downloads / cache) older than N days. dry_run defaults true; set dry_run=false AND confirm=true to actually delete. Protected dirs are never touched.',
    parameters: { type: 'object', properties: { categories: { type: 'array', items: { type: 'string' } }, older_than_days: { type: 'number', minimum: 0, maximum: 3650 }, dry_run: { type: 'boolean' }, confirm: { type: 'boolean' } }, additionalProperties: false }, output: out,
    async execute(args, exec) {
      if (exec) requireAdminExec(exec, 'storage_clean');
      const dryRun = args?.dry_run !== false && args?.confirm !== true;
      const res = cleanStorage({ categories: args?.categories, olderThanDays: args?.older_than_days ?? 0, dryRun });
      if (res.dryRun) return { text: `【清理预览】范围：${res.categories.join('、')}｜保留最近 ${res.olderThanDays} 天\n将删除 ${res.files} 个文件，约 ${res.freedText}\n${res.removed.slice(0, 8).map((p) => `· ${p}`).join('\n')}${res.files > 8 ? '\n…' : ''}\n确认清理请再次调用 storage_clean({ dry_run:false, confirm:true, ... })。` };
      return { text: `【清理完成】删除 ${res.files} 个文件，释放 ${res.freedText}${res.skippedCount ? `，${res.skippedCount} 个失败` : ''}。` };
    }
  });

  // 5 收藏夹
  register({
    name: T('bookmark_save'), description: 'Save a message/text/link into this conversation\'s bookmark / read-later list with optional tags.',
    parameters: { type: 'object', properties: { text: { type: 'string' }, url: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } } }, required: ['text'], additionalProperties: false }, output: out,
    async execute(args, exec) {
      if (cfg.bookmarks.enabled === false) throw new Error('收藏夹未启用');
      const target = targetOfExec(exec); const s = senderInfoOfExec(exec);
      const r = saveBookmark({ text: args?.text, url: args?.url || (/https?:\/\/\S+/.exec(String(args?.text ?? ''))?.[0] ?? ''), tags: args?.tags || [], scope: scopeKeyOf(target), author: s.senderName });
      return { text: r.duplicate ? `已经在收藏夹里（${r.item.id}）` : `已收藏（${r.item.id}）${r.item.tags?.length ? `，标签：${r.item.tags.join('、')}` : ''}` };
    }
  });
  register({
    name: T('bookmark_list'), description: 'List bookmarks in this conversation (or all with scope=all), optionally filtered by tag.',
    parameters: { type: 'object', properties: { scope: { type: 'string' }, tag: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 50 } }, additionalProperties: false }, output: out,
    async execute(args, exec) {
      const target = targetOfExec(exec); const sc = args?.scope === 'all' ? '' : scopeKeyOf(target);
      const list = loadBookmarks().items.filter((x) => !sc || x.scope === sc).filter((x) => !args?.tag || (x.tags || []).includes(String(args.tag))).slice(-Math.max(1, Math.min(50, Number(args?.limit) || 15)));
      if (!list.length) return { text: '收藏夹是空的。在 QQ 里引用一条消息发送「收藏」即可快速收藏。' };
      return { text: `共 ${list.length} 条收藏：\n` + list.map(bookmarkLine).join('\n') };
    }
  });
  register({
    name: T('bookmark_search'), description: 'Full-text search in bookmarks (this conversation by default; scope=all to search all).',
    parameters: { type: 'object', properties: { query: { type: 'string' }, scope: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 50 } }, required: ['query'], additionalProperties: false }, output: out,
    async execute(args, exec) {
      const q = String(args?.query ?? '').trim().toLowerCase(); const sc = args?.scope === 'all' ? '' : scopeKeyOf(targetOfExec(exec));
      const list = loadBookmarks().items.filter((x) => !sc || x.scope === sc).filter((x) => `${x.text} ${x.url} ${(x.tags || []).join(' ')}`.toLowerCase().includes(q)).slice(-Math.max(1, Math.min(50, Number(args?.limit) || 15)));
      return { text: list.length ? `找到 ${list.length} 条收藏：\n` + list.map(bookmarkLine).join('\n') : `没有找到包含「${args?.query}」的收藏。` };
    }
  });
  register({
    name: T('bookmark_export'), description: 'Export bookmarks as a Markdown file into the bot exports directory; returns the file path (send with qqbot_send_file).',
    parameters: { type: 'object', properties: { scope: { type: 'string' } }, additionalProperties: false }, output: out,
    async execute(args, exec) {
      const sc = args?.scope === 'all' ? '' : scopeKeyOf(targetOfExec(exec));
      const items = loadBookmarks().items.filter((x) => !sc || x.scope === sc);
      if (!items.length) return { text: '没有可导出的收藏。' };
      const file = join(cfg.exportsDir, `bookmarks-${dayKey()}.md`);
      const md = `# 消息收藏夹导出\n\n导出时间：${new Date().toLocaleString('zh-CN', { hour12: false })}\n条数：${items.length}\n\n` + items.map((it) => `## ${clip(it.text, 40)}\n\n- ID：${it.id}\n- 时间：${fmtTime(it.createdAt)}${it.url ? `\n- 链接：${it.url}` : ''}${it.tags?.length ? `\n- 标签：${it.tags.join('、')}` : ''}\n- 范围：${it.scope}\n\n${it.text}\n`).join('\n---\n\n');
      writeFileSync(file, md, 'utf8');
      return { text: `已导出 ${items.length} 条收藏：${file}` };
    }
  });
  register({
    name: T('bookmark_remove'), description: 'Remove a bookmark by id.',
    parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false }, output: out,
    async execute(args) {
      const b = loadBookmarks(); const before = b.items.length;
      b.items = b.items.filter((x) => x.id !== String(args?.id ?? '').trim());
      if (b.items.length === before) throw new Error(`没有找到收藏 ${args?.id}`);
      saveBookmarks(b); return { text: `已删除收藏 ${args?.id}` };
    }
  });

  // 6 收集箱
  register({
    name: T('collect_create'), description: 'Create a file/text collection task (homework submission box): title, optional deadline, filename pattern with {name}/{title}, member roster (comma/newline separated) for missing-student checks.',
    parameters: { type: 'object', properties: { title: { type: 'string' }, deadline: { type: 'string', description: 'ISO or YYYY-MM-DD HH:MM' }, pattern: { type: 'string' }, members: { type: 'string' }, target: { type: 'string' } }, required: ['title'], additionalProperties: false }, output: out,
    async execute(args, exec) {
      if (cfg.collect.enabled === false) throw new Error('文件收集箱未启用');
      const target = targetOfExec(exec);
      const c = loadCollect();
      const title = String(args?.title ?? '').trim(); if (!title) throw new Error('title 不能为空');
      const members = splitLines(args?.members || cfg.collect.members).map((x) => x.trim()).filter(Boolean).slice(0, 200);
      let deadline = '';
      if (args?.deadline) { const d = new Date(args.deadline); if (Number.isNaN(d.getTime())) throw new Error('deadline 无法识别，请用 YYYY-MM-DD HH:MM'); deadline = d.toISOString(); }
      const task = { id: `ct-${randomUUID().slice(0, 8)}`, title, scope: scopeKeyOf(target), target: args?.target || '', pattern: String(args?.pattern ?? '').trim() || '{name}_{title}', members, deadline, status: 'open', createdAt: Date.now(), createdBy: senderInfoOfExec(exec).senderName };
      c.tasks.push(task); saveCollect(c);
      return { text: `已创建收集任务 [${task.id}]「${title}」${deadline ? `，截止 ${fmtTime(new Date(deadline))}` : ''}，名单 ${members.length} 人。成员把文件/文字发给机器人并说明提交，或让机器人调用 collect_submit 归档。` };
    }
  });
  register({
    name: T('collect_submit'), description: 'Submit a file (local file_path) or text into an open collection task. Deduplicates by content hash, renames by pattern, archives under the task folder.',
    parameters: { type: 'object', properties: { task_id: { type: 'string' }, name: { type: 'string' }, file_path: { type: 'string' }, text: { type: 'string' } }, additionalProperties: false }, output: out,
    async execute(args, exec) {
      if (cfg.collect.enabled === false) throw new Error('文件收集箱未启用');
      const c = loadCollect(); const target = targetOfExec(exec); const s = senderInfoOfExec(exec);
      const task = resolveTask(c, args?.task_id, target);
      if (task.status !== 'open') throw new Error(`任务「${task.title}」已关闭，不再接收提交`);
      const name = String(args?.name ?? '').trim() || s.senderName || '匿名';
      const dir = taskDir(task); mkdirSync(dir, { recursive: true });
      let data, fileName;
      if (args?.file_path) {
        const src = resolve(String(args.file_path).replace(/^~/, process.env.HOME || '.'));
        if (!existsSync(src) || statSync(src).isDirectory()) throw new Error(`文件不存在：${src}`);
        if (statSync(src).size > 50 * 1024 * 1024) throw new Error('单个提交文件不能超过 50MB');
        data = readFileSync(src);
        const ext = extname(src);
        const safeName = String(task.pattern || '{name}_{title}').replace(/\{name\}/g, name).replace(/\{title\}/g, task.title).replace(/[\\/:*?"<>|]/g, '_');
        fileName = extname(safeName) ? safeName : safeName + ext;
      } else if (args?.text) {
        data = Buffer.from(String(args.text), 'utf8');
        fileName = `${name}.txt`;
      } else throw new Error('需要 file_path 或 text');
      const hash = createHash('sha256').update(data).digest('hex');
      if (c.submissions.some((x) => x.taskId === task.id && x.hash === hash && x.name === name)) return { text: `${name} 已经提交过相同内容，未重复归档。` };
      const dest = join(dir, fileName);
      writeFileSync(dest, data);
      const sub = { id: `sub-${randomUUID().slice(0, 8)}`, taskId: task.id, name, fileName, filePath: dest, size: data.length, hash, submittedAt: Date.now() };
      c.submissions.push(sub); saveCollect(c);
      return { text: `已归档 ${name} 的提交：${fileName}（${fmtBytes(data.length)}），任务「${task.title}」当前 ${c.submissions.filter((x) => x.taskId === task.id).length} 份。` };
    }
  });
  register({
    name: T('collect_status'), description: 'Show collection tasks (default: open tasks in this conversation) with submissions count, deadline and missing members.',
    parameters: { type: 'object', properties: { task_id: { type: 'string' } }, additionalProperties: false }, output: out,
    async execute(args, exec) {
      const c = loadCollect(); const sc = scopeKeyOf(targetOfExec(exec));
      const tasks = args?.task_id ? [resolveTask(c, args.task_id)] : c.tasks.filter((t) => t.status === 'open' && (t.scope === sc || !t.scope)).slice(-10);
      if (!tasks.length) return { text: '当前没有进行中的收集任务。' };
      return { text: tasks.map((t) => {
        const subs = c.submissions.filter((x) => x.taskId === t.id);
        const missing = collectMissing(c, t);
        return `【${t.id}】${t.title}｜${t.status === 'open' ? '进行中' : '已关闭'}${t.deadline ? `｜截止 ${fmtTime(new Date(t.deadline))}` : ''}\n已收 ${subs.length} 份${t.members?.length ? `｜未交 ${missing.length} 人：${missing.join('、') || '无'}` : ''}\n${subs.slice(-8).map((x) => `· ${x.name}：${x.fileName}（${fmtBytes(x.size)}）`).join('\n')}`;
      }).join('\n\n') };
    }
  });
  register({
    name: T('collect_missing'), description: 'List members who have not submitted for a collection task.',
    parameters: { type: 'object', properties: { task_id: { type: 'string' } }, additionalProperties: false }, output: out,
    async execute(args, exec) {
      const c = loadCollect(); const task = resolveTask(c, args?.task_id, targetOfExec(exec));
      if (!task.members?.length) return { text: '该任务没有设置成员名单，可在创建任务时填写 members 或在设置页填写默认名单。' };
      const missing = collectMissing(c, task);
      return { text: missing.length ? `「${task.title}」未交 ${missing.length} 人：${missing.join('、')}` : `「${task.title}」全员已交 🎉` };
    }
  });
  register({
    name: T('collect_remind'), description: 'Send a reminder message to the task conversation listing missing members.',
    parameters: { type: 'object', properties: { task_id: { type: 'string' }, target: { type: 'string' } }, additionalProperties: false }, output: out,
    async execute(args, exec) {
      const c = loadCollect(); const task = resolveTask(c, args?.task_id, targetOfExec(exec));
      const missing = collectMissing(c, task);
      const target = targetTo(args?.target || task.target || cfg.collect.target, targetOfExec(exec));
      if (!target) throw new Error('没有可用的提醒目标');
      const text = `📥 提醒：「${task.title}」${task.deadline ? `将于 ${fmtTime(new Date(task.deadline))} 截止` : '尚未截止'}${task.members?.length ? `，尚未提交（${missing.length}）：${missing.join('、') || '无人'}` : '，请尽快提交'}。`;
      const ok = await sendTo(target, text);
      return { text: ok ? `已发送提醒到 ${target.scope}:${target.targetId}` : '提醒发送失败（未配置发送通道）' };
    }
  });
  register({
    name: T('collect_pack'), description: 'Pack all submissions of a collection task into a ZIP file in the exports directory; returns the zip path (send with qqbot_send_file).',
    parameters: { type: 'object', properties: { task_id: { type: 'string' } }, additionalProperties: false }, output: out,
    async execute(args, exec) {
      const c = loadCollect(); const task = resolveTask(c, args?.task_id, targetOfExec(exec));
      const subs = c.submissions.filter((x) => x.taskId === task.id);
      if (!subs.length) return { text: '该任务还没有任何提交，无法打包。' };
      const files = subs.filter((s) => existsSync(s.filePath)).map((s) => ({ name: `${s.name}/${s.fileName}`, data: readFileSync(s.filePath) }));
      if (!files.length) return { text: '提交记录对应的文件都已不存在，无法打包。' };
      const zipName = `collect-${task.title.replace(/[\\/:*?"<>|]/g, '_')}-${dayKey()}.zip`;
      const file = join(cfg.exportsDir, zipName);
      writeFileSync(file, makeZip(files));
      return { text: `已打包 ${files.length} 份提交：${file}` };
    }
  });
  register({
    name: T('collect_close'), description: 'Close a collection task so it no longer accepts submissions.',
    parameters: { type: 'object', properties: { task_id: { type: 'string' } }, required: ['task_id'], additionalProperties: false }, output: out,
    async execute(args) {
      const c = loadCollect(); const task = c.tasks.find((x) => x.id === args.task_id);
      if (!task) throw new Error(`没有找到收集任务 ${args.task_id}`);
      task.status = 'closed'; task.closedAt = Date.now(); saveCollect(c);
      return { text: `已关闭收集任务 [${task.id}]「${task.title}」` };
    }
  });

  // 7 模型兜底 + 预算
  register({
    name: T('model_guard_status'), description: 'Show model fallback chain, cooldown states and budget circuit breaker status.',
    parameters: { type: 'object', properties: {}, additionalProperties: false }, output: out,
    async execute() {
      const cands = modelGuardCandidates();
      const now = Date.now();
      const lines = cands.length ? cands.map((c, i) => { const label = `${c.provider || '默认'}/${c.model || '默认'}`; const until = state.failedRoutes[label]; return `· ${i === 0 ? '主' : `备${i}`} ${label}${until && until > now ? `（冷却中，至 ${fmtTime(until)}）` : ''}`; }).join('\n') : '（未配置，将使用宿主默认模型）';
      const bc = budgetCheck();
      return { text: `【模型故障兜底】${cfg.modelGuard.enabled ? '已启用' : '未启用'}\n${lines}\n冷却时长：${cfg.modelGuard.cooldownMinutes} 分钟｜超时：${cfg.modelGuard.timeoutMs} ms\n\n【预算熔断】${cfg.budget.enabled ? '已启用' : '未启用'}${bc.exceeded ? '（已超限）' : ''}\n今日 ${bc.daily.cost.toFixed(4)} / ${bc.daily.limit || '未设'} ${bc.currency}｜本月 ${bc.monthly.cost.toFixed(4)} / ${bc.monthly.limit || '未设'} ${bc.currency}` };
    }
  });
  register({
    name: T('model_guard_chat'), description: 'Call the configured primary auxiliary LLM and automatically fall back to backup models on timeout/rate-limit/error. Uses modelGuard.primary / fallbacks from settings.',
    parameters: { type: 'object', properties: { prompt: { type: 'string' }, max_tokens: { type: 'integer', minimum: 1, maximum: 4000 } }, required: ['prompt'], additionalProperties: false }, output: out,
    async execute(args) {
      if (cfg.modelGuard.enabled === false) throw new Error('模型故障兜底未启用');
      const cands = modelGuardCandidates();
      if (!cands.length) {
        const res = await completeText(ctx, String(args?.prompt ?? ''), { maxTokens: Number(args?.max_tokens) || 800, timeoutMs: cfg.modelGuard.timeoutMs, plugin: 'qqbot-pro' });
        if (!res.ok) throw new Error(`模型调用失败：${res.error}`);
        return { text: res.text };
      }
      const res = await runWithFallback({ candidates: cands, state, call: (c) => c.provider || c.model ? callLLMExplicit(String(args?.prompt ?? ''), c, Number(args?.max_tokens) || 800) : completeText(ctx, String(args?.prompt ?? ''), { maxTokens: Number(args?.max_tokens) || 800, timeoutMs: cfg.modelGuard.timeoutMs, plugin: 'qqbot-pro' }), cooldownMs: cfg.modelGuard.cooldownMinutes * 60000 });
      persist();
      if (!res.ok) throw new Error(`全部模型调用失败：${res.error}`);
      return { text: `${res.fallback ? `[已自动切换备用模型 ${res.used}]\n` : ''}${res.text}` };
    }
  });
  register({
    name: T('budget_status'), description: 'Show today/month estimated model cost against configured budget limits and whether the circuit breaker is triggered.',
    parameters: { type: 'object', properties: {}, additionalProperties: false }, output: out,
    async execute() {
      const bc = budgetCheck();
      return { text: `【模型预算】${cfg.budget.pauseOnExceed ? '超限时暂停普通消息' : '仅记录不拦截'}｜自动降级：${cfg.budget.degrade !== false ? '开' : '关'}（预警比例 ${Math.round((cfg.budget.degradeRatio || 0.8) * 100)}%，建议便宜模型：${cfg.budget.cheapModel || '未设置'}）\n当前状态：${bc.level === 'exceeded' ? '已超限' : bc.level === 'degrade' ? '降级预警中' : '正常'}（用量 ${Math.round((bc.ratio || 0) * 100)}%）\n今日：${bc.daily.cost.toFixed(4)} / ${bc.daily.limit || '未设'} ${bc.currency}${bc.dailyHit ? '（已超限）' : ''}\n本月：${bc.monthly.cost.toFixed(4)} / ${bc.monthly.limit || '未设'} ${bc.currency}${bc.monthlyHit ? '（已超限）' : ''}\n单价取自「翻译与用量 → 用量费用面板」设置，数据来自本机 usage.json。` };
    }
  });

  // 8 习惯打卡
  register({
    name: T('habit_checkin'), description: 'Check in for today for the current group habit tracker and return the current streak.',
    parameters: { type: 'object', properties: { name: { type: 'string' } }, additionalProperties: false }, output: out,
    async execute(args, exec) {
      if (cfg.habit.enabled === false) throw new Error('习惯打卡未启用');
      const target = targetOfExec(exec); const s = senderInfoOfExec(exec);
      const userId = s.senderId || `user:${target?.targetId || 'me'}`;
      const res = habitCheckin({ scope: scopeKeyOf(target), userId, name: String(args?.name ?? '').trim() || s.senderName || '我' });
      return { text: res.already ? `今天已经打过卡了（连续 ${res.streak} 天）` : `打卡成功！已连续 ${res.streak} 天，最佳 ${res.best} 天，累计 ${res.total} 次` };
    }
  });
  register({
    name: T('habit_status'), description: 'Show today\'s check-in status and streak leaderboard for the current group.',
    parameters: { type: 'object', properties: {}, additionalProperties: false }, output: out,
    async execute(_args, exec) {
      const board = habitBoard(scopeKeyOf(targetOfExec(exec)));
      if (!board.total) return { text: '当前群还没有人打卡。发送「打卡」即可开始，或让管理员用 habit_backfill 补卡。' };
      return { text: `【今日打卡 ${board.today}】${board.checkedToday.length}/${board.total} 人完成\n` + board.ranking.slice(0, 15).map((u, i) => `${i + 1}. ${u.name}｜连续 ${u.streak} 天｜最佳 ${u.best}｜累计 ${u.total}`).join('\n') };
    }
  });
  register({
    name: T('habit_backfill'), description: 'Admin-only: backfill a check-in for a member on a past date (YYYY-MM-DD), e.g. 补卡.',
    parameters: { type: 'object', properties: { user: { type: 'string', description: '成员昵称' }, date: { type: 'string', description: 'YYYY-MM-DD，默认昨天' } }, required: ['user'], additionalProperties: false }, output: out,
    async execute(args, exec) {
      requireAdminExec(exec, 'habit_backfill');
      const target = targetOfExec(exec); const scope = scopeKeyOf(target);
      const name = String(args?.user ?? '').trim(); if (!name) throw new Error('user 不能为空');
      const date = args?.date ? String(args.date) : dayKey(addDays(new Date(), -1));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('date 格式应为 YYYY-MM-DD');
      const h = loadHabits(); const users = h.groups[scope]?.users ?? {};
      let userId = Object.keys(users).find((k) => users[k].name === name);
      if (!userId) userId = `name:${name}`;
      const res = habitCheckin({ scope, userId, name, date, backfill: true });
      return { text: res.already ? `${name} 在 ${date} 已经打过卡` : `已为 ${name} 补卡 ${date}，当前连续 ${res.streak} 天` };
    }
  });

  // 9 远程控制桥工具
  register({
    name: T('remote_status'), description: 'Show the Android remote-control bridge status: listening address, paired device count, allowed capabilities and safety switches.',
    parameters: { type: 'object', properties: {}, additionalProperties: false }, output: out,
    async execute() {
      const st = remoteStatus();
      return { text: `【安卓远程控制桥】${st.listening ? '运行中' : '未监听'}${st.error ? `（${st.error}）` : ''}\n地址：http://${st.host}:${st.port}\n已配对设备：${st.devices} 个\n允许命令：${(st.capabilities || []).join('、')}\n安全开关：allowShell=${cfg.remote.allowShell ? '开' : '关'}｜allowWrite=${cfg.remote.allowWrite ? '开' : '关'}\n配对码请让管理员调用 remote_pair_code 生成（6 位、10 分钟有效）。` };
    }
  });
  register({
    name: T('remote_pair_code'), description: 'Admin-only: generate a one-time 6-digit pairing code (valid 10 minutes) for the Android app to POST /api/pair. Returns the bridge URL and current LAN hint.',
    parameters: { type: 'object', properties: {}, additionalProperties: false }, output: out,
    async execute(_args, exec) {
      requireAdminExec(exec, 'remote_pair_code');
      if (!bridge) throw new Error('远程控制桥未启用（请在设置页「实用增强 → 安卓远程控制」打开）');
      const code = newPairCode();
      state.pair = { code, expiresAt: Date.now() + 10 * 60000 };
      persist();
      audit('remote.pair_code', { expiresAt: state.pair.expiresAt });
      return { text: `安卓配对码：${code}（10 分钟内有效，仅可使用一次）\n桥接地址：http://${cfg.remote.host === '0.0.0.0' ? '本机局域网IP' : cfg.remote.host}:${remoteStatus().port}\n在安卓 App 中填写地址和配对码完成配对，App 会拿到设备令牌（Bearer）。` };
    }
  });
  register({
    name: T('remote_devices'), description: 'Admin-only: list paired Android devices or revoke one by device_id.',
    parameters: { type: 'object', properties: { action: { type: 'string', enum: ['list', 'revoke'] }, device_id: { type: 'string' } }, additionalProperties: false }, output: out,
    async execute(args, exec) {
      requireAdminExec(exec, 'remote_devices');
      if (args?.action === 'revoke') {
        const id = String(args?.device_id ?? '').trim(); const before = state.devices.length;
        state.devices = state.devices.filter((d) => d.id !== id);
        if (state.devices.length === before) throw new Error(`没有找到已配对设备 ${id}`);
        persist(); audit('remote.revoke', { deviceId: id });
        return { text: `已撤销设备 ${id} 的访问令牌。` };
      }
      if (!state.devices.length) return { text: '还没有配对过安卓设备。用 remote_pair_code 生成配对码，在 App 里配对。' };
      return { text: `已配对设备 ${state.devices.length} 个：\n` + state.devices.map((d) => `· ${d.id}｜${d.name}｜配对 ${fmtTime(d.createdAt)}｜最近请求 ${d.lastSeenAt ? fmtTime(d.lastSeenAt) : '从未'}`).join('\n') };
    }
  });
  register({
    name: T('remote_audit'), description: 'Admin-only: show recent remote-control command audit entries.',
    parameters: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 50 } }, additionalProperties: false }, output: out,
    async execute(args, exec) {
      requireAdminExec(exec, 'remote_audit');
      const rows = state.remoteHistory.slice(-Math.max(1, Math.min(50, Number(args?.limit) || 20))).reverse();
      if (!rows.length) return { text: '还没有远程命令记录。' };
      return { text: '【远程控制审计】最近记录：\n' + rows.map((r) => `· ${r.at}｜${r.deviceName || r.deviceId}｜${r.command}｜${r.ok ? '成功' : '失败'}｜${r.ip}`).join('\n') };
    }
  });
  register({
    name: T('pro_help'), description: 'List all features provided by the 实用增强 (pro) module and which tools to use.',
    parameters: { type: 'object', properties: {}, additionalProperties: false }, output: out,
    async execute() {
      return { text: `实用增强工具一览：\n· 课表/日历：calendar_add / calendar_list / calendar_today / calendar_import_ics / calendar_remove；多方案网格课表：timetable_schemes / timetable_day / timetable_week / timetable_current\n· 学习助手：mistake_add / mistake_list / mistake_review / study_check / mistake_mastered / dictation_make\n· 安静时段：quiet_status / quiet_set\n· 存储清理：storage_overview / storage_clean\n· 收藏夹：引用消息发「收藏」，或 bookmark_save / bookmark_list / bookmark_search / bookmark_export / bookmark_remove\n· 文件收集箱：collect_create / collect_submit / collect_status / collect_missing / collect_remind / collect_pack / collect_close\n· 模型兜底与预算：model_guard_status / model_guard_chat / budget_status\n· 习惯打卡：群内发关键词「打卡」，或 habit_checkin / habit_status / habit_backfill\n· 安卓远程控制：remote_status / remote_pair_code / remote_devices / remote_audit（HTTP 桥默认 127.0.0.1:${cfg.remote.port}）` };
    }
  });

  logger.info?.(`${TAG} 工具已注册（日历/课表方案/学习助手/安静时段/存储清理/收藏夹/收集箱/模型兜底/打卡/安卓远程控制）`);
  const isQuietNow = (now = new Date()) => {
    const q = { ...cfg.quiet, ...(state.quietOverride ?? {}) };
    return q.enabled === true && inQuietWindow(now, q.start, q.end);
  };
  return {
    tickOnce,
    preInbound,
    isQuietNow,
    isAdminExec,
    storageCategories,
    syncStorage,
    locationInfo,
    budgetCheck,
    handleRemoteCommand,
    get remoteBridge() { return bridge; },
    get settings() { return cfg; },
    dispose() { disposed = true; stopManagedTimer(timer); void remoteService?.deactivate?.(); }
  };
}

export default { name, inject, apply, resolveSettings };
