/**
 * 分条发送 + 拟人节奏（v0.15.0）。
 *
 * 把一条较长的 assistant 回复按空行段落（或句末标点）拆成最多 maxParts 条短消息，
 * OutboundRouter / sender 逐条发送并在条间加随机停顿（splitDelayMs ± 30%），像真人连发几条。
 * 含代码块、很短、或只有一段的文字保持原样一条发出。
 */
export function splitReplyParts(text, maxParts = 3, minLen = 60) {
    const t = String(text ?? '');
    if (!t.trim())
        return [t];
    // 含代码块不拆（避免拆坏 markdown / 代码）
    if (/```/.test(t))
        return [t];
    const max = Math.max(1, Math.min(5, Math.round(Number(maxParts) || 3)));
    if (max <= 1 || t.length < minLen)
        return [t];
    let parts = t.split(/\n{2,}/).map((s) => s.trim()).filter(Boolean);
    if (parts.length <= 1) {
        const sentences = t.match(/[^。！？!?\n]+[。！？!?]+|[^。！？!?\n]+$/g)?.map((s) => s.trim()).filter(Boolean) ?? [];
        if (sentences.length < 2)
            return [t];
        const target = Math.ceil(t.length / max);
        parts = [];
        let cur = '';
        for (const s of sentences) {
            if (cur && cur.length + s.length > target && parts.length < max - 1) {
                parts.push(cur);
                cur = s;
            }
            else {
                cur += s;
            }
        }
        if (cur)
            parts.push(cur);
    }
    else if (parts.length > max) {
        const head = parts.slice(0, max - 1);
        const tail = parts.slice(max - 1).join('\n\n');
        parts = [...head, tail];
    }
    return parts.length > 1 ? parts : [t];
}

/** 条间停顿：base 上下浮动 30%，至少 150ms */
export function splitDelayMs(base) {
    const n = Number(base);
    if (!Number.isFinite(n) || n <= 0)
        return 0;
    const jitter = 0.7 + Math.random() * 0.6;
    return Math.max(150, Math.round(n * jitter));
}