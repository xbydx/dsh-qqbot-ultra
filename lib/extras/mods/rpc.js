/**
 * 模组与工坊 RPC 端点（endpoint = 'dsh-qqbot/mods'）
 *
 * 传输复用宿主 connection 通道（宿主已施加 Host/Origin 围栏与浏览器认证）；
 * 所有修改状态的操作均要求显式 confirm=true 或由已授权的设置页交互触发，并在
 * 本模块 store 的独立目录内落盘，绝不触碰核心配置与机器人隔离数据。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { spawn } from '../../process/child-processes.js';
import { zipSync } from 'fflate';
import { rpcOk, rpcFailure } from '../../rpc-carrier.js';
import { MOD_LIMITS, MOD_PERMISSIONS } from './constants.js';
import { ModError, parseModZip, compareSemver } from './manifest.js';
import { createModsStore } from './store.js';
import { generateModRequest } from './workshop.js';

const BUNDLED_DIR = fileURLToPath(new URL('./bundled/', import.meta.url));
const SPEC_FILES = ['README.md', 'MOD_SPEC.md', 'ICON_SPEC.md', 'TABS_SPEC.md', 'PERMISSIONS.md', 'CONTRIBUTING.md', 'mod.schema.json', 'LICENSE'];

function readBundledMeta() {
    try { return JSON.parse(readFileSync(join(BUNDLED_DIR, 'bundled-manifest.json'), 'utf8')); }
    catch { return { builtZips: [] }; }
}

function readDirMap(dir, prefix = '') {
    const out = {};
    if (!existsSync(dir)) return out;
    for (const name of readdirSync(dir).sort()) {
        if (name.startsWith('.')) continue;
        const full = join(dir, name);
        const rel = prefix ? `${prefix}/${name}` : name;
        if (readdirSyncSafeDir(full)) Object.assign(out, readDirMap(full, rel));
        else out[rel] = new Uint8Array(readFileSync(full));
    }
    return out;
}
import { statSync } from 'node:fs';
function readdirSyncSafeDir(p) { try { return statSync(p).isDirectory(); } catch { return false; } }

function zipFilesMap(map) {
    const sorted = {};
    for (const k of Object.keys(map).sort()) sorted[k] = map[k];
    return Buffer.from(zipSync(sorted, { level: 6 }));
}

export function createModsRpcHandler(options = {}) {
    const logger = options.logger || console;
    const store = options.store || createModsStore(options.storeOptions || {});
    const previews = new Map();

    function prunePreviews() {
        const now = Date.now();
        for (const [token, p] of previews.entries()) {
            if (now - p.createdAt > MOD_LIMITS.previewTtlMs) previews.delete(token);
        }
        while (previews.size > 20) {
            const oldestKey = previews.keys().next().value;
            previews.delete(oldestKey);
        }
    }

    function takePreview(token) {
        prunePreviews();
        const key = String(token || '');
        const p = previews.get(key);
        if (!p) throw new ModError('PREVIEW_EXPIRED', '导入预览已过期或不存在（有效期 10 分钟），请重新选择 zip 文件导入');
        return p;
    }

    function fullList(extraMeta) {
        const base = store.list();
        const meta = readBundledMeta();
        return {
            ...base,
            ...(extraMeta ? { meta: extraMeta } : {}),
            bundledExamples: (meta.builtZips || []).map((b) => ({ ...b })),
            specDocs: SPEC_FILES.map((name) => ({ name, title: name === 'mod.schema.json' ? 'mod.schema.json（JSON Schema）' : name === 'LICENSE' ? 'LICENSE（MIT 许可证）' : name })),
        };
    }

    function decodeBase64Payload(dataBase64, maxBytes, label) {
        if (typeof dataBase64 !== 'string' || !dataBase64) throw new ModError('PAYLOAD_EMPTY', `${label}数据为空`);
        const approxBytes = Math.floor(dataBase64.length * 3 / 4);
        if (approxBytes > maxBytes + 1024) throw new ModError('ZIP_TOO_LARGE', `${label}超过大小上限（${(maxBytes / 1048576).toFixed(0)} MB）`);
        const buf = Buffer.from(dataBase64, 'base64');
        if (!buf.length) throw new ModError('PAYLOAD_EMPTY', `${label}解码后为空`);
        if (buf.length > maxBytes) throw new ModError('ZIP_TOO_LARGE', `${label}实际大小超过上限（${(maxBytes / 1048576).toFixed(0)} MB）`);
        return buf;
    }

    async function openFolder(targetDir) {
        const cmd = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
        try {
            const child = spawn(cmd, [targetDir], { detached: true, stdio: 'ignore', windowsHide: false });
            let errored = false;
            child.on('error', () => { errored = true; });
            if (typeof child.unref === 'function') child.unref();
            await new Promise((res) => setTimeout(res, 300));
            if (errored) return { opened: false, dir: targetDir, message: `当前运行环境无桌面文件管理器（服务器/无头环境），请手动打开目录：${targetDir}` };
            return { opened: true, dir: targetDir, message: `已调用系统文件管理器打开目录：${targetDir}` };
        } catch {
            return { opened: false, dir: targetDir, message: `未能自动唤起文件管理器，请手动访问目录：${targetDir}` };
        }
    }

    return async function modsRpcHandler(method, payload = {}) {
        try {
            const p = payload && typeof payload === 'object' ? payload : {};
            switch (method) {
                case 'mods.list':
                    return rpcOk(fullList());

                case 'mods.inspectZip': {
                    const buf = decodeBase64Payload(p.dataBase64, MOD_LIMITS.maxZipBytes, '模组 zip');
                    const parsed = parseModZip(buf);
                    prunePreviews();
                    const token = randomBytes(16).toString('hex');
                    previews.set(token, { parsed, filename: String(p.filename || 'mod.zip').slice(0, 120), createdAt: Date.now() });
                    const cur = store.list();
                    const existing = cur.mods.find((m) => m.id === parsed.manifest.id);
                    const versionConflict = existing ? compareSemver(parsed.manifest.version, existing.manifest.version) <= 0 : false;
                    const iconConflicts = Object.keys(parsed.manifest.contributes.icons || {})
                        .filter((slot) => cur.effective.icons[slot] && cur.effective.icons[slot].modId !== parsed.manifest.id)
                        .map((slot) => ({ slot, otherModId: cur.effective.icons[slot].modId, otherModName: cur.effective.icons[slot].modId && cur.mods.find((m) => m.id === cur.effective.icons[slot].modId)?.manifest?.name || cur.effective.icons[slot].modId }));
                    const requestedPermissions = parsed.manifest.permissions.map((id) => ({ id, ...MOD_PERMISSIONS[id] }));
                    return rpcOk({
                        token,
                        filename: String(p.filename || 'mod.zip'),
                        manifest: parsed.manifest,
                        iconPreviews: parsed.iconPreviews,
                        warnings: parsed.warnings,
                        summary: parsed.summary,
                        isUpdate: Boolean(existing),
                        currentVersion: existing?.manifest?.version || null,
                        enabledCurrent: existing?.enabled ?? null,
                        versionConflict,
                        iconConflicts,
                        requestedPermissions,
                        targetDir: store.modDir(parsed.manifest.id),
                    });
                }

                case 'mods.install': {
                    const pv = takePreview(p.token);
                    const r = store.installParsed(pv.parsed, {
                        grantedPermissions: Array.isArray(p.grantedPermissions) ? p.grantedPermissions : undefined,
                        confirm: p.confirm === true,
                        sourceFileName: pv.filename,
                    });
                    previews.delete(String(p.token || ''));
                    return rpcOk(fullList({
                        action: r.isUpdate ? 'update' : 'install',
                        id: r.entry.id,
                        name: r.entry.manifest.name,
                        version: r.entry.manifest.version,
                        previousVersion: r.previousVersion,
                        pendingPermissions: r.pendingPermissions,
                        message: r.isUpdate
                            ? `已更新模组「${r.entry.manifest.name}」到 v${r.entry.manifest.version}（旧版本 v${r.previousVersion} 已备份，可在详情页回滚）`
                            : `已安装并启用模组「${r.entry.manifest.name}」v${r.entry.manifest.version}`,
                    }));
                }

                case 'mods.setEnabled':
                    store.setEnabled(String(p.id || ''), p.enabled);
                    return rpcOk(fullList());

                case 'mods.setPermissions':
                    store.setPermissions(String(p.id || ''), p.permissions);
                    return rpcOk(fullList({ action: 'permissions', id: String(p.id || '') }));

                case 'mods.rollback': {
                    const curBefore = store.list().mods.find((m) => m.id === p.id);
                    const restoredVerBefore = curBefore?.manifest.version;
                    const l = store.rollback(String(p.id || ''), p.confirm === true);
                    const after = l.mods.find((m) => m.id === p.id);
                    return rpcOk({ ...l, meta: { action: 'rollback', message: `已回滚模组「${after?.manifest?.name || p.id}」到 v${after?.manifest?.version}（回滚前版本 v${restoredVerBefore}）` } });
                }

                case 'mods.uninstall': {
                    const l = store.uninstall(String(p.id || ''), p.confirm === true, p.keepData === true);
                    return rpcOk({ ...l, meta: { action: 'uninstall', message: '模组已卸载，其目录、历史快照与模组配置已清理' } });
                }

                case 'mods.toggleIcon':
                    store.toggleIcon(String(p.id || ''), String(p.slot || ''), p.enabled === true);
                    return rpcOk(fullList());

                case 'mods.replaceIcon': {
                    if (p.confirm !== true) throw new ModError('CONFIRM_REQUIRED', '替换图标需要确认（confirm=true）');
                    const b64 = String(p.dataBase64 || '');
                    if (b64.length > Math.ceil(MOD_LIMITS.maxIconBytes * 4 / 3) + 64) throw new ModError('ICON_TOO_LARGE', '替换图标超过 2 MB 上限');
                    const r = store.replaceIcon(String(p.id || ''), String(p.slot || ''), String(p.filename || ''), b64);
                    return rpcOk({ ...r.list, meta: { action: 'replaceIcon', slot: p.slot, dataUrl: r.dataUrl, message: `已替换图标槽位「${p.slot}」（原模组图标保留未动，可随时还原）` } });
                }

                case 'mods.resetIcons':
                    store.resetIcons(String(p.id || ''), String(p.mode || 'custom'), p.slot ? String(p.slot) : undefined);
                    return rpcOk(fullList());

                case 'mods.setSetting': {
                    const r = store.setSetting(String(p.id || ''), String(p.key || ''), p.value);
                    return rpcOk({ ...r.list, meta: { action: 'setSetting', key: p.key, message: `已保存模组配置项「${p.key}」` } });
                }

                case 'mods.setActiveTheme':
                    return rpcOk(store.setActiveTheme(p.modId ? String(p.modId) : null, p.themeId ? String(p.themeId) : null));

                case 'mods.readAsset':
                    return rpcOk(store.readAsset(String(p.id || ''), String(p.path || '')));

                case 'mods.readDoc':
                    return rpcOk(store.readDocText(String(p.id || ''), p.path ? String(p.path) : 'README.md'));

                case 'mods.openDir': {
                    const id = String(p.id || '');
                    store.list(); // 触发存在性读取（不抛错则继续）
                    const target = p.scope === 'data' ? store.getModsDataDir(id) : store.modDir(id);
                    if (!existsSync(target)) throw new ModError('DIR_NOT_FOUND', `目录不存在：${target}`);
                    return rpcOk(await openFolder(target));
                }

                case 'mods.getPath': {
                    const id = String(p.id || '');
                    const cur = store.list();
                    const m = cur.mods.find((x) => x.id === id);
                    if (!m) throw new ModError('MOD_NOT_FOUND', `未找到模组：${id}`);
                    return rpcOk({ dir: m.dir, dataDir: m.dataDir });
                }

                case 'mods.reload': {
                    const r = store.reloadFromDisk(String(p.id || ''));
                    return rpcOk(fullList({ action: 'reload', message: r.message, pendingPermissions: r.pendingPermissions }));
                }

                case 'mods.workshopGenerate': {
                    const record = generateModRequest({
                        description: p.description,
                        modType: p.modType,
                        modName: p.modName,
                        modId: p.modId,
                        author: p.author,
                        targets: p.targets,
                        version: p.version,
                    });
                    const history = store.saveWorkshopHistory(record);
                    return rpcOk({ record, history, mode: 'template-offline' });
                }

                case 'mods.workshopHistory':
                    return rpcOk({ history: store.listWorkshopHistory() });

                case 'mods.workshopHistoryDelete':
                    return rpcOk({ history: store.deleteWorkshopHistory(String(p.id || '')) });

                case 'mods.workshopHistoryClear':
                    if (p.confirm !== true) throw new ModError('CONFIRM_REQUIRED', '清空工坊历史需要确认');
                    return rpcOk({ history: store.clearWorkshopHistory() });

                case 'mods.specDoc': {
                    const name = String(p.name || 'MOD_SPEC.md');
                    if (!SPEC_FILES.includes(name)) throw new ModError('SPEC_DOC_UNKNOWN', `未知规范文档：${name}`);
                    const fp = join(BUNDLED_DIR, 'spec', name);
                    if (!existsSync(fp)) throw new ModError('SPEC_DOC_MISSING', '内置规范文档缺失，请检查插件安装完整性');
                    return rpcOk({ name, content: readFileSync(fp, 'utf8') });
                }

                case 'mods.exportExample': {
                    const dirName = String(p.exampleDir || '');
                    const meta = readBundledMeta();
                    const entry = (meta.builtZips || []).find((b) => b.exampleDir === dirName);
                    if (!entry) throw new ModError('EXAMPLE_UNKNOWN', `未知示例模组：${dirName}`);
                    const files = readDirMap(join(BUNDLED_DIR, 'examples', dirName));
                    const zipBuf = zipFilesMap(files);
                    return rpcOk({ filename: entry.zipName, dataBase64: zipBuf.toString('base64'), size: zipBuf.length });
                }

                case 'mods.exportTemplate': {
                    const files = readDirMap(join(BUNDLED_DIR, 'template'), 'template');
                    // template zip 根目录直接放 mod.json 等文件，方便用户解压即用
                    const rootFiles = readDirMap(join(BUNDLED_DIR, 'template'));
                    void files;
                    const zipBuf = zipFilesMap(rootFiles);
                    return rpcOk({ filename: 'dsh-qqbot-mod-template.zip', dataBase64: zipBuf.toString('base64'), size: zipBuf.length });
                }

                case 'mods.exportSpecRepo': {
                    const map = {};
                    for (const f of SPEC_FILES) {
                        map[f] = new Uint8Array(readFileSync(join(BUNDLED_DIR, 'spec', f)));
                    }
                    Object.assign(map, readDirMap(join(BUNDLED_DIR, 'template'), 'template'));
                    const meta = readBundledMeta();
                    for (const b of meta.builtZips || []) {
                        const exDir = join(BUNDLED_DIR, 'examples', b.exampleDir);
                        Object.assign(map, readDirMap(exDir, `examples/${b.exampleDir}`));
                        map[`examples/${b.zipName}`] = zipFilesMap(readDirMap(exDir));
                    }
                    const zipBuf = zipFilesMap(map);
                    return rpcOk({ filename: 'dsh-qqbot-ultra-skin-main.zip', dataBase64: zipBuf.toString('base64'), size: zipBuf.length });
                }

                default:
                    return rpcFailure('qqbot/unknown-method', `未知的模组 RPC 方法：${String(method)}`);
            }
        } catch (err) {
            if (err instanceof ModError) return rpcFailure(err.code, err.message);
            const msg = err instanceof Error ? err.message : String(err);
            try { logger?.warn?.(`[mods] RPC ${String(method)} 异常：${msg}`); } catch { /* ignore */ }
            return rpcFailure('mods/internal', msg);
        }
    };
}
