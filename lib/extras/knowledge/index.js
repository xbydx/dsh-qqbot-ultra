/**
 * knowledge — 本地知识库问答（RAG）：上传文本/文件/网页入库，按机器人隔离，检索返回引用来源。
 * 存储：<dir>/knowledge.json（由 core 传入 resolveBotDataDir('knowledge', appId)）。
 */
import { execFile } from 'node:child_process';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { expandHome, readJson, writeJson, textOutput } from '../common.js';
import { fetchReadable } from '../web-extract.js';

export const name = 'qqbot-knowledge-tool';
export const inject = ['tools'];
const execFileAsync = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const EXTRACT_PY = join(HERE, 'extract_text.py');

export function resolveSettings(config = {}) {
  const r = config && typeof config === 'object' ? config : {};
  return {
    dir: resolve(expandHome(r.dir || join(process.env.HOME || process.env.USERPROFILE || '.', '.dsh-qqbot', 'knowledge'))),
    chunkSize: Math.max(200, Math.min(2000, Number(r.chunkSize ?? 600) || 600)),
    topK: Math.max(1, Math.min(10, Number(r.topK ?? 4) || 4)),
    maxChars: Math.max(10000, Math.min(2000000, Number(r.maxChars ?? 300000) || 300000)),
    pythonBin: String(r.pythonBin ?? process.env.QQBOT_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3')),
  };
}

function storeFile(cfg) { return join(cfg.dir, 'knowledge.json'); }

export function loadStore(cfg) {
  const raw = readJson(storeFile(cfg), { docs: [] });
  return { docs: Array.isArray(raw.docs) ? raw.docs : [] };
}

function saveStore(cfg, store) {
  writeJson(storeFile(cfg), store);
}

export function chunkText(text, size = 600) {
  const clean = String(text ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
  if (!clean) return [];
  const paragraphs = clean.split(/\n{2,}/).map((s) => s.trim()).filter(Boolean);
  const chunks = [];
  let buf = '';
  const flush = () => {
    if (buf.trim()) chunks.push(buf.trim());
    buf = '';
  };
  for (const para of paragraphs.length ? paragraphs : [clean]) {
    if (para.length > size) {
      flush();
      for (let i = 0; i < para.length; i += size) {
        const piece = para.slice(i, i + size);
        if (piece.trim()) chunks.push(piece.trim());
      }
      continue;
    }
    if ((buf + '\n\n' + para).trim().length > size) flush();
    buf = buf ? `${buf}\n\n${para}` : para;
  }
  flush();
  return chunks;
}

export function tokenize(text) {
  const s = String(text ?? '').toLowerCase();
  const terms = [];
  const latin = s.match(/[a-z0-9_]{2,}/g) ?? [];
  terms.push(...latin);
  const cjkRuns = s.match(/[\u3400-\u9fff]+/g) ?? [];
  for (const run of cjkRuns) {
    for (let i = 0; i < run.length; i += 1) {
      terms.push(run[i]);
      if (i + 1 < run.length) terms.push(run.slice(i, i + 2));
    }
  }
  return terms;
}

export async function extractFileText(filePath, cfg) {
  const abs = resolve(expandHome(filePath));
  if (!existsSync(abs)) throw new Error(`找不到文件：${abs}`);
  const ext = extname(abs).toLowerCase();
  const simple = ['.txt', '.md', '.markdown', '.csv', '.json', '.log', '.html', '.htm', '.xml', '.yaml', '.yml'];
  if (simple.includes(ext)) {
    const raw = await readFile(abs, 'utf8').catch(() => readFile(abs, 'latin1'));
    if (ext === '.html' || ext === '.htm') return raw.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return raw;
  }
  const { stdout } = await execFileAsync(cfg.pythonBin, [EXTRACT_PY, abs, String(cfg.maxChars)], { timeout: 120000, maxBuffer: 32 * 1024 * 1024, windowsHide: true });
  return String(stdout ?? '').trim();
}

export async function addDocument(cfg, args = {}) {
  const titleArg = String(args.title ?? '').trim();
  let text = String(args.text ?? '').trim();
  let source = String(args.source ?? '').trim();
  let type = 'text';
  let title = titleArg;
  if (!text && args.file_path) {
    const abs = resolve(expandHome(args.file_path));
    text = await extractFileText(abs, cfg);
    source = source || abs;
    type = 'file';
    title = title || abs.split(/[\\/]/).pop() || '本地文件';
  }
  if (!text && args.url) {
    const page = await fetchReadable(args.url, { maxChars: cfg.maxChars });
    text = page.text;
    source = source || page.url;
    type = 'web';
    title = title || page.title || page.url;
  }
  if (!text) throw new Error('knowledge_add 需要提供 text、file_path 或 url 之一');
  if (text.length > cfg.maxChars) text = text.slice(0, cfg.maxChars);
  const chunks = chunkText(text, cfg.chunkSize);
  if (chunks.length === 0) throw new Error('没有提取到可用文本');
  const store = loadStore(cfg);
  const replace = args.replace !== false;
  let prev = null;
  if (replace && source) prev = store.docs.find((d) => d.source === source) ?? null;
  const doc = {
    id: prev?.id ?? `kn-${randomUUID().slice(0, 10)}`,
    title: title || '未命名文档',
    source: source || '手动输入',
    type,
    tags: Array.isArray(args.tags) ? args.tags.map(String).filter(Boolean) : [],
    addedAt: prev?.addedAt ?? Date.now(),
    updatedAt: Date.now(),
    chars: text.length,
    chunks: chunks.map((c, i) => ({ i, text: c })),
  };
  if (prev) store.docs = store.docs.filter((d) => d.id !== prev.id);
  store.docs.push(doc);
  saveStore(cfg, store);
  return doc;
}

export function searchKnowledge(cfg, query, topK = cfg.topK) {
  const q = String(query ?? '').trim();
  if (!q) return [];
  const store = loadStore(cfg);
  const qTerms = [...new Set(tokenize(q))];
  if (qTerms.length === 0) return [];
  const qLower = q.toLowerCase();
  const ranked = [];
  for (const doc of store.docs) {
    for (const ch of doc.chunks ?? []) {
      const lower = String(ch.text ?? '').toLowerCase();
      let score = 0;
      for (const t of qTerms) {
        let count = 0; let idx = lower.indexOf(t);
        while (idx !== -1) { count += 1; idx = lower.indexOf(t, idx + t.length); }
        if (count > 0) score += (1 + Math.log(count)) * (t.length >= 2 ? 1.6 : 1);
      }
      if (lower.includes(qLower)) score += 6;
      if (String(doc.title ?? '').toLowerCase().includes(qLower)) score += 4;
      for (const tag of doc.tags ?? []) if (qLower.includes(String(tag).toLowerCase())) score += 2;
      if (score > 0) ranked.push({ score, docId: doc.id, title: doc.title, source: doc.source, chunkIndex: ch.i, text: ch.text });
    }
  }
  ranked.sort((a, b) => b.score - a.score);
  return ranked.slice(0, Math.max(1, Math.min(10, Number(topK) || cfg.topK)));
}

export function buildKnowledgeContext(hits) {
  if (!hits?.length) return '';
  const lines = ['[知识库检索结果]'];
  hits.forEach((h, i) => {
    lines.push(`[${i + 1}]《${h.title}》来源：${h.source}（片段 #${h.chunkIndex + 1}）`);
    lines.push(String(h.text).replace(/\s+/g, ' ').slice(0, 700));
  });
  lines.push('[请优先依据以上资料回答；引用时标注 [1] 这样的编号与来源标题]');
  return lines.join('\n');
}

export const apply = (ctx, config = {}) => {
  const cfg = resolveSettings(config);
  const registry = ctx.get('tools');
  const base = { type: 'object', additionalProperties: false };
  registry.register({
    name: 'knowledge_add',
    description: 'Add a document to THIS bot\'s local knowledge base (RAG). Supply text directly, a local file path (txt/md/docx/pptx/xlsx/pdf/html), or a webpage URL. Files are extracted to plain text, chunked and indexed per bot. Use when user says 把这个存进知识库/学习这份资料. Returns document id, title, chunk count.',
    parameters: { ...base, properties: {
      title: { type: 'string', description: 'Document title' },
      text: { type: 'string', description: 'Raw text content' },
      file_path: { type: 'string', description: 'Local file path' },
      url: { type: 'string', description: 'Web page URL' },
      tags: { type: 'array', items: { type: 'string' } },
      replace: { type: 'boolean', description: 'Replace existing doc with same source (default true)' },
      source: { type: 'string' },
    } },
    output: textOutput(),
    execute: async (args) => {
      const doc = await addDocument(cfg, args ?? {});
      return { text: `已加入知识库：${doc.title}（${doc.chunks.length} 个片段，约 ${doc.chars} 字，id=${doc.id}，来源：${doc.source}）` };
    },
  });
  registry.register({
    name: 'knowledge_search',
    description: 'Search THIS bot\'s local knowledge base. Always use this when the user asks about documents they uploaded or saved to 知识库; returns top matching excerpts with title + source citations.',
    parameters: { ...base, properties: {
      query: { type: 'string' },
      top_k: { type: 'number', description: 'How many chunks (1-10)' },
    }, required: ['query'] },
    output: textOutput(),
    execute: async (args) => {
      const hits = searchKnowledge(cfg, args?.query, args?.top_k);
      if (hits.length === 0) return { text: '知识库里没有找到相关内容。可以先让用户用 knowledge_add 上传资料。' };
      const lines = ['【知识库检索结果】'];
      hits.forEach((h, i) => {
        lines.push(`[${i + 1}]《${h.title}》｜来源：${h.source}｜片段 #${h.chunkIndex + 1}`);
        lines.push(h.text.replace(/\s+/g, ' ').slice(0, 900));
      });
      return { text: lines.join('\n') };
    },
  });
  registry.register({
    name: 'knowledge_list',
    description: 'List documents in THIS bot\'s local knowledge base.',
    parameters: { ...base, properties: {} },
    output: textOutput(),
    execute: async () => {
      const store = loadStore(cfg);
      if (store.docs.length === 0) return { text: '知识库还是空的。' };
      const lines = [`【知识库文档】共 ${store.docs.length} 篇`];
      for (const d of store.docs) {
        lines.push(`· ${d.id}｜${d.title}｜${d.chunks?.length ?? 0} 片段｜${d.chars} 字｜${d.type}｜${d.source}`);
      }
      return { text: lines.join('\n') };
    },
  });
  registry.register({
    name: 'knowledge_remove',
    description: 'Remove a document from THIS bot\'s local knowledge base by id, or by title/source keyword.',
    parameters: { ...base, properties: {
      id: { type: 'string' },
      keyword: { type: 'string', description: 'Match title or source' },
    } },
    output: textOutput(),
    execute: async (args) => {
      const store = loadStore(cfg);
      const id = String(args?.id ?? '').trim();
      const kw = String(args?.keyword ?? '').trim().toLowerCase();
      const targets = store.docs.filter((d) => (id && d.id === id) || (!id && kw && (`${d.title} ${d.source}`.toLowerCase().includes(kw))));
      if (targets.length === 0) return { text: '没有找到要删除的知识库文档。' };
      const ids = new Set(targets.map((d) => d.id));
      store.docs = store.docs.filter((d) => !ids.has(d.id));
      saveStore(cfg, store);
      return { text: `已删除 ${targets.length} 篇：${targets.map((d) => d.title).join('、')}` };
    },
  });
  registry.register({
    name: 'knowledge_stats',
    description: 'Show knowledge base statistics (documents, chunks, characters).',
    parameters: { ...base, properties: {} },
    output: textOutput(),
    execute: async () => {
      const store = loadStore(cfg);
      const chunks = store.docs.reduce((n, d) => n + (d.chunks?.length ?? 0), 0);
      const chars = store.docs.reduce((n, d) => n + (d.chars ?? 0), 0);
      return { text: `知识库统计：${store.docs.length} 篇文档，${chunks} 个片段，约 ${chars} 字。存储目录：${cfg.dir}` };
    },
  });
  ctx.logger?.info?.(`[qqbot-knowledge-tool] 已注册知识库工具（dir=${cfg.dir}）`);
};
export const __testing = { resolveSettings, chunkText, loadStore, addDocument, searchKnowledge, tokenize };
