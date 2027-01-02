import { createManagedInterval, stopManagedTimer } from '../process/supervisor.js';
/**
 * 失败重试队列（v0.16.0，功能9）：文本消息发送失败时入队，指数退避重试，落盘后重启不丢。
 * 纯 Node，便于单测。文件：<dir>/queue.json（每个机器人独立目录）。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

export class RetryQueue {
    constructor(options = {}) {
        this.dir = options.dir;
        this.send = options.send; // async (task) => void
        this.logger = options.logger ?? console;
        this.now = typeof options.now === 'function' ? options.now : () => Date.now();
        this.maxAttempts = Math.max(1, Number(options.maxAttempts ?? 5) || 5);
        this.maxItems = Math.max(10, Number(options.maxItems ?? 200) || 200);
        this.items = [];
        this.timer = undefined;
        this.ticking = false;
        this.load();
    }

    file() { return join(this.dir, 'queue.json'); }

    load() {
        this.items = [];
        try {
            if (!this.dir || !existsSync(this.file())) return;
            const parsed = JSON.parse(readFileSync(this.file(), 'utf8'));
            if (Array.isArray(parsed?.items)) this.items = parsed.items.filter((it) => it && typeof it.id === 'string' && it.payload && Number.isFinite(it.nextAt));
        } catch { /* 损坏忽略 */ }
    }

    save() {
        if (!this.dir) return;
        try {
            mkdirSync(this.dir, { recursive: true });
            const tmp = `${this.file()}.${process.pid}.${Date.now()}.tmp`;
            writeFileSync(tmp, JSON.stringify({ version: 1, items: this.items }, null, 1), 'utf8');
            renameSync(tmp, this.file());
        } catch (err) {
            this.logger.warn?.(`im-qqbot: 重试队列持久化失败: ${err instanceof Error ? err.message : String(err)}`);
        }
    }

    enqueue(payload) {
        const id = `q${this.now().toString(36)}${randomBytes(2).toString('hex')}`;
        const item = { id, payload, attempts: 0, nextAt: this.now() + 2000, createdAt: this.now() };
        this.items.push(item);
        if (this.items.length > this.maxItems) this.items.splice(0, this.items.length - this.maxItems);
        this.save();
        return item;
    }

    size() { return this.items.length; }

    async tick() {
        if (this.ticking) return 0;
        this.ticking = true;
        let sent = 0;
        try {
            const now = this.now();
            const due = this.items.filter((it) => it.nextAt <= now && !it.firing);
            for (const item of due) {
                item.firing = true;
                try {
                    await this.send(item.payload);
                    const idx = this.items.indexOf(item);
                    if (idx >= 0) this.items.splice(idx, 1);
                    sent += 1;
                } catch (err) {
                    item.firing = false;
                    item.attempts = (item.attempts || 0) + 1;
                    item.lastError = err instanceof Error ? err.message : String(err);
                    if (item.attempts >= this.maxAttempts) {
                        const idx = this.items.indexOf(item);
                        if (idx >= 0) this.items.splice(idx, 1);
                        this.logger.warn?.(`im-qqbot: 重试队列放弃消息（已试 ${item.attempts} 次）：${item.lastError}`);
                    } else {
                        item.nextAt = now + Math.min(10 * 60_000, 2000 * (2 ** item.attempts));
                    }
                }
            }
            if (due.length > 0) this.save();
            return sent;
        } finally {
            this.ticking = false;
        }
    }

    start(intervalMs = 5000) {
        if (this.timer) return;
        this.timer = createManagedInterval('tasks', () => { void this.tick(); }, intervalMs, { label: 'retryQueue' });
    }

    stop() { if (this.timer) { stopManagedTimer(this.timer); this.timer = undefined; } }
}