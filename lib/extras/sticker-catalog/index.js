/**
 * 设置页「表情包」目录数据（v0.56.0）
 *
 * 统一提供三类只读表情目录，供设置页「表情包与创作」里的分栏浏览：
 *   1. QQ 原生表情包：复用 lib/extras/qqface 内置的 QFace QQNT 546 条表情档案
 *      （含中文名、QQ 表情编号、/指令代码、类型、随包 PNG 文件）；
 *   2. emoji：Unicode 16.0 + CLDR 中文名，按官方分组整理成 8 大类（只返回文本字符与名称）；
 *   3. 颜文字：按情绪/场景人工整理的 18 个分类（490 条），如开心、无语、委屈、干饭、猫猫等。
 *
 * 三类数据都只读，不写配置、不触碰多机器人隔离目录。QQ 表情图片仍走随包 img/ 目录，
 * 由 host 端按文件名安全读取后批量返回 dataUrl，避免设置页额外暴露静态资源的 HTTP 路由。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(HERE, 'data');
const QQFACE_DIR = join(HERE, '..', 'qqface', 'data');
const QQFACE_IMG_DIR = join(QQFACE_DIR, 'img');

let emojiCache = null;
let kaoCache = null;
let qqfaceCache = null;

function readJson(file, label) {
    try {
        return JSON.parse(readFileSync(file, 'utf8'));
    } catch (err) {
        throw new Error(`${label} 数据读取失败: ${err instanceof Error ? err.message : String(err)}`);
    }
}

/** 读取 emoji 目录（1468 条，8 大类；每条含 char / name / category / keywords） */
export function loadEmojiCatalog() {
    if (emojiCache) return emojiCache;
    const raw = readJson(join(DATA_DIR, 'emoji.json'), 'emoji 目录');
    const items = (Array.isArray(raw.items) ? raw.items : [])
        .filter(item => item && typeof item.char === 'string' && item.char && typeof item.name === 'string' && item.name)
        .map(item => ({
            char: item.char,
            name: item.name,
            category: String(item.category || ''),
            keywords: typeof item.keywords === 'string' ? item.keywords : '',
        }));
    emojiCache = {
        source: typeof raw.source === 'string' ? raw.source : '',
        count: items.length,
        categories: Array.isArray(raw.categories) ? raw.categories : [],
        items,
    };
    return emojiCache;
}

/** 读取颜文字目录（490 条，18 个情绪/场景分类；每条含 text / label / category） */
export function loadKaomojiCatalog() {
    if (kaoCache) return kaoCache;
    const raw = readJson(join(DATA_DIR, 'kaomoji.json'), '颜文字目录');
    const items = (Array.isArray(raw.items) ? raw.items : [])
        .filter(item => item && typeof item.text === 'string' && item.text.trim())
        .map(item => ({
            text: item.text,
            label: typeof item.label === 'string' ? item.label : '',
            category: String(item.category || ''),
        }));
    kaoCache = {
        source: typeof raw.source === 'string' ? raw.source : '',
        count: items.length,
        categories: Array.isArray(raw.categories) ? raw.categories : [],
        items,
    };
    return kaoCache;
}

/** 读取 QQ 原生表情包目录（QFace QQNT 546 条；hasImage 表示随包 img/<file> 是否存在） */
export function loadQQFaceCatalog() {
    if (qqfaceCache) return qqfaceCache;
    const raw = readJson(join(QQFACE_DIR, 'index.json'), 'QQ 原生表情');
    const faces = Array.isArray(raw.faces) ? raw.faces : [];
    const types = [];
    const items = [];
    let withImage = 0;
    for (const face of faces) {
        if (!face || typeof face !== 'object') continue;
        const file = typeof face.file === 'string' ? face.file : '';
        const hasImage = Boolean(file && existsSync(join(QQFACE_IMG_DIR, file)));
        if (hasImage) withImage += 1;
        const type = typeof face.type === 'string' ? face.type : '';
        if (type && !types.includes(type)) types.push(type);
        items.push({
            id: String(face.id ?? ''),
            name: typeof face.name === 'string' ? face.name : '',
            qq: Number.isFinite(Number(face.qq)) ? Number(face.qq) : 0,
            code: typeof face.code === 'string' ? face.code : '',
            type,
            file,
            emoji: typeof face.emoji === 'string' ? face.emoji : '',
            meaning: typeof face.meaning === 'string' ? face.meaning : '',
            emotion: typeof face.emotion === 'string' ? face.emotion : '',
            scene: typeof face.scene === 'string' ? face.scene : '',
            tags: Array.isArray(face.tags) ? face.tags.slice(0, 12) : [],
            hasImage,
        });
    }
    qqfaceCache = {
        source: typeof raw.source === 'string' ? raw.source : '',
        syncedAt: typeof raw.syncedAt === 'string' ? raw.syncedAt : '',
        count: items.length,
        withImage,
        types,
        items,
        imageDir: QQFACE_IMG_DIR,
    };
    return qqfaceCache;
}

/** 读取随包 QQ 表情图片为 dataUrl（仅接受 img 目录下真实存在的纯文件名，防路径穿越） */
export function readQQFaceImage(file) {
    const name = typeof file === 'string' ? file.trim() : '';
    if (!name || name !== name.replace(/[\\/]/g, '') || name.includes('..') || !/\.png$/i.test(name)) {
        return '';
    }
    const full = join(QQFACE_IMG_DIR, name);
    if (!existsSync(full)) return '';
    try {
        return `data:image/png;base64,${readFileSync(full).toString('base64')}`;
    } catch {
        return '';
    }
}
