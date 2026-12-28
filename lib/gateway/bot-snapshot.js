/**
 * 多机器人数据目录隔离辅助（v0.15.2）。
 * 单独成模块（不依赖 boot SDK），方便单测直接验证。
 */

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cloneValue(value) {
    if (value === undefined) return undefined;
    try { return structuredClone(value); } catch { return JSON.parse(JSON.stringify(value)); }
}

/** 多机器人各自独立的数据目录配置项：快照/迁移时不能沿用主机器人的，否则两台机器人会读写同一份表情包库/记忆/提醒/语音输出 */
export const PER_BOT_DIR_PATHS = [
    ['sticker', 'dir'],
    ['memory', 'dir'],
    ['reminder', 'dir'],
    ['tts', 'outDir'],
    ['heartbeat', 'stateFile'],
    ['subscriptions', 'dir'],
];

/** 新建额外机器人：把主机器人快照里的数据目录配置统统去掉，让它按自己的 appId 使用独立默认目录 */
export function stripAllPerBotDirs(patch) {
    if (!isPlainObject(patch) || !isPlainObject(patch.extras))
        return patch;
    const out = cloneValue(patch);
    for (const [mod, key] of PER_BOT_DIR_PATHS) {
        if (isPlainObject(out.extras[mod]) && out.extras[mod][key] !== undefined)
            delete out.extras[mod][key];
    }
    return out;
}

/** 旧版已保存的额外机器人可能拷贝了主机器人的自定义目录；与主机器人相同就当共享目录处理，改回各机器人默认目录 */
export function stripCollidingDirs(patch, primaryConfig) {
    if (!isPlainObject(patch) || !isPlainObject(patch.extras))
        return patch;
    const out = cloneValue(patch);
    let changed = false;
    for (const [mod, key] of PER_BOT_DIR_PATHS) {
        const value = out.extras?.[mod]?.[key];
        const primaryValue = primaryConfig?.extras?.[mod]?.[key];
        if (typeof value === 'string' && value && (!primaryValue || value === primaryValue)) {
            delete out.extras[mod][key];
            changed = true;
        }
    }
    return changed ? out : patch;
}