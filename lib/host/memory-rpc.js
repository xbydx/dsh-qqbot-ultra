/**
 * 记忆管理设置页 RPC（v0.15.0）：查看 / 编辑 / 删除长期记忆。
 * 方法：memory.list / memory.update / memory.remove；数据与 memory 工具共用 <dir>/memory.json。
 */
import { join } from 'node:path';
import { homedir } from 'node:os';
import { loadStore, saveStore } from '../extras/memory/index.js';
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
                const items = store.items
                    .filter((it) => !query || [it.content, it.subject, ...(it.tags || [])].join(' ').toLowerCase().includes(query))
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
                return rpcOk({ items, count: store.items.length, dir });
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