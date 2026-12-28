/**
 * 权限隔离（v0.12.0）：权限点目录、三档等级预设（普通 / 信任 / 管理员）与判定。
 *
 * 纯数据 + 纯函数模块（不依赖 DSH 宿主），同时被 config.js（Schema 默认值）、
 * runtime/config-routes.js（保存校验）、gateway/backup.js（备份校验）与
 * gateway 运行时（工具/命令拦截）引用，保证三处预设一致。
 *
 * 约定：
 *   - 权限点 id 用小写下划线；工具按工具名归属，命令按斜杠命令主名/别名归属；
 *   - 没被任何权限点覆盖的工具（例如 dsh 宿主自带工具）不受插件权限隔离管；
 *   - 没有发送者信息（桌面续聊、主动推送、心跳冒泡等非 QQ 回合）一律放行，
 *     权限隔离只针对 QQ 里真实发消息的人。
 */
export const TIER_IDS = ['normal', 'trusted', 'admin'];

export const PERMISSION_TIERS = [
    { id: 'normal', label: '普通', desc: '日常聊天与查询：搜索、B站、音乐、语音、识图、表情、记忆、发送文件' },
    { id: 'trusted', label: '信任', desc: '普通 + 生成类能力：画图、视频制作、论文检索、会话管理命令' },
    { id: 'admin', label: '管理员', desc: '全部权限：再加表情库管理、切换模型 / Agent 预设' },
];

/**
 * 机器人权限档位（v0.12.1：设置页「安全与权限」第一行的胶囊选项，按此顺序展示）。
 * chat / work / developer 是一键预设（整套替换三档等级权限）；custom 表示由用户手动勾选。
 */
export const MODE_IDS = ['chat', 'work', 'developer', 'custom'];

export const PERMISSION_MODES = [
    { id: 'chat', label: '聊天', color: 'green', desc: '只保留聊天向能力：搜索、热榜、B站、音乐、语音、识图、表情、记忆、发文件；不开放画图/视频/论文与模型切换' },
    { id: 'work', label: '工作', color: 'blue', desc: '日常办公：普通＝聊天基础；信任＝再加画图、视频、论文、会话命令；管理员＝全部权限' },
    { id: 'developer', label: '开发者', color: 'orange', desc: '三档全部开放 22 项权限（含表情库管理、逐条回复、定时提醒、切换模型 / Agent 预设）' },
    { id: 'custom', label: '自定义', color: 'gray', desc: '由你在下方矩阵里逐项勾选；手动改任何一项都会自动切到自定义' },
];

/**
 * 权限点目录。
 * tools: 归属的工具名（精确匹配；也会按 `<工具名>_<后缀>` 匹配，覆盖多机器人工具名）
 * commands: 归属的斜杠命令名（主名与别名都算）
 */
export const PERMISSIONS = [
    { id: 'search', label: '联网搜索', group: '查询', risk: 'low', desc: 'bing_search 搜索网页', tools: ['bing_search'] },
    { id: 'rebang', label: '全网热榜', group: '查询', risk: 'low', desc: 'rebang_hot 今日热榜 / B 站热榜', tools: ['rebang_hot'] },
    { id: 'bilibili', label: 'B 站视频', group: '查询', risk: 'low', desc: 'bili_search / bili_hot / bili_read / bili_frames', tools: ['bili_read', 'bili_frames', 'bili_search', 'bili_hot'] },
    { id: 'music', label: 'QQ 音乐卡片', group: '查询', risk: 'low', desc: 'qqmusic_read 解析歌曲 / 歌词', tools: ['qqmusic_read'] },
    { id: 'tts', label: '语音合成与语气', group: '语音', risk: 'medium', desc: 'tts_speak / tts_voices / tts_tone 发语音、查音色、改语气语速', tools: ['tts_speak', 'tts_voices', 'tts_tone'] },
    { id: 'asr', label: '语音转写', group: '语音', risk: 'medium', desc: 'voice_transcribe 把语音转成文字', tools: ['voice_transcribe'] },
    { id: 'vision', label: '图片识别', group: '视觉', risk: 'medium', desc: 'qqbot_describe_image 看图理解', tools: ['qqbot_describe_image'] },
    { id: 'imagegen', label: '图片生成/编辑', group: '生成', risk: 'medium', desc: 'image_gen / image_edit / image_add_text / image_to_gif', tools: ['image_gen', 'image_edit', 'image_add_text', 'image_to_gif'] },
    { id: 'video', label: '视频制作', group: '生成', risk: 'high', desc: 'video_styles / bgm_list / video_plan / video_preview / make_video / video_agent（耗时、占本机资源）', tools: ['video_styles', 'bgm_list', 'video_plan', 'video_preview', 'make_video', 'video_agent'] },
    { id: 'qqface', label: 'QQ 系统表情', group: '表情', risk: 'low', desc: 'qqface_list / qqface_send', tools: ['qqface_list', 'qqface_send'] },
    { id: 'sticker_use', label: '使用表情包', group: '表情', risk: 'low', desc: 'sticker_tree / sticker_search / sticker_pick / sticker_list', tools: ['sticker_tree', 'sticker_search', 'sticker_pick', 'sticker_list'] },
    { id: 'sticker_manage', label: '管理表情包', group: '表情', risk: 'medium', desc: 'sticker_add / sticker_update / sticker_remove（新增、改标签、删除）', tools: ['sticker_add', 'sticker_update', 'sticker_remove'] },
    { id: 'memory', label: '长期记忆', group: '数据', risk: 'medium', desc: 'memory_save / memory_search / memory_profile / memory_list / memory_forget', tools: ['memory_save', 'memory_search', 'memory_profile', 'memory_list', 'memory_forget'] },
    { id: 'paper', label: '论文检索', group: '查询', risk: 'low', desc: 'paper_search / paper_read', tools: ['paper_search', 'paper_read'] },
    { id: 'token', label: 'Token 用量', group: '查询', risk: 'low', desc: 'token_usage 查询会话与本轮用量', tools: ['token_usage'] },
    { id: 'send_file', label: '发送文件到 QQ', group: '输出', risk: 'high', desc: 'qqbot_send_file（受路径白名单限制）：发图片、语音、文件', tools: ['qqbot_send_file'] },
    { id: 'reply', label: '回复消息（引用/@）', group: '输出', risk: 'low', desc: 'qqbot_reply 逐条回复指定消息并自动 @/引用对应的人', tools: ['qqbot_reply'] },
    { id: 'reminder', label: '定时提醒', group: '输出', risk: 'low', desc: 'reminder_add / reminder_list / reminder_remove 到点主动提醒', tools: ['reminder_add', 'reminder_list', 'reminder_remove'] },
    { id: 'cmd_stop', label: '命令 /stop', group: '命令', risk: 'low', desc: '中止当前生成', commands: ['stop'] },
    { id: 'cmd_session', label: '会话管理命令', group: '命令', risk: 'medium', desc: '/new（新会话）/ compact / unarchive', commands: ['new', 'reset', 'clear', 'compact', 'unarchive', 'restore'] },
    { id: 'cmd_model', label: '切换模型命令', group: '命令', risk: 'medium', desc: '/model 查看或切换当前会话模型', commands: ['model'] },
    { id: 'cmd_preset', label: '切换 Agent 预设命令', group: '命令', risk: 'high', desc: '/preset 切换 Agent 预设', commands: ['preset'] },
];

export const PERMISSION_IDS = PERMISSIONS.map((item) => item.id);

export const PERMISSION_BY_ID = new Map(PERMISSIONS.map((item) => [item.id, item]));

/** 工具名 → 权限点 id（先精确匹配；再按 `<工具名>_<后缀>` 前缀匹配，覆盖多机器人工具名） */
export const TOOL_TO_PERMISSION = (() => {
    const map = new Map();
    for (const item of PERMISSIONS) {
        for (const tool of item.tools ?? [])
            map.set(tool, item.id);
    }
    return {
        get(toolName) {
            if (map.has(toolName))
                return map.get(toolName);
            for (const [tool, id] of map) {
                if (toolName.startsWith(tool + '_'))
                    return id;
            }
            return undefined;
        },
        has(toolName) {
            return this.get(toolName) !== undefined;
        },
    };
})();

/** 斜杠命令名（主名 + 别名）→ 权限点 id */
export const COMMAND_TO_PERMISSION = (() => {
    const map = new Map();
    for (const item of PERMISSIONS) {
        for (const command of item.commands ?? [])
            map.set(command, item.id);
    }
    return map;
})();

/** 聊天基础权限（聊天档 / 工作档的普通等级共用） */
const CHAT_BASE = ['search', 'rebang', 'bilibili', 'music', 'tts', 'asr', 'vision', 'qqface', 'sticker_use', 'memory', 'token', 'send_file', 'reply', 'reminder', 'cmd_stop'];

/** 按目录顺序整理权限 id 列表 */
function orderPermissions(ids) {
    const set = new Set(ids);
    return PERMISSION_IDS.filter((id) => set.has(id));
}

/**
 * 三档内置预设（v0.12.1）：聊天 ⊂ 工作 ⊂ 开发者（开发者 = 三档全部权限）。
 * 「自定义」没有固定预设，直接使用用户勾选的三档矩阵。
 */
export const PERMISSION_PRESETS = {
    chat: {
        normal: orderPermissions(CHAT_BASE),
        trusted: orderPermissions(CHAT_BASE),
        admin: orderPermissions([...CHAT_BASE, 'sticker_manage', 'cmd_session']),
    },
    work: {
        normal: orderPermissions(CHAT_BASE),
        trusted: orderPermissions([...CHAT_BASE, 'imagegen', 'video', 'paper', 'cmd_session']),
        admin: [...PERMISSION_IDS],
    },
    developer: {
        normal: [...PERMISSION_IDS],
        trusted: [...PERMISSION_IDS],
        admin: [...PERMISSION_IDS],
    },
};

/** 默认三级预设（= 工作档：普通 ⊂ 信任 ⊂ 管理员，管理员 = 全部权限） */
export const DEFAULT_TIER_PERMISSIONS = PERMISSION_PRESETS.work;

/** 判断两份权限 id 列表是否等价（忽略顺序与重复） */
export function samePermissionSet(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b))
        return false;
    const left = new Set(a);
    const right = new Set(b);
    if (left.size !== right.size)
        return false;
    for (const id of left) {
        if (!right.has(id))
            return false;
    }
    return true;
}

/** 由三档权限反推档位：与某个内置预设完全一致就返回该档，否则返回 custom */
export function inferPermissionMode(tiers) {
    if (tiers === null || typeof tiers !== 'object')
        return 'custom';
    for (const mode of ['chat', 'work', 'developer']) {
        const preset = PERMISSION_PRESETS[mode];
        if (TIER_IDS.every((tier) => samePermissionSet(tiers[tier], preset[tier])))
            return mode;
    }
    return 'custom';
}

/** 默认配置（与 ConfigSchema.permissions 的默认值一致） */
export const DEFAULT_PERMISSION_CONFIG = {
    enabled: true,
    mode: 'work',
    tiers: {
        normal: [...DEFAULT_TIER_PERMISSIONS.normal],
        trusted: [...DEFAULT_TIER_PERMISSIONS.trusted],
        admin: [...DEFAULT_TIER_PERMISSIONS.admin],
    },
    trustedUsers: [],
    adminUsers: [],
};

/** 权限等级中文名 */
export function tierLabel(tier) {
    return PERMISSION_TIERS.find((item) => item.id === tier)?.label ?? tier;
}

/** 把任意用户输入归一化成干净的 OpenID 名单（去首尾空白、去空行、去重） */
export function cleanUserList(value) {
    if (!Array.isArray(value))
        return [];
    const out = [];
    const seen = new Set();
    for (const entry of value) {
        if (typeof entry !== 'string')
            continue;
        const id = entry.trim();
        if (id === '' || seen.has(id))
            continue;
        seen.add(id);
        out.push(id);
    }
    return out;
}

/** 归一化权限点列表：只保留已知 id、去重、按目录顺序排列 */
export function cleanPermissionList(value, fallback) {
    if (!Array.isArray(value))
        return [...(fallback ?? [])];
    const set = new Set(value.filter((id) => typeof id === 'string' && PERMISSION_BY_ID.has(id)));
    return PERMISSION_IDS.filter((id) => set.has(id));
}

/** 归一化整份权限配置（缺省字段回落到默认预设；不信任外部对象结构） */
export function normalizePermissions(raw) {
    const input = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const rawTiers = input.tiers !== null && typeof input.tiers === 'object' && !Array.isArray(input.tiers) ? input.tiers : {};
    const tiers = {};
    for (const tier of TIER_IDS) {
        tiers[tier] = rawTiers[tier] === undefined
            ? [...DEFAULT_TIER_PERMISSIONS[tier]]
            : cleanPermissionList(rawTiers[tier], DEFAULT_TIER_PERMISSIONS[tier]);
    }
    return {
        enabled: input.enabled !== false,
        mode: MODE_IDS.includes(input.mode) ? input.mode : inferPermissionMode(tiers),
        tiers,
        trustedUsers: cleanUserList(input.trustedUsers),
        adminUsers: cleanUserList(input.adminUsers),
    };
}

const PERMISSION_CONFIG_KEYS = ['enabled', 'mode', 'tiers', 'trustedUsers', 'adminUsers'];
/** 名单条目上限（OpenID 名单；每条做精确匹配，过长只会拖慢判定） */
export const MAX_PERMISSION_USERS = 500;
/**
 * 设置页 / config.set 提交的 permissions 增量校验（纯函数，不依赖宿主）：
 *   { enabled?, mode?, tiers?: { normal, trusted, admin }, trustedUsers?, adminUsers? }
 * 只接受上面 5 个键（「默认等级」defaultTier 已彻底移除，未在名单中的用户固定为普通）；
 * tiers 必须给全三个等级，每个等级是已知权限 id 数组（去重）；
 * 名单逐条校验（字符串、去首尾空白、丢弃空行、最多 128 字符、不含控制字符、去重）。
 * 返回只含出现过的键的干净对象，由调用方与当前配置合并。
 */
export function validateAndCleanPermissionsPatch(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value))
        throw new TypeError('permissions 必须是对象');
    for (const key of Object.keys(value)) {
        if (!PERMISSION_CONFIG_KEYS.includes(key))
            throw new TypeError(`permissions 不支持修改字段: ${key}`);
    }
    const out = {};
    if (value.enabled !== undefined) {
        if (typeof value.enabled !== 'boolean')
            throw new TypeError('permissions.enabled 必须是布尔值');
        out.enabled = value.enabled;
    }
    if (value.mode !== undefined) {
        if (typeof value.mode !== 'string' || !MODE_IDS.includes(value.mode))
            throw new TypeError(`permissions.mode 必须是 ${MODE_IDS.join(' / ')}`);
        out.mode = value.mode;
    }
    if (value.tiers !== undefined) {
        if (value.tiers === null || typeof value.tiers !== 'object' || Array.isArray(value.tiers))
            throw new TypeError('permissions.tiers 必须是对象');
        for (const key of Object.keys(value.tiers)) {
            if (!TIER_IDS.includes(key))
                throw new TypeError(`permissions.tiers 不支持的等级: ${key}`);
        }
        const tiers = {};
        for (const tier of TIER_IDS) {
            const list = value.tiers[tier];
            if (!Array.isArray(list))
                throw new TypeError(`permissions.tiers.${tier} 必须是权限 id 数组`);
            const clean = [];
            for (const id of list) {
                if (typeof id !== 'string' || !PERMISSION_BY_ID.has(id))
                    throw new TypeError(`permissions.tiers.${tier} 含未知权限: ${String(id)}`);
                if (!clean.includes(id))
                    clean.push(id);
            }
            tiers[tier] = clean;
        }
        out.tiers = tiers;
    }
    for (const key of ['trustedUsers', 'adminUsers']) {
        const list = value[key];
        if (list === undefined)
            continue;
        if (!Array.isArray(list))
            throw new TypeError(`permissions.${key} 必须是字符串数组`);
        const clean = [];
        for (const entry of list) {
            if (typeof entry !== 'string')
                throw new TypeError(`permissions.${key} 必须是字符串数组`);
            const id = entry.trim();
            if (id === '')
                continue;
            if (id.length > 128)
                throw new TypeError(`permissions.${key} 单条 OpenID 过长（最多 128 字符）`);
            if (/[\u0000-\u001f\u007f]/.test(id))
                throw new TypeError(`permissions.${key} 不能包含控制字符`);
            if (!clean.includes(id))
                clean.push(id);
        }
        if (clean.length > MAX_PERMISSION_USERS)
            throw new TypeError(`permissions.${key} 最多 ${MAX_PERMISSION_USERS} 条`);
        out[key] = clean;
    }
    return out;
}

/** 工具名对应的权限点；未收录返回 undefined（不受插件权限隔离管） */
export function permissionForTool(toolName) {
    if (typeof toolName !== 'string' || toolName === '')
        return undefined;
    const id = TOOL_TO_PERMISSION.get(toolName);
    return id === undefined ? undefined : PERMISSION_BY_ID.get(id);
}

/** 斜杠命令名对应的权限点；未收录返回 undefined（始终放行） */
export function permissionForCommand(commandName) {
    if (typeof commandName !== 'string' || commandName === '')
        return undefined;
    const id = COMMAND_TO_PERMISSION.get(commandName.replace(/^\//, '').toLowerCase());
    return id === undefined ? undefined : PERMISSION_BY_ID.get(id);
}

/** 拼一条可读的拒绝说明（工具 / 命令共用） */
export function denialMessage(kind, permission, tier, tiers, detail) {
    const allowed = TIER_IDS.filter((id) => Array.isArray(tiers?.[id]) && tiers[id].includes(permission.id)).map(tierLabel);
    const allowedText = allowed.length > 0 ? `需要等级：${allowed.join(' / ')}` : '当前未向任何等级开放';
    const what = kind === 'command' ? `命令「${detail ?? permission.label}」` : `「${permission.label}」`;
    return `⛔ 权限不足：当前等级「${tierLabel(tier)}」不能使用${what}（${allowedText}）。`
        + `可在 DSH 设置 → 插件 → 安全与权限 中调整。`;
}

/**
 * 运行时权限服务：按发送者 OpenID 判定等级，再查该等级预设里有没有这个权限点。
 *
 * getPermissions: () => config.permissions（读实时配置对象，重载后自动生效）
 * getOwnerIds:    () => string[]（配对认领的 owner / 斜杠命令白名单，自动算管理员）
 */
export class PermissionService {
    constructor(options = {}) {
        this.getPermissions = options.getPermissions ?? (() => undefined);
        this.getOwnerIds = options.getOwnerIds ?? (() => []);
    }
    /** 当前生效的归一化配置 */
    snapshot() {
        let raw;
        try {
            raw = this.getPermissions();
        }
        catch {
            raw = undefined;
        }
        return normalizePermissions(raw);
    }
    /** 是否启用隔离（关闭时全部放行） */
    isEnabled() {
        return this.snapshot().enabled;
    }
    /** 判定某发送者的等级（空 senderId 返回 undefined：非 QQ 来源） */
    tierOf(senderId) {
        if (typeof senderId !== 'string' || senderId.trim() === '')
            return undefined;
        const snapshot = this.snapshot();
        const id = senderId.trim();
        if (snapshot.adminUsers.includes(id))
            return 'admin';
        let owners = [];
        try {
            owners = this.getOwnerIds() ?? [];
        }
        catch {
            owners = [];
        }
        if (owners.includes(id))
            return 'admin';
        if (snapshot.trustedUsers.includes(id))
            return 'trusted';
        // v0.12.5：「默认等级」选项已彻底删除，未在名单中的用户固定按「普通」处理
        return 'normal';
    }
    /** 某等级是否有某权限点（无权限 id 视为放行） */
    tierAllows(tier, permissionId) {
        if (!permissionId)
            return true;
        const snapshot = this.snapshot();
        if (!snapshot.enabled)
            return true;
        if (tier === undefined)
            return true;
        return snapshot.tiers[tier]?.includes(permissionId) === true;
    }
    /** 发送者是否有某权限点 */
    allows(senderId, permissionId) {
        return this.tierAllows(this.tierOf(senderId), permissionId);
    }
    /**
     * 校验工具调用。返回 null 表示放行；否则返回 { denied, permission, tier, message }。
     * senderId 为空（桌面、主动推送等）直接放行。
     */
    checkTool(toolName, senderId) {
        const permission = permissionForTool(toolName);
        if (!permission)
            return null;
        const tier = this.tierOf(senderId);
        if (tier === undefined)
            return null;
        const snapshot = this.snapshot();
        if (!snapshot.enabled || snapshot.tiers[tier]?.includes(permission.id))
            return null;
        return {
            denied: true,
            permission,
            tier,
            message: denialMessage('tool', permission, tier, snapshot.tiers, toolName),
        };
    }
    /**
     * 校验斜杠命令（传主名或别名都行）。返回 null 表示放行；否则返回拒绝信息。
     */
    checkCommand(commandName, senderId) {
        const permission = permissionForCommand(commandName);
        if (!permission)
            return null;
        const tier = this.tierOf(senderId);
        if (tier === undefined)
            return null;
        const snapshot = this.snapshot();
        if (!snapshot.enabled || snapshot.tiers[tier]?.includes(permission.id))
            return null;
        return {
            denied: true,
            permission,
            tier,
            message: denialMessage('command', permission, tier, snapshot.tiers, `/${commandName.replace(/^\//, '')}`),
        };
    }
}