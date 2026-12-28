/** 长文本智能分段为多条语音（v0.16.0，功能5）。纯函数、无依赖。 */
export function splitTextForVoice(text, maxChars = 120, maxSegments = 8) {
    const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const limit = Math.max(10, Number(maxChars) || 120);
    const cap = Math.max(1, Math.min(20, Number(maxSegments) || 8));
    // 按句末标点切句，保留标点
    const sentences = clean.match(/[^。！？!?；;…\n]+[。！？!?；;…]*|[。！？!?；;…]+/g) ?? [clean];
    const segments = [];
    let cur = '';
    const push = () => {
        const s = cur.trim();
        if (s) segments.push(s);
        cur = '';
    };
    for (const raw of sentences) {
        let s = raw.trim();
        if (!s) continue;
        // 单句超长：按逗号/顿号拆，仍超长则硬切
        while ([...s].length > limit) {
            if (cur) push();
            const chars = [...s];
            let cut = limit;
            const head = chars.slice(0, limit);
            for (let i = limit - 1; i > Math.floor(limit / 2); i -= 1) {
                if (/[，,、：:]/.test(head[i])) { cut = i + 1; break; }
            }
            segments.push(chars.slice(0, cut).join('').trim());
            s = chars.slice(cut).join('').trim();
        }
        if (!s) continue;
        if ([...cur].length + [...s].length > limit) push();
        cur += s;
    }
    push();
    return segments.slice(0, cap);
}