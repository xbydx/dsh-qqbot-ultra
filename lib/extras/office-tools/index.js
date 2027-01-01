/**
 * office-tools — 办公文件工具箱（v0.52.1 全面内置 JS 实现）。
 * Word/Excel/PPT/Markdown/CSV/HTML/TXT 生成使用 docx / exceljs / pptxgenjs（纯 JS，MIT）；
 * PDF 合并/拆分/压缩使用 pdf-lib，文本提取使用 pdfjs-dist / unpdf，OCR 使用内置 tesseract.js + pdfjs-dist + @napi-rs/canvas；
 * 图片压缩/格式转换使用 jimp / webp-wasm。全部随插件 npm 依赖安装，无需 Python / LibreOffice / Tesseract 等外部软件。
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { expandHome, formatBytes, textOutput } from '../common.js';
import { ocrPdfBuffer } from '../../shared/ocr.js';

export const name = 'qqbot-office-tools';
export const inject = ['tools'];
export const BUILTIN_LIBS = [
  { name: 'docx', license: 'MIT', use: '生成 Word (.docx)' },
  { name: 'exceljs', license: 'MIT', use: '生成 Excel (.xlsx)' },
  { name: 'pptxgenjs', license: 'MIT', use: '生成 PowerPoint (.pptx)' },
  { name: 'pdf-lib', license: 'MIT', use: 'PDF 合并 / 拆分 / 压缩重写' },
  { name: 'pdfjs-dist', license: 'Apache-2.0', use: 'PDF 文本提取与页面渲染（OCR 前处理）' },
  { name: 'tesseract.js + @tesseract.js-data/{eng,chi_sim}', license: 'Apache-2.0 / MIT', use: '内置 OCR（WASM，英文 + 简体中文语言包）' },
  { name: '@napi-rs/canvas', license: 'MIT', use: 'PDF 页面栅格化（跨平台预编译原生包）' },
  { name: 'jimp / webp-wasm', license: 'MIT', use: '图片压缩与格式转换' },
];

export function resolveSettings(config = {}) {
  const r = config && typeof config === 'object' ? config : {};
  const home = process.env.HOME || process.env.USERPROFILE || '.';
  return {
    outDir: resolve(expandHome(r.outDir || join(home, '.dsh-qqbot', 'exports'))),
    maxFiles: Math.max(1, Math.min(20, Number(r.maxFiles ?? 10) || 10)),
    timeoutMs: Math.max(10000, Math.min(600000, Number(r.timeoutMs ?? 180000) || 180000)),
    imageQuality: Math.max(20, Math.min(100, Number(r.imageQuality ?? 82) || 82)),
  };
}

function safeStem(name, fallback = 'output') {
  const s = String(name ?? '').trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\.+$/, '');
  return s || fallback;
}
function ensureOutDir(cfg) { mkdirSync(cfg.outDir, { recursive: true }); }
function escHtml(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

async function buildDocx(spec, out) {
  const { Document, Packer, Paragraph, HeadingLevel, Table, TableRow, TableCell, WidthType } = await import('docx');
  const children = [];
  const title = spec.title ? String(spec.title) : '';
  if (title) children.push(new Paragraph({ text: title, heading: HeadingLevel.TITLE }));
  if (typeof spec.content === 'string' && spec.content.trim()) {
    for (const line of spec.content.split('\n')) if (line.trim()) children.push(new Paragraph({ text: line.trim() }));
  }
  for (const sec of Array.isArray(spec.sections) ? spec.sections : []) {
    if (sec?.heading) children.push(new Paragraph({ text: String(sec.heading), heading: HeadingLevel.HEADING_1 }));
    const body = sec?.text ?? sec?.content ?? '';
    for (const line of String(body).split('\n')) if (line.trim()) children.push(new Paragraph({ text: line.trim() }));
    for (const it of (sec?.bullets || sec?.items || [])) children.push(new Paragraph({ text: String(it), bullet: { level: 0 } }));
  }
  for (const table of Array.isArray(spec.tables) ? spec.tables : []) {
    const rows = Array.isArray(table) ? table : (table?.rows || []);
    if (!rows.length) continue;
    const cols = Math.max(...rows.map((r) => (Array.isArray(r) ? r.length : 1)));
    children.push(new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: rows.map((r) => new TableRow({
        children: Array.from({ length: cols }, (_, j) => new TableCell({
          children: [new Paragraph(String(Array.isArray(r) && j < r.length ? r[j] ?? '' : ''))],
        })),
      })),
    }));
  }
  const doc = new Document({ sections: [{ children: children.length ? children : [new Paragraph('')] }] });
  writeFileSync(out, await Packer.toBuffer(doc));
}

async function buildXlsx(spec, out) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(String(spec.sheet_name || 'Sheet1').slice(0, 31));
  if (spec.title) { const row = ws.addRow([String(spec.title)]); row.font = { bold: true, size: 13 }; }
  for (const r of (Array.isArray(spec.rows) ? spec.rows : [])) ws.addRow((Array.isArray(r) ? r : [r]).map((c) => (c === null || c === undefined ? '' : String(c))));
  ws.columns.forEach((col) => {
    let width = 10;
    col.eachCell?.({ includeEmpty: false }, (cell) => { width = Math.max(width, String(cell.value ?? '').length + 2); });
    col.width = Math.min(48, width);
  });
  await wb.xlsx.writeFile(out);
}

async function buildPptx(spec, out) {
  const PptxGenJS = (await import('pptxgenjs')).default;
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = String(spec.title || '演示文稿');
  const first = pptx.addSlide();
  first.addText(String(spec.title || '演示文稿'), { x: 0.5, y: 1.4, w: 9, h: 1.2, fontSize: 38, bold: true, align: 'center' });
  if (spec.subtitle) first.addText(String(spec.subtitle), { x: 0.5, y: 2.8, w: 9, h: 0.8, fontSize: 20, color: '555555', align: 'center' });
  for (const item of (Array.isArray(spec.slides) ? spec.slides : [])) {
    const s = pptx.addSlide();
    s.addText(String(item?.title || ''), { x: 0.6, y: 0.4, w: 8.8, h: 0.9, fontSize: 30, bold: true, color: '1F4E79' });
    let bullets = item?.bullets ?? item?.content ?? [];
    if (typeof bullets === 'string') bullets = bullets.split('\n').map((x) => x.trim()).filter(Boolean);
    if (Array.isArray(bullets) && bullets.length) {
      s.addText(bullets.map((b) => ({ text: String(b), options: { bullet: true, fontSize: 20, breakLine: true } })), { x: 0.8, y: 1.5, w: 8.4, h: 5.1, valign: 'top' });
    }
  }
  await pptx.writeFile({ fileName: out });
}

function buildText(spec, fmt) {
  const title = spec.title ? String(spec.title) : '';
  const parts = [];
  if (fmt === 'md') {
    if (title) parts.push('# ' + title);
    if (spec.content) parts.push(String(spec.content));
    for (const sec of (Array.isArray(spec.sections) ? spec.sections : [])) {
      if (sec?.heading) parts.push('## ' + String(sec.heading));
      if (sec?.text) parts.push(String(sec.text));
      for (const b of (sec?.bullets || [])) parts.push('- ' + String(b));
    }
    return parts.join('\n\n');
  }
  if (fmt === 'html') {
    const body = [];
    if (title) body.push('<h1>' + escHtml(title) + '</h1>');
    if (spec.content) body.push('<pre>' + escHtml(spec.content) + '</pre>');
    for (const sec of (Array.isArray(spec.sections) ? spec.sections : [])) {
      if (sec?.heading) body.push('<h2>' + escHtml(sec.heading) + '</h2>');
      if (sec?.text) body.push('<p>' + escHtml(sec.text).replace(/\n/g, '<br>') + '</p>');
      if (sec?.bullets?.length) body.push('<ul>' + sec.bullets.map((b) => '<li>' + escHtml(b) + '</li>').join('') + '</ul>');
    }
    return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>' + escHtml(title || '文档') + '</title></head><body>' + '\n' + body.join('\n') + '</body></html>';
  }
  if (title) parts.push(title);
  if (spec.content) parts.push(String(spec.content));
  for (const sec of (Array.isArray(spec.sections) ? spec.sections : [])) {
    if (sec?.heading) parts.push(String(sec.heading));
    if (sec?.text) parts.push(String(sec.text));
    for (const b of (sec?.bullets || [])) parts.push('• ' + String(b));
  }
  return parts.join('\n\n');
}

function buildCsv(spec) {
  const rows = Array.isArray(spec.rows) ? spec.rows : [];
  const esc = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '\ufeff' + rows.map((r) => (Array.isArray(r) ? r : [r]).map(esc).join(',')).join('\r\n');
}

export async function createOfficeFile(cfg, args = {}) {
  ensureOutDir(cfg);
  const rawName = String(args.output_name ?? args.title ?? 'document').trim();
  let format = String(args.format ?? '').toLowerCase().replace(/^\./, '');
  const extFromName = extname(rawName).toLowerCase().replace(/^\./, '');
  if (!format) format = extFromName || 'docx';
  if (!['docx', 'xlsx', 'pptx', 'md', 'csv', 'html', 'txt'].includes(format)) throw new Error(`不支持的文件格式：${format}（支持 docx / xlsx / pptx / md / csv / html / txt）`);
  let stem = safeStem(rawName);
  if (extname(stem)) stem = stem.slice(0, -extname(stem).length);
  let outPath = join(cfg.outDir, `${stem}-${Date.now() % 100000}.${format}`);
  let n = 1;
  while (existsSync(outPath)) { outPath = join(cfg.outDir, `${stem}-${Date.now() % 100000}-${n}.${format}`); n += 1; }
  const spec = { ...(args ?? {}), format, title: args.title ?? stem };
  try {
    if (format === 'docx') await buildDocx(spec, outPath);
    else if (format === 'xlsx') await buildXlsx(spec, outPath);
    else if (format === 'pptx') await buildPptx(spec, outPath);
    else if (format === 'csv') writeFileSync(outPath, buildCsv(spec), 'utf8');
    else writeFileSync(outPath, buildText(spec, format), 'utf8');
  } catch (err) {
    try { if (existsSync(outPath)) writeFileSync(outPath, Buffer.alloc(0)); } catch { /* ignore */ }
    throw new Error(`生成 ${format.toUpperCase()} 失败（内置 JS 组件）：${err instanceof Error ? err.message : err}`);
  }
  return { ok: true, format, path: outPath, size: statSync(outPath).size };
}

function parsePageSpec(spec, total) {
  if (!spec) return Array.from({ length: total }, (_, i) => i);
  const out = new Set();
  for (const part of String(spec).split(',')) {
    const p = part.trim();
    if (!p) continue;
    if (p.includes('-')) {
      const [a, b] = p.split('-', 2).map((x) => Number(x.trim()));
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      for (let i = Math.max(0, a - 1); i < Math.min(total, b); i += 1) out.add(i);
    } else {
      const i = Number(p) - 1;
      if (Number.isInteger(i) && i >= 0 && i < total) out.add(i);
    }
  }
  return [...out].sort((a, b) => a - b);
}

async function extractPdfTextPages(file, idxs) {
  // 用 pdfjs-dist 逐页提取文本（纯 JS/WASM），不再依赖 PyMuPDF/pypdf
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await (pdfjs.default || pdfjs).getDocument({ data: new Uint8Array(readFileSync(file)), isEvalSupported: false, useWorkerFetch: false }).promise;
  try {
    const pages = idxs && idxs.length ? idxs : Array.from({ length: doc.numPages }, (_, i) => i);
    const parts = [];
    for (const i of pages) {
      const page = await doc.getPage(i + 1);
      const content = await page.getTextContent();
      const items = content.items || [];
      let text = '';
      let lastY = null;
      for (const it of items) {
        if (typeof it?.str !== 'string') continue;
        const y = Array.isArray(it.transform) ? Math.round(it.transform[5] || 0) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) text += '\n';
        text += it.str;
        if (it.hasEOL) text += '\n';
        lastY = y;
      }
      parts.push({ page: i + 1, text: text.replace(/[ \t]+\n/g, '\n').trim() });
    }
    return { totalPages: doc.numPages, pages: parts };
  } finally { try { await doc.destroy(); } catch { /* ignore */ } }
}

export async function pdfTool(cfg, args = {}) {
  ensureOutDir(cfg);
  const action = String(args.action ?? '').toLowerCase();
  const inputs = (Array.isArray(args.files) ? args.files : [args.file_path]).filter(Boolean).map((p) => resolve(expandHome(p)));
  for (const p of inputs) if (!existsSync(p)) throw new Error(`找不到 PDF 文件：${p}`);
  const pages = args.pages !== undefined && args.pages !== null ? String(args.pages) : '';
  const makeOut = (suffix) => {
    const stem = safeStem(args.output_name ?? `pdf-${action}`, 'pdf-out');
    let out = join(cfg.outDir, `${stem}-${Date.now() % 100000}${suffix}`);
    let n = 1;
    while (existsSync(out)) { out = join(cfg.outDir, `${stem}-${Date.now() % 100000}-${n}${suffix}`); n += 1; }
    return out;
  };
  const { PDFDocument } = await import('pdf-lib');
  if (action === 'merge') {
    if (inputs.length < 2) throw new Error('PDF 合并至少需要 2 个文件');
    const outDoc = await PDFDocument.create();
    for (const p of inputs) {
      let src; try { src = await PDFDocument.load(readFileSync(p)); } catch { throw new Error(`PDF 解析失败（${basename(p)}）：文件可能损坏或已加密`); }
      const copied = await outDoc.copyPages(src, src.getPageIndices());
      for (const pg of copied) outDoc.addPage(pg);
    }
    const out = makeOut('.pdf');
    writeFileSync(out, await outDoc.save());
    return { ok: true, path: out, pages: outDoc.getPageCount(), size: statSync(out).size };
  }
  if (action === 'split') {
    if (inputs.length < 1) throw new Error('PDF 拆分需要 file_path');
    let src; try { src = await PDFDocument.load(readFileSync(inputs[0])); } catch { throw new Error('PDF 解析失败：文件可能损坏或已加密'); }
    const idxs = parsePageSpec(pages, src.getPageCount());
    if (!idxs.length) throw new Error(`页码范围无效：${pages}`);
    const outDir = join(cfg.outDir, `split-${Date.now() % 100000}`);
    mkdirSync(outDir, { recursive: true });
    const base = safeStem(basename(inputs[0], extname(inputs[0])));
    const files = [];
    for (const i of idxs) {
      const small = await PDFDocument.create();
      const [pg] = await small.copyPages(src, [i]);
      small.addPage(pg);
      const p = join(outDir, `${base}-p${i + 1}.pdf`);
      writeFileSync(p, await small.save());
      files.push(p);
    }
    return { ok: true, files, pages: idxs.length };
  }
  if (action === 'extract_text') {
    let doc; try { doc = await extractPdfTextPages(inputs[0], pages ? parsePageSpec(pages, (await extractPdfTextPages(inputs[0], [])).totalPages) : null); }
    catch { throw new Error('PDF 文本提取失败：文件可能损坏或已加密'); }
    const text = doc.pages.map((p) => `--- page ${p.page} ---\n${p.text}`).join('\n\n').trim();
    if (!text.replace(/--- page \d+ ---/g, '').trim()) throw new Error('PDF 中没有可提取的文字（可能是扫描图片型 PDF）；请把 pdf_tool 的 action 改为 ocr 使用内置 OCR 识别');
    const out = makeOut('.txt');
    writeFileSync(out, text, 'utf8');
    return { ok: true, path: out, chars: text.length, pages: doc.pages.length };
  }
  if (action === 'compress') {
    let src; try { src = await PDFDocument.load(readFileSync(inputs[0])); } catch { throw new Error('PDF 解析失败：文件可能损坏或已加密'); }
    const out = makeOut('.pdf');
    const bytes = await src.save({ useObjectStreams: true, addDefaultPage: false });
    writeFileSync(out, bytes);
    return { ok: true, path: out, before: statSync(inputs[0]).size, after: statSync(out).size };
  }
  if (action === 'ocr') {
    let res;
    try { res = await ocrPdfBuffer(readFileSync(inputs[0]), { lang: String(args.lang ?? 'chi_sim+eng') }); }
    catch { throw new Error('内置 PDF OCR 失败：请确认文件有效；OCR 使用内置 tesseract.js（eng/chi_sim），无需安装系统 Tesseract 或 Python'); }
    const out = makeOut('.txt');
    writeFileSync(out, res.text, 'utf8');
    return { ok: true, path: out, chars: res.text.length, pages: res.pages };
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
  if (!['jpg', 'png', 'gif', 'webp'].includes(ext)) throw new Error('内置图片转换仅支持 jpg/png/gif/webp 输出');
  const maxSide = args.max_side ? Math.max(64, Math.min(8192, Number(args.max_side))) : 0;
  const quality = args.quality ? Math.max(20, Math.min(100, Number(args.quality))) : cfg.imageQuality;
  let Jimp;
  try { Jimp = (await import('jimp')).default; } catch { throw new Error('内置图片转换库 jimp 加载失败，请重新安装插件（无需安装第三方软件）'); }
  const results = [];
  for (const p of paths) {
    if (!existsSync(p)) { results.push({ src: p, error: '文件不存在' }); continue; }
    let out = join(cfg.outDir, `${safeStem(basename(p, extname(p)))}-${Date.now() % 100000}.${ext}`);
    let n = 1;
    while (existsSync(out)) { out = join(cfg.outDir, `${safeStem(basename(p, extname(p)))}-${Date.now() % 100000}-${n}.${ext}`); n += 1; }
    try {
      const before = statSync(p).size;
      let img;
      if (extname(p).toLowerCase() === '.webp') {
        const webp = (await import('webp-wasm')).default;
        const raw = readFileSync(p);
        const decoded = await webp.decode(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
        if (!decoded) throw new Error('WebP 解码失败');
        img = new Jimp({ data: Buffer.from(decoded.data), width: decoded.width, height: decoded.height });
      } else {
        img = await Jimp.read(p);
      }
      if (maxSide && Math.max(img.bitmap.width, img.bitmap.height) > maxSide) {
        const w = img.bitmap.width >= img.bitmap.height ? maxSide : Jimp.AUTO;
        const h = img.bitmap.width >= img.bitmap.height ? Jimp.AUTO : maxSide;
        img.resize(w, h);
      }
      if (ext === 'jpg') img.quality(quality);
      if (ext === 'webp') {
        const webp = (await import('webp-wasm')).default;
        const buf = await webp.encode({ data: new Uint8ClampedArray(img.bitmap.data), width: img.bitmap.width, height: img.bitmap.height }, { quality });
        writeFileSync(out, Buffer.from(buf));
      } else {
        await img.writeAsync(out);
      }
      results.push({ src: p, path: out, before, after: statSync(out).size, width: img.bitmap.width, height: img.bitmap.height });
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
    description: 'Legacy image compress/resize/convert entry (jpg/png/gif), now powered by bundled jimp (no Python Pillow needed). For unified format conversion/decoding prefer decoder_convert. Provide file_path or file_paths, optional format (default jpg), max_side, quality 20-100. Returns output paths; send=true sends files to current QQ chat.',
    parameters: {
      ...base,
      properties: {
        file_path: { type: 'string' },
        file_paths: { type: 'array', items: { type: 'string' } },
        format: { type: 'string', enum: ['jpg', 'jpeg', 'png', 'gif', 'webp'] },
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
