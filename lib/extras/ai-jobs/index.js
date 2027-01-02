import { createManagedInterval, stopManagedTimer } from '../../process/supervisor.js';
/**
 * ai-jobs — 定时 AI 任务（自定义调度）：按 cron/每天/每周/间隔时间调用 LLM 并把结果发到创建任务的 QQ 会话。
 * 数据：<dir>/ai-jobs.json，按机器人隔离；由 bootstrap 的网关上下文运行，依赖宿主 llm 服务。
 */
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { expandHome, readJson, writeJson, textOutput, completeText } from '../common.js';
import { computeNextRun, describeSchedule } from '../cron-util.js';

export const name = 'qqbot-ai-jobs';
export const inject = ['tools', 'llm'];

export function resolveSettings(config = {}) {
  const r = config && typeof config === 'object' ? config : {};
  return {
    dir: resolve(expandHome(r.dir || join(process.env.HOME || process.env.USERPROFILE || '.', '.dsh-qqbot', 'ai-jobs'))),
    tickMs: Math.max(5000, Math.min(600000, Number(r.tickMs ?? 30000) || 30000)),
    provider: String(r.provider ?? '').trim(),
    model: String(r.model ?? '').trim(),
    maxHistory: Math.max(1, Math.min(50, Number(r.maxHistory ?? 10) || 10)),
    maxPromptChars: Math.max(200, Math.min(8000, Number(r.maxPromptChars ?? 4000) || 4000)),
  };
}

export function normalizeSchedule(args = {}) {
  if (args.cron) return { type: 'cron', cron: String(args.cron).trim() };
  const schedule = String(args.schedule ?? '').trim().toLowerCase();
  if (schedule === 'cron') return { type: 'cron', cron: String(args.cron ?? '').trim() };
  if (schedule === 'hourly') return { type: 'hourly', minute: Number(args.minute ?? 0) || 0 };
  if (schedule === 'weekly') return { type: 'weekly', weekday: Number(args.weekday ?? 1), time: String(args.time ?? '08:00') };
  if (schedule === 'interval') return { type: 'interval', minutes: Number(args.interval_minutes ?? args.minutes ?? 60) || 60 };
  if (schedule === 'daily' || (!schedule && args.time)) return { type: 'daily', time: String(args.time ?? '08:00') };
  if (!schedule && args.interval_minutes) return { type: 'interval', minutes: Number(args.interval_minutes) || 60 };
  if (!schedule && args.cron) return { type: 'cron', cron: String(args.cron).trim() };
  throw new Error('请指定调度：cron（5 字段）或 schedule=daily/weekly/hourly/interval 并配合 time/weekday/minute/interval_minutes');
}

export class AiJobService {
  constructor(options = {}) {
    this.cfg = options.cfg ?? resolveSettings({});
    this.logger = options.logger ?? console;
    this.sender = options.sender;
    this.runText = options.runText;
    this.timer = null;
    this.running = new Set();
    this.ticking = false;
    this.file = join(this.cfg.dir, 'ai-jobs.json');
  }

  load() {
    const raw = readJson(this.file, { jobs: [] });
    return { jobs: Array.isArray(raw.jobs) ? raw.jobs : [] };
  }

  save(store) { writeJson(this.file, store); }

  add(input = {}) {
    const prompt = String(input.prompt ?? '').trim();
    const title = String(input.name ?? input.title ?? '').trim();
    if (!prompt) throw new Error('定时 AI 任务需要 prompt（每次让 AI 做什么）');
    if (!input.target?.targetId) throw new Error('定时 AI 任务需要目标会话');
    const schedule = input.scheduleObj ?? normalizeSchedule(input);
    const nextRunAt = computeNextRun(schedule, Date.now());
    if (!nextRunAt) throw new Error('该调度未来一年内没有触发时间，请检查 cron');
    const store = this.load();
    const job = {
      id: `aj-${randomUUID().slice(0, 8)}`,
      name: (title || prompt.slice(0, 24)).slice(0, 80),
      prompt: prompt.slice(0, this.cfg.maxPromptChars),
      schedule,
      scheduleText: describeSchedule(schedule),
      target: { scope: input.target.scope || 'c2c', targetId: String(input.target.targetId) },
      provider: String(input.provider ?? '').trim(),
      model: String(input.model ?? '').trim(),
      paused: false,
      createdAt: Date.now(),
      createdBy: String(input.createdBy ?? ''),
      nextRunAt,
      lastRunAt: null,
      lastStatus: '',
      lastError: '',
      runCount: 0,
      history: [],
    };
    store.jobs.push(job);
    this.save(store);
    return job;
  }

  list() { return this.load().jobs; }

  get(id) { return this.list().find((j) => j.id === id) ?? null; }

  remove(id) {
    const store = this.load();
    const before = store.jobs.length;
    store.jobs = store.jobs.filter((j) => j.id !== id);
    if (store.jobs.length === before) return false;
    this.save(store);
    return true;
  }

  setPaused(id, paused) {
    const store = this.load();
    const job = store.jobs.find((j) => j.id === id);
    if (!job) return null;
    job.paused = Boolean(paused);
    if (!job.paused) job.nextRunAt = computeNextRun(job.schedule, Date.now());
    this.save(store);
    return job;
  }

  updateNext(job, now) {
    try { job.nextRunAt = computeNextRun(job.schedule, now); }
    catch { job.nextRunAt = null; job.paused = true; }
  }

  async runJob(job, trigger = 'schedule') {
    if (!job || this.running.has(job.id)) return null;
    this.running.add(job.id);
    const startedAt = Date.now();
    let status = 'ok';
    let error = '';
    let output = '';
    try {
      const nowIso = new Date().toLocaleString('zh-CN', { hour12: false });
      const prompt = `你正在执行 QQ 机器人的定时任务「${job.name}」。\n当前时间：${nowIso}\n任务要求：\n${job.prompt}\n\n请直接写出要发送给用户的最终内容（可用 Markdown，语言跟随任务要求）。`;
      const res = await this.runText(prompt, {
        provider: job.provider || undefined,
        model: job.model || undefined,
        maxTokens: 2048,
        timeoutMs: 180000,
      });
      if (!res?.ok || !res.text) throw new Error(res?.error || '模型没有返回内容');
      output = res.text.trim();
      if (this.sender?.sendMarkdown && job.target?.targetId) {
        await this.sender.sendMarkdown(job.target, output);
      }
    } catch (err) {
      status = 'error';
      error = err instanceof Error ? err.message : String(err);
      this.logger?.warn?.(`[qqbot-ai-jobs] 任务「${job.name}」执行失败：${error}`);
      try {
        if (this.sender?.sendMarkdown && job.target?.targetId) {
          await this.sender.sendMarkdown(job.target, `⚠️ 定时 AI 任务「${job.name}」执行失败：${error.slice(0, 300)}`);
        }
      } catch { /* 通知失败忽略 */ }
    } finally {
      this.running.delete(job.id);
    }
    const finishedAt = Date.now();
    const store = this.load();
    const stored = store.jobs.find((j) => j.id === job.id);
    if (stored) {
      stored.lastRunAt = startedAt;
      stored.lastStatus = status;
      stored.lastError = error;
      stored.runCount = (stored.runCount ?? 0) + 1;
      stored.history = Array.isArray(stored.history) ? stored.history : [];
      stored.history.push({ at: startedAt, trigger, status, error, output: output.slice(0, this.cfg.maxPromptChars), durationMs: finishedAt - startedAt });
      if (stored.history.length > this.cfg.maxHistory) stored.history.splice(0, stored.history.length - this.cfg.maxHistory);
      if (trigger === 'schedule') this.updateNext(stored, finishedAt);
      this.save(store);
    }
    return { status, error, output, durationMs: finishedAt - startedAt };
  }

  async tick() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const now = Date.now();
      const due = this.list().filter((j) => !j.paused && j.nextRunAt && j.nextRunAt <= now).sort((a, b) => a.nextRunAt - b.nextRunAt);
      for (const job of due) {
        if (this.running.has(job.id)) continue;
        // 先推进 nextRunAt，避免执行期间重复触发
        const store = this.load();
        const stored = store.jobs.find((j) => j.id === job.id);
        if (stored) { this.updateNext(stored, now); this.save(store); }
        await this.runJob(stored ?? job, 'schedule');
      }
    } catch (err) {
      this.logger?.warn?.(`[qqbot-ai-jobs] tick 失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.ticking = false;
    }
  }

  start(tickMs = this.cfg.tickMs) {
    if (this.timer) return;
    this.timer = createManagedInterval('tasks', () => { void this.tick(); }, tickMs, { label: 'aiJobs' });
  }

  stop() {
    if (this.timer) stopManagedTimer(this.timer);
    this.timer = null;
  }
}

export const apply = (ctx, config = {}, deps = {}) => {
  const cfg = resolveSettings(config);
  const runText = async (prompt, opts) => completeText(ctx, prompt, { ...opts, plugin: 'qqbot-ai-jobs' });
  const service = new AiJobService({ cfg, logger: ctx.logger ?? console, sender: deps.sender, runText });
  deps.services && (deps.services.aiJobs = service);
  const registry = ctx.get('tools');
  const base = { type: 'object', additionalProperties: false };
  const targetOf = (exec) => deps.resolveTarget?.(exec?.agent);

  registry.register({
    name: 'ai_job_add',
    description: 'Create a scheduled AI task that runs an LLM prompt on a custom schedule and sends the result to THIS QQ conversation. Use for requests like 每天8点给我汇总新闻 / 每周五下午5点生成周报 / 每隔2小时提醒我看看进展. Provide prompt + schedule: cron="0 8 * * *" OR schedule=daily with time="08:00", schedule=weekly with weekday=5 + time, schedule=hourly with minute, schedule=interval with interval_minutes.',
    parameters: { ...base, properties: {
      name: { type: 'string' },
      prompt: { type: 'string', description: 'Instruction for the AI each time it runs' },
      schedule: { type: 'string', enum: ['daily', 'weekly', 'hourly', 'interval', 'cron'] },
      cron: { type: 'string', description: '5-field cron: minute hour day month weekday' },
      time: { type: 'string', description: 'HH:MM for daily/weekly' },
      weekday: { type: 'number', description: '0-7 (0/7=Sunday), for weekly' },
      minute: { type: 'number', description: '0-59 for hourly' },
      interval_minutes: { type: 'number', description: 'For interval schedule (>=5 recommended)' },
      provider: { type: 'string' },
      model: { type: 'string' },
    }, required: ['prompt'] },
    output: textOutput(),
    execute: async (args, exec) => {
      const target = targetOf(exec);
      if (!target?.targetId) throw new Error('ai_job_add: 无法确定当前 QQ 会话');
      const schedule = normalizeSchedule(args ?? {});
      if (schedule.type === 'interval' && Number(schedule.minutes) < 1) throw new Error('interval_minutes 至少 1 分钟');
      const job = service.add({ ...(args ?? {}), scheduleObj: schedule, target: { scope: target.scope, targetId: target.targetId }, createdBy: exec?.agent?.id });
      return { text: `已创建定时 AI 任务 ${job.id}：${job.name}\n调度：${job.scheduleText}\n下次运行：${new Date(job.nextRunAt).toLocaleString('zh-CN', { hour12: false })}` };
    },
  });
  registry.register({
    name: 'ai_job_list',
    description: 'List scheduled AI tasks for THIS bot, including schedule, next run and last result status.',
    parameters: { ...base, properties: {} },
    output: textOutput(),
    execute: async () => {
      const jobs = service.list();
      if (jobs.length === 0) return { text: '还没有定时 AI 任务。' };
      const lines = [`【定时 AI 任务】共 ${jobs.length} 个`];
      for (const j of jobs) {
        lines.push(`· ${j.id}｜${j.paused ? '⏸ 已暂停' : '▶ 运行中'}｜${j.name}｜${j.scheduleText}｜下次：${j.nextRunAt ? new Date(j.nextRunAt).toLocaleString('zh-CN', { hour12: false }) : '无'}｜上次：${j.lastStatus || '未运行'}${j.lastError ? `（${j.lastError.slice(0, 80)}）` : ''}`);
      }
      return { text: lines.join('\n') };
    },
  });
  registry.register({
    name: 'ai_job_remove',
    description: 'Delete a scheduled AI task by id.',
    parameters: { ...base, properties: { id: { type: 'string' } }, required: ['id'] },
    output: textOutput(),
    execute: async (args) => ({ text: service.remove(String(args?.id ?? '')) ? `已删除定时 AI 任务 ${args.id}` : `没找到任务 ${args?.id}` }),
  });
  registry.register({
    name: 'ai_job_pause',
    description: 'Pause or resume a scheduled AI task by id.',
    parameters: { ...base, properties: { id: { type: 'string' }, paused: { type: 'boolean' } }, required: ['id'] },
    output: textOutput(),
    execute: async (args) => {
      const job = service.setPaused(String(args?.id ?? ''), args?.paused !== false);
      return { text: job ? `任务 ${job.id} 已${job.paused ? '暂停' : '恢复'}，下次运行：${job.nextRunAt ? new Date(job.nextRunAt).toLocaleString('zh-CN', { hour12: false }) : '无'}` : `没找到任务 ${args?.id}` };
    },
  });
  registry.register({
    name: 'ai_job_run',
    description: 'Run a scheduled AI task immediately (for testing or when user says 现在就跑一次).',
    parameters: { ...base, properties: { id: { type: 'string' } }, required: ['id'] },
    output: textOutput(),
    execute: async (args) => {
      const job = service.get(String(args?.id ?? ''));
      if (!job) return { text: `没找到任务 ${args?.id}` };
      const r = await service.runJob(job, 'manual');
      return { text: r ? `任务「${job.name}」立即执行完成（${r.status}，${Math.round(r.durationMs / 1000)}s）。结果已发送到目标会话。` : '任务正在运行中，请稍候。' };
    },
  });
  service.start(cfg.tickMs);
  ctx.logger?.info?.(`[qqbot-ai-jobs] 定时 AI 任务已启动（dir=${cfg.dir}，tick=${cfg.tickMs}ms）`);
};
export const __testing = { resolveSettings, normalizeSchedule, AiJobService };
