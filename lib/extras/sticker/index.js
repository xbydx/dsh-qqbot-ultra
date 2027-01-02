/**
 * sticker — 表情包语义库（自定义表情上传 + 标签检索 + 按语境取图）。
 *
 * 存储：<dir>/index.json（默认 ~/.dsh-qqbot/stickers），图片本体复制到同目录，
 * 文件名 `${id}_${语义名}.${ext}` —— 语义名直接取自表情包名称（AI 或用户给出的
 * 「画面内容（适用场合 / 表达心情）」），方便在文件夹里一眼认出每个表情。
 * 每个表情包带四个语义字段：
 *   name    名称 —— 约定写成「画面描述（适用场景 / 表达心情）」，例如「猫猫无语（被无语到、不想说话时用）」
 *   emotion 情绪 —— 如 无语 / 开心 / 委屈 / 震惊
 *   scene   场景 —— 如 被怼、夸人、晚安、上班摸鱼
 *   tags    关键词
 *
 * v0.9.4 新增：
 *   - 自定义上传：用户把图片/表情包发给机器人 → 模型调 sticker_add 入库（origin: custom）
 *   - 首次上传自动打标签：新表情若缺少 name / emotion / scene，且插件配置了独立的
 *     「表情包管理模型」（extras.sticker.labelProvider / labelModel），sticker_add 会在入库前调用该模型观察图片，生成
 *     「画面内容（适用场合 / 表达心情）」、情绪、场景与关键词（缺的字段才补，已给的不覆盖）
 *   - 相似度去重（v0.9.4 细化）：入库前把新图和库里每张表情比图（字节 hash 相同 = 100%，
 *     外加 dHash + aHash 感知哈希，相似度 > 80% 视为相似）。发现相似且调用方没带 force:true 时
 *     不入库、也不打标签，只返回相似候选，由模型**询问用户是否保留**；用户确认保留后再带
 *     force:true 入库；用户不保留则跳过（可 sticker_update 把标签补给已有表情）。
 *   - 语义名进文件名：`s1a2b3c4_猫猫无语-被无语到-不想说话时用.gif`
 *   - 静态图转 GIF：`convert_to_gif` 参数 / 配置 `extras.sticker.convertToGif`（设置页有勾选框）
 *
 * 工具：sticker_add / sticker_search / sticker_pick / sticker_list / sticker_update / sticker_remove
 * 发送：sticker_pick 只返回本地绝对路径；由模型调用 qqbot_send_file({ file_path }) 发出（与 tts_speak 同一约定）。
 */
import { createHash } from 'node:crypto';
import { execFile } from '../../process/child-processes.js';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, copyFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir, tmpdir } from 'node:os';
import { promisify } from 'node:util';

export const name = 'qqbot-sticker-tool';
export const inject = ['tools'];

const TAG = '[qqbot-sticker-tool]';
const execFileAsync = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
// v0.52.1：表情包图片处理全部改为插件内置 JS（jimp / gifenc / webp-wasm），不再依赖 Python + Pillow。
async function loadJimpImage(srcPath) {
  const JimpMod = await import('jimp');
  const Jimp = JimpMod.default ?? JimpMod;
  const raw = readFileSync(srcPath);
  const ext = extname(srcPath).toLowerCase();
  if (ext === '.webp') {
    const webp = (await import('webp-wasm')).default;
    const decoded = await webp.decode(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    return Jimp.fromBitmap({ data: Buffer.from(decoded.data), width: decoded.width, height: decoded.height });
  }
  return Jimp.read(raw);
}
const SIMILARITY_THRESHOLD = 0.8; // 图片相似度高于 80% → 先询问用户是否保留新图（不强存）
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']);
const DEFAULT_DIR = join(homedir(), '.dsh-qqbot', 'stickers');
const DEFAULT_LIMIT = 8;
const MAX_FILE_MB = 20;
const MAX_SLUG_CHARS = 32;

const now = () => new Date().toISOString();

function expandHome(p) {
  const s = String(p ?? '').trim();
  if (s === '~') return homedir();
  if (s.startsWith('~/') || s.startsWith('~\\')) return join(homedir(), s.slice(2));
  return s;
}

export function resolveSettings(config) {
  const raw = config && typeof config === 'object' ? config : {};
  const dirRaw = typeof raw.dir === 'string' ? raw.dir.trim() : '';
  const pyRaw = typeof raw.pythonBin === 'string' ? raw.pythonBin.trim() : '';
  return {
    dir: resolve(expandHome(dirRaw || DEFAULT_DIR)),
    pythonBin: pyRaw || process.env.QQBOT_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
    convertToGif: raw.convertToGif === true,
    autoLabel: raw.autoLabel !== false,
    maxMB: Number(raw.maxMB ?? MAX_FILE_MB),
    autoOptimize: raw.autoOptimize !== false,
    autoSuggest: raw.autoSuggest === true,
    // v0.13.0：「表情包管理模型」独立配置，不再借用「图片与文件」里的视觉理解模型
    labelProvider: typeof raw.labelProvider === 'string' ? raw.labelProvider.trim() : '',
    labelModel: typeof raw.labelModel === 'string' ? raw.labelModel.trim() : '',
    // v0.13.1：按标签把图片文件分到同名文件夹（文件树：标签文件夹 / 图片）
    groupFolders: raw.groupFolders !== false,
    labelMaxTokens: (() => {
      const n = Number(raw.labelMaxTokens);
      return Number.isFinite(n) && n > 0 ? Math.min(4000, Math.max(200, Math.floor(n))) : 1200;
    })(),
  };
}

/** 把表情包语义名转成安全的文件名片段（保留中文/字母/数字，其余折叠成 -） */
export function sanitizeSlug(label) {
  let s = String(label ?? '').trim();
  if (!s) return '未命名表情包';
  // 文件名非法字符、各类括号与标点统一变分隔符；保留 Unicode 字母（含中文）、数字、_ 和 -
  s = s.replace(/[^\p{L}\p{N}_-]+/gu, '-');
  s = s.replace(/-+/g, '-').replace(/^-+|-+$/g, '');
  if (s.length > MAX_SLUG_CHARS) s = s.slice(0, MAX_SLUG_CHARS).replace(/-+$/g, '');
  if (!s) return '未命名表情包';
  return s;
}

function sniffImageMediaType(bytes) {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return 'image/gif';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) return 'image/bmp';
  return null;
}

const LABEL_PROMPT = [
  '你是一个 QQ 表情包整理助手。请看这张表情包图片，判断它的画面内容、表达的心情和适合使用的场合，并为它起一个便于检索的名字。',
  '请直接输出一个 JSON 对象，不要思考过程，不要输出任何解释或 Markdown 代码块，格式：',
  '{"name":"画面主体（适用场合 / 表达心情）","emotion":"核心情绪","scene":"适用场合","tags":["关键词1","关键词2","关键词3"]}',
  '要求：',
  '- name 用中文，格式为「画面内容（适用场合 / 表达心情）」，例如「猫猫无语（被怼到没话说、无语时用）」「修勾比心（夸人、感谢时用）」，不超过 30 个汉字；',
  '- emotion 为 1-2 个词，如 无语、开心、委屈、震惊、得意、晚安；',
  '- scene 为 1-3 个词，如 被怼、夸人、求人、上班摸鱼、周末愉快；',
  '- tags 给 2-6 个关键词（画面主体、动作、情绪、梗等）。',
  '- 所有键和字符串都必须用英文双引号，不要加注释或多余文字。',
].join('\n');

/** 从模型输出里截取第一个平衡的 JSON 对象（容忍前后说明文字与字符串里的大括号） */
function balancedJsonSlice(text) {
  const start = text.indexOf('{');
  if (start < 0) return '';
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (ch === '\\') { esc = true; continue; }
      if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return text.slice(start);
}

function repairJsonText(s) {
  return s.replace(/^\uFEFF/, '').replace(/,\s*([}\]])/g, '$1');
}

function normalizeLabelObject(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const str = (v, max) => {
    let s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
    s = s.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
    return s.slice(0, max);
  };
  const out = {};
  let nm = str(raw.name ?? raw.title ?? raw['名称'], 60);
  const em = str(raw.emotion ?? raw.mood ?? raw['情绪'], 20);
  const sc = str(raw.scene ?? raw.occasion ?? raw['场合'] ?? raw['场景'], 30);
  const tg = normalizeTags(raw.tags ?? raw['标签'] ?? raw.keywords) ?? [];
  if (tg.length) out.tags = tg.slice(0, 8);
  if (em) out.emotion = em;
  if (sc) out.scene = sc;
  if (nm) {
    // 模型只给了画面主体时，按约定补成「画面内容（适用场合 / 表达心情）」
    if (!/[（(]/.test(nm)) {
      const mood = em ? (/(用|时)$/.test(em) ? em : `${em}时用`) : '';
      const parts = [sc, mood].filter(Boolean);
      if (parts.length) nm = `${nm}（${parts.join(' / ')}）`.slice(0, 60);
    }
    out.name = nm;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** 解析模型返回的标签 JSON（容忍代码块、前后说明、尾逗号、中文引号，以及非 JSON 的分行输出） */
export function parseLabelJson(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const fenced = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const first = text.indexOf('{');
  const last = text.lastIndexOf('}');
  const candidates = [fenced];
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1));
  const balanced = balancedJsonSlice(text);
  if (balanced) candidates.push(balanced);
  for (const cand of candidates) {
    if (!cand) continue;
    const repaired = repairJsonText(cand);
    const variants = [
      cand,
      repaired,
      repairJsonText(cand.replace(/[\u201c\u201d]/g, '"')),
      repairJsonText(cand.replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'")),
    ];
    for (const variant of variants) {
      try {
        const obj = JSON.parse(variant);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          const normalized = normalizeLabelObject(obj);
          if (normalized) return normalized;
        }
      } catch { /* 继续尝试下一种修复 */ }
    }
  }
  // 兜底：模型没按 JSON 输出（例如「name: xxx / emotion: yyy」），按字段抠出来
  const field = (keys) => {
    for (const key of keys) {
      const m = text.match(new RegExp(`["']?${key}["']?\\s*[:：]\\s*["“']?([^"”'\\n,，;；}]+)`, 'i'));
      if (m && m[1].trim()) return m[1].trim();
    }
    return '';
  };
  const fuzzy = {
    name: field(['name', '名称']),
    emotion: field(['emotion', 'mood', '情绪']),
    scene: field(['scene', 'occasion', '场合', '场景']),
  };
  const tm = text.match(/["']?tags["']?\s*[:：]\s*\[([^\]]*)\]/i);
  if (tm) fuzzy.tags = normalizeTags(tm[1].replace(/["“”'‘’]/g, '').split(/[,，、]/));
  if (!fuzzy.name && !fuzzy.emotion && !fuzzy.scene) return null;
  return normalizeLabelObject(fuzzy);
}

/**
 * 准备送给表情包管理模型的图片：
 * - png / jpg / webp（且不太大）直接发送；
 * - gif / bmp（以及超过 4MB 的大图）用内置 jimp 取首帧转成 PNG —— 多数视觉模型不接受 GIF/BMP；
 */
async function prepareLabelImage(cfg, srcPath) {
  const buf = readFileSync(srcPath);
  const mediaType = sniffImageMediaType(buf);
  if (!mediaType) throw new Error('图片格式无法识别（仅支持 png/jpg/gif/webp/bmp）');
  const needsConvert = mediaType === 'image/bmp' || mediaType === 'image/gif' || buf.length > 4 * 1024 * 1024;
  if (!needsConvert) {
    return { data: new Uint8Array(buf), mediaType, name: basename(srcPath), hint: '' };
  }
  try {
    const img = await loadJimpImage(srcPath);
    if (Math.max(img.bitmap.width, img.bitmap.height) > 1024) img.scaleToFit(1024, 1024);
    img.rgba(false);
    const png = await img.getBufferAsync('image/png');
    return {
      data: new Uint8Array(png),
      mediaType: 'image/png',
      name: `${basename(srcPath).replace(/\.[^.]+$/, '')}.png`,
      hint: '',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (mediaType === 'image/bmp') {
      throw new Error(`BMP 表情包转换 PNG 失败（内置图片库 jimp）：${msg}`);
    }
    return {
      data: new Uint8Array(buf),
      mediaType,
      name: basename(srcPath),
      hint: 'GIF 首帧转换 PNG 失败（内置图片库 jimp），若当前模型不支持 GIF 可先手动转成 PNG 再上传',
    };
  }
}

/**
 * 调「表情包管理模型」观察图片并生成语义标签（独立于「图片与文件」里的视觉理解模型）。
 * 依赖插件注入的 cfg.services（DSH 的 llm + attachments 服务）。
 */
export async function autoLabelImage(cfg, srcPath, signal) {
  const services = cfg.services;
  if (!services?.llm?.stream || !services?.attachments?.saveImage) {
    throw new Error('DSH 的 llm / attachments 服务未就绪');
  }
  if (!cfg.labelProvider || !cfg.labelModel) {
    throw new Error('未配置表情包管理模型（设置页「表情包与自定义表情」→ 表情包管理模型）');
  }
  const prepared = await prepareLabelImage(cfg, srcPath);
  // 动态导入：DSH 宿主里才有 @deepseek-ai/dsh-llm，本地无宿主环境不影响其余功能
  const { BlockAssembler, createUserMessage } = await import('@deepseek-ai/dsh-llm');
  const ref = await services.attachments.saveImage({
    data: prepared.data,
    mediaType: prepared.mediaType,
    name: prepared.name,
  });
  const message = createUserMessage({
    content: [
      { type: 'image', attachment: ref },
      { type: 'text', text: LABEL_PROMPT },
    ],
    source: { kind: 'plugin:dsh-im-qqbot' },
  });
  const assembler = new BlockAssembler();
  try {
    for await (const chunk of services.llm.stream({
      provider: cfg.labelProvider,
      model: cfg.labelModel,
      messages: [message],
      maxTokens: cfg.labelMaxTokens || 1200,
      signal: signal ?? AbortSignal.timeout(60_000),
    })) {
      assembler.push(chunk);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(prepared.hint ? `${msg}（${prepared.hint}）` : msg);
  }
  const finish = assembler.finish;
  if (finish && (finish.kind === 'error' || finish.kind === 'aborted')) {
    throw new Error(finish.failure?.message ?? '表情包管理模型调用失败');
  }
  const blocks = assembler.blocks();
  // 某些模型把内容放在 reasoning 等块里；优先取 text 块，没有时退回所有带文本的块
  const textBlocks = blocks
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join('\n')
    .trim();
  const text = textBlocks || blocks
    .map(block => (typeof block?.text === 'string' ? block.text : ''))
    .join('\n')
    .trim();
  if (!text) {
    const truncated = finish && (finish.kind === 'max_tokens' || finish.kind === 'length');
    throw new Error(truncated
      ? '表情包管理模型输出被截断（没有返回文本），可在设置里调大 labelMaxTokens 或换非思考型模型'
      : '表情包管理模型没有返回内容（请确认该模型支持图片输入）');
  }
  const labels = parseLabelJson(text);
  if (!labels) {
    if (finish && (finish.kind === 'max_tokens' || finish.kind === 'length')) {
      throw new Error('表情包管理模型输出被截断，未能解析出标签 JSON');
    }
    throw new Error(`表情包管理模型返回的不是标签 JSON：${text.slice(0, 100).replace(/\s+/g, ' ')}`);
  }
  return labels;
}

// ── index.json 读写 ──

function indexPath(dir) { return join(dir, 'index.json'); }

export function loadIndex(dir) {
  const file = indexPath(dir);
  if (!existsSync(file)) return { version: 1, items: [] };
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    if (parsed && Array.isArray(parsed.items)) return parsed;
  } catch { /* 损坏时按空库处理，不覆盖原文件，下次写入前会被备份 */ }
  return { version: 1, items: [] };
}

export function saveIndex(dir, index) {
  mkdirSync(dir, { recursive: true });
  const file = indexPath(dir);
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(index, null, 1), 'utf8');
  renameSync(tmp, file);
}

function sha1File(path) {
  return createHash('sha1').update(readFileSync(path)).digest('hex');
}

function makeId(index, sha1) {
  const base = `s${sha1.slice(0, 8)}`;
  let id = base;
  let n = 1;
  while (index.items.some(it => it.id === id)) {
    n += 1;
    id = `${base}${n}`;
  }
  return id;
}

function normalizeTags(tags) {
  if (Array.isArray(tags)) return [...new Set(tags.map(t => String(t).trim()).filter(Boolean))];
  if (typeof tags === 'string') return [...new Set(tags.split(/[,，、\s]+/).map(t => t.trim()).filter(Boolean))];
  return undefined;
}

/** 标签文件夹名：优先情绪（心情），其次场合，再次首个关键词，最后「未分类」 */
export function folderLabelOf(item) {
  const candidates = [
    item?.emotion,
    item?.scene,
    ...(Array.isArray(item?.tags) ? item.tags : []),
  ];
  for (const raw of candidates) {
    const s = typeof raw === 'string' ? raw.trim() : '';
    if (s) return sanitizeSlug(s);
  }
  return '未分类';
}

export function cleanupEmptyDir(dir) {
  try {
    if (existsSync(dir) && readdirSync(dir).length === 0) rmdirSync(dir);
  } catch { /* 目录非空 / 被占用时保留 */ }
}

function moveFileSafe(src, dest) {
  if (src === dest) return true;
  if (!existsSync(src)) return false;
  mkdirSync(dirname(dest), { recursive: true });
  try {
    renameSync(src, dest);
  } catch {
    copyFileSync(src, dest);
    rmSync(src, { force: true });
  }
  return true;
}

/** 把单个表情移到指定标签文件夹（同步 item.folder；失败时保持原状） */
export function moveItemToFolder(cfg, item, folder) {
  const target = folder || '';
  if ((item.folder || '') === target) return false;
  const src = join(cfg.dir, item.folder || '', item.file || '');
  const dest = join(cfg.dir, target, item.file || '');
  try {
    if (existsSync(src)) moveFileSafe(src, dest);
  } catch {
    return false;
  }
  const oldFolder = item.folder || '';
  item.folder = target;
  if (oldFolder) cleanupEmptyDir(join(cfg.dir, oldFolder));
  return true;
}

/**
 * 按标签整理文件夹（文件树）：把旧版平铺在库根目录的图片移入同名标签文件夹，
 * 并把标签变化后的表情移动到新的标签文件夹。幂等，可反复调用。
 */
export function organizeStickerFolders(cfg) {
  if (cfg.groupFolders === false) return { moved: 0, folders: 0 };
  const index = loadIndex(cfg.dir);
  let moved = 0;
  for (const it of index.items) {
    if (!it || typeof it.file !== 'string' || !it.file) continue;
    const desired = folderLabelOf(it);
    const curFolder = it.folder || '';
    let src = join(cfg.dir, curFolder, it.file);
    if (!existsSync(src) && curFolder !== '') {
      // 兼容旧版平铺/手动挪动：文件可能在库根目录
      const flat = join(cfg.dir, it.file);
      if (existsSync(flat)) src = flat;
    }
    const dest = join(cfg.dir, desired, it.file);
    let changed = false;
    if (src !== dest && existsSync(src)) {
      try {
        moveFileSafe(src, dest);
        changed = true;
        if (curFolder) cleanupEmptyDir(join(cfg.dir, curFolder));
      } catch { /* 单个文件移动失败不影响其它表情 */ }
    }
    if (it.folder !== desired) {
      it.folder = desired;
      changed = true;
    }
    if (changed) moved += 1;
  }
  if (moved > 0) saveIndex(cfg.dir, index);
  return { moved, folders: new Set(index.items.map(it => it.folder || '未分类')).size };
}

export async function optimizeStickerFile(cfg, file) {
  if (cfg.autoOptimize === false) return { ok: false, skipped: true };
  try {
    const before = statSync(file).size;
    const ext = extname(file).toLowerCase();
    if (ext === '.gif') return { ok: true, changed: false, reason: 'animated' };
    const img = await loadJimpImage(file);
    const w = img.bitmap.width;
    const h = img.bitmap.height;
    const data = img.bitmap.data;
    // 取四角像素均值作为“背景色”，裁掉与背景近似的纯色边框
    const corner = (x, y) => { const i = (y * w + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
    const cs = [corner(0, 0), corner(w - 1, 0), corner(0, h - 1), corner(w - 1, h - 1)];
    const bg = [0, 1, 2].map(k => Math.round(cs.reduce((a, c) => a + c[k], 0) / cs.length));
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = (y * w + x) * 4;
        if (Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]) > 36) {
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
    }
    let changed = false;
    if (maxX >= minX && maxY >= minY) {
      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (bw >= 24 && bh >= 24 && (minX > 0 || minY > 0 || maxX < w - 1 || maxY < h - 1) && bw * bh < w * h * 0.98) {
        img.crop(minX, minY, bw, bh);
        changed = true;
      }
    }
    if (Math.max(img.bitmap.width, img.bitmap.height) > 512) {
      img.scaleToFit(512, 512);
      changed = true;
    }
    if (!changed) return { ok: true, changed: false, bytes: before };
    let outBuf;
    if (ext === '.jpg' || ext === '.jpeg') {
      img.rgba(false);
      outBuf = await img.quality(85).getBufferAsync('image/jpeg');
    } else if (ext === '.webp') {
      const webp = (await import('webp-wasm')).default;
      outBuf = Buffer.from(await webp.encode({ data: new Uint8ClampedArray(img.bitmap.data), width: img.bitmap.width, height: img.bitmap.height }, { quality: 85 }));
    } else {
      img.rgba(false);
      outBuf = await img.getBufferAsync('image/png');
    }
    if (outBuf.length >= before) return { ok: true, changed: false, bytes: before };
    writeFileSync(file, outBuf);
    return { ok: true, changed: true, before, after: outBuf.length };
  } catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) }; }
}
export async function convertToGif(src, dst, cfg) {
  const img = await loadJimpImage(src);
  if (Math.max(img.bitmap.width, img.bitmap.height) > 512) img.scaleToFit(512, 512);
  const { width, height, data } = img.bitmap;
  // 透明像素合成到白底（GIF 单帧不保留半透明，白底在 QQ 浅色聊天背景上更干净）
  const rgb = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255;
    rgb[i] = Math.round(data[i] * a + 255 * (1 - a));
    rgb[i + 1] = Math.round(data[i + 1] * a + 255 * (1 - a));
    rgb[i + 2] = Math.round(data[i + 2] * a + 255 * (1 - a));
    rgb[i + 3] = 255;
  }
  const gifMod = await import('gifenc');
  const { GIFEncoder, quantize, applyPalette } = gifMod.default ?? gifMod;
  const palette = quantize(rgb, 256);
  const index = applyPalette(rgb, palette);
  const gif = GIFEncoder();
  gif.writeFrame(index, width, height, { palette });
  gif.finish();
  writeFileSync(dst, Buffer.from(gif.bytes()));
  if (!existsSync(dst)) throw new Error('内置 GIF 编码器没有生成文件');
}

function grayMatrix(img, w, h) {
  const copy = img.clone();
  copy.resize(w, h);
  const out = new Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      const d = copy.bitmap.data;
      out[y * w + x] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    }
  }
  return out;
}
function bitsToHex(bits) {
  let out = '';
  for (let i = 0; i < 64; i += 4) {
    let v = 0;
    for (let j = 0; j < 4; j += 1) v = (v << 1) | (bits[i + j] ? 1 : 0);
    out += v.toString(16);
  }
  return out;
}

/** 内置 jimp 计算 dHash + aHash 感知指纹（不再调用 Python/Pillow） */
export async function imageHashes(cfg, path) {
  try {
    const img = await loadJimpImage(path);
    const dg = grayMatrix(img, 9, 8);
    const dhashBits = [];
    for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) dhashBits.push(dg[y * 9 + x] > dg[y * 9 + x + 1]);
    const ag = grayMatrix(img, 8, 8);
    const avg = ag.reduce((a, b) => a + b, 0) / ag.length;
    const ahashBits = ag.map(v => v > avg);
    return { dhash: bitsToHex(dhashBits), ahash: bitsToHex(ahashBits) };
  } catch (err) {
    throw new Error(`图片指纹计算失败（内置 jimp）：${err instanceof Error ? err.message : String(err)}`);
  }
}

function hammingHex(a, b) {
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let count = 0;
  while (x > 0n) {
    count += Number(x & 1n);
    x >>= 1n;
  }
  return count;
}

/** 两张图的综合相似度（0~1）：dHash 0.6 + aHash 0.4；超过 0.8 视为相似表情包 */
export function hashSimilarity(h1, h2) {
  if (!h1?.dhash || !h2?.dhash) return 0;
  const d = 1 - hammingHex(h1.dhash, h2.dhash) / 64;
  const a = (h1.ahash && h2.ahash) ? 1 - hammingHex(h1.ahash, h2.ahash) / 64 : d;
  return Math.max(0, Math.min(1, d * 0.6 + a * 0.4));
}

/** 按 sha1（原图哈希或入库文件哈希）在库里找同一张表情 */
function findByHash(index, hash) {
  return index.items.find(it => it.sha1 === hash || it.storedSha1 === hash);
}

/** 新增或更新一个表情包 */
export async function addSticker(cfg, args) {
  const src = resolve(expandHome(args?.path));
  if (!existsSync(src)) throw new Error(`sticker_add: 文件不存在 ${src}`);
  const st = statSync(src);
  if (!st.isFile()) throw new Error(`sticker_add: 不是文件 ${src}`);
  if (st.size > cfg.maxMB * 1024 * 1024) throw new Error(`sticker_add: 文件超过 ${cfg.maxMB}MB 上限`);
  let ext = extname(src).toLowerCase();
  if (!IMAGE_EXTS.has(ext)) throw new Error(`sticker_add: 仅支持图片（png/jpg/gif/webp/bmp），收到 ${ext || '无扩展名'}`);

  mkdirSync(cfg.dir, { recursive: true });
  const index = loadIndex(cfg.dir);
  const sha1 = sha1File(src);
  const wantGif = args?.convert_to_gif === true || (args?.convert_to_gif === undefined && cfg.convertToGif);
  const fields = {};
  for (const key of ['name', 'emotion', 'scene', 'note']) {
    if (typeof args?.[key] === 'string' && args[key].trim()) fields[key] = args[key].trim();
  }
  const tags = normalizeTags(args?.tags);
  if (tags !== undefined) fields.tags = tags;

  const force = args?.force === true; // 用户已确认「相似也保留」时才为 true

  // ── 相似度去重（先问再存）──
  // 字节完全相同（sha1 相同）→ 相似度 100%；其余用感知哈希（dHash + aHash）比图，> 80% 也算相似。
  // 只要发现相似且用户还没确认（force !== true），就不入库、也不做 AI 打标，先把候选返回给模型去问用户。
  let similar = [];
  let similaritySkipped = '';
  let newHash = null;
  let hashDirty = false;
  try {
    newHash = await imageHashes(cfg, src);
  } catch (err) {
    similaritySkipped = err instanceof Error ? err.message : String(err);
  }
  for (const it of index.items) {
    let sim = 0;
    if (it.sha1 === sha1 || it.storedSha1 === sha1) sim = 1;
    if (newHash) {
      let h = it.phash;
      if (!h || !h.dhash || !h.ahash) {
        // 老条目没有存指纹：第一次比图时补算并落库
        try {
          h = await imageHashes(cfg, itemPath(cfg, it));
          it.phash = h;
          hashDirty = true;
        } catch { h = null; }
      }
      if (h) sim = Math.max(sim, hashSimilarity(newHash, h));
    }
    if (sim > SIMILARITY_THRESHOLD) similar.push({ item: it, similarity: Math.round(sim * 100) });
  }
  if (hashDirty) saveIndex(cfg.dir, index);
  similar.sort((a, b) => b.similarity - a.similarity);
  if (similar.length > 0 && !force) {
    return {
      status: 'similar',
      similar: similar.slice(0, 5),
      item: null,
      updated: false,
      autoLabeled: false,
      labelError: '',
      similaritySkipped,
    };
  }

  // 首次上传：缺 name / emotion / scene 且开启了自动命名 → 先让 AI 看图打标签（只补缺的字段）
  let autoLabeled = false;
  let labelError = '';
  const needsLabel = !fields.name || !fields.emotion || !fields.scene;
  if (cfg.autoLabel && needsLabel && typeof cfg.labeler === 'function') {
    try {
      const labels = await cfg.labeler(src);
      if (labels && typeof labels === 'object') {
        for (const key of ['name', 'emotion', 'scene']) {
          if (!fields[key] && typeof labels[key] === 'string' && labels[key].trim()) fields[key] = labels[key].trim();
        }
        if (fields.tags === undefined && Array.isArray(labels.tags) && labels.tags.length) fields.tags = labels.tags;
        autoLabeled = true;
      }
    } catch (err) {
      labelError = err instanceof Error ? err.message : String(err);
    }
  } else if (cfg.autoLabel && needsLabel && typeof cfg.labeler !== 'function') {
    labelError = '未配置表情包管理模型（设置页「表情包与自定义表情」→ 表情包管理模型）或服务未就绪';
  }
  if (labelError) {
    fields.note = `${fields.note ? `${fields.note}；` : ''}AI 自动标签失败（${labelError}）`;
  }

  let targetExt = ext;
  let tmpGif = null;
  if (wantGif && ext !== '.gif') {
    tmpGif = join(cfg.dir, `.conv-${sha1.slice(0, 8)}-${Date.now()}.gif`);
    try {
      await convertToGif(src, tmpGif, cfg);
      targetExt = '.gif';
    } catch (err) {
      tmpGif = null;
      // 转换失败不阻断入库：按原图保存，并在返回值里说明
      fields.note = `${fields.note ? `${fields.note}；` : ''}GIF 转换失败（${err instanceof Error ? err.message : String(err)}），已按原图保存`;
    }
  }

  // 转换后再查一次：转换出的 GIF 字节若与库里已有入库文件完全一致（而原图字节不同，例如分别从 png/webp 转出同一张）
  const storedSha1 = sha1File(tmpGif ?? src);
  const dupAfterConvert = findByHash(index, storedSha1);
  if (dupAfterConvert && !force) {
    if (tmpGif && existsSync(tmpGif)) {
      try { rmSync(tmpGif); } catch { /* 忽略清理失败 */ }
    }
    return {
      status: 'similar',
      similar: [{ item: dupAfterConvert, similarity: 100 }],
      item: null,
      updated: false,
      autoLabeled,
      labelError,
      similaritySkipped,
    };
  }

  const id = makeId(index, sha1);
  const slug = sanitizeSlug(fields.name);
  const fileName = `${id}_${slug}${targetExt}`;
  // v0.13.1：按标签文件夹归档（文件树：<库目录>/<标签>/<文件>）
  const folder = cfg.groupFolders === false ? '' : folderLabelOf(fields);
  const destDir = folder ? join(cfg.dir, folder) : cfg.dir;
  mkdirSync(destDir, { recursive: true });
  const dest = join(destDir, fileName);
  copyFileSync(tmpGif ?? src, dest);
  await optimizeStickerFile(cfg, dest).catch(() => ({}));
  if (tmpGif && existsSync(tmpGif)) {
    try { rmSync(tmpGif); } catch { /* 忽略清理失败 */ }
  }
  const item = {
    id,
    file: fileName,
    folder,
    ext: targetExt,
    kind: targetExt === '.gif' ? 'gif' : 'image',
    sha1,
    storedSha1: targetExt === ext && !tmpGif ? sha1 : sha1File(dest),
    phash: newHash ?? undefined,
    bytes: statSync(dest).size,
    name: fields.name ?? '未命名表情包',
    emotion: fields.emotion ?? '',
    scene: fields.scene ?? '',
    tags: fields.tags ?? [],
    note: fields.note ?? '',
    origin: 'custom',
    labeledBy: autoLabeled ? 'ai' : (fields.name ? 'manual' : ''),
    createdAt: now(),
    updatedAt: now(),
    uses: 0,
    lastUsedAt: null,
  };
  index.items.push(item);
  saveIndex(cfg.dir, index);
  return { status: 'added', item, updated: false, autoLabeled, labelError, similaritySkipped };
}

// ── 检索打分 ──

function tokenize(query) {
  const q = String(query ?? '').toLowerCase().trim();
  if (!q) return [];
  const parts = q.split(/[\s,，。、！!？?；;:：~～"'“”‘’()（）\[\]【】]+/).filter(Boolean);
  const out = new Set();
  for (const part of parts) {
    out.add(part);
    // 中文长词补二元组，提高「被无语到」这类描述的召回
    if (part.length >= 3) {
      for (let i = 0; i < part.length - 1; i += 1) out.add(part.slice(i, i + 2));
    }
  }
  return [...out];
}

function blobOf(item) {
  return [item.name, item.emotion, item.scene, item.note, ...(item.tags ?? [])].join(' ').toLowerCase();
}

export function scoreSticker(item, query, emotion, scene) {
  const blob = blobOf(item);
  let score = 0;
  for (const token of tokenize(query)) {
    if (!token) continue;
    if (blob.includes(token)) score += token.length * 3;
  }
  const emo = String(emotion ?? '').toLowerCase().trim();
  if (emo && blob.includes(emo)) score += 10;
  const sc = String(scene ?? '').toLowerCase().trim();
  if (sc && blob.includes(sc)) score += 8;
  // 使用频次只做轻微加权，不能盖过语义匹配
  score += Math.log1p(item.uses ?? 0) * 0.4;
  return score;
}

export function searchStickers(index, query, emotion, scene, limit = DEFAULT_LIMIT, folder = '') {
  const pool = itemsInFolder(index, folder);
  const hasQuery = Boolean(String(query ?? '').trim() || String(emotion ?? '').trim() || String(scene ?? '').trim());
  const rows = pool.map(item => ({ item, score: scoreSticker(item, query, emotion, scene) }));
  if (hasQuery) return rows.filter(r => r.score >= 3).sort((a, b) => b.score - a.score || (b.item.uses ?? 0) - (a.item.uses ?? 0)).slice(0, limit);
  return rows.sort((a, b) => (b.item.uses ?? 0) - (a.item.uses ?? 0) || String(b.item.createdAt).localeCompare(String(a.item.createdAt))).slice(0, limit);
}

/** 取某个标签文件夹里的表情（不区分大小写；先按文件夹精确匹配，找不到再按标签/情绪/场合包含匹配） */
export function itemsInFolder(index, folder) {
  const key = String(folder ?? '').trim().replace(/^📁\s*|[\\/]+$/g, '').toLowerCase();
  if (!key) return index.items;
  const exact = index.items.filter(it => String(it.folder || '未分类').toLowerCase() === key);
  if (exact.length > 0) return exact;
  return index.items.filter(it => [it.folder, it.emotion, it.scene, ...(Array.isArray(it.tags) ? it.tags : [])]
    .some(v => typeof v === 'string' && v.toLowerCase().includes(key)));
}

/** 组装表情包文件树（标签文件夹 → 表情） */
export function buildStickerTree(index, folder = '') {
  const key = String(folder ?? '').trim();
  if (!key) {
    const groups = new Map();
    for (const it of index.items) {
      const name = it.folder || folderLabelOf(it);
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(it);
    }
    const folders = [...groups.entries()]
      .map(([name, items]) => {
        const hints = [...new Set(items.flatMap(it => [it.emotion, it.scene, ...(Array.isArray(it.tags) ? it.tags : [])])
          .filter(v => typeof v === 'string' && v.trim() && v.trim() !== name))].slice(0, 6);
        return { name, count: items.length, hints };
      })
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh'));
    return { folders, folder: '', items: [] };
  }
  const items = itemsInFolder(index, key);
  const actual = items[0]?.folder || key.replace(/^📁\s*|[\\/]+$/g, '') || key;
  return { folders: [], folder: actual, items };
}

const itemPath = (cfg, item) => join(cfg.dir, item.folder || '', item.file);

const describeItem = (cfg, item) => {
  const bits = [`${item.name}`];
  if (item.folder) bits.push(`📁 ${item.folder}`);
  if (item.emotion) bits.push(`情绪：${item.emotion}`);
  if (item.scene) bits.push(`场景：${item.scene}`);
  if (item.tags?.length) bits.push(`标签：${item.tags.join('/')}`);
  if (item.labeledBy === 'ai') bits.push('AI 命名');
  if (item.note) bits.push(`备注：${item.note}`);
  return `[${item.id}] ${bits.join('｜')}｜${item.kind}，使用 ${item.uses ?? 0} 次｜${itemPath(cfg, item)}`;
};

// ── 工具注册 ──

const textOut = (toText) => ({
  schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
  render: (_args, value) => [{ type: 'text', text: value.text }],
});

const ADD_PARAMS = {
  type: 'object',
  properties: {
    path: { type: 'string', description: '本地图片绝对路径（QQ 消息里的图片下载后一般位于 ~/.dsh-qqbot/media）。' },
    name: { type: 'string', description: '表情包名字，格式：画面内容（适用场合 / 表达心情），例如「猫猫无语（被怼到没话说、无语时用）」。可省略：省略时由插件调用「表情包管理模型」看这张图自动生成；这个名字也会写进入库文件名。' },
    emotion: { type: 'string', description: '核心情绪，如：无语、开心、委屈、震惊、得意、晚安。省略时由 AI 自动打标签。' },
    scene: { type: 'string', description: '适用场合，如：被怼、夸人、求人、上班摸鱼、周末愉快。省略时由 AI 自动打标签。' },
    tags: { type: 'array', items: { type: 'string' }, description: '额外关键词（2-6 个）。省略时由 AI 自动生成。' },
    note: { type: 'string', description: '补充说明（可选）。' },
    convert_to_gif: { type: 'boolean', description: '打勾=true 时把静态图转成 GIF 再入库；缺省跟随设置页「表情包」里的勾选项（extras.sticker.convertToGif）。' },
    force: { type: 'boolean', description: '相似度去重确认：仅当 sticker_add 返回「库里已有相似表情包」并询问用户、且用户明确说仍要保留新图时，才带上 force:true 重新调用。首次调用不要传。' },
  },
  required: ['path'],
  additionalProperties: false,
};

const SEARCH_PARAMS = {
  type: 'object',
  properties: {
    query: { type: 'string', description: '自由描述，如「老板画饼」「无语到翻白眼」。' },
    emotion: { type: 'string', description: '按情绪过滤（可选）。' },
    scene: { type: 'string', description: '按场景过滤（可选）。' },
    folder: { type: 'string', description: '标签文件夹名（可选，先从 sticker_tree 里查到的文件夹名）。只在该文件夹里搜索；不传则全库搜索。' },
    limit: { type: 'integer', minimum: 1, maximum: 30, description: '返回条数，默认 8。' },
  },
  additionalProperties: false,
};

const PICK_PARAMS = {
  type: 'object',
  properties: {
    query: { type: 'string', description: '此刻想表达的内容或语境，如「被夸了不好意思」。' },
    emotion: { type: 'string', description: '情绪（可选）。' },
    scene: { type: 'string', description: '场景（可选）。' },
    folder: { type: 'string', description: '标签文件夹名（可选，先从 sticker_tree 里查到的文件夹名）。只在该文件夹里挑图；不传则全库挑选。' },
  },
  required: ['query'],
  additionalProperties: false,
};

const TREE_PARAMS = {
  type: 'object',
  properties: {
    folder: { type: 'string', description: '标签文件夹名（可选）。不传：返回全部标签文件夹列表；传入：列出该标签文件夹里的表情包。' },
  },
  additionalProperties: false,
};

const UPDATE_PARAMS = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    emotion: { type: 'string' },
    scene: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
    note: { type: 'string' },
  },
  required: ['id'],
  additionalProperties: false,
};

const LIST_PARAMS = {
  type: 'object',
  properties: {
    folder: { type: 'string', description: '标签文件夹名（可选，只列出该文件夹里的表情）。' },
    limit: { type: 'integer', minimum: 1, maximum: 200, description: '最多列出多少条（默认 30）。' },
    offset: { type: 'integer', minimum: 0, description: '从第几条开始（默认 0）。' },
  },
  additionalProperties: false,
};

const REMOVE_PARAMS = {
  type: 'object',
  properties: { id: { type: 'string', description: '表情包 id，如 s1a2b3c4d。' } },
  required: ['id'],
  additionalProperties: false,
};

function fileSha256(p) {
  try { return createHash('sha256').update(readFileSync(p)).digest('hex'); } catch { return ''; }
}
function walkStickerFiles(dir, out = []) {
  let ents = [];
  try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const ent of ents) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) walkStickerFiles(p, out);
    else if (ent.isFile() && ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'].includes(extname(ent.name).toLowerCase())) out.push(p);
  }
  return out;
}
/** 表情包库体检：精确重复（sha256）/ 未打标签 / 缺失文件 / 孤立图片文件 */
export function auditStickers(cfg) {
  const index = loadIndex(cfg.dir);
  const byHash = new Map();
  const missingFiles = [];
  const unlabeled = [];
  const known = new Set();
  for (const item of index.items) {
    const p = itemPath(cfg, item);
    known.add(resolve(p));
    if (!existsSync(p)) { missingFiles.push({ id: item.id, name: item.name || '', file: item.file || '', folder: item.folder || '' }); continue; }
    const hash = fileSha256(p);
    if (hash) {
      if (!byHash.has(hash)) byHash.set(hash, []);
      byHash.get(hash).push({ id: item.id, name: item.name || '', file: item.file || '', folder: item.folder || '', bytes: item.bytes || 0, uses: item.uses || 0, createdAt: item.createdAt || '' });
    }
    if (!item.name || !item.emotion || !item.scene || !(Array.isArray(item.tags) && item.tags.length > 0)) {
      unlabeled.push({ id: item.id, name: item.name || '', emotion: item.emotion || '', scene: item.scene || '', tags: item.tags || [] });
    }
  }
  const duplicates = [...byHash.values()].filter((g) => g.length > 1).map((g) => g.slice().sort((a, b) => (b.uses - a.uses) || String(a.createdAt).localeCompare(String(b.createdAt))));
  const orphanFiles = walkStickerFiles(cfg.dir).filter((p) => !known.has(resolve(p))).map((p) => p.slice(cfg.dir.length + 1));
  return {
    total: index.items.length,
    duplicateGroups: duplicates,
    duplicateCount: duplicates.reduce((n, g) => n + g.length - 1, 0),
    unlabeled,
    missingFiles,
    orphanFiles,
  };
}
/** 一键清理精确重复表情（保留使用次数最多/最早入库的一张） */
export function dedupeStickers(cfg) {
  const a = auditStickers(cfg);
  if (a.duplicateCount <= 0) return { removed: 0, kept: [], removedItems: [] };
  const index = loadIndex(cfg.dir);
  const removeIds = new Set();
  const removedItems = [];
  const kept = [];
  for (const group of a.duplicateGroups) {
    kept.push(group[0]);
    for (const it of group.slice(1)) { removeIds.add(it.id); removedItems.push(it); }
  }
  for (const it of removedItems) {
    const item = index.items.find((x) => x.id === it.id);
    if (item) { try { rmSync(itemPath(cfg, item)); } catch { /* ignore */ } if (item.folder) cleanupEmptyDir(join(cfg.dir, item.folder)); }
  }
  index.items = index.items.filter((it) => !removeIds.has(it.id));
  saveIndex(cfg.dir, index);
  return { removed: removeIds.size, kept, removedItems: removedItems.map((x) => ({ id: x.id, name: x.name })) };
}

export const apply = (ctx, config = {}) => {
  const registry = ctx.get('tools');
  if (typeof registry?.register !== 'function') {
    ctx.logger?.warn(`${TAG} tools 服务不可用，工具未注册`);
    return;
  }
  const cfg = resolveSettings(config);
  // 启动时按标签整理一次文件夹（把旧版平铺文件移入同名标签文件夹；幂等）
  try { organizeStickerFolders(cfg); } catch { /* 整理失败不影响工具注册 */ }

  // 可选依赖：视觉模型需要的 llm + attachments 服务。晚激活/缺失都不影响表情包其它功能
  const services = {};
  try {
    ctx.inject(['llm', 'attachments'], (scopedCtx) => {
      try {
        services.llm = scopedCtx.get('llm');
        services.attachments = scopedCtx.get('attachments');
      } catch { /* 服务不可用时保持未就绪 */ }
    });
  } catch { /* 宿主不支持嵌套注入时忽略 */ }
  const labelerCfg = { ...cfg, services };
  if (cfg.autoLabel && cfg.labelProvider && cfg.labelModel) {
    cfg.labeler = (srcPath) => autoLabelImage(labelerCfg, srcPath);
  }

  registry.register({
    name: 'sticker_add',
    description: 'Add one uploaded image into the local custom sticker/emoji library. Similarity dedupe: before storing, the picture is compared with every existing sticker (exact content hash = 100%, plus perceptual dHash/aHash; >80% counts as similar). If a similar sticker exists and "force" is not true, NOTHING is stored yet — the tool returns the similar stickers and you MUST ask the user whether to keep the new picture; only after the user confirms, call sticker_add again with force:true. A NEW sticker is labelled automatically when name/emotion/scene are missing: the plugin asks the configured sticker label model (extras.sticker.labelProvider/labelModel, independent of the vision model) to look at the picture and generate a name "画面内容（适用场合 / 表达心情）" plus emotion, scene and tags; the semantic name is also used in the stored file name. The caller may pass its own labels too — missing fields are filled by AI. Returns the sticker id and file path. Use qqbot_send_file to actually send a sticker.',
    parameters: ADD_PARAMS,
    output: textOut(v => v.text),
    execute: async (args) => {
      const res = await addSticker(cfg, args ?? {});
      if (res.status === 'similar') {
        const lines = [`库里已有 ${res.similar.length} 个相似表情包（图片相似度高于 80%），新图尚未入库：`];
        for (const s of res.similar) lines.push(`- 相似度 ${s.similarity}%｜${describeItem(cfg, s.item)}`);
        lines.push(
          '',
          '请先询问用户是否仍要保留这张新表情包：',
          '- 用户说「保留 / 还是要存」 → 再次调用 sticker_add，参数与本次相同并加上 force: true，即可入库（会作为新表情包保存，不去重）；',
          '- 用户说「不保留 / 算了」 → 不再调用 sticker_add；若用户想把这些标签补给已有那张，用 sticker_update 更新上面列出的 id。',
        );
        if (res.similaritySkipped) lines.push(`（本次图片相似度计算不可用：${res.similaritySkipped}）`);
        return { text: lines.join('\n') };
      }
      const { item, autoLabeled, labelError, similaritySkipped } = res;
      const lines = [`已入库（自定义表情）：${item.id}`];
      if (autoLabeled) lines.push('AI 已观察图片并自动命名/打标签（名称与入库文件名均已采用语义名）。');
      if (labelError) lines.push(`（AI 自动命名未成功：${labelError}；可让模型看图后用 sticker_update 补充 name / emotion / scene）`);
      if (similaritySkipped) lines.push(`（本次图片相似度查重不可用：${similaritySkipped}；仅按内容哈希精确去重）`);
      lines.push(describeItem(cfg, item));
      return { text: lines.join('\n') };
    },
  });

  registry.register({
    name: 'sticker_tree',
    description: 'Inspect the sticker library file tree grouped into tag folders (folder name = primary emotion/tag; files inside). MANDATORY workflow before sending a sticker: (1) call sticker_tree with no args to find the tag folder that fits the current mood/scene; (2) call sticker_tree with folder=that tag folder (or sticker_search/sticker_pick with folder=...) to find the exact file inside the folder; (3) send it with qqbot_send_file({ file_path }).',
    parameters: TREE_PARAMS,
    output: textOut(v => v.text),
    execute: async (args) => {
      const index = loadIndex(cfg.dir);
      if (index.items.length === 0) return { text: '表情包库为空。' };
      const tree = buildStickerTree(index, args?.folder);
      if (!tree.folder) {
        const lines = [`表情包标签文件夹（共 ${tree.folders.length} 个，根目录：${cfg.dir}）：`];
        for (const f of tree.folders) {
          const hints = f.hints.length ? `｜包含标签：${f.hints.join('、')}` : '';
          lines.push(`📁 ${f.name}/（${f.count} 个）${hints}`);
        }
        lines.push('', '请先用上面的标签文件夹名调用 sticker_tree({ folder: "文件夹名" }) 查看里面的表情，再在该文件夹里挑出最合适的图片并用 qqbot_send_file 发出。');
        return { text: lines.join('\n') };
      }
      if (tree.items.length === 0) {
        const names = [...new Set(index.items.map(it => it.folder || '未分类'))].join('、');
        return { text: `没有找到标签文件夹「${args?.folder}」。现有标签文件夹：${names}。请先用 sticker_tree() 查看文件夹列表。` };
      }
      const lines = [`📁 ${tree.folder}/（${tree.items.length} 个表情）`];
      for (const it of tree.items) lines.push(`- ${describeItem(cfg, it)}`);
      lines.push('', '从上面选中一个表情后，用 qqbot_send_file({ file_path }) 发出。');
      return { text: lines.join('\n') };
    },
  });

  registry.register({
    name: 'sticker_search',
    description: 'Search stickers inside ONE tag folder (or the whole library when folder is omitted). Workflow: first call sticker_tree() to see tag folders, then call sticker_search with folder=<chosen tag folder> and query=<mood/scene> to look inside that folder. Returns matching stickers with id, labels and absolute file path.',
    parameters: SEARCH_PARAMS,
    output: textOut(v => v.text),
    execute: async (args) => {
      const index = loadIndex(cfg.dir);
      if (index.items.length === 0) return { text: '表情包库还是空的：在 QQ 里把表情包图片发给机器人并让它存成表情包（sticker_add），或把图片放进表情包目录后让机器人导入。' };
      const folder = typeof args?.folder === 'string' ? args.folder.trim() : '';
      const rows = searchStickers(index, args?.query, args?.emotion, args?.scene, args?.limit ?? DEFAULT_LIMIT, folder);
      if (rows.length === 0) {
        return { text: folder ? `标签文件夹「${folder}」里没有匹配「${args?.query ?? ''}」的表情包，可先用 sticker_tree() 看看有哪些标签文件夹。` : `没有找到匹配「${args?.query ?? ''}」的表情包，可以用 sticker_tree() 或 sticker_list 看看库里都有什么。` };
      }
      return { text: [`${folder ? `📁 ${folder}/ 中` : ''}找到这些表情包：`, ...rows.map(r => `- ${describeItem(cfg, r.item)}`), '', '选中后用 qqbot_send_file({ file_path }) 发出。'].join('\n') };
    },
  });

  registry.register({
    name: 'sticker_pick',
    description: 'Pick the single best-matching sticker from ONE tag folder (or the whole library when folder is omitted) and return its absolute file path, then send it with qqbot_send_file({ file_path }). MANDATORY workflow: FIRST call sticker_tree() to find the tag folder, THEN call sticker_pick with folder=<tag folder> + query=<mood/scene> to choose the file inside that folder. Records a usage counter for ranking.',
    parameters: PICK_PARAMS,
    output: textOut(v => v.text),
    execute: async (args) => {
      const index = loadIndex(cfg.dir);
      if (index.items.length === 0) return { text: '表情包库为空，无法发送表情包。' };
      const folder = typeof args?.folder === 'string' ? args.folder.trim() : '';
      const rows = searchStickers(index, args?.query, args?.emotion, args?.scene, 1, folder);
      if (rows.length === 0) {
        return { text: folder ? `标签文件夹「${folder}」里没有合适「${args?.query ?? ''}」的表情包，先用 sticker_tree() 查看标签文件夹列表再换一个文件夹。` : `没有合适「${args?.query ?? ''}」的表情包，换一句描述或不用表情包。` };
      }
      const item = rows[0].item;
      item.uses = (item.uses ?? 0) + 1;
      item.lastUsedAt = now();
      saveIndex(cfg.dir, index);
      return { text: `选中的表情包：${item.name}${item.folder ? `（📁 ${item.folder}/）` : ''}\nfile_path: ${itemPath(cfg, item)}\n请调用 qqbot_send_file({ file_path: ${JSON.stringify(itemPath(cfg, item))} }) 发送。` };
    },
  });

  registry.register({
    name: 'sticker_suggest',
    description: 'Suggest the best 1-3 stickers for the CURRENT mood/scenario from the whole library (use when you want to attach an emoji/sticker to a reply). Give context like "用户被夸了有点不好意思" plus optional emotion/scene. Respects the tag-folder workflow internally and falls back to popular stickers when nothing matches. Returns absolute file paths; send the chosen one with qqbot_send_file.',
    parameters: {
      type: 'object',
      properties: {
        context: { type: 'string', description: '此刻的语境/情绪描述，如「被夸了不好意思」「无语到翻白眼」。' },
        emotion: { type: 'string', description: '情绪关键词（可选）。' },
        scene: { type: 'string', description: '场合关键词（可选）。' },
        limit: { type: 'integer', minimum: 1, maximum: 5, description: '最多推荐几个，默认 3。' },
      },
      required: ['context'],
      additionalProperties: false,
    },
    output: textOut(v => v.text),
    execute: async (args) => {
      const index = loadIndex(cfg.dir);
      if (index.items.length === 0) return { text: '表情包库为空，无法推荐表情包。' };
      const limit = Math.min(5, Math.max(1, Number(args?.limit) || 3));
      let rows = searchStickers(index, args?.context, args?.emotion, args?.scene, limit);
      if (rows.length === 0) rows = searchStickers(index, args?.emotion || '', args?.emotion, args?.scene, limit);
      if (rows.length === 0) {
        const popular = [...index.items].sort((a, b) => (b.uses ?? 0) - (a.uses ?? 0)).slice(0, limit);
        rows = popular.map((item) => ({ item, score: 0 }));
      }
      const lines = ['根据当前语境推荐这些表情包（按匹配度排序）：'];
      for (const r of rows) lines.push('- ' + describeItem(cfg, r.item));
      lines.push('', '挑一个最合适的，用 qqbot_send_file({ file_path }) 发出；不必每次都发。');
      return { text: lines.join('\n') };
    },
  });

  registry.register({
    name: 'sticker_save_image',
    description: 'One-step "看到好图一键入库": save an image the user just sent (give its local path from the conversation) into the sticker library as a custom sticker. Runs the same auto-label (sticker management model), similarity dedupe (>80% asks user; use force after confirmation), GIF conversion and auto-optimize (crop border / resize / compress) as sticker_add.',
    parameters: ADD_PARAMS,
    output: textOut(v => v.text),
    execute: async (args) => {
      const res = await addSticker(cfg, args ?? {});
      if (res.status === 'similar') {
        const lines = ['库里已有相似表情包（相似度高于 80%），新图尚未入库：'];
        for (const it of res.similar) lines.push('- 相似度 ' + it.similarity + '%｜' + describeItem(cfg, it.item));
        lines.push('', '请先询问用户是否仍要保留；用户确认后再调用 sticker_save_image 并带 force: true。');
        return { text: lines.join('\n') };
      }
      const { item, autoLabeled, labelError } = res;
      return { text: ['已一键入库为自定义表情：' + item.id, autoLabeled ? '已自动观察图片并打标签。' : '', labelError ? '（自动命名未成功：' + labelError + '）' : '', describeItem(cfg, item)].filter(Boolean).join('\n') };
    },
  });

  registry.register({
    name: 'sticker_list',
    description: 'List stickers currently stored in the local library (id, labels, folder, path). Optionally pass folder=<tag folder name> to list only that folder. Use sticker_tree() to see the tag-folder tree first.',
    parameters: LIST_PARAMS,
    output: textOut(v => v.text),
    execute: async (args) => {
      const index = loadIndex(cfg.dir);
      if (index.items.length === 0) return { text: '表情包库为空。' };
      const folder = typeof args?.folder === 'string' ? args.folder.trim() : '';
      const pool = itemsInFolder(index, folder);
      const offset = Math.max(0, Number(args?.offset) || 0);
      const limit = Math.min(200, Math.max(1, Number(args?.limit) || 30));
      const page = pool.slice(offset, offset + limit);
      return { text: [`${folder ? `📁 ${folder}/ ` : ''}共 ${pool.length} 个表情包（显示 ${offset + 1}-${offset + page.length}）：`, ...page.map(it => `- ${describeItem(cfg, it)}`)].join('\n') };
    },
  });

  registry.register({
    name: 'sticker_update',
    description: 'Update labels (name / emotion / scene / tags / note) of one sticker by id. When name changes, the stored file is renamed to include the new semantic name.',
    parameters: UPDATE_PARAMS,
    output: textOut(v => v.text),
    execute: async (args) => {
      const index = loadIndex(cfg.dir);
      const item = index.items.find(it => it.id === args?.id);
      if (!item) return { text: `没有找到表情包 ${args?.id}` };
      const oldName = item.name;
      for (const key of ['name', 'emotion', 'scene', 'note']) {
        if (typeof args?.[key] === 'string') item[key] = args[key].trim();
      }
      const tags = normalizeTags(args?.tags);
      if (tags !== undefined) item.tags = tags;
      item.updatedAt = now();
      // 名称变化时把文件名里的语义名一起换掉（在当前标签文件夹内改名）
      if (typeof args?.name === 'string' && args.name.trim() && item.name !== oldName) {
        const ext = item.ext || extname(item.file || '');
        const nextFile = `${item.id}_${sanitizeSlug(item.name)}${ext}`;
        const oldPath = itemPath(cfg, item);
        const newPath = join(cfg.dir, item.folder || '', nextFile);
        if (nextFile !== item.file && existsSync(oldPath)) {
          try {
            renameSync(oldPath, newPath);
            item.file = nextFile;
          } catch { /* 改名失败保留旧文件名，不影响标签 */ }
        }
      }
      // v0.13.1：标签（情绪/场合）变化后把图片移动到对应的标签文件夹
      if (cfg.groupFolders !== false) moveItemToFolder(cfg, item, folderLabelOf(item));
      saveIndex(cfg.dir, index);
      return { text: `已更新：\n${describeItem(cfg, item)}` };
    },
  });

  registry.register({
    name: 'sticker_remove',
    description: 'Remove one sticker from the library by id (deletes its local file too).',
    parameters: REMOVE_PARAMS,
    output: textOut(v => v.text),
    execute: async (args) => {
      const index = loadIndex(cfg.dir);
      const pos = index.items.findIndex(it => it.id === args?.id);
      if (pos < 0) return { text: `没有找到表情包 ${args?.id}` };
      const [item] = index.items.splice(pos, 1);
      saveIndex(cfg.dir, index);
      try { rmSync(itemPath(cfg, item)); } catch { /* 文件可能已被手动删除 */ }
      if (item.folder) cleanupEmptyDir(join(cfg.dir, item.folder));
      return { text: `已删除表情包 ${item.id}（${item.name}）` };
    },
  });

  registry.register({
    name: 'sticker_audit',
    description: 'Audit or clean up THIS bot\'s sticker library: action=audit lists exact duplicates, unlabeled items, missing files and orphan images; action=dedupe removes exact duplicate images (keeps the most-used one).',
    parameters: { type: 'object', additionalProperties: false, properties: { action: { type: 'string', enum: ['audit', 'dedupe'] } } },
    output: textOut(v => v.text),
    execute: async (args) => {
      const action = args?.action === 'dedupe' ? 'dedupe' : 'audit';
      if (action === 'dedupe') {
        const r = dedupeStickers(cfg);
        return { text: r.removed > 0 ? `已清理 ${r.removed} 张精确重复表情，保留 ${r.kept.length} 张。` : '没有发现需要清理的精确重复表情。' };
      }
      const a = auditStickers(cfg);
      const lines = [
        `【表情包库体检】共 ${a.total} 张`,
        `精确重复：${a.duplicateGroups.length} 组（可清理 ${a.duplicateCount} 张）`,
        `待补标签：${a.unlabeled.length} 张`,
        `缺失文件：${a.missingFiles.length} 张`,
        `孤立图片：${a.orphanFiles.length} 张`,
      ];
      if (a.duplicateGroups.length) lines.push('重复组：' + a.duplicateGroups.slice(0, 8).map((g) => g.map((x) => x.id).join('=')).join('；'));
      if (a.unlabeled.length) lines.push('待补标签：' + a.unlabeled.slice(0, 10).map((x) => x.id).join('、'));
      lines.push('可执行 sticker_audit({ action: "dedupe" }) 清理精确重复；表情包设置页的「批量补齐标签」可重新识别未打标签项。');
      return { text: lines.join('\n') };
    },
  });

  const ready = `${TAG} sticker_add / sticker_tree / sticker_search / sticker_pick / sticker_list / sticker_update / sticker_remove 已注册（库目录 ${cfg.dir}；标签文件夹 ${cfg.groupFolders !== false ? '开' : '关'}；自动命名 ${cfg.autoLabel && cfg.labelProvider && cfg.labelModel ? '开' : cfg.autoLabel ? '开（等待表情包管理模型配置）' : '关'}；静态图转 GIF ${cfg.convertToGif ? '开' : '关'}）`;
  console.log(ready);
  ctx.logger?.info(ready);
};

export const __testing = { resolveSettings, loadIndex, saveIndex, addSticker, auditStickers, dedupeStickers, searchStickers, scoreSticker, sanitizeSlug, parseLabelJson, normalizeLabelObject, autoLabelImage, imageHashes, hashSimilarity, SIMILARITY_THRESHOLD, folderLabelOf, organizeStickerFolders, itemsInFolder, buildStickerTree };