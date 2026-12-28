/**
 * 群/用户级人设与称呼（v0.16.0，功能13）。纯 Node、无宿主依赖。
 *
 * 配置 extras.persona：
 *   { enabled, defaultName, defaultTone, groups: 'groupOpenid=称呼|语气; groupOpenid2=...', users: 'openid=称呼|语气; ...' }
 * 运行时 AI 可用工具 qqbot_persona 为当前会话覆盖称呼/语气，保存在 <dir>/personas.json（每个机器人独立目录）。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function resolvePersonaSettings(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    return {
        enabled: r.enabled === true,
        defaultName: String(r.defaultName ?? '').trim(),
        defaultTone: String(r.defaultTone ?? '').trim(),
        groups: String(r.groups ?? ''),
        users: String(r.users ?? ''),
    };
}

/** "id=称呼|语气; id2=..." → Map(id → {name,tone}) */
export function parsePersonaMap(raw) {
    const map = new Map();
    for (const chunk of String(raw ?? '').split(/[;\n；]+/)) {
        const item = chunk.trim();
        if (!item) continue;
        const eq = item.indexOf('=');
        if (eq <= 0) continue;
        const id = item.slice(0, eq).trim();
        const [name = '', tone = ''] = item.slice(eq + 1).split('|').map((s) => s.trim());
        if (id) map.set(id, { name, tone });
    }
    return map;
}

export class PersonaStore {
    constructor(options = {}) {
        this.dir = options.dir || '';
        this.settings = resolvePersonaSettings(options.config);
        this.groups = parsePersonaMap(this.settings.groups);
        this.users = parsePersonaMap(this.settings.users);
        this.runtime = {};
        this.load();
    }

    file() { return join(this.dir, 'personas.json'); }

    load() {
        try {
            if (!this.dir || !existsSync(this.file())) return;
            const parsed = JSON.parse(readFileSync(this.file(), 'utf8'));
            if (parsed && typeof parsed.profiles === 'object') this.runtime = parsed.profiles;
        } catch { /* 损坏忽略 */ }
    }

    save() {
        if (!this.dir) return;
        try {
            mkdirSync(this.dir, { recursive: true });
            writeFileSync(this.file(), JSON.stringify({ version: 1, profiles: this.runtime }, null, 1), 'utf8');
        } catch { /* 写入失败不致命 */ }
    }

    /** 当前会话生效人设（用户级 > 群级 > 默认） */
    resolve({ groupId, senderId } = {}) {
        const out = { name: this.settings.defaultName, tone: this.settings.defaultTone, source: 'default' };
        if (groupId) {
            const rt = this.runtime[`group:${groupId}`] || this.groups.get(String(groupId));
            if (rt) { if (rt.name) out.name = rt.name; if (rt.tone) out.tone = rt.tone; out.source = 'group'; }
        }
        if (senderId) {
            const rt = this.runtime[`user:${senderId}`] || this.users.get(String(senderId));
            if (rt) { if (rt.name) out.name = rt.name; if (rt.tone) out.tone = rt.tone; out.source = 'user'; }
        }
        return out;
    }

    set(scope, peerId, patch = {}) {
        const key = `${scope}:${peerId}`;
        const next = { ...(this.runtime[key] || {}) };
        if (patch.reset === true) delete this.runtime[key];
        else {
            if (typeof patch.name === 'string') next.name = patch.name.trim().slice(0, 40);
            if (typeof patch.tone === 'string') next.tone = patch.tone.trim().slice(0, 200);
            this.runtime[key] = next;
        }
        this.save();
        return this.runtime[key] ?? null;
    }

    /** 供提示词注入的一段文字（无内容返回 ''） */
    promptFor({ groupId, senderId, senderName } = {}) {
        if (!this.settings.enabled) return '';
        const p = this.resolve({ groupId, senderId });
        const parts = [];
        if (p.name) parts.push(`称呼对方为「${p.name}」`);
        if (p.tone) parts.push(`本会话语气：${p.tone}`);
        if (parts.length === 0) return '';
        return `[人设提示] ${parts.join('；')}（来自${p.source === 'user' ? '用户' : p.source === 'group' ? '群' : '默认'}设定${senderName ? `，对方昵称 ${senderName}` : ''}）`;
    }
}