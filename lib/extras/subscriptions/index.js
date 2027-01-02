import { createManagedInterval, stopManagedTimer } from '../../process/supervisor.js';
/**
 * 定时订阅播报（v0.16.0，功能3）：天气 / RSS / GitHub Release / 新闻关键词，每天/每周/每小时定点主动推送。
 * 纯 Node（fetch 可注入），存储 <dir>/subscriptions.json（每个机器人独立目录）。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { randomBytes } from 'node:crypto';

export const SUB_KINDS = ['weather', 'rss', 'github', 'news'];
export const SUB_SCHEDULES = ['daily', 'weekly', 'hourly'];

function expandHome(p) {
    const s = String(p ?? '').trim();
    if (s === '~') return homedir();
    if (s.startsWith('~/') || s.startsWith('~\\')) return join(homedir(), s.slice(2));
    return s;
}

export function resolveSubscriptionSettings(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    return {
        enabled: r.enabled !== false,
        dir: resolve(expandHome(r.dir || join(homedir(), '.dsh-qqbot', 'subscriptions'))),
        tickMs: Math.max(30_000, Number(r.tickMs ?? 60_000) || 60_000),
    };
}

function parseTime(text) {
    const m = String(text ?? '').trim().match(/^(\d{1,2})(?::(\d{1,2}))?$/);
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2] ?? 0);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return { hour: h, minute: min };
}

/** 计算下一次触发时间（毫秒） */
export function computeNextRun(item, now = Date.now()) {
    const t = parseTime(item.time ?? '08:00');
    if (!t) return null;
    if (item.schedule === 'hourly') {
        const min = Math.max(0, Math.min(59, Number(item.minute ?? t.minute ?? 0)));
        const d = new Date(now);
        d.setMinutes(min, 0, 0);
        if (d.getTime() <= now) d.setHours(d.getHours() + 1);
        return d.getTime();
    }
    const d = new Date(now);
    d.setHours(t.hour, t.minute, 0, 0);
    if (item.schedule === 'weekly') {
        const wd = Math.max(0, Math.min(6, Number(item.weekday ?? 1)));
        const diff = (wd - d.getDay() + 7) % 7;
        d.setDate(d.getDate() + diff);
        if (d.getTime() <= now) d.setDate(d.getDate() + 7);
        return d.getTime();
    }
    if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    return d.getTime();
}

function firstTag(xml, tag) {
    const m = String(xml).match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
    return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').trim() : '';
}

/** 解析 RSS / Atom 文本，取最新几条标题 */
export function parseFeed(xml, limit = 3) {
    const items = [];
    const blocks = String(xml ?? '').match(/<(item|entry)[\s\S]*?<\/\1>/gi) ?? [];
    for (const block of blocks.slice(0, limit)) {
        const title = firstTag(block, 'title');
        const linkTag = firstTag(block, 'link');
        const linkHref = String(block).match(/<link[^>]*href=["']([^"']+)["']/i)?.[1] ?? '';
        const date = firstTag(block, 'pubDate') || firstTag(block, 'updated') || firstTag(block, 'published');
        if (title) items.push({ title, link: linkTag || linkHref, date });
    }
    return items;
}

export class SubscriptionService {
    constructor(options = {}) {
        this.dir = options.dir;
        this.send = options.send;
        this.logger = options.logger ?? console;
        this.fetch = typeof options.fetch === 'function' ? options.fetch : globalThis.fetch?.bind(globalThis);
        this.now = typeof options.now === 'function' ? options.now : () => Date.now();
        this.items = [];
        this.history = [];
        this.timer = undefined;
        this.ticking = false;
        this.load();
    }

    file() { return join(this.dir, 'subscriptions.json'); }

    load() {
        this.items = [];
        try {
            if (!existsSync(this.file())) return;
            const parsed = JSON.parse(readFileSync(this.file(), 'utf8'));
            if (Array.isArray(parsed?.items)) {
                this.items = parsed.items.filter((it) => it && typeof it.id === 'string' && it.target && SUB_KINDS.includes(it.kind) && Number.isFinite(it.nextRunAt));
            }
        } catch { /* 损坏按空处理 */ }
    }

    save() {
        try {
            mkdirSync(this.dir, { recursive: true });
            const tmp = `${this.file()}.${process.pid}.${Date.now()}.tmp`;
            writeFileSync(tmp, JSON.stringify({ version: 1, items: this.items, history: this.history.slice(-40) }, null, 1), 'utf8');
            renameSync(tmp, this.file());
        } catch (err) {
            this.logger.warn?.(`im-qqbot: 订阅持久化失败: ${err instanceof Error ? err.message : String(err)}`);
        }
    }

    add(input) {
        const kind = String(input?.kind ?? '').trim().toLowerCase();
        if (!SUB_KINDS.includes(kind)) throw new Error(`kind 必须是 ${SUB_KINDS.join(' / ')}`);
        const query = String(input?.query ?? '').trim();
        if (!query) throw new Error('query 不能为空（天气填城市；RSS/新闻填链接或关键词；GitHub 填 owner/repo）');
        if (kind === 'rss' && !/^https?:\/\//i.test(query)) throw new Error('RSS 的 query 必须是 http(s) 链接');
        if (kind === 'github' && !/^[\w.-]+\/[\w.-]+$/.test(query)) throw new Error('GitHub 的 query 格式应为 owner/repo');
        const schedule = SUB_SCHEDULES.includes(String(input?.schedule)) ? String(input.schedule) : 'daily';
        const time = String(input?.time ?? '08:00').trim();
        if (!parseTime(time)) throw new Error('time 格式应为 HH:MM，例如 08:00');
        const weekday = Math.max(0, Math.min(6, Number(input?.weekday ?? 1) || 0));
        const target = input?.target;
        if (!target || (target.scope !== 'group' && target.scope !== 'c2c') || typeof target.targetId !== 'string' || !target.targetId)
            throw new Error('缺少推送目标（只能在 QQ 会话里创建订阅）');
        const base = { kind, query, schedule, time, weekday, target: { scope: target.scope, targetId: target.targetId }, createdBy: String(input?.createdBy ?? ''), createdAt: this.now(), paused: false };
        const item = { id: `s${this.now().toString(36)}${randomBytes(2).toString('hex')}`, ...base, nextRunAt: computeNextRun(base, this.now()) };
        this.items.push(item);
        this.save();
        return item;
    }

    list(target) {
        const rows = target ? this.items.filter((it) => it.target.scope === target.scope && it.target.targetId === target.targetId) : this.items.slice();
        return rows.sort((a, b) => a.nextRunAt - b.nextRunAt);
    }

    remove(id, target) {
        const idx = this.items.findIndex((it) => it.id === id && (!target || (it.target.scope === target.scope && it.target.targetId === target.targetId)));
        if (idx < 0) return false;
        this.items.splice(idx, 1);
        this.save();
        return true;
    }

    setPaused(id, paused, target) {
        const it = this.items.find((x) => x.id === id && (!target || (x.target.scope === target.scope && x.target.targetId === target.targetId)));
        if (!it) return false;
        it.paused = Boolean(paused);
        this.save();
        return true;
    }

    recordHistory(item, status, error, startedAt, trigger = 'schedule') {
        this.history = Array.isArray(this.history) ? this.history : [];
        this.history.push({ at: Date.now(), id: item.id, kind: 'subscription', status, error: error ? String(error).slice(0, 300) : '', durationMs: Math.max(0, Date.now() - startedAt), text: `${item.kind} · ${item.query}`.slice(0, 120), trigger });
        if (this.history.length > 40) this.history.splice(0, this.history.length - 40);
    }
    recentHistory(limit = 10) { return (this.history ?? []).slice(-Math.max(1, limit)).reverse(); }
    async runNow(id) {
        const item = this.items.find((x) => x.id === id);
        if (!item) return { ok: false, error: '订阅不存在' };
        const started = Date.now();
        try {
            const message = await this.buildMessage(item);
            await this.send(item.target, message);
            item.lastRunAt = started;
            delete item.lastError;
            this.recordHistory(item, 'ok', '', started, 'manual');
            this.save();
            return { ok: true, id: item.id };
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            item.lastError = msg;
            item.failCount = (item.failCount || 0) + 1;
            this.recordHistory(item, 'error', msg, started, 'manual');
            this.save();
            return { ok: false, error: msg };
        }
    }

    async fetchText(url, headers = {}) {
        if (!this.fetch) throw new Error('当前运行环境没有 fetch');
        const res = await this.fetch(url, { headers: { 'user-agent': 'dsh-qqbot-ultra/0.16', ...headers }, signal: AbortSignal.timeout(20_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.text();
    }

    async buildMessage(item) {
        switch (item.kind) {
            case 'weather': {
                const text = await this.fetchText(`https://wttr.in/${encodeURIComponent(item.query)}?format=3&lang=zh`);
                return `🌤️ 天气播报 · ${item.query}\n${text.trim().slice(0, 500)}`;
            }
            case 'rss': {
                const xml = await this.fetchText(item.query);
                const rows = parseFeed(xml, 5);
                if (rows.length === 0) return `📰 订阅更新 · ${item.query}\n（暂时没有解析到新条目）`;
                return `📰 订阅更新 · ${item.query}\n` + rows.map((r, i) => `${i + 1}. ${r.title}${r.link ? `\n   ${r.link}` : ''}`).join('\n');
            }
            case 'github': {
                const [owner, repo] = item.query.split('/');
                const text = await this.fetchText(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`, { accept: 'application/vnd.github+json' });
                const rel = JSON.parse(text);
                const body = String(rel.body ?? '').replace(/\r/g, '').trim().slice(0, 400);
                return `🚀 GitHub 新版本 · ${item.query}\n${rel.name || rel.tag_name || 'release'}（${String(rel.published_at ?? '').slice(0, 10)}）\n${body}${rel.html_url ? `\n${rel.html_url}` : ''}`;
            }
            case 'news': {
                const url = `https://news.google.com/rss/search?q=${encodeURIComponent(item.query)}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`;
                const xml = await this.fetchText(url);
                const rows = parseFeed(xml, 5);
                if (rows.length === 0) return `📰 新闻播报 · ${item.query}\n（暂时没有搜到相关新闻）`;
                return `📰 新闻播报 · ${item.query}\n` + rows.map((r, i) => `${i + 1}. ${r.title}`).join('\n');
            }
            default:
                throw new Error(`未知订阅类型：${item.kind}`);
        }
    }

    async tick() {
        if (this.ticking) return 0;
        this.ticking = true;
        let sent = 0;
        try {
            const now = this.now();
            const due = this.items.filter((it) => !it.paused && !it.firing && it.nextRunAt <= now);
            for (const item of due) {
                item.firing = true;
                const startedAt = now;
                try {
                    const message = await this.buildMessage(item);
                    await this.send(item.target, message);
                    this.recordHistory(item, 'ok', '', startedAt, 'schedule');
                    sent += 1;
                    item.lastRunAt = now;
                    item.nextRunAt = computeNextRun(item, now + 1000);
                    delete item.firing;
                    delete item.lastError;
                } catch (err) {
                    item.firing = false;
                    item.failCount = (item.failCount || 0) + 1;
                    item.nextRunAt = now + 10 * 60_000;
                    item.lastError = err instanceof Error ? err.message : String(err);
                    this.recordHistory(item, 'error', item.lastError, startedAt, 'schedule');
                    this.logger.warn?.(`im-qqbot: 订阅推送失败，10 分钟后重试：${item.lastError}`);
                }
            }
            if (due.length > 0) this.save();
            return sent;
        } finally {
            this.ticking = false;
        }
    }

    start(tickMs) {
        if (this.timer) return;
        this.timer = createManagedInterval('tasks', () => { void this.tick(); }, tickMs, { label: 'subscriptions' });
    }

    stop() {
        if (this.timer) { stopManagedTimer(this.timer); this.timer = undefined; }
    }
}

const OUT = {
    schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
    render: (_args, value) => [{ type: 'text', text: value.text }],
};

function currentTarget(agent, manager, targets) {
    const agentId = agent?.id;
    let fromTurn;
    if (targets !== undefined && typeof agentId === 'string' && agentId !== '') fromTurn = targets.targetFor(agentId);
    return fromTurn ?? manager?.findByAgent?.(agent)?.replyTarget;
}

const fmtTime = (ms) => new Date(ms).toLocaleString('zh-CN', { hour12: false });
const KIND_LABEL = { weather: '天气', rss: 'RSS订阅', github: 'GitHub Release', news: '新闻' };
const SCHED_LABEL = { daily: '每天', weekly: '每周', hourly: '每小时' };

export function registerSubscriptionTools(ctx, service, manager, logger, targets, suffix) {
    const nameOf = (base) => (suffix ? `${base}_${suffix}` : base);
    try {
        ctx.inject(['tools'], (scopedCtx) => {
            const tools = scopedCtx.get('tools');
            if (!tools?.register) { logger.warn('im-qqbot: tools 服务不可用，订阅工具未注册'); return; }
            tools.register({
                name: nameOf('subscribe_add'),
                description: 'Create a scheduled subscription that pushes updates to THIS QQ conversation: weather (query=city, e.g. "连云港"), rss (query=http(s) feed URL), github (query=owner/repo, latest release), news (query=keywords, Google News RSS). schedule: daily (default) | weekly | hourly; time: "HH:MM" in 24h local time (for hourly it is the minute offset via minute field, default 0); weekday: 0=Sunday..6=Saturday for weekly.',
                parameters: {
                    type: 'object',
                    properties: {
                        kind: { type: 'string', enum: SUB_KINDS },
                        query: { type: 'string', description: '城市名 / RSS 链接 / owner/repo / 新闻关键词' },
                        schedule: { type: 'string', enum: SUB_SCHEDULES },
                        time: { type: 'string', description: 'HH:MM，如 08:00' },
                        minute: { type: 'number', description: 'hourly 时的分钟数 0-59' },
                        weekday: { type: 'number', description: 'weekly 时 0=周日 … 6=周六' },
                    },
                    required: ['kind', 'query'],
                    additionalProperties: false,
                },
                output: OUT,
                async execute(args, exec) {
                    const target = currentTarget(exec?.agent, manager, targets);
                    if (!target?.targetId) throw new Error('subscribe_add: 无法确定当前 QQ 会话，请在 QQ 对话里使用');
                    const item = service.add({ ...args, target: { scope: target.scope, targetId: target.targetId }, createdBy: exec?.agent?.id ?? '' });
                    return { text: `已创建订阅（${item.id}）：${KIND_LABEL[item.kind]} · ${item.query} · ${SCHED_LABEL[item.schedule]} ${item.time}，下次推送 ${fmtTime(item.nextRunAt)}` };
                },
            });
            tools.register({
                name: nameOf('subscribe_list'),
                description: 'List scheduled subscriptions of THIS QQ conversation.',
                parameters: { type: 'object', properties: {}, additionalProperties: false },
                output: OUT,
                async execute(_args, exec) {
                    const target = currentTarget(exec?.agent, manager, targets);
                    if (!target) throw new Error('subscribe_list: 无法确定当前 QQ 会话');
                    const rows = service.list({ scope: target.scope, targetId: target.targetId });
                    if (rows.length === 0) return { text: '当前会话没有定时订阅。' };
                    return { text: `当前会话有订阅 ${rows.length} 条：\n` + rows.map((it) => `- ${it.id}｜${KIND_LABEL[it.kind] || it.kind}｜${it.query}｜${SCHED_LABEL[it.schedule]} ${it.time}｜下次 ${fmtTime(it.nextRunAt)}${it.paused ? '｜已暂停' : ''}`).join('\n') };
                },
            });
            tools.register({
                name: nameOf('subscribe_remove'),
                description: 'Remove a scheduled subscription of THIS QQ conversation by id.',
                parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
                output: OUT,
                async execute(args, exec) {
                    const target = currentTarget(exec?.agent, manager, targets);
                    if (!target) throw new Error('subscribe_remove: 无法确定当前 QQ 会话');
                    const ok = service.remove(String(args.id ?? '').trim(), { scope: target.scope, targetId: target.targetId });
                    if (!ok) throw new Error(`subscribe_remove: 当前会话没有订阅「${args.id}」`);
                    return { text: `已取消订阅：${args.id}` };
                },
            });
            logger.info(`im-qqbot: 定时订阅工具已注册（${nameOf('subscribe_add')} / subscribe_list / subscribe_remove）`);
        });
    } catch (err) {
        logger.warn(`im-qqbot: 订阅工具注册失败: ${err instanceof Error ? err.message : String(err)}`);
    }
}