/**
 * 知识库文件管理与网盘接入 RPC（v0.19.0）。
 * 供设置页「知识库与网页阅读」主题里的 KnowledgePanel 使用：
 *   knowledge.list / upload / delete / mkdir / parse / organize / prefs
 *   drives.list / save / remove / test / browse / import / download
 * 所有数据按 appId 隔离到 <knowledge dir>/，密码只存本地且列表接口不回传。
 */
import { join, resolve, basename } from 'node:path';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import {
  resolveSettings, listKnowledgeDir, listKnowledgeFolders, parseKnowledgeFile, organizeKnowledgeFile,
  deleteKnowledgePath, ingestKnowledgeBuffer, makeKnowledgeDir, setManagerPrefs, loadManagerMeta,
  MAX_UPLOAD_BYTES,
} from '../extras/knowledge/index.js';
import {
  listDrives, saveDrive, removeDrive, getDrive, browseDrive, downloadDriveFile, testDrive, searchDrive, uploadDriveFile,
  rcloneInfo, DRIVE_PROVIDERS, cmcloudAuth, quarkAuth,
} from '../extras/knowledge/cloud.js';
import { resolveBotDataDir } from '../shared/bot-storage.js';
import {
  getStorageSkillOverview, selectLocalStorage, fallbackToLocalStorage,
  startStorageSkillJob, getStorageSkillJob, cancelStorageSkillJob, friendlyError,
} from '../extras/pro/storage-skills.js';
import { expandHome, parseTargetString } from '../extras/common.js';
import { rpcOk, rpcFailure } from '../rpc-carrier.js';

const MAX_DRIVE_FILE_BYTES = 50 * 1024 * 1024;
const MAX_IMPORT_FILES = 30;
const MAX_IMPORT_TOTAL_BYTES = 100 * 1024 * 1024;
const MAX_IMPORT_DEPTH = 5;

function resolveKnowledgeConfig(config) {
  const raw = (config?.extras?.knowledge && typeof config.extras.knowledge === 'object') ? config.extras.knowledge : {};
  const rawDir = String(raw.dir ?? '').trim();
  const dir = rawDir ? resolve(expandHome(rawDir)) : resolveBotDataDir('knowledge', config?.appId);
  const pythonBin = raw.pythonBin || config?.extras?.pythonBin || process.env.QQBOT_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  return resolveSettings({ ...raw, dir, pythonBin });
}

function joinLocalRel(a, b) {
  const left = String(a ?? '').trim().replace(/^\/+|\/+$/g, '');
  const right = String(b ?? '').trim().replace(/^\/+|\/+$/g, '');
  return left && right ? `${left}/${right}` : (left || right);
}

function folderNameOf(p, fallback = '网盘导入') {
  const base = String(p ?? '').trim().replace(/\\/g, '/').split('/').filter(Boolean).pop() || '';
  const clean = base.replace(/[\x00-\x1f<>:"|?*]/g, '_').replace(/^\.+/, '').trim();
  return clean.slice(0, 60) || fallback;
}

async function importDrivePath(cfg, drive, options) {
  const ctx = options.ctx;
  const autoParse = options.autoParse !== false;
  const autoOrganize = options.autoOrganize !== false;
  const baseDir = String(options.dir ?? '').trim();
  const imported = [];
  const failed = [];
  const skipped = [];
  let filesSeen = 0;
  let totalBytes = 0;

  const importOne = async (remotePath, fallbackName, localDirRel) => {
    if (filesSeen >= MAX_IMPORT_FILES) { skipped.push({ path: remotePath, reason: `超过单次 ${MAX_IMPORT_FILES} 个文件上限` }); return; }
    filesSeen += 1;
    const dl = await downloadDriveFile(drive, remotePath, MAX_DRIVE_FILE_BYTES, cfg);
    if (totalBytes + dl.buffer.length > MAX_IMPORT_TOTAL_BYTES) {
      skipped.push({ path: remotePath, reason: `超过单次 ${Math.round(MAX_IMPORT_TOTAL_BYTES / 1048576)}MB 总量上限` });
      return;
    }
    totalBytes += dl.buffer.length;
    const res = await ingestKnowledgeBuffer(cfg, {
      filename: dl.filename || fallbackName, buffer: dl.buffer, dir: localDirRel,
      autoParse, autoOrganize, ctx, maxBytes: MAX_DRIVE_FILE_BYTES,
      sourceLabel: `drive:${drive.name}:${remotePath}`,
    });
    imported.push({ remotePath, ...res });
  };

  if (!options.isDir) {
    const relPath = String(options.path ?? '').trim();
    if (!relPath) throw new Error('缺少要导入的网盘文件路径');
    try { await importOne(relPath, relPath.split('/').pop() || '网盘文件', baseDir); }
    catch (err) { failed.push({ path: relPath, error: err instanceof Error ? err.message : String(err) }); }
  } else {
    const rootRemote = String(options.path ?? '').trim();
    const startLocal = autoOrganize ? baseDir : joinLocalRel(baseDir, folderNameOf(rootRemote, drive.name || '网盘导入'));
    const walk = async (remoteRel, localRel, depth) => {
      if (depth > MAX_IMPORT_DEPTH) return;
      let listing;
      try { listing = await browseDrive(drive, remoteRel, cfg); }
      catch (err) { failed.push({ path: remoteRel || '/', error: err instanceof Error ? err.message : String(err) }); return; }
      for (const entry of listing.entries) {
        if (filesSeen >= MAX_IMPORT_FILES) { skipped.push({ path: entry.path, reason: `超过单次 ${MAX_IMPORT_FILES} 个文件上限` }); continue; }
        if (entry.isDir) {
          await walk(entry.path, autoOrganize ? localRel : joinLocalRel(localRel, entry.name), depth + 1);
          continue;
        }
        if (Number(entry.size) > MAX_DRIVE_FILE_BYTES) {
          failed.push({ path: entry.path, error: `文件超过 ${Math.round(MAX_DRIVE_FILE_BYTES / 1048576)}MB 上限` });
          continue;
        }
        if (totalBytes + (Number(entry.size) || 0) > MAX_IMPORT_TOTAL_BYTES) {
          skipped.push({ path: entry.path, reason: `超过单次 ${Math.round(MAX_IMPORT_TOTAL_BYTES / 1048576)}MB 总量上限` });
          continue;
        }
        try { await importOne(entry.path, entry.name, localRel); }
        catch (err) { failed.push({ path: entry.path, error: err instanceof Error ? err.message : String(err) }); }
      }
    };
    await walk(rootRemote, startLocal, 1);
  }
  return { imported, failed, skipped, totalBytes, count: imported.length };
}

export function createKnowledgeRpcHandler(config, services = {}) {
  const cfgOf = typeof config === 'function' ? config : () => config;
  return async (method, payload = {}) => {
    try {
      const botConfig = cfgOf(payload?.appId);
      const cfg = resolveKnowledgeConfig(botConfig);
      const llmCtx = { get: (name) => (name === 'llm' ? services?.llm : undefined) };

      if (method === 'knowledge.list') {
        const listing = listKnowledgeDir(cfg, payload?.dir || '');
        return rpcOk({ ...listing, maxUploadMB: Math.round(MAX_UPLOAD_BYTES / 1048576), allowedExts: ['.txt', '.md', '.csv', '.json', '.html', '.xml', '.yaml', '.yml', '.docx', '.pptx', '.xlsx', '.pdf'] });
      }
      if (method === 'knowledge.tree') {
        return rpcOk(listKnowledgeFolders(cfg, payload?.dir || ''));
      }
      if (method === 'knowledge.prefs') {
        const prefs = setManagerPrefs(cfg, { autoParse: payload?.autoParse, autoOrganize: payload?.autoOrganize });
        return rpcOk({ prefs });
      }
      if (method === 'knowledge.mkdir') {
        const made = makeKnowledgeDir(cfg, payload?.dir || '', payload?.name || '');
        return rpcOk(made);
      }
      if (method === 'knowledge.upload') {
        const fileName = String(payload?.fileName ?? payload?.filename ?? '').trim();
        if (!fileName) return rpcFailure('qqbot/bad-request', '缺少文件名');
        const b64 = String(payload?.dataBase64 ?? '');
        if (!b64) return rpcFailure('qqbot/bad-request', '文件内容为空');
        const estimated = Math.floor((b64.length * 3) / 4);
        if (estimated > MAX_UPLOAD_BYTES + 3) return rpcFailure('qqbot/knowledge-too-large', `文件超过上传上限（${Math.round(MAX_UPLOAD_BYTES / 1048576)}MB）`);
        const buffer = Buffer.from(b64, 'base64');
        const prefs = loadManagerMeta(cfg).prefs;
        const autoParse = payload?.autoParse !== undefined ? payload.autoParse !== false : prefs.autoParse;
        const autoOrganize = payload?.autoOrganize !== undefined ? payload.autoOrganize !== false : prefs.autoOrganize;
        const item = await ingestKnowledgeBuffer(cfg, { filename: fileName, buffer, dir: payload?.dir || '', autoParse, autoOrganize, ctx: llmCtx, tags: payload?.tags });
        return rpcOk({ item });
      }
      if (method === 'knowledge.delete') {
        const res = deleteKnowledgePath(cfg, payload?.path || '');
        return rpcOk(res);
      }
      if (method === 'knowledge.parse') {
        const parsed = await parseKnowledgeFile(cfg, payload?.path || '', {});
        if (payload?.organize === true) {
          const org = await organizeKnowledgeFile(cfg, parsed.path, { ctx: llmCtx, folder: payload?.folder, tags: payload?.tags });
          return rpcOk({ parsed, organized: org });
        }
        return rpcOk({ parsed });
      }
      if (method === 'knowledge.organize') {
        const org = await organizeKnowledgeFile(cfg, payload?.path || '', { ctx: llmCtx, folder: payload?.folder, tags: payload?.tags });
        return rpcOk(org);
      }
      if (method === 'drives.list') {
        return rpcOk({ drives: listDrives(cfg), rclone: rcloneInfo(), providers: DRIVE_PROVIDERS, maxFileMB: Math.round(MAX_DRIVE_FILE_BYTES / 1048576), maxFiles: MAX_IMPORT_FILES });
      }
      if (method === 'drives.save') {
        const drive = saveDrive(cfg, payload || {});
        return rpcOk({ drive });
      }
      if (method === 'drives.remove') {
        const ok = removeDrive(cfg, payload?.id || '');
        if (!ok) return rpcFailure('qqbot/drive-not-found', '网盘配置不存在');
        return rpcOk({ removed: payload?.id });
      }
      if (method === 'drives.search') {
        const drive = getDrive(cfg, payload?.id || '');
        if (!drive) return rpcFailure('qqbot/drive-not-found', '网盘配置不存在');
        const res = await searchDrive(drive, payload?.query || '', { path: payload?.path || '', limit: payload?.limit }, cfg);
        return rpcOk(res);
      }
      if (method === 'drives.upload') {
        const drive = getDrive(cfg, payload?.id || '');
        if (!drive) return rpcFailure('qqbot/drive-not-found', '网盘配置不存在');
        const raw = String(payload?.dataBase64 || '').replace(/^data:[^,]*,/, '');
        if (!raw) return rpcFailure('qqbot/bad-request', '缺少要上传的文件数据');
        const buffer = Buffer.from(raw, 'base64');
        if (buffer.length === 0) return rpcFailure('qqbot/bad-request', '上传内容为空');
        if (buffer.length > 30 * 1024 * 1024) return rpcFailure('qqbot/bad-request', '设置页上传单个文件上限 30MB');
        const res = await uploadDriveFile(drive, payload?.dir || '', payload?.filename || '', buffer, cfg);
        return rpcOk(res);
      }
      if (method === 'drives.send') {
        const drive = getDrive(cfg, payload?.id || '');
        if (!drive) return rpcFailure('qqbot/drive-not-found', '网盘配置不存在');
        const entry = typeof services?.getBotEntry === 'function' ? services.getBotEntry(payload?.appId) : null;
        const ops = entry?.opsService;
        const sender = entry?.mediaSender;
        let target = payload?.target ? parseTargetString(String(payload.target)) : null;
        if (!target?.targetId) target = ops?.getLastTarget?.() ?? null;
        if (!target?.targetId) return rpcFailure('qqbot/drive-no-target', '还没有可用于发送的 QQ 会话：先在 QQ 里和机器人聊一句，或填写发送目标（如 group:群ID / c2c:用户ID）');
        if (typeof sender?.sendFile !== 'function') return rpcFailure('qqbot/drive-send-unavailable', '当前机器人尚未启动，无法发送文件到 QQ');
        const dl = await downloadDriveFile(drive, String(payload?.path || ''), MAX_DRIVE_FILE_BYTES, cfg);
        const tmp = mkdtempSync(join(tmpdir(), 'qqbot-drive-send-'));
        const filename = String(dl.filename || basename(String(payload?.path || '')) || '网盘文件').replace(/[\\/:*?"<>|]/g, '_');
        const p = join(tmp, filename);
        try {
          writeFileSync(p, dl.buffer);
          await sender.sendFile({ scope: target.scope || 'c2c', targetId: target.targetId }, p);
          return rpcOk({ sent: true, filename, bytes: dl.buffer.length, target });
        } finally { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ } }
      }
      // v0.49.0：从网盘下载文件并保存到当前机器人本地目录（知识库目录下 drive-downloads/）
      if (method === 'drives.download') {
        const drive = getDrive(cfg, payload?.id || '');
        if (!drive) return rpcFailure('qqbot/drive-not-found', '网盘配置不存在');
        const remotePath = String(payload?.path || '').trim();
        if (!remotePath) return rpcFailure('qqbot/bad-request', '缺少要下载的网盘文件路径');
        const dl = await downloadDriveFile(drive, remotePath, MAX_DRIVE_FILE_BYTES, cfg);
        const outDir = join(cfg.dir, 'drive-downloads');
        mkdirSync(outDir, { recursive: true });
        const rawName = String(dl.filename || payload?.filename || basename(remotePath) || '网盘文件');
        const safeName = rawName.replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '').trim().slice(0, 120) || '网盘文件';
        const dot = safeName.lastIndexOf('.');
        const stem = dot > 0 ? safeName.slice(0, dot) : safeName;
        const ext = dot > 0 ? safeName.slice(dot) : '';
        let dest = join(outDir, safeName);
        for (let i = 1; existsSync(dest) && i < 10000; i += 1) dest = join(outDir, `${stem}-${i}${ext}`);
        writeFileSync(dest, dl.buffer);
        return rpcOk({ path: dest, filename: basename(dest), bytes: dl.buffer.length });
      }
      if (method === 'drives.test' || method === 'drives.browse') {
        const drive = getDrive(cfg, payload?.id || '');
        if (!drive) return rpcFailure('qqbot/drive-not-found', '网盘配置不存在');
        if (method === 'drives.test') {
          const res = await testDrive(drive, cfg);
          return rpcOk(res);
        }
        const res = await browseDrive(drive, payload?.path || '', cfg);
        return rpcOk(res);
      }
      // v0.25.0：中国移动云盘授权（action = login 获取授权链接/二维码；status 检查并承接已完成授权）
      if (method === 'drives.cmcloudAuth') {
        const action = payload?.action === 'status' ? 'status' : 'login';
        const res = await cmcloudAuth(cfg, action);
        return rpcOk(res);
      }
      // v0.29.0：夸克网盘官方 Skill 授权（action = start 获取官方授权链接/二维码；status 检查；token 提交授权码）
      if (method === 'drives.quarkAuth') {
        const action = payload?.action === 'start' || payload?.action === 'token' ? payload.action : 'status';
        const res = await quarkAuth(cfg, action, payload?.code || '');
        return rpcOk(res);
      }

      // ── 存储位置：官方 Skill 云盘（夸克网盘 / 中国移动云盘）按需安装与授权 ──
      // 注意：以下接口永不删除或卸载已安装 Skill；长耗时操作一律后台任务 + 轮询，避免宿主 RPC 超时断连。
      if (method === 'drives.storageSkillStatus') {
        const driveCfg = { ...(botConfig || {}), appId: payload?.appId || botConfig?.appId || 'default' };
        const skOpts = { ...(services?.storageSkillOpts || {}) };
        const overview = await getStorageSkillOverview(driveCfg, skOpts);
        return rpcOk({ ok: true, overview });
      }
      if (method === 'drives.storageSkillSelectLocal') {
        const driveCfg = { ...(botConfig || {}), appId: payload?.appId || botConfig?.appId || 'default' };
        const skOpts = { ...(services?.storageSkillOpts || {}) };
        selectLocalStorage(driveCfg, skOpts);
        const overview = await getStorageSkillOverview(driveCfg, skOpts);
        return rpcOk({ ok: true, message: '已切换为本地存储（已安装的网盘 Skill 保留，未卸载）', overview });
      }
      if (method === 'drives.storageSkillStartJob') {
        const driveCfg = { ...(botConfig || {}), appId: payload?.appId || botConfig?.appId || 'default' };
        const skOpts = { ...(services?.storageSkillOpts || {}), logger: services?.logger };
        const kind = String(payload?.kind || '');
        if (!['prepare', 'authEntry', 'authVerify', 'syncNow'].includes(kind)) {
          return rpcOk({ ok: false, error: '不支持的存储操作类型' });
        }
        const providerId = String(payload?.provider || '');
        if (kind !== 'syncNow' ? providerId !== 'cmcloud' : (providerId !== '' && providerId !== 'cmcloud')) {
          return rpcOk({ ok: false, error: providerId === 'quark' ? '夸克网盘 Skill 存储选项已停用，请使用本地存储或中国移动云盘' : '请选择中国移动云盘后再操作' });
        }
        // 关键门控：只有用户在确认弹窗点击确认后（confirmed=true）才允许 prepare（下载/安装）
        if (kind === 'prepare' && payload?.confirmed !== true) {
          return rpcOk({ ok: false, error: '请先在确认弹窗中确认安装/复用后再执行', confirmedRequired: true });
        }
        const started = startStorageSkillJob(driveCfg, kind, kind === 'syncNow' ? (providerId || '') : providerId, {
          ...skOpts,
        });
        return rpcOk({ ok: true, ...started });
      }
      if (method === 'drives.storageSkillJob') {
        const driveCfg = { ...(botConfig || {}), appId: payload?.appId || botConfig?.appId || 'default' };
        const job = getStorageSkillJob(driveCfg, payload?.jobId || '');
        if (!job) return rpcOk({ ok: false, error: '任务不存在或已过期，请刷新状态确认结果' });
        return rpcOk({ ok: true, job });
      }
      if (method === 'drives.storageSkillCancelJob') {
        const driveCfg = { ...(botConfig || {}), appId: payload?.appId || botConfig?.appId || 'default' };
        const skOpts = { ...(services?.storageSkillOpts || {}) };
        const res = cancelStorageSkillJob(driveCfg, payload?.jobId || '', skOpts);
        // 取消进度任务同时确保当前存储位置保持本地
        selectLocalStorage(driveCfg, skOpts);
        return rpcOk({ ok: true, ...res, overview: await getStorageSkillOverview(driveCfg, skOpts) });
      }
      if (method === 'drives.import') {
        const drive = getDrive(cfg, payload?.id || '');
        if (!drive) return rpcFailure('qqbot/drive-not-found', '网盘配置不存在');
        const prefs = loadManagerMeta(cfg).prefs;
        const res = await importDrivePath(cfg, drive, {
          path: payload?.path || '',
          isDir: payload?.isDir === true,
          dir: payload?.dir || '',
          autoParse: payload?.autoParse !== undefined ? payload.autoParse !== false : prefs.autoParse,
          autoOrganize: payload?.autoOrganize !== undefined ? payload.autoOrganize !== false : prefs.autoOrganize,
          ctx: llmCtx,
        });
        return rpcOk(res);
      }
      return rpcFailure('qqbot/unknown-method', `未知的方法：${String(method)}`);
    } catch (err) {
      return rpcFailure('qqbot/knowledge', err instanceof Error ? err.message : String(err));
    }
  };
}
