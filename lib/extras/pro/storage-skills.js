/**
 * 存储位置：中国移动云盘官方 Skill 云盘按需接入
 * （注：夸克网盘 Skill 存储选项已按用户要求彻底移除；若历史 state.json 或配置残留旧的云盘标识，读取时静默归一化为 local，写入接口拒绝）
 *
 * 硬约束实现说明：
 *  1. 默认不安装、不预下载：本模块 import 与 status 查询不下载任何文件；只有「确认选择」弹窗确认后（confirmed=true）才进入安装。
 *  2. 按需安装：从 SkillHub 官方商店接口下载官方 Skill 包（@org-vt43r0t0/cm-cloud-manage）。
 *  3. 安装前查重：扫描 ~/.dsh/skills、~/.agents/skills、项目 .dsh/.agents/skills、./skills（官方 CLI 默认目录）、插件 skills 目录及
 *     官方锁文件 .skills_store_lock.json；命中同名/同 ID 一律直接复用，绝不重装、绝不写入或覆盖已安装目录里的文件。
 *  4. 异常回退：下载失败、解压失败、授权失败/超时、用户主动取消、云盘连不上或不可写时，全部中文原因提示并写回 selectedProvider='local'
 *     自动回退本地存储；机器人读写本地主目录，永不因云盘故障卡死流程。
 *  5. 状态展示：返回「未安装 / 已安装 / 已授权可用」三档与是否需要额外下载的说明。
 *  6. 保留现状：切回本地时，绝不删除/卸载已安装 Skill 目录，也绝不自动解绑用户其它入口的授权。
 *
 * 多机器人隔离：每个机器人独立 botStorageRoot（~/.dsh-qqbot/bots/<appId>/storage-skills/）：
 *  直接只读执行已装 Skill 的 scripts（不在 Skill 目录写文件），HOME/USERPROFILE/XDG_CACHE_HOME 指向各自 cm-home
 *  （官方 default profile 的 storage_backend=file 加密凭据落在各自 <HOME>/.cmcloud 下，不碰系统钥匙串）。
 */
import { spawn } from '../../process/child-processes.js';
import {
  existsSync, mkdirSync, readFileSync, readdirSync,
  renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { unzipSync, zipSync } from 'fflate';
import { PLUGIN_HOME } from '../../shared/dirs.js';
import { resolveBotDataDir, safeAppId } from '../../shared/bot-storage.js';
import { renderQrSvgDataUrl } from '../../setup/qr-svg.js';

const SKILLHUB_API = 'https://api.skillhub.cn';
const LOCKFILE_NAME = '.skills_store_lock.json';
const STATE_FILE_NAME = 'state.json';
const JOB_TTL_MS = 30 * 60 * 1000;
const MAX_ZIP_BYTES = 80 * 1024 * 1024;
const MAX_UNZIP_BYTES = 250 * 1024 * 1024;

export const STORAGE_DRIVE_PROVIDERS = [
  {
    id: 'cmcloud',
    label: '中国移动云盘（移动云盘）',
    optionLabel: '中国移动云盘（移动云盘 · 官方 Skill · 按需安装）',
    skillName: '中国移动云盘Skill',
    slug: 'cm-cloud-manage',
    publicSlug: 'cm-cloud-manage',
    orgHandle: 'org-vt43r0t0',
    canonicalName: '@org-vt43r0t0/cm-cloud-manage',
    canonicalSkillId: '',
    runtimeLabel: 'Python 3.10+（首次运行由官方脚本自动在用户隔离缓存目录准备 Python 库）',
    approxSizeText: 'Skill 包约 834KB（自带 Python 脚本，无需再下载 CLI 包）',
  },
];

const PROVIDER_MAP = new Map(STORAGE_DRIVE_PROVIDERS.map((p) => [p.id, p]));

export function getStorageDriveProvider(id) {
  const p = PROVIDER_MAP.get(String(id || '').trim());
  if (!p) throw new Error('不支持的存储云盘类型（可选 local / cmcloud）');
  return p;
}
export function isStorageDriveId(id) {
  return id === 'local' || PROVIDER_MAP.has(id);
}

/** 把内部异常转成一行用户可读的中文说明（去掉堆栈与内部堆栈帧） */
export function friendlyError(err, fallback = '操作失败，请稍后重试') {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const line = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0] || '';
  if (!line) return fallback;
  if (/ENOENT.*python|spawn.*python/i.test(line)) return '未找到可用的 Python 解释器（移动云盘官方 Skill 需要 Python 3.10+）';
  return line.slice(0, 320);
}

function subDirAllowed(name) {
  return Boolean(name) && !name.startsWith('.') && name !== '@org-b6kzcl68' && name !== '@org-vt43r0t0';
}
function cleanDirname(input) {
  return String(input ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
}
function insideDir(child, parent) {
  const rel = relative(resolve(parent), resolve(child));
  return rel === '' || (!rel.startsWith('..') && !rel.startsWith(sep) && !isAbsolute(rel));
}
function atomicWriteJson(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  renameSync(tmp, file);
}

// ───────────────────────── 目录与状态读写 ─────────────────────────

export function botStorageRoot(cfg = {}, opts = {}) {
  if (opts.botStorageRoot) return resolve(opts.botStorageRoot);
  if (cfg.appId || opts.useBotStorageDir !== false) {
    return resolveBotDataDir('storage-skills', cfg.appId || 'default', { migrateLegacy: false });
  }
  return join(PLUGIN_HOME, 'bots', safeAppId(cfg.appId || 'default'), 'storage-skills');
}
function stateFilePath(cfg = {}, opts = {}) {
  return join(botStorageRoot(cfg, opts), STATE_FILE_NAME);
}

const DEFAULT_STATE = Object.freeze({
  version: 1,
  selectedProvider: 'local', // 用户最后确认选择的存储位置（local / cmcloud）
  effectiveProvider: 'local', // 实际生效的存储位置（回退时恒为 local）
  fallbackReason: '', // 最近一次自动回退原因（中文）
  lastFallbackAt: 0,
  installedRecords: {}, // provider -> { dir, reused, version, installedAt }（仅记录，绝不作为删除依据）
  authCache: {}, // provider -> { authorized, writable, accountName, checkedAt, error }
  lastSync: null, // { provider, at, ok, filename, bytes, error }
});

export function readStorageSkillState(cfg = {}, opts = {}) {
  try {
    const p = stateFilePath(cfg, opts);
    if (!existsSync(p)) return structuredClone(DEFAULT_STATE);
    const raw = JSON.parse(readFileSync(p, 'utf8'));
    const st = { ...structuredClone(DEFAULT_STATE), ...(raw && typeof raw === 'object' ? raw : {}) };
    if (!isStorageDriveId(st.selectedProvider)) st.selectedProvider = 'local';
    if (!isStorageDriveId(st.effectiveProvider)) st.effectiveProvider = 'local';
    // 防御：effective 与 selected 不一致或显式回退时以本地为准，保证可用
    if (st.selectedProvider === 'local' || st.effectiveProvider === 'local') {
      if (st.selectedProvider !== 'local') { st.selectedProvider = 'local'; st.effectiveProvider = 'local'; }
    }
    if (st.selectedProvider === 'local') st.effectiveProvider = 'local';
    return st;
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

export function writeStorageSkillState(cfg = {}, patch = {}, opts = {}) {
  const next = { ...readStorageSkillState(cfg, opts), ...patch, updatedAt: Date.now() };
  atomicWriteJson(stateFilePath(cfg, opts), next);
  return next;
}

/** 供 pro 定时任务 / 存储工具查询当前生效的 Skill 云盘存储位置（纯本地文件读取，不联网、不安装） */
export function getEffectiveStorageProvider(cfg = {}, opts = {}) {
  const st = readStorageSkillState(cfg, opts);
  return st.selectedProvider === 'local' ? 'local' : (st.effectiveProvider === st.selectedProvider ? st.selectedProvider : 'local');
}

/** 异常自动回退本地：保留已安装 Skill 不卸载、保留已授权凭据不删除 */
export function fallbackToLocalStorage(cfg = {}, reason = '云盘不可用', opts = {}) {
  const msg = friendlyError(reason, '云盘不可用');
  const st = writeStorageSkillState(cfg, {
    selectedProvider: 'local',
    effectiveProvider: 'local',
    fallbackReason: msg,
    lastFallbackAt: Date.now(),
  }, opts);
  try { opts.logger?.warn?.(`[storage-skills] 云盘存储已自动回退本地（appId=${cfg.appId || 'default'}）：${msg}`); } catch { /* ignore */ }
  return st;
}

/** 用户主动切回本地存储（保留已安装 Skill 与授权，不卸载） */
export function selectLocalStorage(cfg = {}, opts = {}) {
  return writeStorageSkillState(cfg, {
    selectedProvider: 'local',
    effectiveProvider: 'local',
    fallbackReason: '',
  }, opts);
}

// ───────────────────────── 本地 Skill 查重 ─────────────────────────

export function defaultDshHome(opts = {}) {
  if (opts.dshHome) return resolve(opts.dshHome);
  if (process.env.DSH_HOME && process.env.DSH_HOME.trim()) return resolve(process.env.DSH_HOME.trim());
  return join(homedir(), '.dsh');
}

/** 扫描本地已安装 Skill 的候选根目录（覆盖 DSH 用户级、agents 级、官方 SkillHub CLI 默认 ./skills 及插件自管目录） */
export function listLocalSkillRoots(opts = {}) {
  const extra = [
    ...(opts.installRoot ? [resolve(String(opts.installRoot))] : []),
    ...(process.env.QQBOT_SKILL_INSTALL_ROOT && process.env.QQBOT_SKILL_INSTALL_ROOT.trim() ? [resolve(process.env.QQBOT_SKILL_INSTALL_ROOT.trim())] : []),
  ];
  if (Array.isArray(opts.skillRoots)) return [...new Set([...opts.skillRoots.map((p) => resolve(String(p))), ...extra])];
  const home = homedir();
  const cwd = opts.cwd || process.cwd();
  const roots = [
    join(defaultDshHome(opts), 'skills'),
    join(home, '.agents', 'skills'),
    join(cwd, '.dsh', 'skills'),
    join(cwd, '.agents', 'skills'),
    join(cwd, 'skills'),
    join(PLUGIN_HOME, 'skills'),
  ];
  if (opts.includeProjectRoots === false) {
    return [...new Set([...roots.filter((p) => !p.startsWith(resolve(cwd) + sep) || p === join(defaultDshHome(opts), 'skills')), ...extra].map((p) => resolve(p)))];
  }
  return [...new Set([...roots, ...extra].map((p) => resolve(p)))];
}

/** 插件新装 Skill 的首选根目录：DSH 用户级 skills 目录（DSH 也能直接发现并加载该 Skill） */
export function preferredInstallRoot(opts = {}) {
  if (opts.installRoot) return resolve(opts.installRoot);
  if (process.env.QQBOT_SKILL_INSTALL_ROOT && process.env.QQBOT_SKILL_INSTALL_ROOT.trim()) return resolve(process.env.QQBOT_SKILL_INSTALL_ROOT.trim());
  return join(defaultDshHome(opts), 'skills');
}

function parseFrontmatterMeta(skillDir) {
  try {
    const f = join(skillDir, 'SKILL.md');
    if (!existsSync(f) || !statSync(f).isFile()) return null;
    const text = readFileSync(f, 'utf8').slice(0, 30000);
    const m = text.match(/^\uFEFF?---\s*\r?\n([\s\S]*?)\r?\n---/);
    if (!m) return { version: '' };
    const block = m[1];
    const pick = (key) => {
      const r = new RegExp(`^${key}:\\s*['"]?([^'\\r\\n#]+?)['"]?\\s*$`, 'm');
      const hit = block.match(r);
      return hit ? hit[1].trim() : '';
    };
    const canon = block.match(/canonicalSkillId:\s*['"]?([^'"\r\n}]+)['"]?/);
    return {
      name: pick('name'),
      slug: pick('slug'),
      version: pick('version').replace(/^["']|["']$/g, ''),
      canonicalSkillId: canon ? canon[1].trim() : '',
      rawBlock: block,
    };
  } catch {
    return null;
  }
}

/** 判断某个本地目录是否就是要找的官方 Skill（同名或同 ID，且排除其它冒充的 @org 命名空间） */
export function isMatchingSkillDir(dir, provider, opts = {}) {
  if (!dir || !existsSync(dir)) return false;
  let st;
  try { st = statSync(dir); } catch { return false; }
  if (!st.isDirectory()) return false;
  const baseName = basename(dir).toLowerCase();
  const meta = parseFrontmatterMeta(dir);
  const canonMatch = Boolean(provider.canonicalSkillId && meta?.canonicalSkillId === provider.canonicalSkillId);
  const nameMatch = Boolean(meta && [meta.name, meta.slug].some((v) => String(v || '').toLowerCase() === provider.slug.toLowerCase()));
  // 目录名精确匹配公开 slug 时，也认（有些安装器目录就是 skill 名但 frontmatter 用了别名）
  const baseMatch = baseName === provider.slug.toLowerCase() && Boolean(meta || existsSync(join(dir, 'scripts')));
  if (!canonMatch && !nameMatch && !baseMatch) return false;
  // 若目录位于 @org-... 命名空间目录下，命名空间必须是官方 orgHandle（防止其它同名第三方冒充）——除非 canonicalSkillId 精确命中官方
  const segs = cleanDirname(dir).split('/');
  const nsSeg = segs.find((s) => s.startsWith('@org-'));
  if (nsSeg && nsSeg !== `@${provider.orgHandle}` && !canonMatch && meta?.canonicalSkillId) return false;
  if (nsSeg && nsSeg !== `@${provider.orgHandle}` && !canonMatch && !opts.allowUnknownNsUnderOrg) return false;
  return true;
}

/**
 * 在本地查找已安装的同一个官方 Skill（同名或同 ID）。
 * 命中则返回 { installed: true, dir, version, source: 'lockfile'|'dir', matchedBy }，调用方直接复用，绝不修改/覆盖该目录。
 */
export function findLocalInstalledSkill(providerId, opts = {}) {
  const provider = getStorageDriveProvider(providerId);
  const roots = listLocalSkillRoots(opts);
  const candidates = [];

  for (const root of roots) {
    try { if (!existsSync(root) || !statSync(root).isDirectory()) continue; } catch { continue; }

    // 1) 官方 SkillHub CLI 锁文件 .skills_store_lock.json
    try {
      const lockPath = join(root, LOCKFILE_NAME);
      if (existsSync(lockPath)) {
        const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
        const entries = lock && typeof lock.skills === 'object' && lock.skills ? Object.entries(lock.skills) : [];
        for (const [key, meta] of entries.slice(0, 1000)) {
          const m = meta && typeof meta === 'object' ? meta : {};
          const byCanonical = key === provider.canonicalName || m.canonicalName === provider.canonicalName;
          const byPublic = m.publicSlug === provider.publicSlug || m.internalSlug === provider.publicSlug;
          const byNs = (m.namespace?.handle === provider.orgHandle || m.namespace?.canonicalName === provider.canonicalName) &&
            (m.publicSlug === provider.slug || String(key).endsWith(`/${provider.slug}`));
          if (byCanonical || byPublic || byNs) {
            const target = m.installDir && isAbsolute(String(m.installDir)) ? resolve(String(m.installDir)) : resolve(root, key);
            if (insideDir(target, root) || opts.allowExternalLockInstallDir) {
              candidates.push({ dir: target, source: 'lockfile', matchedBy: key });
            }
          }
        }
      }
    } catch { /* 锁文件损坏时跳过，继续扫目录 */ }

    // 2) 目录结构扫描（直接子目录 + 一层 @scope 子目录）
    try {
      const entries = readdirSync(root, { withFileTypes: true }).slice(0, 400);
      for (const e of entries) {
        if (!e.isDirectory() && !e.isSymbolicLink()) continue;
        if (e.name.startsWith('.')) continue;
        const p = join(root, e.name);
        if (e.name.startsWith('@')) {
          // 官方社区包布局 <root>/<orgHandle>/<skillName>
          if (e.name !== `@${provider.orgHandle}`) continue;
          try {
            for (const sub of readdirSync(p, { withFileTypes: true }).slice(0, 100)) {
              if (!sub.isDirectory() && !sub.isSymbolicLink()) continue;
              const sp = join(p, sub.name);
              if (sub.name.toLowerCase() === provider.slug.toLowerCase() || isMatchingSkillDir(sp, provider, opts)) {
                candidates.push({ dir: sp, source: 'dir', matchedBy: `${e.name}/${sub.name}` });
                break;
              }
            }
          } catch { /* ignore */ }
        } else {
          // 所有直接子目录都读 frontmatter：即使文件夹被改过名，只要 SKILL.md name/slug 同名或 canonicalSkillId 同 ID 也算已装
          if (subDirAllowed(e.name) && (e.name.toLowerCase() === provider.slug.toLowerCase() || isMatchingSkillDir(join(root, e.name), provider, opts))) {
            candidates.push({ dir: join(root, e.name), source: 'dir', matchedBy: e.name });
          }
        }
      }
    } catch { /* ignore */ }
  }

  for (const c of candidates) {
    if (existsSync(c.dir) && isMatchingSkillDir(c.dir, provider, opts)) {
      const meta = parseFrontmatterMeta(c.dir);
      return {
        installed: true, reused: true, dir: resolve(c.dir), version: meta?.version || '',
        name: meta?.name || provider.slug, source: c.source, matchedBy: c.matchedBy,
      };
    }
  }
  return { installed: false, reused: false, dir: '', version: '', source: '', matchedBy: '' };
}

// ───────────────────────── 纯 Node 下载与 zip 安全解压 ─────────────────────────

export async function fetchBuffer(url, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 60000;
  const maxBytes = opts.maxBytes ?? MAX_ZIP_BYTES;
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new Error('当前运行环境不支持网络下载（缺少 fetch）');
  const u = new URL(url);
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('下载地址协议不合法');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  timer.unref?.();
  try {
    const res = await fetchImpl(u, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: { 'User-Agent': 'dsh-qqbot-ultra/storage-skills', Accept: opts.accept || 'application/zip,application/octet-stream,*/*' },
    });
    if (!res.ok) throw new Error(`下载服务器返回 HTTP ${res.status}（可能是网络波动或商店服务暂时不可用）`);
    const reader = res.body?.getReader ? res.body.getReader() : null;
    if (!reader) {
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > maxBytes) throw new Error('下载文件体积超过安全上限，已中止');
      return { buffer: buf, headers: res.headers };
    }
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      total += chunk.length;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch { /* ignore */ }
        throw new Error('下载文件体积超过安全上限，已中止');
      }
      chunks.push(chunk);
    }
    return { buffer: Buffer.concat(chunks, total), headers: res.headers };
  } catch (err) {
    if (err?.name === 'AbortError') throw new Error(`下载超时（${Math.round(timeoutMs / 1000)} 秒），请检查网络后重试`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function safeZipRelPath(name) {
  const norm = String(name).replace(/\\/g, '/');
  if (!norm || norm.startsWith('/') || /^[A-Za-z]:/.test(norm)) throw new Error(`压缩包含不安全的绝对路径：${norm.slice(0, 80)}`);
  const parts = norm.split('/').filter((p) => p !== '');
  if (parts.some((p) => p === '..')) throw new Error(`压缩包含目录穿越路径：${norm.slice(0, 80)}`);
  return parts.join('/');
}

/** 将 zip buffer 安全解压到 destDir；stripToSkillRoot=true 时自动剥掉外层包装目录，让 SKILL.md 落在目标根 */
export function extractZipBufferSafe(buffer, destDir, opts = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4 || buffer.readUInt32LE(0) !== 0x04034b50) {
    throw new Error('下载到的文件不是有效的 zip 压缩包（可能被拦截或返回了错误页）');
  }
  let files;
  try { files = unzipSync(new Uint8Array(buffer)); }
  catch (err) { throw new Error(`解压压缩包失败：${friendlyError(err, 'zip 格式损坏')}`); }
  const entries = Object.entries(files).filter(([k]) => !k.endsWith('/'));
  if (entries.length > 5000) throw new Error('压缩包文件数量异常过多，已中止');
  let totalSize = 0;
  for (const [, data] of entries) totalSize += data.length;
  if (totalSize > MAX_UNZIP_BYTES) throw new Error('解压后总大小超过安全上限，已中止');

  let stripPrefix = '';
  if (opts.stripToSkillRoot !== false) {
    const skEntry = entries.map(([k]) => safeZipRelPath(k)).find((k) => k === 'SKILL.md' || k.endsWith('/SKILL.md'));
    if (skEntry && skEntry !== 'SKILL.md') stripPrefix = skEntry.slice(0, skEntry.length - 'SKILL.md'.length);
  }

  mkdirSync(destDir, { recursive: true });
  let written = 0;
  for (const [rawKey, data] of entries) {
    const relAll = safeZipRelPath(rawKey);
    let rel = relAll;
    if (stripPrefix) {
      if (!relAll.startsWith(stripPrefix)) continue;
      rel = relAll.slice(stripPrefix.length);
    }
    if (!rel) continue;
    const dest = resolve(destDir, rel);
    if (!insideDir(dest, destDir)) throw new Error('压缩包路径越界，已中止解压');
    if (opts.onlyScripts === true && !rel.startsWith('scripts/')) continue;
    if (opts.onlyScripts === true && rel.endsWith('/')) continue;
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, Buffer.from(data));
    written += 1;
  }
  return { filesWritten: written, totalBytes: totalSize };
}

/** 记录官方 SkillHub 兼容锁文件（合并已有键，不清空其它条目；仅在新装后调用，复用已有目录时不写） */
function recordLockEntry(installRoot, provider, targetDir, version) {
  try {
    const lockPath = join(installRoot, LOCKFILE_NAME);
    let lock = { version: 1, skills: {} };
    if (existsSync(lockPath)) {
      try { const old = JSON.parse(readFileSync(lockPath, 'utf8')); if (old && typeof old === 'object') lock = { ...lock, ...old, skills: { ...(old.skills || {}) } }; } catch { /* ignore */ }
    }
    lock.skills[provider.canonicalName] = {
      name: provider.skillName,
      version: String(version || ''),
      source: 'community',
      namespace: { handle: provider.orgHandle, publicSlug: provider.publicSlug, canonicalName: provider.canonicalName },
      internalSlug: provider.slug,
      publicSlug: provider.publicSlug,
      canonicalName: provider.canonicalName,
      installDir: targetDir,
      installedBy: 'dsh-qqbot-ultra',
      installedAt: new Date().toISOString(),
    };
    atomicWriteJson(lockPath, lock);
  } catch { /* 锁文件写入失败不影响 Skill 目录本体已就绪 */ }
}

/**
 * 按需安装官方 Skill（仅在 confirmed=true 后由任务调用）：
 * 先查重（命中直接复用，不下载）→ 下载 SkillHub 官方 zip → staging 解压并校验 SKILL.md → 目标已存在再查重复用 → 原子落盘。
 */
export async function installOfficialSkillIfNeeded(providerId, opts = {}) {
  const provider = getStorageDriveProvider(providerId);
  if (opts.confirmed !== true) throw new Error('尚未确认选择安装：已拒绝执行下载或安装');
  const existing = findLocalInstalledSkill(providerId, opts);
  if (existing.installed) return { ...existing, downloaded: false };

  const { buffer } = await fetchBuffer(opts.downloadUrl || `${SKILLHUB_API}/api/v1/download?slug=${encodeURIComponent(provider.publicSlug)}&namespace=${encodeURIComponent(provider.orgHandle)}`, {
    timeoutMs: opts.downloadTimeoutMs ?? 90000,
    maxBytes: MAX_ZIP_BYTES,
    fetchImpl: opts.fetchImpl,
  });

  const rootsToTry = [preferredInstallRoot(opts)];
  if (!opts.installRoot) {
    const fallbackRoot = join(PLUGIN_HOME, 'skills');
    if (!rootsToTry.includes(fallbackRoot)) rootsToTry.push(fallbackRoot);
  }

  let lastErr = null;
  for (const baseRoot of rootsToTry) {
    const installRoot = baseRoot;
    const staging = join(installRoot, `.staging-${provider.slug}-${randomUUID().slice(0, 8)}`);
    let targetDir = join(installRoot, provider.publicSlug);
    try {
      mkdirSync(installRoot, { recursive: true });
      rmSync(staging, { recursive: true, force: true });
      extractZipBufferSafe(buffer, staging, { stripToSkillRoot: true });
      if (!existsSync(join(staging, 'SKILL.md'))) throw new Error('官方压缩包内缺少 SKILL.md，不是有效的 Skill 包');
      const meta = parseFrontmatterMeta(staging);
      if (meta?.name && meta.name.toLowerCase() !== provider.slug.toLowerCase() && meta.name.toLowerCase() !== provider.publicSlug.toLowerCase()) {
        throw new Error(`压缩包内 Skill 名称（${meta.name}）与目标官方 Skill（${provider.slug}）不一致，已拒绝安装`);
      }
      const version = meta?.version || '';
      // 解压后再次查重：若期间已被别处装好，直接复用而不覆盖
      const recheck = findLocalInstalledSkill(providerId, opts);
      if (recheck.installed) {
        rmSync(staging, { recursive: true, force: true });
        return { ...recheck, downloaded: false };
      }
      if (existsSync(targetDir)) {
        // 同名目标目录已存在但非本 Skill：绝不覆盖，交给下一个候选根目录（如插件自管 skills 目录）
        if (isMatchingSkillDir(targetDir, provider)) {
          rmSync(staging, { recursive: true, force: true });
          return { installed: true, reused: true, downloaded: false, dir: targetDir, version: parseFrontmatterMeta(targetDir)?.version || '', source: 'dir', matchedBy: provider.publicSlug };
        }
        lastErr = new Error(`目标目录已存在同名但非官方 Skill 的文件夹（为保护数据未覆盖）：${targetDir}`);
        rmSync(staging, { recursive: true, force: true });
        continue;
      }
      renameSync(staging, targetDir);
      recordLockEntry(installRoot, provider, targetDir, version);
      return {
        installed: true, reused: false, downloaded: true, dir: targetDir, version,
        name: meta?.name || provider.slug, source: 'skillhub', matchedBy: provider.canonicalName,
      };
    } catch (err) {
      lastErr = err;
      try { rmSync(staging, { recursive: true, force: true }); } catch { /* ignore */ }
      if (err && /拒绝安装|不是有效|缺少 SKILL\.md|同名但非官方/.test(err.message || '')) throw err;
    }
  }
  if (lastErr && /同名但非官方 Skill/.test(lastErr.message)) throw lastErr;
  throw new Error(`下载成功但安装目录不可写：${friendlyError(lastErr, '请检查磁盘权限或剩余空间')}`);
}

// ───────────────────────── 异步子进程执行（不阻塞宿主事件循环） ─────────────────────────

function killProcessTree(child) {
  if (!child || child.exitCode !== null || child.signalCode) return;
  const pid = child.pid;
  try {
    if (process.platform === 'win32' && pid) {
      const tk = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      tk.unref?.();
    } else if (pid) {
      try { process.kill(-pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* ignore */ } }
    }
  } catch { try { child.kill('SIGKILL'); } catch { /* ignore */ } }
}

/** 异步 spawn：stdin 一律关闭（防止官方 CLI 人工确认提示阻塞），超时杀整棵进程树，支持后台任务取消 */
export function runCommandAsync(cmd, args, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 90000;
  return new Promise((resolvePromise) => {
    let child;
    try {
      child = spawn(cmd, args, {
        cwd: opts.cwd,
        env: opts.env || process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        detached: process.platform !== 'win32',
      });
    } catch (err) {
      resolvePromise({ code: -1, stdout: '', stderr: '', error: friendlyError(err, '进程启动失败') });
      return;
    }
    if (opts.job) opts.job.activeChild = child;
    let stdout = '';
    let stderr = '';
    let finished = false;
    let killTimer = null;
    const finish = (code, errorText) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      if (opts.job && opts.job.activeChild === child) opts.job.activeChild = null;
      resolvePromise({ code, stdout, stderr, error: errorText || '', cancelled: Boolean(opts.job?.cancelRequested) });
    };
    const timer = setTimeout(() => {
      killProcessTree(child);
      finish(-9, `命令执行超时（超过 ${Math.round(timeoutMs / 1000)} 秒），已自动终止`);
    }, timeoutMs);
    timer.unref?.();
    const cancelPoll = opts.job ? setInterval(() => {
      if (opts.job.cancelRequested) {
        killProcessTree(child);
        finish(-15, '用户已取消本次操作');
      }
    }, 600) : null;
    if (cancelPoll) cancelPoll.unref?.();
    const origFinish = finish;
    // 确保取消轮询随 finish 一并清理
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { if (stdout.length < 32 * 1024 * 1024) stdout += d; });
    child.stderr.on('data', (d) => { if (stderr.length < 16 * 1024 * 1024) stderr += d; });
    child.on('error', (e) => {
      if (cancelPoll) clearInterval(cancelPoll);
      origFinish(-1, e.code === 'ENOENT' ? '进程不存在或不可执行' : friendlyError(e, '进程启动失败'));
    });
    child.on('close', (code) => {
      if (cancelPoll) clearInterval(cancelPoll);
      origFinish(typeof code === 'number' ? code : -1, '');
    });
  });
}

// ───────────────────────── 移动云盘官方 Skill 运行与授权 ─────────────────────────

async function detectPython(opts = {}) {
  if (opts.pythonBin) return { cmd: opts.pythonBin, prefix: [] };
  if (opts._cachedPython) return opts._cachedPython;
  if (detectPython._cached && Date.now() - detectPython._cachedAt < 10 * 60 * 1000) return detectPython._cached;
  const candidates = process.platform === 'win32'
    ? [{ cmd: process.env.QQBOT_PYTHON || 'python', prefix: [] }, { cmd: 'py', prefix: ['-3'] }, { cmd: 'python3', prefix: [] }]
    : [{ cmd: process.env.QQBOT_PYTHON || 'python3', prefix: [] }, { cmd: 'python', prefix: [] }];
  for (const c of candidates) {
    if (!c.cmd) continue;
    const r = await runCommandAsync(c.cmd, [...c.prefix, '-c', 'import sys;print("%d.%d" % sys.version_info[:2])'], { timeoutMs: 15000, ...opts });
    if (r.code === 0 && /^\d+\.\d+/.test(r.stdout.trim())) {
      const [maj, min] = r.stdout.trim().split('.').map(Number);
      if (maj >= 3 && min >= 10) {
        detectPython._cached = c;
        detectPython._cachedAt = Date.now();
        return c;
      }
    }
  }
  throw new Error('未找到 Python 3.10 及以上版本：中国移动云盘官方 Skill 需要 Python 3.10+ 才能运行。已保留本地存储可用。');
}

function cmcloudBotEnv(cfg = {}, opts = {}) {
  const cmHome = join(botStorageRoot(cfg, opts), 'cm-home');
  for (const d of [cmHome, join(cmHome, '.cache'), join(cmHome, '.config'), join(cmHome, '.local')]) {
    try { mkdirSync(d, { recursive: true }); } catch { /* ignore */ }
  }
  return {
    ...process.env,
    HOME: cmHome,
    USERPROFILE: cmHome,
    XDG_CONFIG_HOME: join(cmHome, '.config'),
    XDG_CACHE_HOME: join(cmHome, '.cache'),
    LOCALAPPDATA: join(cmHome, 'AppData', 'Local'),
    CMCLOUD_AGENT_CODE: 'doubao_work',
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
    PYTHONDONTWRITEBYTECODE: '1', // 不在已安装 Skill 目录写 __pycache__，保证复用目录零改动
    CMCLOUD_SOCKET_TIMEOUT: '30',
  };
}

function parseCmcloudEnvelope(stdout, stderr, status, errorText) {
  const text = String(stdout || '');
  // 官方 CLI 输出单一 JSON 文档（可能有前后日志行）：找第一个 { 到最后一个 } 解析
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(text.slice(start, end + 1)); } catch { /* fallthrough */ }
    for (let i = end; i > start; i--) {
      if (text[i] === '}') {
        try { return JSON.parse(text.slice(start, i + 1)); } catch { /* try earlier */ }
      }
    }
  }
  const detail = String(errorText || stderr || '').trim().split(/\r?\n/).filter(Boolean).slice(-2).join(' ').slice(0, 200);
  throw new Error(`中国移动云盘官方 CLI 未返回有效结果（退出码 ${status}）${detail ? `：${detail}` : ''}`);
}

/** 只读执行已安装移动云盘 Skill 的脚本（PYTHONDONTWRITEBYTECODE=1，不往 Skill 目录写任何文件；凭据走 per-bot HOME） */
async function cmcloudRunSkill(cfg, scriptName, scriptArgs, opts = {}) {
  const found = opts.skillDir ? { installed: true, dir: opts.skillDir } : findLocalInstalledSkill('cmcloud', opts);
  if (!found.installed) throw new Error('中国移动云盘官方 Skill 尚未安装到本地');
  const file = join(found.dir, 'scripts', scriptName);
  if (!existsSync(file)) throw new Error(`已安装的移动云盘 Skill 缺少脚本 ${scriptName}（目录：${found.dir}），请检查本地 Skill 包是否完整`);
  const py = await detectPython(opts);
  const args = [...py.prefix, file, ...scriptArgs];
  if (!args.includes('--format')) args.push('--format', 'json');
  const run = await runCommandAsync(py.cmd, args, {
    cwd: join(found.dir, 'scripts'),
    env: cmcloudBotEnv(cfg, opts),
    timeoutMs: opts.timeoutMs ?? 90000,
    job: opts.job,
  });
  if (run.cancelled) return { cancelled: true, status: 'CANCELLED' };
  const env = parseCmcloudEnvelope(run.stdout, run.stderr, run.code, run.error);
  return { envelope: env, code: run.code };
}

function cmcloudEnvelopeError(env, prefix = '中国移动云盘操作失败') {
  const code = env?.error?.code ? `（${env.error.code}）` : '';
  const msg = env?.error?.message || env?.status || '未知错误';
  return new Error(`${prefix}：${friendlyError(msg)}${code}`);
}

async function cmcloudAuthStatusCheck(cfg, opts = {}) {
  // 按官方 auth.md：授权与否只看真实业务/取票返回；agent info 是只读业务命令，内部自动取票并返回专属目录信息
  const { envelope: env } = await cmcloudRunSkill(cfg, 'cm_cloud_agent_api.py', ['info'], { ...opts, timeoutMs: 45000 });
  if (env.status === 'SUCCESS' || env.status === 'EMPTY') {
    const d = env.data || {};
    return { authorized: true, status: 'SUCCESS', accountName: String(d.displayName || '移动云盘'), rootRef: String(d.dedicatedRoot?.rootRef || ''), message: '中国移动云盘已授权' };
  }
  if (env.status === 'AUTH_REQUIRED') {
    return { authorized: false, status: 'AUTH_REQUIRED', accountName: '', message: '尚未完成中国移动云盘授权' };
  }
  const errCode = env.error?.code || '';
  return { authorized: false, status: 'ERROR', accountName: '', error: cmcloudEnvelopeError(env, '连接移动云盘失败').message, errorCode: errCode };
}

async function cmcloudStartAuthFlow(cfg, opts = {}) {
  // 首次 auth login 可能触发官方 dependency_bootstrap 自动安装 Python 依赖到隔离缓存（90s pip 上限），给足 150s 并由后台任务轮询
  const { envelope: env } = await cmcloudRunSkill(cfg, 'cm_cloud_auth_api.py', ['login'], { ...opts, timeoutMs: 150000 });
  if (env.status === 'SUCCESS') {
    const st = await cmcloudAuthStatusCheck(cfg, opts);
    if (st.authorized) return { ...st, message: '中国移动云盘已授权，无需重复扫码' };
  }
  if (env.status === 'AUTH_REQUIRED') {
    const d = env.data || {};
    const authPageUrl = typeof d.authPageUrl === 'string' ? d.authPageUrl : '';
    let qrImageDataUri = typeof d.qrImageDataUri === 'string' && d.qrImageDataUri.startsWith('data:image/') ? d.qrImageDataUri : '';
    if (!qrImageDataUri && authPageUrl) {
      try { qrImageDataUri = await renderQrSvgDataUrl(authPageUrl); } catch { /* ignore */ }
    }
    if (!authPageUrl && !qrImageDataUri) throw new Error('移动云盘官方 CLI 未返回授权链接，请稍后重试');
    return {
      authorized: false, status: 'AUTH_REQUIRED', authPageUrl, qrImageDataUri,
      message: '请使用中国移动云盘 App 扫描二维码，或点击链接打开官方授权页完成登录授权，然后点下方「我已完成授权」。',
    };
  }
  throw cmcloudEnvelopeError(env, '获取移动云盘授权入口失败');
}

// 官方 v3.0.1 计划确认（plan + operation confirm-execute）执行写操作
async function cmcloudExecuteWritePlan(cfg, planEnv, opts = {}) {
  const d = planEnv.data || {};
  const opRef = d.operationRef || planEnv.operationRef || '';
  const planHash = d.planHash || planEnv.planHash || '';
  if (!opRef || !planHash) throw new Error('移动云盘返回的确认计划缺少 operationRef/planHash');
  const { envelope: done } = await cmcloudRunSkill(cfg, 'cm_cloud_operation_api.py', [
    'confirm-execute', '--operation-ref', opRef, '--plan-hash', planHash, '--confirmation', 'CONFIRM',
  ], { ...opts, timeoutMs: 180000 });
  if (done.status !== 'SUCCESS') throw cmcloudEnvelopeError(done, '移动云盘写入执行失败');
  return done;
}

async function cmcloudUploadFile(cfg, localFilePath, opts = {}) {
  // 1. 获取专属根目录 rootRef（个人云写操作按官方规则落在专属目录内，绝不触碰用户其它目录）
  const { envelope: infoEnv } = await cmcloudRunSkill(cfg, 'cm_cloud_agent_api.py', ['info'], { ...opts, timeoutMs: 45000 });
  if (infoEnv.status === 'AUTH_REQUIRED') throw new Error('中国移动云盘授权已失效，请重新扫码授权');
  if (infoEnv.status !== 'SUCCESS' && infoEnv.status !== 'EMPTY') throw cmcloudEnvelopeError(infoEnv, '读取移动云盘专属目录失败');
  const rootRef = String(infoEnv.data?.dedicatedRoot?.rootRef || '');
  if (!rootRef) throw new Error('移动云盘未返回智能体专属目录（无法确认可写落点）');

  // 2. 生成上传冻结计划
  const planArgs = ['upload', '--localFile', localFilePath, '--destinationRef', rootRef, '--overwritePolicy', 'rename'];
  const { envelope: planEnv } = await cmcloudRunSkill(cfg, 'cm_cloud_files_api.py', planArgs, { ...opts, timeoutMs: 120000 });
  if (planEnv.status === 'AUTH_REQUIRED') throw new Error('中国移动云盘授权已失效，请重新扫码授权');
  if (planEnv.status === 'CONFIRMATION_REQUIRED') {
    const done = await cmcloudExecuteWritePlan(cfg, planEnv, opts);
    return { ok: true, rootRef, result: done.data || {} };
  }
  if (planEnv.status === 'SUCCESS') return { ok: true, rootRef, result: planEnv.data || {} };
  throw cmcloudEnvelopeError(planEnv, '上传到移动云盘失败');
}

// ───────────────────────── 授权统一封装 + 可写探测 + 备份同步 ─────────────────────────

async function activeAuthStatus(cfg, providerId, opts = {}) {
  getStorageDriveProvider(providerId);
  return cmcloudAuthStatusCheck(cfg, opts);
}
async function activeStartAuth(cfg, providerId, opts = {}) {
  getStorageDriveProvider(providerId);
  return cmcloudStartAuthFlow(cfg, opts);
}

/**
 * 真实可写探测：向云盘默认备份落点上传一个很小的健康标记 JSON（不删用户文件、不覆盖业务文件）。
 * 探测成功才允许把该云盘置为「已授权可用」并启用。
 */
export async function probeCloudDriveWritable(cfg = {}, providerId, opts = {}) {
  getStorageDriveProvider(providerId);
  const tmpDir = join(botStorageRoot(cfg, opts), 'probe-tmp');
  mkdirSync(tmpDir, { recursive: true });
  const filePath = join(tmpDir, `qqbot-storage-health-${Date.now()}.json`);
  try {
    writeFileSync(filePath, JSON.stringify({
      plugin: 'dsh-qqbot-ultra', provider: providerId, bot: safeAppId(cfg.appId || 'default'), checkedAt: new Date().toISOString(),
    }), 'utf8');
    await cmcloudUploadFile(cfg, filePath, opts);
    return { ok: true, target: '移动云盘智能体专属目录', message: '连接与写入探测通过' };
  } catch (err) {
    return { ok: false, error: friendlyError(err, '云盘不可写或连接失败') };
  } finally {
    try { rmSync(filePath, { force: true }); } catch { /* ignore */ }
  }
}

function collectSmallFilesForZip(rootDir, opts = {}) {
  const maxFiles = opts.maxFiles ?? 2500;
  const maxTotalBytes = opts.maxTotalBytes ?? 60 * 1024 * 1024;
  const maxSingleBytes = opts.maxSingleBytes ?? 12 * 1024 * 1024;
  const skipNames = new Set(['cache', 'tmp', 'temp', 'storage-skills', '__pycache__', 'node_modules', '.git']);
  const out = [];
  let total = 0;
  const walk = (dir, relBase) => {
    if (out.length >= maxFiles || total >= maxTotalBytes) return;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (out.length >= maxFiles || total >= maxTotalBytes) break;
      if (skipNames.has(e.name) || e.name.startsWith('.staging-')) continue;
      const abs = join(dir, e.name);
      const rel = relBase ? `${relBase}/${e.name}` : e.name;
      if (e.isSymbolicLink()) continue; // 不打包符号链接，避免越界读取
      if (e.isDirectory()) { walk(abs, rel); continue; }
      if (!e.isFile()) continue;
      try {
        const st = statSync(abs);
        if (st.size > maxSingleBytes || total + st.size > maxTotalBytes) continue;
        out[rel] = new Uint8Array(readFileSync(abs));
        total += st.size;
      } catch { /* 跳过并发删除/不可读文件 */ }
    }
  };
  walk(rootDir, '');
  return { files: out, count: Object.keys(out).length, totalBytes: total };
}

/**
 * 把当前机器人的本地小数据文件打包为 zip 快照上传到已启用的官方 Skill 云盘。
 * 失败（断连/超时/不可写/授权过期）时自动回退本地存储并记录中文原因，绝不抛出未处理异常或阻塞机器人主流程。
 */
export async function syncStorageDriveToCloud(cfg = {}, providerId, opts = {}) {
  const provider = getStorageDriveProvider(providerId);
  const localRoot = resolve(String(cfg.botDataDir || opts.botDataDir || join(botStorageRoot(cfg, opts), '..', 'pro')));
  const tmpFile = join(botStorageRoot(cfg, opts), 'sync-tmp', `qqbot-${provider.slug}-backup-${Date.now()}.zip`);
  try {
    // 同步前确认当前仍处于该云盘模式（未被人切换回本地）
    if (getEffectiveStorageProvider(cfg, opts) !== providerId && !opts.allowDuringEnable) {
      return { ok: true, skipped: true, reason: `当前生效存储已不是${provider.label}，跳过同步` };
    }
    if (!existsSync(localRoot)) mkdirSync(localRoot, { recursive: true });
    const { files, count } = collectSmallFilesForZip(localRoot);
    files['backup-manifest.json'] = new TextEncoder().encode(JSON.stringify({
      plugin: 'dsh-qqbot-ultra', botAppId: safeAppId(cfg.appId || 'default'), provider: providerId, createdAt: new Date().toISOString(), fileCount: count,
    }, null, 2));
    const zipped = zipSync(files, { level: 6 });
    mkdirSync(dirname(tmpFile), { recursive: true });
    writeFileSync(tmpFile, Buffer.from(zipped));

    try {
      await cmcloudUploadFile(cfg, tmpFile, opts);
    } catch (err) {
      const msg = friendlyError(err, '上传快照到移动云盘失败');
      const st = fallbackToLocalStorage(cfg, `${provider.label}同步失败/不可写，已自动回退本地存储：${msg}`, opts);
      return { ok: false, fallback: true, fallbackReason: st.fallbackReason, error: msg };
    }
    const lastSync = { provider: providerId, at: Date.now(), ok: true, filename: basename(tmpFile), bytes: zipped.length, error: '' };
    const prev = readStorageSkillState(cfg, opts);
    writeStorageSkillState(cfg, {
      lastSync,
      fallbackReason: prev.fallbackReason && prev.selectedProvider === 'local' ? prev.fallbackReason : '',
    }, opts);
    return { ok: true, filename: basename(tmpFile), bytes: zipped.length, filesPacked: count, message: `已上传备份快照到${provider.label}（${(zipped.length / 1024).toFixed(1)} KB）` };
  } catch (err) {
    const msg = friendlyError(err, `${provider.label}同步异常`);
    const st = fallbackToLocalStorage(cfg, `${provider.label}存储不可用，已自动回退本地存储：${msg}`, opts);
    return { ok: false, fallback: true, fallbackReason: st.fallbackReason, error: msg };
  } finally {
    try { rmSync(tmpFile, { force: true }); } catch { /* ignore */ }
  }
}

// ───────────────────────── 状态总览（只读、秒回、绝不下载安装） ─────────────────────────

export async function getStorageSkillOverview(cfg = {}, opts = {}) {
  const st = readStorageSkillState(cfg, opts);
  const providers = [];
  for (const p of STORAGE_DRIVE_PROVIDERS) {
    const found = findLocalInstalledSkill(p.id, opts);
    const auth = st.authCache?.[p.id] || null;
    const installedByPlugin = st.installedRecords?.[p.id] || null;
    // 若记录里的目录后来已被用户卸载/移走，以当前磁盘查重为准
    let statusLevel = 'not_installed';
    if (found.installed) {
      statusLevel = auth?.authorized === true && auth?.writable === true ? 'authorized' : 'installed';
    }
    const needsDownload = !found.installed;
    let downloadNote = '';
    if (needsDownload) {
      downloadNote = `需额外下载（默认不预装；选中并确认后才从官方 Skill 商店下载，${p.approxSizeText}）`;
    } else if (installedByPlugin && installedByPlugin.dir === found.dir) {
      downloadNote = '已下载到本地（按需安装；切换存储位置不会卸载）';
    } else {
      downloadNote = '本地已安装（直接复用，无需重复下载）';
    }
    providers.push({
      id: p.id, label: p.label, optionLabel: p.optionLabel, skillName: p.skillName,
      slug: p.slug, canonicalName: p.canonicalName, canonicalSkillId: p.canonicalSkillId || '',
      statusLevel,
      statusLabel: statusLevel === 'not_installed' ? '未安装' : (statusLevel === 'installed' ? '已安装' : '已授权可用'),
      needsDownload, downloadNote,
      approxSizeText: p.approxSizeText, runtimeLabel: p.runtimeLabel,
      installedDir: found.dir, version: found.version || '', reusedLocal: Boolean(found.installed && !installedByPlugin),
      accountName: auth?.accountName || '', lastCheckedAt: auth?.checkedAt || 0,
      authError: auth?.error || '',
    });
  }
  const effectiveProvider = getEffectiveStorageProvider(cfg, opts);
  const effectiveLabel = effectiveProvider === 'local'
    ? '本地存储'
    : (STORAGE_DRIVE_PROVIDERS.find((x) => x.id === effectiveProvider)?.label || effectiveProvider);
  return {
    appId: cfg.appId || 'default',
    selectedProvider: st.selectedProvider,
    effectiveProvider, effectiveLabel,
    fallbackReason: st.fallbackReason || '',
    lastFallbackAt: st.lastFallbackAt || 0,
    lastSync: st.lastSync || null,
    defaultIsLocal: true,
    uninstallOnSwitch: false,
    providers,
  };
}

// ───────────────────────── 后台任务（避免长耗时安装/上传导致宿主 RPC 断连） ─────────────────────────

const jobs = new Map();

function jobKey(appId) {
  return safeAppId(appId || 'default');
}
function pruneJobs() {
  const now = Date.now();
  for (const [id, j] of jobs) {
    if (now - j.startedAt > JOB_TTL_MS) jobs.delete(id);
  }
}

export function startStorageSkillJob(cfg = {}, kind, providerId, opts = {}) {
  pruneJobs();
  const appId = jobKey(cfg.appId);
  // 同类任务并发去重：防止连点「确认选择」重复触发下载安装
  if (kind !== 'selectLocal') {
    for (const j of jobs.values()) {
      if (j.appId === appId && j.kind === kind && (j.providerId || '') === (providerId || '') && j.status === 'running') {
        return { jobId: j.id, started: false, alreadyRunning: true };
      }
    }
  }
  const job = {
    id: `skj-${randomUUID().slice(0, 12)}`, appId, kind, providerId: providerId || '',
    status: 'running', stage: 'starting', message: '正在准备…',
    startedAt: Date.now(), finishedAt: 0, cancelRequested: false, activeChild: null, result: null, error: '',
  };
  jobs.set(job.id, job);

  const setStage = (stage, message) => {
    job.stage = stage;
    job.message = message;
  };
  const runFn = opts.runFn || defaultJobRunner(cfg, kind, providerId, opts);

  // 异步执行，不阻塞 RPC 返回
  Promise.resolve()
    .then(() => runFn(job, setStage))
    .then((result) => {
      if (job.status !== 'running') return;
      job.status = 'done';
      job.result = result;
      job.stage = result && result.enabled ? 'done' : (result && result.ok === false ? 'failed-soft' : 'done');
      job.message = result?.message || (result?.ok === false ? (result.error || '操作未完成') : '操作完成');
      job.finishedAt = Date.now();
    })
    .catch((err) => {
      if (job.status !== 'running') return;
      const msg = friendlyError(err, '操作失败');
      job.status = 'done'; // 用 done + result.ok=false 传递业务失败与回退原因，避免前端收到 RPC 内部栈
      job.result = { ok: false, error: msg, fallbackToLocal: kind !== 'authEntryOnly' };
      if (kind !== 'cancelOnly' && providerId) {
        try { fallbackToLocalStorage(cfg, `中国移动云盘操作未完成，已自动回退本地存储：${msg}`, opts); } catch { /* ignore */ }
      }
      job.stage = 'error';
      job.message = msg;
      job.finishedAt = Date.now();
    });
  return { jobId: job.id, started: true, alreadyRunning: false };
}

export function getStorageSkillJob(cfg = {}, jobId = '') {
  const j = jobs.get(String(jobId || ''));
  if (!j || j.appId !== jobKey(cfg.appId)) return null;
  return {
    jobId: j.id, kind: j.kind, providerId: j.providerId, status: j.status, stage: j.stage,
    message: j.message, startedAt: j.startedAt, finishedAt: j.finishedAt, result: j.result,
  };
}

export function cancelStorageSkillJob(cfg = {}, jobId = '', opts = {}) {
  const j = jobs.get(String(jobId || ''));
  if (!j || j.appId !== jobKey(cfg.appId)) return { cancelled: false };
  j.cancelRequested = true;
  if (j.activeChild) killProcessTree(j.activeChild);
  return { cancelled: true };
}

/** 把「已授权 + 可写」写进缓存并启用该云盘 */
async function verifyAndEnableCloudDrive(cfg, providerId, job, opts) {
  const setStage = opts.setStage || (() => {});
  const auth = await activeAuthStatus(cfg, providerId, { ...opts, job });
  const prev = readStorageSkillState(cfg, opts);
  if (!auth.authorized) {
    writeStorageSkillState(cfg, {
      authCache: { ...(prev.authCache || {}), [providerId]: { authorized: false, writable: false, checkedAt: Date.now(), error: auth.error || auth.message || '未授权' } },
    }, opts);
    return { ok: true, enabled: false, authorized: false, authError: auth.error || '', message: auth.error || auth.message || '尚未完成授权' };
  }
  setStage('probing', '授权已通过，正在做云盘可写性实测…');
  const probe = await probeCloudDriveWritable(cfg, providerId, { ...opts, job });
  const cur = readStorageSkillState(cfg, opts);
  if (probe.cancelled || job?.cancelRequested) {
    selectLocalStorage(cfg, opts);
    return { ok: false, enabled: false, cancelled: true, error: '已取消启用，已保持本地存储' };
  }
  if (!probe.ok) {
    // 已授权但云盘不可写/连不上：按规则自动回退本地，并如实标注授权但不可写（不能显示「已授权可用」）
    const reason = `${probe.error || '云盘连接不上或不可写'}，已自动回退本地存储`;
    writeStorageSkillState(cfg, {
      selectedProvider: 'local', effectiveProvider: 'local', fallbackReason: reason, lastFallbackAt: Date.now(),
      authCache: { ...(cur.authCache || {}), [providerId]: { authorized: true, writable: false, accountName: auth.accountName || '', checkedAt: Date.now(), error: probe.error } },
    }, opts);
    return { ok: false, enabled: false, error: reason, fallbackToLocal: true };
  }
  const enabledState = writeStorageSkillState(cfg, {
    selectedProvider: providerId, effectiveProvider: providerId, fallbackReason: '',
    authCache: { ...(cur.authCache || {}), [providerId]: { authorized: true, writable: true, accountName: auth.accountName || '', checkedAt: Date.now(), error: '' } },
  }, opts);
  return {
    ok: true, enabled: true, authorized: true, accountName: auth.accountName || '',
    provider: providerId, effectiveProvider: enabledState.effectiveProvider,
    message: '中国移动云盘已授权可用，已启用为云盘存储位置',
  };
}

function defaultJobRunner(cfg, kind, providerId, opts) {
  const common = (job) => ({ ...opts, job, logger: opts.logger || cfg.logger });
  return async (job, setStage) => {
    const o = common(job);
    if (kind === 'prepare') {
      if (job.cancelRequested) { selectLocalStorage(cfg, opts); return { ok: false, cancelled: true, error: '已取消，保持本地存储' }; }
      setStage('dedupe', `正在检查本地是否已安装「${getStorageDriveProvider(providerId).slug}」…`);
      const existedBefore = findLocalInstalledSkill(providerId, opts);
      setStage('install', existedBefore.installed
        ? `检测到本地已安装该 Skill，直接复用（不重装、不覆盖）…`
        : '正在从官方 Skill 商店下载并安装官方 Skill…');
      const inst = await installOfficialSkillIfNeeded(providerId, { ...o, confirmed: true });
      if (job.cancelRequested) { selectLocalStorage(cfg, opts); return { ok: false, cancelled: true, error: '已取消安装后续流程，保持本地存储' }; }

      const prev = readStorageSkillState(cfg, opts);
      writeStorageSkillState(cfg, {
        installedRecords: { ...(prev.installedRecords || {}), [providerId]: { dir: inst.dir, reused: Boolean(existedBefore.installed), version: inst.version, installedAt: Date.now() } },
      }, opts);

      setStage('runtime', '正在检查移动云盘运行环境…');
      if (job.cancelRequested) { selectLocalStorage(cfg, opts); return { ok: false, cancelled: true, error: '已取消，保持本地存储' }; }
      setStage('auth-check', '正在检查官方授权状态…');
      // 直接用 auth login 既判状态又能直接拿到未授权时的链接/二维码，减少一次往返
      const firstAuth = await cmcloudStartAuthFlow(cfg, o);
      if (firstAuth.authorized) {
        const vr = await verifyAndEnableCloudDrive(cfg, providerId, job, { ...o, setStage });
        return { ...vr, installed: inst, reused: existedBefore.installed || inst.reused, skillDir: inst.dir };
      }
      return {
        ok: true, enabled: false, authorized: false, needsAuth: true,
        skillDir: inst.dir, reused: existedBefore.installed || inst.reused, installedDir: inst.dir,
        auth: firstAuth, message: `官方 Skill 已${existedBefore.installed ? '复用' : '安装'}就绪，请完成登录授权`,
      };
    }

    if (kind === 'authEntry') {
      setStage('auth-entry', '正在获取官方授权链接与二维码…');
      // 若发现本地状态已经授权，直接进入可写探测与启用
      const st = await activeAuthStatus(cfg, providerId, o);
      if (st.authorized) {
        const vr = await verifyAndEnableCloudDrive(cfg, providerId, job, { ...o, setStage });
        return { ...vr, auth: vr.authorized ? null : await safeStartAuth(cfg, providerId, o) };
      }
      const auth = await activeStartAuth(cfg, providerId, o);
      if (auth.authorized) {
        const vr = await verifyAndEnableCloudDrive(cfg, providerId, job, { ...o, setStage });
        return { ...vr, auth: vr.enabled ? null : auth };
      }
      return { ok: true, enabled: false, authorized: false, auth, message: '已获取官方授权入口' };
    }

    if (kind === 'authVerify') {
      setStage('auth-verify', '正在验证官方授权…');
      if (providerId === 'cmcloud' && opts.checkViaLogin !== false) {
        // 官方口径：auth login 是取票命令，用户扫码确认后再调一次 auth login 即可换取票据
        try {
          const entry = await cmcloudStartAuthFlow(cfg, o);
          if (entry.authorized) {
            const vr = await verifyAndEnableCloudDrive(cfg, providerId, job, { ...o, setStage });
            return { ...vr, message: vr.message };
          }
          // 仍未确认：返回最新二维码，不当作硬失败，不卡流程
          return { ok: true, enabled: false, stillPending: true, auth: entry, message: '尚未检测到授权完成：请确认已在移动云盘 App 点击确认授权；若二维码已过期请重新扫码或点「重新获取授权链接」' };
        } catch (err) {
          const msg = friendlyError(err, '授权确认失败');
          selectLocalStorage(cfg, opts);
          return { ok: false, enabled: false, keepModal: true, error: `授权确认失败，已保持本地存储：${msg}` };
        }
      }
      const vr = await verifyAndEnableCloudDrive(cfg, providerId, job, { ...o, setStage });
      if (!vr.enabled && !vr.error) {
        return { ok: true, enabled: false, stillPending: true, message: '尚未检测到授权完成，请先完成授权后再点击检查' };
      }
      return vr;
    }

    if (kind === 'syncNow') {
      setStage('sync', `正在打包本机器人数据并同步到云盘…`);
      const active = getEffectiveStorageProvider(cfg, opts);
      const target = active !== 'local' ? active : (providerId || 'cmcloud');
      return syncStorageDriveToCloud(cfg, target, o);
    }

    throw new Error(`未知的存储任务类型：${kind}`);
  };
}

async function safeStartAuth(cfg, providerId, opts) {
  try { return await activeStartAuth(cfg, providerId, opts); } catch (e) { return { authPageUrl: '', qrImageDataUri: '', message: friendlyError(e) }; }
}

/** 仅测试用：导出内部辅助函数 */
export const __testing = {
  STORAGE_DRIVE_PROVIDERS, parseFrontmatterMeta, isMatchingSkillDir,
  extractZipBufferSafe, safeZipRelPath, jobs, cmcloudUploadFile, cmcloudRunSkill,
};
