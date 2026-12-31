/**
 * 记忆管理设置页 RPC（v0.15.0）：查看 / 编辑 / 删除长期记忆。
 * 方法：memory.list / memory.update / memory.remove；数据与 memory 工具共用 <dir>/memory.json。
 */
import { join } from 'node:path';
import { homedir } from 'node:os';
import { loadStore, saveStore } from '../extras/memory/index.js';
import { randomUUID } from 'node:crypto';
import { rpcOk, rpcFailure } from '../rpc-carrier.js';

const KINDS = ['fact', 'preference', 'event', 'profile', 'group'];

import { resolveBotDataDir } from '../shared/bot-storage.js';

function resolveDir(config) {
    const raw = String(config?.extras?.memory?.dir ?? '').trim();
    if (!raw)
        return resolveBotDataDir('memory', config?.appId);
    if (raw === '~')
        return homedir();
    if (raw.startsWith('~/') || raw.startsWith('~\\'))
        return join(homedir(), raw.slice(2));
    return raw;
}

export function createMemoryRpcHandler(config) {
    // v0.15.2：config 可传函数 (appId) => 该机器人的配置；不传 appId 时沿用主机器人配置
    const cfgOf = typeof config === 'function' ? config : () => config;
    return async (method, payload) => {
        const config = cfgOf(payload?.appId);
        try {
            const dir = resolveDir(config);
            if (method === 'memory.list') {
                const store = loadStore(dir);
                const query = String(payload?.query ?? '').trim().toLowerCase();
                const kindFilter = KINDS.includes(String(payload?.kind ?? '')) ? String(payload.kind) : '';
                const scopeFilter = String(payload?.scope ?? '').trim().toLowerCase();
                const all = store.items;
                const items = all
                    .filter((it) => !query || [it.content, it.subject, ...(it.tags || [])].join(' ').toLowerCase().includes(query))
                    .filter((it) => !kindFilter || (it.kind || 'fact') === kindFilter)
                    .filter((it) => !scopeFilter || String(it.scope || '').toLowerCase().includes(scopeFilter))
                    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
                    .slice(0, 500)
                    .map((it) => ({
                        id: it.id,
                        content: it.content || '',
                        subject: it.subject || '',
                        kind: it.kind || 'fact',
                        tags: Array.isArray(it.tags) ? it.tags : [],
                        importance: it.importance ?? 3,
                        scope: it.scope || '',
                        hits: it.hits || 0,
                        createdAt: it.createdAt || '',
                        updatedAt: it.updatedAt || '',
                    }));
                const stats = { byKind: {}, byScope: { group: 0, c2c: 0, global: 0 } };
                for (const it of all) {
                    const k = it.kind || 'fact';
                    stats.byKind[k] = (stats.byKind[k] || 0) + 1;
                    const sc = String(it.scope || '');
                    if (sc.startsWith('group:')) stats.byScope.group += 1;
                    else if (sc.startsWith('c2c:')) stats.byScope.c2c += 1;
                    else stats.byScope.global += 1;
                }
                return rpcOk({ items, count: all.length, filtered: items.length, stats, dir });
            }
            if (method === 'memory.export') {
                const store = loadStore(dir);
                const exportedAt = new Date().toISOString();
                const json = JSON.stringify({ version: 1, exportedAt, items: store.items }, null, 2);
                const kindLabel = { fact: '事实', preference: '偏好', event: '事件', profile: '人物', group: '群聊' };
                const groups = new Map();
                for (const it of store.items) {
                    const k = it.kind || 'fact';
                    if (!groups.has(k)) groups.set(k, []);
                    groups.get(k).push(it);
                }
                const lines = [`# QQBot Ultra 长期记忆导出`, '', `> 导出时间：${exportedAt} · 共 ${store.items.length} 条`, ''];
                for (const [k, arr] of groups) {
                    lines.push(`## ${kindLabel[k] || k}（${arr.length} 条）`, '');
                    for (const it of arr) {
                        const meta = [it.subject ? `主题：${it.subject}` : '', it.scope ? `范围：${it.scope}` : '', `★${it.importance ?? 3}`, it.tags?.length ? `标签：${it.tags.join(' / ')}` : ''].filter(Boolean).join('｜');
                        lines.push(`- ${String(it.content || '').replace(/\n/g, ' ')}${meta ? `（${meta}）` : ''}`);
                    }
                    lines.push('');
                }
                return rpcOk({ json, markdown: lines.join('\n'), count: store.items.length, exportedAt });
            }
            if (method === 'memory.import') {
                let parsed = payload?.data;
                if (typeof parsed === 'string') {
                    try { parsed = JSON.parse(parsed); }
                    catch { return rpcFailure('qqbot/bad-request', '导入内容不是合法的 JSON'); }
                }
                const list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.items) ? parsed.items : null);
                if (!list) return rpcFailure('qqbot/bad-request', '导入 JSON 需要是记忆数组或 { items: [...] }');
                const store = loadStore(dir);
                const maxItems = Math.max(50, Math.min(20000, Number(config?.extras?.memory?.maxItems ?? 2000) || 2000));
                const keyOf = (it) => `${String(it.scope || '').trim().toLowerCase()}::${String(it.content || '').trim().toLowerCase()}`;
                const seen = new Set(store.items.map(keyOf));
                let added = 0, skipped = 0, invalid = 0;
                for (const raw of list) {
                    if (!raw || typeof raw !== 'object') { invalid += 1; continue; }
                    const content = String(raw.content ?? '').trim().slice(0, 1000);
                    if (!content) { invalid += 1; continue; }
                    const item = {
                        id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `mem-${randomUUID().slice(0, 10)}`,
                        content,
                        subject: String(raw.subject ?? '').trim().slice(0, 120),
                        kind: KINDS.includes(String(raw.kind)) ? String(raw.kind) : 'fact',
                        tags: Array.isArray(raw.tags) ? [...new Set(raw.tags.map((t) => String(t).trim()).filter(Boolean))].slice(0, 20) : [],
                        importance: Math.max(1, Math.min(5, Math.round(Number(raw.importance ?? 3) || 3))),
                        scope: String(raw.scope ?? '').trim().slice(0, 120),
                        hits: Number(raw.hits) || 0,
                        createdAt: String(raw.createdAt ?? '') || new Date().toISOString(),
                        updatedAt: String(raw.updatedAt ?? '') || new Date().toISOString(),
                    };
                    const k = keyOf(item);
                    if (seen.has(k) || store.items.some((x) => x.id === item.id)) { skipped += 1; continue; }
                    if (store.items.length >= maxItems) { skipped += 1; continue; }
                    store.items.push(item);
                    seen.add(k);
                    added += 1;
                }
                saveStore(dir, store);
                return rpcOk({ added, skipped, invalid, total: store.items.length });
            }
            if (method === 'memory.update') {
                const id = String(payload?.id ?? '').trim();
                if (!id) return rpcFailure('qqbot/bad-request', '缺少记忆 id');
                const store = loadStore(dir);
                const item = store.items.find((it) => it.id === id);
                if (!item) return rpcFailure('qqbot/memory-error', `没有找到记忆 ${id}`);
                if (typeof payload.content === 'string') {
                    const content = payload.content.trim();
                    if (!content) return rpcFailure('qqbot/bad-request', '记忆内容不能为空');
                    if (content.length > 1000) return rpcFailure('qqbot/bad-request', '记忆内容超过 1000 字');
                    item.content = content;
                }
                if (typeof payload.subject === 'string') item.subject = payload.subject.trim();
                if (typeof payload.kind === 'string' && KINDS.includes(payload.kind)) item.kind = payload.kind;
                if (Array.isArray(payload.tags)) item.tags = [...new Set(payload.tags.map((t) => String(t).trim()).filter(Boolean))];
                if (payload.importance !== undefined && Number.isFinite(Number(payload.importance))) item.importance = Math.max(1, Math.min(5, Math.round(Number(payload.importance))));
                item.updatedAt = new Date().toISOString();
                saveStore(dir, store);
                return rpcOk({ item });
            }
            if (method === 'memory.remove') {
                const id = String(payload?.id ?? '').trim();
                if (!id) return rpcFailure('qqbot/bad-request', '缺少记忆 id');
                const store = loadStore(dir);
                const pos = store.items.findIndex((it) => it.id === id);
                if (pos < 0) return rpcFailure('qqbot/memory-error', `没有找到记忆 ${id}`);
                store.items.splice(pos, 1);
                saveStore(dir, store);
                return rpcOk({ removed: id, count: store.items.length });
            }
            return rpcFailure('qqbot/unknown-method', `未知的方法：${String(method)}`);
        }
        catch (err) {
            return rpcFailure('qqbot/memory-error', err instanceof Error ? err.message : String(err));
        }
    };
}