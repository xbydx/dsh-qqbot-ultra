/**
 * 最近消息登记表（v0.14.0）——为「引用指定消息 + @ 指定人 + 逐条回复」提供目标解析。
 *
 * 入站消息（含群历史缓冲里未触发机器人的消息）在这里按会话登记：
 *   { messageId, senderId, senderName, text, at }
 * 出站自动 @/引用、以及给 AI 的 qqbot_reply 工具都按这里查：
 *   - findByMessageId：按消息 ID（支持前缀）找被引用的消息；
 *   - findBySender：按昵称或 openid（支持前缀/包含）找某人最近一条消息；
 *   - latest：当前会话最近一条消息；
 *   - findSenderOf：按消息 ID 找出这条消息是谁发的（自动 @ 用）。
 *
 * 纯内存 + 懒过期，不依赖宿主与 SDK，便于单测。
 */
const DEFAULT_MAX_PER_PEER = 80;
const DEFAULT_TTL_MS = 60 * 60 * 1000; // 1 小时
const MAX_PEERS = 500;

/** 去掉 @ 标记、合并空白、忽略大小写，用于比较「工具发的文本」与「正文文本」是否重复 */
export function normalizeReplyText(text) {
    return String(text ?? '')
        .replace(/<@!?[^>]+>/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

function cleanStr(value, max = 2000) {
    if (typeof value !== 'string')
        return '';
    return value.trim().slice(0, max);
}

export class MessageRegistry {
    constructor(options = {}) {
        this.maxPerPeer = Number.isFinite(options.maxPerPeer) ? options.maxPerPeer : DEFAULT_MAX_PER_PEER;
        this.ttlMs = Number.isFinite(options.ttlMs) ? options.ttlMs : DEFAULT_TTL_MS;
        this.now = typeof options.now === 'function' ? options.now : () => Date.now();
        /** @type {Map<string, Array<{messageId:string,senderId:string,senderName:string,text:string,at:number}>>} */
        this.peers = new Map();
    }

    key(scope, peerId) {
        return `${scope}:${peerId}`;
    }

    record(scope, peerId, entry) {
        if ((scope !== 'group' && scope !== 'c2c') || typeof peerId !== 'string' || !peerId)
            return false;
        if (!entry || typeof entry !== 'object')
            return false;
        const messageId = cleanStr(entry.messageId, 256);
        const senderId = cleanStr(entry.senderId, 256);
        if (!messageId && !senderId)
            return false;
        const at = Number.isFinite(entry.at) ? entry.at : this.now();
        const item = {
            messageId,
            senderId,
            senderName: cleanStr(entry.senderName, 120),
            text: cleanStr(entry.text, 2000),
            at,
        };
        const key = this.key(scope, peerId);
        let list = this.peers.get(key);
        if (list === undefined) {
            list = [];
            this.peers.set(key, list);
            if (this.peers.size > MAX_PEERS) {
                const oldest = this.peers.keys().next().value;
                if (oldest !== undefined)
                    this.peers.delete(oldest);
            }
        }
        // 同一条消息（同一个 messageId）重复登记时只保留最新一次
        if (messageId) {
            const idx = list.findIndex((it) => it.messageId === messageId);
            if (idx >= 0)
                list.splice(idx, 1);
        }
        list.push(item);
        if (list.length > this.maxPerPeer)
            list.splice(0, list.length - this.maxPerPeer);
        return true;
    }

    /** 批量登记群历史缓冲条目（未触发机器人的消息也能被引用/@） */
    recordHistory(scope, peerId, history) {
        if (!Array.isArray(history))
            return 0;
        let count = 0;
        for (const h of history) {
            if (!h || typeof h !== 'object')
                continue;
            if (this.record(scope, peerId, {
                messageId: h.messageId,
                senderId: h.senderId,
                senderName: h.senderName,
                text: h.content,
                at: h.timestamp,
            }))
                count += 1;
        }
        return count;
    }

    /** 未过期条目（旧→新） */
    list(scope, peerId) {
        const key = this.key(scope, peerId);
        const list = this.peers.get(key);
        if (!list || list.length === 0)
            return [];
        const now = this.now();
        const fresh = list.filter((it) => now - it.at < this.ttlMs && it.at <= now + 5 * 60 * 1000);
        if (fresh.length !== list.length)
            this.peers.set(key, fresh);
        return [...fresh];
    }

    latest(scope, peerId) {
        const list = this.list(scope, peerId);
        return list.length > 0 ? list[list.length - 1] : undefined;
    }

    /** 按消息 ID（精确优先，其次唯一前缀，再次后缀匹配）查找 */
    findByMessageId(scope, peerId, id) {
        const needle = cleanStr(id, 256);
        if (!needle)
            return undefined;
        const list = this.list(scope, peerId);
        for (let i = list.length - 1; i >= 0; i -= 1) {
            if (list[i].messageId === needle)
                return list[i];
        }
        const lower = needle.toLowerCase();
        const matches = list.filter((it) => it.messageId && (it.messageId.toLowerCase().startsWith(lower) || it.messageId.toLowerCase().endsWith(lower) || it.messageId.toLowerCase().includes(lower)));
        return matches.length > 0 ? matches[matches.length - 1] : undefined;
    }

    /** 按昵称或 openid 查找某人最近一条消息（精确 → 前缀 → 包含，不区分大小写） */
    findBySender(scope, peerId, who) {
        const needle = cleanStr(who, 256);
        if (!needle)
            return undefined;
        const list = this.list(scope, peerId);
        const lower = needle.toLowerCase();
        const exact = list.filter((it) => it.senderId === needle || (it.senderName && it.senderName.toLowerCase() === lower));
        if (exact.length > 0)
            return exact[exact.length - 1];
        const prefix = list.filter((it) => it.senderId.toLowerCase().startsWith(lower) || (it.senderName && it.senderName.toLowerCase().startsWith(lower)));
        if (prefix.length > 0)
            return prefix[prefix.length - 1];
        const contain = list.filter((it) => it.senderId.toLowerCase().includes(lower) || (it.senderName && it.senderName.toLowerCase().includes(lower)));
        return contain.length > 0 ? contain[contain.length - 1] : undefined;
    }

    /** 当前会话里最近发过言的成员（去重，新→旧），给报错提示与工具说明用 */
    senders(scope, peerId, limit = 8) {
        const list = this.list(scope, peerId);
        const seen = new Set();
        const out = [];
        for (let i = list.length - 1; i >= 0 && out.length < limit; i -= 1) {
            const it = list[i];
            if (!it.senderId || seen.has(it.senderId))
                continue;
            seen.add(it.senderId);
            out.push({ senderId: it.senderId, senderName: it.senderName });
        }
        return out;
    }

    /** 清空（测试/解绑时用） */
    clear() {
        this.peers.clear();
    }
}

/**
 * 本轮已通过 qqbot_reply 发过哪些文本（v0.14.0）。
 * 出站路由发现 assistant 正文和工具已发文本完全一致时不再重复发一遍。
 */
export class ReplyLedger {
    constructor() {
        /** @type {Map<string, Set<string>>} */
        this.sent = new Map();
    }

    record(sessionId, text) {
        if (typeof sessionId !== 'string' || !sessionId)
            return;
        const norm = normalizeReplyText(text);
        if (!norm)
            return;
        let set = this.sent.get(sessionId);
        if (set === undefined) {
            set = new Set();
            this.sent.set(sessionId, set);
            if (this.sent.size > 500) {
                const oldest = this.sent.keys().next().value;
                if (oldest !== undefined)
                    this.sent.delete(oldest);
            }
        }
        set.add(norm);
    }

    isDuplicate(sessionId, text) {
        const set = this.sent.get(sessionId);
        if (set === undefined || set.size === 0)
            return false;
        const norm = normalizeReplyText(text);
        if (!norm)
            return false;
        if (set.has(norm))
            return true;
        // 正文是工具已发文本的拼接（每段之间只差空白/标点）也算重复
        let rest = norm;
        for (const t of set) {
            if (t.length >= 2 && rest.includes(t))
                rest = rest.split(t).join(' ');
        }
        return rest.length > 0 && rest.replace(/[\s\p{P}\p{S}]+/gu, '') === '';
    }

    clear(sessionId) {
        this.sent.delete(sessionId);
    }
}