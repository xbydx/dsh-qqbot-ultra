/**
 * 新功能模块共用的小工具：原子 JSON 存储 + LLM 文本调用。
 * 所有存储路径由调用方传入（按机器人 appId 隔离），本文件不保存任何全局状态。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';

export function expandHome(p) {
  const s = String(p ?? '').trim();
  if (s === '~') return process.env.USERPROFILE || process.env.HOME || homedir();
  if (s.startsWith('~/') || s.startsWith('~\\')) return join(expandHome('~'), s.slice(2));
  return s;
}

export function readJson(file, fallback) {
  try {
    if (!existsSync(file)) return fallback;
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  renameSync(tmp, file);
}

export function timestampSlug(d = new Date()) {
  const p = (n, l = 2) => String(n).padStart(l, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function textOutput() {
  return {
    schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
    render: (_args, value) => [{ type: 'text', text: value.text }],
  };
}

function describeFinish(finish) {
  if (!finish) return null;
  if (finish.kind === 'error') return finish.error instanceof Error ? finish.error : new Error(String(finish.error?.message ?? finish.error ?? 'llm error'));
  if (finish.kind === 'aborted') return new Error('llm aborted');
  return null;
}

/**
 * 用宿主 ctx.llm 跑一次文本生成。返回 { ok, text, error }，不抛错。
 * ctx 可以是普通 Context 或 guardedToolCtx（有 get 方法）；llm 服务可能延迟就绪，因此每次调用时再取。
 */
export async function completeText(ctx, prompt, options = {}) {
  const getter = typeof ctx?.get === 'function' ? () => ctx.get('llm') : () => ctx?.llm;
  let llm;
  try { llm = getter(); } catch { llm = null; }
  if (!llm?.stream) return { ok: false, error: '当前宿主未提供 LLM 服务，无法执行该 AI 功能' };
  let createUserMessage;
  let BlockAssembler;
  try {
    const mod = await import('@deepseek-ai/dsh-llm');
    createUserMessage = mod.createUserMessage;
    BlockAssembler = mod.BlockAssembler;
  } catch (err) {
    return { ok: false, error: `无法加载 LLM 模块：${err instanceof Error ? err.message : String(err)}` };
  }
  const source = options.plugin ? { kind: 'plugin', plugin: options.plugin } : { kind: 'user' };
  const message = createUserMessage({ content: [{ type: 'text', text: String(prompt ?? '') }], source });
  const request = {
    messages: [message],
    maxTokens: Number(options.maxTokens) > 0 ? Number(options.maxTokens) : 2048,
  };
  if (options.provider) request.provider = options.provider;
  if (options.model) request.model = options.model;
  if (options.temperature !== undefined) request.temperature = options.temperature;
  if (options.timeoutMs) request.signal = AbortSignal.timeout(Math.max(1000, Number(options.timeoutMs)));
  try {
    const assembler = new BlockAssembler();
    for await (const chunk of llm.stream(request)) assembler.push(chunk);
    const failed = describeFinish(assembler.finish);
    if (failed) return { ok: false, error: failed.message };
    const text = assembler.blocks().filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    return { ok: true, text };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function parseTargetString(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const m = /^(c2c|group)[:\s]+(.+)$/i.exec(s);
  if (m) return { scope: m[1].toLowerCase(), targetId: m[2].trim() };
  return { scope: 'c2c', targetId: s };
}

export function targetKey(target) {
  return target?.targetId ? `${target.scope ?? 'c2c'}:${target.targetId}` : '';
}

export function formatBytes(n) {
  const v = Number(n) || 0;
  if (v >= 1048576) return `${(v / 1048576).toFixed(2)}MB`;
  if (v >= 1024) return `${(v / 1024).toFixed(1)}KB`;
  return `${v}B`;
}

export function todayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function monthKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}`;
}

export function weekKey(d = new Date()) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const start = new Date(Date.UTC(y, 0, 1));
  const week = Math.ceil((((t - start) / 86400000) + 1) / 7);
  return `${y}-W${String(week).padStart(2, '0')}`;
}
