/**
 * 数据存储位置（v0.40.0）
 *
 * 用户可以在「实用增强与远控 → 存储与缓存清理中心 → 数据存储位置」分别配置：
 *  - 本地存储位置：插件数据的本地根目录（留空沿用 QQBOT_DATA_DIR / ~/.dsh-qqbot）
 *  - 云盘存储位置：本机可访问的云盘同步目录 / 挂载路径（如夸克同步文件夹、rclone / WebDAV 挂载点）
 *
 * 设计：本地目录永远是运行时的热数据根目录；「云盘优先」模式下把本地机器人数据增量镜像到云盘目录。
 * 云盘目录不存在（未挂载）、不可读或不可写时，只记录错误并自动回退本地继续运行，不会影响机器人读写。
 * 云盘恢复后，下一次同步会把缺失 / 较新的本地文件补齐到云盘；本地目录为空时也可从云盘的缺失文件恢复。
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';

export const STORAGE_LOCATION_MODES = ['local', 'cloud'];

function safeId(appId) {
    const raw = String(appId ?? '').trim();
    const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    return cleaned || 'default';
}

/** 展开 ~ 路径；空串原样返回。 */
export function expandStoragePath(raw, home = homedir()) {
    const value = String(raw ?? '').trim();
    if (!value) return '';
    if (value === '~') return resolve(home);
    if (value.startsWith('~/') || value.startsWith('~\\')) return resolve(home, value.slice(2));
    return value;
}

/** 路径写法校验：空串允许；其余必须是绝对路径或以 ~ 开头。 */
export function isValidStoragePath(raw) {
    const value = String(raw ?? '').trim();
    if (!value) return true;
    if (value === '~' || value.startsWith('~/') || value.startsWith('~\\')) return true;
    if (/^[A-Za-z]:[\\/]/.test(value)) return true;
    return value.startsWith('/');
}

/**
 * 解析数据存储位置（不触碰磁盘）。
 * @param storageCfg extras.pro.storage
 * @param opts { appId, pluginHome }
 */
export function resolveDataLocation(storageCfg = {}, opts = {}) {
    const home = opts.pluginHome ? resolve(String(opts.pluginHome)) : resolve(homedir(), '.dsh-qqbot');
    const rawLocal = String(storageCfg?.localDir ?? '').trim();
    const rawCloud = String(storageCfg?.cloudDir ?? '').trim();
    const mode = storageCfg?.locationMode === 'cloud' ? 'cloud' : 'local';
    let localRoot = home;
    let localError = '';
    if (rawLocal) {
        if (!isValidStoragePath(rawLocal)) localError = '本地存储位置必须是绝对路径或以 ~ 开头';
        else localRoot = resolve(expandStoragePath(rawLocal));
    }
    let cloudRoot = '';
    let cloudError = '';
    if (rawCloud) {
        if (!isValidStoragePath(rawCloud)) cloudError = '云盘存储位置必须是绝对路径或以 ~ 开头';
        else cloudRoot = resolve(expandStoragePath(rawCloud));
    }
    const id = safeId(opts.appId);
    const configured = rawLocal !== '' && localError === '';
    return {
        mode,
        pluginHome: home,
        localRoot,
        configured,
        localError,
        botLocalDir: join(localRoot, 'bots', id),
        cloudRoot,
        cloudRootConfigured: rawCloud !== '',
        cloudError,
        botCloudDir: cloudRoot ? join(cloudRoot, 'bots', id) : '',
        cloudEnabled: mode === 'cloud'
    };
}

/** 探测目录可写性：create=false 时目录不存在直接判定不可用（防止云盘断连时误在本地创建挂载点空目录）。 */
export function probeWritableDir(dir, opts = {}) {
    const target = String(dir || '').trim();
    if (!target) return { ok: false, error: '目录为空' };
    try {
        if (!existsSync(target)) {
            if (opts.create !== true) return { ok: false, error: '目录不存在或云盘未挂载' };
            mkdirSync(target, { recursive: true });
        }
        if (!statSync(target).isDirectory()) return { ok: false, error: '路径不是目录' };
        const probe = join(target, `.qqbot-write-test-${process.pid}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`);
        writeFileSync(probe, 'ok', 'utf8');
        try { unlinkSync(probe); } catch { /* ignore */ }
        return { ok: true };
    } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
}

export function probeCloudRoot(cloudRoot) {
    if (!cloudRoot) return { ok: false, error: '未配置云盘存储位置' };
    return probeWritableDir(cloudRoot, { create: false });
}

/** 递归列出目录内文件（跳过符号链接，避免循环）；读目录失败写入 errors，不能静默当作空目录。 */
function collectFiles(root, rel = '', out = [], errors = []) {
    if (!existsSync(root)) return out;
    let entries;
    try { entries = readdirSync(root, { withFileTypes: true }); } catch (err) {
        errors.push({ path: rel || '.', error: err instanceof Error ? err.message : String(err) });
        return out;
    }
    for (const entry of entries) {
        const abs = join(root, entry.name);
        const nextRel = rel ? join(rel, entry.name) : entry.name;
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) collectFiles(abs, nextRel, out, errors);
        else if (entry.isFile()) out.push({ rel: nextRel, abs });
    }
    return out;
}

/** 仅复制目标目录缺失的文件（不覆盖已有文件）；用于旧目录迁移、云盘恢复。 */
export function copyMissingTree(src, dest) {
    let files = 0;
    let bytes = 0;
    const errors = [];
    if (!src || !dest || !existsSync(src)) return { ok: true, files: 0, bytes: 0, errors };
    const entries = collectFiles(src, '', [], errors);
    for (const item of entries) {
        const target = join(dest, item.rel);
        try {
            if (existsSync(target)) continue;
            mkdirSync(join(target, '..'), { recursive: true });
            copyFileSync(item.abs, target);
            files += 1;
            try { bytes += statSync(item.abs).size; } catch { /* ignore */ }
        } catch (err) {
            errors.push({ path: item.rel, error: err instanceof Error ? err.message : String(err) });
        }
    }
    return { ok: errors.length === 0, files, bytes, errors };
}

/**
 * 把本地目录增量镜像到云盘目录：只补缺失 / 更新的文件，不删除云盘多余文件。
 * 任何一个文件复制失败都记录 errors，调用方据此标记同步失败（下轮补上）。
 */
export function syncDirMirror(src, dest) {
    let copied = 0;
    let skipped = 0;
    let bytes = 0;
    if (!src || !dest || !existsSync(src)) return { ok: true, copied: 0, skipped: 0, bytes: 0, errors: [] };
    const scanErrors = [];
    const entries = collectFiles(src, '', [], scanErrors);
    const errors = [...scanErrors];
    if (scanErrors.length) return { ok: false, copied: 0, skipped: 0, bytes: 0, errors };
    try { mkdirSync(dest, { recursive: true }); } catch (err) {
        return { ok: false, copied: 0, skipped: 0, bytes: 0, errors: [{ path: '', error: err instanceof Error ? err.message : String(err) }] };
    }
    for (const item of entries) {
        const target = join(dest, item.rel);
        try {
            let srcStat;
            try { srcStat = statSync(item.abs); } catch (err) {
                errors.push({ path: item.rel, error: err instanceof Error ? err.message : String(err) });
                continue;
            }
            if (existsSync(target)) {
                try {
                    const dstStat = statSync(target);
                    // 部分文件系统 / utimes 对毫秒以下精度有取整，允许 2ms 误差，避免未修改文件被反复复制
                    if (dstStat.isFile() && dstStat.size === srcStat.size && (dstStat.mtimeMs >= srcStat.mtimeMs || srcStat.mtimeMs - dstStat.mtimeMs <= 2)) {
                        skipped += 1;
                        continue;
                    }
                } catch { /* 读不到目标状态则重新复制 */ }
            }
            mkdirSync(join(target, '..'), { recursive: true });
            copyFileSync(item.abs, target);
            // 保留源文件时间戳，避免目标 mtime=当前时间 与源较新时间戳反复比较而每次重复复制
            try { utimesSync(target, srcStat.atime, srcStat.mtime); } catch { /* 个别文件系统不支持保留时间戳时忽略 */ }
            copied += 1;
            bytes += srcStat.size;
        } catch (err) {
            errors.push({ path: item.rel, error: err instanceof Error ? err.message : String(err) });
        }
    }
    return { ok: errors.length === 0, copied, skipped, bytes, errors };
}

/** 本地机器人目录是否为空或不存在（用于决定启动时是否从云盘恢复缺失文件）。 */
export function isDirMissingOrEmpty(dir) {
    if (!dir || !existsSync(dir)) return true;
    try { return readdirSync(dir).length === 0; } catch { return true; }
}

/**
 * 启动准备数据存储位置（bootstrap 必须在使用任何 resolveBotDataDir 之前调用）：
 *  - 解析自定义本地根目录 / 云盘根目录
 *  - 从旧默认目录迁移缺失文件（仅当本地根不是默认 PLUGIN_HOME）
 *  - 如果本地机器人目录此前为空，云盘目录存在且可写时，从云盘恢复缺失文件
 * 返回解析结果以及迁移/恢复统计；不修改机器人注册表（由调用方 setBotDataRoot）。
 */
export function prepareDataLocation(storageCfg = {}, opts = {}) {
    const loc = resolveDataLocation(storageCfg, opts);
    const out = { ...loc, botDataRoot: loc.botLocalDir, migrated: { ok: true, files: 0, bytes: 0, errors: [] }, restored: { ok: true, files: 0, bytes: 0, errors: [] }, cloudRestoreChecked: false };
    if (loc.localError) return out;
    const botLocal = loc.botLocalDir;
    const wasEmpty = isDirMissingOrEmpty(botLocal);
    if (loc.localRoot !== loc.pluginHome) {
        try {
            const oldBot = join(loc.pluginHome, 'bots', safeId(opts.appId));
            out.migrated = copyMissingTree(oldBot, botLocal);
        } catch (err) {
            out.migrated = { ok: false, files: 0, bytes: 0, errors: [{ path: '', error: err instanceof Error ? err.message : String(err) }] };
        }
    }
    if (wasEmpty && loc.cloudEnabled && loc.cloudRoot && !loc.cloudError) {
        out.cloudRestoreChecked = true;
        try {
            if (probeCloudRoot(loc.cloudRoot).ok) out.restored = copyMissingTree(loc.botCloudDir, botLocal);
        } catch (err) {
            out.restored = { ok: false, files: 0, bytes: 0, errors: [{ path: '', error: err instanceof Error ? err.message : String(err) }] };
        }
    }
    return out;
}
