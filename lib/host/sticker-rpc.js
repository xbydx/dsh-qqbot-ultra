/**
 * 表情包库设置页 RPC 端点（v0.9.5）
 *
 * 设置页「表情包与自定义表情」主题里可以直接上传自定义表情包、看宫格+标签。
 * 浏览器安全面走宿主 connection.fetch 的 /api 通道（与 config/manager 端点一致），
 * 这里只做授权后的业务校验：
 *   - sticker.list  : 返回库中表情（含缩略 dataUrl，方便设置页直接预览）
 *   - sticker.add   : 设置页上传一张图片（base64）→ 复用 addSticker 的
 *                     自动命名/打标签 / 转 GIF / 相似度去重（>80% 返回 similar，由设置页询问是否保留）
 *
 * 说明：图片 ≤ MAX_INLINE_BYTES 才内联 dataUrl（避免响应过大）；更大的只返回元数据不预览。
 */
import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import { copyDirRecursive } from '../shared/bot-storage.js';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { homedir } from 'node:os';
import { resolveSettings, loadIndex, saveIndex, addSticker, autoLabelImage, organizeStickerFolders, buildStickerTree, folderLabelOf, moveItemToFolder, cleanupEmptyDir, auditStickers, dedupeStickers } from '../extras/sticker/index.js';
import { loadQQFaceCatalog, loadEmojiCatalog, loadKaomojiCatalog, readQQFaceImage } from '../extras/sticker-catalog/index.js';
import { rpcOk, rpcFailure } from '../rpc-carrier.js';

/** v0.15.0：小工具（mkdir -p / 列目录） */
function mkdirpSync(dir) {
    mkdirSync(dir, { recursive: true });
}
function readdirSyncSafe(dir) {
    try {
        return readdirSync(dir);
    }
    catch {
        return [];
    }
}

/** v0.15.0：调用 Python 执行 zip 打包/解包（只用于表情包库导出/导入，不依赖第三方 npm 包） */
function pythonZip(pythonBin, script, args, timeout = 60000) {
    const bin = pythonBin || (process.platform === 'win32' ? 'python' : 'python3');
    try {
        const res = spawnSync(bin, ['-c', script, ...args], { encoding: 'utf8', timeout, windowsHide: true });
        if (res.error)
            return { ok: false, err: res.error.message };
        return { ok: res.status === 0, err: String(res.stderr || res.stdout || '').trim() };
    }
    catch (err) {
        return { ok: false, err: err instanceof Error ? err.message : String(err) };
    }
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const MAX_INLINE_BYTES = 3 * 1024 * 1024;   // 单张预览上限
const MAX_INLINE_TOTAL = 24 * 1024 * 1024;  // 一次 list 内联合计上限
const MAX_LIST_ITEMS = 200;
const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'];
const MIME_BY_EXT = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.bmp': 'image/bmp',
};

/** 按文件头补扩展名（用户上传的文件名可能没有扩展名或写错） */
function sniffExt(buf) {
    if (buf.length >= 12 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47)
        return '.png';
    if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
        return '.jpg';
    if (buf.length >= 6 && buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38)
        return '.gif';
    if (buf.length >= 12 && buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46
        && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50)
        return '.webp';
    if (buf.length >= 2 && buf[0] === 0x42 && buf[1] === 0x4d)
        return '.bmp';
    return '';
}

function buildSettings(config, payload, services) {
    const base = (config && config.extras && config.extras.sticker) || {};
    const globalPy = (config && config.extras && config.extras.pythonBin) || '';
    const convertToGif = payload.convertToGif === true
        ? true
        : payload.convertToGif === false
            ? false
            : base.convertToGif === true;
    const autoLabel = payload.autoLabel === true
        ? true
        : payload.autoLabel === false
            ? false
            : base.autoLabel !== false;
    // v0.13.0：表情包自动命名只认「表情包管理模型」（extras.sticker.labelProvider / labelModel），
    // 不再读取「图片与文件」里的视觉理解模型（config.vision）。
    const cfg = resolveSettings({
        ...base,
        dir: base.dir || join(homedir(), '.dsh-qqbot', 'stickers'),
        pythonBin: base.pythonBin || globalPy || '',
        convertToGif,
        autoLabel,
        labelProvider: base.labelProvider || '',
        labelModel: base.labelModel || '',
    });
    if (cfg.autoLabel && cfg.labelProvider && cfg.labelModel && services && services.llm && services.attachments) {
        cfg.labeler = (srcPath) => autoLabelImage({ ...cfg, services }, srcPath);
    }
    return cfg;
}

/** 在宿主 settings.yaml 里为表情包管理模型补 image 输入模态（动态导入，避免无宿主环境测试报错） */
async function ensureLabelModelInput(cfg) {
    if (!cfg.labelProvider || !cfg.labelModel)
        return;
    try {
        const mod = await import('../media/vision-tool.js');
        mod.ensureVisionInputModal({ enabled: true, provider: cfg.labelProvider, model: cfg.labelModel }, console);
    }
    catch { /* settings.yaml 不可写或非宿主环境：忽略，真正调用失败时会给出可读错误 */ }
}

/** 表情包条目 → 设置页展示用数据（带缩略 dataUrl） */
function decorate(cfg, item, budget) {
    let dataUrl = '';
    let truncated = false;
    if (budget && budget.left > 0) {
        try {
            const filePath = join(cfg.dir, item.folder || '', item.file);
            const size = statSync(filePath).size;
            if (size <= MAX_INLINE_BYTES && size <= budget.left) {
                const mime = MIME_BY_EXT[extname(item.file).toLowerCase()] || 'application/octet-stream';
                dataUrl = `data:${mime};base64,${readFileSync(filePath).toString('base64')}`;
                budget.left -= size;
            }
            else {
                truncated = true;
            }
        }
        catch {
            // 文件丢失：只展示元数据
        }
    }
    return {
        id: item.id,
        name: item.name || '',
        emotion: item.emotion || '',
        scene: item.scene || '',
        tags: Array.isArray(item.tags) ? item.tags : [],
        kind: item.kind || 'image',
        ext: item.ext || extname(item.file || ''),
        bytes: item.bytes || 0,
        uses: item.uses || 0,
        note: item.note || '',
        labeledBy: item.labeledBy || '',
        origin: item.origin || 'custom',
        folder: item.folder || '',
        createdAt: item.createdAt || '',
        file: item.file || '',
        dataUrl,
        truncated,
    };
}

export function createStickerRpcHandler(config, services) {
    // v0.15.2：config 可传函数 (appId) => 该机器人的配置；不传 appId 时沿用主机器人配置
    const cfgOf = typeof config === 'function' ? config : () => config;
    return async (method, payload) => {
        // 按调用方传入的 appId 取对应机器人的表情包库配置（payload.appId 缺省 = 主机器人）
        const config = cfgOf(payload?.appId);
        try {
            // v0.56.0：设置页「表情包」只读三栏目录（QQ 原生表情包 / emoji / 颜文字）
            if (method === 'sticker.qqface') {
                const { imageDir, ...catalog } = loadQQFaceCatalog();
                return rpcOk(catalog);
            }
            if (method === 'sticker.qqfaceImages') {
                const files = Array.isArray(payload?.files) ? payload.files : [];
                if (files.length === 0) return rpcOk({ images: {} });
                if (files.length > 120) return rpcFailure('qqbot/bad-request', '一次最多请求 120 张 QQ 表情图片');
                const images = {};
                for (const file of files) {
                    const dataUrl = readQQFaceImage(file);
                    if (dataUrl) images[String(file)] = dataUrl;
                }
                return rpcOk({ images });
            }
            if (method === 'sticker.emoji') {
                return rpcOk(loadEmojiCatalog());
            }
            if (method === 'sticker.kaomoji') {
                return rpcOk(loadKaomojiCatalog());
            }
            if (method === 'sticker.list') {
                const cfg = buildSettings(config, {}, services);
                // v0.13.1：打开设置页时也把旧版平铺文件整理进标签文件夹（幂等）
                if (cfg.groupFolders !== false) {
                    try { organizeStickerFolders(cfg); } catch { /* 整理失败不影响列表 */ }
                }
                const index = loadIndex(cfg.dir);
                const list = [...index.items].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
                const budget = { left: MAX_INLINE_TOTAL };
                const rows = list.slice(0, MAX_LIST_ITEMS).map(item => decorate(cfg, item, budget));
                return rpcOk({
                    items: rows,
                    count: index.items.length,
                    folderTree: buildStickerTree(index).folders,
                    dir: cfg.dir,
                    groupFolders: cfg.groupFolders !== false,
                    convertToGif: cfg.convertToGif,
                    autoLabel: cfg.autoLabel,
                    labelProvider: cfg.labelProvider,
                    labelModel: cfg.labelModel,
                    labelReady: Boolean(cfg.labelProvider && cfg.labelModel && services && services.llm && services.attachments),
                    visionReady: Boolean(cfg.labelProvider && cfg.labelModel && services && services.llm && services.attachments),
                });
            }
            if (method === 'sticker.test') {
                // 测试「表情包管理模型」能否正确识别图片并返回标签（不写入表情包库）
                const raw = String(payload.dataBase64 || '').replace(/^data:[^,]*,/, '');
                if (!raw) return rpcFailure('qqbot/bad-request', '缺少图片数据');
                let buf;
                try {
                    buf = Buffer.from(raw, 'base64');
                }
                catch {
                    return rpcFailure('qqbot/bad-request', '图片数据不是合法的 base64');
                }
                if (buf.length === 0) return rpcFailure('qqbot/bad-request', '图片内容为空');
                if (buf.length > MAX_UPLOAD_BYTES) return rpcFailure('qqbot/bad-request', '图片超过 20MB 上限');
                const fileName = typeof payload.fileName === 'string' && payload.fileName.trim() ? payload.fileName.trim() : 'test.png';
                let ext = extname(fileName).toLowerCase();
                if (!IMAGE_EXTS.includes(ext)) ext = sniffExt(buf);
                if (!IMAGE_EXTS.includes(ext)) return rpcFailure('qqbot/bad-request', '仅支持图片（png / jpg / gif / webp / bmp）');
                const cfg = buildSettings(config, {}, services);
                if (!cfg.labelProvider || !cfg.labelModel) {
                    return rpcFailure('qqbot/sticker-error', '未配置表情包管理模型：请先在「表情包管理模型」里选择模型并保存配置');
                }
                if (!services || !services.llm || !services.attachments) {
                    return rpcFailure('qqbot/sticker-error', 'DSH 的 llm / attachments 服务未就绪，无法调用表情包管理模型');
                }
                await ensureLabelModelInput(cfg);
                const tmpDir = mkdtempSync(join(tmpdir(), 'qqbot-sticker-'));
                const tmpPath = join(tmpDir, `test${ext}`);
                writeFileSync(tmpPath, buf);
                try {
                    const labels = await autoLabelImage({ ...cfg, services }, tmpPath, AbortSignal.timeout(60_000));
                    return rpcOk({ labels, provider: cfg.labelProvider, model: cfg.labelModel });
                }
                finally {
                    try { rmSync(tmpDir, { recursive: true, force: true }); } catch { /* 忽略清理失败 */ }
                }
            }
            if (method === 'sticker.add') {
                const raw = String(payload.dataBase64 || '').replace(/^data:[^,]*,/, '');
                if (!raw) return rpcFailure('qqbot/bad-request', '缺少图片数据');
                let buf;
                try {
                    buf = Buffer.from(raw, 'base64');
                }
                catch {
                    return rpcFailure('qqbot/bad-request', '图片数据不是合法的 base64');
                }
                if (buf.length === 0) return rpcFailure('qqbot/bad-request', '图片内容为空');
                if (buf.length > MAX_UPLOAD_BYTES) return rpcFailure('qqbot/bad-request', '图片超过 20MB 上限');
                const fileName = typeof payload.fileName === 'string' && payload.fileName.trim() ? payload.fileName.trim() : 'sticker.png';
                let ext = extname(fileName).toLowerCase();
                if (!IMAGE_EXTS.includes(ext)) ext = sniffExt(buf);
                if (!IMAGE_EXTS.includes(ext)) return rpcFailure('qqbot/bad-request', '仅支持图片（png / jpg / gif / webp / bmp）');

                const cfg = buildSettings(config, payload, services);
                if (cfg.autoLabel && cfg.labelProvider && cfg.labelModel) await ensureLabelModelInput(cfg);
                const tmpDir = mkdtempSync(join(tmpdir(), 'qqbot-sticker-'));
                const tmpPath = join(tmpDir, `upload${ext}`);
                writeFileSync(tmpPath, buf);
                try {
                    const args = {
                        path: tmpPath,
                        force: payload.force === true,
                    };
                    for (const key of ['name', 'emotion', 'scene', 'note']) {
                        if (typeof payload[key] === 'string' && payload[key].trim()) args[key] = payload[key].trim();
                    }
                    if (Array.isArray(payload.tags)) args.tags = payload.tags;
                    if (payload.convertToGif === true) args.convert_to_gif = true;
                    else if (payload.convertToGif === false) args.convert_to_gif = false;
                    const res = await addSticker(cfg, args);
                    if (res.status === 'similar') {
                        const budget = { left: MAX_INLINE_TOTAL };
                        return rpcOk({
                            status: 'similar',
                            similar: res.similar.map(s => ({ similarity: s.similarity, item: decorate(cfg, s.item, budget) })),
                            similaritySkipped: res.similaritySkipped || '',
                        });
                    }
                    return rpcOk({
                        status: 'added',
                        item: decorate(cfg, res.item, { left: MAX_INLINE_TOTAL }),
                        autoLabeled: Boolean(res.autoLabeled),
                        labelError: res.labelError || '',
                        similaritySkipped: res.similaritySkipped || '',
                    });
                }
                finally {
                    try { rmSync(tmpDir, { recursive: true, force: true }); } catch { /* 忽略清理失败 */ }
                }
            }
            // ── v0.15.0：批量管理 / 补审 / 导出导入 ──
            if (method === 'sticker.removeMany') {
                const ids = Array.isArray(payload.ids) ? payload.ids.filter((x) => typeof x === 'string' && x) : [];
                if (ids.length === 0) return rpcFailure('qqbot/bad-request', '缺少要删除的表情 id 列表');
                const cfg = buildSettings(config, {}, services);
                const index = loadIndex(cfg.dir);
                let removed = 0;
                const missing = [];
                for (const id of ids) {
                    const pos = index.items.findIndex((it) => it.id === id);
                    if (pos < 0) { missing.push(id); continue; }
                    const [item] = index.items.splice(pos, 1);
                    try { rmSync(join(cfg.dir, item.folder || '', item.file)); } catch { /* 文件可能已被手动删除 */ }
                    if (item.folder) { try { cleanupEmptyDir(join(cfg.dir, item.folder)); } catch { /* 忽略 */ } }
                    removed += 1;
                }
                saveIndex(cfg.dir, index);
                return rpcOk({ removed, missing, remaining: index.items.length });
            }
            if (method === 'sticker.relabel') {
                const ids = Array.isArray(payload.ids) ? payload.ids.filter((x) => typeof x === 'string' && x) : null;
                const onlyMissing = payload.all === true || ids === null;
                const cfg = buildSettings(config, {}, services);
                if (!cfg.labelProvider || !cfg.labelModel) {
                    return rpcFailure('qqbot/sticker-error', '未配置表情包管理模型：请先在「表情包管理模型」里选择模型并保存配置');
                }
                if (!services || !services.llm || !services.attachments) {
                    return rpcFailure('qqbot/sticker-error', 'DSH 的 llm / attachments 服务未就绪，无法调用表情包管理模型');
                }
                await ensureLabelModelInput(cfg);
                const index = loadIndex(cfg.dir);
                let targets;
                if (ids !== null) targets = index.items.filter((it) => ids.includes(it.id));
                else targets = index.items.filter((it) => !it.emotion && !(Array.isArray(it.tags) && it.tags.length > 0));
                const cap = Math.max(1, Math.min(100, Number(payload.limit ?? 60) || 60));
                const batch = targets.slice(0, cap);
                if (batch.length === 0) return rpcOk({ updated: 0, failed: [], total: targets.length, remaining: 0 });
                let updated = 0;
                const failed = [];
                const updatedItems = [];
                for (const item of batch) {
                    const src = join(cfg.dir, item.folder || '', item.file);
                    if (!existsSync(src)) { failed.push({ id: item.id, name: item.name, error: '图片文件不存在' }); continue; }
                    try {
                        const labels = await autoLabelImage({ ...cfg, services }, src, AbortSignal.timeout(60_000));
                        if (labels.name) item.name = labels.name;
                        if (labels.emotion) item.emotion = labels.emotion;
                        if (labels.scene) item.scene = labels.scene;
                        if (Array.isArray(labels.tags)) item.tags = labels.tags;
                        if (labels.note) item.note = labels.note;
                        item.labeledBy = `${cfg.labelProvider}/${cfg.labelModel}`;
                        item.updatedAt = new Date().toISOString();
                        delete item.labelError;
                        if (cfg.groupFolders !== false) {
                            try { moveItemToFolder(cfg, item, folderLabelOf(item)); } catch { /* 移动失败保留原位 */ }
                        }
                        saveIndex(cfg.dir, index);
                        updated += 1;
                        updatedItems.push({ id: item.id, name: item.name, emotion: item.emotion || '', scene: item.scene || '', tags: item.tags || [], folder: item.folder || '' });
                    }
                    catch (err) {
                        failed.push({ id: item.id, name: item.name, error: (err instanceof Error ? err.message : String(err)).slice(0, 200) });
                    }
                }
                return rpcOk({ updated, failed, total: targets.length, remaining: Math.max(0, targets.length - batch.length), items: updatedItems });
            }
            if (method === 'sticker.audit') {
                const cfg = buildSettings(config, {}, services);
                return rpcOk(auditStickers(cfg));
            }
            if (method === 'sticker.dedupe') {
                const cfg = buildSettings(config, {}, services);
                const res = dedupeStickers(cfg);
                const summary = auditStickers(cfg);
                return rpcOk({ ...res, audit: summary });
            }
            if (method === 'sticker.export') {
                const cfg = buildSettings(config, {}, services);
                if (!existsSync(cfg.dir)) return rpcFailure('qqbot/sticker-error', `表情包库目录不存在：${cfg.dir}`);
                const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
                const outDir = join(homedir(), '.dsh-qqbot', 'exports', String(config?.appId || 'default'));
                const rawDest = typeof payload.path === 'string' && payload.path.trim() ? payload.path.trim() : join(outDir, `stickers-${stamp}.zip`);
                const dest = rawDest.toLowerCase().endsWith('.zip') ? rawDest : `${rawDest}.zip`;
                try {
                    const py = (config?.extras?.pythonBin) || (config?.extras?.sticker?.pythonBin) || '';
                    const destNoExt = dest.slice(0, -4);
                    const res = pythonZip(py, 'import shutil,sys\nshutil.make_archive(sys.argv[1],"zip",sys.argv[2])', [destNoExt, cfg.dir]);
                    if (res.ok && existsSync(dest)) {
                        return rpcOk({ format: 'zip', path: dest, bytes: statSync(dest).size });
                    }
                    // Python 不可用：退化为复制整个目录为文件夹备份
                    const dirDest = destNoExt;
                    copyDirRecursive(cfg.dir, dirDest);
                    return rpcOk({ format: 'dir', path: dirDest, note: `未用 Python 压缩（${res.err || 'python 不可用'}），已导出为文件夹` });
                }
                catch (err) {
                    return rpcFailure('qqbot/sticker-error', `导出失败：${err instanceof Error ? err.message : String(err)}`);
                }
            }
            if (method === 'sticker.import') {
                const zipPath = typeof payload.path === 'string' ? payload.path.trim() : '';
                if (!zipPath) return rpcFailure('qqbot/bad-request', '请填写要导入的 zip 文件路径');
                if (!existsSync(zipPath)) return rpcFailure('qqbot/sticker-error', `找不到文件：${zipPath}`);
                const cfg = buildSettings(config, {}, services);
                const tmp = mkdtempSync(join(tmpdir(), 'qqbot-sticker-import-'));
                try {
                    let srcRoot = zipPath;
                    if (zipPath.toLowerCase().endsWith('.zip')) {
                        const py = (config?.extras?.pythonBin) || (config?.extras?.sticker?.pythonBin) || '';
                        const res = pythonZip(py, 'import zipfile,sys\nzipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])', [zipPath, tmp]);
                        if (!res.ok) return rpcFailure('qqbot/sticker-error', `解压失败（需要 Python）：${res.err}`);
                        srcRoot = tmp;
                    }
                    // 找 index.json：根目录或唯一一级子目录
                    let found = '';
                    const tryDirs = [srcRoot, join(srcRoot, 'dsh-qqbot-ultra-stickers')];
                    for (const d of tryDirs) if (existsSync(join(d, 'index.json'))) found = d;
                    if (!found && existsSync(srcRoot)) {
                        // 扫描一层子目录
                        const entries = readdirSyncSafe(srcRoot);
                        for (const name of entries) {
                            const d = join(srcRoot, name);
                            if (existsSync(join(d, 'index.json'))) { found = d; break; }
                        }
                    }
                    if (!found) return rpcFailure('qqbot/sticker-error', '压缩包里没有找到 index.json，不是有效的表情包库导出文件');
                    const srcIndex = JSON.parse(readFileSync(join(found, 'index.json'), 'utf8'));
                    const srcItems = Array.isArray(srcIndex.items) ? srcIndex.items : [];
                    const dst = loadIndex(cfg.dir);
                    const existingIds = new Set(dst.items.map((it) => it.id));
                    let imported = 0; const skipped = [];
                    for (const raw of srcItems) {
                        if (!raw || typeof raw.file !== 'string' || !raw.file) continue;
                        const srcFile = join(found, raw.folder || '', raw.file);
                        if (!existsSync(srcFile)) { skipped.push({ id: raw.id, reason: '缺少图片文件' }); continue; }
                        let item = { ...raw };
                        const folder = cfg.groupFolders === false ? '' : (raw.folder || folderLabelOf(raw));
                        if (!item.id || existingIds.has(item.id)) {
                            const base = `imp${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
                            item.id = base;
                            const ext = extname(raw.file);
                            item.file = `${base}_${String(raw.file).replace(/^[^_]+_/, '') || `${base}${ext}`}`;
                            if (!item.file) item.file = `${base}${ext}`;
                        }
                        item.folder = folder;
                        const destPath = join(cfg.dir, folder, item.file);
                        try {
                            mkdirpSync(dirname(destPath));
                            copyFileSync(srcFile, destPath);
                            dst.items.push(item);
                            existingIds.add(item.id);
                            imported += 1;
                        }
                        catch (err) {
                            skipped.push({ id: raw.id, reason: err instanceof Error ? err.message : String(err) });
                        }
                    }
                    if (imported > 0) saveIndex(cfg.dir, dst);
                    return rpcOk({ imported, skipped, skippedCount: skipped.length, total: dst.items.length });
                }
                catch (err) {
                    return rpcFailure('qqbot/sticker-error', `导入失败：${err instanceof Error ? err.message : String(err)}`);
                }
                finally {
                    try { rmSync(tmp, { recursive: true, force: true }); } catch { /* 忽略清理失败 */ }
                }
            }
            return rpcFailure('qqbot/unknown-method', `未知的方法：${String(method)}`);
        }
        catch (err) {
            return rpcFailure('qqbot/sticker-error', err instanceof Error ? err.message : String(err));
        }
    };
}
//# sourceMappingURL=sticker-rpc.js.map