/** 操作审计日志（v0.16.0，功能8）：每个机器人独立 audit/audit.jsonl，记录配置变更、高危确认、权限拒绝等。纯 Node。 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveBotDataDir } from '../shared/bot-storage.js';

function auditFile(appId, options = {}) {
    const dir = options.dir || resolveBotDataDir('audit', appId);
    return join(dir, 'audit.jsonl');
}

export function appendAudit(appId, entry, options = {}) {
    try {
        const file = auditFile(appId, options);
        mkdirSync(join(file, '..'), { recursive: true });
        const row = { at: new Date().toISOString(), appId: String(appId ?? ''), ...entry };
        appendFileSync(file, JSON.stringify(row) + '\n', 'utf8');
        return true;
    } catch {
        return false;
    }
}

export function readAudit(appId, limit = 50, options = {}) {
    try {
        const file = auditFile(appId, options);
        if (!existsSync(file)) return [];
        const lines = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
        const out = [];
        for (const line of lines.slice(-Math.max(1, limit))) {
            try { out.push(JSON.parse(line)); } catch { /* 跳过坏行 */ }
        }
        return out.reverse();
    } catch {
        return [];
    }
}