/**
 * 多机器人数据目录隔离（v0.15.2）
 *
 * 每个机器人（按 appId）拥有独立的数据根：<PLUGIN_HOME>/bots/<appId>/<kind>。
 * 表情包库、长期记忆、语音输出、定时提醒等默认都落到各自目录，避免多机器人互相看到/改到对方数据。
 * 主机器人首次升级时，如果旧版共享目录（<PLUGIN_HOME>/stickers、<PLUGIN_HOME>/memory）存在且新目录还不存在，
 * 会自动复制一份到主机器人的新目录，保证老数据不丢。
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PLUGIN_HOME } from './dirs.js';

/** 递归复制目录（不用 fs.cpSync：Windows 上对目录用 cpSync 可能报 EIO Access denied）。 */
export function copyDirRecursive(src, dest) {
    mkdirSync(dest, { recursive: true });
    for (const entry of readdirSync(src)) {
        const s = join(src, entry);
        const d = join(dest, entry);
        if (statSync(s).isDirectory()) copyDirRecursive(s, d);
        else copyFileSync(s, d);
    }
}

/** appId 只保留安全字符，避免路径穿越或非法文件名。 */
export function safeAppId(appId) {
    const raw = String(appId ?? '').trim();
    const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    return cleaned || 'default';
}

/** 旧版共享目录名（仅这些在升级时尝试迁移）。 */
const LEGACY_KINDS = new Set(['stickers', 'memory']);

/** v0.40.0：按 appId 记录自定义数据根目录（由 core 根据「数据存储位置」设置写入）。 */
const botDataRoots = new Map();
export function setBotDataRoot(appId, root) {
    const id = safeAppId(appId);
    if (root) botDataRoots.set(id, resolve(String(root)));
    else botDataRoots.delete(id);
}
export function getBotDataRoot(appId) {
    return botDataRoots.get(safeAppId(appId)) || PLUGIN_HOME;
}

/**
 * 解析某个机器人某类数据的默认目录（并确保目录存在）。
 * @param kind 数据类别：stickers / memory / reminders / tts
 * @param appId 机器人 appId（缺省 default）
 * @param opts.migrateLegacy 是否在首次解析时把旧共享目录复制过来（默认 true）
 */
export function resolveBotDataDir(kind, appId, opts = {}) {
    const id = safeAppId(appId);
    const home = opts.root ? resolve(String(opts.root)) : getBotDataRoot(appId);
    const dir = join(home, 'bots', id, kind);
    const migrate = opts.migrateLegacy !== false;
    if (migrate && !existsSync(dir) && LEGACY_KINDS.has(kind)) {
        const legacy = join(home, kind);
        if (existsSync(legacy)) {
            // 旧版共享目录只归第一个解析它的机器人（主机器人）所有：用标记文件记录，之后其他机器人绝不复制
            const marker = join(home, 'bots', `.legacy-owner-${kind}.json`);
            let owner;
            try { owner = existsSync(marker) ? JSON.parse(readFileSync(marker, 'utf8')).appId : undefined; } catch { owner = undefined; }
            if (!owner || owner === id) {
                try {
                    mkdirSync(join(home, 'bots', id), { recursive: true });
                    copyDirRecursive(legacy, dir);
                    writeFileSync(marker, JSON.stringify({ appId: id, migratedAt: Date.now() }), 'utf8');
                }
                catch {
                    // 复制失败不影响运行：继续用空的新目录，旧数据仍保留在旧位置
                }
            }
        }
    }
    try { mkdirSync(dir, { recursive: true }); } catch { /* 只读环境由调用方兜错 */ }
    return dir;
}

/** 展开 ~ 路径（各模块对自定义目录的约定一致）。 */
export function expandHomePath(raw, homedir) {
    const value = String(raw ?? '').trim();
    if (!value) return '';
    if (value === '~') return homedir;
    if (value.startsWith('~/') || value.startsWith('~\\')) return join(homedir, value.slice(2));
    return value;
}