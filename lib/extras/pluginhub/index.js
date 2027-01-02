/**
 * pluginhub — 「什么与什么」插件模块（v0.52.0）
 *
 * 定位：在设置页提供一个独立的「什么与什么」主题，让用户为【当前机器人】安装/禁用/卸载扩展插件。
 * 隔离：所有插件只安装到当前机器人的沙箱目录 resolveBotDataDir('plugins', appId) 下，
 *      绝不写入 dsh-qqbot-ultra 核心目录或其它机器人目录；不同机器人的已装插件记录互不可见。
 *
 * 支持的导入方式：
 *  1. npm       —— 包名 / @scope/name / @scope/name@版本；支持 npmjs 与 npmmirror 等 registry，主源失败自动切镜像重试；
 *  2. github    —— https://github.com/user/repo[#分支] 或 /tree/分支[/子目录]；解析后下载 zip；
 *  3. zip/targz —— 本地压缩包路径；解压前检查 zip-slip（.. 路径穿越）和符号链接，要求 package.json 或 manifest.json；
 *  4. local/mirror —— 本地目录复制，或自定义镜像 URL（.tgz / .zip / npm 包）。
 *
 * 安全：安装前必须传 confirm=true（由设置页弹确认框展示来源/版本/是否执行安装脚本/外部地址）；
 *      安装失败自动清理临时目录与半成品（回滚）；所有操作写入 install-log.json 供设置页查看。
 * 说明：插件安装后是否能热加载取决于 DSH 宿主；本模块只负责下载/校验/落盘与登记，需要重启时会返回 restartRequired 提示。
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync, cpSync, statSync, lstatSync, createWriteStream } from 'node:fs';
import { dirname, join, resolve, relative, isAbsolute, sep } from 'node:path';
import { execFile } from '../../process/child-processes.js';
import { promisify } from 'node:util';
import { readJson, writeJson, expandHome, textOutput } from '../common.js';
const execFileAsync = promisify(execFile);
// [v0.52-bugfix] 限制下载包与解压后总体积/条目数，避免恶意或异常镜像包耗尽宿主内存/磁盘
const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024; // 200MB
const MAX_UNPACK_BYTES = 512 * 1024 * 1024; // 512MB
const MAX_ARCHIVE_ENTRIES = 20000;
const TAG = 'im-qqbot:pluginhub';

export const name = 'qqbot-pluginhub';
export const inject = ['tools'];

function safeName(s) { return String(s || '').replace(/[^A-Za-z0-9_.-]+/g, '-').slice(0, 80) || 'plugin'; }
function now() { return Date.now(); }
function tail(s, n = 1200) { const t = String(s ?? ''); return t.length > n ? t.slice(-n) : t; }

export function resolveHubSettings(raw = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    enabled: r.enabled !== false,
    appId: String(r.appId || ''),
    dir: String(r.dir || '').trim(),          // 当前机器人的插件沙箱目录（必须由 core 注入）
    registries: String(r.registries || '').trim(),
    mirror: String(r.mirror || 'https://registry.npmmirror.com').trim(),
    timeoutMs: Math.max(10000, Math.min(600000, Number(r.timeoutMs) || 120000)),
  };
}

/** 扫描目录里的包清单（package.json 或 manifest.json），读取名称/版本/入口 */
export function readManifest(dir) {
  for (const f of ['package.json', 'manifest.json']) {
    const p = join(dir, f);
    if (!existsSync(p)) continue;
    try {
      const j = JSON.parse(readFileSync(p, 'utf8'));
      const entry = j.main || j.module || j.exports?.['.'] || j.entry || (existsSync(join(dir, 'index.js')) ? 'index.js' : '');
      return { file: f, name: String(j.name || j.id || ''), version: String(j.version || '0.0.0'), description: String(j.description || ''), entry: String(entry || ''), scripts: j.scripts && typeof j.scripts === 'object' ? Object.keys(j.scripts) : [], raw: j };
    } catch { return null; }
  }
  return null;
}

/** 校验压缩包条目路径是否安全（防 zip-slip 与符号链接） */
export function checkArchiveEntries(entries = []) {
  for (const e of entries) {
    const p = String(e.path || e || '').replace(/\\/g, '/');
    if (!p) continue;
    if (p.includes('\0') || p.startsWith('/') || /^[A-Za-z]:/.test(p)) return { ok: false, reason: `压缩包包含绝对路径：${p}` };
    if (p.split('/').some((seg) => seg === '..')) return { ok: false, reason: `压缩包包含路径穿越（zip-slip）：${p}` };
    if (e.isSymlink) return { ok: false, reason: `压缩包包含符号链接或硬链接：${p}` };
  }
  return { ok: true };
}

export async function listZipEntries(zipPath) {
  try {
    const { stdout } = await execFileAsync('unzip', ['-Z1', zipPath], { timeout: 30000, windowsHide: true });
    const paths = stdout.split(/\r?\n/).filter(Boolean);
    const symlinks = [];
    let totalBytes = 0;
    try {
      const { stdout: l } = await execFileAsync('unzip', ['-Z', '-l', zipPath], { timeout: 30000, windowsHide: true });
      // [v0.52-bugfix] 原实现 split(/\s+/).pop() 只取最后一个单词，链接名含空格时匹配不上而漏检。
      // unzip -Z -l 明细行固定前 9 列（权限 版本 系统 未压缩大小 b- stor 日期 时间），第 10 列起才是完整文件名。
      for (const line of l.split(/\r?\n/)) {
        const m = line.match(/^(\S+)\s+\d+\.\d+\s+\S+\s+(\d+)\s+\S+\s+\d+\s+\S+\s+\S+\s+\S+\s+(.*)$/);
        if (!m) continue;
        totalBytes += Number(m[2]) || 0;
        if (m[1][0] === 'l') symlinks.push(m[3].trim());
      }
    } catch { /* ignore */ }
    const entries = paths.map((p) => ({ path: p, isSymlink: symlinks.includes(p) || symlinks.includes(p.replace(/^\.\//, '')) }));
    // 兜底：只要检测到符号链接但文件名没匹配上，也追加一条 isSymlink 记录确保拒绝（绝不放行链接）
    for (const s of symlinks) if (!entries.some((e) => e.isSymlink && (e.path === s || e.path === s.replace(/^\.\//, '')))) entries.push({ path: s, isSymlink: true });
    Object.defineProperty(entries, 'totalBytes', { value: totalBytes, enumerable: false });
    return entries;
  } catch { return null; }
}

export async function listTarEntries(tarPath) {
  try {
    // [v0.52-bugfix] 原实现用 split(' -> ').pop() 取到的是「链接目标」而不是「链接条目名」，导致符号链接检测形同虚设；
    // 且完全漏检硬链接（tar -tvzf 中 h 开头、含 link to）。策略本身禁止一切链接，因此直接对 l/h/设备/fifo 条目打标拒绝。
    const { stdout: v } = await execFileAsync('tar', ['-tvzf', tarPath], { timeout: 30000, windowsHide: true });
    const entries = [];
    let totalBytes = 0;
    for (const line of String(v || '').split(/\r?\n/)) {
      if (!line.trim()) continue;
      const m = line.match(/^(\S+)\s+\S+\s+(\d+)\s+\S+\s+\S+\s+(.*)$/);
      if (!m) continue;
      const kind = m[1][0];
      const rawRest = m[3];
      const linkSplit = rawRest.split(/\s+->\s+|\s+link to\s+/);
      const name = linkSplit[0].trim();
      if (kind === 'l' || kind === 'h') entries.push({ path: name, isSymlink: true, linkKind: kind === 'h' ? 'hardlink' : 'symlink' });
      else if (kind === '-' || kind === 'd') {
        entries.push({ path: name, isSymlink: false });
        if (kind === '-') totalBytes += Number(m[2]) || 0;
      } else {
        // 字符设备、块设备、管道等非普通文件/目录条目一律拒绝
        entries.push({ path: name || line.trim(), isSymlink: true });
      }
    }
    Object.defineProperty(entries, 'totalBytes', { value: totalBytes, enumerable: false });
    return entries;
  } catch { return null; }
}

export function normalizeGithubUrl(raw) {
  const s = String(raw || '').trim();
  let branch = '';
  let sub = '';
  let m = /^https?:\/\/github\.com\/([^/]+)\/([^/#]+?)(?:\.git)?(?:#(.+))?$/.exec(s);
  if (m) { branch = m[3] || ''; return { owner: m[1], repo: m[2], branch, sub }; }
  m = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/tree\/([^/]+)(?:\/(.+))?$/.exec(s);
  if (m) return { owner: m[1], repo: m[2], branch: m[3], sub: m[4] || '' };
  return null;
}

export function resolvePluginConfig(raw = {}) { return raw && typeof raw === 'object' ? raw : {}; }

export const apply = async (ctx, config = {}, deps = {}) => {
  const cfg = resolveHubSettings(config);
  if (!cfg.dir) throw new Error('pluginhub 需要 dir（当前机器人插件沙箱目录）');
  const sandbox = resolve(expandHome(cfg.dir));
  mkdirSync(sandbox, { recursive: true });
  const storeFile = join(sandbox, 'installed.json');
  const logFile = join(sandbox, 'install-log.json');
  const tmpRoot = join(sandbox, '.tmp');
  const store = readJson(storeFile, { plugins: [] });
  if (!Array.isArray(store.plugins)) store.plugins = [];
  const loadLogs = () => { const v = readJson(logFile, { logs: [] }); return Array.isArray(v.logs) ? v.logs : []; };
  const appendLog = (entry) => { const logs = loadLogs(); logs.unshift({ at: now(), ...entry }); writeJson(logFile, { logs: logs.slice(0, 100) }); };
  const saveStore = () => writeJson(storeFile, store);
  const isAdmin = (exec) => {
    // [v0.52-bugfix] 原先 !sid 与 !role 都放行（fail-open）：设置页传空 senderId、或未知角色都会绕过管理员限制。
    // 现在只有服务端本机设置页显式携带 trustedAdmin:true 的内部上下文可免 senderId；
    // QQ 工具调用必须提供非空 senderId 且角色明确为管理员（fail-closed）。
    if (exec?.trustedAdmin === true) return true;
    const sid = String(exec?.session?.senderId || exec?.senderId || '').trim();
    if (!sid) return false;
    const role = deps.permissions?.roleOf?.(sid);
    return role === 'admin' || role === 'superadmin' || role === 'trusted';
  };
  const requireAdmin = (exec) => { if (!isAdmin(exec)) throw new Error('插件管理仅管理员可用'); };
  const registryUrl = () => cfg.registries ? cfg.registries.split(/[\s,]+/).filter(Boolean) : ['https://registry.npmjs.org/', cfg.mirror].filter(Boolean);

  async function runNpm(args, opts = {}) {
    return execFileAsync('npm', args, { cwd: opts.cwd || tmpRoot, timeout: cfg.timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, npm_config_audit: 'false', npm_config_fund: 'false' } });
  }
  /** 安装 npm 包到临时目录；主源失败按顺序切镜像重试 */
  async function installNpmToTmp(spec) {
    let lastErr = '';
    for (const reg of registryUrl()) {
      const tmp = join(tmpRoot, `npm-${now()}-${Math.random().toString(36).slice(2, 8)}`);
      mkdirSync(tmp, { recursive: true });
      try {
        const { stdout, stderr } = await runNpm(['install', spec, '--prefix', tmp, '--registry', reg, '--no-audit', '--no-fund', '--omit=dev', '--ignore-scripts']);
        return { dir: tmp, registry: reg, output: tail(`${stdout}\n${stderr}`, 1500) };
      } catch (err) {
        lastErr = String(err?.stderr || err?.message || err);
        rmSync(tmp, { recursive: true, force: true });
        if (!/ETIMEDOUT|ECONNRESET|ENOTFOUND|EAI_AGAIN|ERR_SOCKET_TIMEOUT/i.test(lastErr)) break;
      }
    }
    throw new Error(friendlyNpmError(lastErr));
  }
  function friendlyNpmError(raw) {
    const t = String(raw || '');
    if (/ETIMEDOUT|ECONNRESET|ENOTFOUND|EAI_AGAIN|ERR_SOCKET_TIMEOUT/i.test(t)) return `网络超时或无法连接 npm 源（${tail(t, 160)}）`;
    if (/E404|404 Not Found|is not in this registry/i.test(t)) return `版本或包不存在（${tail(t, 160)}）`;
    if (/ERESOLVE|peer dep|dependency conflict/i.test(t)) return `依赖版本冲突（${tail(t, 160)}）`;
    return `npm 安装失败：${tail(t, 300)}`;
  }

  /** 把已下载的源码目录复制进沙箱，生成插件记录；失败回滚 */
  function commitDir(srcDir, meta, extra = {}) {
    const manifest = readManifest(srcDir);
    if (!manifest || !manifest.name) throw new Error('缺少有效的 package.json 或 manifest.json（需要 name/version）');
    const id = safeName(`${meta.source}-${manifest.name}`);
    const target = join(sandbox, 'packages', id);
    // 失败自动回滚：先备份旧目录，复制失败恢复
    const backup = join(tmpRoot, `backup-${id}-${now()}`);
    let hadOld = false;
    try {
      if (existsSync(target)) { mkdirSync(tmpRoot, { recursive: true }); cpSync(target, backup, { recursive: true }); hadOld = true; rmSync(target, { recursive: true, force: true }); }
      mkdirSync(dirname(target), { recursive: true });
      cpSync(srcDir, target, { recursive: true });
      const m2 = readManifest(target);
      if (!m2) throw new Error('复制后未找到插件清单');
      // [v0.52-bugfix] 原先 toolsCount 硬编码 0、tokenNote 硬编码“未知”，导致列表显示“0 个工具”误导用户；
      // 未在运行时实际加载前标记 null（待统计），而不是伪造 0。
      const rec = { id, name: m2.name, version: m2.version, description: m2.description, entry: m2.entry, source: meta.source, sourceUrl: meta.sourceUrl || '', enabled: meta.enabled !== false, installScripts: manifest.scripts.includes('postinstall') || manifest.scripts.includes('preinstall') || manifest.scripts.includes('install'), toolsCount: Number(extra.toolsCount) > 0 ? Number(extra.toolsCount) : null, tokenNote: extra.tokenNote || '', installedAt: now(), dir: target, ...extra };
      // [v0.52-bugfix] 保存旧内存列表，若 saveStore 写盘失败，回滚目录的同时回滚内存 store.plugins，避免内存与磁盘不一致。
      const prevPlugins = store.plugins.slice();
      try {
        store.plugins = store.plugins.filter((p) => p.id !== id);
        store.plugins.push(rec); saveStore();
      } catch (storeErr) {
        store.plugins = prevPlugins;
        throw storeErr;
      }
      if (hadOld) rmSync(backup, { recursive: true, force: true });
      appendLog({ action: 'install', plugin: rec.name, version: rec.version, source: meta.source, sourceUrl: meta.sourceUrl || '', result: 'ok', durationMs: now() - (meta.startedAt || now()), detail: extra.detail || '' });
      return rec;
    } catch (err) {
      rmSync(target, { recursive: true, force: true });
      if (hadOld && existsSync(backup)) { try { cpSync(backup, target, { recursive: true }); } catch { /* ignore */ } }
      appendLog({ action: 'install', plugin: meta.name || '', source: meta.source, sourceUrl: meta.sourceUrl || '', result: 'fail', failReason: String(err?.message || err), durationMs: now() - (meta.startedAt || now()) });
      throw err;
    }
  }

  async function installFromNpm(args) {
    const spec = String(args?.spec || args?.package || '').trim();
    if (!/^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*(@[\w.^~><=-]+)?$/i.test(spec)) throw new Error('npm 包名格式不正确（示例：@scope/name 或 @scope/name@1.2.3）');
    const startedAt = now();
    const tmp = await installNpmToTmp(spec);
    try {
      const realName = spec.startsWith('@') ? spec.slice(0, spec.lastIndexOf('@') > 0 ? spec.lastIndexOf('@') : spec.length) : spec.split('@')[0];
      const candidate = join(tmp.dir, 'node_modules', realName);
      if (!existsSync(candidate)) throw new Error('安装完成但未找到包目录：' + realName);
      const rec = commitDir(candidate, { source: 'npm', sourceUrl: spec, startedAt, detail: tmp.registry }, { registry: tmp.registry, npmOutput: tmp.output });
      rmSync(tmp.dir, { recursive: true, force: true });
      return rec;
    } catch (err) { rmSync(tmp.dir, { recursive: true, force: true }); throw err; }
  }

  async function downloadTo(url, file) {
    const resp = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(cfg.timeoutMs) });
    if (!resp.ok) throw new Error(`下载失败 HTTP ${resp.status}：${url}`);
    // [v0.52-bugfix] 原先 arrayBuffer() 无上限一次性读入内存，恶意/异常大文件会把宿主内存打爆（OOM）。
    // 先查 Content-Length，再按流累计字节并设置 200MB 硬上限，超限立即中止流并拒绝写盘。
    const capMb = Math.round(MAX_DOWNLOAD_BYTES / 1048576);
    const declared = Number(resp.headers.get('content-length') || 0);
    if (Number.isFinite(declared) && declared > MAX_DOWNLOAD_BYTES) { try { await resp.body?.cancel(); } catch { /* ignore */ } throw new Error(`下载文件超过大小上限（${capMb}MB）`); }
    const chunks = [];
    let total = 0;
    if (resp.body && typeof resp.body.getReader === 'function') {
      const reader = resp.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          total += value.byteLength || value.length || 0;
          if (total > MAX_DOWNLOAD_BYTES) { try { await reader.cancel(); } catch { /* ignore */ } throw new Error(`下载文件超过大小上限（${capMb}MB）`); }
          chunks.push(Buffer.from(value));
        }
      } finally { try { reader.releaseLock(); } catch { /* ignore */ } }
    } else {
      const buf = Buffer.from(await resp.arrayBuffer());
      total = buf.length;
      if (total > MAX_DOWNLOAD_BYTES) throw new Error(`下载文件超过大小上限（${capMb}MB）`);
      chunks.push(buf);
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, Buffer.concat(chunks, total));
    return total;
  }

  async function installFromGithub(args) {
    const parsed = normalizeGithubUrl(args?.url);
    if (!parsed) throw new Error('GitHub 链接格式不正确（示例：https://github.com/user/repo 或 https://github.com/user/repo/tree/main/sub）');
    const startedAt = now();
    const tmp = join(tmpRoot, `gh-${now()}-${Math.random().toString(36).slice(2, 7)}`);
    mkdirSync(tmp, { recursive: true });
    try {
      const api = `https://api.github.com/repos/${parsed.owner}/${parsed.repo}`;
      // [v0.52-bugfix] 支持调用方显式传入 branch（一键更新时保留原分支）
      let branch = String(args?.branch || '').trim() || parsed.branch;
      if (!branch) {
        try {
          const r = await fetch(api, { headers: { 'User-Agent': 'dsh-qqbot-ultra' }, signal: AbortSignal.timeout(cfg.timeoutMs) });
          if (r.status === 404) throw new Error('仓库不存在或无权访问');
          if (r.ok) { const j = await r.json(); branch = j.default_branch || 'main'; } else branch = 'main';
        } catch (e) { if (/仓库不存在/.test(String(e.message))) throw e; branch = 'main'; }
      }
      const zipFile = join(tmp, 'repo.zip');
      const urls = [`https://codeload.github.com/${parsed.owner}/${parsed.repo}/zip/refs/heads/${encodeURIComponent(branch)}`, `https://github.com/${parsed.owner}/${parsed.repo}/archive/refs/heads/${encodeURIComponent(branch)}.zip`];
      let ok = false, lastErr;
      for (const u of urls) { try { await downloadTo(u, zipFile); ok = true; break; } catch (e) { lastErr = e; } }
      if (!ok) throw new Error(`下载 GitHub 仓库失败：${lastErr?.message || '网络错误'}`);
      const entries = await listZipEntries(zipFile);
      if (!entries) throw new Error('无法读取压缩包（服务器未安装 unzip 或文件损坏）');
      const safe = checkArchiveEntries(entries);
      if (!safe.ok) throw new Error(safe.reason);
      const extract = join(tmp, 'extract'); mkdirSync(extract, { recursive: true });
      await execFileAsync('unzip', ['-q', zipFile, '-d', extract], { timeout: cfg.timeoutMs, windowsHide: true });
      // [v0.52-bugfix] GitHub zip 解压后原先漏做解压后链接复查；补上并确保任何链接直接拒绝
      const walkLinks = (dir, out = []) => { for (const e of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, e.name); const st = lstatSync(p); if (st.isSymbolicLink() || (st.isFile() && st.nlink > 1)) out.push(p); if (e.isDirectory()) walkLinks(p, out); } return out; };
      if (walkLinks(extract).length) throw new Error('压缩包内包含符号链接或硬链接，已拒绝写入');
      let root = readdirSync(extract).map((x) => join(extract, x)).find((p) => statSync(p).isDirectory()) || extract;
      // [v0.52-bugfix] 原 startsWith(root) 未带路径分隔符，会误放行同前缀兄弟目录（如 repo-evil）；改用 relative 判越界
      if (parsed.sub) { const base = resolve(root); const sub = resolve(base, parsed.sub); const rel = relative(base, sub); if (rel !== '' && (rel.startsWith('..') || isAbsolute(rel))) throw new Error('子目录路径非法（越出仓库目录）'); root = sub; }
      if (!existsSync(root)) throw new Error('仓库子目录不存在');
      const manifest = readManifest(root);
      if (!manifest) {
        // 纯文件插件（JS 工具包或技能包）：无清单时生成 manifest.json
        const files = readdirSync(root).filter((f) => !f.startsWith('.'));
        const jsEntry = files.find((f) => f === 'index.js' || f.endsWith('.js'));
        if (!jsEntry) throw new Error('仓库中既没有 package.json/manifest.json，也没有有效入口 JS 文件');
        writeFileSync(join(root, 'manifest.json'), JSON.stringify({ name: `${parsed.repo}`, version: '0.0.0-github', entry: jsEntry, description: `GitHub 文件插件（${parsed.owner}/${parsed.repo}）` }, null, 2));
      }
      return commitDir(root, { source: 'github', sourceUrl: String(args?.url || ''), startedAt, detail: `branch=${branch}${parsed.sub ? ` sub=${parsed.sub}` : ''}` }, { branch });
    } catch (err) { appendLog({ action: 'install', source: 'github', sourceUrl: String(args?.url || ''), result: 'fail', failReason: String(err?.message || err), durationMs: now() - startedAt }); throw err; } finally { rmSync(tmp, { recursive: true, force: true }); }
  }

  async function installFromArchive(args) {
    const file = resolve(expandHome(String(args?.file_path || args?.archive || args?.path || '').trim()));
    if (!file || !existsSync(file) || !statSync(file).isFile()) throw new Error('找不到压缩包文件：' + (args?.file_path || ''));
    const lower = file.toLowerCase();
    const startedAt = now();
    const tmp = join(tmpRoot, `zip-${now()}-${Math.random().toString(36).slice(2, 7)}`);
    mkdirSync(tmp, { recursive: true });
    try {
      const entries = lower.endsWith('.tar.gz') || lower.endsWith('.tgz') ? await listTarEntries(file) : await listZipEntries(file);
      if (!entries) throw new Error('不支持的压缩包格式或无法读取（支持 zip / tar.gz）');
      const safe = checkArchiveEntries(entries);
      if (!safe.ok) throw new Error(safe.reason);
      // [v0.52-bugfix] 解压前检查总体积与条目数，防解压炸弹（tar 硬链接也已在预检中拒绝，避免解压时写穿目录）
      if (Number(entries.totalBytes) > MAX_UNPACK_BYTES) throw new Error(`压缩包解压后体积超过上限（${Math.round(MAX_UNPACK_BYTES / 1048576)}MB），已拒绝`);
      if (entries.length > MAX_ARCHIVE_ENTRIES) throw new Error(`压缩包条目数超过上限（${MAX_ARCHIVE_ENTRIES} 项），已拒绝`);
      const extract = join(tmp, 'extract'); mkdirSync(extract, { recursive: true });
      if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) await execFileAsync('tar', ['-xzf', file, '-C', extract], { timeout: cfg.timeoutMs, windowsHide: true });
      else await execFileAsync('unzip', ['-q', file, '-d', extract], { timeout: cfg.timeoutMs, windowsHide: true });
      // [v0.52-bugfix] 解压后二次检查：除符号链接外也拒绝硬链接（普通文件 nlink>1），防隐藏跨目录链接
      const walk = (dir, out = []) => { for (const e of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, e.name); const st = lstatSync(p); if (st.isSymbolicLink() || (st.isFile() && st.nlink > 1)) out.push(p); if (e.isDirectory()) walk(p, out); } return out; };
      if (walk(extract).length) throw new Error('压缩包内包含符号链接或硬链接，已拒绝写入');
      // [v0.52-bugfix] 原先只要解压目录下恰好有 1 个子目录就当作包根目录，根目录直接放 package.json + src/ 时误判缺清单。
      // 先检查根目录自身是否有清单，没有再考虑单层外层目录。
      const hasRootManifest = existsSync(join(extract, 'package.json')) || existsSync(join(extract, 'manifest.json'));
      const rootDirs = readdirSync(extract).map((x) => join(extract, x)).filter((p) => statSync(p).isDirectory());
      const rootDir = hasRootManifest ? extract : (rootDirs.length === 1 ? rootDirs[0] : extract);
      const manifest = readManifest(rootDir);
      if (!manifest) throw new Error('压缩包缺少清单（package.json 或 manifest.json），校验不通过，未写入磁盘');
      return commitDir(rootDir, { source: 'archive', sourceUrl: file, startedAt }, { archivePath: file });
    } catch (err) { appendLog({ action: 'install', source: 'archive', sourceUrl: file, result: 'fail', failReason: String(err?.message || err), durationMs: now() - startedAt }); throw err; } finally { rmSync(tmp, { recursive: true, force: true }); }
  }

  async function installFromLocal(args) {
    const src = resolve(expandHome(String(args?.path || args?.dir || '').trim()));
    if (!src || !existsSync(src) || !statSync(src).isDirectory()) throw new Error('本地目录不存在：' + (args?.path || ''));
    if (resolve(src) === sandbox || resolve(src).startsWith(sandbox + sep)) throw new Error('不能从沙箱目录内导入');
    const manifest = readManifest(src);
    if (!manifest) throw new Error('本地目录缺少 package.json 或 manifest.json');
    return commitDir(src, { source: 'local', sourceUrl: src, startedAt: now() }, {});
  }

  async function installFromMirror(args) {
    const url = String(args?.url || '').trim();
    if (!/^https?:\/\//i.test(url)) throw new Error('镜像地址必须是 http(s) 链接（.tgz / .zip 或 npm 包）');
    // [v0.52-bugfix] 原正则 /^https?:\/\/registry\.|npmjs\.org|npmmirror\.com/i 因未分组，URL 任意位置带 npmmirror.com 都会误入 npm 分支；
    // 且带 ?query 的 .zip 链接原先会被存成 pkg.tgz 当 tar 解压失败。现正确分组并识别路径扩展名。
    const isArchiveUrl = /\.(?:tgz|tar\.gz|zip)(?:$|[?#])/i.test(url);
    if (/^https?:\/\/(?:registry\.)?(?:npmjs\.org|npmmirror\.com)(?:\/|$)/i.test(url) && !isArchiveUrl) return installFromNpm({ spec: String(args?.spec || '').trim() || url });
    const tmp = join(tmpRoot, `mirror-${now()}-${Math.random().toString(36).slice(2, 7)}`);
    mkdirSync(tmp, { recursive: true });
    try {
      const isZip = /\.zip(?:$|[?#])/i.test(url);
      const file = join(tmp, isZip ? 'pkg.zip' : 'pkg.tgz');
      await downloadTo(url, file);
      return await installFromArchive({ file_path: file });
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }

  const installers = { npm: installFromNpm, github: installFromGithub, zip: installFromArchive, archive: installFromArchive, local: installFromLocal, mirror: installFromMirror };

  const tokenNoteOf = (p) => {
    const n = Number(p.toolsCount);
    if (n > 0) return `约 ${n * 300} ~ ${n * 800} tokens/轮（按工具数估算）`;
    if (p.tokenNote && p.tokenNote !== '未知') return p.tokenNote;
    return '待宿主加载后统计工具数（新插件通常会增加数百~数千 tokens/轮）';
  };
  async function runInstall(kind, args = {}, exec) {
    requireAdmin(exec);
    if (!cfg.enabled) throw new Error('「什么与什么」插件模块已关闭');
    if (args?.confirm !== true) throw new Error('安装插件前需要确认（confirm=true），请先核对来源、版本、安装脚本与外部地址');
    const fn = installers[String(kind || '').toLowerCase()];
    if (!fn) throw new Error(`不支持的安装方式：${kind}（可选 npm / github / zip / local / mirror）`);
    mkdirSync(tmpRoot, { recursive: true });
    return fn(args);
  }
  // [v0.52-bugfix] 并发安装/更新串行化：原先同时点两个安装会交叉读写 installed.json 并争用同一目录，造成记录丢失或回滚错乱
  let opQueue = Promise.resolve();
  const service = {
    sandbox,
    list: () => store.plugins.map((p) => ({ ...p, tokenNote: tokenNoteOf(p) })),
    logs: () => loadLogs(),
    install(kind, args = {}, exec) {
      const p = opQueue.then(() => runInstall(kind, args, exec));
      opQueue = p.then(() => undefined, () => undefined);
      return p;
    },
    toggle(id, enabled = true, exec) {
      // [v0.52-bugfix] 原先 toggle 没有权限校验；传了 exec（RPC/工具路径）时必须校验管理员，不传 exec 兼容内部受信调用
      if (exec !== undefined) requireAdmin(exec);
      const p = store.plugins.find((x) => x.id === id); if (!p) throw new Error('插件不存在：' + id);
      p.enabled = enabled !== false; saveStore();
      appendLog({ action: p.enabled ? 'enable' : 'disable', plugin: p.name, version: p.version, source: p.source, result: 'ok', durationMs: 0 });
      return p;
    },
    uninstall(id, { confirm = false, deleteData = false } = {}, exec) {
      if (exec !== undefined) requireAdmin(exec);
      if (confirm !== true) throw new Error('卸载插件需要二次确认（confirm=true）');
      const p = store.plugins.find((x) => x.id === id); if (!p) throw new Error('插件不存在：' + id);
      // [v0.52-bugfix] 删除目录前校验 p.dir 必须位于本机器人沙箱内，防止清单文件被篡改后误删沙箱外目录
      const insideSandbox = p.dir && resolve(p.dir).startsWith(sandbox + sep);
      try { if (deleteData && insideSandbox && existsSync(p.dir)) rmSync(p.dir, { recursive: true, force: true }); } catch { /* ignore */ }
      store.plugins = store.plugins.filter((x) => x.id !== id); saveStore();
      appendLog({ action: 'uninstall', plugin: p.name, version: p.version, source: p.source, result: 'ok', durationMs: 0, detail: deleteData ? '已删除插件目录' : '保留插件目录与数据' });
      return { deleted: true, dataKept: !deleteData };
    },
    async update(id, exec) {
      if (exec !== undefined) requireAdmin(exec);
      const p = store.plugins.find((x) => x.id === id); if (!p) throw new Error('插件不存在：' + id);
      // [v0.52-bugfix] 原先 npm 更新拿 p.sourceUrl（可能是 foo@1.0.0 锁版本字符串）重新装，永远装回旧版本还提示成功；
      // 且内部调用不传 exec 会绕过权限。现改为按包名拉最新版本、保留 GitHub 分支，并透传 exec。
      if (p.source === 'npm') return service.install('npm', { spec: String(p.name || '').trim() || p.sourceUrl, confirm: true }, exec);
      if (p.source === 'github') return service.install('github', { url: p.sourceUrl, branch: p.branch || '', confirm: true }, exec);
      throw new Error('该来源插件不支持一键更新，请重新导入新版本');
    },
    clearLogs() { writeJson(logFile, { logs: [] }); },
    resolveHubSettings,
  };
  deps.services && (deps.services.pluginHub = service);

  const registry = ctx?.get?.('tools') || ctx;
  const out = textOutput();
  const suffix = cfg.toolSuffix ? `_${cfg.toolSuffix}` : '';
  const T = (n) => `${n}${suffix}`;
  const register = (def) => { try { registry?.register?.(def); } catch (err) { ctx?.logger?.warn?.(`${TAG} 注册工具失败：${err?.message || err}`); } };
  register({
    name: T('plugin_hub_list'), description: 'List plugins installed in THIS bot\'s plugin sandbox ("什么与什么" 插件模块): name, version, source, enabled state, tools count, install time.', parameters: { type: 'object', properties: {}, additionalProperties: false }, output: out,
    execute: async () => {
      if (!store.plugins.length) return { text: '当前机器人还没有安装任何扩展插件。可用 plugin_hub_install 安装（npm / GitHub / 压缩包 / 本地目录 / 镜像），或到设置页「什么与什么」操作。' };
      return { text: `【什么与什么 · 已安装插件 ${store.plugins.length} 个】\n` + store.plugins.map((p) => `· ${p.name} v${p.version}｜${p.source}${p.sourceUrl ? `（${p.sourceUrl}）` : ''}｜${p.enabled ? '已启用' : '已禁用'}｜工具 ${p.toolsCount ?? '待统计'} 个｜预计每轮 Token：${tokenNoteOf(p)}｜安装于 ${new Date(p.installedAt).toLocaleString()}`).join('\n') }; },
  });
  register({
    name: T('plugin_hub_install'), description: 'Install a plugin into THIS bot\'s sandbox. kind: npm(package spec) / github(repo url) / zip(local archive) / local(directory) / mirror(http tgz/zip). Requires confirm=true and admin. Never writes to core plugin directory.', parameters: { type: 'object', properties: { kind: { type: 'string', enum: ['npm', 'github', 'zip', 'local', 'mirror'] }, spec: { type: 'string' }, url: { type: 'string' }, file_path: { type: 'string' }, path: { type: 'string' }, confirm: { type: 'boolean' } }, required: ['kind', 'confirm'], additionalProperties: false }, output: out,
    execute: async (args, exec) => {
      const rec = await service.install(args.kind, args, exec);
      return { text: `✅ 插件已安装到当前机器人沙箱：${rec.name} v${rec.version}（来源 ${rec.source}${rec.sourceUrl ? `：${rec.sourceUrl}` : ''}）\n启用状态：${rec.enabled ? '已启用' : '已禁用'}｜安装脚本：${rec.installScripts ? '包含（已跳过执行，如需执行请手动确认）' : '无'}｜预计每轮 Token：${tokenNoteOf(rec)}\n插件已登记到沙箱与清单；宿主加载器就绪/重载后才会真正注册运行。卸载/禁用可在设置页「什么与什么」操作。` };
    },
  });
  register({
    name: T('plugin_hub_uninstall'), description: 'Uninstall a plugin from THIS bot\'s sandbox. Requires confirm=true; optionally deleteData=true to remove its directory (default keeps data).', parameters: { type: 'object', properties: { id: { type: 'string' }, confirm: { type: 'boolean' }, delete_data: { type: 'boolean' } }, required: ['id', 'confirm'], additionalProperties: false }, output: out,
    execute: async (args, exec) => { requireAdmin(exec); const r = service.uninstall(String(args.id), { confirm: args.confirm === true, deleteData: args.delete_data === true }); return { text: `✅ 已卸载插件 ${args.id}（${r.dataKept ? '默认保留数据' : '已删除插件目录'}）` }; },
  });
  register({
    name: T('plugin_hub_logs'), description: 'Show recent plugin install/uninstall operations log for THIS bot (source, result, duration, failure reason).', parameters: { type: 'object', properties: { limit: { type: 'number' } }, additionalProperties: false }, output: out,
    execute: async (args) => { const logs = loadLogs().slice(0, Math.max(1, Math.min(50, Number(args?.limit) || 20))); return { text: logs.length ? `【插件操作日志】\n` + logs.map((l) => `· ${new Date(l.at).toLocaleString()}｜${l.action}｜${l.plugin || ''} ${l.version || ''}｜${l.source || ''}｜${l.result}｜${l.durationMs || 0}ms${l.failReason ? `｜失败：${l.failReason}` : ''}`).join('\n') : '暂无插件操作记录。' }; },
  });

  ctx?.logger?.info?.(`${TAG} 「什么与什么」插件模块已启用（沙箱=${sandbox}，已装 ${store.plugins.length} 个）`);
  return { service, tools: { T }, __testing: { normalizeGithubUrl, checkArchiveEntries, readManifest, installers, sandbox, store } };
};
export default { name, inject, apply, resolveHubSettings, resolvePluginConfig };
