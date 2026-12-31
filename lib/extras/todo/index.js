/**
 * todo — 待办与任务板：按机器人隔离存储，支持截止时间、负责人、优先级、完成与延期。
 * 数据：<dir>/todos.json。可被每日简报等模块读取。
 */
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { expandHome, readJson, writeJson, textOutput, todayKey } from '../common.js';

export const name = 'qqbot-todo-tool';
export const inject = ['tools'];

export function resolveSettings(config = {}) {
  const r = config && typeof config === 'object' ? config : {};
  return { dir: resolve(expandHome(r.dir || join(process.env.HOME || process.env.USERPROFILE || '.', '.dsh-qqbot', 'todo'))) };
}
function storeFile(cfg) { return join(cfg.dir, 'todos.json'); }
export function loadTodos(cfg) {
  const raw = readJson(storeFile(cfg), { todos: [] });
  return { todos: Array.isArray(raw.todos) ? raw.todos : [] };
}
function saveTodos(cfg, store) { writeJson(storeFile(cfg), store); }

export function parseDue(raw) {
  if (raw === undefined || raw === null || raw === '') return { dueAt: null, dueText: '' };
  if (typeof raw === 'number' || /^\d{10,13}$/.test(String(raw))) {
    const n = Number(raw);
    return { dueAt: n < 1e12 ? n * 1000 : n, dueText: new Date(n < 1e12 ? n * 1000 : n).toISOString() };
  }
  const s = String(raw).trim();
  const normalized = s.replace(/\//g, '-').replace(' ', 'T');
  let ts = Date.parse(normalized);
  if (Number.isNaN(ts) && /^\d{4}-\d{2}-\d{2}$/.test(s)) ts = Date.parse(`${s}T23:59:59`);
  if (Number.isNaN(ts) && /^\d{1,2}:\d{2}$/.test(s)) {
    const [hh, mm] = s.split(':').map(Number);
    const d = new Date(); d.setHours(hh, mm, 0, 0);
    if (d.getTime() < Date.now()) d.setDate(d.getDate() + 1);
    ts = d.getTime();
  }
  return { dueAt: Number.isNaN(ts) ? null : ts, dueText: s };
}

export function formatDue(t) {
  if (!t.dueAt && !t.dueText) return '无截止';
  const d = t.dueAt ? new Date(t.dueAt) : null;
  if (!d || Number.isNaN(d.getTime())) return t.dueText || '无截止';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function addTodo(cfg, input = {}) {
  const title = String(input.title ?? '').trim();
  if (!title) throw new Error('待办标题不能为空');
  const due = parseDue(input.due ?? input.due_at ?? input.dueAt);
  const store = loadTodos(cfg);
  const todo = {
    id: `td-${randomUUID().slice(0, 8)}`,
    title: title.slice(0, 300),
    note: String(input.note ?? '').trim().slice(0, 2000),
    priority: ['high', 'medium', 'low'].includes(String(input.priority ?? '').toLowerCase()) ? String(input.priority).toLowerCase() : 'medium',
    assignee: String(input.assignee ?? '').trim().slice(0, 100),
    dueAt: due.dueAt,
    dueText: due.dueText,
    status: 'open',
    scope: input.scope || 'c2c',
    targetId: String(input.targetId ?? ''),
    createdBy: String(input.createdBy ?? ''),
    createdAt: Date.now(),
    completedAt: null,
  };
  store.todos.push(todo);
  saveTodos(cfg, store);
  return todo;
}

export function listTodos(cfg, options = {}) {
  const store = loadTodos(cfg);
  let items = store.todos;
  if (options.scope && options.targetId) {
    items = items.filter((t) => t.scope === options.scope && t.targetId === options.targetId);
  }
  if (options.status && options.status !== 'all') items = items.filter((t) => t.status === options.status);
  if (options.assignee) items = items.filter((t) => String(t.assignee).includes(options.assignee));
  const order = { high: 0, medium: 1, low: 2 };
  return items.slice().sort((a, b) => {
    if ((a.status === 'open') !== (b.status === 'open')) return a.status === 'open' ? -1 : 1;
    const da = a.dueAt ?? Number.MAX_SAFE_INTEGER; const db = b.dueAt ?? Number.MAX_SAFE_INTEGER;
    if (da !== db) return da - db;
    return (order[a.priority] ?? 1) - (order[b.priority] ?? 1);
  });
}

export function updateTodo(cfg, id, patch = {}) {
  const store = loadTodos(cfg);
  const t = store.todos.find((x) => x.id === id);
  if (!t) return null;
  for (const key of ['title', 'note', 'assignee', 'priority']) {
    if (patch[key] !== undefined) t[key] = String(patch[key]);
  }
  if (patch.due !== undefined || patch.due_at !== undefined) {
    const due = parseDue(patch.due ?? patch.due_at);
    t.dueAt = due.dueAt; t.dueText = due.dueText;
  }
  if (patch.status && ['open', 'done'].includes(patch.status)) {
    t.status = patch.status;
    t.completedAt = patch.status === 'done' ? Date.now() : null;
  }
  t.updatedAt = Date.now();
  saveTodos(cfg, store);
  return t;
}

export function completeTodo(cfg, id, scope = null) {
  const t = findTodo(cfg, id, scope);
  if (!t) return null;
  return updateTodo(cfg, id, { status: 'done' });
}

function inScope(t, scope) {
  return !scope || !scope.targetId || (t.scope === scope.scope && t.targetId === scope.targetId);
}
export function findTodo(cfg, id, scope = null) {
  const t = loadTodos(cfg).todos.find((x) => x.id === String(id));
  return t && inScope(t, scope) ? t : null;
}

/** 认领一条未完成待办（可按 id 或标题关键字），可同时设置负责人 */
export function claimTodo(cfg, input = {}) {
  const store = loadTodos(cfg);
  const scope = { scope: input.scope, targetId: input.targetId };
  let t = null;
  if (input.id) t = store.todos.find((x) => x.id === String(input.id) && inScope(x, scope));
  else {
    const kw = String(input.keyword ?? '').trim().toLowerCase();
    if (!kw) return null;
    t = store.todos.find((x) => x.status === 'open'
      && inScope(x, scope)
      && x.title.toLowerCase().includes(kw));
  }
  if (!t || t.status !== 'open') return null;
  const who = String(input.assignee ?? '').trim().slice(0, 100);
  if (who) t.assignee = who;
  t.claimedBy = who || t.assignee || '当前用户';
  t.claimedAt = Date.now();
  t.updatedAt = Date.now();
  saveTodos(cfg, store);
  return t;
}

export function removeTodo(cfg, id) {
  const store = loadTodos(cfg);
  const before = store.todos.length;
  store.todos = store.todos.filter((t) => t.id !== id);
  if (store.todos.length === before) return false;
  saveTodos(cfg, store);
  return true;
}

export function todoReport(cfg, options = {}) {
  const now = options.now ?? Date.now();
  const items = listTodos(cfg, { ...options, status: 'open' });
  const overdue = items.filter((t) => t.dueAt && t.dueAt < now);
  const todayEnd = (() => { const d = new Date(now); d.setHours(23, 59, 59, 999); return d.getTime(); })();
  const today = items.filter((t) => t.dueAt && t.dueAt >= now && t.dueAt <= todayEnd);
  const upcoming = items.filter((t) => !t.dueAt || t.dueAt > todayEnd);
  const format = (t) => `${t.id}｜${t.priority === 'high' ? '🔴' : t.priority === 'low' ? '⚪' : '🟡'} ${t.title}${t.assignee ? ` @${t.assignee}` : ''}${t.claimedBy ? '（已认领）' : ''}${t.dueAt ? `（${formatDue(t)}）` : ''}`;
  const lines = [];
  if (overdue.length) lines.push(`已逾期 ${overdue.length} 项：\n${overdue.slice(0, 15).map((t) => '· ' + format(t)).join('\n')}`);
  if (today.length) lines.push(`今天到期 ${today.length} 项：\n${today.slice(0, 15).map((t) => '· ' + format(t)).join('\n')}`);
  if (upcoming.length) lines.push(`其他待办 ${upcoming.length} 项：\n${upcoming.slice(0, 15).map((t) => '· ' + format(t)).join('\n')}`);
  return { overdue, today, upcoming, text: lines.join('\n\n') || '目前没有未完成待办 ✅' };
}

export const apply = (ctx, config = {}, deps = {}) => {
  const cfg = resolveSettings(config);
  const registry = ctx.get('tools');
  const base = { type: 'object', additionalProperties: false };
  const current = (exec) => deps.resolveTarget?.(exec?.agent) ?? { scope: 'c2c', targetId: '' };
  registry.register({
    name: 'todo_add',
    description: 'Create a todo/task in THIS bot\'s task board. Supports title, due (YYYY-MM-DD HH:MM or ISO or timestamp), assignee, priority high/medium/low, note. Defaults to the current QQ conversation.',
    parameters: { ...base, properties: {
      title: { type: 'string' },
      due: { type: 'string', description: 'Due time, e.g. 2026-12-31 18:00' },
      assignee: { type: 'string', description: 'Owner/assignee name or QQ id' },
      priority: { type: 'string', enum: ['high', 'medium', 'low'] },
      note: { type: 'string' },
    }, required: ['title'] },
    output: textOutput(),
    execute: async (args, exec) => {
      const target = current(exec);
      const t = addTodo(cfg, { ...(args ?? {}), scope: target.scope, targetId: target.targetId, createdBy: exec?.agent?.session?.id });
      return { text: `已添加待办 ${t.id}：${t.title}${t.assignee ? ` @${t.assignee}` : ''}（优先级 ${t.priority}${t.dueAt || t.dueText ? `，截止 ${formatDue(t)}` : ''}）` };
    },
  });
  registry.register({
    name: 'todo_list',
    description: 'List todos/tasks in THIS bot\'s task board. Defaults to the current conversation; set all=true to show every conversation; status=open/done/all.',
    parameters: { ...base, properties: {
      status: { type: 'string', enum: ['open', 'done', 'all'] },
      all: { type: 'boolean' },
      assignee: { type: 'string' },
    } },
    output: textOutput(),
    execute: async (args, exec) => {
      const target = current(exec);
      const items = listTodos(cfg, {
        status: args?.status ?? 'open',
        ...(args?.all ? {} : { scope: target.scope, targetId: target.targetId }),
        assignee: args?.assignee,
      });
      if (items.length === 0) return { text: '没有符合条件的待办。' };
      const lines = [`【待办列表】共 ${items.length} 项`];
      for (const t of items.slice(0, 50)) {
        lines.push(`· ${t.id}｜${t.status === 'done' ? '✅' : '⬜'} ${t.title}${t.assignee ? ` @${t.assignee}` : ''}${t.claimedBy ? '（已认领）' : ''}｜${t.priority}｜${formatDue(t)}`);
      }
      return { text: lines.join('\n') };
    },
  });
  registry.register({
    name: 'todo_done',
    description: 'Mark a todo as completed by id (or keyword in title).',
    parameters: { ...base, properties: { id: { type: 'string' }, keyword: { type: 'string' } } },
    output: textOutput(),
    execute: async (args, exec) => {
      const target = current(exec);
      if (args?.id) {
        const t = completeTodo(cfg, String(args.id), target);
        return { text: t ? `已完成待办 ${t.id}：${t.title}` : `没找到待办 ${args.id}` };
      }
      const kw = String(args?.keyword ?? '').trim().toLowerCase();
      if (!kw) return { text: '请提供待办 id 或关键字。' };
      const match = loadTodos(cfg).todos.find((t) => t.status === 'open' && inScope(t, target) && t.title.toLowerCase().includes(kw));
      if (!match) return { text: `没找到包含「${kw}」的未完成待办。` };
      completeTodo(cfg, match.id, target);
      return { text: `已完成待办 ${match.id}：${match.title}` };
    },
  });
  registry.register({
    name: 'todo_claim',
    description: 'Claim an open todo/task by id or title keyword (sets assignee/claimedBy so others know who owns it). Defaults to the current conversation.',
    parameters: { ...base, properties: {
      id: { type: 'string' },
      keyword: { type: 'string' },
      assignee: { type: 'string', description: 'Name/QQ id of the person claiming it' },
    } },
    output: textOutput(),
    execute: async (args, exec) => {
      const target = current(exec);
      if (!args?.id && !args?.keyword) return { text: '请提供待办 id 或关键字。' };
      const t = claimTodo(cfg, { id: args?.id, keyword: args?.keyword, assignee: args?.assignee, scope: target.scope, targetId: target.targetId });
      return { text: t ? `已认领待办 ${t.id}：${t.title}${t.assignee ? `｜负责人 @${t.assignee}` : ''}${t.dueAt || t.dueText ? `｜截止 ${formatDue(t)}` : ''}` : '没有找到可认领的未完成待办。' };
    },
  });
  registry.register({
    name: 'todo_update',
    description: 'Update a todo: delay/postpone due time, rename, change assignee, priority or status. Use due to set new deadline.',
    parameters: { ...base, properties: {
      id: { type: 'string' },
      title: { type: 'string' },
      due: { type: 'string' },
      assignee: { type: 'string' },
      priority: { type: 'string', enum: ['high', 'medium', 'low'] },
      status: { type: 'string', enum: ['open', 'done'] },
      note: { type: 'string' },
    }, required: ['id'] },
    output: textOutput(),
    execute: async (args, exec) => {
      const target = current(exec);
      if (!findTodo(cfg, args?.id, target)) return { text: `没找到待办 ${args?.id}` };
      const t = updateTodo(cfg, String(args?.id ?? ''), args ?? {});
      return { text: t ? `已更新待办 ${t.id}：${t.title}｜${t.status}${t.dueAt || t.dueText ? `｜${formatDue(t)}` : ''}${t.assignee ? `｜@${t.assignee}` : ''}` : `没找到待办 ${args?.id}` };
    },
  });
  registry.register({
    name: 'todo_remove',
    description: 'Delete a todo by id.',
    parameters: { ...base, properties: { id: { type: 'string' } }, required: ['id'] },
    output: textOutput(),
    execute: async (args, exec) => {
      const target = current(exec);
      if (!findTodo(cfg, args?.id, target)) return { text: `没找到待办 ${args?.id}` };
      return { text: removeTodo(cfg, String(args?.id ?? '')) ? `已删除待办 ${args.id}` : `没找到待办 ${args?.id}` };
    },
  });
  registry.register({
    name: 'todo_report',
    description: 'Show a task board report: overdue, due today, upcoming, and recently completed items for the current conversation (or all=true).',
    parameters: { ...base, properties: { all: { type: 'boolean' } } },
    output: textOutput(),
    execute: async (args, exec) => {
      const target = current(exec);
      const report = todoReport(cfg, args?.all ? {} : { scope: target.scope, targetId: target.targetId });
      return { text: `【待办报告 ${todayKey()}】\n${report.text}` };
    },
  });
  ctx.logger?.info?.(`[qqbot-todo-tool] 已注册待办工具（dir=${cfg.dir}）`);
};
export const __testing = { resolveSettings, loadTodos, addTodo, listTodos, updateTodo, completeTodo, claimTodo, removeTodo, todoReport, parseDue, findTodo };
