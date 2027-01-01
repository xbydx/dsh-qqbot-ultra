/**
 * 文档纯文本提取（内置，无 Python 依赖）。
 * - PDF：pdfjs-dist（Apache-2.0）逐页提取文本
 * - DOCX：mammoth（BSD-2-Clause）
 * - PPTX / XLSX：fflate（MIT）解 zip + 正则读 XML
 * - TXT/MD/CSV/HTML 等：直接读取
 */
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';

function stripXml(xml) {
  return xml
    .replace(/<w:tab[^>]*\/>/g, '\t')
    .replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<\/w:p>|<\/a:p>|<\/text:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
}

export async function extractPdfText(data, { maxChars = 0 } = {}) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const lib = pdfjs.default || pdfjs;
  // pdfjs 拒绝 Node Buffer（Uint8Array 子类），统一复制为纯 Uint8Array
  const bytes = new Uint8Array(data.buffer ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data);
  const doc = await lib.getDocument({ data: bytes, isEvalSupported: false, useWorkerFetch: false, verbosity: 0 }).promise;
  try {
    const pages = [];
    for (let i = 1; i <= doc.numPages; i += 1) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const lines = [];
      let cur = '';
      for (const item of content.items) {
        cur += item.str || '';
        if (item.hasEOL) { lines.push(cur); cur = ''; }
      }
      if (cur) lines.push(cur);
      pages.push(lines.join('\n'));
      try { page.cleanup(); } catch { /* ignore */ }
    }
    let text = pages.join('\n');
    if (maxChars > 0) text = text.slice(0, maxChars);
    return { pages: doc.numPages, chars: text.length, text };
  } finally {
    try { await doc.destroy(); } catch { /* ignore */ }
  }
}

function extractZipXml(buf, patterns, workbook = false) {
  const files = unzipSync(new Uint8Array(buf));
  const names = Object.keys(files).sort();
  const out = [];
  for (const n of names) {
    if (!patterns.some(p => p.test(n))) continue;
    try { out.push(stripXml(strFromU8(files[n]))); } catch { /* ignore */ }
  }
  return out.join('\n');
}

function extractXlsx(buf) {
  const files = unzipSync(new Uint8Array(buf));
  const decode = n => strFromU8(files[n]);
  const shared = [];
  if (files['xl/sharedStrings.xml']) {
    const sx = decode('xl/sharedStrings.xml');
    for (const m of sx.matchAll(/<si[^>]*>([\s\S]*?)<\/si>/g)) {
      shared.push(m[1].replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&'));
    }
  }
  const lines = [];
  for (const n of Object.keys(files).filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()) {
    const x = decode(n);
    for (const rm of x.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const cm of rm[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)) {
        const attrs = cm[1];
        const body = cm[2];
        const t = /t="([^"]*)"/.exec(attrs)?.[1] || '';
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        const inline = /<is>([\s\S]*?)<\/is>/.exec(body)?.[1];
        let text = '';
        if (t === 's' && v) text = shared[Number(v)] ?? '';
        else if (inline) text = inline.replace(/<[^>]+>/g, '');
        else if (v) text = v.replace(/<[^>]+>/g, '');
        cells.push(text.trim());
      }
      if (cells.some(Boolean)) lines.push(cells.join('\t'));
    }
  }
  return lines.join('\n');
}

export async function extractTextFromFile(filePath, { maxChars = 0 } = {}) {
  const ext = extname(filePath).toLowerCase();
  const raw = readFileSync(filePath);
  let text = '';
  if (ext === '.pdf') {
    const r = await extractPdfText(raw, { maxChars });
    return r.text;
  }
  if (ext === '.docx') {
    try {
      const mammothMod = await import('mammoth');
      const mammoth = mammothMod.default ?? mammothMod;
      const res = await mammoth.extractRawText({ buffer: raw });
      text = String(res?.value || '');
    } catch {
      text = extractZipXml(raw, [/^word\/document\.xml$/]);
    }
  } else if (ext === '.pptx') {
    text = extractZipXml(raw, [/^ppt\/slides\/slide\d+\.xml$/, /^ppt\/notesSlides\/notesSlide\d+\.xml$/]);
  } else if (ext === '.xlsx') {
    text = extractXlsx(raw);
  } else {
    try { text = raw.toString('utf8'); } catch { text = raw.toString('latin1'); }
    if (ext === '.html' || ext === '.htm' || ext === '.xml') {
      text = text.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    }
  }
  text = text.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (maxChars > 0) text = text.slice(0, maxChars);
  return text;
}
