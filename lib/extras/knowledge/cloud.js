/**
 * 知识库网盘接入（v0.19.0）：
 *   - webdav：纯 Node fetch 实现 PROPFIND 列目录 + GET 下载，支持坚果云 / Nextcloud / AList / OpenList 等；
 *   - local：本机文件夹或网盘客户端同步目录（如百度网盘同步空间、OneDrive 本地目录）；
 *   - rclone：调用本机 rclone 远程（OneDrive / Google Drive / Dropbox / S3 等，以本机 rclone 后端为准）；
 *   - cmcloud：中国移动云盘（v0.25.0，内置官方 cm-cloud-manage Skill 的 CLI 脚本，只读浏览个人云并把文件导入知识库）；
 *   - quark：夸克网盘（v0.29.0，内置官方 quarkclouddrive Skill CLI，通过夸克开放平台 OAuth 授权，官方接口浏览并下载导入知识库；凭据按机器人隔离在 quarkcloud-home）。
 * 配置按机器人隔离存放在 <knowledge dir>/drives.json；密码不会通过列表接口回传。
 */
import { spawn, spawnSync } from '../../process/child-processes.js';
import { copyFileSync, existsSync, readFileSync, readdirSync, statSync, unlinkSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expandHome, readJson, writeJson } from '../common.js';
import { renderQrSvgDataUrl } from '../../setup/qr-svg.js';

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const CMCLOUD_SCRIPTS_DIR = join(MODULE_DIR, 'cmcloud', 'scripts');
const QUARKCLOUD_SCRIPTS_DIR = join(MODULE_DIR, 'quarkcloud', 'scripts');
const QUARKCLOUD_CLI = join(QUARKCLOUD_SCRIPTS_DIR, 'quark-drive.cjs');
const QUARK_SESSION_ID = `${Math.floor(Date.now() / 1000)}-${randomUUID().replace(/-/g, '').slice(0, 6)}`;
const CMCLOUD_TARGET_LABEL = '个人云根目录（只读浏览与导入）';
const QUARK_TARGET_LABEL = '夸克网盘根目录（官方 Skill 授权 · 可浏览下载）';
/** quark 文件夹 fid -> { parentRef, displayPath }（进程内缓存，用于「上一级」与路径显示） */
const quarkRefMeta = new Map();
/** cmcloud 文件夹引用 -> { parentRef, displayPath }（当前进程内缓存，用于「上一级」与路径显示） */
const cmcloudRefMeta = new Map();

export const DRIVE_PROVIDERS = [
  { id: 'webdav', label: 'WebDAV（坚果云 / Nextcloud / AList 等）', targetLabel: 'WebDAV 地址', targetPlaceholder: 'https://dav.jianguoyun.com/dav/' },
  { id: 'local', label: '本机/同步盘目录（百度网盘 / OneDrive 同步文件夹等）', targetLabel: '本地文件夹绝对路径', targetPlaceholder: '如 D:\\网盘同步 或 /home/user/网盘' },
  { id: 'rclone', label: 'rclone 远程（OneDrive / Google Drive / Dropbox 等）', targetLabel: 'rclone 远程路径', targetPlaceholder: '如 gdrive: 或 onedrive:资料' },
  { id: 'cmcloud', label: '中国移动云盘（官方 Skill · 不限速）', targetLabel: '', targetPlaceholder: '', noTarget: true },
  { id: 'quark', label: '夸克网盘（官方 Skill 授权 · 可浏览下载）', targetLabel: '', targetPlaceholder: '', noTarget: true },
];

const PROVIDER_IDS = new Set(DRIVE_PROVIDERS.map((p) => p.id));
const MAX_DRIVE_FILE_BYTES = 50 * 1024 * 1024;

function drivesFile(cfg) { return join(cfg.dir, 'drives.json'); }

function maskDrive(d) {
  return {
    id: d.id,
    name: d.name,
    provider: d.provider,
    target: d.target,
    username: d.username || '',
    passwordSet: typeof d.password === 'string' && d.password.length > 0,
    createdAt: d.createdAt || null,
    updatedAt: d.updatedAt || null,
  };
}

export function listDrives(cfg) {
  const raw = readJson(drivesFile(cfg), { drives: [] });
  const drives = Array.isArray(raw?.drives) ? raw.drives : [];
  return drives.map(maskDrive);
}

function loadRaw(cfg) {
  const raw = readJson(drivesFile(cfg), { drives: [] });
  return { drives: Array.isArray(raw?.drives) ? raw.drives : [] };
}

export function getDrive(cfg, id) {
  const want = String(id ?? '').trim();
  if (!want) return null;
  return loadRaw(cfg).drives.find((d) => d.id === want) ?? null;
}

export function saveDrive(cfg, input = {}) {
  const provider = String(input.provider ?? '').trim().toLowerCase();
  if (!PROVIDER_IDS.has(provider)) throw new Error('不支持的网盘类型（可选 webdav / local / rclone / cmcloud / quark）');
  const targetRaw = String(input.target ?? '').trim();
  let target = targetRaw;
  if (provider === 'cmcloud') {
    target = CMCLOUD_TARGET_LABEL;
  } else if (provider === 'quark') {
    target = QUARK_TARGET_LABEL;
  } else {
    if (!targetRaw) throw new Error('请填写网盘地址、本地目录或 rclone 远程路径');
    if (provider === 'webdav') {
      if (!/^https?:\/\//i.test(target)) throw new Error('WebDAV 地址必须以 http:// 或 https:// 开头');
    } else if (provider === 'local') {
      target = resolve(expandHome(target));
      if (!isAbsolute(target)) throw new Error('本地目录需要填写绝对路径');
    } else if (provider === 'rclone') {
      if (!/^[^:]+:/.test(target)) throw new Error('rclone 远程路径格式应类似 gdrive: 或 onedrive:资料');
    }
  }
  const name = String(input.name ?? '').trim().slice(0, 60) || DRIVE_PROVIDERS.find((p) => p.id === provider).label.split('（')[0];
  const store = loadRaw(cfg);
  const id = String(input.id ?? '').trim();
  const existing = id ? store.drives.find((d) => d.id === id) : null;
  const item = {
    id: existing?.id ?? `drv-${randomUUID().slice(0, 8)}`,
    name,
    provider,
    target,
    username: provider === 'webdav' ? String(input.username ?? existing?.username ?? '').trim() : '',
    // v0.29.0：夸克网盘改用官方 Skill OAuth，不再保存 Cookie/密码
    password: provider === 'webdav'
      ? (typeof input.password === 'string' && input.password !== '' ? input.password : (existing?.password ?? ''))
      : '',
    createdAt: existing?.createdAt ?? Date.now(),
    updatedAt: Date.now(),
  };
  if (existing) store.drives = store.drives.map((d) => (d.id === existing.id ? item : d));
  else store.drives.push(item);
  writeJson(drivesFile(cfg), store);
  return maskDrive(item);
}

export function removeDrive(cfg, id) {
  const want = String(id ?? '').trim();
  const store = loadRaw(cfg);
  const before = store.drives.length;
  store.drives = store.drives.filter((d) => d.id !== want);
  if (store.drives.length === before) return false;
  writeJson(drivesFile(cfg), store);
  return true;
}

export function rcloneInfo() {
  try {
    const res = spawnSync('rclone', ['version'], { encoding: 'utf8', timeout: 5000, windowsHide: true });
    if (res.error) {
      return { available: false, version: '', hint: '未检测到 rclone：请在本机安装 rclone 并执行 rclone config 配置网盘，或改用 WebDAV / 本机同步目录接入。' };
    }
    const first = String(res.stdout || '').split(/\r?\n/)[0].trim();
    return { available: res.status === 0, version: first, hint: res.status === 0 ? '' : String(res.stderr || first || 'rclone 不可用').trim() };
  } catch (err) {
    return { available: false, version: '', hint: err instanceof Error ? err.message : String(err) };
  }
}

export function normalizeRemotePath(p) {
  const parts = String(p ?? '').trim().replace(/\\/g, '/').split('/').filter((s) => s && s !== '.');
  if (parts.some((s) => s === '..')) throw new Error('非法网盘路径');
  return parts.join('/');
}

function joinRemote(a, b) {
  const left = normalizeRemotePath(a);
  const right = normalizeRemotePath(b);
  return left && right ? `${left}/${right}` : (left || right);
}

// ── WebDAV ─────────────────────────────────────────────────────────────
function davAuth(drive) {
  return `Basic ${Buffer.from(`${drive.username || ''}:${drive.password || ''}`).toString('base64')}`;
}

function davUrl(base, relPath = '', trailingSlash = false) {
  const u = new URL(base.endsWith('/') ? base : `${base}/`);
  const parts = normalizeRemotePath(relPath).split('/').filter(Boolean).map((s) => encodeURIComponent(s));
  if (!u.pathname.endsWith('/')) u.pathname += '/';
  u.pathname = u.pathname + parts.join('/');
  if (trailingSlash && !u.pathname.endsWith('/')) u.pathname += '/';
  return u.toString();
}

/** 解析 PROPFIND 207 XML（兼容不同命名空间前缀），返回 { name, path, isDir, size, mtime } 列表 */
export function parseWebdavPropfind(xml, baseUrl, currentPath = '') {
  const responses = String(xml ?? '').match(/<(?:[a-z0-9]+:)?response\b[\s\S]*?<\/(?:[a-z0-9]+:)?response>/gi) ?? [];
  const base = new URL(baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
  const basePath = base.pathname.endsWith('/') ? base.pathname : `${base.pathname}/`;
  const cur = normalizeRemotePath(currentPath);
  const entries = [];
  const seen = new Set();
  for (const resp of responses) {
    const hrefMatch = resp.match(/<(?:[a-z0-9]+:)?href\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9]+:)?href>/i);
    if (!hrefMatch) continue;
    let u;
    try { u = new URL(hrefMatch[1].trim(), base); } catch { continue; }
    let relEncoded = u.pathname;
    if (!relEncoded.startsWith(basePath)) continue;
    relEncoded = relEncoded.slice(basePath.length).replace(/\/+$/, '');
    let rel;
    try { rel = decodeURIComponent(relEncoded); } catch { rel = relEncoded; }
    rel = normalizeRemotePath(rel);
    if (!rel || rel === cur || seen.has(rel)) continue;
    seen.add(rel);
    const isDir = /<(?:[a-z0-9]+:)?collection\b/i.test(resp);
    const dispMatch = resp.match(/<(?:[a-z0-9]+:)?displayname\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9]+:)?displayname>/i);
    const display = dispMatch ? decodeXmlEntities(dispMatch[1]).trim() : '';
    const name = display || rel.split('/').pop() || rel;
    const sizeMatch = resp.match(/<(?:[a-z0-9]+:)?getcontentlength\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9]+:)?getcontentlength>/i);
    const size = sizeMatch ? Number(String(sizeMatch[1]).trim()) || 0 : 0;
    const mtimeMatch = resp.match(/<(?:[a-z0-9]+:)?getlastmodified\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9]+:)?getlastmodified>/i);
    const mtime = mtimeMatch ? Date.parse(mtimeMatch[1].trim()) || null : null;
    entries.push({ name, path: rel, isDir, size, mtime });
  }
  return entries;
}

function decodeXmlEntities(s) {
  return String(s ?? '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&');
}

async function webdavRequest(drive, relPath, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(davUrl(drive.target, relPath, init.__dir === true), {
      ...init,
      signal: controller.signal,
      headers: { Authorization: davAuth(drive), ...(init.headers || {}) },
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) throw new Error(`WebDAV 认证失败（HTTP ${res.status}），请检查用户名与密码/应用密码`);
      throw new Error(`WebDAV 请求失败（HTTP ${res.status}）`);
    }
    return res;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw new Error('WebDAV 请求超时（30 秒）');
    throw err;
  } finally { clearTimeout(timer); }
}

async function browseWebdav(drive, relPath) {
  const path = normalizeRemotePath(relPath);
  const body = '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:displayname/><d:resourcetype/><d:getcontentlength/><d:getlastmodified/></d:prop></d:propfind>';
  const res = await webdavRequest(drive, path, { method: 'PROPFIND', __dir: true, headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' }, body });
  const xml = await res.text();
  return parseWebdavPropfind(xml, drive.target, path);
}

async function downloadWebdav(drive, relPath, maxBytes) {
  const path = normalizeRemotePath(relPath);
  if (!path) throw new Error('缺少网盘文件路径');
  const res = await webdavRequest(drive, path, { method: 'GET' });
  const len = Number(res.headers.get('content-length') || 0) || 0;
  if (len > maxBytes) throw new Error(`文件超过大小上限（${Math.round(maxBytes / 1048576)}MB）`);
  const ab = await res.arrayBuffer();
  const buffer = Buffer.from(ab);
  if (buffer.length > maxBytes) throw new Error(`文件超过大小上限（${Math.round(maxBytes / 1048576)}MB）`);
  return { buffer, filename: path.split('/').pop() || '网盘文件' };
}

// ── 本机 / 同步盘目录 ────────────────────────────────────────────────────
function localSafePath(root, relPath) {
  const clean = normalizeRemotePath(relPath);
  const abs = resolve(root, clean);
  const rel = relative(root, abs);
  if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('路径越界');
  return { clean, abs };
}

function browseLocal(drive, relPath) {
  const root = resolve(expandHome(drive.target));
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`本地目录不存在：${root}`);
  const { clean, abs } = localSafePath(root, relPath);
  if (!existsSync(abs) || !statSync(abs).isDirectory()) throw new Error(`目录不存在：${clean || '/'}`);
  const entries = [];
  for (const name of readdirSync(abs)) {
    if (name.startsWith('.')) continue;
    let st;
    try { st = statSync(join(abs, name)); } catch { continue; }
    entries.push({ name, path: clean ? `${clean}/${name}` : name, isDir: st.isDirectory(), size: st.isDirectory() ? 0 : st.size, mtime: st.mtimeMs || null });
  }
  entries.sort((a, b) => (Number(b.isDir) - Number(a.isDir)) || a.name.localeCompare(b.name, 'zh-CN'));
  return entries;
}

function downloadLocal(drive, relPath, maxBytes) {
  const root = resolve(expandHome(drive.target));
  const { clean, abs } = localSafePath(root, relPath);
  if (!clean) throw new Error('缺少文件路径');
  if (!existsSync(abs) || !statSync(abs).isFile()) throw new Error(`文件不存在：${clean}`);
  const st = statSync(abs);
  if (st.size > maxBytes) throw new Error(`文件超过大小上限（${Math.round(maxBytes / 1048576)}MB）`);
  return { buffer: readFileSync(abs), filename: basename(abs) };
}

// ── rclone 远程 ──────────────────────────────────────────────────────────
function rcloneJoin(base, relPath) {
  const b = String(base ?? '').trim();
  const r = normalizeRemotePath(relPath);
  if (!r) return b;
  if (b.endsWith(':') || b.endsWith('/') || b.endsWith('\\')) return `${b}${r}`;
  return `${b}/${r}`;
}

function runRclone(args, timeout = 120000) {
  const info = rcloneInfo();
  if (!info.available) throw new Error(info.hint || '未检测到 rclone');
  const res = spawnSync('rclone', args, { encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
  if (res.error) throw new Error(`rclone 执行失败：${res.error.message}`);
  if (res.status !== 0) throw new Error(`rclone 失败：${String(res.stderr || res.stdout || '').trim().slice(0, 300) || `exit ${res.status}`}`);
  return String(res.stdout || '');
}

function browseRclone(drive, relPath) {
  const target = rcloneJoin(drive.target, relPath);
  const stdout = runRclone(['lsjson', target, '--max-depth', '1'], 60000);
  let arr;
  try { arr = JSON.parse(stdout || '[]'); } catch { throw new Error('rclone 返回了无法解析的目录列表'); }
  const cur = normalizeRemotePath(relPath);
  const entries = (Array.isArray(arr) ? arr : []).map((it) => {
    const p = it.Path || it.Name || '';
    return {
      name: it.Name || String(p).split('/').pop() || String(p),
      path: joinRemote(cur, p),
      isDir: Boolean(it.IsDir),
      size: Number(it.Size) || 0,
      mtime: it.ModTime ? (Date.parse(it.ModTime) || null) : null,
    };
  }).filter((e) => e.name);
  entries.sort((a, b) => (Number(b.isDir) - Number(a.isDir)) || a.name.localeCompare(b.name, 'zh-CN'));
  return entries;
}

function downloadRclone(drive, relPath, maxBytes) {
  const clean = normalizeRemotePath(relPath);
  if (!clean) throw new Error('缺少网盘文件路径');
  const target = rcloneJoin(drive.target, clean);
  const tmp = join(tmpdir(), `qqbot-rclone-${randomUUID().slice(0, 10)}`);
  try {
    runRclone(['copyto', target, tmp], 180000);
    if (!existsSync(tmp)) throw new Error('rclone 未下载到文件');
    const st = statSync(tmp);
    if (st.size > maxBytes) throw new Error(`文件超过大小上限（${Math.round(maxBytes / 1048576)}MB）`);
    return { buffer: readFileSync(tmp), filename: clean.split('/').pop() || '网盘文件' };
  } finally {
    try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* ignore */ }
  }
}

// ── 中国移动云盘（内置官方 cm-cloud-manage Skill CLI）────────────────────────
function cmcloudEnv(cfg) {
  const home = cfg?.dir ? join(cfg.dir, 'cmcloud-home') : join(homedir(), '.dsh-qqbot-cmcloud-home');
  try { mkdirSync(home, { recursive: true }); } catch { /* 交由 CLI 报可读错误 */ }
  return {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    CMCLOUD_AGENT_CODE: process.env.CMCLOUD_AGENT_CODE || 'doubao_work',
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
  };
}
function cmcloudPython(cfg) {
  return String(cfg?.pythonBin || process.env.QQBOT_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')).trim() || 'python';
}
function parseCmcloudEnvelope(stdout, stderr, status) {
  const text = String(stdout ?? '');
  const idx = text.lastIndexOf('{"schemaVersion"');
  if (idx >= 0) {
    const end = text.indexOf('}', text.indexOf('"traceId"', idx) >= 0 ? text.indexOf('"traceId"', idx) : idx);
    // 从后往前找完整的 JSON 结尾，避免误截断嵌套对象
    const tail = text.slice(idx);
    try { return JSON.parse(tail.slice(0, tail.lastIndexOf('}') + 1)); } catch { /* fallthrough */ }
  }
  try { const obj = JSON.parse(text); if (obj && obj.schemaVersion) return obj; } catch { /* ignore */ }
  const detail = String(stderr || stdout || '').trim().split(/\r?\n/).slice(-3).join(' ').slice(0, 300);
  throw new Error(`中国移动云盘 CLI 返回异常（退出码 ${status ?? '未知'}）${detail ? `：${detail}` : ''}`);
}
function cmcloudRun(cfg, script, args, timeout = 120000) {
  const file = join(CMCLOUD_SCRIPTS_DIR, script);
  if (!existsSync(file)) throw new Error('插件缺少移动云盘 Skill 脚本（lib/extras/knowledge/cmcloud），请重新安装插件');
  const res = spawnSync(cmcloudPython(cfg), [file, ...args, '--format', 'json'], {
    encoding: 'utf8', timeout, windowsHide: true, env: cmcloudEnv(cfg), cwd: CMCLOUD_SCRIPTS_DIR, maxBuffer: 16 * 1024 * 1024,
  });
  if (res.error) {
    if (res.error.code === 'ENOENT') throw new Error('中国移动云盘需要 Python 3.10 及以上版本（仅此功能需要，其他格式转换/解码/办公/表情包能力均已内置不受影响）。请到设置页「运行环境与依赖 → Python 3.10+」查看对应系统的中文安装步骤，装好后点「重新检测」；所需 requests/pycryptodome/keyring 依赖会由插件首次使用时自动准备，无需手动 pip 安装。');
    throw new Error(`移动云盘 CLI 启动失败：${res.error.message}`);
  }
  return parseCmcloudEnvelope(res.stdout, res.stderr, res.status);
}
function cmcloudError(env, prefix = '中国移动云盘操作失败') {
  if (env?.status === 'AUTH_REQUIRED') return new Error('中国移动云盘尚未授权：请在设置页「AI 知识库文件管理 → 网盘接入」点击「中国移动云盘」的「获取授权链接」，用移动云盘 App 扫码或打开链接完成授权');
  const msg = env?.error?.message || env?.status || '未知错误';
  const code = env?.error?.code ? `（${env.error.code}）` : '';
  return new Error(`${prefix}：${msg}${code}`);
}
function cmcloudTime(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}
/** 获取移动云盘授权入口（auth login）：已授权返回 authorized=true；未授权返回链接 + 二维码 data URI */
export function cmcloudAuth(cfg, action = 'login') {
  const env = cmcloudRun(cfg, 'cm_cloud_auth_api.py', ['login'], 120000);
  const data = env.data && typeof env.data === 'object' ? env.data : {};
  if (env.status === 'SUCCESS') {
    return { authorized: true, status: 'SUCCESS', agentName: data.agentName || '', message: '中国移动云盘已授权' };
  }
  if (env.status === 'AUTH_REQUIRED') {
    return {
      authorized: false, status: 'AUTH_REQUIRED', agentName: data.agentName || '',
      authPageUrl: typeof data.authPageUrl === 'string' ? data.authPageUrl : '',
      qrImageDataUri: typeof data.qrImageDataUri === 'string' ? data.qrImageDataUri : '',
      message: action === 'status' ? '尚未完成授权，请先获取授权链接并用移动云盘 App 确认' : '请使用移动云盘 App 扫描二维码，或点击授权链接完成登录',
    };
  }
  throw cmcloudError(env, '获取移动云盘授权失败');
}
async function browseCmcloud(cfg, folderRef) {
  const ref = String(folderRef ?? '').trim();
  const args = ['list', '--pageSize', '100'];
  if (ref) args.push('--folderRef', ref);
  const env = cmcloudRun(cfg, 'cm_cloud_files_api.py', args, 90000);
  if (env.status !== 'SUCCESS' && env.status !== 'EMPTY') throw cmcloudError(env, '读取移动云盘目录失败');
  const data = env.data && typeof env.data === 'object' ? env.data : {};
  const cur = ref ? (cmcloudRefMeta.get(ref) || { parentRef: null, displayPath: '个人云' }) : { parentRef: null, displayPath: '个人云' };
  const entries = [];
  for (const it of (Array.isArray(data.items) ? data.items : [])) {
    if (!it || typeof it !== 'object') continue;
    const name = String(it.name ?? '').trim();
    const isDir = it.type === 'folder' || it.type === 1 || it.type === '1' || it.type === 100 || it.type === '100' || (!it.fileRef && Boolean(it.folderRef));
    const p = String((isDir ? it.folderRef : it.fileRef) ?? '');
    if (!name || !p) continue;
    entries.push({ name, path: p, isDir, size: Number(it.size) || 0, mtime: cmcloudTime(it.updatedAt || it.createdAt || it.takenAt) });
    cmcloudRefMeta.set(p, { parentRef: ref || '', displayPath: `${cur.displayPath} / ${name}`, isDir });
  }
  return { path: ref, parent: ref ? cur.parentRef : null, displayPath: cur.displayPath, entries };
}
function downloadCmcloud(cfg, fileRef, maxBytes) {
  const ref = String(fileRef ?? '').trim();
  if (!ref) throw new Error('缺少移动云盘文件引用');
  const tmp = mkdtempSync(join(tmpdir(), 'qqbot-cmcloud-'));
  try {
    const env = cmcloudRun(cfg, 'cm_cloud_files_api.py', [
      'download', '--resources', JSON.stringify([ref]), '--localDirectory', tmp, '--conflictPolicy', 'rename', '--integrityPolicy', 'size',
    ], 300000);
    if (env.status !== 'SUCCESS' && env.status !== 'EMPTY') throw cmcloudError(env, '从移动云盘下载失败');
    const files = readdirSync(tmp).map((name) => {
      try { const st = statSync(join(tmp, name)); return st.isFile() ? { name, size: st.size } : null; } catch { return null; }
    }).filter(Boolean).sort((a, b) => b.size - a.size);
    if (!files.length) throw new Error('移动云盘未返回下载文件（可能是云盘端仍在处理，请稍后重试）');
    const got = files[0];
    if (got.size > maxBytes) throw new Error(`文件超过大小上限（${Math.round(maxBytes / 1048576)}MB）`);
    return { buffer: readFileSync(join(tmp, got.name)), filename: got.name };
  } finally {
    try { rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

// ── 夸克网盘（v0.29.0，内置官方 quarkclouddrive Skill CLI，官方 OAuth 授权）──
function quarkHome(cfg) {
  return cfg?.dir ? join(cfg.dir, 'quarkcloud-home') : join(homedir(), '.dsh-qqbot-quarkcloud-home');
}
function quarkEnv(cfg) {
  const home = quarkHome(cfg);
  const runtime = join(home, 'runtime');
  const tmp = join(home, 'tmp');
  try {
    mkdirSync(home, { recursive: true });
    mkdirSync(runtime, { recursive: true });
    mkdirSync(tmp, { recursive: true });
  } catch { /* 交由 CLI 报可读错误 */ }
  const trueBin = process.platform === 'win32' ? '' : (existsSync('/bin/true') ? '/bin/true' : '/usr/bin/true');
  return {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: join(home, '.config'),
    OPENCLAW_RUNTIME_DIR: runtime,
    TMPDIR: tmp,
    TMP: tmp,
    TEMP: tmp,
    ...(trueBin ? { BROWSER: process.env.QQBOT_QUARK_OPEN_BROWSER ? process.env.BROWSER : trueBin } : {}),
  };
}
function quarkMissingCli() {
  if (existsSync(QUARKCLOUD_CLI)) return null;
  return new Error('插件缺少夸克网盘官方 Skill 脚本（lib/extras/knowledge/quarkcloud），请重新安装插件');
}
function quarkRuntime(cfg) {
  const missing = quarkMissingCli();
  if (missing) throw missing;
  const home = quarkHome(cfg);
  const scriptsDir = join(home, 'scripts');
  try { mkdirSync(scriptsDir, { recursive: true }); } catch { /* 交由后续复制报错 */ }
  for (const name of ['quark-drive.cjs', 'hash-worker.cjs']) {
    const src = join(QUARKCLOUD_SCRIPTS_DIR, name);
    const dst = join(scriptsDir, name);
    let needCopy = !existsSync(dst);
    if (!needCopy) {
      try { needCopy = statSync(src).size !== statSync(dst).size; } catch { needCopy = true; }
    }
    if (needCopy) copyFileSync(src, dst);
  }
  return { home, scriptsDir, cli: join(scriptsDir, 'quark-drive.cjs') };
}
function quarkParseLines(stdout) {
  const lines = [];
  for (const raw of String(stdout ?? '').split(/\r?\n/)) {
    const t = raw.trim();
    if (!t) continue;
    try {
      const obj = JSON.parse(t);
      if (obj && typeof obj === 'object') lines.push(obj);
    } catch { /* 忽略非 NDJSON 日志行 */ }
  }
  return lines;
}
function quarkRun(cfg, args, timeout = 90000) {
  const rt = quarkRuntime(cfg);
  const res = spawnSync(process.execPath, [rt.cli, ...args, '--session-id', QUARK_SESSION_ID, '--session-input', '设置页网盘接入'], {
    encoding: 'utf8', timeout, windowsHide: true, env: quarkEnv(cfg), cwd: rt.scriptsDir, maxBuffer: 32 * 1024 * 1024,
  });
  if (res.error) {
    if (res.error.code === 'ENOENT') throw new Error('未找到 Node.js 运行时，无法启动夸克网盘官方 Skill');
    if (res.error.code === 'ETIMEDOUT') throw new Error(`夸克网盘官方 Skill 执行超时（${Math.round(timeout / 1000)} 秒）`);
    throw new Error(`夸克网盘官方 Skill 启动失败：${res.error.message}`);
  }
  const lines = quarkParseLines(res.stdout);
  const result = [...lines].reverse().find((l) => l.type === 'result') || null;
  return { status: res.status, stdout: String(res.stdout || ''), stderr: String(res.stderr || ''), lines, result };
}
function quarkIsUnauthorized(code, msg) {
  const n = Number(code);
  if (n === -103 || n === -1408) return true;
  return /未登录|未授权|未完成授权|授权认?证|token/i.test(String(msg || ''));
}
function quarkResultError(run, prefix = '夸克网盘操作失败') {
  const r = run?.result;
  if (r && Number(r.code) !== 0) {
    const msg = String(r.msg || '').trim();
    if (quarkIsUnauthorized(r.code, msg)) {
      return new Error('夸克网盘尚未授权或授权已过期：请在设置页「网盘接入 → 夸克网盘」点击「授权 / 二维码」，用夸克 App 扫码或打开官方授权链接完成授权');
    }
    return new Error(`${prefix}：${msg || `官方 Skill 返回错误码 ${r.code}`}`);
  }
  if (!r) {
    const detail = String(run?.stderr || run?.stdout || '').trim().split(/\r?\n/).slice(-2).join(' ').slice(0, 300);
    return new Error(`${prefix}：官方 Skill 未返回结果${detail ? `（${detail}）` : ''}`);
  }
  return null;
}
/** 把官方 browse 返回项转换成统一条目（也供单测使用） */
function quarkEntriesFromList(list) {
  const entries = [];
  for (const it of (Array.isArray(list) ? list : [])) {
    if (!it || typeof it !== 'object') continue;
    const name = String(it.filename ?? it.file_name ?? it.name ?? '').trim();
    const fid = String(it.fid ?? '').trim();
    if (!name || !fid) continue;
    const ft = it.file_type;
    const isDir = ft === '0' || ft === 0 || it.dir === true || it.is_dir === true || it.category === 0 || it.category === '0';
    const rawMtime = Number(it.updated_at ?? it.created_at ?? it.mtime ?? 0);
    const mtime = Number.isFinite(rawMtime) && rawMtime > 0 ? (rawMtime < 1e11 ? rawMtime * 1000 : rawMtime) : null;
    entries.push({ name, path: fid, isDir, size: Number(it.size) || 0, mtime });
  }
  entries.sort((a, b) => (Number(b.isDir) - Number(a.isDir)) || a.name.localeCompare(b.name, 'zh-CN'));
  return entries;
}
function quarkCollectBrowseItems(run) {
  let items = [];
  const art = run.lines.find((l) => l.type === 'artifact');
  const fp = typeof art?.data?.file_path === 'string' ? art.data.file_path : '';
  if (fp && existsSync(fp)) {
    try {
      for (const ln of readFileSync(fp, 'utf8').split(/\r?\n/)) {
        const t = ln.trim();
        if (!t) continue;
        try {
          const obj = JSON.parse(t);
          if (obj && typeof obj === 'object') items.push(obj.data && obj.data.fid ? obj.data : obj);
        } catch { /* ignore bad line */ }
      }
    } catch { /* fall through to preview */ }
    try { unlinkSync(fp); } catch { /* ignore */ }
  }
  if (!items.length) {
    for (const l of run.lines) {
      if (l.type !== 'list') continue;
      const d = l.data && typeof l.data === 'object' ? l.data : null;
      if (d && (d.fid || d.filename || d.file_name)) items.push(d);
    }
  }
  if (!items.length && Array.isArray(run.result?.data?.file_list)) items.push(...run.result.data.file_list);
  return items;
}
function browseQuark(cfg, folderRef) {
  const fid = String(folderRef ?? '').trim() || '0';
  const cur = fid === '0' ? { parentRef: null, displayPath: '全部文件' } : (quarkRefMeta.get(fid) || { parentRef: null, displayPath: '夸克网盘' });
  const run = quarkRun(cfg, ['browse', '--parent-fid', fid, '--page-size', '100', '--all'], 120000);
  const err = quarkResultError(run, '读取夸克网盘目录失败');
  if (err) throw err;
  const entries = quarkEntriesFromList(quarkCollectBrowseItems(run));
  for (const entry of entries) {
    if (entry.isDir) quarkRefMeta.set(entry.path, { parentRef: fid === '0' ? '' : fid, displayPath: `${cur.displayPath} / ${entry.name}` });
  }
  return { path: fid === '0' ? '' : fid, parent: fid === '0' ? null : cur.parentRef, displayPath: cur.displayPath, entries };
}
function quarkFindDownloadedFile(dir, depth = 0) {
  const out = [];
  if (depth > 3) return out;
  let names = [];
  try { names = readdirSync(dir); } catch { return out; }
  for (const name of names) {
    if (name === '.' || name === '..' || name === '.quarkclouddrive') continue;
    const full = join(dir, name);
    let st;
    try { st = statSync(full); } catch { continue; }
    if (st.isFile()) out.push({ path: full, name, size: st.size });
    else if (st.isDirectory()) out.push(...quarkFindDownloadedFile(full, depth + 1));
  }
  return out;
}
function downloadQuark(cfg, fileRef, maxBytes) {
  const fid = String(fileRef ?? '').trim();
  if (!fid) throw new Error('缺少夸克网盘文件 ID');
  const tmp = mkdtempSync(join(tmpdir(), 'qqbot-quark-'));
  try {
    const run = quarkRun(cfg, ['download', '--fid', fid, '--output-dir', tmp, '--overwrite'], 300000);
    const err = quarkResultError(run, '从夸克网盘下载失败');
    if (err) throw err;
    let filePath = '';
    for (const l of [...run.lines].reverse()) {
      const d = l.data && typeof l.data === 'object' ? l.data : {};
      if (typeof d.filePath === 'string' && d.filePath) { filePath = d.filePath; break; }
      if (typeof d.file_path === 'string' && d.file_path) { filePath = d.file_path; break; }
      if (typeof d.path === 'string' && d.path && existsSync(d.path)) { filePath = d.path; break; }
      if (Array.isArray(d.files)) {
        const f = d.files.find((x) => x && (x.filePath || x.path));
        if (f) { filePath = f.filePath || f.path; break; }
      }
    }
    if (!filePath || !existsSync(filePath)) {
      const found = quarkFindDownloadedFile(tmp);
      if (found.length) {
        found.sort((a, b) => b.size - a.size);
        filePath = found[0].path;
      }
    }
    if (!filePath || !existsSync(filePath)) throw new Error('夸克网盘未返回下载文件（可能文件受限或官方接口暂不可用，请稍后重试）');
    const st = statSync(filePath);
    if (!st.isFile()) throw new Error('夸克网盘返回的下载结果不是文件');
    if (st.size > maxBytes) throw new Error(`文件超过大小上限（${Math.round(maxBytes / 1048576)}MB）`);
    return { buffer: readFileSync(filePath), filename: basename(filePath) || fid };
  } finally {
    try { rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}
function quarkAuthStatus(cfg) {
  const run = quarkRun(cfg, ['get-user-info'], 60000);
  const r = run.result;
  if (r && Number(r.code) === 0) {
    const d = r.data && typeof r.data === 'object' ? r.data : {};
    const nested = d.userInfo && typeof d.userInfo === 'object' ? d.userInfo : {};
    const accountName = String(d.nickname || d.nick || d.user_name || d.name || nested.nickname || nested.nick_name || nested.name || '').trim();
    return { authorized: true, status: 'SUCCESS', accountName, message: '夸克网盘已授权' };
  }
  if (r && quarkIsUnauthorized(r.code, r.msg)) {
    return { authorized: false, status: 'AUTH_REQUIRED', accountName: '', message: '尚未完成夸克网盘官方授权' };
  }
  const err = quarkResultError(run, '检查夸克网盘授权状态失败');
  throw err;
}
function extractQuarkAuthUrl(text) {
  const s = String(text ?? '');
  const m1 = s.match(/"authorize_page_url"\s*:\s*"([^"]+)"/);
  if (m1 && /^https?:\/\//.test(m1[1])) return m1[1].replace(/\\\//g, '/');
  const m2 = s.match(/\[前往授权\](https?:\/\/[^\s"\\]+)/);
  if (m2 && /^https:\/\/pan\.quark\.cn\//.test(m2[1])) return m2[1];
  const m3 = s.match(/https:\/\/pan\.quark\.cn\/open\/v1\/oauth\/agent\?[^\s"\\]+/);
  return m3 ? m3[0] : '';
}
/** 启动官方 CLI login，捕获官方授权页 URL 后立即结束等待（授权码仍由官方 CLI login --token 完成） */
function quarkCaptureAuthUrl(cfg) {
  return new Promise((resolve, reject) => {
    let rt;
    try { rt = quarkRuntime(cfg); } catch (e) { reject(e); return; }
    let child;
    try {
      child = spawn(process.execPath, [rt.cli, 'login', '--verbose', '--session-id', QUARK_SESSION_ID, '--session-input', '设置页绑定夸克网盘'], {
        env: quarkEnv(cfg), cwd: rt.scriptsDir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (e) {
      reject(new Error(`夸克网盘官方 Skill 启动失败：${e instanceof Error ? e.message : String(e)}`));
      return;
    }
    let out = '';
    let err = '';
    let done = false;
    let hardTimer = null;
    let killTimer = null;
    const stop = () => {
      try { child.kill('SIGTERM'); } catch { /* ignore */ }
      const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } }, 600);
      if (t.unref) t.unref();
    };
    const finish = (url) => {
      if (done) return;
      done = true;
      if (hardTimer) clearTimeout(hardTimer);
      if (killTimer) clearTimeout(killTimer);
      stop();
      resolve(url || '');
    };
    const scan = () => {
      const url = extractQuarkAuthUrl(`${out}\n${err}`);
      if (url) finish(url);
      return Boolean(url);
    };
    child.stdout.on('data', (d) => { out += d.toString(); scan(); });
    child.stderr.on('data', (d) => { err += d.toString(); scan(); });
    child.on('error', (e) => {
      if (done) return;
      done = true;
      if (hardTimer) clearTimeout(hardTimer);
      if (killTimer) clearTimeout(killTimer);
      reject(new Error(`夸克网盘官方 Skill 启动失败：${e.message}`));
    });
    child.on('close', () => {
      if (done) return;
      const url = extractQuarkAuthUrl(`${out}\n${err}`);
      done = true;
      if (hardTimer) clearTimeout(hardTimer);
      if (killTimer) clearTimeout(killTimer);
      resolve(url || '');
    });
    killTimer = setTimeout(() => { try { child.kill('SIGTERM'); } catch { /* ignore */ } }, 4000);
    hardTimer = setTimeout(() => finish(extractQuarkAuthUrl(`${out}\n${err}`)), 8000);
  });
}
export async function quarkStartAuth(cfg) {
  const st = quarkAuthStatus(cfg);
  if (st.authorized) return st;
  const authPageUrl = await quarkCaptureAuthUrl(cfg);
  if (!authPageUrl) throw new Error('未获取到夸克网盘官方授权链接，请稍后重试');
  let qrImageDataUri = '';
  try { qrImageDataUri = await renderQrSvgDataUrl(authPageUrl); } catch { /* 链接仍可用 */ }
  return {
    authorized: false, status: 'AUTH_REQUIRED', authPageUrl, qrImageDataUri,
    message: '请使用夸克 App 扫码，或打开官方授权链接完成授权；完成后把页面给出的授权码粘贴到下方并提交，或点「检查授权状态」',
  };
}
export function quarkLoginWithCode(cfg, code) {
  const token = String(code ?? '').trim();
  if (!token) throw new Error('请填写夸克网盘授权码');
  const run = quarkRun(cfg, ['login', '--token', token], 60000);
  const r = run.result;
  if (r && Number(r.code) === 0) {
    const st = quarkAuthStatus(cfg);
    return { ...st, authorized: true, message: st.authorized ? '夸克网盘授权成功' : '授权码已提交，但账号仍未授权，请重新获取授权链接' };
  }
  const msg = String(r?.msg || '').trim();
  if (msg && /授权码|过期/.test(msg)) throw new Error(`夸克网盘授权失败：${msg}`);
  if (r && quarkIsUnauthorized(r.code, msg)) throw new Error('夸克网盘授权失败：授权码无效或已过期，请重新获取授权链接后再试');
  const err = quarkResultError(run, '夸克网盘授权失败');
  throw err;
}
export async function quarkAuth(cfg, action = 'status', code = '') {
  if (action === 'token') return quarkLoginWithCode(cfg, code);
  if (action === 'start') return quarkStartAuth(cfg);
  return quarkAuthStatus(cfg);
}

// ── 统一入口 ─────────────────────────────────────────────────────────────
export async function browseDrive(drive, relPath = '', cfg) {
  if (!drive) throw new Error('网盘配置不存在');
  // cmcloud 的 folderRef/fileRef 与 quark 的 fid 是不透明引用/ID，原样回传，不能按路径规则裁剪
  const path = (drive.provider === 'cmcloud' || drive.provider === 'quark') ? String(relPath ?? '').trim() : normalizeRemotePath(relPath);
  let entries;
  if (drive.provider === 'cmcloud') {
    const listing = await browseCmcloud(cfg, path);
    return { path: listing.path, parent: listing.parent, displayPath: listing.displayPath, entries: listing.entries };
  }
  if (drive.provider === 'quark') return browseQuark(cfg, path);
  if (drive.provider === 'webdav') entries = await browseWebdav(drive, path);
  else if (drive.provider === 'local') entries = browseLocal(drive, path);
  else if (drive.provider === 'rclone') entries = browseRclone(drive, path);
  else throw new Error(`不支持的网盘类型：${drive.provider}`);
  entries.sort((a, b) => (Number(b.isDir) - Number(a.isDir)) || a.name.localeCompare(b.name, 'zh-CN'));
  const parent = path ? path.split('/').slice(0, -1).join('/') : null;
  return { path, parent, entries };
}

export async function downloadDriveFile(drive, relPath, maxBytes = MAX_DRIVE_FILE_BYTES, cfg) {
  if (!drive) throw new Error('网盘配置不存在');
  const path = (drive.provider === 'cmcloud' || drive.provider === 'quark') ? String(relPath ?? '').trim() : normalizeRemotePath(relPath);
  if (!path) throw new Error('缺少网盘文件路径');
  if (drive.provider === 'cmcloud') return downloadCmcloud(cfg, path, maxBytes);
  if (drive.provider === 'quark') return downloadQuark(cfg, path, maxBytes);
  if (drive.provider === 'webdav') return downloadWebdav(drive, path, maxBytes);
  if (drive.provider === 'local') return downloadLocal(drive, path, maxBytes);
  if (drive.provider === 'rclone') return downloadRclone(drive, path, maxBytes);
  throw new Error(`不支持的网盘类型：${drive.provider}`);
}

export async function testDrive(drive, cfg) {
  if (!drive) throw new Error('网盘配置不存在');
  if (drive.provider === 'local') {
    const root = resolve(expandHome(drive.target));
    if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`本地目录不存在：${root}`);
    return { ok: true, detail: `本地目录可访问：${root}`, count: readdirSync(root).length };
  }
  const r = await browseDrive(drive, '', cfg);
  return { ok: true, detail: `连接成功，根目录有 ${r.entries.length} 项`, count: r.entries.length };
}

/** 递归搜索网盘文件（BFS，带深度/目录/结果上限；夸克优先走官方 search CLI） */
export async function searchDrive(drive, query, options = {}, cfg) {
  if (!drive) throw new Error('网盘配置不存在');
  const q = String(query ?? '').trim();
  if (!q) return { query: '', entries: [], count: 0, truncated: false, scannedDirs: 0 };
  const lower = q.toLowerCase();
  const limit = Math.max(1, Math.min(200, Number(options.limit ?? 50) || 50));
  const maxDepth = Math.max(0, Math.min(8, Number(options.depth ?? 4) || 4));
  const maxDirs = Math.max(1, Math.min(300, Number(options.maxDirs ?? 100) || 100));
  if (drive.provider === 'quark') {
    const run = quarkRun(cfg, ['search', '--keyword', q.slice(0, 50), '--size', String(Math.min(100, limit)), '--stdout-only'], 120000);
    const err = quarkResultError(run, '搜索夸克网盘失败');
    if (err) throw err;
    const entries = quarkEntriesFromList(quarkCollectBrowseItems(run)).map((e) => ({ ...e, displayPath: e.name }));
    return { query: q, entries, count: entries.length, truncated: entries.length >= limit, scannedDirs: 0, provider: 'quark' };
  }
  if (drive.provider === 'cmcloud') {
    const env = cmcloudRun(cfg, 'cm_cloud_files_api.py', ['search', '--keyword', q, '--pageSize', String(Math.min(100, limit))], 90000);
    if (env.status === 'SUCCESS' || env.status === 'EMPTY') {
      const data = env.data && typeof env.data === 'object' ? env.data : {};
      const entries = [];
      for (const it of (Array.isArray(data.items) ? data.items : [])) {
        if (!it || typeof it !== 'object') continue;
        const name = String(it.name ?? '').trim();
        const isDir = it.type === 'folder' || it.type === 1 || it.type === '1' || it.type === 100 || it.type === '100' || (!it.fileRef && Boolean(it.folderRef));
        const p = String((isDir ? it.folderRef : it.fileRef) ?? '');
        if (!name || !p) continue;
        entries.push({ name, path: p, isDir, size: Number(it.size) || 0, mtime: cmcloudTime(it.updatedAt || it.createdAt || it.takenAt) });
      }
      return { query: q, entries, count: entries.length, truncated: entries.length >= limit, scannedDirs: 0, provider: 'cmcloud' };
    }
    // 搜索命令不可用时回退到 BFS 浏览
  }
  const startPath = drive.provider === 'cmcloud' ? String(options.path ?? '').trim()
    : drive.provider === 'quark' ? ''
      : normalizeRemotePath(options.path ?? '');
  const queue = [{ path: startPath, depth: 0, displayPath: '' }];
  const seen = new Set();
  const entries = [];
  let scannedDirs = 0;
  let truncated = false;
  while (queue.length > 0) {
    if (entries.length >= limit) { truncated = true; break; }
    if (scannedDirs >= maxDirs) { truncated = true; break; }
    const cur = queue.shift();
    const key = String(cur.path ?? '');
    if (seen.has(key)) continue;
    seen.add(key);
    let listing;
    try { listing = await browseDrive(drive, cur.path, cfg); } catch (err) {
      if (scannedDirs === 0) throw err;
      continue;
    }
    scannedDirs += 1;
    const baseDisplay = listing.displayPath || cur.displayPath || '';
    for (const entry of listing.entries || []) {
      const disp = baseDisplay ? `${baseDisplay} / ${entry.name}` : entry.name;
      if (String(entry.name || '').toLowerCase().includes(lower)) {
        entries.push({ ...entry, displayPath: disp });
        if (entries.length >= limit) { truncated = true; break; }
      }
      if (entry.isDir && cur.depth < maxDepth) queue.push({ path: entry.path, depth: cur.depth + 1, displayPath: disp });
    }
  }
  return { query: q, entries, count: entries.length, truncated, scannedDirs, provider: drive.provider };
}

/** 上传文件到网盘（buffer）；移动云盘官方 Skill 当前只读，返回可读提示 */
export async function uploadDriveFile(drive, relDir, filename, buffer, cfg) {
  if (!drive) throw new Error('网盘配置不存在');
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new Error('上传内容为空');
  const safeName = basename(String(filename || '').trim()).replace(/[\\/:*?"<>|]/g, '_').slice(0, 180) || `upload-${Date.now()}`;
  const dir = String(relDir ?? '').trim();
  if (drive.provider === 'local') {
    const root = resolve(expandHome(drive.target));
    if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`本地目录不存在：${root}`);
    let rel = normalizeRemotePath([dir, safeName].filter(Boolean).join('/'));
    let { clean, abs } = localSafePath(root, rel);
    if (existsSync(abs)) {
      const dot = safeName.lastIndexOf('.');
      const stem = dot > 0 ? safeName.slice(0, dot) : safeName;
      const ext = dot > 0 ? safeName.slice(dot) : '';
      for (let i = 2; i < 1000; i += 1) {
        const nextName = `${stem}-${i}${ext}`;
        rel = normalizeRemotePath([dir, nextName].filter(Boolean).join('/'));
        ({ clean, abs } = localSafePath(root, rel));
        if (!existsSync(abs)) break;
      }
    }
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, buffer);
    return { name: basename(abs), path: clean, size: buffer.length, isDir: false, provider: 'local' };
  }
  if (drive.provider === 'webdav') {
    const rel = normalizeRemotePath([dir, safeName].filter(Boolean).join('/'));
    const dirs = rel.split('/').slice(0, -1);
    let acc = '';
    for (const seg of dirs) {
      acc = acc ? `${acc}/${seg}` : seg;
      try {
        await fetch(davUrl(drive.target, acc, true), { method: 'MKCOL', headers: { Authorization: davAuth(drive) } });
      } catch { /* 目录可能已存在，PUT 时再报错 */ }
    }
    await webdavRequest(drive, rel, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: buffer });
    return { name: safeName, path: rel, size: buffer.length, isDir: false, provider: 'webdav' };
  }
  if (drive.provider === 'rclone') {
    const rel = normalizeRemotePath([dir, safeName].filter(Boolean).join('/'));
    const tmp = join(tmpdir(), `qqbot-rclone-up-${randomUUID().slice(0, 10)}-${safeName}`);
    try {
      writeFileSync(tmp, buffer);
      runRclone(['copyto', tmp, rcloneJoin(drive.target, rel)], 180000);
      return { name: safeName, path: rel, size: buffer.length, isDir: false, provider: 'rclone' };
    } finally { try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* ignore */ } }
  }
  if (drive.provider === 'quark') {
    const parentFid = dir || '0';
    const tmpDir = mkdtempSync(join(tmpdir(), 'qqbot-quark-up-'));
    const tmpPath = join(tmpDir, safeName);
    try {
      writeFileSync(tmpPath, buffer);
      const run = quarkRun(cfg, ['upload', '--file-path', tmpPath, '--parent-fid', parentFid], 300000);
      const err = quarkResultError(run, '上传到夸克网盘失败');
      if (err) throw err;
      return { name: safeName, path: parentFid, size: buffer.length, isDir: false, provider: 'quark' };
    } finally { try { rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ } }
  }
  if (drive.provider === 'cmcloud') {
    throw new Error('中国移动云盘官方 Skill 当前只提供只读浏览、搜索、下载与导入；如需上传，请先在移动云盘 App 操作，或改用夸克网盘 / 本机目录 / WebDAV / rclone。');
  }
  throw new Error(`不支持的网盘类型：${drive.provider}`);
}

export const __testing = { maskDrive, davUrl, rcloneJoin, normalizeRemotePath, searchDrive, uploadDriveFile, parseCmcloudEnvelope, cmcloudError, cmcloudTime, quarkEntriesFromList, extractQuarkAuthUrl, quarkResultError, MAX_DRIVE_FILE_BYTES, CMCLOUD_SCRIPTS_DIR, QUARKCLOUD_SCRIPTS_DIR, QUARKCLOUD_CLI };
