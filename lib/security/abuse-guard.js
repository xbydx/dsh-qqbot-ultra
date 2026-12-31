/** 限流与防刷（v0.16.0，功能7）：每用户每分钟上限 + 新陌生人首条延迟 + 黑名单静默。纯 Node、无宿主依赖。 */
export function parseList(raw) {
    if (Array.isArray(raw)) return raw.map((x) => String(x).trim()).filter(Boolean);
    return String(raw ?? '').split(/[\s,，;；]+/).map((x) => x.trim()).filter(Boolean);
}

export function resolveSecuritySettings(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    return {
        enabled: r.enabled !== false,
        maxPerMinute: Math.max(0, Math.min(600, Number(r.maxPerMinute ?? 0) || 0)),
        strangerCooldownSec: Math.max(0, Math.min(3600, Number(r.strangerCooldownSec ?? 0) || 0)),
        blacklist: parseList(r.blacklist),
        blockedWords: parseList(r.blockedWords),
        blockedReply: r.blockedReply !== false,
        highRiskConfirm: r.highRiskConfirm === true,
        approvalPrivateToSuperAdmin: r.approvalPrivateToSuperAdmin === true,
        confirmTools: parseList(r.confirmTools),
        auditLog: r.auditLog !== false,
    };
}

export class AbuseGuard {
    constructor(settings, options = {}) {
        this.settings = settings && Array.isArray(settings.blacklist) && Array.isArray(settings.blockedWords)
            ? settings
            : (() => {
                const s = settings || {};
                const toArr = (v) => (v instanceof Set ? [...v] : Array.isArray(v) ? v : parseList(v));
                return { ...s, blacklist: toArr(s.blacklist), blockedWords: toArr(s.blockedWords) };
            })();
        this.now = typeof options.now === 'function' ? options.now : () => Date.now();
        this.seen = new Set();
        this.windows = new Map(); // senderId -> [timestamps]
        this.lastBlockedNotify = new Map();
    }

    markSeen(senderId) { if (senderId) this.seen.add(senderId); }

    /** 返回 { action: 'allow'|'drop'|'delay', reason?, delayMs? } */
    check({ senderId, text = '' } = {}) {
        const s = this.settings;
        if (!s || s.enabled === false) return { action: 'allow' };
        const id = String(senderId ?? '');
        if (id && s.blacklist.includes(id)) return { action: 'drop', reason: 'blacklist' };
        const words = s.blockedWords || [];
        if (words.length > 0) {
            const lower = String(text).toLowerCase();
            const hit = words.find((w) => w && lower.includes(w.toLowerCase()));
            if (hit) return { action: 'drop', reason: 'blocked-word', word: hit, notify: s.blockedReply !== false };
        }
        const now = this.now();
        if (s.maxPerMinute > 0 && id) {
            const list = (this.windows.get(id) || []).filter((t) => now - t < 60_000);
            if (list.length >= s.maxPerMinute) {
                this.windows.set(id, list);
                return { action: 'drop', reason: 'rate-limit' };
            }
            list.push(now);
            this.windows.set(id, list);
        }
        if (s.strangerCooldownSec > 0 && id && !this.seen.has(id)) {
            this.seen.add(id);
            return { action: 'delay', reason: 'new-stranger', delayMs: s.strangerCooldownSec * 1000 };
        }
        return { action: 'allow' };
    }
}