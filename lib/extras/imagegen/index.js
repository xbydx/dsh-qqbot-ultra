/**
 * imagegen — 图片生成与图片编辑扩展。
 *
 * 提供 4 个工具：
 *   image_gen       文生图（OpenAI 兼容 /images/generations，或免费无 Key 的 Pollinations）
 *   image_edit      图生图 / 改图（OpenAI 兼容 /images/edits，multipart）
 *   image_add_text  给图片加字做表情包（Pillow 脚本 imgtool.py）
 *   image_to_gif    静态图转 GIF（Pillow 脚本 imgtool.py）
 *
 * 生成的图片保存到 outDir（默认 <cwd>/downloads/images），返回绝对路径；
 * 由模型再调用 qqbot_send_file({ file_path }) 发到 QQ（与 tts_speak 同一约定）。
 *
 * 配置（extras.imagegen）：
 *   provider       'auto'（默认）| 'openai' | 'pollinations'
 *   baseUrl        OpenAI 兼容接口根地址，如 https://api.siliconflow.cn/v1 或火山方舟 https://ark.cn-beijing.volces.com/api/v3
 *   apiKey         API Key（也可用环境变量 QQ_IMAGE_API_KEY）
 *   model          文生图模型（如 Kwai-Kolors/Kolors、doubao-seedream-3-0-t2i-250415）
 *   editModel      图生图模型（缺省同 model）
 *   size           默认尺寸，如 1024x1024
 *   responseFormat 'b64_json'（默认）| 'url'
 *   pollinationsModel  Pollinations 模型，默认 flux
 *   pollinationsBaseUrl 默认 https://image.pollinations.ai/prompt
 *   outDir / timeoutMs / maxMB / pythonBin / fontPath
 */
import { execFile } from '../../process/child-processes.js';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

export const name = 'qqbot-imagegen-tool';
export const inject = ['tools'];

const TAG = '[qqbot-imagegen-tool]';
const execFileAsync = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const IMGTOOL_PY = join(HERE, 'imgtool.py');
const DEFAULT_POLL_BASE = 'https://image.pollinations.ai/prompt';

function expandHome(p) {
  const s = String(p ?? '').trim();
  if (s === '~') return process.env.USERPROFILE || process.env.HOME || s;
  if (s.startsWith('~/') || s.startsWith('~\\')) return join(expandHome('~'), s.slice(2));
  return s;
}

export function resolveSettings(config) {
  const raw = config && typeof config === 'object' ? config : {};
  const baseUrl = String(raw.baseUrl ?? process.env.QQ_IMAGE_API_BASE ?? '').trim().replace(/\/+$/, '');
  const apiKey = String(raw.apiKey ?? process.env.QQ_IMAGE_API_KEY ?? '').trim();
  const model = String(raw.model ?? process.env.QQ_IMAGE_MODEL ?? '').trim();
  const explicit = String(raw.provider ?? 'auto').toLowerCase();
  const provider = explicit !== 'auto' && explicit !== '' ? explicit : (baseUrl && apiKey ? 'openai' : 'pollinations');
  const size = String(raw.size ?? '1024x1024').trim();
  const m = /^(\d{2,5})\s*[x×*]\s*(\d{2,5})$/i.exec(size);
  return {
    provider,
    baseUrl: baseUrl || 'https://api.openai.com/v1',
    apiKey,
    model: model || (provider === 'pollinations' ? 'flux' : ''),
    editModel: String(raw.editModel ?? model ?? '').trim(),
    size,
    width: m ? Number(m[1]) : 1024,
    height: m ? Number(m[2]) : 1024,
    responseFormat: String(raw.responseFormat ?? 'b64_json'),
    pollBase: String(raw.pollinationsBaseUrl ?? DEFAULT_POLL_BASE).replace(/\/+$/, ''),
    outDir: resolve(expandHome(raw.outDir ?? join(process.cwd(), 'downloads', 'images'))),
    timeoutMs: Math.max(5000, Number(raw.timeoutMs ?? 180_000)),
    maxMB: Math.max(1, Number(raw.maxMB ?? 40)),
    pythonBin: String(raw.pythonBin ?? process.env.QQBOT_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3')),
    fontPath: String(raw.fontPath ?? ''),
  };
}

function timestamp() {
  const d = new Date();
  const p = (n, l = 2) => String(n).padStart(l, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function extFromContentType(ct) {
  const s = String(ct ?? '').toLowerCase();
  if (s.includes('jpeg') || s.includes('jpg')) return '.jpg';
  if (s.includes('webp')) return '.webp';
  if (s.includes('gif')) return '.gif';
  return '.png';
}

/** 依据文件头（magic bytes）判断图片扩展名，优先于响应头 */
function sniffExt(buf) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return '.png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  if (buf.length >= 6 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return '.webp';
  if (buf.length >= 6 && /^GIF8[79]a$/.test(buf.subarray(0, 6).toString('latin1'))) return '.gif';
  return '';
}

async function downloadBinary(url, maxBytes, timeoutMs) {
  const resp = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!resp.ok) throw new Error(`下载图片失败 HTTP ${resp.status}`);
  const buf = Buffer.from(await resp.arrayBuffer());
  if (buf.length > maxBytes) throw new Error(`图片超过大小上限 ${Math.round(maxBytes / 1024 / 1024)}MB`);
  return { buf, ct: resp.headers.get('content-type') ?? '' };
}

/** 保存图片字节并返回路径 */
function saveImage(cfg, buf, ct, saveAs, fallbackExt = '.png') {
  mkdirSync(cfg.outDir, { recursive: true });
  const ext = sniffExt(buf) || extFromContentType(ct) || fallbackExt;
  let name = `img-${timestamp()}-${randomUUID().slice(0, 6)}${ext}`;
  if (typeof saveAs === 'string' && saveAs.trim()) {
    const clean = saveAs.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
    name = clean.toLowerCase().endsWith(ext) ? clean : `${clean}${ext}`;
  }
  const path = join(cfg.outDir, name);
  writeFileSync(path, buf);
  return { path, bytes: buf.length, ext };
}

function authHeaders(cfg) {
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${cfg.apiKey}`,
  };
}

/** 从 OpenAI 兼容响应里取第一张图（b64 或 url） */
async function pickFirstImage(cfg, json, maxBytes) {
  const candidates = [
    json?.data?.[0], json?.images?.[0], json?.output?.[0], json?.result?.[0],
  ].filter(Boolean);
  for (const c of candidates) {
    if (typeof c === 'string' && c.startsWith('http')) {
      const { buf, ct } = await downloadBinary(c, maxBytes, cfg.timeoutMs);
      return { buf, ct };
    }
    const b64 = c.b64_json ?? c.b64 ?? c.base64 ?? c.image_base64;
    if (typeof b64 === 'string' && b64.length > 64) {
      return { buf: Buffer.from(b64.replace(/^data:image\/\w+;base64,/, ''), 'base64'), ct: '' };
    }
    const url = c.url ?? c.image_url ?? c.imageUrl;
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
      const { buf, ct } = await downloadBinary(url, maxBytes, cfg.timeoutMs);
      return { buf, ct };
    }
  }
  const errMsg = json?.error?.message ?? json?.message ?? json?.msg;
  throw new Error(`接口没有返回图片${errMsg ? `：${String(errMsg).slice(0, 300)}` : ''}`);
}

export async function generateImage(cfg, args) {
  const prompt = String(args?.prompt ?? '').trim();
  if (!prompt) throw new Error('image_gen: prompt 不能为空');
  const maxBytes = cfg.maxMB * 1024 * 1024;
  const size = String(args?.size ?? cfg.size).trim();
  const mm = /^(\d{2,5})\s*[x×*]\s*(\d{2,5})$/i.exec(size);
  const width = mm ? Number(mm[1]) : cfg.width;
  const height = mm ? Number(mm[2]) : cfg.height;
  const model = String(args?.model ?? cfg.model).trim();

  if (cfg.provider === 'pollinations') {
    const params = new URLSearchParams({ width: String(width), height: String(height), nologo: 'true', model: model || 'flux' });
    if (Number.isInteger(args?.seed)) params.set('seed', String(args.seed));
    const url = `${cfg.pollBase}/${encodeURIComponent(prompt)}?${params.toString()}`;
    const { buf, ct } = await downloadBinary(url, maxBytes, cfg.timeoutMs);
    const saved = saveImage(cfg, buf, ct, args?.save_as);
    return { ...saved, provider: 'pollinations', model: model || 'flux', width, height, prompt };
  }

  const body = { model, prompt, n: 1, size, response_format: cfg.responseFormat };
  if (args?.negative_prompt) body.negative_prompt = String(args.negative_prompt);
  if (Number.isInteger(args?.seed)) body.seed = args.seed;
  const resp = await fetch(`${cfg.baseUrl}/images/generations`, {
    method: 'POST', headers: authHeaders(cfg), body: JSON.stringify(body), signal: AbortSignal.timeout(cfg.timeoutMs),
  });
  const text = await resp.text();
  let json;
  try { json = JSON.parse(text); } catch { json = null; }
  if (!resp.ok) {
    const detail = json?.error?.message ?? json?.message ?? text.slice(0, 300);
    throw new Error(`image_gen: 接口返回 HTTP ${resp.status}：${detail}`);
  }
  const { buf, ct } = await pickFirstImage(cfg, json, maxBytes);
  const saved = saveImage(cfg, buf, ct, args?.save_as);
  return { ...saved, provider: 'openai', model, width, height, prompt };
}

export async function editImage(cfg, args) {
  const prompt = String(args?.prompt ?? '').trim();
  if (!prompt) throw new Error('image_edit: prompt 不能为空');
  const imagePath = resolve(expandHome(args?.image_path));
  let info;
  try { info = statSync(imagePath); } catch { throw new Error(`image_edit: 找不到图片 ${imagePath}`); }
  if (!info.isFile()) throw new Error(`image_edit: 不是文件 ${imagePath}`);
  if (info.size > cfg.maxMB * 1024 * 1024) throw new Error(`image_edit: 原图超过 ${cfg.maxMB}MB`);
  if (cfg.provider === 'pollinations' || !cfg.apiKey) {
    throw new Error('image_edit: 需要配置 OpenAI 兼容的接口（extras.imagegen.baseUrl / apiKey，如硅基流动、火山方舟等支持 /images/edits 的服务）');
  }
  const model = String(args?.model ?? (cfg.editModel || cfg.model)).trim();
  const data = new Uint8Array(await readFile(imagePath));
  const ext = extname(imagePath).toLowerCase() || '.png';
  const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
  const form = new FormData();
  form.append('model', model);
  form.append('prompt', prompt);
  form.append('n', '1');
  form.append('size', String(args?.size ?? cfg.size));
  form.append('response_format', cfg.responseFormat);
  form.append('image', new Blob([data], { type: mime }), `image${ext}`);
  if (typeof args?.mask_path === 'string' && args.mask_path.trim()) {
    const mp = resolve(expandHome(args.mask_path));
    const mdata = new Uint8Array(await readFile(mp));
    form.append('mask', new Blob([mdata], { type: 'image/png' }), 'mask.png');
  }
  const resp = await fetch(`${cfg.baseUrl}/images/edits`, {
    method: 'POST', headers: { authorization: `Bearer ${cfg.apiKey}` }, body: form, signal: AbortSignal.timeout(cfg.timeoutMs),
  });
  const text = await resp.text();
  let json;
  try { json = JSON.parse(text); } catch { json = null; }
  if (!resp.ok) {
    const detail = json?.error?.message ?? json?.message ?? text.slice(0, 300);
    throw new Error(`image_edit: 接口返回 HTTP ${resp.status}：${detail}`);
  }
  const { buf, ct } = await pickFirstImage(cfg, json, cfg.maxMB * 1024 * 1024);
  const saved = saveImage(cfg, buf, ct, args?.save_as);
  return { ...saved, provider: 'openai', model, prompt };
}

// v0.52.1：加字 / 转 GIF 改为插件内置 JS（@napi-rs/canvas + jimp + gifenc），不再依赖 Python + Pillow
const FONT_CANDIDATES = [
  'C:\\Windows\\Fonts\\msyhbd.ttc', 'C:\\Windows\\Fonts\\msyh.ttc', 'C:\\Windows\\Fonts\\simhei.ttf', 'C:\\Windows\\Fonts\\simsun.ttc',
  '/System/Library/Fonts/PingFang.ttc', '/System/Library/Fonts/STHeiti Medium.ttc', '/Library/Fonts/Arial Unicode.ttf',
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
];
function parseColorHex(text, fallback) {
  const s = String(text || fallback).trim().replace(/^#/, '');
  if (/^[0-9a-f]{6}$/i.test(s)) return `#${s}`;
  if (/^[0-9a-f]{8}$/i.test(s)) return `#${s.slice(0, 6)}`;
  return `#${fallback}`;
}
async function loadImageCanvas(src) {
  const path = await import('node:path');
  const ext = path.extname(src).toLowerCase();
  let bytes = await readFile(src);
  if (ext === '.webp') {
    const webp = (await import('webp-wasm')).default;
    const raw = bytes;
    const decoded = await webp.decode(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    const Jimp = ((await import('jimp')).default ?? (await import('jimp')));
    const bmp = await Jimp.fromBitmap({ data: Buffer.from(decoded.data), width: decoded.width, height: decoded.height }).getBufferAsync('image/png');
    bytes = bmp;
  }
  return bytes;
}
async function runImgTool(cfg, argv) {
  throw new Error(`内置图片处理未识别命令：${argv?.[0] ?? ''}`);
}

export async function addText(cfg, args) {
  const src = resolve(expandHome(args?.image_path));
  if (!statSync(src).isFile()) throw new Error(`image_add_text: 找不到图片 ${src}`);
  const text = String(args?.text ?? '').trim();
  if (!text) throw new Error('image_add_text: text 不能为空');
  mkdirSync(cfg.outDir, { recursive: true });
  let dst;
  if (typeof args?.output_path === 'string' && args.output_path.trim()) {
    dst = resolve(expandHome(args.output_path));
  } else {
    const stem = args?.output_name ? String(args.output_name).trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') : `texted-${timestamp()}-${randomUUID().slice(0, 4)}`;
    dst = join(cfg.outDir, `${stem}.png`);
  }
  try {
    const { createCanvas, loadImage, GlobalFonts } = await import('@napi-rs/canvas');
    const { existsSync } = await import('node:fs');
    let family = 'sans-serif';
    const fontFile = [cfg.fontPath, ...FONT_CANDIDATES].find(p => p && existsSync(p));
    if (fontFile) {
      try { if (GlobalFonts.registerFromPath(fontFile, 'QqbotFont')) family = 'QqbotFont'; } catch { /* 用系统默认字体 */ }
    }
    const bytes = await loadImageCanvas(src);
    const img = await loadImage(bytes);
    const w = img.width;
    const h = img.height;
    const canvas = createCanvas(w, h);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const size = Number.isFinite(Number(args?.font_size)) && Number(args.font_size) > 0 ? Math.round(Number(args.font_size)) : Math.max(20, Math.round(Math.min(w, h) * 0.10));
    ctx.font = `bold ${size}px "${family}"`;
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    const maxW = w * 0.92;
    const lines = [];
    for (const para of text.split('\n')) {
      let cur = '';
      for (const ch of para) {
        const trial = cur + ch;
        if (cur && ctx.measureText(trial).width > maxW) { lines.push(cur); cur = ch; } else cur = trial;
      }
      lines.push(cur);
    }
    const lineH = Math.round(size * 1.25);
    const totalH = lineH * lines.length;
    const margin = Math.max(8, Math.round(Math.min(w, h) * 0.04));
    const pos = String(args?.position ?? 'bottom');
    let y = pos === 'top' ? margin : pos === 'center' ? Math.max(0, Math.round((h - totalH) / 2)) : Math.max(0, h - totalH - margin);
    const fill = parseColorHex(args?.color, 'FFFFFF');
    const stroke = parseColorHex(args?.stroke, '000000');
    const sw = Math.max(1, Math.round(size / 14));
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = sw * 2;
    for (const line of lines) {
      const tw = ctx.measureText(line).width;
      const x = Math.max(0, Math.round((w - tw) / 2));
      ctx.strokeText(line, x, y);
      ctx.fillText(line, x, y);
      y += lineH;
    }
    writeFileSync(dst, canvas.toBuffer('image/png'));
    const st = statSync(dst);
    return { path: dst, bytes: st.size, text };
  } catch (err) {
    throw new Error(`图片加字失败（内置 canvas 渲染）：${err instanceof Error ? err.message : String(err)}`);
  }
}

export async function toGif(cfg, args) {
  const src = resolve(expandHome(args?.image_path));
  if (!statSync(src).isFile()) throw new Error(`image_to_gif: 找不到图片 ${src}`);
  mkdirSync(cfg.outDir, { recursive: true });
  let dst;
  if (typeof args?.output_path === 'string' && args.output_path.trim()) {
    dst = resolve(expandHome(args.output_path));
    if (!dst.toLowerCase().endsWith('.gif')) dst += '.gif';
  } else {
    const stem = args?.output_name ? String(args.output_name).trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') : `sticker-${timestamp()}-${randomUUID().slice(0, 4)}`;
    dst = join(cfg.outDir, `${stem}.gif`);
  }
  const maxSide = Number.isFinite(Number(args?.max_side)) ? Math.max(64, Math.min(1024, Math.round(Number(args.max_side)))) : 512;
  try {
    const JimpMod = await import('jimp');
    const Jimp = JimpMod.default ?? JimpMod;
    const raw = await readFile(src);
    let img;
    if (extname(src).toLowerCase() === '.webp') {
      const webp = (await import('webp-wasm')).default;
      const dec = await webp.decode(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
      img = Jimp.fromBitmap({ data: Buffer.from(dec.data), width: dec.width, height: dec.height });
    } else {
      img = await Jimp.read(raw);
    }
    if (Math.max(img.bitmap.width, img.bitmap.height) > maxSide) img.scaleToFit(maxSide, maxSide);
    const { width, height, data } = img.bitmap;
    const rgba = new Uint8Array(width * height * 4);
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3] / 255;
      rgba[i] = Math.round(data[i] * a + 255 * (1 - a));
      rgba[i + 1] = Math.round(data[i + 1] * a + 255 * (1 - a));
      rgba[i + 2] = Math.round(data[i + 2] * a + 255 * (1 - a));
      rgba[i + 3] = 255;
    }
    const gifMod = await import('gifenc');
    const { GIFEncoder, quantize, applyPalette } = gifMod.default ?? gifMod;
    const palette = quantize(rgba, 256);
    const index = applyPalette(rgba, palette);
    const gif = GIFEncoder();
    gif.writeFrame(index, width, height, { palette });
    gif.finish();
    writeFileSync(dst, Buffer.from(gif.bytes()));
    const st = statSync(dst);
    return { path: dst, bytes: st.size };
  } catch (err) {
    throw new Error(`图片转 GIF 失败（内置编码器）：${err instanceof Error ? err.message : String(err)}`);
  }
}

// ── 工具注册 ──

const textOut = (toText) => ({
  schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
  render: (_args, value) => [{ type: 'text', text: value.text }],
});

const GEN_PARAMS = {
  type: 'object',
  properties: {
    prompt: { type: 'string', description: 'Detailed image prompt. Write the subject, scene, style, lighting and mood explicitly.' },
    size: { type: 'string', description: 'Optional WIDTHxHEIGHT such as 1024x1024, 768x1024, 1024x768.' },
    negative_prompt: { type: 'string', description: 'Optional things to avoid.' },
    seed: { type: 'integer', description: 'Optional seed for reproducibility.' },
    save_as: { type: 'string', description: 'Optional file name (without directory) for the saved image.' },
  },
  required: ['prompt'],
  additionalProperties: false,
};

const EDIT_PARAMS = {
  type: 'object',
  properties: {
    image_path: { type: 'string', description: 'Absolute path of the source image on this machine.' },
    prompt: { type: 'string', description: 'What to change, e.g. "把背景换成海边日落" / "turn it into a watercolor painting".' },
    size: { type: 'string', description: 'Optional WIDTHxHEIGHT.' },
    mask_path: { type: 'string', description: 'Optional PNG mask (transparent area = edit region).' },
    save_as: { type: 'string', description: 'Optional output file name.' },
  },
  required: ['image_path', 'prompt'],
  additionalProperties: false,
};

const ADD_TEXT_PARAMS = {
  type: 'object',
  properties: {
    image_path: { type: 'string', description: 'Absolute path of the source image.' },
    text: { type: 'string', description: 'Chinese or English caption to draw on the image (meme style).' },
    position: { type: 'string', enum: ['bottom', 'top', 'center'], description: 'Where to place the caption (default bottom).' },
    font_size: { type: 'integer', description: 'Optional pixel font size; auto when omitted.' },
    color: { type: 'string', description: 'Text fill color hex, e.g. FFFFFF.' },
    stroke: { type: 'string', description: 'Outline color hex, e.g. 000000.' },
    output_name: { type: 'string', description: 'Optional output file stem.' },
  },
  required: ['image_path', 'text'],
  additionalProperties: false,
};

const TO_GIF_PARAMS = {
  type: 'object',
  properties: {
    image_path: { type: 'string', description: 'Absolute path of the source image.' },
    max_side: { type: 'integer', description: 'Longest side cap in pixels (64-1024, default 512).' },
    output_name: { type: 'string', description: 'Optional output file stem.' },
  },
  required: ['image_path'],
  additionalProperties: false,
};

export const apply = (ctx, config = {}) => {
  const registry = ctx.get('tools');
  if (typeof registry?.register !== 'function') {
    ctx.logger?.warn(`${TAG} tools 服务不可用，工具未注册`);
    return;
  }
  const cfg = resolveSettings(config);

  registry.register({
    name: 'image_gen',
    description: 'Generate a new image from a text prompt (text-to-image) and save it locally; then send it to QQ with qqbot_send_file({ file_path }). Use whenever the user asks you to draw/paint/generate/make a picture, illustration, avatar, poster or meme image.',
    parameters: GEN_PARAMS,
    output: textOut(v => v.text),
    execute: async (args) => {
      const r = await generateImage(cfg, args ?? {});
      return { text: `图片已生成（${r.provider}/${r.model}，${r.width}x${r.height}，${Math.round(r.bytes / 1024)}KB）：${r.path}\n请调用 qqbot_send_file({ file_path: ${JSON.stringify(r.path)} }) 发送。` };
    },
  });

  registry.register({
    name: 'image_edit',
    description: 'Edit an existing local image with a text instruction (image-to-image): restyle, replace background, add/remove objects, turn a photo into a meme. Requires an OpenAI-compatible images/edits endpoint configured in extras.imagegen. Returns the saved path; then send with qqbot_send_file.',
    parameters: EDIT_PARAMS,
    output: textOut(v => v.text),
    execute: async (args) => {
      const r = await editImage(cfg, args ?? {});
      return { text: `图片已修改（${r.model}，${Math.round(r.bytes / 1024)}KB）：${r.path}\n请调用 qqbot_send_file({ file_path: ${JSON.stringify(r.path)} }) 发送。` };
    },
  });

  registry.register({
    name: 'image_add_text',
    description: 'Draw a caption onto an image (Pillow) to make a meme/sticker picture. Returns the new file path; send it with qqbot_send_file.',
    parameters: ADD_TEXT_PARAMS,
    output: textOut(v => v.text),
    execute: async (args) => {
      const r = await addText(cfg, args ?? {});
      return { text: `已加字并保存（${Math.round(r.bytes / 1024)}KB）：${r.path}\n请调用 qqbot_send_file({ file_path: ${JSON.stringify(r.path)} }) 发送。` };
    },
  });

  registry.register({
    name: 'image_to_gif',
    description: 'Convert a static image (png/jpg/webp) into a GIF sticker (Pillow, optional downscale). Returns the new .gif path; send with qqbot_send_file.',
    parameters: TO_GIF_PARAMS,
    output: textOut(v => v.text),
    execute: async (args) => {
      const r = await toGif(cfg, args ?? {});
      return { text: `已转换为 GIF（${Math.round(r.bytes / 1024)}KB）：${r.path}\n请调用 qqbot_send_file({ file_path: ${JSON.stringify(r.path)} }) 发送。` };
    },
  });

  const ready = `${TAG} image_gen / image_edit / image_add_text / image_to_gif 已注册（provider=${cfg.provider}，输出目录 ${cfg.outDir}）`;
  console.log(ready);
  ctx.logger?.info(ready);
};

export const __testing = { resolveSettings, generateImage, editImage, addText, toGif, sniffExt };