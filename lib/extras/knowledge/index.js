/**
 * knowledge — 本地知识库问答（RAG）：上传文本/文件/网页入库，按机器人隔离，检索返回引用来源。
 * 存储：<dir>/knowledge.json（由 core 传入 resolveBotDataDir('knowledge', appId)）。
 */
import { execFile } from 'node:child_process';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync, renameSync, rmSync, copyFileSync, unlinkSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { expandHome, readJson, writeJson, textOutput, completeText, formatBytes } from '../common.js';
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


// ── v0.19.0：AI 知识库文件管理（本地文件夹 + 上传/删除/自动解析 + AI 分类整理）──
const FILES_SUBDIR = 'files';
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const MAX_ORGANIZE_FOLDER_DEPTH = 3;
const ALLOWED_FILE_EXTS = new Set([
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.log', '.html', '.htm', '.xml', '.yaml', '.yml',
  '.docx', '.pptx', '.xlsx', '.pdf', '.rtf', '.odt', '.ods', '.odp',
]);

function managerMetaFile(cfg) { return join(cfg.dir, 'manager.json'); }

export function loadManagerMeta(cfg) {
  const raw = readJson(managerMetaFile(cfg), {});
  return {
    prefs: {
      autoParse: raw?.prefs?.autoParse !== false,
      autoOrganize: raw?.prefs?.autoOrganize !== false,
    },
    files: raw && typeof raw.files === 'object' && !Array.isArray(raw.files) ? raw.files : {},
  };
}

export function saveManagerMeta(cfg, meta) { writeJson(managerMetaFile(cfg), meta); }

export function setManagerPrefs(cfg, patch = {}) {
  const meta = loadManagerMeta(cfg);
  if (patch.autoParse !== undefined) meta.prefs.autoParse = Boolean(patch.autoParse);
  if (patch.autoOrganize !== undefined) meta.prefs.autoOrganize = Boolean(patch.autoOrganize);
  saveManagerMeta(cfg, meta);
  return meta.prefs;
}

export function filesRoot(cfg) {
  const dir = join(cfg.dir, FILES_SUBDIR);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function normalizeRelPath(rel) {
  const s = String(rel ?? '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!s) return '';
  const parts = s.split('/').filter(Boolean);
  for (const part of parts) {
    if (part === '.' || part === '..' || /[\x00-\x1f<>:"|?*]/.test(part)) throw new Error(`非法路径：${rel}`);
  }
  return parts.join('/');
}

export function resolveKnowledgePath(cfg, rel = '') {
  const root = filesRoot(cfg);
  const clean = normalizeRelPath(rel);
  const abs = clean ? resolve(root, clean) : root;
  const r = relative(root, abs);
  if (r.startsWith('..') || isAbsolute(r)) throw new Error('路径越界');
  return { root, rel: clean, abs };
}

function sanitizeFileName(raw) {
  const base = String(raw ?? '').trim().split(/[\\/]/).pop() || '';
  let clean = base.replace(/[\x00-\x1f<>:"|?*]/g, '_').replace(/^\.+/, '').trim();
  if (!clean) clean = '未命名文件';
  return clean.slice(0, 180);
}

function sanitizeFolderName(raw) {
  const clean = String(raw ?? '').trim().replace(/[\x00-\x1f<>:"|?*]/g, '_').replace(/^\.+/, '').replace(/[. ]+$/g, '').trim();
  return clean.slice(0, 60);
}

function sanitizeFolderPath(raw) {
  const parts = String(raw ?? '').trim().replace(/\\/g, '/').split('/').map((s) => sanitizeFolderName(s)).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.some((p) => p === '..' || p === '.')) throw new Error('非法分类目录');
  return parts.slice(0, MAX_ORGANIZE_FOLDER_DEPTH).join('/');
}

function uniqueFilePath(dirAbs, fileName) {
  const clean = sanitizeFileName(fileName);
  let candidate = join(dirAbs, clean);
  if (!existsSync(candidate)) return { fileName: clean, abs: candidate };
  const ext = extname(clean);
  const stem = clean.slice(0, clean.length - ext.length) || '文件';
  for (let i = 1; i < 1000; i += 1) {
    const name = `${stem} (${i})${ext}`;
    candidate = join(dirAbs, name);
    if (!existsSync(candidate)) return { fileName: name, abs: candidate };
  }
  const name = `${stem} (${Date.now()})${ext}`;
  return { fileName: name, abs: join(dirAbs, name) };
}

function ensureDirInside(cfg, relDir) {
  const target = resolveKnowledgePath(cfg, relDir);
  if (existsSync(target.abs)) {
    if (!statSync(target.abs).isDirectory()) throw new Error(`不是文件夹：${target.rel}`);
    return target;
  }
  mkdirSync(target.abs, { recursive: true });
  return target;
}

/** 列出知识库文件目录（顶部路径 + 文件夹 + 文件详情 + 解析状态） */
export function listKnowledgeDir(cfg, rel = '') {
  const { root, rel: cleanRel, abs } = resolveKnowledgePath(cfg, rel);
  if (!existsSync(abs)) throw new Error(`文件夹不存在：${cleanRel || '/'}`);
  const st = statSync(abs);
  if (!st.isDirectory()) throw new Error(`不是文件夹：${cleanRel || '/'}`);
  const meta = loadManagerMeta(cfg);
  const store = loadStore(cfg);
  const docBySource = new Map(store.docs.map((d) => [resolve(String(d.source || '')), d]));
  const folders = [];
  const files = [];
  for (const name of readdirSync(abs)) {
    if (name.startsWith('.')) continue;
    const childRel = cleanRel ? `${cleanRel}/${name}` : name;
    const childAbs = join(abs, name);
    let cst;
    try { cst = statSync(childAbs); } catch { continue; }
    if (cst.isDirectory()) {
      folders.push({ name, path: childRel, mtime: cst.mtimeMs });
      continue;
    }
    const doc = docBySource.get(resolve(childAbs));
    const m = meta.files[childRel];
    const status = doc ? 'parsed' : (m?.status === 'error' ? 'error' : (m?.status === 'pending' ? 'pending' : 'unparsed'));
    files.push({
      name,
      path: childRel,
      size: cst.size,
      mtime: cst.mtimeMs,
      ext: extname(name).toLowerCase(),
      status,
      parsed: Boolean(doc),
      docId: doc?.id ?? m?.docId ?? null,
      chunks: doc?.chunks?.length ?? m?.chunks ?? 0,
      chars: doc?.chars ?? m?.chars ?? 0,
      title: doc?.title ?? m?.title ?? '',
      tags: Array.isArray(doc?.tags) ? doc.tags : (Array.isArray(m?.tags) ? m.tags : []),
      category: m?.category ?? (cleanRel || ''),
      error: m?.error ?? '',
      parsedAt: m?.parsedAt ?? null,
    });
  }
  folders.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  files.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  return {
    root,
    dir: cleanRel,
    absPath: abs,
    parent: cleanRel ? cleanRel.split('/').slice(0, -1).join('/') : null,
    folders,
    files,
    prefs: meta.prefs,
    docCount: store.docs.length,
  };
}

export function makeKnowledgeDir(cfg, parentRel = '', name = '') {
  const folder = sanitizeFolderName(name);
  if (!folder) throw new Error('文件夹名称不能为空');
  const parent = ensureDirInside(cfg, parentRel);
  const rel = parent.rel ? `${parent.rel}/${folder}` : folder;
  const abs = join(parent.abs, folder);
  if (existsSync(abs)) throw new Error(`文件夹已存在：${rel}`);
  mkdirSync(abs, { recursive: true });
  return { path: rel, name: folder, parent: parent.rel };
}

/** 提取并索引知识库目录中的某个文件；成功/失败都写入 manager.json */
export async function parseKnowledgeFile(cfg, rel, args = {}) {
  const info = resolveKnowledgePath(cfg, rel);
  if (!info.rel) throw new Error('缺少要解析的文件路径');
  if (!existsSync(info.abs) || !statSync(info.abs).isFile()) throw new Error(`文件不存在：${info.rel}`);
  const meta = loadManagerMeta(cfg);
  meta.files[info.rel] = { ...(meta.files[info.rel] || {}), status: 'pending', updatedAt: Date.now() };
  saveManagerMeta(cfg, meta);
  try {
    const doc = await addDocument(cfg, { file_path: info.abs, source: info.abs, title: args.title || basename(info.rel), tags: args.tags || [], replace: true });
    const next = loadManagerMeta(cfg);
    next.files[info.rel] = {
      ...(next.files[info.rel] || {}),
      status: 'parsed',
      docId: doc.id,
      chunks: doc.chunks.length,
      chars: doc.chars,
      title: doc.title,
      tags: doc.tags ?? [],
      parsedAt: Date.now(),
      updatedAt: Date.now(),
      error: '',
    };
    saveManagerMeta(cfg, next);
    return { path: info.rel, docId: doc.id, title: doc.title, chunks: doc.chunks.length, chars: doc.chars, tags: doc.tags ?? [] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const next = loadManagerMeta(cfg);
    next.files[info.rel] = { ...(next.files[info.rel] || {}), status: 'error', error: message.slice(0, 500), updatedAt: Date.now() };
    saveManagerMeta(cfg, next);
    throw err;
  }
}

function fallbackCategoryFor(fileName) {
  const ext = extname(fileName).toLowerCase();
  if (['.doc', '.docx', '.txt', '.md', '.markdown', '.rtf', '.odt'].includes(ext)) return '文档';
  if (['.xls', '.xlsx', '.csv', '.tsv', '.ods'].includes(ext)) return '表格';
  if (['.ppt', '.pptx', '.odp'].includes(ext)) return '演示';
  if (ext === '.pdf') return 'PDF';
  if (['.html', '.htm'].includes(ext)) return '网页';
  if (['.json', '.xml', '.yaml', '.yml'].includes(ext)) return '数据';
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'].includes(ext)) return '图片';
  return '其他';
}

function existingFolders(cfg, max = 40) {
  const root = filesRoot(cfg);
  const out = [];
  const walk = (abs, rel, depth) => {
    if (out.length >= max || depth > 2) return;
    let names = [];
    try { names = readdirSync(abs); } catch { return; }
    for (const name of names) {
      if (name.startsWith('.')) continue;
      const childAbs = join(abs, name);
      let st; try { st = statSync(childAbs); } catch { continue; }
      if (!st.isDirectory()) continue;
      const childRel = rel ? `${rel}/${name}` : name;
      out.push(childRel);
      if (out.length < max) walk(childAbs, childRel, depth + 1);
    }
  };
  walk(root, '', 1);
  return out;
}

function parseJsonObject(text) {
  const raw = String(text ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
  try { return JSON.parse(raw); } catch { /* try extracting first object */ }
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(raw.slice(start, end + 1)); } catch { /* ignore */ }
  }
  return null;
}

async function classifyFileWithLlm(ctx, cfg, info, doc) {
  if (!ctx) return null;
  const snippet = (doc?.chunks ?? []).slice(0, 2).map((c) => String(c.text || '')).join('\n').slice(0, 1800);
  const folders = existingFolders(cfg);
  const prompt = `你是知识库文件管理员。请根据文件名与内容，为这个文件选择最合适的本地文件夹分类，并给出 1~4 个标签。\n要求：\n- 只输出 JSON，不要解释：{"folder":"分类或 分类/子类","tags":["标签1","标签2"]}\n- folder 可以用已有文件夹，也可以新建一个简短的中文分类（最多两级，如 工作/合同、学习/物理、财务、技术资料）；不要用特殊符号或 ..\n- 分类要稳定、通用，同类文件尽量归到同一文件夹。\n已有文件夹：${folders.length ? folders.join('、') : '（暂无）'}\n文件名：${basename(info.rel)}\n${doc?.title ? `标题：${doc.title}\n` : ''}内容节选：\n${snippet || '（无正文，可按扩展名与文件名判断）'}`;
  const res = await completeText(ctx, prompt, { maxTokens: 300, timeoutMs: 30000, plugin: 'qqbot-knowledge' });
  if (!res.ok || !res.text) return null;
  const obj = parseJsonObject(res.text);
  if (!obj || typeof obj.folder !== 'string') return null;
  const folder = sanitizeFolderPath(obj.folder);
  if (!folder) return null;
  const tags = Array.isArray(obj.tags) ? obj.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 6) : [];
  return { folder, tags };
}

/**
 * 让 AI（或兜底规则）对文件分类整理：在本地知识库目录新建分类文件夹并移动文件、更新索引来源与标签。
 * opts.folder 显式指定时不调用模型；否则调用 LLM，失败回退按扩展名分类。
 */
export async function organizeKnowledgeFile(cfg, rel, opts = {}) {
  const info = resolveKnowledgePath(cfg, rel);
  if (!info.rel) throw new Error('缺少要整理的文件路径');
  if (!existsSync(info.abs) || !statSync(info.abs).isFile()) throw new Error(`文件不存在：${info.rel}`);
  let store = loadStore(cfg);
  let doc = store.docs.find((d) => resolve(String(d.source || '')) === resolve(info.abs)) ?? null;
  if (!doc && opts.autoParse !== false) {
    try { await parseKnowledgeFile(cfg, info.rel); } catch { /* 未解析文件也允许仅按文件名分类 */ }
    store = loadStore(cfg);
    doc = store.docs.find((d) => resolve(String(d.source || '')) === resolve(info.abs)) ?? null;
  }
  let targetFolder = '';
  let tags = Array.isArray(opts.tags) ? opts.tags.map((t) => String(t).trim()).filter(Boolean) : [];
  let llmUsed = false;
  if (typeof opts.folder === 'string' && opts.folder.trim() !== '') {
    targetFolder = sanitizeFolderPath(opts.folder);
  } else {
    let cls = null;
    try { cls = await classifyFileWithLlm(opts.ctx, cfg, info, doc); } catch { cls = null; }
    if (cls?.folder) {
      targetFolder = cls.folder;
      llmUsed = true;
      tags = [...new Set([...tags, ...(cls.tags || [])])];
    } else {
      targetFolder = fallbackCategoryFor(info.rel);
      tags = [...new Set([...tags, targetFolder])];
    }
  }
  const curDir = info.rel.split('/').slice(0, -1).join('/');
  let newRel = info.rel;
  let newAbs = info.abs;
  if (targetFolder && targetFolder !== curDir) {
    const destDir = ensureDirInside(cfg, targetFolder);
    const unique = uniqueFilePath(destDir.abs, basename(info.rel));
    try { renameSync(info.abs, unique.abs); }
    catch {
      copyFileSync(info.abs, unique.abs);
      unlinkSync(info.abs);
    }
    newRel = targetFolder ? `${targetFolder}/${unique.fileName}` : unique.fileName;
    newAbs = unique.abs;
  }
  // 更新 manager.json 元数据
  const meta = loadManagerMeta(cfg);
  const prev = meta.files[info.rel] || {};
  delete meta.files[info.rel];
  meta.files[newRel] = {
    ...prev,
    status: prev.status === 'parsed' || doc ? 'parsed' : (prev.status || 'pending'),
    docId: doc?.id ?? prev.docId ?? null,
    chunks: doc?.chunks?.length ?? prev.chunks ?? 0,
    chars: doc?.chars ?? prev.chars ?? 0,
    title: doc?.title ?? prev.title ?? basename(newRel),
    tags,
    category: targetFolder,
    updatedAt: Date.now(),
    organizedAt: Date.now(),
    organizedBy: llmUsed ? 'llm' : (opts.folder ? 'manual' : 'fallback'),
  };
  saveManagerMeta(cfg, meta);
  // 更新知识库索引中的来源路径与标签（保证检索引用指向新位置）
  if (doc) {
    doc.source = newAbs;
    doc.tags = [...new Set([...(Array.isArray(doc.tags) ? doc.tags : []), ...tags])];
    doc.updatedAt = Date.now();
    saveStore(cfg, store);
  }
  return {
    moved: newRel !== info.rel,
    path: newRel,
    previousPath: info.rel,
    folder: targetFolder || curDir,
    tags,
    title: doc?.title ?? basename(newRel),
    docId: doc?.id ?? null,
    llmUsed,
    fallback: !llmUsed && !(typeof opts.folder === 'string' && opts.folder.trim() !== ''),
  };
}

/** 删除知识库文件/文件夹（同步清理知识库索引与元数据） */
export function deleteKnowledgePath(cfg, rel) {
  const info = resolveKnowledgePath(cfg, rel);
  if (!info.rel) throw new Error('不能删除知识库根目录');
  if (!existsSync(info.abs)) throw new Error(`路径不存在：${info.rel}`);
  const st = statSync(info.abs);
  const store = loadStore(cfg);
  const meta = loadManagerMeta(cfg);
  const prefix = `${info.abs}${sep}`;
  const matchDoc = (d) => {
    const src = resolve(String(d.source || ''));
    return st.isDirectory() ? (src === info.abs || src.startsWith(prefix)) : src === info.abs;
  };
  const removedDocs = store.docs.filter(matchDoc).length;
  store.docs = store.docs.filter((d) => !matchDoc(d));
  saveStore(cfg, store);
  const prefixRel = `${info.rel}/`;
  for (const key of Object.keys(meta.files)) {
    if (key === info.rel || key.startsWith(prefixRel)) delete meta.files[key];
  }
  saveManagerMeta(cfg, meta);
  if (st.isDirectory()) {
    rmSync(info.abs, { recursive: true, force: true });
    return { deleted: 'folder', path: info.rel, docsRemoved: removedDocs };
  }
  unlinkSync(info.abs);
  return { deleted: 'file', path: info.rel, docsRemoved: removedDocs };
}

/**
 * 把上传/网盘下载得到的 Buffer 存入知识库目录，并按勾选自动解析、AI 自动分类整理。
 */
export async function ingestKnowledgeBuffer(cfg, args = {}) {
  const buffer = Buffer.isBuffer(args.buffer) ? args.buffer : Buffer.from(args.buffer ?? '');
  const maxBytes = Number(args.maxBytes) > 0 ? Number(args.maxBytes) : MAX_UPLOAD_BYTES;
  if (buffer.length === 0) throw new Error('文件内容为空');
  if (buffer.length > maxBytes) throw new Error(`文件超过大小上限（${Math.round(maxBytes / 1048576)}MB）`);
  const targetDir = ensureDirInside(cfg, args.dir || '');
  const unique = uniqueFilePath(targetDir.abs, args.filename || '未命名文件');
  const rel = targetDir.rel ? `${targetDir.rel}/${unique.fileName}` : unique.fileName;
  writeFileSync(unique.abs, buffer);
  const meta = loadManagerMeta(cfg);
  const autoParse = args.autoParse !== false;
  meta.files[rel] = { status: autoParse ? 'pending' : 'unparsed', size: buffer.length, updatedAt: Date.now(), source: args.sourceLabel || 'upload' };
  saveManagerMeta(cfg, meta);
  const autoOrganize = args.autoOrganize !== false;
  const result = {
    path: rel, name: unique.fileName, dir: targetDir.rel, size: buffer.length,
    parsed: false, parseError: '', organized: false, organizedTo: '', folder: targetDir.rel,
    tags: Array.isArray(args.tags) ? args.tags : [], docId: null, chunks: 0, llmUsed: false, organizeError: '',
  };
  if (autoParse) {
    try {
      const parsed = await parseKnowledgeFile(cfg, rel, { tags: args.tags || [] });
      result.parsed = true;
      result.docId = parsed.docId;
      result.chunks = parsed.chunks;
      result.tags = parsed.tags;
    } catch (err) {
      result.parseError = err instanceof Error ? err.message : String(err);
    }
  }
  if (result.parsed && autoOrganize) {
    try {
      const org = await organizeKnowledgeFile(cfg, rel, { tags: args.tags || [], ctx: args.ctx });
      result.organized = true;
      result.organizedTo = org.path;
      result.path = org.path;
      result.folder = org.folder;
      result.tags = org.tags;
      result.llmUsed = org.llmUsed;
    } catch (err) {
      result.organizeError = err instanceof Error ? err.message : String(err);
    }
  }
  return result;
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
  // ── v0.19.0：AI 自主管理知识库文件与文件夹 ──
  registry.register({
    name: 'knowledge_file_list',
    description: 'List folders and files in THIS bot\'s local knowledge base file shelf, including parsed status. Use when user asks what materials are in 知识库 / 知识库文件夹.',
    parameters: { ...base, properties: { dir: { type: 'string', description: 'Relative folder under knowledge files root (empty = root)' } } },
    output: textOutput(),
    execute: async (args) => {
      const listing = listKnowledgeDir(cfg, args?.dir || '');
      const lines = [`【知识库文件】位置：${listing.absPath}`, `文件夹 ${listing.folders.length} 个｜文件 ${listing.files.length} 个｜已解析 ${listing.files.filter((f) => f.parsed).length} 个`];
      for (const f of listing.folders) lines.push(`📁 ${f.path}/`);
      for (const f of listing.files) lines.push(`📄 ${f.path}｜${formatBytes(f.size)}｜${f.parsed ? `已解析 ${f.chunks} 片段` : (f.status === 'error' ? `解析失败：${f.error}` : '未解析')}${f.tags?.length ? `｜标签：${f.tags.join('/')}` : ''}`);
      return { text: lines.join('\n') };
    },
  });
  registry.register({
    name: 'knowledge_mkdir',
    description: 'Create a folder under THIS bot\'s local knowledge base file shelf (use when organizing materials yourself).',
    parameters: { ...base, properties: { path: { type: 'string', description: 'Folder path relative to knowledge files root, e.g. 学习/物理' } }, required: ['path'] },
    output: textOutput(),
    execute: async (args) => {
      const raw = normalizeRelPath(args?.path);
      if (!raw) throw new Error('请提供要创建的文件夹路径');
      const parts = raw.split('/');
      const name = parts.pop();
      const parent = parts.join('/');
      const made = makeKnowledgeDir(cfg, parent, name);
      return { text: `已在本地知识库新建文件夹：${made.path}` };
    },
  });
  registry.register({
    name: 'knowledge_file_parse',
    description: 'Parse (extract text and index) a file already in the knowledge base file shelf, optionally then let AI classify it into a folder.',
    parameters: { ...base, properties: {
      path: { type: 'string', description: 'File path relative to knowledge files root' },
      organize: { type: 'boolean', description: 'After parsing, classify into a local folder with AI (default false)' },
    }, required: ['path'] },
    output: textOutput(),
    execute: async (args) => {
      const parsed = await parseKnowledgeFile(cfg, args?.path, {});
      let text = `已解析：${parsed.path}（${parsed.chunks} 个片段，约 ${parsed.chars} 字）`;
      if (args?.organize === true) {
        const org = await organizeKnowledgeFile(cfg, parsed.path, { ctx });
        text += `；已分类整理到：${org.folder || '根目录'}（${org.llmUsed ? 'AI 分类' : '规则分类'}）`;
      }
      return { text };
    },
  });
  registry.register({
    name: 'knowledge_organize',
    description: 'Let AI classify and organize a knowledge base file: create a category folder in the local knowledge folder, move the file there, and update tags/index source. If folder is omitted, AI picks a category from filename/content.',
    parameters: { ...base, properties: {
      path: { type: 'string', description: 'File path relative to knowledge files root' },
      folder: { type: 'string', description: 'Optional explicit target folder (e.g. 工作/合同); omit to let AI decide' },
      tags: { type: 'array', items: { type: 'string' }, description: 'Optional extra tags' },
    }, required: ['path'] },
    output: textOutput(),
    execute: async (args) => {
      const org = await organizeKnowledgeFile(cfg, args?.path, { folder: args?.folder, tags: args?.tags, ctx });
      return { text: `已整理：${org.previousPath} → ${org.path}（文件夹：${org.folder || '根目录'}，${org.llmUsed ? 'AI 分类' : '规则/手动分类'}${org.tags?.length ? `，标签：${org.tags.join('/')}` : ''}）` };
    },
  });
  registry.register({
    name: 'knowledge_file_delete',
    description: 'Delete a file or folder from THIS bot\'s local knowledge base shelf and remove its indexed documents.',
    parameters: { ...base, properties: { path: { type: 'string', description: 'File/folder path relative to knowledge files root' } }, required: ['path'] },
    output: textOutput(),
    execute: async (args) => {
      const res = deleteKnowledgePath(cfg, args?.path);
      return { text: `已删除${res.deleted === 'folder' ? '文件夹' : '文件'}：${res.path}（同时移除 ${res.docsRemoved} 篇知识库索引）` };
    },
  });
  ctx.logger?.info?.(`[qqbot-knowledge-tool] 已注册知识库工具（dir=${cfg.dir}）`);
};
export const __testing = { resolveSettings, chunkText, loadStore, addDocument, searchKnowledge, tokenize, filesRoot, normalizeRelPath, sanitizeFolderPath, fallbackCategoryFor, listKnowledgeDir, parseKnowledgeFile, organizeKnowledgeFile, deleteKnowledgePath, ingestKnowledgeBuffer, makeKnowledgeDir, loadManagerMeta };
