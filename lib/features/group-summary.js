/** 群聊上下文摘要（v0.16.0，功能2）：按群收集最近消息，抽取要点注入给机器人回想。纯内存、无宿主依赖。 */
export function resolveGroupSummarySettings(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    return {
        enabled: r.enabled === true,
        maxMessages: Math.max(20, Math.min(500, Number(r.maxMessages ?? 120) || 120)),
        inject: r.inject !== false,
    };
}

export class GroupDigest {
    constructor(options = {}) {
        this.maxMessages = Math.max(20, Number(options.maxMessages ?? 120) || 120);
        this.groups = new Map();
    }

    push(key, entry) {
        if (!key || !entry) return;
        const text = String(entry.text ?? '').trim();
        if (!text) return;
        const list = this.groups.get(key) ?? [];
        list.push({
            at: Number(entry.at) || Date.now(),
            senderId: String(entry.senderId ?? ''),
            senderName: String(entry.senderName ?? entry.senderId ?? '群友'),
            text: text.slice(0, 300),
        });
        if (list.length > this.maxMessages) list.splice(0, list.length - this.maxMessages);
        this.groups.set(key, list);
    }

    clear(key) { this.groups.delete(key); }

    /** 抽取式摘要：活跃发言人 + 最近若干条有内容的发言（去掉纯表情/标点） */
    summarize(key, options = {}) {
        const list = this.groups.get(key) ?? [];
        const maxLines = Math.max(2, Math.min(12, Number(options.maxLines ?? 6) || 6));
        if (list.length === 0) return '';
        const now = Number(options.now) || Date.now();
        const recent = list.filter((e) => now - e.at <= 24 * 60 * 60 * 1000);
        const source = recent.length > 0 ? recent : list;
        const speakerCount = new Map();
        for (const e of source) {
            const name = e.senderName || e.senderId || '群友';
            speakerCount.set(name, (speakerCount.get(name) || 0) + 1);
        }
        const topSpeakers = [...speakerCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)
            .map(([name, n]) => `${name}(${n}条)`).join('、');
        const lines = [];
        for (let i = source.length - 1; i >= 0 && lines.length < maxLines; i -= 1) {
            const e = source[i];
            if (!/[\p{L}\p{N}]/u.test(e.text)) continue;
            const who = e.senderName || e.senderId?.slice(0, 6) || '群友';
            lines.push(`${who}：${e.text.length > 70 ? `${e.text.slice(0, 70)}…` : e.text}`);
        }
        lines.reverse();
        return `[群聊摘要] 最近 ${source.length} 条消息｜活跃：${topSpeakers || '无'}\n` + lines.map((l) => `  · ${l}`).join('\n');
    }
}