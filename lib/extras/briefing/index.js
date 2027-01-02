import { createManagedInterval, stopManagedTimer } from '../../process/supervisor.js';
/**
 * briefing — 每日简报/晨报晚报：聚合天气、待办到期、提醒、关键词新闻、群摘要，生成一页简报并按点发送。
 * 每个会话独立配置条目；数据：<dir>/briefings.json（按机器人隔离）。
 */
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { expandHome, readJson, writeJson, textOutput, todayKey, completeText } from '../common.js';
import { resolveSettings as resolveTodoSettings, todoReport } from '../todo/index.js';

export const name = 'qqbot-briefing';
export const inject = ['tools', 'llm'];

export function resolveSettings(config = {}) {
  const r = config && typeof config === 'object' ? config : {};
  return {
    dir: resolve(expandHome(r.dir || join(process.env.HOME || process.env.USERPROFILE || '.', '.dsh-qqbot', 'briefing'))),
    time: /^\d{1,2}:\d{2}$/.test(String(r.time ?? '')) ? String(r.time) : '08:00',
    city: String(r.city ?? '').trim(),
    newsKeywords: String(r.newsKeywords ?? r.keywords ?? '').trim(),
    includeWeather: r.includeWeather !== false,
    includeTodos: r.includeTodos !== false,
    includeReminders: r.includeReminders !== false,
    includeNews: r.includeNews !== false,
    useLlm: r.useLlm !== false,
    timeoutMs: Math.max(3000, Math.min(60000, Number(r.timeoutMs ?? 15000) || 15000)),
    tickMs: Math.max(10000, Math.min(600000, Number(r.tickMs ?? 30000) || 30000)),
    todoDir: r.todoDir || '',
  };
}

function nextDailyMs(hhmm, after = Date.now()) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? '').trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error('简报时间格式应为 HH:MM');
  const d = new Date(after + 1);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (d.getTime() <= after) d.setDate(d.getDate() + 1);
  return d.getTime();
}

async function fetchWeather(city, timeoutMs) {
  if (!city) return '';
  try {
    const resp = await fetch(`https://wttr.in/${encodeURIComponent(city)}?format=j1&lang=zh`, { signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': 'curl/8.0' } });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const j = await resp.json();
    const cur = j.current_condition?.[0];
    const today = j.weather?.[0];
    if (!cur) return '';
    const desc = cur.lang_zh?.[0]?.value || cur.weatherDesc?.[0]?.value || '';
    const parts = [`${city} 当前 ${cur.temp_C}°C ${desc}`.trim()];
    if (today) parts.push(`今日 ${today.mintempC}~${today.maxtempC}°C`);
    if (cur.humidity) parts.push(`湿度 ${cur.humidity}%`);
    return parts.join('，');
  } catch (err) {
    return `天气获取失败（${err instanceof Error ? err.message : String(err)}）`;
  }
}

async function fetchNews(keywords, timeoutMs) {
  const list = Array.isArray(keywords) ? keywords : String(keywords ?? '').split(/[,，\s]+/).filter(Boolean);
  if (list.length === 0) return [];
  const out = [];
  for (const kw of list.slice(0, 3)) {
    try {
      const url = `https://news.google.com/rss/search?q=${encodeURIComponent(kw)}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`;
      const resp = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': 'Mozilla/5.0' } });
      if (!resp.ok) continue;
      const xml = await resp.text();
      const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].slice(0, 5);
      for (const it of items) {
        const title = /<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i.exec(it[1])?.[1]?.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();
        const link = /<link>([\s\S]*?)<\/link>/i.exec(it[1])?.[1]?.trim();
        if (title) out.push({ keyword: kw, title, link });
      }
    } catch { /* 新闻源失败忽略 */ }
  }
  return out.slice(0, 8);
}

export async function composeBriefing(deps, cfg, item, trigger = 'schedule') {
  const target = item.target;
  const now = new Date();
  const lines = [`📰 每日简报 · ${todayKey(now)}（${trigger === 'manual' ? '手动生成' : '定时发送'}）`];
  const city = String(item.city ?? cfg.city ?? '').trim();
  if (cfg.includeWeather && item.includeWeather !== false && city) {
    lines.push(`\n🌤 天气：${await fetchWeather(city, cfg.timeoutMs)}`);
  }
  if (cfg.includeTodos && item.includeTodos !== false && cfg.todoDir) {
    try {
      const todoCfg = resolveTodoSettings({ dir: cfg.todoDir });
      const rep = todoReport(todoCfg, target ? { scope: target.scope, targetId: target.targetId } : {});
      lines.push(`\n✅ 待办：\n${rep.text}`);
    } catch (err) { lines.push(`\n✅ 待办：读取失败（${err instanceof Error ? err.message : String(err)}）`); }
  }
  if (cfg.includeReminders && item.includeReminders !== false && deps.reminderService?.items) {
    const end = new Date(); end.setHours(23, 59, 59, 999);
    const rows = deps.reminderService.items.filter((r) => (!target || (r.target?.scope === target.scope && r.target?.targetId === target.targetId)) && r.dueAt <= end.getTime());
    if (rows.length) {
      lines.push(`\n⏰ 今日提醒 ${rows.length} 条：\n${rows.slice(0, 10).map((r) => `· ${new Date(r.dueAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })} ${r.text}`).join('\n')}`);
    }
  }
  if (cfg.includeNews && item.includeNews !== false) {
    const kws = item.keywords ?? cfg.newsKeywords;
    const news = await fetchNews(kws, cfg.timeoutMs);
    if (news.length) {
      lines.push(`\n📌 热点：\n${news.map((n, i) => `${i + 1}. ${n.title}`).join('\n')}`);
    }
  }
  let text = lines.join('\n');
  if (cfg.useLlm && item.useLlm !== false) {
    const polished = await completeText(deps.ctx, `请把下面的原始每日简报整理成简洁清晰、适合发到 QQ 的一页晨报/晚报：保留所有关键信息（日期、天气、待办、提醒、热点），删去空项，可用 Markdown 小标题与列表，不要编造内容。\n\n${text}`, { maxTokens: 1200, timeoutMs: 60000, plugin: 'qqbot-briefing' });
    if (polished.ok && polished.text) text = polished.text;
  }
  return text;
}

export class BriefingService {
  constructor(options = {}) {
    this.cfg = options.cfg;
    this.deps = options.deps;
    this.logger = options.logger ?? console;
    this.timer = null;
    this.ticking = false;
    this.file = join(this.cfg.dir, 'briefings.json');
  }
  load() { const raw = readJson(this.file, { items: [] }); return { items: Array.isArray(raw.items) ? raw.items : [], history: Array.isArray(raw.history) ? raw.history.slice(-40) : [] }; }
  save(store) { writeJson(this.file, store); }
  list() { return this.load().items; }
  recentHistory(limit = 10) { return [...this.load().history].slice(-Math.max(1, limit)).reverse(); }
  recordHistory(store, item, status, error, startedAt, trigger = 'schedule') {
    store.history = Array.isArray(store.history) ? store.history : [];
    store.history.push({ at: Date.now(), id: item.id, kind: 'briefing', status, error: error ? String(error).slice(0, 300) : '', durationMs: Math.max(0, Date.now() - startedAt), text: `每日简报 ${item.time}${item.city ? ' · ' + item.city : ''}`, trigger });
    if (store.history.length > 40) store.history.splice(0, store.history.length - 40);
  }
  async runNow(id) {
    const store = this.load();
    const item = store.items.find((x) => x.id === id);
    if (!item) return { ok: false, error: '简报不存在' };
    const started = Date.now();
    try {
      await this.send(item, 'manual');
      item.lastRunAt = started; item.lastStatus = 'ok';
      this.recordHistory(store, item, 'ok', '', started, 'manual');
      this.save(store);
      return { ok: true, id: item.id };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      item.lastRunAt = started; item.lastStatus = 'error'; item.lastError = msg;
      this.recordHistory(store, item, 'error', msg, started, 'manual');
      this.save(store);
      return { ok: false, error: msg };
    }
  }
  add(input = {}) {
    const target = input.target;
    if (!target?.targetId) throw new Error('简报需要目标会话');
    const time = /^\d{1,2}:\d{2}$/.test(String(input.time ?? '')) ? String(input.time) : this.cfg.time;
    const store = this.load();
    const existing = store.items.find((it) => it.target?.scope === target.scope && it.target?.targetId === target.targetId && it.time === time);
    const item = {
      id: existing?.id ?? `bf-${randomUUID().slice(0, 8)}`,
      time,
      target: { scope: target.scope, targetId: String(target.targetId) },
      city: input.city !== undefined ? String(input.city) : (existing?.city ?? ''),
      keywords: input.keywords ?? existing?.keywords ?? '',
      includeWeather: input.weather !== false && input.includeWeather !== false,
      includeTodos: input.todos !== false && input.includeTodos !== false,
      includeReminders: input.reminders !== false && input.includeReminders !== false,
      includeNews: input.news !== false && input.includeNews !== false,
      useLlm: input.useLlm !== false,
      paused: false,
      createdAt: existing?.createdAt ?? Date.now(),
      nextRunAt: nextDailyMs(time),
      lastRunAt: null,
      lastStatus: '',
    };
    if (existing) store.items = store.items.filter((it) => it.id !== existing.id);
    store.items.push(item);
    this.save(store);
    return item;
  }
  remove(id) { const store = this.load(); const n = store.items.length; store.items = store.items.filter((it) => it.id !== id); this.save(store); return store.items.length !== n; }
  pause(id, paused) { const store = this.load(); const it = store.items.find((x) => x.id === id); if (!it) return null; it.paused = Boolean(paused); if (!it.paused) it.nextRunAt = nextDailyMs(it.time); this.save(store); return it; }
  /** 与任务面板 jobs.pause 约定对齐（返回对象表示成功，null 表示不存在） */
  setPaused(id, paused) { return this.pause(id, paused); }
  async send(item, trigger = 'schedule') {
    const text = await composeBriefing(this.deps, this.cfg, item, trigger);
    await this.deps.sender?.sendMarkdown?.(item.target, text);
    return text;
  }
  async tick(now = Date.now()) {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const store = this.load();
      let changed = false;
      for (const item of store.items) {
        if (item.paused || !item.nextRunAt || item.nextRunAt > now) continue;
        item.nextRunAt = nextDailyMs(item.time, now);
        item.lastRunAt = now;
        changed = true;
        const startedAt = Date.now();
        try {
          await this.send(item, 'schedule');
          item.lastStatus = 'ok';
          this.recordHistory(store, item, 'ok', '', startedAt, 'schedule');
        } catch (err) {
          item.lastStatus = 'error';
          item.lastError = err instanceof Error ? err.message : String(err);
          this.recordHistory(store, item, 'error', item.lastError, startedAt, 'schedule');
          this.logger?.warn?.(`[qqbot-briefing] 发送失败：${item.lastError}`);
        }
      }
      if (changed) this.save(store);
    } finally { this.ticking = false; }
  }
  start() { if (this.timer) return; this.timer = createManagedInterval('tasks', () => { void this.tick(); }, this.cfg.tickMs, { label: 'briefing' }); }
  stop() { if (this.timer) stopManagedTimer(this.timer); this.timer = null; }
}

export const apply = (ctx, config = {}, deps = {}) => {
  const cfg = resolveSettings(config);
  const service = new BriefingService({ cfg, deps: { ...deps, ctx }, logger: ctx.logger ?? console });
  deps.services && (deps.services.briefing = service);
  const registry = ctx.get('tools');
  const base = { type: 'object', additionalProperties: false };
  const targetOf = (exec) => deps.resolveTarget?.(exec?.agent);

  registry.register({
    name: 'briefing_add',
    description: 'Schedule a daily briefing (morning/evening report) for THIS QQ conversation at a given time. It aggregates weather, due todos, today\'s reminders and optional keyword news into one page, sent automatically every day. Use when user says 每天早上8点发简报/给我做个晚报.',
    parameters: { ...base, properties: {
      time: { type: 'string', description: 'HH:MM 24h, e.g. 08:00' },
      city: { type: 'string', description: 'City for weather, e.g. 连云港' },
      keywords: { type: 'string', description: 'Comma-separated news keywords' },
      weather: { type: 'boolean' },
      todos: { type: 'boolean' },
      reminders: { type: 'boolean' },
      news: { type: 'boolean' },
      use_llm: { type: 'boolean' },
    } },
    output: textOutput(),
    execute: async (args, exec) => {
      const target = targetOf(exec);
      if (!target?.targetId) throw new Error('briefing_add: 无法确定当前 QQ 会话');
      const item = service.add({ ...(args ?? {}), useLlm: args?.use_llm !== false, target });
      return { text: `已设置每日简报 ${item.id}：每天 ${item.time} 发送到当前会话${item.city ? `（天气城市：${item.city}）` : ''}。下次发送：${new Date(item.nextRunAt).toLocaleString('zh-CN', { hour12: false })}` };
    },
  });
  registry.register({
    name: 'briefing_list',
    description: 'List daily briefing schedules for THIS bot.',
    parameters: { ...base, properties: {} },
    output: textOutput(),
    execute: async () => {
      const items = service.list();
      if (!items.length) return { text: '还没有设置每日简报。' };
      return { text: ['【每日简报】', ...items.map((it) => `· ${it.id}｜${it.paused ? '⏸' : '▶'} 每天 ${it.time}｜${it.target.scope}:${it.target.targetId}｜上次 ${it.lastStatus || '未发送'}`)].join('\n') };
    },
  });
  registry.register({
    name: 'briefing_remove',
    description: 'Delete a daily briefing schedule by id.',
    parameters: { ...base, properties: { id: { type: 'string' } }, required: ['id'] },
    output: textOutput(),
    execute: async (args) => ({ text: service.remove(String(args?.id ?? '')) ? `已删除简报 ${args.id}` : `没找到简报 ${args?.id}` }),
  });
  registry.register({
    name: 'briefing_pause',
    description: 'Pause or resume a daily briefing by id.',
    parameters: { ...base, properties: { id: { type: 'string' }, paused: { type: 'boolean' } }, required: ['id'] },
    output: textOutput(),
    execute: async (args) => {
      const it = service.pause(String(args?.id ?? ''), args?.paused !== false);
      return { text: it ? `简报 ${it.id} 已${it.paused ? '暂停' : '恢复'}` : `没找到简报 ${args?.id}` };
    },
  });
  registry.register({
    name: 'briefing_send_now',
    description: 'Generate and send a daily briefing immediately to THIS conversation (preview). Optionally pass city and keywords.',
    parameters: { ...base, properties: { city: { type: 'string' }, keywords: { type: 'string' } } },
    output: textOutput(),
    execute: async (args, exec) => {
      const target = targetOf(exec);
      if (!target?.targetId) throw new Error('briefing_send_now: 无法确定当前 QQ 会话');
      const item = { target, city: args?.city, keywords: args?.keywords };
      const text = await service.send(item, 'manual');
      return { text: `已生成并发送简报（约 ${text.length} 字）。` };
    },
  });
  service.start();
  ctx.logger?.info?.(`[qqbot-briefing] 每日简报已启动（dir=${cfg.dir}）`);
};
export const __testing = { resolveSettings, BriefingService, composeBriefing, nextDailyMs };
