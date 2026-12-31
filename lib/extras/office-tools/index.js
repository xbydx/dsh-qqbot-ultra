/**
 * office-tools — 办公文件工具箱：Word/Excel/PPT/Markdown/CSV 生成，PDF 合并/拆分/提取/压缩/OCR，图片批量压缩与格式转换。
 * 依赖本机 Python（python-docx/openpyxl/python-pptx/pypdf/Pillow）；默认自动查找可用的 python3/python，缺失时返回可读提示。
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { expandHome, formatBytes, textOutput } from '../common.js';

export const name = 'qqbot-office-tools';
export const inject = ['tools'];
const execFileAsync = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, 'officetool.py');

export function resolveSettings(config = {}) {
  const r = config && typeof config === 'object' ? config : {};
  const home = process.env.HOME || process.env.USERPROFILE || '.';
  return {
    outDir: resolve(expandHome(r.outDir || join(home, '.dsh-qqbot', 'exports'))),
    pythonBin: String(r.pythonBin ?? process.env.QQBOT_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3')),
    maxFiles: Math.max(1, Math.min(20, Number(r.maxFiles ?? 10) || 10)),
    timeoutMs: Math.max(10000, Math.min(600000, Number(r.timeoutMs ?? 180000) || 180000)),
    imageQuality: Math.max(20, Math.min(100, Number(r.imageQuality ?? 82) || 82)),
  };
}

/** 自动查找可用的 Python：优先配置/环境变量，找不到时在 python3、python 之间回退。 */
function pythonCandidates(cfg) {
  const out = [];
  const add = (value) => {
    const bin = typeof value === 'string' ? value.trim() : '';
    if (bin !== '' && !out.includes(bin)) out.push(bin);
  };
  add(cfg.pythonBin);
  add(process.env.QQBOT_PYTHON);
  if (process.platform === 'win32') { add('python'); add('py'); } else { add('python3'); add('python'); }
  return out;
}

export async function runPy(cfg, argv, run = execFileAsync) {
  let lastMissing = null;
  for (const bin of pythonCandidates(cfg)) {
    try {
      const { stdout } = await run(bin, [SCRIPT, ...argv], { timeout: cfg.timeoutMs, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
      const line = String(stdout ?? '').trim().split('\n').filter(Boolean).pop() ?? '{}';
      return JSON.parse(line);
    } catch (err) {
      if (err?.code === 'ENOENT') { lastMissing = err; continue; }
      const detail = err?.stderr ? String(err.stderr).trim().slice(-400) : '';
      throw new Error(detail || (err instanceof Error ? err.message : String(err)));
    }
  }
  const tried = pythonCandidates(cfg).join(' / ');
  throw new Error(`未找到可用的 Python（尝试过：${tried}）。请安装 Python 3 并确保 python3 或 python 在 PATH 中可用；办公文件工具箱需要 python-docx / openpyxl / python-pptx / pypdf / Pillow。${lastMissing?.message ? `（${lastMissing.message}）` : ''}`);
}

function safeStem(name, fallback = 'output') {
  const s = String(name ?? '').trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\.+$/, '');
  return s || fallback;
}

function ensureOutDir(cfg) { mkdirSync(cfg.outDir, { recursive: true }); }

export async function createOfficeFile(cfg, args = {}) {
  ensureOutDir(cfg);
  const rawName = String(args.output_name ?? args.title ?? 'document').trim();
  let format = String(args.format ?? '').toLowerCase().replace(/^\./, '');
  const extFromName = extname(rawName).toLowerCase().replace(/^\./, '');
  if (!format) format = extFromName || 'docx';
  if (!['docx', 'xlsx', 'pptx', 'md', 'csv', 'html', 'txt'].includes(format)) throw new Error(`不支持的文件格式：${format}`);
  let stem = safeStem(rawName);
  if (extname(stem)) stem = stem.slice(0, -extname(stem).length);
  const outPath = join(cfg.outDir, `${stem}-${Date.now() % 100000}.${format}`);
  const spec = { ...(args ?? {}), format, title: args.title ?? stem };
  const specFile = join(cfg.outDir, `.spec-${randomUUID().slice(0, 8)}.json`);
  writeFileSync(specFile, JSON.stringify(spec, null, 2), 'utf8');
  try {
    const res = await runPy(cfg, ['create', specFile, outPath]);
    return { ...res, path: outPath, size: statSync(outPath).size };
  } finally {
    try { await import('node:fs/promises').then((fs) => fs.rm(specFile, { force: true })); } catch { /* ignore */ }
  }
}

export async function pdfTool(cfg, args = {}) {
  ensureOutDir(cfg);
  const action = String(args.action ?? '').toLowerCase();
  const inputs = (Array.isArray(args.files) ? args.files : [args.file_path]).filter(Boolean).map((p) => resolve(expandHome(p)));
  for (const p of inputs) if (!existsSync(p)) throw new Error(`找不到 PDF 文件：${p}`);
  const pages = args.pages !== undefined && args.pages !== null ? String(args.pages) : '';
  const makeOut = (suffix) => join(cfg.outDir, `${safeStem(args.output_name ?? `pdf-${action}`, 'pdf-out')}-${Date.now() % 100000}${suffix}`);
  if (action === 'merge') {
    if (inputs.length < 2) throw new Error('PDF 合并至少需要 2 个文件');
    const out = makeOut('.pdf');
    const res = await runPy(cfg, ['pdf', 'merge', out, ...inputs]);
    return { ...res, path: out, size: statSync(out).size };
  }
  if (action === 'split') {
    if (inputs.length < 1) throw new Error('PDF 拆分需要 file_path');
    const outDir = join(cfg.outDir, `split-${Date.now() % 100000}`);
    const res = await runPy(cfg, ['pdf', 'split', inputs[0], outDir, pages]);
    return { ...res, files: res.files ?? [] };
  }
  if (action === 'extract_text') {
    const out = makeOut('.txt');
    const res = await runPy(cfg, ['pdf', 'extract', inputs[0], out, pages]);
    return { ...res, path: out };
  }
  if (action === 'compress') {
    const out = makeOut('.pdf');
    const res = await runPy(cfg, ['pdf', 'compress', inputs[0], out]);
    return { ...res, path: out };
  }
  if (action === 'ocr') {
    const out = makeOut('.txt');
    const res = await runPy(cfg, ['pdf', 'ocr', inputs[0], out, String(args.lang ?? 'chi_sim+eng')]);
    return { ...res, path: out };
  }
  throw new Error('action 支持 merge / split / extract_text / compress / ocr');
}

export async function imageConvert(cfg, args = {}) {
  ensureOutDir(cfg);
  const rawPaths = Array.isArray(args.file_paths) ? args.file_paths : [args.file_path];
  const paths = rawPaths.filter(Boolean).map((p) => resolve(expandHome(p))).slice(0, cfg.maxFiles);
  if (paths.length === 0) throw new Error('提供 file_path 或 file_paths');
  const format = String(args.format ?? '').toLowerCase().replace(/^\./, '') || 'jpg';
  const ext = format === 'jpeg' ? 'jpg' : format;
  if (!['jpg', 'png', 'webp', 'gif'].includes(ext)) throw new Error('format 仅支持 jpg/png/webp/gif');
  const maxSide = args.max_side ? Math.max(64, Math.min(8192, Number(args.max_side))) : 0;
  const quality = args.quality ? Math.max(20, Math.min(100, Number(args.quality))) : cfg.imageQuality;
  const results = [];
  for (const p of paths) {
    if (!existsSync(p)) { results.push({ src: p, error: '文件不存在' }); continue; }
    const out = join(cfg.outDir, `${safeStem(basename(p, extname(p)))}-${Date.now() % 100000}.${ext}`);
    try {
      const res = await runPy(cfg, ['image', 'convert', p, out, String(maxSide), String(quality)]);
      results.push({ ...res, src: p, path: out });
    } catch (err) {
      results.push({ src: p, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return results;
}

export const apply = (ctx, config = {}, deps = {}) => {
  const cfg = resolveSettings(config);
  const registry = ctx.get('tools');
  const base = { type: 'object', additionalProperties: false };
  const maybeSend = async (args, exec, files) => {
    if (!args?.send) return '';
    const target = deps.resolveTarget?.(exec?.agent);
    if (!target?.targetId || !deps.mediaSender?.sendFile) return '';
    const notes = [];
    for (const f of files.filter(Boolean)) {
      try { await deps.mediaSender.sendFile(target, f); notes.push(`已发送 ${basename(f)}`); }
      catch (err) { notes.push(`发送 ${basename(f)} 失败：${err instanceof Error ? err.message : String(err)}`); }
    }
    return notes.length ? `\n${notes.join('\n')}` : '';
  };

  registry.register({
    name: 'office_create',
    description: 'Create an office document: docx (Word), xlsx (Excel), pptx (PowerPoint), md, csv, html or txt. Use title + content/sections; for xlsx pass rows[][]; for pptx pass slides[{title,bullets[]}]; optional send=true sends the file to this QQ chat. Returns the saved absolute path.',
    parameters: {
      ...base,
      properties: {
        format: { type: 'string', enum: ['docx', 'xlsx', 'pptx', 'md', 'csv', 'html', 'txt'] },
        title: { type: 'string' },
        content: { type: 'string', description: 'Plain text paragraphs or markdown-ish content' },
        sections: { type: 'array', items: { type: 'object', properties: { heading: { type: 'string' }, text: { type: 'string' }, bullets: { type: 'array', items: { type: 'string' } } } } },
        rows: { type: 'array', items: { type: 'array', items: { type: 'string' } }, description: 'Rows for xlsx/csv' },
        slides: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, bullets: { type: 'array', items: { type: 'string' } } }, required: ['title'] } },
        output_name: { type: 'string' },
        send: { type: 'boolean' },
      },
    },
    output: textOutput(),
    execute: async (args, exec) => {
      const r = await createOfficeFile(cfg, args ?? {});
      const sent = await maybeSend(args, exec, [r.path]);
      return { text: `已生成 ${r.path}（${formatBytes(r.size)}）${sent}` };
    },
  });

  registry.register({
    name: 'pdf_tool',
    description: 'PDF toolbox: merge multiple PDFs, split pages, extract text, compress, or OCR scanned pages. Supports pages like "1,3-5". All outputs saved to bot exports dir; set send=true to send results to current QQ chat.',
    parameters: {
      ...base,
      properties: {
        action: { type: 'string', enum: ['merge', 'split', 'extract_text', 'compress', 'ocr'] },
        file_path: { type: 'string' },
        files: { type: 'array', items: { type: 'string' }, description: 'Multiple input PDFs for merge' },
        pages: { type: 'string', description: 'Page range e.g. 1-3,5' },
        output_name: { type: 'string' },
        lang: { type: 'string', description: 'OCR language, default chi_sim+eng' },
        send: { type: 'boolean' },
      },
      required: ['action'],
    },
    output: textOutput(),
    execute: async (args, exec) => {
      const r = await pdfTool(cfg, args ?? {});
      const files = r.files?.length ? r.files : [r.path];
      const sent = await maybeSend(args, exec, files);
      let text = `PDF ${args.action} 完成：`;
      if (args.action === 'split') text += `共拆分 ${files.length} 个文件：\n${files.join('\n')}`;
      else if (args.action === 'extract_text' || args.action === 'ocr') text += `${r.path}（${r.chars ?? 0} 字）\n${String((await import('node:fs/promises')).readFile(r.path, 'utf8').catch(() => '')).slice(0, 4000)}`;
      else if (args.action === 'compress') text += `${r.path}（${formatBytes(r.before)} → ${formatBytes(r.after)}）`;
      else text += `${r.path}（${r.pages ?? ''} 页）`;
      return { text: `${text}${sent}` };
    },
  });

  registry.register({
    name: 'image_convert',
    description: 'Batch compress/resize/convert images (jpg/png/webp/gif) with Pillow. Provide one file_path or file_paths array, optional format (default jpg), max_side, quality 20-100. Returns output paths; send=true sends files to current QQ chat.',
    parameters: {
      ...base,
      properties: {
        file_path: { type: 'string' },
        file_paths: { type: 'array', items: { type: 'string' } },
        format: { type: 'string', enum: ['jpg', 'jpeg', 'png', 'webp', 'gif'] },
        max_side: { type: 'number' },
        quality: { type: 'number' },
        send: { type: 'boolean' },
      },
    },
    output: textOutput(),
    execute: async (args, exec) => {
      const results = await imageConvert(cfg, args ?? {});
      const ok = results.filter((r) => !r.error);
      const failed = results.filter((r) => r.error);
      const lines = [`图片处理完成：成功 ${ok.length}，失败 ${failed.length}`];
      for (const r of ok) lines.push(`· ${basename(r.src)} → ${r.path}（${formatBytes(r.before)} → ${formatBytes(r.after)}，${r.width}x${r.height}）`);
      for (const r of failed) lines.push(`· 失败 ${r.src}：${r.error}`);
      const sent = await maybeSend(args, exec, ok.map((r) => r.path));
      return { text: lines.join('\n') + sent };
    },
  });
  ctx.logger?.info?.(`[qqbot-office-tools] 已注册办公文件工具（outDir=${cfg.outDir}）`);
};
export const __testing = { resolveSettings, createOfficeFile, pdfTool, imageConvert };
