/**
 * ocr.js — 内置 OCR（tesseract.js WASM + 本地语言包），不依赖系统 tesseract / Python。
 * 语言包来自 npm 依赖 @tesseract.js-data/eng、@tesseract.js-data/chi_sim（MIT），首次使用时复制到插件托管目录。
 */
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { managedToolsDir } from './runtime-tools.js';

const require = createRequire(import.meta.url);

function normalizeLangs(lang) {
    const codes = String(lang || 'eng').split(/[+,\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    const map = { chi: 'chi_sim', zho: 'chi_sim', 'zh-cn': 'chi_sim', 'zh': 'chi_sim', eng: 'eng', english: 'eng', '中文': 'chi_sim', '简体中文': 'chi_sim' };
    const out = [];
    for (const c of codes.length ? codes : ['eng']) {
        const code = map[c] || c.replace(/[^a-z0-9_]/g, '');
        if (code && !out.includes(code)) out.push(code);
    }
    return out;
}

function ensureTrainedData(codes) {
    const dir = join(managedToolsDir(), 'tessdata');
    mkdirSync(dir, { recursive: true });
    for (const code of codes) {
        const dst = join(dir, `${code}.traineddata.gz`);
        if (existsSync(dst)) continue;
        let src = '';
        try {
            const pkgDir = require.resolve(`@tesseract.js-data/${code}/package.json`);
            const base = join(pkgDir, '..', '4.0.0', `${code}.traineddata.gz`);
            if (existsSync(base)) src = base;
        } catch { /* unsupported code */ }
        if (!src) throw new Error(`内置 OCR 语言包不支持「${code}」；目前随插件内置：eng（英文）、chi_sim（简体中文）`);
        copyFileSync(src, dst);
    }
    return dir;
}

export function ocrSupportedLangs() { return ['eng', 'chi_sim', 'eng+chi_sim', 'chi_sim+eng']; }

/** 识别单张图片（PNG/JPG/BMP 等 buffer）中的文字 */
export async function ocrImageBuffer(buffer, { lang = 'chi_sim+eng' } = {}) {
    const codes = normalizeLangs(lang);
    const langPath = ensureTrainedData(codes);
    let Tesseract;
    try { Tesseract = (await import('tesseract.js')).default; }
    catch (err) { throw new Error(`内置 OCR 组件 tesseract.js 加载失败，请重新安装插件（无需系统 tesseract）：${err instanceof Error ? err.message : err}`); }
    const cachePath = join(managedToolsDir(), 'tesseract-cache');
    mkdirSync(cachePath, { recursive: true });
    const worker = await Tesseract.createWorker(codes, 1, { langPath, cachePath, gzip: true, logger: () => {} });
    try {
        const res = await worker.recognize(buffer);
        return String(res?.data?.text || '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    } finally {
        try { await worker.terminate(); } catch { /* ignore */ }
    }
}

async function loadPdfJs() {
    try {
        const mod = await import('pdfjs-dist/legacy/build/pdf.mjs');
        return mod.default || mod;
    } catch (err) {
        throw new Error(`内置 PDF 渲染组件 pdfjs-dist 加载失败，请重新安装插件：${err instanceof Error ? err.message : err}`);
    }
}

/** 把 PDF 每一页渲染为 PNG（@napi-rs/canvas，跨平台原生预编译） */
export async function renderPdfPages(pdfBuffer, { dpi = 150, maxPages = 100 } = {}) {
    let createCanvas;
    try { ({ createCanvas } = await import('@napi-rs/canvas')); }
    catch (err) { throw new Error(`内置画布组件 @napi-rs/canvas 加载失败，请重新安装插件（无需 Python/Pillow）：${err instanceof Error ? err.message : err}`); }
    const pdfjs = await loadPdfJs();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(pdfBuffer), disableFontFace: false, useSystemFonts: true, isEvalSupported: false, useWorkerFetch: false }).promise;
    const pages = [];
    const total = Math.min(doc.numPages, maxPages);
    const scale = Math.max(1, dpi / 72);
    try {
        for (let i = 1; i <= total; i += 1) {
            const page = await doc.getPage(i);
            const viewport = page.getViewport({ scale });
            const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvasContext: ctx, viewport }).promise;
            pages.push({ page: i, png: canvas.toBuffer('image/png') });
        }
    } finally {
        try { await doc.destroy(); } catch { /* ignore */ }
    }
    return { totalPages: doc.numPages, pages };
}

/** OCR 整个 PDF：内置 pdfjs-dist + @napi-rs/canvas 渲染 + tesseract.js 识别 */
export async function ocrPdfBuffer(pdfBuffer, { lang = 'chi_sim+eng', dpi = 150, onProgress } = {}) {
    const { totalPages, pages } = await renderPdfPages(pdfBuffer, { dpi });
    const parts = [];
    for (const p of pages) {
        if (typeof onProgress === 'function') { try { onProgress(p.page, totalPages); } catch { /* ignore */ } }
        const text = await ocrImageBuffer(p.png, { lang });
        parts.push(`--- page ${p.page} ---\n${text}`);
    }
    return { text: parts.join('\n\n'), pages: pages.length, totalPages };
}
