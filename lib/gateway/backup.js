/**
 * QQBot Ultra 多机器人配置备份 —— 文件格式、纯数据校验与序列化辅助。
 *
 * 备份文件包含机器人的 AppSecret（恢复后必须能直接连接，否则不是完整备份）。
 * 因此文件只应在可信的本机保存，界面会明确提示不要上传或分享。
 *
 * 导入采用白名单重建：只接受本插件已知的配置键并逐项校验类型/范围，
 * 忽略未知键，避免把任意 JSON 直接合并进运行时配置。
 */
import { isAbsolute } from 'node:path';
import { MESSAGE_HANDLING_MODES } from '../shared/message-handling-mode.js';
import { TIER_IDS, PERMISSION_IDS, MODE_IDS, COMMAND_GRANT_ROLES, ROLE_LABELS } from '../security/permissions.js';

export const BACKUP_FORMAT = 'qqbot-ultra-backup';
export const BACKUP_VERSION = 1;
export const BACKUP_MAX_BYTES = 4 * 1024 * 1024;
export const BACKUP_MAX_BOTS = 50;

/** 参与备份的配置键：包含设置页可编辑项，以及影响运行行为的数值/媒体设置。 */
export const BACKUP_CONFIG_KEYS = [
    'requireMention', 'streaming', 'showToolResults', 'debug',
    'provider', 'model', 'preset', 'groupPrompt', 'directPrompt',
    'messageHandlingMode', 'access', 'permissions', 'cwd', 'vision', 'sendFile', 'reply',
    'proactiveDelivery', 'textChunkLimit', 'sessionIdleTimeout', 'maxQueue',
    'processingTimeoutMs', 'askTimeoutMs', 'historyLimit', 'media',
];

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function fail(message) {
    throw new TypeError(message);
}

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

function text(value, label, max = 20000) {
    if (typeof value !== 'string')
        fail(`${label} 必须是字符串`);
    if (value.length > max)
        fail(`${label} 过长（最多 ${max} 个字符）`);
    return value;
}

function bool(value, label) {
    if (typeof value !== 'boolean')
        fail(`${label} 必须是布尔值`);
    return value;
}

function number(value, label, { integer = false, min = -Number.MAX_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER } = {}) {
    if (typeof value !== 'number' || !Number.isFinite(value))
        fail(`${label} 必须是有限数字`);
    if (integer && !Number.isInteger(value))
        fail(`${label} 必须是整数`);
    if (value < min || value > max)
        fail(`${label} 超出允许范围`);
    return value;
}

function stringArray(value, label, { maxItems = 5000, maxLength = 512 } = {}) {
    if (!Array.isArray(value))
        fail(`${label} 必须是字符串数组`);
    if (value.length > maxItems)
        fail(`${label} 条目过多（最多 ${maxItems} 条）`);
    return value.map((entry, index) => text(entry, `${label}[${index}]`, maxLength));
}

function pathString(value, label) {
    const path = text(value, label, 4096).trim();
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(path))
        fail(`${label} 不能包含控制字符`);
    if (path === '' || path === '~' || path.startsWith('~/') || isAbsolute(path))
        return path;
    fail(`${label} 必须是绝对路径或以 ~ 开头`);
}

function accessConfig(value, label) {
    if (!isRecord(value))
        fail(`${label} 必须是对象`);
    const out = {};
    const modes = ['open', 'allowlist', 'disabled'];
    for (const key of ['c2cMode', 'groupMode', 'commandMode']) {
        if (value[key] === undefined)
            continue;
        if (typeof value[key] !== 'string' || !modes.includes(value[key]))
            fail(`${label}.${key} 无效`);
        out[key] = value[key];
    }
    for (const key of ['c2cAllow', 'groupAllow']) {
        if (value[key] !== undefined)
            out[key] = stringArray(value[key], `${label}.${key}`);
    }
    return out;
}

function visionConfig(value, label) {
    if (!isRecord(value))
        fail(`${label} 必须是对象`);
    const out = {};
    for (const key of ['enabled'])
        if (value[key] !== undefined)
            out[key] = bool(value[key], `${label}.${key}`);
    for (const key of ['provider', 'model'])
        if (value[key] !== undefined)
            out[key] = text(value[key], `${label}.${key}`, 512);
    if (value.defaultPrompt !== undefined)
        out.defaultPrompt = text(value.defaultPrompt, `${label}.defaultPrompt`);
    for (const key of ['maxBytes', 'maxTokens', 'timeoutMs'])
        if (value[key] !== undefined)
            out[key] = number(value[key], `${label}.${key}`, { min: 0 });
    return out;
}

function sendFileConfig(value, label) {
    if (!isRecord(value))
        fail(`${label} 必须是对象`);
    const out = {};
    for (const key of ['restrictPaths', 'sendPresentedFiles'])
        if (value[key] !== undefined)
            out[key] = bool(value[key], `${label}.${key}`);
    if (value.extraRoots !== undefined)
        out.extraRoots = stringArray(value.extraRoots, `${label}.extraRoots`, { maxItems: 32, maxLength: 4096 })
            .map((root) => pathString(root, `${label}.extraRoots`))
            .filter((root) => root !== '');
    if (value.maxFiles !== undefined)
        out.maxFiles = number(value.maxFiles, `${label}.maxFiles`, { integer: true, min: 0 });
    return out;
}

function proactiveConfig(value, label) {
    if (!isRecord(value))
        fail(`${label} 必须是对象`);
    const out = {};
    if (value.externalTurns !== undefined) {
        if (!['off', 'c2c', 'all'].includes(value.externalTurns))
            fail(`${label}.externalTurns 无效`);
        out.externalTurns = value.externalTurns;
    }
    return out;
}

function mediaConfig(value, label) {
    if (!isRecord(value))
        fail(`${label} 必须是对象`);
    const out = {};
    if (value.enabled !== undefined)
        out.enabled = bool(value.enabled, `${label}.enabled`);
    for (const key of ['maxMB', 'ttlHours'])
        if (value[key] !== undefined)
            out[key] = number(value[key], `${label}.${key}`, { min: 0 });
    return out;
}

function replyConfig(value, label) {
    if (!isRecord(value))
        fail(`${label} 必须是对象`);
    const out = {};
    for (const key of ['quote', 'mention', 'split'])
        if (value[key] !== undefined)
            out[key] = bool(value[key], `${label}.${key}`);
    if (value.splitMax !== undefined)
        out.splitMax = number(value.splitMax, `${label}.splitMax`, { integer: true, min: 1, max: 5 });
    if (value.splitDelayMs !== undefined)
        out.splitDelayMs = number(value.splitDelayMs, `${label}.splitDelayMs`, { integer: true, min: 0, max: 10000 });
    return out;
}

function permissionsConfig(value, label) {
    if (!isRecord(value))
        fail(`${label} 必须是对象`);
    const out = {};
    if (value.enabled !== undefined)
        out.enabled = bool(value.enabled, `${label}.enabled`);
    if (value.mode !== undefined) {
        if (typeof value.mode !== 'string' || !MODE_IDS.includes(value.mode))
            fail(`${label}.mode 无效`);
        out.mode = value.mode;
    }
    if (value.tiers !== undefined) {
        if (!isRecord(value.tiers))
            fail(`${label}.tiers 必须是对象`);
        const tiers = {};
        for (const key of Object.keys(value.tiers)) {
            if (!TIER_IDS.includes(key))
                fail(`${label}.tiers.${key} 未知等级`);
        }
        for (const tier of TIER_IDS) {
            const list = value.tiers[tier];
            if (!Array.isArray(list))
                fail(`${label}.tiers.${tier} 必须是权限 id 数组`);
            const clean = [];
            for (const id of list) {
                if (typeof id !== 'string' || !PERMISSION_IDS.includes(id))
                    fail(`${label}.tiers.${tier} 含未知权限`);
                if (!clean.includes(id))
                    clean.push(id);
            }
            tiers[tier] = clean;
        }
        out.tiers = tiers;
    }
    for (const key of ['superAdminUsers', 'adminUsers', 'trustedUsers', 'guestUsers', 'blockedUsers']) {
        if (value[key] !== undefined)
            out[key] = stringArray(value[key], `${label}.${key}`, { maxItems: 500, maxLength: 128 });
    }
    if (value.commandGrants !== undefined) {
        if (value.commandGrants === null) {
            out.commandGrants = null;
        }
        else {
            if (!isRecord(value.commandGrants))
                fail(`${label}.commandGrants 必须是对象或 null`);
            const grants = {};
            for (const key of Object.keys(value.commandGrants)) {
                if (!COMMAND_GRANT_ROLES.includes(key))
                    fail(`${label}.commandGrants.${key} 不支持的权限块（${COMMAND_GRANT_ROLES.map((r) => ROLE_LABELS[r]).join('/')}）`);
            }
            for (const role of COMMAND_GRANT_ROLES) {
                if (!Array.isArray(value.commandGrants[role]))
                    fail(`${label}.commandGrants.${role} 必须是命令名数组`);
                const clean = [];
                for (const entry of value.commandGrants[role]) {
                    if (typeof entry !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,47}$/.test(entry.trim().replace(/^\//, '').toLowerCase()))
                        fail(`${label}.commandGrants.${role} 含非法命令名`);
                    const name = entry.trim().replace(/^\//, '').toLowerCase();
                    if (!clean.includes(name))
                        clean.push(name);
                }
                grants[role] = clean;
            }
            out.commandGrants = grants;
        }
    }
    return out;
}

/** 从运行时配置提取可备份字段的深拷贝。 */
export function pickBackupConfig(config) {
    const out = {};
    if (!isRecord(config))
        return out;
    for (const key of BACKUP_CONFIG_KEYS) {
        if (config[key] !== undefined) {
            try {
                out[key] = clone(config[key]);
            }
            catch {
                // 非 JSON 值不进入备份；正常配置均为可序列化数据。
            }
        }
    }
    // v0.12.5：「默认等级」已彻底删除，旧配置里残留的 defaultTier 不进备份
    if (isRecord(out.permissions) && out.permissions.defaultTier !== undefined) {
        delete out.permissions.defaultTier;
    }
    return out;
}

/** 校验并重建单台机器人的配置。 */
function sanitizeConfig(raw, label) {
    if (raw === undefined)
        return {};
    if (!isRecord(raw))
        fail(`${label} 必须是对象`);
    const out = {};
    for (const key of BACKUP_CONFIG_KEYS) {
        const value = raw[key];
        if (value === undefined)
            continue;
        const path = `${label}.${key}`;
        switch (key) {
            case 'requireMention':
            case 'streaming':
            case 'showToolResults':
            case 'debug':
                out[key] = bool(value, path);
                break;
            case 'provider':
            case 'model':
            case 'preset':
                out[key] = text(value, path, 512);
                break;
            case 'groupPrompt':
            case 'directPrompt':
                out[key] = text(value, path, 20000);
                break;
            case 'messageHandlingMode':
                if (!MESSAGE_HANDLING_MODES.includes(value))
                    fail(`${path} 必须是 ${MESSAGE_HANDLING_MODES.join(' 或 ')}`);
                out[key] = value;
                break;
            case 'access':
                out[key] = accessConfig(value, path);
                break;
            case 'cwd':
                out[key] = pathString(value, path);
                break;
            case 'vision':
                out[key] = visionConfig(value, path);
                break;
            case 'sendFile':
                out[key] = sendFileConfig(value, path);
                break;
            case 'reply':
                out[key] = replyConfig(value, path);
                break;
            case 'proactiveDelivery':
                out[key] = proactiveConfig(value, path);
                break;
            case 'media':
                out[key] = mediaConfig(value, path);
                break;
            case 'permissions':
                out[key] = permissionsConfig(value, path);
                break;
            case 'textChunkLimit':
                out[key] = number(value, path, { integer: true, min: 1, max: 1000000 });
                break;
            case 'sessionIdleTimeout':
            case 'processingTimeoutMs':
            case 'askTimeoutMs':
                out[key] = number(value, path, { min: -1000000000000, max: 1000000000000 });
                break;
            case 'maxQueue':
                out[key] = number(value, path, { integer: true, min: 1, max: 100000 });
                break;
            case 'historyLimit':
                out[key] = number(value, path, { integer: true, min: 0, max: 100000 });
                break;
        }
    }
    return out;
}

function parseBot(raw, label) {
    if (!isRecord(raw))
        fail(`${label} 必须是对象`);
    const appId = typeof raw.appId === 'string' ? raw.appId.trim() : '';
    const appSecret = typeof raw.appSecret === 'string' ? raw.appSecret.trim() : '';
    if (!appId || appId.length > 128)
        fail(`${label}.appId 不能为空且不超过 128 个字符`);
    if (!appSecret || appSecret.length > 512)
        fail(`${label}.appSecret 不能为空且不超过 512 个字符`);
    let name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!name)
        name = appId;
    if (name.length > 60)
        fail(`${label}.name 不能超过 60 个字符`);
    return {
        appId,
        appSecret,
        name,
        config: sanitizeConfig(raw.config, `${label}.config`),
    };
}

/**
 * 解析并严格校验备份文件。
 * @param input 已 JSON.parse 的备份对象
 * @returns {{primary: object, bots: object[], activeAppId: string}}
 * @throws TypeError 内容不符合格式或字段非法
 */
export function parseBackup(input) {
    if (!isRecord(input))
        fail('备份内容必须是 JSON 对象');
    if (input.format !== BACKUP_FORMAT)
        fail('不是 QQBot Ultra 的备份文件（format 不匹配）');
    if (input.version !== BACKUP_VERSION)
        fail(`不支持的备份版本：${String(input.version)}`);
    let bytes;
    try {
        bytes = Buffer.byteLength(JSON.stringify(input), 'utf8');
    }
    catch {
        fail('备份内容无法序列化');
    }
    if (bytes > BACKUP_MAX_BYTES)
        fail(`备份文件过大（上限 ${Math.round(BACKUP_MAX_BYTES / 1024 / 1024)} MB）`);
    const primary = parseBot(input.primary, '主机器人');
    if (!Array.isArray(input.bots))
        fail('备份缺少机器人列表 bots');
    if (input.bots.length > BACKUP_MAX_BOTS - 1)
        fail(`机器人数量过多（上限 ${BACKUP_MAX_BOTS} 个，含主机器人）`);
    const bots = input.bots.map((bot, index) => parseBot(bot, `bots[${index}]`));
    const seen = new Set([primary.appId]);
    for (const bot of bots) {
        if (seen.has(bot.appId))
            fail(`机器人 AppID 重复：${bot.appId}`);
        seen.add(bot.appId);
    }
    const activeAppId = typeof input.activeAppId === 'string' && seen.has(input.activeAppId)
        ? input.activeAppId
        : primary.appId;
    return { primary, bots, activeAppId };
}
