/**
 * 群内发言策略（v0.16.0，功能1）：多机器人同群时防止同时插嘴/刷屏。
 * 纯 Node、无宿主依赖，便于单测。
 *
 * 配置 extras.groupPolicy：
 *   { enabled, mode: 'normal'|'mention-only'|'random'|'primary', chance, cooldownSeconds, mutedGroups: '群openid,群openid' }
 *   - normal        默认：@ 必回，未 @ 时（requireMention=false 才会走到这里）遵守冷却
 *   - mention-only  只有被 @ 才回复（适合同群里的第二台机器人）
 *   - random        未 @ 时按 chance 概率抢答，命中概率后还要过冷却
 *   - primary       主机器人优先：主机器人按 normal 行为，额外机器人只有被 @ 才回
 *   mutedGroups：这些群本机器人完全不说话（@ 也不回）。
 */
export const GROUP_POLICY_MODES = ['normal', 'mention-only', 'random', 'primary'];

export function parseIdList(raw) {
    if (Array.isArray(raw)) return raw.map((x) => String(x).trim()).filter(Boolean);
    return String(raw ?? '').split(/[\s,，;；]+/).map((x) => x.trim()).filter(Boolean);
}

export function resolveGroupPolicy(raw, options = {}) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const mode = GROUP_POLICY_MODES.includes(String(r.mode)) ? String(r.mode) : 'normal';
    return {
        enabled: r.enabled === true,
        mode,
        chance: Math.max(0, Math.min(1, Number(r.chance ?? 0.3) || 0)),
        cooldownSeconds: Math.max(0, Math.min(86400, Number(r.cooldownSeconds ?? 30) || 0)),
        mutedGroups: new Set(parseIdList(r.mutedGroups)),
        isPrimary: options.isPrimary !== false,
    };
}

/** 判断消息是否真的 @ 了本机器人（兼容 SDK 的不同字段形态） */
export function isBotMentioned(message, appId) {
    if (!message || !appId) return false;
    const id = String(appId);
    const content = String(message.content ?? '');
    if (content.includes(`<@!${id}>`) || content.includes(`<@${id}>`)) return true;
    const lists = [message.mentions, message.mention_roles, message.mentions?.users];
    for (const list of lists) {
        if (!Array.isArray(list)) continue;
        for (const m of list) {
            const mid = typeof m === 'string' ? m : (m?.id ?? m?.user_openid ?? m?.member_openid ?? '');
            if (String(mid) === id) return true;
        }
    }
    if (Array.isArray(message.attachments) && message.attachments.some((a) => String(a?.url ?? '').includes(id))) return true;
    return false;
}

export class GroupPolicyGate {
    constructor(policy, options = {}) {
        const resolved = policy && policy.mutedGroups instanceof Set ? policy : resolveGroupPolicy(policy, options);
        this.policy = options.isPrimary === undefined ? resolved : { ...resolved, isPrimary: options.isPrimary !== false };
        this.appId = String(options.appId ?? '');
        this.rng = typeof options.rng === 'function' ? options.rng : Math.random;
        this.lastSpokeAt = new Map();
    }

    /** 返回 { allow, reason, mentioned }；allow=false 时中间件直接 ctx.stop */
    check({ message, now = Date.now() } = {}) {
        const p = this.policy;
        if (!p.enabled) return { allow: true, reason: 'disabled', mentioned: false };
        if (!message || message.kind !== 'group') return { allow: true, reason: 'not-group', mentioned: false };
        const groupId = message.groupOpenid ?? message.group_openid ?? '';
        const mentioned = isBotMentioned(message, this.appId);
        if (p.mutedGroups.has(groupId)) return { allow: false, reason: 'muted-group', mentioned };
        // 冷却只针对“没被 @ 的主动发言”，被 @ 时永远要回
        const inCooldown = () => {
            if (p.cooldownSeconds <= 0) return false;
            const last = this.lastSpokeAt.get(groupId) ?? 0;
            return now - last < p.cooldownSeconds * 1000;
        };
        const allowAndMark = (reason) => {
            this.lastSpokeAt.set(groupId, now);
            return { allow: true, reason, mentioned };
        };
        if (mentioned) return allowAndMark('mentioned');
        if (p.mode === 'mention-only') return { allow: false, reason: 'mention-only', mentioned };
        if (p.mode === 'primary' && !p.isPrimary) return { allow: false, reason: 'primary-only', mentioned };
        if (p.mode === 'random') {
            if (this.rng() > p.chance) return { allow: false, reason: 'chance-miss', mentioned };
            if (inCooldown()) return { allow: false, reason: 'cooldown', mentioned };
            return allowAndMark('random');
        }
        if (inCooldown()) return { allow: false, reason: 'cooldown', mentioned };
        return allowAndMark(p.mode === 'primary' ? 'primary' : 'normal');
    }
}