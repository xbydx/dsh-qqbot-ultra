import { createManagedInterval, stopManagedTimer } from '../../process/supervisor.js';
/**
 * 定时提醒（v0.15.0）：AI 调 reminder_add 建提醒，到点由 ReminderService 主动发消息。
 * 纯 Node、无宿主依赖，便于单测。存储：<dir>/reminders.json（每个机器人独立目录）。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { randomBytes } from 'node:crypto';

const REPEATS = ['none', 'daily', 'weekly'];
const DAY_MS = 24 * 60 * 60 * 1000;

function expandHome(p) {
    const s = String(p ?? '').trim();
    if (s === '~')
        return homedir();
    if (s.startsWith('~/') || s.startsWith('~\\'))
        return join(homedir(), s.slice(2));
    return s;
}

export function resolveReminderSettings(config) {
    const raw = config && typeof config === 'object' ? config : {};
    return {
        enabled: raw.enabled !== false,
        dir: resolve(expandHome(raw.dir || join(homedir(), '.dsh-qqbot', 'reminders'))),
        tickMs: Math.max(2000, Number(raw.tickMs ?? 15000) || 15000),
    };
}

/** 解析提醒时间：delay_seconds（秒，从现在起）或 at（ISO 时间字符串 / 毫秒或秒时间戳）；非法返回 null */
export function parseDueAt(args, now = Date.now()) {
    if (!args || typeof args !== 'object')
        return null;
    if (args.delay_seconds !== undefined && args.delay_seconds !== null && String(args.delay_seconds).trim() !== '') {
        const sec = Number(args.delay_seconds);
        if (!Number.isFinite(sec) || sec <= 0 || sec > 366 * 24 * 3600)
            return null;
        return now + Math.round(sec * 1000);
    }
    if (args.at !== undefined && args.at !== null && String(args.at).trim() !== '') {
        const raw = args.at;
        let ms;
        if (typeof raw === 'number') {
            ms = raw < 1e12 ? raw * 1000 : raw;
        }
        else {
            const s = String(raw).trim();
            if (/^\d+$/.test(s)) {
                const n = Number(s);
                ms = n < 1e12 ? n * 1000 : n;
            }
            else {
                ms = Date.parse(s);
            }
        }
        if (!Number.isFinite(ms))
            return null;
        // 允许 10 秒的“现在”容差（模型按分钟取整）
        if (ms < now - 10_000)
            return null;
        return Math.round(ms);
    }
    return null;
}

export class ReminderService {
    constructor(options = {}) {
        this.dir = options.dir;
        this.send = options.send;
        this.logger = options.logger ?? console;
        this.now = typeof options.now === 'function' ? options.now : () => Date.now();
        this.items = [];
        this.history = [];
        this.timer = undefined;
        this.ticking = false;
        this.load();
    }

    file() {
        return join(this.dir, 'reminders.json');
    }

    load() {
        this.items = [];
        try {
            if (!existsSync(this.file()))
                return;
            const parsed = JSON.parse(readFileSync(this.file(), 'utf8'));
            if (Array.isArray(parsed?.items)) {
                this.items = parsed.items.filter((it) => it && typeof it.id === 'string' && it.target && typeof it.text === 'string' && Number.isFinite(it.dueAt));
            }
            this.history = Array.isArray(parsed?.history) ? parsed.history.slice(-40) : [];
        }
        catch { /* 损坏按空处理 */ }
    }

    save() {
        try {
            mkdirSync(this.dir, { recursive: true });
            const tmp = `${this.file()}.${process.pid}.${Date.now()}.tmp`;
            writeFileSync(tmp, JSON.stringify({ version: 1, items: this.items, history: this.history.slice(-40) }, null, 1), 'utf8');
            renameSync(tmp, this.file());
        }
        catch (err) {
            this.logger.warn?.(`im-qqbot: 提醒持久化失败: ${err instanceof Error ? err.message : String(err)}`);
        }
    }

    add(input) {
        const text = String(input?.text ?? '').trim();
        if (!text)
            throw new Error('提醒内容不能为空');
        if (text.length > 800)
            throw new Error('提醒内容过长（最多 800 字）');
        const target = input?.target;
        if (!target || (target.scope !== 'group' && target.scope !== 'c2c') || typeof target.targetId !== 'string' || !target.targetId)
            throw new Error('缺少提醒发送目标（只能在 QQ 会话里创建提醒）');
        const dueAt = Number(input?.dueAt);
        if (!Number.isFinite(dueAt))
            throw new Error('提醒时间无效');
        const repeat = REPEATS.includes(input?.repeat) ? input.repeat : 'none';
        const id = `r${this.now().toString(36)}${randomBytes(2).toString('hex')}`;
        const item = {
            id,
            target: { scope: target.scope, targetId: target.targetId },
            text,
            dueAt,
            repeat,
            createdBy: typeof input?.createdBy === 'string' ? input.createdBy : '',
            createdAt: this.now(),
        };
        this.items.push(item);
        this.save();
        return item;
    }

    list(target) {
        const rows = target
            ? this.items.filter((it) => it.target.scope === target.scope && it.target.targetId === target.targetId)
            : this.items.slice();
        return rows.sort((a, b) => a.dueAt - b.dueAt);
    }

    remove(id, target) {
        const idx = this.items.findIndex((it) => it.id === id && (!target || (it.target.scope === target.scope && it.target.targetId === target.targetId)));
        if (idx < 0)
            return false;
        this.items.splice(idx, 1);
        this.save();
        return true;
    }

    /** 设置页任务面板：暂停/恢复某条提醒 */
    setPaused(id, paused, target) {
        const it = this.items.find((x) => x.id === id && (!target || (x.target.scope === target.scope && x.target.targetId === target.targetId)));
        if (!it) return false;
        it.paused = Boolean(paused);
        this.save();
        return true;
    }

    recordHistory(item, status, error, startedAt, trigger = 'schedule') {
        this.history = Array.isArray(this.history) ? this.history : [];
        this.history.push({ at: Date.now(), id: item.id, kind: 'reminder', status, error: error ? String(error).slice(0, 300) : '', durationMs: Math.max(0, Date.now() - startedAt), text: String(item.text || '').slice(0, 120), trigger });
        if (this.history.length > 40) this.history.splice(0, this.history.length - 40);
    }
    recentHistory(limit = 10) { return (this.history ?? []).slice(-Math.max(1, limit)).reverse(); }
    /** 任务面板：立即运行/重试一条提醒 */
    async runNow(id) {
        const item = this.items.find((x) => x.id === id);
        if (!item) return { ok: false, error: '提醒不存在' };
        const started = Date.now();
        try {
            await this.send(item.target, item.text);
            this.recordHistory(item, 'ok', '', started, 'manual');
            if (item.repeat !== 'daily' && item.repeat !== 'weekly') {
                const idx = this.items.indexOf(item);
                if (idx >= 0) this.items.splice(idx, 1);
            }
            this.save();
            return { ok: true, id: item.id };
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            this.recordHistory(item, 'error', msg, started, 'manual');
            this.save();
            return { ok: false, error: msg };
        }
    }

    /** 检查到期提醒并发送（每 tick 调一次；并发安全） */
    async tick() {
        if (this.ticking)
            return 0;
        this.ticking = true;
        let sent = 0;
        try {
            const now = this.now();
            const due = this.items.filter((it) => !it.paused && it.dueAt <= now && !it.firing);
            for (const item of due) {
                item.firing = true;
                const startedAt = now;
                try {
                    await this.send(item.target, item.text);
                    this.recordHistory(item, 'ok', '', startedAt, 'schedule');
                    sent += 1;
                    if (item.repeat === 'daily' || item.repeat === 'weekly') {
                        const step = item.repeat === 'daily' ? DAY_MS : 7 * DAY_MS;
                        let next = item.dueAt + step;
                        while (next <= now)
                            next += step;
                        item.dueAt = next;
                        delete item.firing;
                    }
                    else {
                        const idx = this.items.indexOf(item);
                        if (idx >= 0)
                            this.items.splice(idx, 1);
                    }
                }
                catch (err) {
                    item.firing = false;
                    item.failCount = (item.failCount || 0) + 1;
                    item.dueAt = now + 60_000; // 失败后 1 分钟重试
                    item.lastError = err instanceof Error ? err.message : String(err);
                    this.recordHistory(item, 'error', item.lastError, startedAt, 'schedule');
                    this.logger.warn?.(`im-qqbot: 提醒发送失败，1 分钟后重试：${item.lastError}`);
                }
            }
            if (due.length > 0)
                this.save();
            return sent;
        }
        finally {
            this.ticking = false;
        }
    }

    start(tickMs) {
        if (this.timer)
            return;
        this.timer = createManagedInterval('tasks', () => { void this.tick(); }, tickMs, { label: 'reminder' });
    }

    stop() {
        if (this.timer) {
            stopManagedTimer(this.timer);
            this.timer = undefined;
        }
    }
}