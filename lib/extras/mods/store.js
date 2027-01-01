/**
 * 模组持久化与生命周期管理 — 独立目录存储，不触碰核心配置与多机器人隔离目录
 *
 * 目录布局（rootDir 默认 <QQBOT_DATA_DIR 或 ~/.dsh-qqbot>/mods，可用 options.rootDir 显式覆盖）：
 *   mods/
 *     registry.json                 模组注册表（清单、启停、已授权权限、单项图标开关等）
 *     settings/<modId>.json         模组自己的配置项（升级/回滚文件不丢配置）
 *     <modId>/                      当前版本文件（mod.json + icons/...）
 *     <modId>/custom-icons/         玩家在详情页手动替换的图标（不覆盖模组原始 icons/ 文件）
 *     .versions/<modId>/<stamp>/    历史版本快照（最多保留 3 个，用于「回滚」）
 *     workshop-history.json         工坊最近生成记录（最多 20 条）
 *   mods-data/<modId>/              声明 storage.own 权限时的模组独立存储目录
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, rmSync, readdirSync, statSync, cpSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { MOD_LIMITS, MOD_PERMISSIONS, MOD_ID_PATTERN, PERMISSION_IDS, ICON_SLOTS, THEME_VAR_WHITELIST } from './constants.js';
import { ModError, inspectIconBuffer, iconBufferToDataUrl, validateManifest, validateSettingValue, extLower } from './manifest.js';

export function defaultPluginDataRoot() {
    const envDir = process.env.QQBOT_DATA_DIR;
    return envDir && isAbsolute(envDir) ? resolve(envDir) : resolve(homedir(), '.dsh-qqbot');
}

function atomicWriteJson(filePath, value) {
    mkdirSync(resolve(filePath, '..'), { recursive: true });
    const tmp = `${filePath}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
    writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
    renameSync(tmp, filePath);
}

function readJsonSafe(filePath, fallback) {
    try {
        if (!existsSync(filePath)) return fallback;
        return JSON.parse(readFileSync(filePath, 'utf8'));
    } catch {
        return fallback;
    }
}

function stampNow() {
    const d = new Date();
    const pad = (n, w = 2) => String(n).padStart(w, '0');
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${pad(d.getMilliseconds(), 3)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function createModsStore(options = {}) {
    const baseRoot = options.rootDir ? resolve(options.rootDir) : resolve(defaultPluginDataRoot(), 'mods');
    const dataBaseRoot = options.dataRootDir ? resolve(options.dataRootDir) : resolve(baseRoot, '..', 'mods-data');
    const registryPath = join(baseRoot, 'registry.json');
    const settingsDir = join(baseRoot, 'settings');
    const versionsRoot = join(baseRoot, '.versions');
    const workshopPath = join(baseRoot, 'workshop-history.json');

    function assertModId(id) {
        if (typeof id !== 'string' || !MOD_ID_PATTERN.test(id)) throw new ModError('MOD_ID', `非法模组 id：${String(id)}`);
        return id;
    }

    function readRegistry() {
        const r = readJsonSafe(registryPath, { version: 1, mods: {}, activeTheme: null });
        if (!r || typeof r !== 'object' || !r.mods || typeof r.mods !== 'object') return { version: 1, mods: {}, activeTheme: null };
        return r;
    }

    function writeRegistry(r) {
        atomicWriteJson(registryPath, r);
    }

    function modDir(id) { return join(baseRoot, assertModId(id)); }
    function dataDir(id) { return join(dataBaseRoot, assertModId(id)); }
    function settingsPath(id) { return join(settingsDir, `${assertModId(id)}.json`); }

    function readSettings(id, manifest) {
        const saved = readJsonSafe(settingsPath(id), {});
        const out = {};
        for (const f of manifest.contributes?.settings?.fields || []) {
            const v = Object.prototype.hasOwnProperty.call(saved, f.key) ? saved[f.key] : f.default;
            try { out[f.key] = validateSettingValue(f, v); } catch { out[f.key] = f.default; }
        }
        return out;
    }

    function writeSettingsFile(id, values) {
        atomicWriteJson(settingsPath(id), values);
    }

    function snapshotsOf(id) {
        const dir = join(versionsRoot, assertModId(id));
        if (!existsSync(dir)) return [];
        return readdirSync(dir, { withFileTypes: true })
            .filter((d) => d.isDirectory())
            .map((d) => join(dir, d.name))
            .sort()
            .reverse();
    }

    function snapshotCurrent(id, manifest) {
        const src = modDir(id);
        if (!existsSync(src)) return null;
        const dstParent = join(versionsRoot, id);
        mkdirSync(dstParent, { recursive: true });
        const dst = join(dstParent, `${manifest?.version || 'unknown'}-${stampNow()}`);
        cpSync(src, dst, { recursive: true });
        // 只保留最近 N 份快照，防磁盘无限增长
        const all = readdirSync(dstParent, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort().reverse();
        for (const old of all.slice(MOD_LIMITS.maxSnapshots)) {
            rmSync(join(dstParent, old), { recursive: true, force: true });
        }
        return dst;
    }

    function assertPermissionsSubset(requested, manifestPermissions) {
        if (requested === undefined || requested === null) return [...manifestPermissions];
        if (!Array.isArray(requested)) throw new ModError('PERMISSION_INVALID', 'permissions 必须是数组');
        for (const p of requested) {
            if (!PERMISSION_IDS.includes(p)) throw new ModError('PERMISSION_UNKNOWN', `未知权限：${String(p)}`);
            if (!manifestPermissions.includes(p)) throw new ModError('PERMISSION_OVERGRANT', `模组并未申请权限「${p}」，拒绝授予越权权限`);
        }
        return manifestPermissions.filter((p) => requested.includes(p));
    }

    function writeFilesToDir(filesMap, targetDir) {
        mkdirSync(targetDir, { recursive: true });
        for (const [rel, buf] of filesMap.entries()) {
            if (rel === 'custom-icons' || rel.startsWith('custom-icons/')) continue;
            const abs = resolve(targetDir, rel);
            if (!abs.startsWith(resolve(targetDir) + (process.platform === 'win32' ? '\\' : '/'))) throw new ModError('PATH_TRAVERSAL', `写入路径越界：${rel}`);
            mkdirSync(resolve(abs, '..'), { recursive: true });
            writeFileSync(abs, buf);
        }
    }

    function atomicSwapDir(stagingDir, targetDir) {
        mkdirSync(resolve(targetDir, '..'), { recursive: true });
        if (!existsSync(targetDir)) {
            renameSync(stagingDir, targetDir);
            return;
        }
        const aside = `${targetDir}.aside-${stampNow()}`;
        renameSync(targetDir, aside);
        try {
            renameSync(stagingDir, targetDir);
        } catch (e) {
            try { renameSync(aside, targetDir); } catch { /* best-effort */ }
            throw e;
        }
        try { rmSync(aside, { recursive: true, force: true }); } catch { /* 残留目录不影响正确性 */ }
    }

    /** 安装（或更新，同 id）— 必须 confirm=true */
    function installParsed(parsed, opts = {}) {
        if (opts.confirm !== true) throw new ModError('CONFIRM_REQUIRED', '安装模组需要用户确认（confirm=true）');
        const { manifest, files } = parsed;
        const id = assertModId(manifest.id);
        mkdirSync(baseRoot, { recursive: true });
        const reg = readRegistry();
        const prev = reg.mods[id];
        const requestedGrant = assertPermissionsSubset(opts.grantedPermissions, manifest.permissions);

        const staging = join(baseRoot, `.staging-${id}-${randomBytes(4).toString('hex')}`);
        writeFilesToDir(files, staging);
        // 保留玩家的手动图标替换（custom-icons 独立于模组原始 icons/）
        if (prev && existsSync(join(modDir(id), 'custom-icons'))) {
            cpSync(join(modDir(id), 'custom-icons'), join(staging, 'custom-icons'), { recursive: true });
        }
        if (prev) snapshotCurrent(id, prev.manifest);
        atomicSwapDir(staging, modDir(id));

        // 确认弹窗中玩家逐项勾选什么权限就授予什么权限；未勾选的新增权限列入 pendingPermissions 提示后续在详情页补授
        const granted = requestedGrant;
        const pendingPermissions = manifest.permissions.filter((p) => !granted.includes(p));

        const customIcons = {};
        const customDir = join(modDir(id), 'custom-icons');

        const now = new Date().toISOString();
        const entry = {
            id,
            manifest,
            enabled: prev ? prev.enabled !== false : opts.enabled !== false,
            authorizedOnce: true, // 首次安装已经过确认弹窗逐项权限勾选授权
            grantedPermissions: granted,
            disabledIconSlots: prev ? (prev.disabledIconSlots || []).filter((s) => (manifest.contributes.icons || {})[s] || prev.customIcons?.[s]) : [],
            customIcons: prev ? prev.customIcons || {} : {},
            priority: prev && typeof prev.priority === 'number' ? prev.priority : (typeof opts.priority === 'number' ? opts.priority : 0),
            sourceFileName: opts.sourceFileName || 'mod.zip',
            installedAt: prev?.installedAt || now,
            updatedAt: now,
        };
        // 校准 customIcons 指向（与 custom-icons/ 目录实际文件保持严格一致）
        const syncedCustom = {};
        if (existsSync(customDir)) {
            for (const fn of readdirSync(customDir)) {
                const slot = fn.slice(0, fn.lastIndexOf('.'));
                if (ICON_SLOTS[slot]) syncedCustom[slot] = `custom-icons/${fn}`;
            }
        }
        entry.customIcons = syncedCustom;

        reg.mods[id] = entry;
        writeRegistry(reg);
        mkdirSync(settingsDir, { recursive: true });
        if (!prev || opts.initSettings) writeSettingsFile(id, readSettings(id, manifest));
        else writeSettingsFile(id, readSettings(id, manifest));
        if (manifest.permissions.includes('storage.own')) mkdirSync(dataDir(id), { recursive: true });
        return { entry, isUpdate: Boolean(prev), previousVersion: prev?.manifest?.version || null, pendingPermissions };
    }

    function list() {
        const reg = readRegistry();
        const mods = [];
        const effectiveIcons = {};
        const effectiveTabs = [];
        const effectiveThemes = [];
        const iconSlotOwners = {};
        const allIconPreviews = {};

        const sorted = Object.values(reg.mods).sort((a, b) => String(a.installedAt).localeCompare(String(b.installedAt)) || String(a.id).localeCompare(String(b.id)));
        for (const entry of sorted) {
            const m = entry.manifest;
            const granted = (entry.grantedPermissions || []).filter((p) => m.permissions.includes(p));
            const grantedSet = new Set(granted);
            const dir = modDir(entry.id);
            const dataDirExists = existsSync(dataDir(entry.id));

            // 每个模组自身的图标预览（含手动替换文件），供详情页逐项展示与预览
            const iconItems = [];
            const candidateSlots = Array.from(new Set([...Object.keys(m.contributes.icons || {}), ...Object.keys(entry.customIcons || {})]));
            for (const slot of candidateSlots) {
                const customRel = entry.customIcons?.[slot];
                const bundledRel = m.contributes.icons?.[slot];
                const customAbs = customRel ? join(dir, customRel) : null;
                const bundledAbs = bundledRel ? join(dir, bundledRel) : null;
                let activeRel = null, activeBuf = null;
                if (customAbs && existsSync(customAbs)) { activeRel = customRel; activeBuf = readFileSync(customAbs); }
                else if (bundledAbs && existsSync(bundledAbs)) { activeRel = bundledRel; activeBuf = readFileSync(bundledAbs); }
                if (!activeRel || !activeBuf) continue;
                let dataUrl = null, info = null;
                try { info = inspectIconBuffer(activeRel, activeBuf); dataUrl = `data:${info.mime};base64,${activeBuf.toString('base64')}`; } catch { continue; }
                iconItems.push({
                    slot,
                    file: activeRel,
                    isCustom: Boolean(customAbs && existsSync(customAbs)),
                    enabledItem: !entry.disabledIconSlots.includes(slot),
                    effectiveForMod: entry.enabled && grantedSet.has('icons.override') && !entry.disabledIconSlots.includes(slot),
                    dataUrl,
                    width: info.width,
                    height: info.height,
                    recommended: ICON_SLOTS[slot] || null,
                    declaredInManifest: Boolean(bundledRel),
                });
            }
            allIconPreviews[entry.id] = iconItems;

            if (entry.enabled && grantedSet.has('icons.override')) {
                for (const item of iconItems) {
                    if (!item.enabledItem) continue;
                    const key = `${entry.priority}:${String(entry.updatedAt).padStart(24, '0')}`;
                    const prevOwner = iconSlotOwners[item.slot];
                    if (prevOwner) prevOwner.candidates.push({ modId: entry.id, modName: m.name, priority: entry.priority, updatedAt: entry.updatedAt });
                    if (!prevOwner || prevOwner.key <= key) {
                        iconSlotOwners[item.slot] = { winnerModId: entry.id, winnerModName: m.name, key, candidates: prevOwner?.candidates || [{ modId: entry.id, modName: m.name, priority: entry.priority, updatedAt: entry.updatedAt }] };
                        effectiveIcons[item.slot] = { modId: entry.id, slot: item.slot, dataUrl: item.dataUrl, isCustom: item.isCustom };
                    } else {
                        prevOwner.candidates.push({ modId: entry.id, modName: m.name, priority: entry.priority, updatedAt: entry.updatedAt });
                    }
                }
            }

            if (entry.enabled && grantedSet.has('tabs.add')) {
                for (const t of m.contributes.tabs || []) {
                    effectiveTabs.push({ key: `${entry.id}:${t.id}`, modId: entry.id, modName: m.name, id: t.id, title: t.title, description: t.description || '', blocks: t.blocks });
                }
            }
            if (entry.enabled && grantedSet.has('theme.extend')) {
                for (const th of m.contributes.themes || []) {
                    effectiveThemes.push({ key: `${entry.id}:${th.id}`, modId: entry.id, modName: m.name, id: th.id, name: th.name, description: th.description || '', vars: th.vars });
                }
            }

            mods.push({
                id: entry.id,
                manifest: m,
                enabled: entry.enabled === true,
                grantedPermissions: granted,
                missingPermissions: m.permissions.filter((p) => !grantedSet.has(p)),
                disabledIconSlots: [...(entry.disabledIconSlots || [])],
                customIconSlots: Object.keys(entry.customIcons || {}),
                priority: entry.priority || 0,
                sourceFileName: entry.sourceFileName || '',
                installedAt: entry.installedAt,
                updatedAt: entry.updatedAt,
                dir: dir,
                dataDir: dataDirExists || m.permissions.includes('storage.own') ? dataDir(entry.id) : null,
                settingsValues: readSettings(entry.id, m),
                rollbackCount: snapshotsOf(entry.id).length,
                iconItems,
            });
        }

        const iconConflicts = Object.entries(iconSlotOwners)
            .filter(([, info]) => info.candidates.length > 1)
            .map(([slot, info]) => ({ slot, winnerModId: info.winnerModId, winnerModName: info.winnerModName, contenders: info.candidates.map((c) => `${c.modName}（priority=${c.priority}）`), candidates: info.candidates }));

        let activeTheme = reg.activeTheme || null;
        if (activeTheme) {
            const found = effectiveThemes.find((t) => t.modId === activeTheme.modId && t.id === activeTheme.themeId);
            if (found) activeTheme = { modId: found.modId, themeId: found.id, vars: found.vars, name: found.name, modName: found.modName };
            else activeTheme = null;
        }

        return { mods, effective: { icons: effectiveIcons, tabs: effectiveTabs, themes: effectiveThemes, activeTheme, iconConflicts } };
    }

    function getEntry(id) {
        assertModId(id);
        const reg = readRegistry();
        const entry = reg.mods[id];
        if (!entry) throw new ModError('MOD_NOT_FOUND', `未找到模组：${id}`);
        return { reg, entry };
    }

    function setEnabled(id, enabled) {
        const { reg, entry } = getEntry(id);
        if (typeof enabled !== 'boolean') throw new ModError('ENABLED_TYPE', 'enabled 必须是布尔值');
        if (enabled && entry.authorizedOnce !== true) throw new ModError('PERMISSION_GRANT_REQUIRED', '模组首次启用前必须逐项确认授权权限');
        entry.enabled = enabled;
        entry.updatedAt = new Date().toISOString();
        writeRegistry(reg);
        return list();
    }

    function setPermissions(id, permissions) {
        const { reg, entry } = getEntry(id);
        entry.grantedPermissions = assertPermissionsSubset(permissions, entry.manifest.permissions);
        entry.authorizedOnce = true;
        entry.updatedAt = new Date().toISOString();
        writeRegistry(reg);
        return list();
    }

    function rollback(id, confirm) {
        if (confirm !== true) throw new ModError('CONFIRM_REQUIRED', '回滚模组需要用户确认（confirm=true）');
        const { reg, entry } = getEntry(id);
        const snaps = snapshotsOf(id);
        if (!snaps.length) throw new ModError('NO_ROLLBACK', '没有可回滚的历史版本快照');
        const latest = snaps[0];
        const aside = `${modDir(id)}.rb-${stampNow()}`;
        renameSync(modDir(id), aside);
        try {
            cpSync(latest, modDir(id), { recursive: true });
            const restoredManifest = validateManifest(JSON.parse(readFileSync(join(modDir(id), 'mod.json'), 'utf8')));
            // 回滚不丢失当前版本的手动替换图标目录（若快照内没有则用回退目录的）
            const customFromAside = join(aside, 'custom-icons');
            if (!existsSync(join(modDir(id), 'custom-icons')) && existsSync(customFromAside)) {
                cpSync(customFromAside, join(modDir(id), 'custom-icons'), { recursive: true });
            }
            entry.manifest = restoredManifest;
            entry.grantedPermissions = (entry.grantedPermissions || []).filter((p) => restoredManifest.permissions.includes(p));
            entry.disabledIconSlots = (entry.disabledIconSlots || []).filter((s) => (restoredManifest.contributes.icons || {})[s]);
            entry.updatedAt = new Date().toISOString();
            writeRegistry(reg);
            writeSettingsFile(id, readSettings(id, restoredManifest));
            rmSync(latest, { recursive: true, force: true });
            rmSync(aside, { recursive: true, force: true });
        } catch (err) {
            if (existsSync(modDir(id))) rmSync(modDir(id), { recursive: true, force: true });
            renameSync(aside, modDir(id));
            throw err instanceof ModError ? err : new ModError('ROLLBACK_FAILED', `回滚失败，已还原到回滚前状态：${err.message}`);
        }
        return list();
    }

    function uninstall(id, confirm, keepData = false) {
        if (confirm !== true) throw new ModError('CONFIRM_REQUIRED', '卸载模组需要用户确认（confirm=true）');
        const { reg } = getEntry(id);
        const versionsDir = join(versionsRoot, id);
        rmSync(modDir(id), { recursive: true, force: true });
        rmSync(versionsDir, { recursive: true, force: true });
        try { rmSync(settingsPath(id), { force: true }); } catch { /* ignore */ }
        if (!keepData) rmSync(dataDir(id), { recursive: true, force: true });
        delete reg.mods[id];
        if (reg.activeTheme && reg.activeTheme.modId === id) reg.activeTheme = null;
        writeRegistry(reg);
        return list();
    }

    function toggleIcon(id, slot, enabledItem) {
        const { reg, entry } = getEntry(id);
        if (!ICON_SLOTS[slot]) throw new ModError('ICON_SLOT_UNKNOWN', `未知图标槽位：${slot}`);
        const set = new Set(entry.disabledIconSlots || []);
        if (enabledItem === true) set.delete(slot);
        else set.add(slot);
        entry.disabledIconSlots = Array.from(set);
        writeRegistry(reg);
        return list();
    }

    function replaceIcon(id, slot, filename, dataBase64) {
        const { reg, entry } = getEntry(id);
        if (!ICON_SLOTS[slot]) throw new ModError('ICON_SLOT_UNKNOWN', `未知图标槽位：${slot}`);
        const ext = extLower(String(filename || ''));
        if (!['.png', '.svg', '.webp'].includes(ext)) throw new ModError('ICON_FORMAT', '替换图标仅支持 .png / .svg / .webp 格式');
        let buf;
        try { buf = Buffer.from(String(dataBase64 || ''), 'base64'); } catch { throw new ModError('ICON_BASE64', '图标数据编码无效'); }
        if (!buf || !buf.length) throw new ModError('ICON_EMPTY', '图标数据为空');
        const info = inspectIconBuffer(filename, buf); // 内部已含体积与尺寸校验、SVG 安全检查
        const customDir = join(modDir(id), 'custom-icons');
        mkdirSync(customDir, { recursive: true });
        // 清除同槽位其他扩展名的旧自定义文件，保证每槽位最多一个自定义文件
        for (const old of readdirSync(customDir)) {
            const s = old.slice(0, old.lastIndexOf('.'));
            if (s === slot) rmSync(join(customDir, old), { force: true });
        }
        const rel = `custom-icons/${slot}${ext}`;
        writeFileSync(join(modDir(id), rel), buf);
        entry.customIcons = { ...(entry.customIcons || {}), [slot]: rel };
        writeRegistry(reg);
        const dataUrl = iconBufferToDataUrl(rel, buf);
        return { list: list(), slot, file: rel, dataUrl, info };
    }

    function resetIcons(id, mode = 'custom', slot = undefined) {
        const { reg, entry } = getEntry(id);
        const customDir = join(modDir(id), 'custom-icons');
        if (mode === 'custom') {
            const targets = slot ? [slot] : Object.keys(entry.customIcons || {});
            if (slot && !ICON_SLOTS[slot]) throw new ModError('ICON_SLOT_UNKNOWN', `未知图标槽位：${slot}`);
            for (const s of targets) {
                if (existsSync(customDir)) {
                    for (const old of readdirSync(customDir)) {
                        if (old.slice(0, old.lastIndexOf('.')) === s) rmSync(join(customDir, old), { force: true });
                    }
                }
                if (entry.customIcons) delete entry.customIcons[s];
            }
        } else if (mode === 'plugin-default') {
            // 关闭本模组对全部槽位的覆盖（不删模组文件，可随时重新开启）
            entry.disabledIconSlots = Array.from(new Set([...Object.keys(entry.manifest.contributes.icons || {}), ...Object.keys(entry.customIcons || {})]));
        } else {
            throw new ModError('RESET_MODE', `未知重置模式：${mode}（支持 custom / plugin-default）`);
        }
        writeRegistry(reg);
        return list();
    }

    function setSetting(id, key, value) {
        const { entry } = getEntry(id);
        const field = entry.manifest.contributes?.settings?.fields?.find((f) => f.key === key);
        if (!field) throw new ModError('SETTING_UNKNOWN', `模组 ${id} 未声明配置项 ${key}`);
        if (!entry.enabled || !(entry.grantedPermissions || []).includes('settings.own')) {
            throw new ModError('PERMISSION_DENIED', `需要启用模组并授予 settings.own（读写模组独立配置）权限后才能修改配置项 ${key}`);
        }
        const clean = validateSettingValue(field, value);
        const values = readSettings(id, entry.manifest);
        values[key] = clean;
        writeSettingsFile(id, values);
        return { values, list: list() };
    }

    function setActiveTheme(modId, themeId) {
        const reg = readRegistry();
        if (!modId || !themeId) {
            reg.activeTheme = null;
            writeRegistry(reg);
            return list();
        }
        assertModId(modId);
        const cur = list();
        const found = cur.effective.themes.find((t) => t.modId === modId && t.id === themeId);
        if (!found) throw new ModError('THEME_NOT_FOUND', '该主题不可用：请确认模组已启用且已授予 theme.extend 权限');
        reg.activeTheme = { modId, themeId: found.id };
        writeRegistry(reg);
        return list();
    }

    function readAsset(id, relPath) {
        const { entry } = getEntry(id);
        if (!(entry.grantedPermissions || []).includes('assets.read')) throw new ModError('PERMISSION_DENIED', '读取模组资源需要授予 assets.read 权限');
        const rel = String(relPath || '');
        if (!rel.startsWith('assets/') || rel.includes('..') || rel.includes('\\')) throw new ModError('INVALID_PATH', '资源路径不合法');
        const declared = (entry.manifest.contributes?.assets || []).some((a) => a.path === rel);
        if (!declared) throw new ModError('ASSET_NOT_DECLARED', '该文件未在 mod.json 的 contributes.assets 中声明');
        const abs = resolve(modDir(id), rel);
        if (!existsSync(abs)) throw new ModError('ASSET_MISSING', '资源文件不存在');
        const buf = readFileSync(abs);
        if (buf.length > MOD_LIMITS.maxAssetBytes) throw new ModError('ASSET_TOO_LARGE', '资源文件过大');
        const ext = extLower(rel);
        const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.svg' ? 'image/svg+xml' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.txt' || ext === '.md' ? 'text/plain;charset=utf-8' : 'application/octet-stream';
        return { path: rel, mime, dataUrl: `data:${mime};base64,${buf.toString('base64')}`, size: buf.length };
    }

    /** 读取模组 README.md 或 docs/*.md 文本内容（详情页「说明文档」只读展示） */
    function readDocText(id, relPath = 'README.md') {
        const { entry } = getEntry(id);
        const rel = String(relPath || 'README.md');
        if (rel !== 'README.md' && !/^docs\/[A-Za-z0-9._-]+\.md$/.test(rel)) throw new ModError('INVALID_PATH', '仅允许读取模组 README.md 或 docs/ 下的 .md 说明文件');
        const abs = resolve(modDir(id), rel);
        if (!existsSync(abs)) throw new ModError('DOC_NOT_FOUND', `说明文档不存在：${rel}`);
        return { path: rel, text: readFileSync(abs, 'utf8').slice(0, 20000) };
    }

    function reloadFromDisk(id) {
        const { reg, entry } = getEntry(id);
        const dir = modDir(id);
        const mfPath = join(dir, 'mod.json');
        if (!existsSync(mfPath)) throw new ModError('MANIFEST_MISSING', '模组目录中缺少 mod.json');
        let manifest;
        try {
            manifest = validateManifest(JSON.parse(readFileSync(mfPath, 'utf8')));
        } catch (e) {
            throw e instanceof ModError ? e : new ModError('MANIFEST_JSON', `磁盘上的 mod.json 解析失败：${e.message}`);
        }
        if (manifest.id !== id) throw new ModError('MANIFEST_ID_CHANGED', `手动修改后的 mod.json 中 id（${manifest.id}）与已安装模组目录 id（${id}）不一致，请卸载后重新导入`);
        // 校验引用的图标文件存在
        for (const rel of Object.values(manifest.contributes.icons || {})) {
            if (!existsSync(join(dir, rel))) throw new ModError('ICON_MISSING', `磁盘上的图标文件不存在：${rel}`);
        }
        entry.manifest = manifest;
        entry.grantedPermissions = (entry.grantedPermissions || []).filter((p) => manifest.permissions.includes(p));
        entry.missingPermissions = manifest.permissions.filter((p) => !entry.grantedPermissions.includes(p));
        entry.updatedAt = new Date().toISOString();
        writeRegistry(reg);
        writeSettingsFile(id, readSettings(id, manifest));
        const newlyPending = manifest.permissions.filter((p) => !entry.grantedPermissions.includes(p));
        return { list: list(), pendingPermissions: newlyPending, message: newlyPending.length ? `已重新读取模组文件；以下权限尚未授予，请在详情页确认：${newlyPending.join('、')}` : '已从磁盘重新读取模组文件与图标（新增权限已按规则保留未授权状态）' };
    }

    function getModsDataDir(id) {
        const { entry } = getEntry(id);
        if (!entry.manifest.permissions.includes('storage.own')) throw new ModError('PERMISSION_DENIED', '该模组未声明 storage.own 权限，无独立存储目录');
        mkdirSync(dataDir(id), { recursive: true });
        return dataDir(id);
    }

    // ── 工坊历史记录 ──
    function listWorkshopHistory() {
        const arr = readJsonSafe(workshopPath, []);
        return Array.isArray(arr) ? arr.slice(0, MOD_LIMITS.maxWorkshopHistory) : [];
    }

    function saveWorkshopHistory(record) {
        const cur = listWorkshopHistory();
        const next = [record, ...cur.filter((x) => x.id !== record.id)].slice(0, MOD_LIMITS.maxWorkshopHistory);
        atomicWriteJson(workshopPath, next);
        return next;
    }

    function clearWorkshopHistory() {
        atomicWriteJson(workshopPath, []);
        return [];
    }

    function deleteWorkshopHistory(id) {
        const next = listWorkshopHistory().filter((x) => x.id !== id);
        atomicWriteJson(workshopPath, next);
        return next;
    }

    function snapshotsInfo(id) {
        getEntry(id);
        return snapshotsOf(id).map((p) => ({ dir: p, name: p.split(/[\\/]/).pop(), mtime: statSync(p).mtime.toISOString() }));
    }

    return {
        baseRoot, dataBaseRoot, modDir, dataDir, settingsPath,
        list, installParsed, setEnabled, setPermissions, rollback, uninstall,
        toggleIcon, replaceIcon, resetIcons, setSetting, setActiveTheme,
        readAsset, readDocText, reloadFromDisk, getModsDataDir,
        listWorkshopHistory, saveWorkshopHistory, clearWorkshopHistory, deleteWorkshopHistory,
        snapshotsInfo,
    };
}

export { THEME_VAR_WHITELIST };
