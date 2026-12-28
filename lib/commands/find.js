/** /find — 在当前会话历史里按关键词搜索（v0.16.0 功能12） */
import { getScopePeer } from "../shared/index.js";
export function findCommand({ manager }) {
    return {
        name: ['find', 'search'],
        category: 'agent',
        scope: 'all',
        description: '搜索当前会话历史（/find 关键词）',
        handler: (cmdCtx) => {
            const { scope, peerId } = getScopePeer(cmdCtx);
            const raw = String(cmdCtx.message.content ?? '').trim();
            const keyword = raw.replace(/^\/[\w-]+\s*/, '').trim();
            if (!keyword) return '用法：/find 关键词（在当前会话历史里搜索）';
            if (typeof manager.searchHistory !== 'function') return '当前版本不支持历史搜索。';
            const rows = manager.searchHistory(scope, peerId, keyword, 8);
            if (rows.length === 0) return `没有在当前会话历史里找到包含「${keyword}」的内容。`;
            return [`🔎 找到 ${rows.length} 条包含「${keyword}」的记录（最近优先）：`, ...rows.map((r) => `- [${r.role || '记录'}] ${r.text}`)].join('\n');
        },
    };
}