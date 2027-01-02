/**
 * decoder — 「格式转换与解码」解码器模块（v0.52.0）
 *
 * 定位：把格式转换、编码、解码相关能力统一收口到一个后端模块，设置页只做展示与调用。
 * 原则：
 *  1. 基础格式转换/解码优先使用可直接随插件分发的纯 JS / WASM 开源库，不需要用户安装
 *     ffmpeg / pandoc / ImageMagick 等第三方程序：
 *       - 图片：jimp（MIT）支持 png/jpg/bmp/tiff/gif 互转、缩放、质量调整；
 *       - 音频：silk-wasm（MIT，随插件内置 vendor 兜底）编解码 SILK↔WAV/PCM；mpg123-decoder（MIT WASM）解 MP3→WAV/PCM；WAV/PCM 自带解析；
 *       - 文档：marked（MIT）MD→HTML；turndown（MIT）HTML→MD；mammoth（BSD-2-Clause）DOCX→TXT/MD；unpdf（MIT）PDF→TXT；
 *       - 文本/数据：Base64/Hex/URL/UTF-16/JSON/YAML/CSV 使用 Node 内置能力与既有 js-yaml（MIT）；
 *       - 压缩包：fflate（MIT）可用于 zip 文本读取（本模块文本转换不强制依赖）。
 *  2. 音频/视频转码统一调用用户在本机外部安装的 FFmpeg（不随插件 npm 包分发）；
 *     runtime-tools 会依次探测设置页自定义路径 / 环境变量 / 系统常见安装目录 / PATH；
 *     缺失时给出按平台的中文安装指引，不把原始 stderr 直接抛给用户。视频信息读取（MP4 元数据）为内置纯 JS。
 *  3. 多机器人隔离：配置与输出目录按 bot 独立（core 注入 dir）；输入只允许读取本机器人工作区/下载/数据目录；
 *     输出永远写入本机器人 decoder 输出目录，不覆盖原文件，文件名带原文件名与时间戳。
 *  4. 转换本身不调用大模型、不消耗额外 Token；在 QQ 对话中由模型调用工具会产生正常的一轮对话 Token。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync, readdirSync, unlinkSync, renameSync } from 'node:fs';
import { moveFileSafeSync } from './dedupe.js';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { spawn } from '../../process/child-processes.js';
import { zipSync } from 'fflate';
import { resolveFfprobePath, ffmpegInstallHint } from '../../shared/runtime-tools.js';
import {
    stitchImages, sliceGridImage, watermarkImage, mosaicImage, imagesToGif, splitGifFrames,
    decodeQrFromImage, makeQrPng, toSubtitles, parseSubtitles, renderTextPdf, renderTextDocx,
} from './media-extra.js';
import { createHotFolderWatcher } from './hotfolder.js';
import { scanDuplicates, quarantineDuplicates, restoreQuarantine, isInsidePath } from './dedupe.js';
import { expandHome, formatBytes, textOutput, timestampSlug } from '../common.js';
import { loadSilk } from './silk.js';
import { resolveFfmpegPath } from '../../shared/runtime-tools.js';

export const name = 'qqbot-decoder';
export const inject = ['tools'];
const TAG = 'im-qqbot:decoder';

/** 第三方开源库清单（名称 / 许可证 / 用途 / 是否可商用随插件分发） */
export const DECODER_LIBRARIES = [
    { name: 'jimp', license: 'MIT', use: '图片解码/编码与缩放压缩（png/jpg/bmp/tiff/gif）', commercial: true },
    { name: 'webp-wasm', license: 'MIT（内置 Squoosh libwebp WASM，Apache-2.0）', use: 'WebP 图片编码/解码（WASM）', commercial: true },
    { name: 'silk-wasm', license: 'MIT', use: 'QQ 语音 SILK 编解码（随插件 vendor 内置兜底）', commercial: true },
    { name: 'mpg123-decoder', license: 'MIT', use: 'MP3 解码为 PCM/WAV（WASM）', commercial: true },
    { name: 'marked', license: 'MIT', use: 'Markdown → HTML', commercial: true },
    { name: 'turndown', license: 'MIT', use: 'HTML → Markdown', commercial: true },
    { name: 'mammoth', license: 'BSD-2-Clause', use: 'DOCX → TXT/HTML/Markdown', commercial: true },
    { name: 'pdfjs-dist', license: 'Apache-2.0', use: 'PDF 文本提取与页面渲染（纯 JS/WASM，内置）', commercial: true },
    { name: 'pdf-lib', license: 'MIT', use: 'PDF 合并/拆分/压缩（办公文件工具箱内置）', commercial: true },
    { name: 'tesseract.js + @tesseract.js-data/{eng,chi_sim}', license: 'Apache-2.0 / MIT', use: '扫描件与图片 OCR（WASM，内置离线中英文语言包）', commercial: true },
    { name: 'docx / exceljs / pptxgenjs', license: 'MIT', use: 'Word / Excel / PowerPoint 生成（办公文件工具箱内置）', commercial: true },
    { name: 'gifenc / @napi-rs/canvas', license: 'MIT', use: 'GIF 编码、图片加字、PDF 页面渲染', commercial: true },
    { name: 'msedge-tts', license: 'MIT', use: '微软 Edge 语音合成（纯 JS，替代 edge-tts CLI）', commercial: true },
    { name: 'unpdf', license: 'MIT', use: 'PDF 文本提取备用实现', commercial: true },
    { name: 'js-yaml', license: 'MIT', use: 'JSON ↔ YAML', commercial: true },
    { name: 'fflate', license: 'MIT', use: 'ZIP 数据读写与批量转换打包（内置）', commercial: true },
    { name: 'jsqr', license: 'Apache-2.0', use: '二维码识别与链接防钓鱼提示（纯 JS，vendor 兜底内置；支持 QR 二维码，不含一维条形码）', commercial: true },
    { name: 'qrcode', license: 'MIT', use: '文本生成二维码 PNG（纯 JS，内置）', commercial: true },
    { name: 'gifwrap', license: 'MIT', use: 'GIF 多帧解码与拆帧（已显式声明依赖，随包内置）', commercial: true },
    { name: 'gifenc', license: 'MIT', use: 'GIF 多帧编码合成（纯 JS，内置）', commercial: true },
    { name: 'FFmpeg / FFprobe（外部安装，不随插件分发）', license: '由用户自行安装的版本/构建决定（常见 GPL-3.0 或 LGPL-2.1；插件仅以独立进程调用，不再随包分发二进制）', use: '音频/视频转码、抽音轨、抽帧、媒体时长/轨道探测（需系统已安装 ffmpeg / ffprobe；缺失给中文安装指引）', commercial: true, external: true, source: 'https://ffmpeg.org/download.html' },
];

/** 解码器能力清单：设置页与 decoder_formats 工具共用同一口径 */
export const DECODER_GROUPS = [
    {
        id: 'audio', title: '音频', items: [
            { id: 'silk-wav', name: 'SILK ↔ WAV', input: '.silk/.slk；.wav', output: '.wav（24kHz 单声道 16bit）；.silk', limit: '单文件 ≤ 20 MB', tokens: '不耗 Token（本地转换）', time: '约 0.2~2 秒', builtin: true },
            { id: 'mp3-wav', name: 'MP3 → WAV / PCM', input: '.mp3', output: '.wav / .pcm（16bit）', limit: '单文件 ≤ 30 MB', tokens: '不耗 Token（本地转换）', time: '约 0.5~4 秒', builtin: true },
            { id: 'wav-pcm', name: 'WAV ↔ PCM；WAV → Base64', input: '.wav / .pcm', output: '.pcm / .wav / Base64 文本', limit: '单文件 ≤ 30 MB', tokens: '不耗 Token（本地转换）', time: '约 0.1~1 秒', builtin: true },
            { id: 'audio-other', name: 'M4A / AAC / OGG / FLAC 等音频转码', input: '常见音频格式（含 M4A/AAC/OGG/FLAC/AMR/WMA 等）', output: '.wav / .mp3 / .ogg / .m4a / .flac', limit: '建议 ≤ 100 MB', tokens: '不耗 Token（本地转换）', time: '约 0.5~10 秒（需外部安装的 FFmpeg）', builtin: false, external: true, fallback: '需先在本机安装 FFmpeg / FFprobe（见「运行环境与依赖」，缺失时给中文安装指引）' },
        ],
    },
    {
        id: 'video', title: '视频', items: [
            { id: 'video-probe', name: 'MP4/MOV 信息读取', input: '.mp4/.mov', output: '时长/分辨率/轨道等文本信息', limit: '单文件 ≤ 200 MB', tokens: '不耗 Token（本地）', time: '< 1 秒', builtin: true },
            { id: 'video-transcode', name: '视频转码 / 压缩 / 抽音轨 / 烧录 SRT 字幕', input: '常见视频格式（mp4/mov/mkv/webm/avi 等）；烧字幕传 subtitle_path', output: '.mp4 / .webm / .gif / .mp3 / 帧图片', limit: '建议 ≤ 200 MB', tokens: '不耗 Token（本地转换）', time: '约 3 秒~数分钟（需外部安装的 FFmpeg）', builtin: false, external: true, fallback: '需先在本机安装外部 FFmpeg（见「运行环境与依赖」，缺失时给中文安装指引）' },
        ],
    },
    {
        id: 'image', title: '图片', items: [
            { id: 'image-convert', name: '图片格式互转 / 缩放 / 压缩（含 WebP）', input: '.png/.jpg/.jpeg/.bmp/.tiff/.gif/.webp', output: '.png/.jpg/.bmp/.tiff/.gif/.webp', limit: '单文件 ≤ 30 MB', tokens: '不耗 Token（本地转换）', time: '约 0.3~3 秒', builtin: true },
            { id: 'image-stitch-slice', name: '长图拼接 / 宫格切图（九宫格等）', input: '多张图片（拼接）或单张图片（切图，1×1~12×12）', output: '.png 或 ZIP 压缩包', limit: '单次拼接 ≤ 30 张', tokens: '不耗 Token（本地转换）', time: '约 0.5~5 秒', builtin: true },
            { id: 'image-watermark-mosaic', name: '中文文字水印 / 局部马赛克', input: '图片 + 文字或区域坐标', output: '.png', limit: '区域 ≤ 50 个', tokens: '不耗 Token（本地转换）', time: '约 0.3~3 秒', builtin: true },
            { id: 'gif-tools', name: '多图合成 GIF / GIF 拆帧', input: '多张图片（合成）或单张 GIF（拆帧）', output: '.gif 或逐帧 .png / ZIP', limit: '合成 ≤ 60 帧；拆帧 ≤ 500 帧', tokens: '不耗 Token（本地转换）', time: '约 0.5~10 秒', builtin: true },
            { id: 'qr-tools', name: '二维码识别（含链接防钓鱼提示）与文本生成二维码', input: '二维码图片 或 文本内容', output: '.txt 识别结果 / .png 二维码', limit: '支持 QR 二维码（暂不含一维条形码）', tokens: '不耗 Token（本地识别）', time: '< 1 秒', builtin: true },
        ],
    },
    {
        id: 'document', title: '文档', items: [
            { id: 'md-html', name: 'Markdown ↔ HTML', input: '.md/.markdown/.html/.htm', output: '.html/.md', limit: '单文件 ≤ 5 MB', tokens: '不耗 Token（本地转换）', time: '< 1 秒', builtin: true },
            { id: 'docx-text', name: 'DOCX → TXT / Markdown', input: '.docx', output: '.txt/.md', limit: '单文件 ≤ 30 MB', tokens: '不耗 Token（本地转换）', time: '约 0.5~3 秒', builtin: true },
            { id: 'pdf-text', name: 'PDF → TXT', input: '.pdf（文本型，非扫描件）', output: '.txt', limit: '单文件 ≤ 50 MB', tokens: '不耗 Token（本地转换）', time: '约 1~10 秒', builtin: true },
            { id: 'data-convert', name: 'CSV ↔ JSON / TSV；JSON ↔ YAML', input: '.csv/.tsv/.json/.yaml/.yml', output: '.json/.csv/.tsv/.yaml/.yml', limit: '单文件 ≤ 10 MB', tokens: '不耗 Token（本地转换）', time: '< 1 秒', builtin: true },
            { id: 'txt-html', name: 'TXT ↔ HTML 纯文本', input: '.txt/.html', output: '.html/.txt', limit: '单文件 ≤ 5 MB', tokens: '不耗 Token（本地转换）', time: '< 1 秒', builtin: true },
            { id: 'doc-pdf-export', name: 'Markdown / TXT / HTML → PDF；MD / TXT → DOCX', input: '.md/.markdown/.txt/.html', output: '.pdf（A4 多页中文排版）/ .docx', limit: '文本 ≤ 2 MB', tokens: '不耗 Token（本地渲染）', time: '约 0.5~5 秒', builtin: true },
            { id: 'subtitle-srt-vtt', name: 'SRT ↔ VTT 字幕互转 / 文本导出字幕', input: '.srt/.vtt/.txt/.md 或分段 JSON', output: '.srt / .vtt', limit: '文本 ≤ 2 MB', tokens: '不耗 Token（本地转换）', time: '< 1 秒', builtin: true },
        ],
    },
    {
        id: 'other', title: '其他编码解码', items: [
            { id: 'text-codec', name: 'Base64 / Hex / URL / UTF-16LE 文本编解码', input: '文本或 .txt/.json 等文本文件', output: '文本', limit: '文本 ≤ 2 MB', tokens: '不耗 Token（本地转换）', time: '< 1 秒', builtin: true },
            { id: 'json-yaml', name: 'JSON 格式化 / 压缩 / YAML 互转', input: '.json/.yaml/.yml', output: '.json/.yaml', limit: '单文件 ≤ 10 MB', tokens: '不耗 Token（本地转换）', time: '< 1 秒', builtin: true },
            { id: 'batch-zip', name: '批量格式转换 + ZIP 打包（在线工作台/工具）', input: '最多 30 个文件', output: '逐文件转换 + 单个 .zip', limit: '受单文件 maxMB 限制', tokens: '不耗 Token（本地转换）', time: '按文件数量累加', builtin: true },
            { id: 'dedupe-files', name: '重复文件查重与清理（SHA-256 + 相似图片感知哈希）', input: '指定目录或下载/输出目录', output: '查重报告 + 隔离区移动（可还原）', limit: '最多扫描 3000 文件', tokens: '不耗 Token（本地扫描）', time: '约 1~20 秒', builtin: true },
            { id: 'hot-folder', name: '本地自动投递箱（丢入文件自动转换）', input: '投递箱目录内的新文件', output: '已完成 / 失败 子目录自动分拣', limit: '同单文件转换上限', tokens: '不耗 Token（本地转换）', time: '后台轮询约 1.5 秒', builtin: true },
        ],
    },
];

const TEXT_EXTS = ['.txt', '.md', '.markdown', '.json', '.yaml', '.yml', '.csv', '.tsv', '.html', '.htm', '.xml', '.log', '.srt', '.vtt'];
const TEXT_LIMIT = 2 * 1024 * 1024;

function extOf(p) { return extname(String(p || '')).toLowerCase(); }
function stemOf(p) { return basename(String(p || 'file')).replace(/\.[^.]+$/, '') || 'file'; }
function sanitizeName(s) { return String(s || '').replace(/[\r\n\t\\/:*?"<>|]+/g, '_').slice(0, 80) || 'file'; }
function ensureDir(dir) { mkdirSync(dir, { recursive: true }); return dir; }

/** 解析设置（按机器人隔离注入 dir） */
export function resolveSettings(config = {}) {
    const r = config && typeof config === 'object' ? config : {};
    return {
        enabled: r.enabled !== false,
        dir: resolve(expandHome(String(r.dir || '').trim() || join(process.cwd(), 'decoder-out'))),
        maxMB: Math.max(1, Math.min(500, Number(r.maxMB) || 50)),
        imageQuality: Math.max(1, Math.min(100, Number(r.imageQuality) || 85)),
        ffmpegPath: String(r.ffmpegPath || '').trim(),
        ffprobePath: String(r.ffprobePath || '').trim(),
        appId: String(r.appId || '').trim(),
        stickersDir: r.stickersDir ? resolve(expandHome(String(r.stickersDir))) : '',
        qrAutoScan: r.qrAutoScan !== false,
        hotFolderEnabled: r.hotFolderEnabled === true,
        hotFolderDir: String(r.hotFolderDir || '').trim(),
        hotFolderTo: String(r.hotFolderTo || 'txt').trim() || 'txt',
    };
}

/** 判断 candidate 是否在 root 内（防目录穿越） */
function isInside(root, candidate) {
    const rel = relative(resolve(root), resolve(candidate));
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function resolveInput(rawPath, roots) {
    const expanded = resolve(expandHome(String(rawPath || '').trim()));
    if (!expanded) throw new Error('请提供输入文件路径或文本内容');
    if (!roots.some((r) => r && isInside(r, expanded))) {
        throw new Error('输入文件不在当前机器人允许的目录内（仅允许工作区 / 下载目录 / 机器人数据目录），已拒绝读取；请把文件放到机器人工作区或先通过 QQ 发给机器人。');
    }
    if (!existsSync(expanded)) throw new Error(`找不到输入文件：${expanded}`);
    const st = statSync(expanded);
    if (!st.isFile()) throw new Error(`输入路径不是文件：${expanded}`);
    return { path: expanded, size: st.size };
}

function uniqueOut(outDir, stem, suffix, ext) {
    ensureDir(outDir);
    const e = ext.startsWith('.') ? ext : `.${ext}`;
    let name = `${sanitizeName(stem)}-${suffix}${e}`;
    let out = join(outDir, name);
    let n = 1;
    while (existsSync(out)) { name = `${sanitizeName(stem)}-${suffix}-${n}${e}`; out = join(outDir, name); n += 1; }
    return out;
}

/** 解析 WAV（PCM）为帧信息与 PCM16 buffer */
export function parseWav(buf) {
    if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('不是有效的 WAV 文件（缺少 RIFF/WAVE 头）');
    let offset = 12; let fmt = null; let data = null;
    while (offset + 8 <= buf.length) {
        const id = buf.toString('ascii', offset, offset + 4);
        const size = buf.readUInt32LE(offset + 4);
        const start = offset + 8;
        if (id === 'fmt ' && start + 16 <= buf.length) {
            fmt = { formatCode: buf.readUInt16LE(start), channels: buf.readUInt16LE(start + 2), sampleRate: buf.readUInt32LE(start + 4), bitsPerSample: buf.readUInt16LE(start + 14) };
        } else if (id === 'data') {
            data = buf.subarray(start, Math.min(buf.length, start + size));
            break;
        }
        offset = start + size + (size % 2);
    }
    if (!fmt || !data) throw new Error('WAV 文件缺少 fmt 或 data 块');
    if (fmt.formatCode !== 1 && fmt.formatCode !== 0xfffe) throw new Error('当前仅支持 PCM WAV（formatCode=1），该 WAV 可能是压缩编码');
    if (fmt.bitsPerSample !== 16) throw new Error(`当前仅支持 16bit PCM WAV（实际 ${fmt.bitsPerSample}bit）`);
    return { ...fmt, pcm: data };
}

/** 将多声道/任意采样率 PCM16 转为单声道指定采样率 PCM16（线性重采样） */
export function toMonoPcm16(pcm, channels, sampleRate, targetRate) {
    const frames = Math.floor(pcm.length / (2 * channels));
    const mono = new Int16Array(frames);
    for (let i = 0; i < frames; i += 1) {
        let sum = 0;
        for (let c = 0; c < channels; c += 1) sum += pcm.readInt16LE((i * channels + c) * 2);
        mono[i] = Math.max(-32768, Math.min(32767, Math.round(sum / channels)));
    }
    if (!targetRate || sampleRate === targetRate) return Buffer.from(mono.buffer);
    const ratio = sampleRate / targetRate;
    const outFrames = Math.max(1, Math.round(frames / ratio));
    const out = Buffer.alloc(outFrames * 2);
    for (let i = 0; i < outFrames; i += 1) {
        const pos = i * ratio;
        const i0 = Math.min(frames - 1, Math.floor(pos));
        const i1 = Math.min(frames - 1, i0 + 1);
        const frac = pos - i0;
        const v = Math.round(mono[i0] * (1 - frac) + mono[i1] * frac);
        out.writeInt16LE(Math.max(-32768, Math.min(32767, v)), i * 2);
    }
    return out;
}

/** 将 PCM16 单声道 buffer 封装为 WAV */
export function pcm16ToWav(pcm, sampleRate = 24000, channels = 1) {
    const header = Buffer.alloc(44);
    header.write('RIFF', 0, 'ascii');
    header.writeUInt32LE(36 + pcm.length, 4);
    header.write('WAVE', 8, 'ascii');
    header.write('fmt ', 12, 'ascii');
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(channels, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(sampleRate * channels * 2, 28);
    header.writeUInt16LE(channels * 2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36, 'ascii');
    header.writeUInt32LE(pcm.length, 40);
    return Buffer.concat([header, pcm]);
}

/** Float32 音轨 -> PCM16 单声道 */
function float32ToPcm16(channelData) {
    const ch = channelData[0] || new Float32Array(0);
    const len = Math.max(...channelData.map((c) => c.length), 0);
    const out = Buffer.alloc(len * 2);
    for (let i = 0; i < len; i += 1) {
        let sum = 0;
        for (const c of channelData) sum += c[i] ?? 0;
        const v = Math.max(-1, Math.min(1, sum / Math.max(1, channelData.length)));
        out.writeInt16LE(Math.round(v * 32767), i * 2);
    }
    return out;
}

function stripHtml(html) {
    return String(html || '')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/gi, "'")
        .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function parseCsv(text, sep = ',') {
    const rows = []; let row = []; let cell = ''; let inQ = false;
    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (inQ) {
            if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i += 1; } else inQ = false; }
            else cell += ch;
        } else if (ch === '"') inQ = true;
        else if (ch === sep) { row.push(cell); cell = ''; }
        else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
        else if (ch !== '\r') cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

function csvToJson(text, sep = ',') {
    const rows = parseCsv(text, sep);
    if (!rows.length) return [];
    const headers = rows[0].map((h, i) => h.trim() || `列${i + 1}`);
    return rows.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ''])));
}

function jsonToCsv(data, sep = ',') {
    const arr = Array.isArray(data) ? data : [data];
    if (!arr.length) return '';
    const keys = [...new Set(arr.flatMap((o) => (o && typeof o === 'object' ? Object.keys(o) : ['value'])))];
    const esc = (v) => { const s = v === null || v === undefined ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v)); return /["\n\r]|[${sep}]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return [keys.join(sep), ...arr.map((o) => keys.map((k) => esc(o && typeof o === 'object' ? o[k] : o)).join(sep))].join('\r\n');
}

function readMp4Info(buf) {
    if (buf.length < 16) throw new Error('不是有效的 MP4/MOV 文件（文件过短）');
    let durationSec = 0; let dims = '';
    let off = 0;
    while (off + 8 <= buf.length) {
        const size = buf.readUInt32BE(off);
        const type = buf.toString('ascii', off + 4, off + 8);
        if (size < 8 || off + size > buf.length) break;
        if (type === 'moov') {
            let p = off + 8;
            while (p + 8 <= off + size) {
                const s = buf.readUInt32BE(p); const t = buf.toString('ascii', p + 4, p + 8);
                if (s < 8 || p + s > off + size) break;
                if (t === 'mvhd') {
                    const version = buf[p + 8];
                    const timescale = version === 1 ? buf.readUInt32BE(p + 8 + 20) : buf.readUInt32BE(p + 8 + 12);
                    const duration = version === 1 ? Number(buf.readBigUInt64BE(p + 8 + 24)) : buf.readUInt32BE(p + 8 + 16);
                    if (timescale > 0) durationSec = duration / timescale;
                } else if (t === 'trak') {
                    let q = p + 8;
                    while (q + 8 <= p + s) {
                        const ts = buf.readUInt32BE(q); const tt = buf.toString('ascii', q + 4, q + 8);
                        if (ts < 8 || q + ts > p + s) break;
                        if (tt === 'tkhd' && ts >= 84) {
                            const w = buf.readUInt32BE(q + ts - 8) / 65536;
                            const h = buf.readUInt32BE(q + ts - 4) / 65536;
                            if (w > 0 && h > 0) dims = `${Math.round(w)}x${Math.round(h)}`;
                        }
                        q += ts;
                    }
                }
                p += s;
            }
        }
        off += size;
    }
    return { durationSec, dims };
}

function runCmd(cmd, args, timeoutMs = 120000) {
    return new Promise((resolveCmd, rejectCmd) => {
        let stdout = ''; let stderr = ''; let done = false;
        const child = spawn(cmd, args, { windowsHide: true });
        const timer = setTimeout(() => { if (!done) { done = true; try { child.kill('SIGKILL'); } catch {} rejectCmd(new Error('TIMEOUT')); } }, timeoutMs);
        child.stdout?.on('data', (d) => { stdout += String(d); });
        child.stderr?.on('data', (d) => { stderr += String(d); });
        child.on('error', (err) => { if (!done) { done = true; clearTimeout(timer); rejectCmd(err); } });
        child.on('close', (code) => { if (!done) { done = true; clearTimeout(timer); resolveCmd({ code, stdout, stderr }); } });
    });
}

export const apply = async (ctx, config = {}, deps = {}) => {
    const cfg = resolveSettings(config);
    if (!cfg.dir) throw new Error('decoder 需要 dir（当前机器人输出目录）');
    const outDir = ensureDir(cfg.dir);
    const baseRoots = [config.workspace, config.downloads, config.botDataDir, config.dir, config.knowledgeDir, config.stickersDir].filter(Boolean).map((p) => resolve(expandHome(String(p))));
    const hotRoot = cfg.hotFolderDir ? resolve(expandHome(cfg.hotFolderDir)) : join(outDir, 'hot-inbox');
    const roots = [...new Set([...baseRoots, hotRoot])];
    const suffix = deps.toolSuffix || '';
    const T = (n) => String(n) + suffix;
    const registry = ctx?.get?.('tools') || ctx;
    const log = ctx?.logger || console;
    const maxBytes = cfg.maxMB * 1024 * 1024;

    function resolveFfmpeg() {
        // 外部安装优先：显式配置/环境变量 → 系统安装位置与 PATH（兼容旧版托管目录副本）
        return resolveFfmpegPath(cfg.ffmpegPath);
    }
    function ffmpegMissingMessage() {
        return `未检测到外部安装的 FFmpeg（含 ffprobe）：请先在本机安装（${ffmpegInstallHint()}），或在「格式转换与解码 → 自定义 ffmpeg 路径」统一填写完整可执行文件路径（TTS/ASR/媒体摘要/视频处理共用此入口）。纯 JS/WASM 能力不受影响。`;
    }

    // ── F9 转换历史记录（按机器人输出目录独立保存，仅记录元数据，绝不删除文件）──
    const historyFile = join(outDir, 'history.json');
    function readHistory() {
        try {
            if (!existsSync(historyFile)) return [];
            const arr = JSON.parse(readFileSync(historyFile, 'utf8'));
            return Array.isArray(arr) ? arr : [];
        } catch { return []; }
    }
    function appendHistory(entry) {
        try {
            const arr = readHistory();
            arr.unshift({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, at: Date.now(), appId: cfg.appId || '', ...entry });
            writeFileSync(historyFile, JSON.stringify(arr.slice(0, 300), null, 2), 'utf8');
        } catch (err) { log?.warn?.(`${TAG} 写入转换历史失败：${err?.message || err}`); }
    }

    function checkSize(filePath, customMB) {
        const st = statSync(filePath);
        const limit = (customMB || cfg.maxMB) * 1024 * 1024;
        if (st.size > limit) throw new Error(`文件过大（${formatBytes(st.size)}），当前限制 ${formatBytes(limit)}；可调大「格式转换与解码 → 单文件大小上限」后重试`);
        return st.size;
    }

    async function convertAudio(input, from, to, args) {
        const toL = to.replace(/^\./, '').toLowerCase();
        if (from === 'silk' || from === 'slk') {
            if (!['wav', 'pcm'].includes(toL)) throw new Error('SILK 目前支持输出为 wav 或 pcm；请把目标格式改为 wav/pcm');
            const silk = await loadSilk();
            let decoded;
            try { decoded = await silk.decode(readFileSync(input), Number(args.sampleRate ?? args.sample_rate) || 24000); }
            catch (err) { throw new Error(`SILK 解码失败：文件可能不是有效的 SILK 语音条（${err instanceof Error ? err.message : err}）`); }
            const pcm = Buffer.from(decoded.data);
            const out = uniqueOut(outDir, stemOf(input), 'decoded', toL);
            if (toL === 'pcm') writeFileSync(out, pcm);
            else writeFileSync(out, pcm16ToWav(pcm, Number(args.sampleRate ?? args.sample_rate) || 24000, 1));
            return { output: out, detail: `SILK → ${toL.toUpperCase()}（${Math.round(decoded.duration || 0)}ms，内置 silk-wasm）` };
        }
        if (from === 'mp3') {
            if (!['wav', 'pcm'].includes(toL)) return convertWithFfmpeg(input, toL, args);
            const { MPEGDecoder } = await import('mpg123-decoder');
            const dec = new MPEGDecoder(); await dec.ready;
            let res;
            try { res = dec.decode(new Uint8Array(readFileSync(input))); }
            catch (err) { try { dec.free(); } catch {} throw new Error(`MP3 解码失败：文件可能损坏或不是标准 MP3（${err instanceof Error ? err.message : err}）`); }
            const pcm = float32ToPcm16(res.channelData || []);
            const rate = res.sampleRate || 44100;
            const out = uniqueOut(outDir, stemOf(input), 'decoded', toL);
            if (toL === 'pcm') writeFileSync(out, pcm);
            else writeFileSync(out, pcm16ToWav(pcm, rate, 1));
            try { dec.free(); } catch {}
            return { output: out, detail: `MP3 → ${toL.toUpperCase()}（${rate}Hz 单声道）` };
        }
        if (from === 'wav') {
            const wav = parseWav(readFileSync(input));
            if (toL === 'pcm') {
                const pcm = toMonoPcm16(wav.pcm, wav.channels, wav.sampleRate, Number(args.sampleRate ?? args.sample_rate) || wav.sampleRate);
                const out = uniqueOut(outDir, stemOf(input), 'pcm', 'pcm'); writeFileSync(out, pcm);
                return { output: out, detail: `WAV → PCM16（${Number(args.sampleRate ?? args.sample_rate) || wav.sampleRate}Hz 单声道）` };
            }
            if (toL === 'silk' || toL === 'slk') {
                const silk = await loadSilk();
                const pcm = toMonoPcm16(wav.pcm, wav.channels, wav.sampleRate, 24000);
                let enc;
                try { enc = await silk.encode(pcm, 24000); }
                catch (err) { throw new Error(`SILK 编码失败：${err instanceof Error ? err.message : err}`); }
                const out = uniqueOut(outDir, stemOf(input), 'encoded', 'silk'); writeFileSync(out, Buffer.from(enc.data));
                return { output: out, detail: `WAV → SILK（${Math.round(enc.duration || 0)}ms，24kHz）` };
            }
            if (toL === 'base64') {
                return { text: readFileSync(input).toString('base64'), detail: 'WAV → Base64 文本' };
            }
            if (['mp3', 'ogg', 'm4a', 'aac', 'flac'].includes(toL)) return convertWithFfmpeg(input, toL, args);
            throw new Error('WAV 支持输出 pcm / silk / base64 / mp3 / ogg / m4a / aac / flac');
        }
        if (from === 'pcm') {
            if (toL !== 'wav') throw new Error('PCM 支持输出 wav；请设置采样率参数 sampleRate（默认 24000）');
            const out = uniqueOut(outDir, stemOf(input), 'wav', 'wav');
            writeFileSync(out, pcm16ToWav(readFileSync(input), Number(args.sampleRate ?? args.sample_rate) || 24000, 1));
            return { output: out, detail: `PCM16 → WAV（${Number(args.sampleRate ?? args.sample_rate) || 24000}Hz 单声道）` };
        }
        // 其他音频/视频格式：交给外部安装的 ffmpeg 转码
        return convertWithFfmpeg(input, toL, args);
    }

    async function convertWithFfmpeg(input, toL, args = {}) {
        const ffmpeg = resolveFfmpeg();
        if (!ffmpeg) throw new Error(ffmpegMissingMessage());
        const out = uniqueOut(outDir, stemOf(input), 'converted', toL);
        const cmdArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', input];
        const isVideoOut = ['mp4', 'webm', 'mov', 'mkv', 'gif'].includes(toL);
        if (toL === 'mp3') cmdArgs.push('-vn', '-codec:a', 'libmp3lame', '-q:a', '4');
        else if (toL === 'wav') cmdArgs.push('-vn', '-codec:a', 'pcm_s16le');
        else if (toL === 'ogg') cmdArgs.push('-vn', '-codec:a', 'libvorbis', '-q:a', '5');
        else if (toL === 'flac') cmdArgs.push('-vn', '-codec:a', 'flac');
        else if (toL === 'm4a' || toL === 'aac') cmdArgs.push('-vn', '-codec:a', 'aac', '-b:a', '128k');
        else if (toL === 'mp4') cmdArgs.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart');
        else if (toL === 'webm') cmdArgs.push('-c:v', 'libvpx', '-crf', '30', '-b:v', '1M', '-c:a', 'libvorbis', '-q:a', '4');
        else if (toL === 'gif') cmdArgs.push('-vf', 'fps=12,scale=480:-1:flags=lanczos');
        else if (isVideoOut) cmdArgs.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-c:a', 'aac', '-b:a', '128k');
        else if (['jpg', 'jpeg', 'png', 'webp'].includes(toL)) cmdArgs.push('-frames:v', '1');
        const maxSide = Number(args.maxSide ?? args.max_side) || 0;
        const filters = [];
        if (maxSide > 0 && isVideoOut && toL !== 'gif') filters.push(`scale='min(${maxSide},iw)':-2`);
        const subRaw = String(args.subtitlePath || args.subtitle_path || '').trim();
        if (subRaw) {
            if (!isInsidePathAny(roots, subRaw)) throw new Error('字幕文件不在本机器人允许的目录内');
            if (!existsSync(subRaw)) throw new Error(`找不到字幕文件：${subRaw}`);
            const esc = String(subRaw).replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
            filters.push(`subtitles='${esc}'`);
        }
        if (filters.length) cmdArgs.push('-vf', filters.join(','));
        if (toL === 'jpg' || toL === 'jpeg') cmdArgs.push('-q:v', '3');
        cmdArgs.push(out);
        try {
            const r = await runCmd(ffmpeg, cmdArgs, 300000);
            if (r.code !== 0 || !existsSync(out) || statSync(out).size === 0) throw new Error((r.stderr || '').split(/\r?\n/).filter(Boolean).slice(-2).join(' ') || 'ffmpeg 退出异常');
            return { output: out, detail: `已用外部安装的 ffmpeg 转为 ${toL.toUpperCase()}`, builtin: false, external: true };
        } catch (err) {
            if (existsSync(out)) { try { unlinkSync(out); } catch {} }
            const raw = err instanceof Error ? err.message : String(err);
            const msg = /ENOENT/.test(raw)
                ? ffmpegMissingMessage()
                : `外部 ffmpeg 转换失败：请确认文件未损坏、格式与目标扩展名匹配（目标格式：${toL.toUpperCase()}）；如为特殊编码可先转为 mp4/wav/mp3 后重试。`;
            log?.warn?.(`${TAG} ffmpeg 转换失败：${raw}`);
            throw new Error(msg);
        }
    }

    async function convertImage(input, from, toL, args) {
        const target = toL === 'jpeg' ? 'jpg' : toL;
        if (!['png', 'jpg', 'bmp', 'tiff', 'gif', 'webp'].includes(target)) throw new Error('图片输出格式仅支持 png/jpg/bmp/tiff/gif/webp');
        let Jimp;
        try { Jimp = (await import('jimp')).default; }
        catch { throw new Error('内置图片转换库 jimp 加载失败，请重新安装插件（无需安装第三方软件）'); }
        let img;
        try {
            if (from === 'webp') {
                // WebP 由内置 webp-wasm（MIT）解码为 RGBA，再交给 jimp 统一处理；注意传独立 ArrayBuffer，避免 WASM 误读 Buffer 池偏移
                const webp = (await import('webp-wasm')).default;
                const raw = readFileSync(input);
                const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
                const decoded = await webp.decode(ab);
                if (!decoded) throw new Error('decode failed');
                img = new Jimp({ data: Buffer.from(decoded.data), width: decoded.width, height: decoded.height });
            } else {
                img = await Jimp.read(input);
            }
        }
        catch (err) { throw new Error(`图片解码失败：文件可能不是有效图片或格式不受支持（支持 png/jpg/bmp/tiff/gif/webp）`); }
        const maxSide = Number(args.maxSide ?? args.max_side) || 0;
        if (maxSide > 0 && Math.max(img.bitmap.width, img.bitmap.height) > maxSide) {
            const w = img.bitmap.width >= img.bitmap.height ? maxSide : Jimp.AUTO;
            const h = img.bitmap.width >= img.bitmap.height ? Jimp.AUTO : maxSide;
            img.resize(w, h);
        }
        if (target === 'jpg') img.quality(Math.max(1, Math.min(100, Number(args.quality) || cfg.imageQuality)));
        const out = uniqueOut(outDir, stemOf(input), 'converted', target);
        try {
            if (target === 'webp') {
                const webp = (await import('webp-wasm')).default;
                const buf = await webp.encode({ data: new Uint8ClampedArray(img.bitmap.data), width: img.bitmap.width, height: img.bitmap.height }, { quality: Math.max(1, Math.min(100, Number(args.quality) || cfg.imageQuality)) });
                writeFileSync(out, Buffer.from(buf));
            } else {
                await img.writeAsync(out);
            }
        }
        catch (err) { throw new Error(`图片转换为 ${target} 失败：${err instanceof Error ? err.message : err}`); }
        return { output: out, detail: `图片 → ${target.toUpperCase()}（${img.bitmap.width}x${img.bitmap.height}，jimp${target === 'webp' || from === 'webp' ? ' + webp-wasm' : ''} 内置）` };
    }

    function convertTextData(text, fromL, toL, args = {}) {
        const f = fromL.replace(/^\./, '').toLowerCase();
        const t = toL.replace(/^\./, '').toLowerCase();
        // base64/hex/url/utf16 codecs
        const codecMap = {
            b64: 'base64', base64: 'base64', hex: 'hex', url: 'url', uri: 'url', utf8: 'utf8', utf16le: 'utf16le', utf16: 'utf16le', html: 'html', txt: 'txt', text: 'txt',
        };
        if (codecMap[f] && codecMap[t]) {
            const fc = codecMap[f]; const tc = codecMap[t];
            if (fc === tc) return { text, detail: '源格式与目标格式相同，原样返回' };
            if (tc === 'base64') return { text: Buffer.from(text, fc === 'hex' ? 'hex' : 'utf8').toString('base64'), detail: '→ Base64' };
            if (fc === 'base64') {
                let buf; try { buf = Buffer.from(text.replace(/\s+/g, ''), 'base64'); } catch { throw new Error('Base64 内容无效，无法解码'); }
                return { text: tc === 'hex' ? buf.toString('hex') : tc === 'utf16le' ? buf.toString('utf16le') : buf.toString('utf8'), detail: 'Base64 解码' };
            }
            if (tc === 'hex') return { text: Buffer.from(text, 'utf8').toString('hex'), detail: '→ Hex' };
            if (fc === 'hex') {
                const clean = text.replace(/\s+/g, '');
                if (!/^[0-9a-fA-F]*$/.test(clean) || clean.length % 2) throw new Error('Hex 内容无效：仅允许 0-9 a-f，且长度必须为偶数');
                return { text: Buffer.from(clean, 'hex').toString('utf8'), detail: 'Hex 解码' };
            }
            if (tc === 'url') return { text: encodeURIComponent(text), detail: '→ URL 编码' };
            if (fc === 'url') { try { return { text: decodeURIComponent(text), detail: 'URL 解码' }; } catch { throw new Error('URL 编码内容无效，无法解码'); } }
            if (tc === 'utf16le') return { text: Buffer.from(text, 'utf8').toString('utf16le'), detail: 'UTF-8 → UTF-16LE' };
            if (fc === 'utf16le') return { text: Buffer.from(text, 'utf16le').toString('utf8'), detail: 'UTF-16LE → UTF-8' };
            if (tc === 'html') return { text: `<pre>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</pre>`, detail: '纯文本 → HTML' };
            if (tc === 'txt') return { text: stripHtml(text), detail: 'HTML/Markdown → 纯文本' };
        }
        // structured data
        if ((f === 'json') && (t === 'yaml' || t === 'yml')) {
            let data; try { data = JSON.parse(text); } catch (err) { throw new Error(`JSON 解析失败：${err instanceof Error ? err.message : err}`); }
            return convertTextDataDynamic(async () => { const yaml = await import('js-yaml'); return yaml.default.dump(data); }, 'JSON → YAML');
        }
        if ((f === 'yaml' || f === 'yml') && t === 'json') {
            return convertTextDataDynamic(async () => {
                const yaml = await import('js-yaml');
                let data; try { data = yaml.default.load(text); } catch (err) { throw new Error(`YAML 解析失败：${err instanceof Error ? err.message : err}`); }
                return JSON.stringify(data, null, 2);
            }, 'YAML → JSON');
        }
        if (f === 'json' && t === 'json') {
            let data; try { data = JSON.parse(text); } catch (err) { throw new Error(`JSON 解析失败：${err instanceof Error ? err.message : err}`); }
            return { text: JSON.stringify(data, null, args.minify ? 0 : 2), detail: args.minify ? 'JSON 压缩' : 'JSON 格式化' };
        }
        if ((f === 'csv' || f === 'tsv') && t === 'json') {
            const data = csvToJson(text, f === 'tsv' ? '\t' : ',');
            return { text: JSON.stringify(data, null, 2), detail: `${f.toUpperCase()} → JSON` };
        }
        if (f === 'json' && (t === 'csv' || t === 'tsv')) {
            let data; try { data = JSON.parse(text); } catch (err) { throw new Error(`JSON 解析失败：${err instanceof Error ? err.message : err}`); }
            return { text: jsonToCsv(data, t === 'tsv' ? '\t' : ','), detail: `JSON → ${t.toUpperCase()}` };
        }
        if ((f === 'csv' || f === 'tsv') && (t === 'csv' || t === 'tsv')) {
            // CSV ↔ TSV：解析为二维表后按目标分隔符重新输出
            const rows = parseCsv(text, f === 'tsv' ? '\t' : ',');
            const sep = t === 'tsv' ? '\t' : ',';
            const esc = (v) => { const s = String(v ?? ''); return (s.includes(sep) || /["\n\r]/.test(s)) ? `"${s.replace(/"/g, '""')}"` : s; };
            return { text: rows.map((r) => r.map(esc).join(sep)).join('\r\n'), detail: `${f.toUpperCase()} → ${t.toUpperCase()}` };
        }
        if ((f === 'md' || f === 'markdown') && t === 'html') {
            return convertTextDataDynamic(async () => { const { marked } = await import('marked'); return marked.parse(text); }, 'Markdown → HTML');
        }
        if ((f === 'html' || f === 'htm') && (t === 'md' || t === 'markdown')) {
            return convertTextDataDynamic(async () => { const TurndownService = (await import('turndown')).default; return new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' }).turndown(text); }, 'HTML → Markdown');
        }
        if (['srt', 'vtt'].includes(f) && (t === 'txt' || t === 'text')) {
            const cues = parseSubtitles(text);
            const plain = cues.length ? cues.map((c) => c.text).join('\n') : text.replace(/^WEBVTT[^\n]*\n+/i, '').split(/\n{2,}/).map((b) => b.split('\n').slice(1).join('\n')).join('\n');
            return { text: plain, detail: `${f.toUpperCase()} → 纯文本字幕台词` };
        }
        if (['srt', 'vtt'].includes(f) && ['srt', 'vtt'].includes(t) && f !== t) {
            return { text: toSubtitles(text, { format: t }), detail: `${f.toUpperCase()} → ${t.toUpperCase()} 字幕互转` };
        }
        if ((f === 'txt' || f === 'text') && (t === 'md' || t === 'markdown')) {
            return { text: text.split(/\r?\n/).map((l) => (l.trim() ? l : '')).join('\n'), detail: 'TXT → Markdown' };
        }
        if ((f === 'md' || f === 'markdown' || f === 'html' || f === 'htm') && (t === 'txt' || t === 'text')) {
            return { text: stripHtml(text), detail: 'Markdown/HTML → 纯文本' };
        }
        throw new Error(`不支持的内置文本转换：${f || '?'} → ${t || '?'}；可用 decoder_formats 查看支持的格式组合`);
    }

    // Small sync wrapper trick: structured conversions needing async imports return through a special marker
    function convertTextDataDynamic(fn, detail) { return { __async: fn, detail }; }

    async function convertDocument(input, from, toL, args) {
        if (from === 'docx') {
            if (!['txt', 'md', 'markdown'].includes(toL)) throw new Error('DOCX 目前支持输出 txt 或 md；请调整目标格式');
            const mammoth = (await import('mammoth')).default;
            let res;
            try { res = await mammoth.convertToHtml({ buffer: readFileSync(input) }); }
            catch (err) { throw new Error(`DOCX 解析失败：文件可能不是有效的 .docx（旧版 .doc 请另存为 .docx）`); }
            let text = stripHtml(res.value || '');
            if (toL === 'md' || toL === 'markdown') {
                const TurndownService = (await import('turndown')).default;
                text = new TurndownService({ headingStyle: 'atx' }).turndown(res.value || '');
            }
            const out = uniqueOut(outDir, stemOf(input), 'extracted', toL === 'markdown' ? 'md' : toL);
            writeFileSync(out, text, 'utf8');
            return { output: out, detail: `DOCX → ${toL.toUpperCase()}（mammoth 内置）` };
        }
        if (from === 'pdf') {
            if (toL !== 'txt' && toL !== 'text') throw new Error('PDF 文本提取目前支持输出 txt；扫描版 PDF 请使用办公文件工具箱的「PDF OCR」action=ocr（内置 tesseract.js + 中英文语言包，离线可用，无需安装外部软件）');
            const { extractText } = await import('unpdf');
            let res;
            try { res = await extractText(new Uint8Array(readFileSync(input)), { mergePages: true }); }
            catch (err) { throw new Error('PDF 文本提取失败：文件可能已加密、损坏或是扫描图片型 PDF（扫描件需 OCR，见运行环境与依赖中的 Tesseract）'); }
            const text = String(res.text || '').trim();
            if (!text) throw new Error('PDF 中没有可提取的文字（可能是扫描图片型 PDF）；请改用办公文件工具箱 pdf_tool 的 action=ocr（内置 tesseract.js + 中英文语言包）识别')
            const out = uniqueOut(outDir, stemOf(input), 'extracted', 'txt');
            writeFileSync(out, text, 'utf8');
            return { output: out, detail: `PDF → TXT（共 ${res.totalPages || '?'} 页，unpdf 内置）` };
        }
        throw new Error('文档转换仅内置支持 DOCX→TXT/MD、PDF→TXT、MD↔HTML；其他文档格式（如 DOC/PPT）请先转为 DOCX/PDF/Markdown');
    }

    function isInsidePathAny(list, target) {
        const t = resolve(expandHome(String(target)));
        return list.some((r) => r && isInside(r, t));
    }

    /** 统一入口：从文件转换（带历史记录） */
    async function convertFile(inputPath, to, args = {}) {
        const started = Date.now();
        const labelIn = basename(String(inputPath || ''));
        try {
            const r = await convertFileImpl(inputPath, to, args);
            appendHistory({
                kind: args.batchTag ? 'batch-item' : 'single', ok: true, from: r.from || String(inputPath).split('.').pop(), to: r.to || to,
                inputName: labelIn, output: r.output || '', outputBytes: r.output && existsSync(r.output) ? statSync(r.output).size : 0,
                inputBytes: r.inputBytes || 0, elapsedMs: Date.now() - started, detail: r.detail || '',
            });
            return r;
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            appendHistory({
                kind: 'single', ok: false, from: String(inputPath || '').split('.').pop(), to: String(to || ''),
                inputName: labelIn, output: '', elapsedMs: Date.now() - started, error: msg,
            });
            throw err;
        }
    }

    async function convertFileImpl(inputPath, to, args = {}) {
        if (!cfg.enabled) throw new Error('「格式转换与解码」模块已关闭，请在设置页开启');
        const input = resolveInput(inputPath, roots);
        checkSize(input.path, args.maxMB ?? args.max_mb);
        const from = String(args.from || extOf(input.path).replace(/^\./, '')).toLowerCase();
        const toL = String(to || '').replace(/^\./, '').toLowerCase();
        if (!toL) throw new Error('请提供目标格式 to（如 wav / png / txt / html / json）');
        const hasTransform = Boolean(args.subtitlePath || args.subtitle_path || args.burn_subtitles || args.reencode || Number(args.maxSide ?? args.max_side) > 0 || Number(args.quality) > 0 || (from === 'mp4' && toL === 'mp4'));
        if (from === toL && !hasTransform) throw new Error(`源格式与目标格式相同（${from}），无需转换；如需压缩或调整尺寸请勾选「同格式压缩/重编码」或填写缩放边长`);
        const started = Date.now();
        if (toL === 'pdf' && ['txt', 'md', 'markdown', 'html', 'htm'].includes(from)) {
            if (input.size > TEXT_LIMIT) throw new Error('导出 PDF 的文本文件超过 2 MB 上限，请拆分后重试');
            const pdfBuf = await renderTextPdf(readFileSync(input.path, 'utf8'), { from, title: stemOf(input.path) });
            const out = uniqueOut(outDir, stemOf(input.path), 'export', 'pdf');
            writeFileSync(out, pdfBuf);
            return { output: out, detail: `导出 PDF（A4 中文排版，${formatBytes(pdfBuf.length)}，pdf-lib + canvas 内置）`, from, to: toL, input: input.path, inputBytes: input.size, elapsedMs: Date.now() - started };
        }
        if (toL === 'docx' && ['txt', 'md', 'markdown'].includes(from)) {
            if (input.size > TEXT_LIMIT) throw new Error('导出 DOCX 的文本文件超过 2 MB 上限');
            const buf = await renderTextDocx(readFileSync(input.path, 'utf8'), { from, title: stemOf(input.path) });
            const out = uniqueOut(outDir, stemOf(input.path), 'export', 'docx');
            writeFileSync(out, buf);
            return { output: out, detail: '导出 Word DOCX（docx 内置）', from, to: toL, input: input.path, inputBytes: input.size, elapsedMs: Date.now() - started };
        }
        if (['srt', 'vtt'].includes(toL) && (TEXT_EXTS.includes('.' + from) || from === 'text')) {
            if (input.size > TEXT_LIMIT) throw new Error('字幕文本超过 2 MB 上限');
            const subText = toSubtitles(readFileSync(input.path, 'utf8'), { format: toL, durationSec: Number(args.durationSec ?? args.duration_sec) || 0 });
            const out = uniqueOut(outDir, stemOf(input.path), 'subtitles', toL);
            writeFileSync(out, subText, 'utf8');
            return { output: out, text: subText.slice(0, 2000), detail: `生成 ${toL.toUpperCase()} 字幕（纯本地排版；未提供时长时按句长估算时间轴）`, from, to: toL, input: input.path, inputBytes: input.size, elapsedMs: Date.now() - started };
        }
        if (['qr', 'qrcode'].includes(toL) && ['png', 'jpg', 'jpeg', 'bmp', 'webp', 'gif', 'tiff'].includes(from)) {
            const qr = await decodeQrFromImage(input.path);
            const text = qr.found
                ? `识别结果：\n${qr.text}\n\n${qr.safety.length ? qr.safety.map((s) => `${s.url} → ${s.safeHint}`).join('\n') : (qr.text.match(/^https?:\/\//i) ? '' : '非网页链接内容。')}`
                : '未在这张图片中识别到二维码。请确认图片清晰完整、二维码未被裁切或遮挡（当前内置 jsQR 仅支持 QR 二维码，不支持一维条形码）。';
            const out = uniqueOut(outDir, stemOf(input.path), 'qr', 'txt');
            writeFileSync(out, text, 'utf8');
            return { output: out, text, qr, detail: qr.found ? '二维码识别成功（内置 jsQR）' : '未识别到二维码', from, to: toL, input: input.path, inputBytes: input.size, elapsedMs: Date.now() - started };
        }
        if (toL === 'zip') {
            const out = uniqueOut(outDir, stemOf(input.path), 'packed', 'zip');
            const zipped = zipSync({ [basename(input.path)]: new Uint8Array(readFileSync(input.path)) }, { level: 6 });
            writeFileSync(out, zipped);
            return { output: out, detail: `已打包 ZIP（${formatBytes(zipped.length)}）`, from, to: toL, input: input.path, inputBytes: input.size, elapsedMs: Date.now() - started };
        }
        if (from === 'silk' || from === 'slk' || ['mp3', 'wav', 'pcm'].includes(from) || ['silk', 'slk', 'mp3', 'wav', 'pcm', 'ogg', 'opus', 'm4a', 'aac', 'flac'].includes(from)) {
            const r = await convertAudio(input.path, from === 'slk' ? 'silk' : from, toL, args);
            return { ...r, from, to: toL, input: input.path, inputBytes: input.size, elapsedMs: Date.now() - started };
        }
        if (['png', 'jpg', 'jpeg', 'bmp', 'tiff', 'tif', 'gif', 'webp'].includes(from)) {
            const r = await convertImage(input.path, from, toL, args);
            return { ...r, from, to: toL, input: input.path, inputBytes: input.size, elapsedMs: Date.now() - started };
        }
        if (['mp4', 'mov', 'm4v'].includes(from)) {
            if (toL === 'info' || toL === 'json') {
                const info = readMp4Info(readFileSync(input.path));
                const text = `时长：${info.durationSec ? info.durationSec.toFixed(2) + ' 秒' : '未知'}\n分辨率：${info.dims || '未知'}`;
                const out = uniqueOut(outDir, stemOf(input.path), 'info', 'txt'); writeFileSync(out, text, 'utf8');
                return { output: out, text, detail: 'MP4/MOV 信息读取（内置解析）', from, to: toL, input: input.path, elapsedMs: Date.now() - started };
            }
            const r = await convertWithFfmpeg(input.path, toL, args);
            return { ...r, from, to: toL, input: input.path, inputBytes: input.size, elapsedMs: Date.now() - started };
        }
        if (['docx', 'pdf'].includes(from)) {
            const r = await convertDocument(input.path, from, toL, args);
            return { ...r, from, to: toL, input: input.path, inputBytes: input.size, elapsedMs: Date.now() - started };
        }
        const textExts = TEXT_EXTS.map((e) => e.slice(1));
        if (textExts.includes(from) || textExts.includes(toL) || ['base64', 'hex', 'url', 'utf16le', 'utf16', 'b64'].includes(from) || ['base64', 'hex', 'url', 'utf16le', 'utf16', 'b64'].includes(toL)) {
            if (input.size > TEXT_LIMIT) throw new Error('文本文件超过 2 MB 内联转换上限，请拆分为较小文件');
            let text = readFileSync(input.path, 'utf8');
            if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
            let r = convertTextData(text, from, toL, args);
            if (r?.__async) { const outText = await r.__async(); r = { text: outText, detail: r.detail }; }
            const out = uniqueOut(outDir, stemOf(input.path), 'converted', toL);
            writeFileSync(out, r.text, 'utf8');
            return { ...r, output: out, from, to: toL, input: input.path, inputBytes: input.size, elapsedMs: Date.now() - started };
        }
        throw new Error(`暂不支持 ${from || '未知'} → ${toL} 的内置转换；可调用 decoder_formats 查看支持范围（纯本地支持 txt/md/html→pdf/docx、字幕互转、图片工具箱、二维码、批量 ZIP 等；音频视频非内置格式需外部 FFmpeg）`);
    }

    /** 统一入口：直接转换一段文本（文本类不落盘；PDF/DOCX/二维码图片写入输出目录并返回 output） */
    async function convertText(text, from, to, args = {}) {
        if (!cfg.enabled) throw new Error('「格式转换与解码」模块已关闭，请在设置页开启');
        if (Buffer.byteLength(String(text || ''), 'utf8') > TEXT_LIMIT) throw new Error('文本超过 2 MB 内联转换上限');
        const fromL = String(from || 'txt').replace(/^\./, '').toLowerCase();
        const toL = String(to || '').replace(/^\./, '').toLowerCase();
        const src = String(text ?? '');
        const started = Date.now();
        try {
            if (toL === 'pdf' && ['txt', 'md', 'markdown', 'html', 'htm'].includes(fromL)) {
                const buf = await renderTextPdf(src, { from: fromL, title: args.title || '文档导出' });
                const out = uniqueOut(outDir, 'text-export', 'pdf', 'pdf');
                writeFileSync(out, buf);
                const res = { text: `已生成 PDF 文件（${formatBytes(buf.length)}）`, output: out, detail: `导出 PDF（${formatBytes(buf.length)}）`, from: fromL, to: toL };
                appendHistory({ kind: 'text', ok: true, from: fromL, to: toL, inputName: '内联文本', output: out, outputBytes: buf.length, elapsedMs: Date.now() - started, detail: res.detail });
                return res;
            }
            if (toL === 'docx' && ['txt', 'md', 'markdown'].includes(fromL)) {
                const buf = await renderTextDocx(src, { from: fromL, title: args.title || '文档导出' });
                const out = uniqueOut(outDir, 'text-export', 'docx', 'docx');
                writeFileSync(out, buf);
                const res = { text: `已生成 Word 文件（${formatBytes(buf.length)}）`, output: out, detail: '导出 DOCX', from: fromL, to: toL };
                appendHistory({ kind: 'text', ok: true, from: fromL, to: toL, inputName: '内联文本', output: out, outputBytes: buf.length, elapsedMs: Date.now() - started, detail: res.detail });
                return res;
            }
            if (['srt', 'vtt'].includes(toL) && ['txt', 'text', 'srt', 'vtt', 'md'].includes(fromL)) {
                const body = toSubtitles(src, { format: toL, durationSec: Number(args.durationSec ?? args.duration_sec) || 0 });
                return { text: body, detail: `${fromL} → ${toL.toUpperCase()} 字幕`, from: fromL, to: toL, approximate: !Number(args.durationSec) };
            }
            if (toL === 'qr' || toL === 'qrcode') {
                const png = await makeQrPng(src, { width: Number(args.width) || 320 });
                const out = uniqueOut(outDir, 'qr-code', 'qrcode', 'png');
                writeFileSync(out, png);
                const res = { text: `二维码内容：${src.slice(0, 200)}`, output: out, detail: `已生成二维码 PNG（${formatBytes(png.length)}）`, from: fromL, to: 'qr' };
                appendHistory({ kind: 'text', ok: true, from: fromL, to: 'qr', inputName: '内联文本', output: out, outputBytes: png.length, elapsedMs: Date.now() - started, detail: res.detail });
                return res;
            }
            const r = convertTextData(src, fromL, toL, args);
            if (r?.__async) { const outText = await r.__async(); return { text: outText, detail: r.detail, from: fromL, to: toL }; }
            return { ...r, from: fromL, to: toL };
        } catch (err) {
            appendHistory({ kind: 'text', ok: false, from: fromL, to: toL, inputName: '内联文本', output: '', elapsedMs: Date.now() - started, error: err instanceof Error ? err.message : String(err) });
            throw err;
        }
    }

    // ── F2 批量转换 + ZIP 打包（单文件失败不中断整批，报告中如实列出原因）──
    async function convertBatch(inputPaths, to, args = {}) {
        const list = (Array.isArray(inputPaths) ? inputPaths : []).slice(0, 30);
        if (list.length === 0) throw new Error('请至少提供 1 个待转换文件（单次最多 30 个）');
        const started = Date.now();
        const items = [], zipEntries = {};
        let okCount = 0;
        for (let i = 0; i < list.length; i += 1) {
            const p = list[i];
            try {
                const r = await convertFile(p, to, { ...args, batchTag: true });
                items.push({ ok: true, input: r.input, inputName: basename(String(p)), output: r.output || '', detail: r.detail || '', elapsedMs: r.elapsedMs });
                okCount += 1;
                if (r.output && existsSync(r.output)) {
                    const ename = `${String(i + 1).padStart(2, '0')}-${sanitizeName(basename(r.output))}`;
                    zipEntries[ename] = new Uint8Array(readFileSync(r.output));
                } else if (typeof r.text === 'string') {
                    zipEntries[`${i + 1}-result.txt`] = new Uint8Array(Buffer.from(r.text, 'utf8'));
                }
            } catch (err) {
                items.push({ ok: false, input: String(p), inputName: basename(String(p)), error: err instanceof Error ? err.message : String(err) });
            }
        }
        if (okCount === 0) {
            const reasons = items.map((x) => `${x.inputName}：${x.error}`).join('\n');
            throw new Error(`本批 ${items.length} 个文件全部转换失败，未生成 ZIP：\n${reasons}`);
        }
        const zipped = zipSync(zipEntries, { level: 6 });
        const zipPath = uniqueOut(outDir, `batch-${items.length}files`, 'converted', 'zip');
        writeFileSync(zipPath, zipped);
        const detail = `批量转换完成：成功 ${okCount} / ${items.length} 个，已打包 ZIP（${formatBytes(zipped.length)}）${okCount < items.length ? '；部分失败文件原因见明细' : ''}`;
        appendHistory({ kind: 'batch', ok: true, from: 'batch', to: String(to), inputName: `${items.length} 个文件`, output: zipPath, outputBytes: zipped.length, elapsedMs: Date.now() - started, detail });
        return { output: zipPath, zipBytes: zipped.length, total: items.length, succeeded: okCount, failed: items.length - okCount, items, detail, elapsedMs: Date.now() - started };
    }

    // ── F3 / F4 / F5 图片工具箱（统一调度，所有输入必须在本机器人允许目录内）──
    async function imageTool(action, inputPaths = [], args = {}) {
        const act = String(action || '').trim();
        const started = Date.now();
        const inputs = (Array.isArray(inputPaths) ? inputPaths : [inputPaths]).filter(Boolean).map((p) => resolveInput(p, roots).path);
        const outputs = [];
        let zipPath = '', detail = '', meta = {};
        try {
            if (act === 'stitch') {
                const r = await stitchImages(inputs, { direction: args.direction || 'vertical', gap: Number(args.gap ?? 8) });
                const out = uniqueOut(outDir, 'stitch', 'long', 'png'); writeFileSync(out, r.buffer);
                outputs.push(out); meta = { width: r.width, height: r.height };
                detail = `已拼接 ${inputs.length} 张图片为 ${r.width}×${r.height} 长图`;
            } else if (act === 'slice_grid') {
                if (!inputs.length) throw new Error('宫格切图需要 1 张输入图片');
                const cells = await sliceGridImage(inputs[0], { rows: Number(args.rows) || 3, cols: Number(args.cols) || 3 });
                const folder = ensureDir(join(outDir, `grid-${Date.now()}`));
                const entries = {};
                for (const c of cells) {
                    const p = join(folder, c.name); writeFileSync(p, c.buffer); outputs.push(p);
                    entries[c.name] = new Uint8Array(c.buffer);
                }
                zipPath = uniqueOut(outDir, 'grid', 'slices', 'zip');
                writeFileSync(zipPath, zipSync(entries, { level: 6 }));
                meta = { folder, rows: Number(args.rows) || 3, cols: Number(args.cols) || 3 };
                detail = `已切成 ${cells.length} 块 PNG（已打包 ZIP，也可单张下载）`;
            } else if (act === 'watermark') {
                if (!inputs.length) throw new Error('文字水印需要 1 张输入图片');
                const buf = await watermarkImage(inputs[0], { text: args.text || args.watermarkText || args.watermark_text || 'QQBot Ultra', position: args.position || 'br', opacity: Number(args.opacity) || 0.6, fontSize: Number(args.fontSize || args.font_size) || 28 });
                const out = uniqueOut(outDir, stemOf(inputs[0]) + '-wm', 'mark', 'png'); writeFileSync(out, buf);
                outputs.push(out); detail = '已添加文字水印（新文件，不覆盖原图）';
            } else if (act === 'mosaic') {
                if (!inputs.length) throw new Error('局部马赛克需要 1 张输入图片');
                let regions = args.regions;
                if (typeof regions === 'string') {
                    try { regions = JSON.parse(regions); } catch {
                        regions = regions.split(/[;；\n]/).map((s) => s.trim()).filter(Boolean).map((seg) => {
                            const nums = seg.split(/[,，\s]+/).map(Number);
                            return { x: nums[0], y: nums[1], w: nums[2], h: nums[3] };
                        });
                    }
                }
                regions = (regions || []).map((r) => ({ x: Number(r.x), y: Number(r.y), w: Number(r.w), h: Number(r.h) })).filter((r) => [r.x, r.y, r.w, r.h].every(Number.isFinite));
                const buf = await mosaicImage(inputs[0], { regions, blockSize: Number(args.blockSize || args.block_size) || 14 });
                const out = uniqueOut(outDir, stemOf(inputs[0]) + '-mosaic', 'pixel', 'png'); writeFileSync(out, buf);
                outputs.push(out); meta = { regions: regions.length }; detail = `已打码 ${meta.regions} 个区域（新文件，不覆盖原图）`;
            } else if (act === 'gif_make') {
                const r = await imagesToGif(inputs, { delayMs: Number(args.delayMs || args.delay_ms) || 150, width: Number(args.width) || 360 });
                const out = uniqueOut(outDir, 'animated', 'frames', 'gif'); writeFileSync(out, r.buffer);
                outputs.push(out); meta = { frames: r.frames, width: r.width, height: r.height };
                detail = `已用 ${r.frames} 张图片合成 GIF（${r.width}×${r.height}，${formatBytes(r.buffer.length)}）`;
            } else if (act === 'gif_split') {
                if (!inputs.length) throw new Error('GIF 拆帧需要 1 个 GIF 文件');
                const r = await splitGifFrames(inputs[0]);
                const folder = ensureDir(join(outDir, `gif-frames-${Date.now()}`));
                const entries = {};
                for (const f of r.frames) {
                    const p = join(folder, f.name); writeFileSync(p, f.buffer); outputs.push(p);
                    entries[f.name] = new Uint8Array(f.buffer);
                }
                zipPath = uniqueOut(outDir, stemOf(inputs[0]), 'frames', 'zip');
                writeFileSync(zipPath, zipSync(entries, { level: 6 }));
                meta = { totalFrames: r.totalFrames, folder }; detail = `已从 GIF 拆出 ${r.returned} 帧 PNG（已打包 ZIP）`;
            } else if (act === 'qr_decode') {
                if (!inputs.length) throw new Error('二维码识别需要 1 张二维码图片');
                const qr = await decodeQrFromImage(inputs[0]);
                meta = qr;
                detail = qr.found ? `识别到二维码：${qr.text.slice(0, 300)}` : '未识别到二维码（当前仅支持 QR 二维码，不含一维条形码）';
                if (qr.found) {
                    const txt = `${qr.text}\n\n${qr.safety.map((s) => `${s.url} → ${s.safeHint}`).join('\n')}`;
                    const out = uniqueOut(outDir, 'qr-result', 'scan', 'txt'); writeFileSync(out, txt, 'utf8'); outputs.push(out);
                }
            } else if (act === 'qr_make') {
                const textVal = String(args.text || '').trim();
                if (!textVal) throw new Error('请提供要生成二维码的文本或链接');
                const buf = await makeQrPng(textVal, { width: Number(args.width) || 320 });
                const out = uniqueOut(outDir, 'qr-code', 'gen', 'png'); writeFileSync(out, buf);
                outputs.push(out); meta = { text: textVal.slice(0, 300) }; detail = '已生成二维码 PNG';
            } else {
                throw new Error(`未知的图片工具动作：${act || '(空)'}；可选 stitch / slice_grid / watermark / mosaic / gif_make / gif_split / qr_decode / qr_make`);
            }
            appendHistory({ kind: 'image-tool', ok: true, from: act, to: act, inputName: inputs.length ? basename(inputs[0]) : '内联文本', output: outputs[0] || zipPath || '', outputBytes: (outputs[0] && existsSync(outputs[0]) ? statSync(outputs[0]).size : 0), elapsedMs: Date.now() - started, detail });
            return { action: act, outputs, zip: zipPath, detail, meta, elapsedMs: Date.now() - started };
        } catch (err) {
            appendHistory({ kind: 'image-tool', ok: false, from: act, to: act, inputName: inputs.length ? basename(inputs[0]) : '内联文本', output: '', elapsedMs: Date.now() - started, error: err instanceof Error ? err.message : String(err) });
            throw err;
        }
    }

    // ── F9 历史与输出目录清理（先预览、确认后移入 .trash 隔离，不碰 uploads 与子目录）──
    function listHistory({ limit = 100 } = {}) {
        const all = readHistory();
        const items = all.slice(0, Math.max(1, Math.min(300, Number(limit) || 100)));
        const okCount = all.filter((x) => x.ok).length;
        let dirBytes = 0, trashBytes = 0;
        const collect = (dir, isTrash) => {
            let names = [];
            try { names = readdirSync(dir, { withFileTypes: true }); } catch { return; }
            for (const ent of names) {
                if (!ent.isFile()) continue;
                try { const sz = statSync(join(dir, ent.name)).size; if (isTrash) trashBytes += sz; else dirBytes += sz; } catch { /* ignore */ }
            }
        };
        collect(outDir, false);
        const trashDir = join(outDir, '.trash');
        collect(trashDir, true);
        return {
            items, outDir, trashDir,
            summary: { total: all.length, ok: okCount, failed: all.length - okCount, dirBytes, trashBytes },
        };
    }

    function cleanupOutputs({ olderThanDays = 30, maxTotalMB = 0, confirmed = false, purgeTrash = false } = {}) {
        const trashDir = ensureDir(join(outDir, '.trash'));
        if (purgeTrash) {
            if (confirmed !== true) return { ok: false, error: '彻底清空回收站需要明确确认（confirmed=true）。' };
            let freed = 0, count = 0;
            for (const ent of readdirSync(trashDir, { withFileTypes: true })) {
                if (!ent.isFile()) continue;
                const p = join(trashDir, ent.name);
                try { freed += statSync(p).size; unlinkSync(p); count += 1; } catch { /* ignore */ }
            }
            return { ok: true, purged: true, removedFiles: count, freedBytes: freed, message: `已彻底清空回收站：删除 ${count} 个隔离文件，释放 ${formatBytes(freed)}（未触碰任何原始输入文件）` };
        }
        const days = Math.max(0, Number(olderThanDays) || 0);
        const capBytes = Math.max(0, Number(maxTotalMB) || 0) * 1024 * 1024;
        if (days === 0 && capBytes === 0) return { ok: false, error: '请设置清理天数（olderThanDays）或容量上限（maxTotalMB）后再预览清理。' };
        const now = Date.now();
        const files = [];
        for (const ent of readdirSync(outDir, { withFileTypes: true })) {
            if (!ent.isFile() || ent.name === 'history.json' || ent.name === 'dedupe-last-scan.json') continue;
            const p = join(outDir, ent.name);
            try { const st = statSync(p); files.push({ name: ent.name, path: p, bytes: st.size, mtimeMs: st.mtimeMs, ageDays: Math.floor((now - st.mtimeMs) / 86400000) }); } catch { /* ignore */ }
        }
        files.sort((a, b) => b.mtimeMs - a.mtimeMs);
        const picked = new Map();
        if (days > 0) for (const f of files) if (now - f.mtimeMs >= days * 86400000) picked.set(f.path, { ...f, reason: `超过 ${days} 天未使用` });
        if (capBytes > 0) {
            let acc = 0;
            for (const f of files) {
                acc += f.bytes;
                if (acc > capBytes && !picked.has(f.path)) picked.set(f.path, { ...f, reason: `超出目录容量预算 ${formatBytes(capBytes)}` });
            }
        }
        const candidates = [...picked.values()];
        const totalBytes = candidates.reduce((s, c) => s + c.bytes, 0);
        if (confirmed !== true) {
            return { ok: true, dryRun: true, confirmed: false, candidates, totalCount: candidates.length, totalBytes, message: candidates.length ? `预览到 ${candidates.length} 个可清理产物（合计 ${formatBytes(totalBytes)}）。确认后它们只会移入本目录的 .trash 回收区，原始输入文件不受影响。` : '按当前条件没有需要清理的旧产物。' };
        }
        let moved = 0;
        for (const c of candidates) {
            try {
                if (!isInside(outDir, c.path) || basename(c.path) !== c.name) continue;
                let dest = join(trashDir, c.name);
                const ext0 = extname(c.name), stem0 = c.name.slice(0, c.name.length - ext0.length) || 'file';
                let seq = 1;
                while (existsSync(dest)) { dest = join(trashDir, `${stem0}-${seq++}${ext0}`); }
                moveFileSafeSync(c.path, dest);
                moved += 1;
            } catch { /* 跳过已被移动的文件 */ }
        }
        appendHistory({ kind: 'cleanup', ok: true, from: 'cleanup', to: 'trash', inputName: `${moved} 个产物`, output: trashDir, outputBytes: totalBytes, elapsedMs: 0, detail: `清理旧产物 ${moved} 个移入 .trash（${formatBytes(totalBytes)}）` });
        return { ok: true, dryRun: false, movedCount: moved, freedBytes: totalBytes, trashDir, message: `已把 ${moved} 个旧产物移入回收区 .trash（合计 ${formatBytes(totalBytes)}），原始输入文件未受影响。` };
    }

    // ── F10 查重扫描与确认清理（白名单目录 + 上次扫描清单 + SHA-256 复核）──
    const quarantineRoot = join(config.botDataDir || outDir, 'dedupe-quarantine');
    const scanManifestFile = join(outDir, 'dedupe-last-scan.json');
    function resolveScanRoot(scope, customDir) {
        const s = String(scope || 'outputs');
        const candidates = {
            outputs: outDir,
            downloads: config.downloads || outDir,
            workspace: config.workspace || outDir,
            stickers: cfg.stickersDir || join(config.botDataDir || outDir, 'stickers'),
            data: config.botDataDir || outDir,
        };
        const allowed = [...new Set([...baseRoots, outDir, cfg.stickersDir].filter(Boolean))];
        if (s !== 'custom') return { root: candidates[s] || outDir, allowed };
        const target = resolve(expandHome(String(customDir || '').trim()));
        if (!customDir || !allowed.some((r) => isInside(r, target))) throw new Error('自定义查重目录必须位于当前机器人的工作区 / 下载目录 / 数据目录 / 输出目录内，已拒绝越界扫描。');
        return { root: target, allowed };
    }

    async function dedupeScan({ scope = 'outputs', dir = '', minKB = 0, includeSimilar = true } = {}) {
        const { root, allowed } = resolveScanRoot(scope, dir);
        const res = await scanDuplicates({ roots: [root], minBytes: Math.max(0, Number(minKB) || 0) * 1024, includeSimilar: includeSimilar !== false });
        const keepPaths = [...new Set([...res.groups.map((g) => g.keep), ...res.similarGroups.map((g) => g.keep)])];
        const candidatePaths = [...new Set([...res.groups.flatMap((g) => g.duplicates), ...res.similarGroups.flatMap((g) => g.duplicates)])];
        const exactCandidatePaths = [...new Set(res.groups.flatMap((g) => g.duplicates))];
        writeFileSync(scanManifestFile, JSON.stringify({ scope: root, allowed, keepPaths, candidatePaths, exactCandidatePaths, manifest: res.manifest, quarantineRoot }, null, 2), 'utf8');
        const { manifest, ...publicRes } = res;
        return { ...publicRes, scanRoot: root, manifestSaved: true, scope };
    }

    function dedupeClean({ paths = [], confirmed = false } = {}) {
        if (confirmed !== true) return { ok: false, error: '清理重复文件前必须先查看扫描结果并明确确认；本次未移动任何文件。' };
        if (!existsSync(scanManifestFile)) return { ok: false, error: '尚未执行过查重扫描（或记录已清除），请先扫描再勾选清理。' };
        const saved = JSON.parse(readFileSync(scanManifestFile, 'utf8'));
        const allowSet = new Set(saved.candidatePaths || []);
        const selected = (Array.isArray(paths) ? paths : []).filter((p) => allowSet.has(resolve(String(p))));
        if (!selected.length) return { ok: false, error: '没有可清理的勾选项：只能清理上次扫描报告中被列为「重复副本」的文件（保留项绝不动）。' };
        const baseBatch = join(quarantineRoot, new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14));
        let batchDir = baseBatch, seqB = 1;
        while (existsSync(join(batchDir, 'quarantine-manifest.json'))) { batchDir = `${baseBatch}-${seqB++}`; }
        const r = quarantineDuplicates({
            paths: selected,
            protectedPaths: saved.keepPaths || [],
            manifest: saved.manifest || {},
            allowedRoots: saved.allowed || baseRoots,
            quarantineDir: batchDir,
            confirmed: true,
        });
        appendHistory({ kind: 'dedupe', ok: r.ok !== false, from: 'dedupe', to: 'quarantine', inputName: `${selected.length} 项`, output: r.quarantineDir || '', outputBytes: r.reclaimedBytes || 0, elapsedMs: 0, detail: `查重清理：移入隔离区 ${r.movedCount || 0} 个文件（可还原）` });
        return { ...r, message: `已把 ${r.movedCount || 0} 个重复副本移入隔离区（${formatBytes(r.reclaimedBytes || 0)}），保留项未动；可用「还原最近一批」找回。` };
    }

    function dedupeRestore({ batchDir = '', confirmed = false } = {}) {
        let dir = batchDir ? resolve(String(batchDir)) : '';
        if (!dir) {
            try {
                const dirs = readdirSync(quarantineRoot).filter((n) => existsSync(join(quarantineRoot, n, 'quarantine-manifest.json'))).sort().reverse();
                if (!dirs.length) return { ok: false, error: '当前没有可还原的隔离批次。' };
                dir = join(quarantineRoot, dirs[0]);
            } catch { return { ok: false, error: '尚未创建任何隔离批次。' }; }
        }
        if (!isInsidePath(quarantineRoot, dir)) return { ok: false, error: '隔离批次目录不合法。' };
        return restoreQuarantine({ quarantineDir: dir, allowedRoots: [...new Set([...baseRoots, outDir, cfg.stickersDir].filter(Boolean))], confirmed });
    }

    // ── F8 本地投递箱（默认关闭；开启后按目录轮询，定时器 unref）──
    let hotFolderWatcher = null;
    function startHotFolder() {
        if (!cfg.hotFolderEnabled) return null;
        if (hotFolderWatcher) { hotFolderWatcher.close(); hotFolderWatcher = null; }
        try {
            hotFolderWatcher = createHotFolderWatcher({
                dir: hotRoot,
                to: cfg.hotFolderTo || 'txt',
                convertFile: (fp, target, opts) => convertFile(fp, target, opts),
                intervalMs: 1500,
                logger: log,
            });
            return hotFolderWatcher;
        } catch (err) {
            log?.warn?.(`${TAG} 本地投递箱启动失败：${err?.message || err}`);
            return null;
        }
    }
    startHotFolder();

    /** 列出支持能力（含第三方库许可证） */
    function formats() {
        return {
            groups: DECODER_GROUPS, libraries: DECODER_LIBRARIES,
            limits: { maxMB: cfg.maxMB, textMaxBytes: TEXT_LIMIT },
            outputDir: outDir, appId: cfg.appId || '',
            external: { ffmpegPath: cfg.ffmpegPath || '', ffmpegInstalled: Boolean(resolveFfmpeg()) },
            hotFolder: hotFolderWatcher ? hotFolderWatcher.status() : { enabled: false },
            qrAutoScan: cfg.qrAutoScan,
        };
    }

    const service = {
        outDir, formats, convertFile, convertText, convertBatch, convertWithFfmpeg, imageTool,
        listHistory, cleanupOutputs, dedupeScan, dedupeClean, dedupeRestore,
        hotFolderStatus: () => hotFolderWatcher ? hotFolderWatcher.status() : { enabled: false },
        runHotFolderNow: (opts) => hotFolderWatcher ? hotFolderWatcher.tick(opts || {}) : Promise.resolve([]),
        close: () => { try { hotFolderWatcher?.close(); } catch { /* ignore */ } hotFolderWatcher = null; },
        __testing: { parseWav, pcm16ToWav, toMonoPcm16, parseCsv, csvToJson, jsonToCsv, stripHtml, readMp4Info },
    };
    deps.services && (deps.services.decoder = service);
    // v0.57.0：主插件停用/重载时关闭解码热文件夹监视，避免进程残留
    if (typeof ctx?.effect === 'function') { try { ctx.effect(() => () => { service.close(); }, 'im-qqbot.extras.decoder'); } catch { /* ignore */ } }

    const out = textOutput();
    const register = (def) => { try { registry?.register?.(def); } catch (err) { log?.warn?.(`${TAG} 注册工具失败：${err?.message || err}`); } };

    register({
        name: T('decoder_formats'),
        description: 'List supported format conversion/decoding capabilities (audio/video/image/document/other codecs), input/output formats, size limits, token cost, time and bundled open-source libraries with licenses. Local conversions do not call LLM or consume extra tokens.',
        parameters: { type: 'object', properties: {}, additionalProperties: false },
        output: out,
        execute: async () => {
            const lines = [];
            for (const g of DECODER_GROUPS) {
                lines.push(`【${g.title}】`);
                for (const it of g.items) lines.push(`· ${it.name}｜输入 ${it.input}｜输出 ${it.output}｜上限 ${it.limit}｜${it.tokens}｜${it.time}${it.builtin ? '' : `｜需外部：${it.fallback}`}`);
            }
            lines.push('', '内置开源库：' + DECODER_LIBRARIES.map((l) => `${l.name}(${l.license})`).join('、'));
            lines.push(`输出目录（当前机器人独立）：${outDir}`);
            return { text: lines.join('\n') };
        },
    });

    register({
        name: T('decoder_convert'),
        description: 'Convert/decode formats locally. Bundled JS/WASM (no external FFmpeg): images, MD/TXT/HTML->pdf/docx, SRT/VTT subtitles, QR, base64/hex/url/json/yaml/csv, SILK/MP3/WAV, batch ZIP via input_paths. Non-bundled audio/video codecs need external FFmpeg. Never overwrites input; local conversion itself uses 0 model tokens.',
        parameters: {
            type: 'object', additionalProperties: false,
            properties: {
                input_path: { type: 'string', description: 'Absolute path inside this bot workspace/downloads/data dir' },
                input_paths: { type: 'array', items: { type: 'string' }, description: 'Batch conversion (up to 30 files): converts all to `to` and returns one ZIP path' },
                text: { type: 'string', description: 'Text to convert inline (alternative to input_path)' },
                from: { type: 'string', description: 'Source format (auto from file extension if omitted)' },
                to: { type: 'string', description: 'Target format: wav/pcm/silk/mp3/png/jpg/bmp/tiff/gif/webp/txt/md/html/pdf/docx/srt/vtt/qr/zip/json/yaml/csv/tsv/base64/hex/url/utf16le/info' },
                quality: { type: 'number' }, max_side: { type: 'number' }, max_mb: { type: 'number' }, sample_rate: { type: 'number' }, minify: { type: 'boolean' },
                duration_sec: { type: 'number', description: 'Optional total seconds for plain-text to SRT/VTT subtitle timing' },
                subtitle_path: { type: 'string', description: 'Optional .srt path to burn into video (requires external FFmpeg)' },
            },
            required: ['to'],
        },
        output: out,
        execute: async (args) => {
            const to = String(args?.to || '').trim();
            if (!to) throw new Error('请提供目标格式 to（可先用 decoder_formats 查看支持的转换）');
            if (Array.isArray(args?.input_paths) && args.input_paths.length) {
                const b = await convertBatch(args.input_paths, to, args || {});
                const lines = b.items.map((it) => it.ok ? `✅ ${it.inputName} → ${it.detail}` : `❌ ${it.inputName}：${it.error}`);
                return { text: `📦 ${b.detail}\nZIP：${b.output}\n耗时 ${b.elapsedMs}ms｜本地转换不额外消耗模型 Token\n${lines.join('\n')}\n可用 qqbot_send_file 发送 ZIP。` };
            }
            if (args?.text !== undefined && args?.input_path === undefined) {
                const r = await convertText(args.text, args.from || 'txt', to, args || {});
                const inline = String(r.text || '');
                return { text: `转换完成：${r.detail || `${args.from || 'txt'} → ${to}`}\n${inline.length > 4000 ? inline.slice(0, 4000) + `\n…（已截断，共 ${inline.length} 字符；传 input_path 可写入文件）` : inline}` };
            }
            const inputPath = String(args?.input_path || '').trim();
            if (!inputPath) throw new Error('请提供 input_path（本机器人允许目录内的文件）或 text（内联文本）');
            const r = await convertFile(inputPath, to, args || {});
            const extra = r.text ? `\n${String(r.text).slice(0, 2000)}` : '';
            return { text: `✅ 转换完成：${r.detail || `${r.from} → ${r.to}`}\n输入：${r.input}（${formatBytes(r.inputBytes || 0)}）\n输出：${r.output || '（内联结果）'}${r.output ? `（${formatBytes(existsSync(r.output) ? statSync(r.output).size : 0)}）` : ''}\n耗时：${r.elapsedMs ?? 0}ms｜Token 消耗：不额外消耗模型 Token（本地转换）${extra}${r.output && /\.(png|jpe?g|gif|wav|mp3|silk|mp4)$/i.test(r.output) ? '\n可用 qqbot_send_file 发送该输出文件。' : ''}` };
        },
    });

    register({
        name: T('decoder_image'),
        description: 'Bundled local image/GIF/QR toolbox (pure JS/WASM, no external software, no model token cost). action: stitch (direction vertical/horizontal), slice_grid (rows/cols grid + ZIP), watermark (watermark_text/position/opacity/font_size), mosaic (regions as "x,y,w,h;x2,y2,w2,h2" normalized 0-1), gif_make (delay_ms/width), gif_split (GIF to PNG frames + ZIP), qr_decode (QR image + anti-phishing URL note; QR codes only, not 1D barcodes), qr_make (text to QR PNG). Inputs must be paths inside this bot allowed dirs.',
        parameters: {
            type: 'object', additionalProperties: false,
            properties: {
                action: { type: 'string', description: 'stitch | slice_grid | watermark | mosaic | gif_make | gif_split | qr_decode | qr_make' },
                input_paths: { type: 'array', items: { type: 'string' }, description: 'Input image paths inside this bot allowed dirs' },
                direction: { type: 'string' }, gap: { type: 'number' }, rows: { type: 'number' }, cols: { type: 'number' },
                watermark_text: { type: 'string' }, position: { type: 'string' }, opacity: { type: 'number' }, font_size: { type: 'number' },
                regions: { type: 'string' }, block_size: { type: 'number' }, delay_ms: { type: 'number' }, width: { type: 'number' },
                text: { type: 'string', description: 'Watermark text override or content for qr_make' },
            },
            required: ['action'],
        },
        output: out,
        execute: async (args) => {
            const r = await imageTool(args?.action, args?.input_paths || [], args || {});
            const files = [...r.outputs, ...(r.zip ? [r.zip] : [])];
            const extra = r.action === 'qr_decode' && r.meta ? `\n${r.detail}${r.meta.safety?.length ? '\n安全核查：\n' + r.meta.safety.map((s) => `- ${s.url} → ${s.safeHint}`).join('\n') : ''}` : '';
            return { text: `🖼️ ${r.detail}\n${files.map((f) => `- ${f}`).join('\n') || '（无文件输出）'}\n耗时 ${r.elapsedMs}ms｜纯本地处理，转换本身不耗 Token。${extra}\n图片/动图可用 qqbot_send_file 发给用户。` };
        },
    });

    register({
        name: T('decoder_dedupe'),
        description: 'Duplicate file & similar image finder (SHA-256 + perceptual dHash, local only, 0 Token). Default action=scan is READ-ONLY and returns groups (keep vs duplicates). Cleaning NEVER deletes permanently: action=clean only moves user-confirmed duplicate copies from the latest scan into an isolated quarantine folder, re-verifying SHA-256 so modified files are skipped. NEVER call clean with confirm=true unless the user explicitly agreed to the list.',
        parameters: {
            type: 'object', additionalProperties: false,
            properties: {
                action: { type: 'string', description: 'scan (default) | clean | restore' },
                scope: { type: 'string', description: 'outputs | downloads | workspace | stickers | data | custom' },
                dir: { type: 'string', description: 'Custom subdirectory (only used when scope=custom, must be inside bot dirs)' },
                min_kb: { type: 'number' }, include_similar: { type: 'boolean' },
                paths: { type: 'array', items: { type: 'string' }, description: 'Subset of duplicate paths to clean (defaults to exact-duplicate copies from last scan)' },
                batch_dir: { type: 'string', description: 'Quarantine batch directory for restore (omit for latest batch)' },
                confirm: { type: 'boolean', description: 'Must be true AND explicitly confirmed by user for clean/restore' },
            },
            required: [],
        },
        output: out,
        execute: async (args) => {
            const act = String(args?.action || 'scan');
            if (act === 'scan') {
                const r = await dedupeScan({ scope: args?.scope || 'outputs', dir: args?.dir || '', minKB: Number(args?.min_kb) || 0, includeSimilar: args?.include_similar !== false });
                const lines = [`扫描目录：${r.scanRoot}（共 ${r.scannedFiles} 个文件）`, `完全重复 ${r.groups.length} 组；相似图片 ${r.similarGroups.length} 组（纯本地扫描，未移动任何文件）。`];
                r.groups.slice(0, 20).forEach((g, i) => {
                    lines.push(`#${i + 1} 保留：${g.keep}`, ...g.duplicates.map((d) => `   可清理副本：${d}`));
                });
                r.similarGroups.slice(0, 10).forEach((g, i) => lines.push(`相似组#${i + 1}（需人工确认）：${g.files.join(' | ')}`));
                lines.push('如需清理，请在用户明确同意后调用 action=clean, confirm=true（只会移入隔离区，可还原）。');
                return { text: lines.join('\n') };
            }
            if (act === 'clean') {
                if (args?.confirm !== true) throw new Error('清理重复文件前必须让用户确认具体清单，并传 confirm=true；本次未移动任何文件。');
                let targets = args?.paths;
                if (!targets?.length) {
                    try { targets = JSON.parse(readFileSync(scanManifestFile, 'utf8')).exactCandidatePaths || []; } catch { targets = []; }
                }
                const r = dedupeClean({ paths: targets, confirmed: true });
                if (!r.ok) throw new Error(r.error);
                return { text: `✅ ${r.message}\n隔离目录：${r.quarantineDir}\n跳过明细：${r.skipped.length ? r.skipped.map((s) => `${s.path}（${s.reason}）`).join('；') : '无'}` };
            }
            if (act === 'restore') {
                const r = dedupeRestore({ batchDir: args?.batch_dir || '', confirmed: args?.confirm === true });
                if (!r.ok) throw new Error(r.error);
                return { text: `✅ 已还原 ${r.restoredCount} 个文件${r.skippedCount ? `，跳过 ${r.skippedCount} 个` : ''}。` };
            }
            throw new Error(`未知查重动作：${act}`);
        },
    });

    log?.info?.(`${TAG} 「格式转换与解码」解码器已启用（输出目录=${outDir}）`);
    return { service, tools: { T }, close: () => service.close(), __testing: service.__testing };
};

export default { name, inject, apply, resolveSettings, DECODER_GROUPS, DECODER_LIBRARIES };
