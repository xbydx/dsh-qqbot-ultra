/**
 * memory — 长期记忆（用户画像 / 偏好 / 事件 / 群梗）。
 *
 * 存储：<dir>/memory.json（默认 ~/.dsh-qqbot/memory），单文件、纯文本 JSON，便于备份。
 * 每条记忆：{ id, content, subject, kind, tags, importance, createdAt, updatedAt, hits, lastHitAt }
 *   subject  记忆属于谁：QQ 昵称 / OpenID / 群名 / 留空表示全局
 *   kind     fact(事实) | preference(偏好) | event(事件) | profile(画像) | group(群聊记忆)
 *
 * 工具：memory_save / memory_search / memory_profile / memory_list / memory_forget
 * 说明：检索为纯本地关键词 + 二元组 + 重要度 + 时间衰减打分，不依赖向量库与网络。
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';

export const name = 'qqbot-memory-tool';
export const inject = ['tools'];

const TAG = '[qqbot-memory-tool]';
const DEFAULT_DIR = join(homedir(), '.dsh-qqbot', 'memory');
const KINDS = ['fact', 'preference', 'event', 'profile', 'group'];
const DAY_MS = 24 * 60 * 60 * 1000;

const nowIso = () => new Date().toISOString();

function expandHome(p) {
  const s = String(p ?? '').trim();
  if (s === '~') return homedir();
  if (s.startsWith('~/') || s.startsWith('~\\')) return join(homedir(), s.slice(2));
  return s;
}

export function resolveSettings(config) {
  const raw = config && typeof config === 'object' ? config : {};
  return {
    dir: resolve(expandHome(raw.dir ?? DEFAULT_DIR)),
    maxItems: Math.max(50, Number(raw.maxItems ?? 2000)),
    // v0.15.0：按用户/群隔离（默认开；同一会话只召回本会话或旧的未标范围记忆）
    isolation: raw.isolation !== false,
  };
}

const dataFile = (dir) => join(dir, 'memory.json');

export function loadStore(dir) {
  const file = dataFile(dir);
  if (!existsSync(file)) return { version: 1, items: [] };
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    if (parsed && Array.isArray(parsed.items)) return parsed;
  } catch { /* 损坏按空库处理 */ }
  return { version: 1, items: [] };
}

export function saveStore(dir, store) {
  mkdirSync(dir, { recursive: true });
  const file = dataFile(dir);
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(store, null, 1), 'utf8');
  renameSync(tmp, file);
}

const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, '').trim();

function newId(store) {
  const base = `m${Date.now().toString(36)}`;
  let id = base;
  let n = 1;
  while (store.items.some(it => it.id === id)) {
    n += 1;
    id = `${base}${n}`;
  }
  return id;
}

function clip(s, n) {
  const t = String(s ?? '').trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
}

export function saveMemory(store, args, cfg) {
  const content = String(args?.content ?? '').trim();
  if (!content) throw new Error('memory_save: content 不能为空');
  if (content.length > 1000) throw new Error('memory_save: content 超过 1000 字，请拆成多条');
  const kind = KINDS.includes(args?.kind) ? args.kind : 'fact';
  const importance = Math.max(1, Math.min(5, Math.round(Number(args?.importance ?? 3))));
  const subject = String(args?.subject ?? '').trim();
  const tags = Array.isArray(args?.tags) ? [...new Set(args.tags.map(t => String(t).trim()).filter(Boolean))] : [];
  const key = norm(content);
  const scope = String(args?.scope ?? '').trim();
  if (scope) args = { ...args, scope };
  const dup = store.items.find(it => norm(it.content) === key && (!scope || !it.scope || it.scope === scope));
  if (dup) {
    dup.importance = Math.max(dup.importance, importance);
    if (subject) dup.subject = subject;
    if (kind !== 'fact') dup.kind = kind;
    dup.tags = [...new Set([...(dup.tags ?? []), ...tags])];
    dup.updatedAt = nowIso();
    return { item: dup, updated: true };
  }
  const item = {
    id: newId(store),
    content,
    subject,
    kind,
    tags,
    importance,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    hits: 0,
    lastHitAt: null,
    ...(scope ? { scope } : {}),
  };
  store.items.push(item);
  // 超上限时丢弃最不重要且最久未用的旧记忆
  if (store.items.length > cfg.maxItems) {
    store.items.sort((a, b) => (b.importance - a.importance) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
    store.items = store.items.slice(0, cfg.maxItems);
  }
  return { item, updated: false };
}

function tokenize(query) {
  const q = String(query ?? '').toLowerCase().trim();
  if (!q) return [];
  const parts = q.split(/[\s,，。、！!？?；;:：~～"'“”‘’()（）\[\]【】]+/).filter(Boolean);
  const out = new Set();
  for (const p of parts) {
    out.add(p);
    if (p.length >= 3) for (let i = 0; i < p.length - 1; i += 1) out.add(p.slice(i, i + 2));
  }
  return [...out];
}

export function scoreMemory(item, query) {
  const blob = [item.content, item.subject, ...(item.tags ?? [])].join(' ').toLowerCase();
  let score = 0;
  for (const token of tokenize(query)) {
    if (token && blob.includes(token)) score += token.length * 2;
  }
  score += (item.importance ?? 3) * 0.5;
  const days = Math.max(0, (Date.now() - new Date(item.updatedAt ?? 0).getTime()) / DAY_MS);
  score += 1.5 / (1 + days / 30);
  score += Math.log1p(item.hits ?? 0) * 0.3;
  return score;
}

export function searchMemory(store, args) {
  const subject = String(args?.subject ?? '').trim().toLowerCase();
  const kind = KINDS.includes(args?.kind) ? args.kind : '';
  const limit = Math.min(50, Math.max(1, Number(args?.limit) || 6));
  const query = String(args?.query ?? '').trim();
  let pool = store.items.slice();
  const scope = String(args?.scope ?? '').trim();
  if (scope) pool = pool.filter(it => !it.scope || it.scope === scope);
  if (subject) pool = pool.filter(it => String(it.subject ?? '').toLowerCase().includes(subject));
  if (kind) pool = pool.filter(it => it.kind === kind);
  const rows = pool.map(it => ({ item: it, score: query ? scoreMemory(it, query) : ((it.importance ?? 3) + (1.5 / (1 + Math.max(0, (Date.now() - new Date(it.updatedAt ?? 0).getTime()) / DAY_MS) / 30))) }))
    .filter(r => !query || r.score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  for (const r of rows) {
    r.item.hits = (r.item.hits ?? 0) + 1;
    r.item.lastHitAt = nowIso();
  }
  return rows;
}

const fmt = (it) => `[${it.id}] (${it.kind}｜重要度${it.importance}${it.subject ? `｜${it.subject}` : ''}｜${String(it.updatedAt).slice(0, 10)}) ${it.content}${it.tags?.length ? ` #${it.tags.join(' #')}` : ''}`;

const textOut = (toText) => ({
  schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
  render: (_args, value) => [{ type: 'text', text: value.text }],
});

const SAVE_PARAMS = {
  type: 'object',
  properties: {
    content: { type: 'string', description: '要记住的一句话（简洁、独立成句，不要带「用户说」之类的前缀）。' },
    subject: { type: 'string', description: '属于谁：QQ 昵称 / OpenID / 群名；全局信息可留空。' },
    kind: { type: 'string', enum: KINDS, description: '记忆类型：fact 事实 / preference 偏好 / event 事件 / profile 画像 / group 群聊记忆。' },
    tags: { type: 'array', items: { type: 'string' }, description: '关键词标签。' },
    importance: { type: 'integer', minimum: 1, maximum: 5, description: '重要度 1-5，默认 3。' },
  },
  required: ['content'],
  additionalProperties: false,
};

const SEARCH_PARAMS = {
  type: 'object',
  properties: {
    query: { type: 'string', description: '想回忆的内容/关键词。' },
    subject: { type: 'string', description: '只看某个人或某个群的记忆（可选）。' },
    kind: { type: 'string', enum: KINDS, description: '按类型过滤（可选）。' },
    limit: { type: 'integer', minimum: 1, maximum: 50, description: '返回条数，默认 6。' },
  },
  required: ['query'],
  additionalProperties: false,
};

const PROFILE_PARAMS = {
  type: 'object',
  properties: {
    subject: { type: 'string', description: '要查看画像的人或群（昵称/OpenID/群名）。' },
    limit: { type: 'integer', minimum: 1, maximum: 100, description: '最多返回多少条，默认 30。' },
  },
  required: ['subject'],
  additionalProperties: false,
};

const LIST_PARAMS = {
  type: 'object',
  properties: {
    subject: { type: 'string' },
    kind: { type: 'string', enum: KINDS },
    limit: { type: 'integer', minimum: 1, maximum: 200 },
  },
  additionalProperties: false,
};

const FORGET_PARAMS = {
  type: 'object',
  properties: { id: { type: 'string', description: '要忘记的记忆 id（memory_search 结果里方括号中的内容）。' } },
  required: ['id'],
  additionalProperties: false,
};

export const apply = (ctx, config = {}, deps = {}) => {
  const registry = ctx.get('tools');
  if (typeof registry?.register !== 'function') {
    ctx.logger?.warn(`${TAG} tools 服务不可用，工具未注册`);
    return;
  }
  const cfg = resolveSettings(config);
  // v0.15.0：当前 QQ 会话范围（group:群 / c2c:用户）；isolation=false 时返回空串（全局共享）
  const scopeOf = (exec) => {
    if (!cfg.isolation) return '';
    try {
      const target = deps.resolveTarget?.(exec?.agent) ?? deps.manager?.findByAgent?.(exec?.agent)?.replyTarget;
      if (target && (target.scope === 'group' || target.scope === 'c2c') && target.targetId) return `${target.scope}:${target.targetId}`;
    } catch { /* 忽略 */ }
    return '';
  };
  const inScope = (it, scope) => !scope || !it.scope || it.scope === scope;

  registry.register({
    name: 'memory_save',
    description: 'Save one long-term memory (user profile fact, preference, event, group lore). Call this when the user shares something worth remembering for future conversations (name, birthday, likes/dislikes, plans, promises, recurring inside jokes). Content must be one self-contained sentence; duplicates are merged by text.',
    parameters: SAVE_PARAMS,
    output: textOut(v => v.text),
    execute: async (args, exec) => {
      const store = loadStore(cfg.dir);
      const { item, updated } = saveMemory(store, { ...(args ?? {}), scope: scopeOf(exec) }, cfg);
      saveStore(cfg.dir, store);
      return { text: `${updated ? '已合并到已有记忆' : '已记住'}：${fmt(item)}` };
    },
  });

  registry.register({
    name: 'memory_search',
    description: 'Search long-term memory by keyword or question. Returns ranked memories with id and labels. Use before answering anything about past chats, people, preferences or group history.',
    parameters: SEARCH_PARAMS,
    output: textOut(v => v.text),
    execute: async (args, exec) => {
      const store = loadStore(cfg.dir);
      if (store.items.length === 0) return { text: '记忆库还是空的。' };
      const rows = searchMemory(store, { ...(args ?? {}), scope: scopeOf(exec) });
      if (rows.length === 0) return { text: `没有找到与「${args?.query ?? ''}」相关的记忆。` };
      saveStore(cfg.dir, store);
      return { text: ['找到这些记忆：', ...rows.map(r => `- ${fmt(r.item)}`)].join('\n') };
    },
  });

  registry.register({
    name: 'memory_profile',
    description: 'Show everything remembered about one person or group (profile summary). Use when you need to recall who someone is before replying.',
    parameters: PROFILE_PARAMS,
    output: textOut(v => v.text),
    execute: async (args, exec) => {
      const store = loadStore(cfg.dir);
      const scope = scopeOf(exec);
      const subject = String(args?.subject ?? '').trim().toLowerCase();
      const limit = Math.min(100, Math.max(1, Number(args?.limit) || 30));
      const rows = store.items.filter(it => inScope(it, scope) && String(it.subject ?? '').toLowerCase().includes(subject))
        .sort((a, b) => (b.importance - a.importance) || String(b.updatedAt).localeCompare(String(a.updatedAt)))
        .slice(0, limit);
      if (rows.length === 0) return { text: `还没有关于「${args?.subject ?? ''}」的记忆。` };
      return { text: [`关于「${args?.subject ?? ''}」共 ${rows.length} 条记忆：`, ...rows.map(it => `- ${fmt(it)}`)].join('\n') };
    },
  });

  registry.register({
    name: 'memory_list',
    description: 'List long-term memories, optionally filtered by subject or kind.',
    parameters: LIST_PARAMS,
    output: textOut(v => v.text),
    execute: async (args, exec) => {
      const store = loadStore(cfg.dir);
      const scope = scopeOf(exec);
      const visible = store.items.filter(it => inScope(it, scope));
      if (visible.length === 0) return { text: '记忆库为空。' };
      const subject = String(args?.subject ?? '').trim().toLowerCase();
      const kind = KINDS.includes(args?.kind) ? args.kind : '';
      const limit = Math.min(200, Math.max(1, Number(args?.limit) || 30));
      const rows = visible
        .filter(it => (!subject || String(it.subject ?? '').toLowerCase().includes(subject)) && (!kind || it.kind === kind))
        .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
        .slice(0, limit);
      if (rows.length === 0) return { text: '没有符合条件的记忆。' };
      return { text: [`共 ${visible.length} 条本会话可见记忆，显示 ${rows.length} 条：`, ...rows.map(it => `- ${fmt(it)}`)].join('\n') };
    },
  });

  registry.register({
    name: 'memory_forget',
    description: 'Delete one memory by id (use when the user asks you to forget something).',
    parameters: FORGET_PARAMS,
    output: textOut(v => v.text),
    execute: async (args) => {
      const store = loadStore(cfg.dir);
      const pos = store.items.findIndex(it => it.id === args?.id);
      if (pos < 0) return { text: `没有找到记忆 ${args?.id}` };
      const [item] = store.items.splice(pos, 1);
      saveStore(cfg.dir, store);
      return { text: `已忘记：${clip(item.content, 60)}` };
    },
  });

  const ready = `${TAG} memory_save / memory_search / memory_profile / memory_list / memory_forget 已注册（目录 ${cfg.dir}）`;
  console.log(ready);
  ctx.logger?.info(ready);
};

export const __testing = { resolveSettings, loadStore, saveMemory, searchMemory, scoreMemory };