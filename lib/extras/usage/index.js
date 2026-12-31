/**
 * usage — 用量费用面板与预算告警：统计每次 assistant/message 上报的 Token（按日聚合、按机器人隔离），
 * 按设置页单价估算费用；超过每日/每月预算时私聊/群聊通知 alertTarget。
 * 数据：<dir>/usage.json。
 */
import { resolve, join } from 'node:path';
import { expandHome, readJson, writeJson, textOutput, todayKey, monthKey, weekKey, parseTargetString } from '../common.js';

export const name = 'qqbot-usage-tracker';
export const inject = ['tools'];

export function resolveSettings(config = {}) {
  const r = config && typeof config === 'object' ? config : {};
  const home = process.env.HOME || process.env.USERPROFILE || '.';
  return {
    enabled: r.enabled !== false,
    dir: resolve(expandHome(r.dir || join(home, '.dsh-qqbot', 'usage'))),
    inputPricePerM: Math.max(0, Number(r.inputPricePerM ?? 2) || 0),
    outputPricePerM: Math.max(0, Number(r.outputPricePerM ?? 8) || 0),
    cacheReadPricePerM: Math.max(0, Number(r.cacheReadPricePerM ?? 0.5) || 0),
    cacheWritePricePerM: Math.max(0, Number(r.cacheWritePricePerM ?? 2) || 0),
    dailyBudget: Math.max(0, Number(r.dailyBudget ?? 0) || 0),
    monthlyBudget: Math.max(0, Number(r.monthlyBudget ?? 0) || 0),
    currency: String(r.currency ?? 'CNY').trim() || 'CNY',
    alertTarget: String(r.alertTarget ?? '').trim(),
    provider: String(r.provider ?? '').trim(),
    model: String(r.model ?? '').trim(),
  };
}

function emptyBucket() { return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, requests: 0, byModel: {} }; }
function addBucket(target, src) {
  target.input += Number(src.input) || 0;
  target.output += Number(src.output) || 0;
  target.cacheRead += Number(src.cacheRead) || 0;
  target.cacheWrite += Number(src.cacheWrite) || 0;
  target.requests += Number(src.requests) || 0;
}
export function costOf(bucket, cfg) {
  return ((bucket.input || 0) * cfg.inputPricePerM + (bucket.output || 0) * cfg.outputPricePerM + (bucket.cacheRead || 0) * cfg.cacheReadPricePerM + (bucket.cacheWrite || 0) * cfg.cacheWritePricePerM) / 1e6;
}
function fmtNum(n) { return Number(n || 0).toLocaleString('en-US'); }
function fmtMoney(v, currency) { return `${Number(v || 0).toFixed(v >= 100 ? 2 : 4)} ${currency === 'CNY' ? '元' : currency}`; }

export class UsageTracker {
  constructor(options = {}) {
    this.cfg = options.cfg;
    this.logger = options.logger ?? console;
    this.notify = options.notify;
    this.file = join(this.cfg.dir, 'usage.json');
    this.seen = new Map();
  }
  load() {
    const raw = readJson(this.file, { days: {}, alerts: {} });
    return { days: raw && typeof raw.days === 'object' && raw.days ? raw.days : {}, alerts: raw && typeof raw.alerts === 'object' && raw.alerts ? raw.alerts : {} };
  }
  save(store) { writeJson(this.file, store); }

  recordEvent(session, event) {
    try {
      if (this.cfg.enabled === false) return null;
      if (!event || event.type !== 'assistant/message' || !event.usage) return null;
      const sid = session?.header?.id ?? session?.id ?? '';
      const seq = event.seq ?? event.id;
      if (sid && seq !== undefined) {
        const key = `${sid}:${seq}`;
        if (this.seen.has(key)) return null;
        this.seen.set(key, Date.now());
        if (this.seen.size > 2000) {
          const oldest = [...this.seen.entries()].sort((a, b) => a[1] - b[1]).slice(0, 500).map(([k]) => k);
          for (const k of oldest) this.seen.delete(k);
        }
      }
      const usage = event.usage;
      const model = String(event.model ?? event.message?.model ?? session?.header?.model ?? 'unknown');
      return this.record({ input: usage.input ?? usage.uncachedInputTokens ?? 0, output: usage.output ?? usage.outputTokens ?? 0, cacheRead: usage.cacheRead ?? usage.cacheReadTokens ?? 0, cacheWrite: usage.cacheWrite ?? usage.cacheWriteTokens ?? 0, model });
    } catch (err) {
      this.logger?.warn?.(`[qqbot-usage] 记录用量失败：${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  record({ input = 0, output = 0, cacheRead = 0, cacheWrite = 0, model = 'unknown', at = Date.now() } = {}) {
    const store = this.load();
    const day = todayKey(new Date(at));
    const bucket = store.days[day] ?? emptyBucket();
    bucket.input += input; bucket.output += output; bucket.cacheRead += cacheRead; bucket.cacheWrite += cacheWrite; bucket.requests += 1;
    // 兼容 v0.36 之前没有 byModel 的历史日桶，避免升级后首次记账报错
    bucket.byModel = bucket.byModel && typeof bucket.byModel === 'object' ? bucket.byModel : {};
    const mb = bucket.byModel[model] ?? emptyBucket();
    addBucket(mb, { input, output, cacheRead, cacheWrite, requests: 1 });
    bucket.byModel[model] = mb;
    store.days[day] = bucket;
    // 只保留最近 400 天
    const keys = Object.keys(store.days).sort();
    while (keys.length > 400) delete store.days[keys.shift()];
    this.save(store);
    void this.checkBudgets(at);
    return bucket;
  }

  rangeBucket(period = 'today', now = Date.now()) {
    const store = this.load();
    const days = Object.keys(store.days).sort();
    const today = todayKey(new Date(now));
    const month = monthKey(new Date(now));
    const week = weekKey(new Date(now));
    let keys = [];
    if (period === 'today') keys = [today];
    else if (period === 'week') keys = days.filter((d) => weekKey(new Date(`${d}T12:00:00`)) === week);
    else if (period === 'month') keys = days.filter((d) => d.startsWith(month + '-'));
    else keys = days;
    const total = emptyBucket();
    const byDay = [];
    for (const k of keys) {
      const b = store.days[k];
      if (!b) continue;
      addBucket(total, b);
      byDay.push({ day: k, ...b, cost: costOf(b, this.cfg) });
      for (const [model, mb] of Object.entries(b.byModel || {})) {
        const tm = total.byModel[model] ?? emptyBucket();
        addBucket(tm, mb);
        total.byModel[model] = tm;
      }
    }
    return { period, total, byDay, cost: costOf(total, this.cfg) };
  }

  summarize(period = 'today', now = Date.now()) {
    const r = this.rangeBucket(period, now);
    const cfg = this.cfg;
    const b = r.total;
    const totalTokens = b.input + b.output + b.cacheRead + b.cacheWrite;
    const lines = [
      `【用量与费用估算】${period === 'today' ? '今日' : period === 'week' ? '本周' : period === 'month' ? '本月' : '全部'}`,
      `请求次数：${fmtNum(b.requests)}`,
      `Token：输入 ${fmtNum(b.input)}｜输出 ${fmtNum(b.output)}｜缓存读 ${fmtNum(b.cacheRead)}｜缓存写 ${fmtNum(b.cacheWrite)}｜合计 ${fmtNum(totalTokens)}`,
      `估算费用：${fmtMoney(r.cost, cfg.currency)}（单价：输入 ${cfg.inputPricePerM}/M、输出 ${cfg.outputPricePerM}/M、缓存读 ${cfg.cacheReadPricePerM}/M、缓存写 ${cfg.cacheWritePricePerM}/M）`,
    ];
    if (cfg.dailyBudget > 0 || cfg.monthlyBudget > 0) {
      const todayCost = this.rangeBucket('today', now).cost;
      const monthCost = this.rangeBucket('month', now).cost;
      lines.push(`预算：每日 ${cfg.dailyBudget > 0 ? fmtMoney(cfg.dailyBudget, cfg.currency) : '未设置'}（今日 ${fmtMoney(todayCost, cfg.currency)}）｜每月 ${cfg.monthlyBudget > 0 ? fmtMoney(cfg.monthlyBudget, cfg.currency) : '未设置'}（本月 ${fmtMoney(monthCost, cfg.currency)}）`);
    }
    if (period === 'today' && r.byDay[0]) lines.push(`今日明细：${r.byDay[0].day}`);
    const models = Object.entries(b.byModel || {}).sort((a, b2) => costOf(b2[1], cfg) - costOf(a[1], cfg)).slice(0, 8);
    if (models.length) {
      lines.push('按模型：');
      for (const [model, mb] of models) {
        const toks = mb.input + mb.output + mb.cacheRead + mb.cacheWrite;
        lines.push(`· ${model}：${fmtNum(toks)} tokens，${fmtMoney(costOf(mb, cfg), cfg.currency)}（${mb.requests} 次）`);
      }
    }
    if (period === 'week' || period === 'month') {
      lines.push('按日：');
      for (const d of r.byDay.slice(-14)) {
        lines.push(`· ${d.day}：${fmtNum(d.input + d.output + d.cacheRead + d.cacheWrite)} tokens，${fmtMoney(d.cost, cfg.currency)}`);
      }
    }
    return { text: lines.join('\n'), ...r, totalTokens };
  }

  async checkBudgets(now = Date.now()) {
    const cfg = this.cfg;
    if (!cfg.alertTarget || (cfg.dailyBudget <= 0 && cfg.monthlyBudget <= 0)) return;
    const target = parseTargetString(cfg.alertTarget);
    if (!target?.targetId) return;
    const store = this.load();
    const day = todayKey(new Date(now));
    const month = monthKey(new Date(now));
    const alerts = [];
    if (cfg.dailyBudget > 0) {
      const cost = costOf(store.days[day] ?? emptyBucket(), cfg);
      if (cost > cfg.dailyBudget && store.alerts.lastDaily !== day) {
        alerts.push(`📊 预算告警：今日估算费用 ${fmtMoney(cost, cfg.currency)} 已超过每日预算 ${fmtMoney(cfg.dailyBudget, cfg.currency)}`);
        store.alerts.lastDaily = day;
      }
    }
    if (cfg.monthlyBudget > 0) {
      const monthCost = this.rangeBucket('month', now).cost;
      const key = month;
      if (monthCost > cfg.monthlyBudget && store.alerts.lastMonthly !== key) {
        alerts.push(`📊 预算告警：本月估算费用 ${fmtMoney(monthCost, cfg.currency)} 已超过每月预算 ${fmtMoney(cfg.monthlyBudget, cfg.currency)}`);
        store.alerts.lastMonthly = key;
      }
    }
    if (alerts.length === 0) return;
    this.save(store);
    try {
      if (typeof this.notify === 'function') await this.notify(target, alerts.join('\n'));
      else if (this.logger?.warn) this.logger.warn(alerts.join('\n'));
    } catch (err) {
      this.logger?.warn?.(`[qqbot-usage] 预算告警发送失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

export const apply = (ctx, config = {}, deps = {}) => {
  const cfg = resolveSettings(config);
  const service = new UsageTracker({ cfg, logger: ctx.logger ?? console, notify: deps.sender ? (target, text) => deps.sender.sendMarkdown(target, text) : undefined });
  deps.services && (deps.services.usage = service);
  if (deps.manager) deps.manager.usageTracker = service;
  const registry = ctx.get('tools');
  registry.register({
    name: 'usage_summary',
    description: 'Show aggregated Token usage and estimated cost for THIS bot across sessions: today / week / month / all, with per-model breakdown and budget status. Use when user asks 今天花了多少 token/费用/本月用量/预算.',
    parameters: { type: 'object', additionalProperties: false, properties: {
      period: { type: 'string', enum: ['today', 'week', 'month', 'all'] },
      detail: { type: 'boolean', description: 'Include per-day breakdown (default included for week/month)' },
    } },
    output: textOutput(),
    execute: async (args) => ({ text: service.summarize(args?.period ?? 'today').text }),
  });
  registry.register({
    name: 'usage_reset_today',
    description: 'Reset today\'s recorded token usage counters (does not change budgets or pricing). Only use when user explicitly asks 清空今天统计.',
    parameters: { type: 'object', additionalProperties: false, properties: { confirm: { type: 'boolean' } } },
    output: textOutput(),
    execute: async (args) => {
      if (args?.confirm !== true) return { text: '需要 confirm=true 才会清空今日用量统计。' };
      const store = service.load();
      delete store.days[todayKey()];
      service.save(store);
      return { text: '已清空今日用量统计。' };
    },
  });
  ctx.logger?.info?.(`[qqbot-usage] 用量费用统计已启用（dir=${cfg.dir}）`);
};
export const __testing = { resolveSettings, UsageTracker, costOf, emptyBucket };
