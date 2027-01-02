/**
 * 「格式转换与解码」设置页 RPC（在线转换工作台 / 批量 ZIP / 图片工具箱 / 历史与清理 / 投递箱 / 查重）：
 *  - 按 payload.appId 路由到对应机器人的独立配置与独立输出目录（多机器人隔离）；
 *  - 所有转换均为纯本地计算，不调用大模型、不消耗 Token；
 *  - 上传文件统一写入该机器人 `<decoderOutDir>/uploads/`（绝不覆盖同名文件）；
 *  - 返回给前端的可下载文件严格限制在 outDir 内，并做体积预算（单次响应 base64 总量上限约 40MB），防止超大响应撑爆宿主通道；
 *  - 清理/查重移动/隔离还原均必须显式 confirmed=true。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { spawn } from '../process/child-processes.js';
import { apply as applyDecoder } from '../extras/decoder/index.js';
import { rpcOk, rpcFailure } from '../rpc-carrier.js';
import { resolveBotDataDir, getBotDataRoot, safeAppId } from '../shared/bot-storage.js';
import { resolveAgentCwd } from '../shared/dirs.js';
import { expandHome } from '../extras/common.js';
import { isInsidePath } from '../extras/decoder/dedupe.js';

const MIME_MAP = {
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp',
    '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.silk': 'application/octet-stream',
    '.mp4': 'video/mp4', '.webm': 'video/webm', '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.zip': 'application/zip', '.json': 'application/json', '.csv': 'text/csv;charset=utf-8', '.html': 'text/html;charset=utf-8',
    '.txt': 'text/plain;charset=utf-8', '.md': 'text/markdown;charset=utf-8', '.srt': 'application/x-subrip;charset=utf-8', '.vtt': 'text/vtt;charset=utf-8',
};
function mimeOf(name) { return MIME_MAP[extname(String(name)).toLowerCase()] || 'application/octet-stream'; }

function safeFileName(raw) {
    const base = String(raw || 'file').replace(/^.*[\\/]/, '').replace(/[\x00-\x1f\\/:*?"<>|]+/g, '_').trim() || 'file';
    if (base.length <= 120) return base;
    const ext = extname(base).slice(0, 20), stem = base.slice(0, 120 - ext.length);
    return stem + ext;
}

export function createDecoderRpcHandler(cfgOf, options = {}) {
    const logger = options.logger || console;
    const cache = new Map(); // safeAppId -> { sig, service, outDir }

    function getService(payload) {
        const cfg = cfgOf(payload?.appId) || {};
        const appId = String(cfg.appId || payload?.appId || '');
        const key = safeAppId(appId || 'default');
        const ex = cfg.extras?.decoder || {};
        const dir = resolve(expandHome(ex.dir || resolveBotDataDir('decoder', appId || cfg.appId)));
        const cwd = resolveAgentCwd(cfg.cwd);
        const workspace = cwd;
        const downloads = join(cwd, 'downloads', safeAppId(appId || 'default'));
        const botDataDir = cfg.botDataDir ? resolve(expandHome(cfg.botDataDir)) : getBotDataRoot(appId || cfg.appId);
        const knowledgeDir = cfg.extras?.knowledge?.dir || resolveBotDataDir('knowledge', appId || cfg.appId);
        const stickersDir = cfg.extras?.sticker?.dir || resolveBotDataDir('stickers', appId || cfg.appId);
        const sig = JSON.stringify({
            dir, enabled: ex.enabled !== false, maxMB: ex.maxMB, imageQuality: ex.imageQuality, ffmpegPath: ex.ffmpegPath || '',
            hotFolderEnabled: ex.hotFolderEnabled === true, hotFolderDir: ex.hotFolderDir || '', hotFolderTo: ex.hotFolderTo || 'txt',
            qrAutoScan: ex.qrAutoScan !== false,
        });
        const hit = cache.get(key);
        if (hit && hit.sig === sig) return hit;
        if (hit) { try { hit.service?.close?.(); } catch { /* ignore */ } cache.delete(key); }
        // 构造 decoder 运行实例，但不注册任何新工具到宿主（设置页直接调用 service 方法）
        const fakeCtx = { get: () => ({ register() {} }), logger: { info: () => {}, warn: (m) => logger?.warn?.(m), error: (m) => logger?.warn?.(m) } };
        const built = applyDecoder(fakeCtx, {
            ...(ex || {}), appId: appId || undefined, dir, workspace, downloads, botDataDir, knowledgeDir, stickersDir,
        }, { services: {} });
        // applyDecoder 是 async（函数返回 Promise），但内部 service 同步构造后通过 Promise resolve；统一异步获取并缓存 Promise 防并发重复创建
        const entryPromise = Promise.resolve(built).then((res) => {
            const service = res.service;
            service.__noAsyncTools = true;
            const realEntry = { sig, service, outDir: service.outDir };
            cache.set(key, realEntry);
            return realEntry;
        });
        // 先存一个同步占位 promise，避免并发首次请求重复构造
        const placeholder = { sig, __pending: entryPromise };
        cache.set(key, placeholder);
        return placeholder;
    }

    async function serviceFor(payload) {
        let entry = getService(payload);
        while (entry?.__pending) entry = await entry.__pending;
        // 若 getService 返回了 async apply 的 Promise 包装（此处 applyDecoder 为 async 函数）
        if (entry && typeof entry.then === 'function') entry = await entry;
        return entry;
    }

    function maxUploadBytes(service) {
        const m = Number(service?.formats?.().limits?.maxMB) || 50;
        return Math.min(100, Math.max(1, m)) * 1024 * 1024;
    }

    function writeUploads(outDir, files = []) {
        if (!Array.isArray(files) || !files.length) return [];
        if (files.length > 30) throw new Error('单次上传文件最多 30 个');
        const upDir = join(outDir, 'uploads');
        mkdirSync(upDir, { recursive: true });
        const paths = [];
        let totalBytes = 0;
        for (const f of files) {
            const b64raw = String(f?.dataBase64 || '');
            const b64 = b64raw.includes('base64,') ? b64raw.slice(b64raw.indexOf('base64,') + 7) : b64raw;
            if (!b64 || b64.length > 140 * 1024 * 1024 || !/^[A-Za-z0-9+/=\r\n]+$/.test(b64)) throw new Error(`文件「${f?.filename || ''}」编码无效或超过单次上传上限（100MB），请压缩后再上传`);
            const buf = Buffer.from(b64, 'base64');

            totalBytes += buf.length;
            if (totalBytes > 120 * 1024 * 1024) throw new Error('本批上传文件总大小超过 120MB 上限，请分批处理');
            const orig = safeFileName(f?.filename || 'file');
            const ext = extname(orig), stem = orig.slice(0, orig.length - ext.length) || 'file';
            let dest = join(upDir, orig), n = 1;
            while (existsSync(dest)) dest = join(upDir, `${stem}-${n++}${ext}`);
            writeFileSync(dest, buf);
            paths.push(dest);
        }
        return paths;
    }

    function collectDownloads(outDir, paths = [], zipPath = '') {
        const budget = { left: 40 * 1024 * 1024 }; // 40MB base64 预算
        const one = (p) => {
            const abs = resolve(String(p));
            if (!isInsidePath(outDir, abs) || !existsSync(abs)) return null;
            try {
                const st = statSync(abs);
                if (!st.isFile()) return null;
                const item = { name: basename(abs), path: abs, bytes: st.size, mime: mimeOf(abs), base64: '', preview: '' };
                if (st.size <= 30 * 1024 * 1024 && budget.left >= st.size * 1.38) {
                    item.base64 = readFileSync(abs).toString('base64');
                    budget.left -= item.base64.length;
                    if (item.mime.startsWith('image/') && st.size <= 8 * 1024 * 1024) item.preview = `data:${item.mime};base64,${item.base64}`;
                }
                return item;
            } catch { return null; }
        };
        const downloads = (paths || []).slice(0, 30).map(one).filter(Boolean);
        const zip = zipPath ? one(zipPath) : null;
        return { downloads, zip };
    }

    const handle = async function handle(method, payload = {}) {
        try {
            const { service } = await serviceFor(payload);
            const outDir = service.outDir;

            if (method === 'decoder.formats') return rpcOk(service.formats());

            if (method === 'decoder.convertText') {
                const text = String(payload?.text ?? '');
                if (text.length > 2 * 1024 * 1024) return rpcFailure('decoder/text-too-large', '文本超过 2 MB 内联转换上限');
                const r = await service.convertText(text, payload?.from || 'txt', payload?.to || '', payload?.options || {});
                return rpcOk({ result: r, ...collectDownloads(outDir, r.output ? [r.output] : []) });
            }

            if (method === 'decoder.convertFile') {
                let inputPath = String(payload?.path || payload?.input_path || '').trim();
                if (!inputPath && payload?.dataBase64) {
                    const ups = writeUploads(outDir, [{ filename: payload.filename || 'upload.bin', dataBase64: payload.dataBase64 }]);
                    inputPath = ups[0];
                }
                if (!inputPath) return rpcFailure('decoder/no-input', '请先选择要转换的文件');
                const opts = { ...(payload?.options || {}) };
                if (opts.subtitleBase64) {
                    const subPaths = writeUploads(outDir, [{ filename: opts.subtitleFilename || 'subtitle.srt', dataBase64: opts.subtitleBase64 }]);
                    opts.subtitle_path = subPaths[0];
                    delete opts.subtitleBase64;
                }
                const r = await service.convertFile(inputPath, payload?.to || '', opts);
                return rpcOk({ result: r, ...collectDownloads(outDir, r.output ? [r.output] : []) });
            }

            if (method === 'decoder.convertBatch') {
                const paths = Array.isArray(payload?.paths) ? [...payload.paths] : [];
                if (Array.isArray(payload?.files) && payload.files.length) paths.push(...writeUploads(outDir, payload.files));
                const r = await service.convertBatch(paths, payload?.to || '', payload?.options || {});
                const { zip } = collectDownloads(outDir, [], r.output);
                return rpcOk({ result: { total: r.total, succeeded: r.succeeded, failed: r.failed, detail: r.detail, items: r.items, elapsedMs: r.elapsedMs, output: r.output }, zipDownload: zip });
            }

            if (method === 'decoder.imageTool') {
                const paths = Array.isArray(payload?.paths) ? [...payload.paths] : [];
                if (Array.isArray(payload?.files) && payload.files.length) paths.push(...writeUploads(outDir, payload.files));
                const r = await service.imageTool(payload?.action || '', paths, payload?.args || {});
                const { downloads, zip } = collectDownloads(outDir, r.outputs, r.zip);
                return rpcOk({ result: { action: r.action, detail: r.detail, meta: r.meta, outputs: r.outputs, zip: r.zip, elapsedMs: r.elapsedMs }, downloads, zipDownload: zip });
            }

            if (method === 'decoder.hotFolderScan') {
                const status = service.hotFolderStatus();
                if (!status?.enabled) return rpcOk({ results: [], status, message: '投递箱当前未运行：请先开启上方「启用本地自动投递箱」开关并点击页面底部保存后，再来手动扫描。' });
                const results = await service.runHotFolderNow({ force: payload?.force === true });
                return rpcOk({ results, status: service.hotFolderStatus() });
            }

            if (method === 'decoder.history') return rpcOk(service.listHistory({ limit: payload?.limit || 100 }));

            if (method === 'decoder.historyClear') {
                if (payload?.confirmed !== true) return rpcFailure('decoder/confirm-required', '清空转换历史需要明确确认（不会删除任何文件，仅清空记录列表）');
                writeFileSync(join(outDir, 'history.json'), '[]', 'utf8');
                return rpcOk({ ok: true, message: '已清空转换历史记录（未删除任何文件）' });
            }

            if (method === 'decoder.cleanup') {
                const r = service.cleanupOutputs({
                    olderThanDays: Number(payload?.olderThanDays ?? 30),
                    maxTotalMB: Number(payload?.maxTotalMB ?? 0),
                    confirmed: payload?.confirmed === true,
                    purgeTrash: payload?.purgeTrash === true,
                });
                return rpcOk(r);
            }

            if (method === 'decoder.openDir') {
                // 只打开当前机器人解码器输出目录本身，不接受任意目录参数，防越界
                const target = service.outDir;
                const cmd = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
                try {
                    const child = spawn(cmd, [target], { detached: true, stdio: 'ignore', windowsHide: false });
                    let errored = false;
                    child.on('error', () => { errored = true; });
                    if (typeof child.unref === 'function') child.unref();
                    await new Promise((res) => setTimeout(res, 300));
                    if (errored) return rpcOk({ opened: false, dir: target, message: `当前环境无法直接打开系统文件管理器（可能无桌面会话），请手动访问目录：${target}` });
                    return rpcOk({ opened: true, dir: target, message: `已调用系统文件管理器打开输出目录：${target}` });
                } catch {
                    return rpcOk({ opened: false, dir: target, message: `未能自动唤起文件管理器，请手动打开目录：${target}` });
                }
            }

            if (method === 'decoder.dedupe') {
                const act = String(payload?.action || 'scan');
                if (act === 'scan') {
                    const r = await service.dedupeScan({ scope: payload?.scope || 'outputs', dir: payload?.dir || '', minKB: Number(payload?.minKB) || 0, includeSimilar: payload?.includeSimilar !== false });
                    return rpcOk(r);
                }
                if (act === 'clean') {
                    const r = service.dedupeClean({ paths: payload?.paths || [], confirmed: payload?.confirmed === true });
                    if (!r.ok) return rpcFailure('decoder/dedupe-confirm', r.error);
                    return rpcOk(r);
                }
                if (act === 'restore') {
                    const r = service.dedupeRestore({ batchDir: payload?.batchDir || '', confirmed: payload?.confirmed === true });
                    if (!r.ok) return rpcFailure('decoder/dedupe-restore', r.error || '还原失败');
                    return rpcOk(r);
                }
                return rpcFailure('decoder/dedupe-method', `未知查重动作：${act}`);
            }

            return rpcFailure('qqbot/unknown-method', `未知的解码器方法：${String(method)}`);
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            logger?.warn?.(`[decoder-rpc] ${method} 失败：${msg}`);
            return rpcFailure('decoder/failed', msg || '操作失败，请检查文件格式或参数后重试');
        }
    };
    handle.closeAll = () => {
        for (const entry of cache.values()) {
            try { entry?.service?.close?.(); } catch { /* ignore */ }
        }
        cache.clear();
    };
    return handle;
}

export default { createDecoderRpcHandler };
