/**
 * 知识库网盘接入（v0.19.0）：
 *   - webdav：纯 Node fetch 实现 PROPFIND 列目录 + GET 下载，支持坚果云 / Nextcloud / AList / OpenList 等；
 *   - local：本机文件夹或网盘客户端同步目录（如百度网盘同步空间、OneDrive 本地目录）；
 *   - rclone：调用本机 rclone 远程（OneDrive / Google Drive / Dropbox / S3 等，以本机 rclone 后端为准）。
 * 配置按机器人隔离存放在 <knowledge dir>/drives.json；密码不会通过列表接口回传。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { expandHome, readJson, writeJson } from '../common.js';

export const DRIVE_PROVIDERS = [
  { id: 'webdav', label: 'WebDAV（坚果云 / Nextcloud / AList 等）', targetLabel: 'WebDAV 地址', targetPlaceholder: 'https://dav.jianguoyun.com/dav/' },
  { id: 'local', label: '本机/同步盘目录（百度网盘 / OneDrive 同步文件夹等）', targetLabel: '本地文件夹绝对路径', targetPlaceholder: '如 D:\\网盘同步 或 /home/user/网盘' },
  { id: 'rclone', label: 'rclone 远程（OneDrive / Google Drive / Dropbox 等）', targetLabel: 'rclone 远程路径', targetPlaceholder: '如 gdrive: 或 onedrive:资料' },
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
  if (!PROVIDER_IDS.has(provider)) throw new Error('不支持的网盘类型（可选 webdav / local / rclone）');
  const targetRaw = String(input.target ?? '').trim();
  if (!targetRaw) throw new Error('请填写网盘地址、本地目录或 rclone 远程路径');
  let target = targetRaw;
  if (provider === 'webdav') {
    if (!/^https?:\/\//i.test(target)) throw new Error('WebDAV 地址必须以 http:// 或 https:// 开头');
  } else if (provider === 'local') {
    target = resolve(expandHome(target));
    if (!isAbsolute(target)) throw new Error('本地目录需要填写绝对路径');
  } else if (provider === 'rclone') {
    if (!/^[^:]+:/.test(target)) throw new Error('rclone 远程路径格式应类似 gdrive: 或 onedrive:资料');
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

// ── 统一入口 ─────────────────────────────────────────────────────────────
export async function browseDrive(drive, relPath = '') {
  if (!drive) throw new Error('网盘配置不存在');
  const path = normalizeRemotePath(relPath);
  let entries;
  if (drive.provider === 'webdav') entries = await browseWebdav(drive, path);
  else if (drive.provider === 'local') entries = browseLocal(drive, path);
  else if (drive.provider === 'rclone') entries = browseRclone(drive, path);
  else throw new Error(`不支持的网盘类型：${drive.provider}`);
  entries.sort((a, b) => (Number(b.isDir) - Number(a.isDir)) || a.name.localeCompare(b.name, 'zh-CN'));
  const parent = path ? path.split('/').slice(0, -1).join('/') : null;
  return { path, parent, entries };
}

export async function downloadDriveFile(drive, relPath, maxBytes = MAX_DRIVE_FILE_BYTES) {
  if (!drive) throw new Error('网盘配置不存在');
  const path = normalizeRemotePath(relPath);
  if (!path) throw new Error('缺少网盘文件路径');
  if (drive.provider === 'webdav') return downloadWebdav(drive, path, maxBytes);
  if (drive.provider === 'local') return downloadLocal(drive, path, maxBytes);
  if (drive.provider === 'rclone') return downloadRclone(drive, path, maxBytes);
  throw new Error(`不支持的网盘类型：${drive.provider}`);
}

export async function testDrive(drive) {
  if (!drive) throw new Error('网盘配置不存在');
  if (drive.provider === 'local') {
    const root = resolve(expandHome(drive.target));
    if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`本地目录不存在：${root}`);
    return { ok: true, detail: `本地目录可访问：${root}`, count: readdirSync(root).length };
  }
  const r = await browseDrive(drive, '');
  return { ok: true, detail: `连接成功，根目录有 ${r.entries.length} 项`, count: r.entries.length };
}

export const __testing = { maskDrive, davUrl, rcloneJoin, normalizeRemotePath, MAX_DRIVE_FILE_BYTES };
