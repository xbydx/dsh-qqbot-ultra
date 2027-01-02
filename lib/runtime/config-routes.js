import { isAbsolute } from 'node:path';
import { rpcFailure, rpcOk } from "../rpc-carrier.js";
import { updateProfileConfig, readProfileAccessSnapshot, AccessConfigConflict, } from "../setup/persist.js";
import { getProfileDir } from "../shared/index.js";
import { AccessControlSchema } from "../config.js";
import { validateAndCleanPermissionsPatch, normalizePermissions } from "../security/permissions.js";
import { validateModelRegistry } from "../shared/model-registry.js";
import { CONFIG_METHODS, RPC_ERROR_CODES } from "../shared/rpc-protocol.js";
import { MESSAGE_HANDLING_MODES } from "../shared/message-handling-mode.js";
import { PLUGIN_VERSION } from "../shared/plugin-version.js";
import { appendAudit } from "../security/audit-log.js";
import { ttNormalizeScheme, TT_MAX_SCHEMES, TT_MAX_PERIODS } from "../extras/pro/timetable.js";
/** 设置页可编辑的配置键（白名单：只收用户必要的字段，其余走 patch/env） */
export const EDITABLE_CONFIG_KEYS = new Set([
    'requireMention', 'streaming', 'showToolResults', 'debug',
    'preset',
    'groupPrompt', 'directPrompt',
    'messageHandlingMode',
    'askTimeoutMs',
    'access',
    'permissions',
    'reply',
    'cwd',
    'vision',
    'sendFile',
    'modelRegistry',
    'extras',
]);
/**
 * 设置页只编辑其子集的嵌套对象：线上只传输子集键（见下方 wire 投影），
 * 写入时与当前生效对象合并，保留 restrictPaths / defaultPrompt 等未在设置页暴露的手写项。
 */
const NESTED_MERGE_KEYS = ['vision', 'sendFile', 'extras', 'permissions', 'reply'];
/** vision 在设置页可编辑的子集 */
const VISION_WIRE_KEYS = ['enabled', 'provider', 'model'];
/** v0.14.0 reply 子集：quote / mention 布尔开关；v0.15.0 增加 split / splitMax / splitDelayMs */
const REPLY_WIRE_KEYS = ['quote', 'mention', 'split', 'splitMax', 'splitDelayMs', 'pageLabel'];
/** sendFile 在设置页可编辑的子集（v0.42.0：增加自动发送交付文件开关与单轮上限） */
const SENDFILE_WIRE_KEYS = ['extraRoots', 'sendPresentedFiles', 'maxFiles'];
/**
 * extras 在设置页可编辑的子树。值为 'boolean' / 'string' / 'number' 表示叶子类型，
 * 对象表示嵌套分组。未列出的手写项（outDir、edgeTts、pythonBin、cacheDir…）既不回显
 * 也不允许经设置页修改，写入时按当前生效对象深合并，原样保留。
 */
const EXTRAS_WIRE_TREE = {
    enabled: 'boolean',
    tts: {
        enabled: 'boolean',
        provider: 'string',
        voice: 'string',
        tone: 'string',
        speed: 'number',
        rate: 'string',
        pitch: 'string',
        maxChars: 'number',
        format: 'string',
        doubaoKey: 'string',
        doubaoModel: 'string',
        doubaoAccessKey: 'string',
        doubaoSecretKey: 'string',
        doubaoBaseUrl: 'string',
        mimoKey: 'string',
        mimoModel: 'string',
        mimoBaseUrl: 'string',
        bailianKey: 'string',
        bailianModel: 'string',
        bailianBaseUrl: 'string',
        gptUrl: 'string',
        gptRefAudio: 'string',
        gptPromptText: 'string',
        gptPromptLang: 'string',
        gptTextLang: 'string',
        gptVoices: 'string',
        openaiUrl: 'string',
        openaiKey: 'string',
        openaiModel: 'string',
        openaiVoices: 'string',
        // v0.15.0：主引擎失败自动回退 + 自动语音回复
        fallback: 'boolean',
        autoVoice: 'string',
        autoVoiceMaxChars: 'number',
        // v0.16.0：TTS 结果缓存
        cacheEnabled: 'boolean',
    },
    // v0.16.0 新增功能块
    groupPolicy: { enabled: 'boolean', mode: 'string', chance: 'number', cooldownSeconds: 'number', mutedGroups: 'string' },
    groupSummary: { enabled: 'boolean', maxMessages: 'number', inject: 'boolean' },
    subscriptions: { enabled: 'boolean', tickMs: 'number', dir: 'string' },
    security: { enabled: 'boolean', maxPerMinute: 'number', strangerCooldownSec: 'number', blacklist: 'string', blockedWords: 'string', blockedReply: 'boolean', highRiskConfirm: 'boolean', approvalPrivateToSuperAdmin: 'boolean', confirmTools: 'string', auditLog: 'boolean' },
    persona: { enabled: 'boolean', defaultName: 'string', defaultTone: 'string', groups: 'string', users: 'string' },
    autoCompact: { enabled: 'boolean', messageCount: 'number' },
    retry: { enabled: 'boolean' },
    memory: { enabled: 'boolean', dir: 'string', maxItems: 'number', isolation: 'boolean' },
    reminder: { enabled: 'boolean', dir: 'string', tickMs: 'number' },
    bilibili: { enabled: 'boolean' },
    token: { enabled: 'boolean' },
    paper: { enabled: 'boolean' },
    qqmusic: { enabled: 'boolean' },
    rebang: { enabled: 'boolean' },
    video: { enabled: 'boolean' },
    bing: { enabled: 'boolean', mkt: 'string' },
    heartbeat: {
        enabled: 'boolean',
        groupId: 'string',
        quietMinutes: 'number',
        maxQuietMinutes: 'number',
        cooldownMinutes: 'number',
        silentCooldownMinutes: 'number',
        requireHumanReply: 'boolean',
        maxPerDay: 'number',
        activeStart: 'number',
        activeEnd: 'number',
        chance: 'number',
    },
    // v0.9.5 起设置页可编辑自定义表情包选项（补齐白名单，否则保存 extras 会被拒绝 / 回显丢失）
    sticker: {
        enabled: 'boolean',
        convertToGif: 'boolean',
        autoLabel: 'boolean',
        groupFolders: 'boolean',
        // v0.13.0：表情包管理模型（独立于 vision.provider / vision.model）
        labelProvider: 'string',
        labelModel: 'string',
        dir: 'string',
        pythonBin: 'string',
        maxMB: 'number',
        autoOptimize: 'boolean',
        autoSuggest: 'boolean',
    },
    // v0.17.0：诊断与修复默认修复模型（可选；不填则在设置页临时选择）
    repair: { enabled: 'boolean', provider: 'string', model: 'string' },
    // ── v0.18.0 新增 12 项功能配置白名单 ──
    knowledge: { enabled: 'boolean', chunkSize: 'number', topK: 'number', maxChars: 'number' },
    webread: { enabled: 'boolean', maxChars: 'number', timeoutMs: 'number', autoSave: 'boolean' },
    aiJobs: { enabled: 'boolean', tickMs: 'number', provider: 'string', model: 'string', maxHistory: 'number' },
    todo: { enabled: 'boolean' },
    briefing: {
        enabled: 'boolean', time: 'string', city: 'string', newsKeywords: 'string',
        includeWeather: 'boolean', includeTodos: 'boolean', includeReminders: 'boolean', includeNews: 'boolean',
        useLlm: 'boolean', tickMs: 'number',
    },
    groupReport: { enabled: 'boolean', maxMessagesPerDay: 'number', defaultPeriod: 'string' },
    stickerWorkshop: { enabled: 'boolean', defaultToGif: 'boolean', autoSave: 'boolean', sendByDefault: 'boolean' },
    voiceDialog: { enabled: 'boolean', autoTranscribe: 'boolean', autoReply: 'boolean', maxChars: 'number', language: 'string', replyTimeoutMs: 'number' },
    mediaInsight: { enabled: 'boolean', maxMB: 'number', maxTranscriptChars: 'number' },
    officeTools: { enabled: 'boolean', pythonBin: 'string', maxFiles: 'number', imageQuality: 'number' },
    translate: { enabled: 'boolean', mode: 'string', targetLang: 'string', autoInbound: 'boolean', autoOutbound: 'boolean', glossary: 'string', provider: 'string', model: 'string' },
    usage: {
        enabled: 'boolean', footerEnabled: 'boolean', footerStyle: 'string', inputPricePerM: 'number', outputPricePerM: 'number', cacheReadPricePerM: 'number',
        cacheWritePricePerM: 'number', dailyBudget: 'number', monthlyBudget: 'number', currency: 'string', alertTarget: 'string', model: 'string',
    },
    // v0.52.0：「什么与什么」插件模块（按机器人隔离；配置只保存开关/镜像源等，插件本体在机器人插件沙箱目录）
    pluginhub: { enabled: 'boolean', registries: 'string', mirror: 'string', timeoutMs: 'number' },
    // v0.52.0：「格式转换与解码」解码器（本地开源库内置；输出按 bot 隔离）
    decoder: { enabled: 'boolean', maxMB: 'number', imageQuality: 'number', ffmpegPath: 'string', hotFolderEnabled: 'boolean', hotFolderDir: 'string', hotFolderTo: 'string', qrAutoScan: 'boolean' },
    // ── v0.24.0 新增增强功能配置 ──
    autoMemory: { enabled: 'boolean', everyMessages: 'number', maxItemsPerDay: 'number', maxPerRun: 'number' },
    webMonitor: { enabled: 'boolean', tickMs: 'number', urls: 'string', target: 'string' },
    groupBoard: { enabled: 'boolean' },
    chatReport: { enabled: 'boolean', auto: 'boolean', period: 'string', weekday: 'number', day: 'number', time: 'string', target: 'string' },
    automation: { enabled: 'boolean', rules: 'string', coldMinutes: 'number' },
    knowledgeSync: { enabled: 'boolean', tickMs: 'number', dirs: 'string' },
    voicePresets: { enabled: 'boolean', items: 'string' },
    toolbox: { enabled: 'boolean' },
    stickerFinder: { enabled: 'boolean' },
    // v0.36.0：运维与群洞察
    ops: {
        enabled: 'boolean',
        security: {
            enabled: 'boolean', floodEnabled: 'boolean', floodCount: 'number', floodWindowSeconds: 'number',
            adEnabled: 'boolean', adWords: 'string', cooldownSeconds: 'number', notify: 'boolean', target: 'string',
        },
        todoExtract: { enabled: 'boolean' },
        stickerCollect: { enabled: 'boolean', keywords: 'string' },
        version: { enabled: 'boolean', intervalHours: 'number', target: 'string' },
        health: { enabled: 'boolean', weekday: 'number', time: 'string', target: 'string' },
    },
    // v0.38.0：实用增强与安卓远程控制
    pro: {
        enabled: 'boolean', tickSeconds: 'number',
        calendar: { enabled: 'boolean', items: 'string', briefTime: 'string', remindMinutes: 'number', target: 'string', timetables: 'timetables', activeSchemeId: 'string' },
        study: { enabled: 'boolean', reviewTime: 'string', remind: 'boolean', target: 'string', words: 'string', poems: 'string' },
        quiet: { enabled: 'boolean', start: 'string', end: 'string', blockInbound: 'boolean', allowAdmin: 'boolean', groups: 'string', morningDigest: 'boolean' },
        storage: { enabled: 'boolean', autoClean: 'boolean', retainDays: 'number', intervalHours: 'number', locationMode: 'string', localDir: 'string', cloudDir: 'string', syncIntervalMinutes: 'number', driveTarget: 'string' },
        bookmarks: { enabled: 'boolean' },
        collect: { enabled: 'boolean', members: 'string', remindHours: 'number', target: 'string' },
        modelGuard: { enabled: 'boolean', primary: 'string', fallbacks: 'string', cooldownMinutes: 'number', timeoutMs: 'number' },
        budget: { enabled: 'boolean', dailyLimit: 'number', monthlyLimit: 'number', pauseOnExceed: 'boolean', alertTarget: 'string', degrade: 'boolean', degradeRatio: 'number', cheapModel: 'string', disableVideo: 'boolean' },
        habit: { enabled: 'boolean', keywords: 'string', remindTime: 'string', target: 'string' },
        remote: { enabled: 'boolean', host: 'string', port: 'number', allowShell: 'boolean', allowWrite: 'boolean', token: 'string' },
    },
    // v0.39.0：效率与记忆工具箱
    life: {
        enabled: 'boolean', tickSeconds: 'number',
        focus: { enabled: 'boolean', defaultMinutes: 'number', breakMinutes: 'number' },
        flashcards: { enabled: 'boolean', reviewTime: 'string', remind: 'boolean', target: 'string' },
        countdown: { enabled: 'boolean', briefTime: 'string', remindDays: 'number', target: 'string' },
        backup: { enabled: 'boolean', auto: 'boolean', intervalHours: 'number', keep: 'number', includeMedia: 'boolean', maxMB: 'number', target: 'string' },
        dedupe: { enabled: 'boolean', minSizeKB: 'number' },
        share: { enabled: 'boolean', host: 'string', port: 'number', maxExpireHours: 'number', maxDownloads: 'number' },
    },
    // v0.52.0 邮箱接入与智能增强
    email: {
        enabled: 'boolean', accounts: 'string', defaultAccount: 'string', maxMessages: 'number', timeoutMs: 'number',
    },
    hub: {
        enabled: 'boolean',
        guard: { enabled: 'boolean', redactPii: 'boolean' },
        collab: { enabled: 'boolean' },
        inbox: { enabled: 'boolean', maxFileMB: 'number' },
        broadcast: { enabled: 'boolean' },
        style: { enabled: 'boolean', maxMessages: 'number' },
        games: { enabled: 'boolean' },
        updater: { enabled: 'boolean' },
        imageExtract: { enabled: 'boolean' },
    },
};
/** 只保留 extras 中设置页可编辑的键（用于 config.get 回显与保存后的规范化）。 */
function projectExtras(value, tree = EXTRAS_WIRE_TREE) {
    if (!isRecord(value))
        return undefined;
    const out = {};
    for (const [key, spec] of Object.entries(tree)) {
        const raw = value[key];
        if (raw === undefined)
            continue;
        if (typeof spec === 'string') {
            out[key] = raw;
        }
        else {
            const child = projectExtras(raw, spec);
            if (child !== undefined)
                out[key] = child;
        }
    }
    return out;
}
/** 深合并 extras：仅合并普通对象，数组与标量整体替换（与 Cordis 配置解析语义一致）。 */
function mergeExtras(base, patch) {
    const out = { ...base };
    for (const [key, value] of Object.entries(patch)) {
        if (isRecord(value) && isRecord(base[key]))
            out[key] = mergeExtras(base[key], value);
        else
            out[key] = value;
    }
    return out;
}
/** extraRoots 条目数上限（每条都会做一次 realpath，过长只会拖慢每次发文件） */
const MAX_EXTRA_ROOTS = 32;
/** 白名单键的子 Schema（服务端校验：客户端校验仅为体验） */
const EDITABLE_CONFIG_SCHEMAS = {
    requireMention: (v) => booleanSchema(v, 'requireMention'),
    streaming: (v) => booleanSchema(v, 'streaming'),
    showToolResults: (v) => booleanSchema(v, 'showToolResults'),
    debug: (v) => booleanSchema(v, 'debug'),
    preset: stringSchema('preset'),
    groupPrompt: stringSchema('groupPrompt'),
    directPrompt: stringSchema('directPrompt'),
    messageHandlingMode: messageHandlingModeSchema,
    askTimeoutMs: (v) => {
        if (typeof v !== 'number' || !Number.isFinite(v) || !Number.isInteger(v) || v < 10000 || v > 3600000)
            throw new TypeError('askTimeoutMs 必须是 10000 到 3600000 之间的整数毫秒数（10~3600 秒）');
        return v;
    },
    access: (v) => AccessControlSchema(v),
    permissions: (v) => permissionsSchema(v),
    cwd: (v) => pathSchema(v, 'cwd'),
    vision: visionSchema,
    sendFile: sendFileSchema,
    reply: replySchema,
    modelRegistry: (v) => validateModelRegistry(v),
    extras: (v) => extrasSchema(v),
};
/**
 * 校验设置页提交的配置增量（v0.12.2：主机器人 config.set 与多机器人 bots.configSet 共用同一套白名单 + 子 Schema）。
 * 返回逐键校验后的干净对象；不负责嵌套对象与当前配置的合并。未知字段/凭据字段/非法值抛 TypeError。
 */
export function validateEditableConfigPatch(payload) {
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload))
        throw new TypeError('配置必须是对象');
    for (const key of Object.keys(payload)) {
        if (key === 'accessRevision' || key === 'expectedAppId')
            continue;
        if (!EDITABLE_CONFIG_KEYS.has(key)) {
            if (key === 'appId' || key === 'appSecret')
                throw new TypeError(`凭据请使用绑定/更换/解绑功能: ${key}`);
            throw new TypeError(`不支持的字段: ${key}`);
        }
    }
    const validated = {};
    for (const [key, value] of Object.entries(payload)) {
        if (key === 'accessRevision' || key === 'expectedAppId')
            continue;
        const check = EDITABLE_CONFIG_SCHEMAS[key];
        if (check === undefined)
            throw new TypeError(`不支持的字段: ${key}`);
        validated[key] = check(value);
    }
    return validated;
}
function messageHandlingModeSchema(value) {
    if (typeof value !== 'string' || !MESSAGE_HANDLING_MODES.includes(value)) {
        throw new TypeError(`messageHandlingMode 必须是 ${MESSAGE_HANDLING_MODES.join(' 或 ')}`);
    }
    return value;
}
/**
 * 目录路径校验（cwd 与 extraRoots 条目共用）：空串表示未配置；其余必须是绝对路径，
 * 或以 `~` / `~/` 开头（使用时展开为家目录）。相对路径会落在宿主进程的启动目录下，
 * 难以预期，故拒绝。含控制字符的路径能通过路径校验，但创建目录时会失败，
 * 导致后续会话都无法建立，故一并拒绝。
 */
function pathSchema(value, name) {
    if (typeof value !== 'string')
        throw new TypeError(`${name} 必须是字符串`);
    const path = value.trim();
    if (path.length > 4096)
        throw new TypeError(`${name} 过长`);
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(path))
        throw new TypeError(`${name} 不能包含控制字符`);
    if (path === '' || path === '~' || path.startsWith('~/') || isAbsolute(path))
        return path;
    throw new TypeError(`${name} 必须是绝对路径或以 ~ 开头`);
}
/** 嵌套对象的子集校验：非对象、或含子集之外的键都拒绝 */
function subsetSchema(value, name, keys) {
    if (value === null || typeof value !== 'object' || Array.isArray(value))
        throw new TypeError(`${name} 必须是对象`);
    for (const key of Object.keys(value)) {
        if (!keys.includes(key))
            throw new TypeError(`${name} 不支持修改字段: ${key}`);
    }
    return { ...value };
}
function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}
/**
 * vision 子集：enabled / provider / model。
 * 启用时必须同时给出 provider 与 model —— 否则 qqbot_describe_image 工具不会注册，
 * 用户却以为已经开启。
 */
function visionSchema(value) {
    const vision = subsetSchema(value, 'vision', VISION_WIRE_KEYS);
    if (vision.enabled !== undefined)
        vision.enabled = booleanSchema(vision.enabled, 'vision.enabled');
    for (const key of ['provider', 'model']) {
        if (vision[key] === undefined)
            continue;
        const text = stringSchema(`vision.${key}`)(vision[key]);
        vision[key] = text.trim();
    }
    if (vision.enabled === true && ((vision.provider ?? '') === '' || (vision.model ?? '') === '')) {
        throw new TypeError('启用视觉理解需要先选择视觉模型（提供方/模型）');
    }
    return vision;
}
/** sendFile 子集：extraRoots + 自动发送交付文件开关 + 单轮上限。 */
function sendFileSchema(value) {
    const sendFile = subsetSchema(value, 'sendFile', SENDFILE_WIRE_KEYS);
    const out = {};
    const roots = sendFile.extraRoots;
    if (roots !== undefined) {
        if (!Array.isArray(roots))
            throw new TypeError('sendFile.extraRoots 必须是字符串数组');
        if (roots.length > MAX_EXTRA_ROOTS)
            throw new TypeError(`sendFile.extraRoots 最多 ${MAX_EXTRA_ROOTS} 条`);
        out.extraRoots = [...new Set(roots.map((root) => pathSchema(root, 'sendFile.extraRoots')).filter((root) => root !== ''))];
    }
    if (sendFile.sendPresentedFiles !== undefined)
        out.sendPresentedFiles = booleanSchema(sendFile.sendPresentedFiles, 'sendFile.sendPresentedFiles');
    if (sendFile.maxFiles !== undefined) {
        const n = sendFile.maxFiles;
        if (typeof n !== 'number' || !Number.isFinite(n) || !Number.isInteger(n))
            throw new TypeError('sendFile.maxFiles 必须是 1 到 20 的整数');
        if (n < 1 || n > 20)
            throw new TypeError('sendFile.maxFiles 必须是 1 到 20 的整数');
        out.maxFiles = n;
    }
    return out;
}
/** v0.14.0 reply 子集：quote / mention 两个布尔开关 */
function replySchema(value) {
    const reply = subsetSchema(value, 'reply', REPLY_WIRE_KEYS);
    const out = {};
    for (const key of ['quote', 'mention', 'split', 'pageLabel']) {
        if (reply[key] !== undefined)
            out[key] = booleanSchema(reply[key], `reply.${key}`);
    }
    if (reply.splitMax !== undefined) {
        const n = reply.splitMax;
        if (typeof n !== 'number' || !Number.isFinite(n) || n < 1 || n > 5)
            throw new TypeError('reply.splitMax 必须是 1 到 5 的数字');
        out.splitMax = Math.round(n);
    }
    if (reply.splitDelayMs !== undefined) {
        const n = reply.splitDelayMs;
        if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 10000)
            throw new TypeError('reply.splitDelayMs 必须是 0 到 10000 的数字');
        out.splitDelayMs = Math.round(n);
    }
    return out;
}
/** 导出给测试/校验复用：permissions 子 Schema 的校验逻辑在 security/permissions.js（纯函数、无宿主依赖） */
export function permissionsSchema(value) {
    return validateAndCleanPermissionsPatch(value);
}
/**
 * extras 子集：只接受 EXTRAS_WIRE_TREE 里列出的键，逐层校验类型与范围。
 * 布尔开关逐项校验；数字必须是有限数且在合理区间；字符串去首尾空白。
 */
const EXTRAS_NUMBER_RANGES = {
    'tts.maxChars': [1, 5000],
    'tts.speed': [0.5, 2],
    'sticker.maxMB': [1, 100],
    'heartbeat.quietMinutes': [1, 1440],
    'heartbeat.maxQuietMinutes': [1, 10080],
    'heartbeat.cooldownMinutes': [0, 10080],
    'heartbeat.silentCooldownMinutes': [0, 10080],
    'heartbeat.maxPerDay': [0, 100],
    'heartbeat.activeStart': [0, 23],
    'heartbeat.activeEnd': [1, 24],
    'heartbeat.chance': [0, 1],
    'tts.autoVoiceMaxChars': [10, 300],
    'memory.maxItems': [50, 20000],
    'reminder.tickMs': [2000, 3600000],
    'groupPolicy.chance': [0, 1],
    'groupPolicy.cooldownSeconds': [0, 86400],
    'groupSummary.maxMessages': [20, 500],
    'subscriptions.tickMs': [30000, 3600000],
    'security.maxPerMinute': [0, 600],
    'security.strangerCooldownSec': [0, 3600],
    'autoCompact.messageCount': [20, 2000],
    // v0.18.0 新功能数值范围
    'knowledge.chunkSize': [200, 2000],
    'knowledge.topK': [1, 10],
    'knowledge.maxChars': [10000, 2000000],
    'webread.maxChars': [1000, 200000],
    'webread.timeoutMs': [3000, 120000],
    'aiJobs.tickMs': [5000, 600000],
    'aiJobs.maxHistory': [1, 50],
    'briefing.tickMs': [10000, 600000],
    'groupReport.maxMessagesPerDay': [200, 10000],
    'voiceDialog.maxChars': [20, 600],
    'voiceDialog.replyTimeoutMs': [10000, 300000],
    'mediaInsight.maxMB': [5, 2000],
    'mediaInsight.maxTranscriptChars': [2000, 200000],
    'officeTools.maxFiles': [1, 20],
    'officeTools.imageQuality': [20, 100],
    'usage.inputPricePerM': [0, 100000],
    'usage.outputPricePerM': [0, 100000],
    'usage.cacheReadPricePerM': [0, 100000],
    'usage.cacheWritePricePerM': [0, 100000],
    'usage.dailyBudget': [0, 1000000],
    'usage.monthlyBudget': [0, 1000000],
    'ops.security.floodCount': [3, 100],
    'ops.security.floodWindowSeconds': [2, 120],
    'ops.security.cooldownSeconds': [10, 86400],
    'ops.version.intervalHours': [1, 168],
    'ops.health.weekday': [0, 6],
    'pro.tickSeconds': [5, 600],
    'pro.calendar.remindMinutes': [0, 240],
    'pro.storage.retainDays': [1, 3650],
    'pro.storage.intervalHours': [1, 720],
    'pro.storage.syncIntervalMinutes': [1, 1440],
    'pro.collect.remindHours': [1, 720],
    'pro.modelGuard.cooldownMinutes': [1, 1440],
    'pro.modelGuard.timeoutMs': [5000, 300000],
    'pro.budget.dailyLimit': [0, 10000000],
    'pro.budget.monthlyLimit': [0, 10000000],
    'pro.budget.degradeRatio': [0.1, 1],
    'automation.coldMinutes': [10, 10080],
    'pluginhub.timeoutMs': [10000, 600000],
    'decoder.maxMB': [1, 500],
    'decoder.imageQuality': [1, 100],
    'pro.remote.port': [0, 65535],
    'life.tickSeconds': [5, 600],
    'life.focus.defaultMinutes': [1, 240],
    'life.focus.breakMinutes': [0, 120],
    'life.countdown.remindDays': [0, 30],
    'life.backup.intervalHours': [1, 720],
    'life.backup.keep': [1, 50],
    'life.backup.maxMB': [10, 2000],
    'life.dedupe.minSizeKB': [0, 100000],
    'life.share.port': [0, 65535],
    'life.share.maxExpireHours': [1, 168],
    'life.share.maxDownloads': [1, 100],
};
/**
 * v0.55.0：多方案课程表数组校验（extras.pro.calendar.timetables）。
 * 只接受 0~12 个方案对象，字段经 ttNormalizeScheme 归一化（自定义上课日/节数/时间点/格子），
 * 防止把任意大对象塞进机器人配置；同时保留 id 唯一性。
 */
function timetableArraySchema(value, path) {
    if (!Array.isArray(value))
        throw new TypeError(`${path} 必须是数组`);
    if (value.length > TT_MAX_SCHEMES)
        throw new TypeError(`${path} 最多 ${TT_MAX_SCHEMES} 个课表方案`);
    const taken = new Set();
    const out = [];
    for (let i = 0; i < value.length; i += 1) {
        const item = value[i];
        if (!isRecord(item))
            throw new TypeError(`${path}[${i}] 必须是对象`);
        if (item.name !== undefined && typeof item.name !== 'string')
            throw new TypeError(`${path}[${i}].name 必须是字符串`);
        if (item.id !== undefined && typeof item.id !== 'string')
            throw new TypeError(`${path}[${i}].id 必须是字符串`);
        if (item.weekDays !== undefined && !Array.isArray(item.weekDays))
            throw new TypeError(`${path}[${i}].weekDays 必须是数组`);
        if (item.periods !== undefined && !Array.isArray(item.periods))
            throw new TypeError(`${path}[${i}].periods 必须是数组`);
        if (item.periods !== undefined && item.periods.length > TT_MAX_PERIODS * 2)
            throw new TypeError(`${path}[${i}].periods 过多（每天最多 ${TT_MAX_PERIODS} 节）`);
        if (item.grid !== undefined && !isRecord(item.grid))
            throw new TypeError(`${path}[${i}].grid 必须是对象`);
        out.push(ttNormalizeScheme(item, { taken }));
    }
    if (JSON.stringify(out).length > 300000)
        throw new TypeError(`${path} 数据过大`);
    return out;
}
function extrasSchema(value, tree = EXTRAS_WIRE_TREE, prefix = 'extras') {
    const extras = subsetSchema(value, prefix, Object.keys(tree));
    const out = {};
    for (const [key, raw] of Object.entries(extras)) {
        const spec = tree[key];
        const path = `${prefix}.${key}`;
        if (typeof spec === 'string') {
            if (spec === 'timetables') {
                out[key] = timetableArraySchema(raw, path);
            }
            else if (spec === 'boolean') {
                out[key] = booleanSchema(raw, path);
            }
            else if (spec === 'string') {
                const text = stringSchema(path)(raw).trim();
                const isStoragePath = path === 'extras.pro.storage.localDir' || path === 'extras.pro.storage.cloudDir';
                // 语音合成的多音色预设 / 参考文本可能较长，存储位置路径单独放宽到 4096（其余字段仍限 512）
                const cap = isStoragePath ? 4096 : path === 'extras.tts.gptVoices' ? 8000 : (path === 'extras.tts.gptPromptText' || path === 'extras.translate.glossary' || ['extras.pro.calendar.items', 'extras.pro.study.words', 'extras.pro.study.poems', 'extras.pro.collect.members', 'extras.pro.modelGuard.fallbacks', 'extras.pro.habit.keywords', 'extras.pro.quiet.groups'].includes(path)) ? 8000 : 512;
                if (text.length > cap)
                    throw new TypeError(`${path} 过长`);
                if (isStoragePath)
                    out[key] = pathSchema(text, path);
                else if (path === 'extras.pro.storage.locationMode') {
                    if (!['local', 'cloud'].includes(text))
                        throw new TypeError('extras.pro.storage.locationMode 必须是 local 或 cloud');
                    out[key] = text;
                }
                else if (path === 'extras.pro.storage.driveTarget') {
                    if (!['local', 'cmcloud'].includes(text))
                        throw new TypeError('extras.pro.storage.driveTarget 必须是 local 或 cmcloud');
                    out[key] = text;
                }
                else
                    out[key] = text;
            }
            else {
                if (typeof raw !== 'number' || !Number.isFinite(raw))
                    throw new TypeError(`${path} 必须是数字`);
                const range = EXTRAS_NUMBER_RANGES[path.replace(/^extras\./, '')];
                if (range !== undefined && (raw < range[0] || raw > range[1]))
                    throw new TypeError(`${path} 必须在 ${range[0]} 到 ${range[1]} 之间`);
                out[key] = raw;
            }
            continue;
        }
        const child = extrasSchema(raw, spec, path);
        if (Object.keys(child).length > 0)
            out[key] = child;
    }
    return out;
}
function booleanSchema(value, name) {
    if (typeof value !== 'boolean')
        throw new TypeError(`${name} 必须是布尔值`);
    return value;
}
function stringSchema(name) {
    return (value) => {
        if (typeof value !== 'string')
            throw new TypeError(`${name} 必须是字符串`);
        if (value.length > 20000)
            throw new TypeError(`${name} 过长`);
        return value;
    };
}
/**
 * 创建配置端点的方法处理器（bootstrap / setup 经 registerPluginRpc 注册）。
 *
 * @param logger - 日志
 * @param options - 行为注入（配置回显/写入、命令清单、模型候选）
 */
export function createConfigRpcHandler(logger, options = {}) {
    return async (method, payload) => {
        switch (method) {
            case CONFIG_METHODS.configGet:
                return handleConfigGet(options);
            case CONFIG_METHODS.configSet:
                return handleConfigSet(payload, options, logger);
            case CONFIG_METHODS.commands:
                return rpcOk({ commands: options.commands?.() ?? [] });
            case CONFIG_METHODS.modelOptions:
                return rpcOk({
                    providers: options.modelOptions?.providers() ?? [],
                    presets: options.modelOptions === undefined ? [] : await options.modelOptions.presets(),
                });
            case CONFIG_METHODS.modelCatalog: {
                const modelOptions = options.modelOptions;
                if (modelOptions === undefined)
                    return rpcOk({ providers: [] });
                // 一次 RPC 聚合全部提供方：逐组 fail-soft，单个失败只缺该组
                const providers = modelOptions.providers();
                const catalog = await Promise.all(providers.map(async (provider) => ({
                    id: provider.id,
                    name: provider.name,
                    models: await modelOptions.models(provider.id).catch(() => []),
                })));
                return rpcOk({ providers: catalog });
            }
            default:
                return rpcFailure(RPC_ERROR_CODES.unknownMethod, `未知方法: ${method}`);
        }
    };
}
/** 配置回显：当前生效配置（appSecret 剔除）；设置页只编辑子集的嵌套对象仅回显子集键。 */
function handleConfigGet(options) {
    const current = options.currentConfig?.() ?? {};
    // Never return secrets or configuration belonging to the retired memory backend.
    // v0.30.0：「主对话模型」配置项已彻底删除，旧配置里残留的 provider/model 直接忽略并剥除
    const { appSecret: _s, memory: _retired, provider: _retiredProvider, model: _retiredModel, ...safe } = current;
    const { vision: _fullVision, sendFile: _fullSendFile, reply: _fullReply, extras: _fullExtras, ...flat } = safe;
    const config = { ...flat };
    if (isRecord(_fullVision)) {
        config.vision = Object.fromEntries(VISION_WIRE_KEYS.filter((key) => _fullVision[key] !== undefined).map((key) => [key, _fullVision[key]]));
    }
    if (isRecord(_fullSendFile)) {
        config.sendFile = Object.fromEntries(SENDFILE_WIRE_KEYS.filter((key) => _fullSendFile[key] !== undefined).map((key) => [key, _fullSendFile[key]]));
    }
    if (isRecord(_fullReply)) {
        config.reply = Object.fromEntries(REPLY_WIRE_KEYS.filter((key) => _fullReply[key] !== undefined).map((key) => [key, _fullReply[key]]));
    }
    if (isRecord(_fullExtras)) {
        config.extras = projectExtras(_fullExtras) ?? {};
    }
    // v0.12.5：「默认等级」（defaultTier）已彻底删除；旧配置里残留的键在这里直接清掉
    if (isRecord(config.permissions)) {
        config.permissions = normalizePermissions(config.permissions);
    }
    try {
        const expectedAppId = options.boundAppId?.() ?? (typeof current.appId === 'string' ? current.appId : undefined);
        const { access, appId, revision } = readProfileAccessSnapshot(current.access, getProfileDir() ?? undefined, expectedAppId);
        return rpcOk({ config: { ...config, ...(appId ? { appId } : {}), access, accessRevision: revision }, pluginVersion: PLUGIN_VERSION });
    }
    catch (error) {
        return rpcFailure('config/unreadable', error instanceof AccessConfigConflict ? error.message : '无法读取访问设置，请检查 profile 配置文件。');
    }
}
/**
 * 配置写入：白名单 + 子 Schema 校验 → 最小写入 profile patch → HMR 重载。
 */
function handleConfigSet(payload, options, logger) {
    if (payload.expectedAppId !== null && (typeof payload.expectedAppId !== 'string'
        || payload.expectedAppId.length === 0
        || payload.expectedAppId.length > 128)) {
        return rpcFailure('config/invalid', '配置保存必须携带预期账号，请刷新配置后重试。');
    }
    // 白名单与凭据字段拦截
    for (const key of Object.keys(payload)) {
        if (key !== 'accessRevision' && key !== 'expectedAppId' && !EDITABLE_CONFIG_KEYS.has(key)) {
            const reason = key === 'appId' || key === 'appSecret' ? '凭据请使用绑定/更换/解绑功能' : '不支持的字段';
            return rpcFailure('config/invalid', `${reason}: ${key}`);
        }
    }
    // 逐键 Schema 校验（非法值拒绝，返回首个错误）
    let validated;
    try {
        validated = Object.fromEntries(Object.entries(payload).filter(([key]) => key !== 'accessRevision' && key !== 'expectedAppId').map(([key, value]) => {
            const check = EDITABLE_CONFIG_SCHEMAS[key];
            if (check === undefined)
                throw new TypeError(`不支持的字段: ${key}`);
            return [key, check(value)];
        }));
    }
    catch (err) {
        return rpcFailure('config/invalid', err instanceof TypeError ? err.message : String(err));
    }
    // 嵌套对象：子集键覆盖到当前生效对象上，未在设置页暴露的手写项原样保留
    const current = options.currentConfig?.() ?? {};
    for (const key of NESTED_MERGE_KEYS) {
        if (validated[key] === undefined)
            continue;
        const base = isRecord(current[key]) ? current[key] : {};
        validated[key] = key === 'extras' ? mergeExtras(base, validated[key]) : { ...base, ...validated[key] };
    }
    // v0.20.0：权限配置合并后统一归一化（五角色名单互斥 + 命令授权表清理）
    if (validated.permissions !== undefined)
        validated.permissions = normalizePermissions(validated.permissions);
    let persisted;
    try {
        const profileDir = getProfileDir() ?? undefined;
        const expectedAppId = options.boundAppId?.() ?? (typeof current.appId === 'string' ? current.appId : undefined);
        const { revision, appId } = readProfileAccessSnapshot(current.access, profileDir, expectedAppId);
        if (payload.expectedAppId !== (appId.length === 0 ? null : appId)) {
            return rpcFailure(RPC_ERROR_CODES.accountChanged, 'QQ 账号已变化，请刷新配置后重试。');
        }
        if (validated.access !== undefined && payload.accessRevision !== revision) {
            return rpcFailure(RPC_ERROR_CODES.configConflict, new AccessConfigConflict().message);
        }
        persisted = options.onUpdateConfig === undefined
            ? updateProfileConfig(validated, profileDir, undefined, validated.access === undefined ? undefined : { revision, fallback: current.access, appId: expectedAppId })
            : options.onUpdateConfig(validated);
    }
    catch (error) {
        if (error instanceof AccessConfigConflict) {
            return rpcFailure(RPC_ERROR_CODES.configConflict, error.message);
        }
        return rpcFailure('config/persist-failed', '无法读取或保存配置，请检查 profile 配置文件。');
    }
    if (!persisted) {
        return rpcFailure('config/persist-failed', '无法定位 profile 目录或写入失败');
    }
    try { appendAudit(persisted.appId ?? options.currentConfig?.()?.appId ?? '', { action: 'config.set', keys: Object.keys(validated), source: 'settings' }); } catch { /* 审计失败不影响保存 */ }
    logger.info('配置已保存，插件将自动重载');
    return rpcOk({ ok: true, message: '配置已保存，插件将自动重载（进行中的机器人会话将重置）' });
}
//# sourceMappingURL=config-routes.js.map
