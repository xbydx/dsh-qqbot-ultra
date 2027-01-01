/**
 * 模组清单（mod.json）与 .zip 安全解析校验 — 纯本地、零外部网络、声明式白名单
 */
import { posix as pathPosix } from 'node:path';
import { unzipSync } from 'fflate';
import { PLUGIN_VERSION } from '../../shared/plugin-version.js';
import {
    ALLOWED_ROOT_DIRS, ALLOWED_ROOT_FILES, BLOCK_TYPES, CONTRIBUTION_KEYS, FORBIDDEN_EXTENSIONS,
    ICON_EXTENSIONS, ICON_SLOTS, MOD_ID_PATTERN, MOD_LIMITS, MOD_PERMISSIONS, PERMISSION_IDS,
    SEMVER_PATTERN, SETTING_KEY_PATTERN, SETTING_TYPES, TAB_ID_PATTERN, THEME_VAR_WHITELIST,
} from './constants.js';

export class ModError extends Error {
    constructor(code, message, details) {
        super(message);
        this.name = 'ModError';
        this.code = code;
        if (details !== undefined) this.details = details;
    }
}

function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function compareSemver(a, b) {
    const pa = String(a).replace(/^v/, '').split('-')[0].split('.').map((n) => Number.parseInt(n, 10) || 0);
    const pb = String(b).replace(/^v/, '').split('-')[0].split('.').map((n) => Number.parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i += 1) {
        const x = pa[i] ?? 0, y = pb[i] ?? 0;
        if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
}

function assertSafeRelativePath(rel, label = '文件路径') {
    if (typeof rel !== 'string' || !rel.trim()) throw new ModError('INVALID_PATH', `${label}不能为空`);
    if (rel.includes('\0') || rel.includes('\\')) throw new ModError('UNSAFE_PATH', `${label}包含非法字符或反斜杠：${rel}`);
    if (rel.startsWith('/') || /^[A-Za-z]:/.test(rel)) throw new ModError('UNSAFE_PATH', `${label}不允许使用绝对路径或盘符：${rel}`);
    const segments = rel.split('/');
    for (let i = 0; i < segments.length; i += 1) {
        const seg = segments[i];
        if (seg === '..' || seg === '.') throw new ModError('PATH_TRAVERSAL', `${label}禁止包含 .. 或 . 路径段：${rel}`);
        if (!seg && i !== segments.length - 1) throw new ModError('UNSAFE_PATH', `${label}包含空路径段：${rel}`);
    }
    const norm = pathPosix.normalize(rel);
    if (norm.startsWith('..') || norm.startsWith('/')) throw new ModError('PATH_TRAVERSAL', `${label}解析后越界：${rel}`);
    return norm;
}

export function extLower(name) {
    const base = String(name).split('/').pop() || '';
    const idx = base.lastIndexOf('.');
    return idx >= 0 ? base.slice(idx).toLowerCase() : '';
}

/** 检查单张图标内容安全性与格式（PNG/SVG/WebP；尺寸 16~1024 px；SVG 拒绝脚本与外链引用） */
export function inspectIconBuffer(relPath, buf) {
    const ext = extLower(relPath);
    if (!ICON_EXTENSIONS.includes(ext)) {
        throw new ModError('ICON_FORMAT', `图标仅支持 ${ICON_EXTENSIONS.join(' / ')} 格式：${relPath}`);
    }
    const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
    if (b.length === 0) throw new ModError('ICON_EMPTY', `图标文件为空：${relPath}`);
    if (b.length > MOD_LIMITS.maxIconBytes) throw new ModError('ICON_TOO_LARGE', `图标 ${relPath} 大小 ${(b.length / 1048576).toFixed(2)} MB，超过单图标 ${MOD_LIMITS.maxIconBytes / 1048576} MB 上限`);
    let width = null, height = null;
    if (ext === '.png') {
        const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
        if (b.length < 24 || !sig.every((v, i) => b[i] === v)) throw new ModError('ICON_CORRUPT', `PNG 文件头无效：${relPath}`);
        width = b.readUInt32BE(16);
        height = b.readUInt32BE(20);
        if (width < MOD_LIMITS.minIconDim || height < MOD_LIMITS.minIconDim || width > MOD_LIMITS.maxIconDim || height > MOD_LIMITS.maxIconDim) {
            throw new ModError('ICON_DIMENSION', `图标 ${relPath} 尺寸 ${width}×${height}px 超出允许范围 ${MOD_LIMITS.minIconDim}~${MOD_LIMITS.maxIconDim}px`);
        }
    } else if (ext === '.webp') {
        if (b.length < 16 || b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') {
            throw new ModError('ICON_CORRUPT', `WebP 文件头无效：${relPath}`);
        }
    } else if (ext === '.svg') {
        const text = b.toString('utf8');
        if (text.length < 30 || !/<svg\b[^>]*>/i.test(text)) throw new ModError('ICON_CORRUPT', `SVG 缺少有效 <svg> 根元素：${relPath}`);
        const dangers = [
            /<script\b/i, /<foreignObject\b/i, /<iframe\b/i, /\bon[a-z]+\s*=/i, /javascript:/i,
            /(?:xlink:)?href\s*=\s*["']\s*https?:/i, /<use\b[^>]*(?:xlink:)?href\s*=\s*["']\s*[^#]/i, /@import\s/i,
        ];
        if (dangers.some((re) => re.test(text))) {
            throw new ModError('SVG_UNSAFE', `SVG 图标包含脚本、事件属性、foreignObject 或外部资源引用（为安全起见仅允许纯矢量静态 SVG）：${relPath}`);
        }
    }
    return { ext, mime: ext === '.svg' ? 'image/svg+xml' : ext === '.webp' ? 'image/webp' : 'image/png', width, height, size: b.length };
}

export function iconBufferToDataUrl(relPath, buf) {
    const info = inspectIconBuffer(relPath, buf);
    const b = Buffer.from(buf);
    return `data:${info.mime};base64,${b.toString('base64')}`;
}

function requireString(v, field, minLen, maxLen) {
    if (typeof v !== 'string') throw new ModError('MANIFEST_FIELD', `mod.json 字段 ${field} 必须是字符串`);
    const t = v.trim();
    if (t.length < minLen || t.length > maxLen) throw new ModError('MANIFEST_FIELD', `mod.json 字段 ${field} 长度需在 ${minLen}~${maxLen} 之间`);
    return t;
}

/** 校验 contributes.settings 字段值是否合法，并规范化类型 */
export function validateSettingValue(field, value) {
    if (field.type === 'boolean') {
        if (typeof value !== 'boolean') throw new ModError('SETTING_TYPE', `配置项 ${field.key} 需要布尔值（开/关）`);
        return value;
    }
    if (field.type === 'number') {
        const n = typeof value === 'number' ? value : Number(value);
        if (!Number.isFinite(n)) throw new ModError('SETTING_TYPE', `配置项 ${field.key} 需要数字`);
        if (typeof field.min === 'number' && n < field.min) throw new ModError('SETTING_RANGE', `配置项 ${field.key} 不能小于 ${field.min}`);
        if (typeof field.max === 'number' && n > field.max) throw new ModError('SETTING_RANGE', `配置项 ${field.key} 不能大于 ${field.max}`);
        return n;
    }
    if (field.type === 'select') {
        const opts = (field.options || []).map((o) => o.value);
        if (!opts.includes(value)) throw new ModError('SETTING_ENUM', `配置项 ${field.key} 的值不在可选项中`);
        return value;
    }
    if (typeof value !== 'string') throw new ModError('SETTING_TYPE', `配置项 ${field.key} 需要文本`);
    if (value.length > 2000) throw new ModError('SETTING_TOO_LONG', `配置项 ${field.key} 文本过长（上限 2000 字）`);
    return value;
}

export function validateManifest(manifest, opts = {}) {
    const pluginVersion = opts.pluginVersion || PLUGIN_VERSION;
    if (!isPlainObject(manifest)) throw new ModError('MANIFEST_INVALID', 'mod.json 根节点必须是 JSON 对象');
    const allowedTop = new Set(['id', 'name', 'version', 'author', 'description', 'minPluginVersion', 'permissions', 'contributes', 'license', 'keywords', 'homepage']);
    for (const k of Object.keys(manifest)) {
        if (!allowedTop.has(k)) throw new ModError('MANIFEST_FIELD', `mod.json 包含未知字段：${k}`);
    }
    const id = requireString(manifest.id, 'id', 2, 64).trim();
    if (!MOD_ID_PATTERN.test(id)) throw new ModError('MANIFEST_ID', `模组 id 必须是小写 kebab-case（字母/数字/连字符，2~64 位且以字母或数字开头）：${manifest.id}`);
    const name = requireString(manifest.name, 'name', 1, 80);
    const version = requireString(manifest.version, 'version', 5, 40);
    if (!SEMVER_PATTERN.test(version)) throw new ModError('MANIFEST_VERSION', `version 必须是语义化版本号（如 1.0.0）：${version}`);
    const author = requireString(manifest.author, 'author', 1, 80);
    const description = requireString(manifest.description, 'description', 1, 500);
    const minPluginVersion = requireString(manifest.minPluginVersion, 'minPluginVersion', 5, 40);
    if (!SEMVER_PATTERN.test(minPluginVersion)) throw new ModError('MANIFEST_VERSION', `minPluginVersion 必须是语义化版本号：${minPluginVersion}`);
    if (compareSemver(minPluginVersion, pluginVersion) > 0) {
        throw new ModError('MIN_PLUGIN_VERSION', `模组「${name}」要求插件最低版本 v${minPluginVersion}，当前插件版本为 v${pluginVersion}，请先升级插件`);
    }

    if (!Array.isArray(manifest.permissions)) throw new ModError('MANIFEST_PERMISSIONS', 'permissions 必须是字符串数组（不申请任何权限时写空数组 []）');
    const permissions = [];
    for (const p of manifest.permissions) {
        if (typeof p !== 'string' || !PERMISSION_IDS.includes(p)) throw new ModError('PERMISSION_UNKNOWN', `mod.json 声明了未识别的权限：${String(p)}（合法权限见 PERMISSIONS.md）`);
        if (permissions.includes(p)) throw new ModError('PERMISSION_DUP', `permissions 中权限重复：${p}`);
        permissions.push(p);
    }

    const rawC = manifest.contributes;
    if (!isPlainObject(rawC)) throw new ModError('MANIFEST_CONTRIBUTES', 'contributes 必须是对象，声明模组扩展点');
    for (const k of Object.keys(rawC)) {
        if (!CONTRIBUTION_KEYS.includes(k)) throw new ModError('CONTRIBUTE_UNKNOWN', `contributes 包含不支持的扩展点：${k}（支持 icons/tabs/themes/settings/assets）`);
    }

    const contributes = { icons: {}, tabs: [], themes: [], settings: null, assets: [] };

    // icons
    if (rawC.icons !== undefined) {
        if (!isPlainObject(rawC.icons)) throw new ModError('CONTRIBUTE_ICONS', 'contributes.icons 必须是「槽位名: 图标路径」对象');
        for (const [slot, file] of Object.entries(rawC.icons)) {
            if (!Object.prototype.hasOwnProperty.call(ICON_SLOTS, slot)) {
                throw new ModError('ICON_SLOT_UNKNOWN', `未知图标槽位「${slot}」，可用槽位：${Object.keys(ICON_SLOTS).join('、')}`);
            }
            const rel = assertSafeRelativePath(file, `图标路径 ${slot}`);
            if (!rel.startsWith('icons/')) throw new ModError('CONTRIBUTE_ICONS', `图标槽位 ${slot} 的文件必须位于 icons/ 目录下：${rel}`);
            if (!ICON_EXTENSIONS.includes(extLower(rel))) throw new ModError('ICON_FORMAT', `图标 ${rel} 扩展名必须是 png / svg / webp`);
            contributes.icons[slot] = rel;
        }
    }

    // settings 先解析（tabs 的 setting 块引用它）
    if (rawC.settings !== undefined) {
        if (!isPlainObject(rawC.settings) || !Array.isArray(rawC.settings.fields)) throw new ModError('CONTRIBUTE_SETTINGS', 'contributes.settings 必须是 { fields: [...] } 结构');
        const seenKeys = new Set();
        const fields = rawC.settings.fields.map((f, i) => {
            if (!isPlainObject(f)) throw new ModError('CONTRIBUTE_SETTINGS', `settings.fields[${i}] 必须是对象`);
            if (typeof f.key !== 'string' || !SETTING_KEY_PATTERN.test(f.key)) throw new ModError('SETTING_KEY', `配置项 key 不合法（须以字母开头，字母/数字）：${String(f.key)}`);
            if (seenKeys.has(f.key)) throw new ModError('SETTING_DUP', `配置项 key 重复：${f.key}`);
            seenKeys.add(f.key);
            if (!SETTING_TYPES.includes(f.type)) throw new ModError('SETTING_TYPE', `配置项 ${f.key} 的 type 必须是 ${SETTING_TYPES.join('/')}`);
            const field = { key: f.key, label: requireString(f.label ?? f.key, `settings.${f.key}.label`, 1, 60), type: f.type };
            if (f.help !== undefined) field.help = requireString(f.help, `${f.key}.help`, 0, 200);
            if (f.type === 'number') {
                if (typeof f.min === 'number') field.min = f.min;
                if (typeof f.max === 'number') field.max = f.max;
            }
            if (f.type === 'select') {
                if (!Array.isArray(f.options) || f.options.length === 0) throw new ModError('CONTRIBUTE_SETTINGS', `下拉配置项 ${f.key} 必须提供非空 options`);
                field.options = f.options.map((o) => ({ value: requireString(o?.value, `${f.key}.option.value`, 1, 60), label: requireString(o?.label, `${f.key}.option.label`, 1, 60) }));
            }
            const def = f.default !== undefined ? f.default : fieldDefault(field);
            field.default = validateSettingValue(field, def);
            return field;
        });
        contributes.settings = { title: typeof rawC.settings.title === 'string' ? rawC.settings.title.slice(0, 60) : '模组配置', fields };
    }

    // tabs
    if (rawC.tabs !== undefined) {
        if (!Array.isArray(rawC.tabs)) throw new ModError('CONTRIBUTE_TABS', 'contributes.tabs 必须是数组');
        const seenTabIds = new Set();
        for (const t of rawC.tabs) {
            if (!isPlainObject(t) || typeof t.id !== 'string' || !TAB_ID_PATTERN.test(t.id)) throw new ModError('TAB_ID', `选项卡 id 不合法：${String(t?.id)}`);
            if (seenTabIds.has(t.id)) throw new ModError('TAB_DUP', `选项卡 id 重复：${t.id}`);
            seenTabIds.add(t.id);
            if (!Array.isArray(t.blocks) || t.blocks.length === 0 || t.blocks.length > 40) throw new ModError('TAB_BLOCKS', `选项卡 ${t.id} 的 blocks 需包含 1~40 个声明式内容块`);
            const blocks = t.blocks.map((b, idx) => validateBlock(b, `${t.id}.blocks[${idx}]`, contributes.settings));
            contributes.tabs.push({ id: t.id, title: requireString(t.title, `tab.title`, 1, 20), description: typeof t.description === 'string' ? t.description.slice(0, 200) : '', blocks });
        }
    }

    // themes
    if (rawC.themes !== undefined) {
        if (!Array.isArray(rawC.themes)) throw new ModError('CONTRIBUTE_THEMES', 'contributes.themes 必须是数组');
        const seenThemeIds = new Set();
        for (const th of rawC.themes) {
            if (!isPlainObject(th)) throw new ModError('CONTRIBUTE_THEMES', 'themes 元素必须是对象');
            const tid = requireString(th.id, 'theme.id', 2, 40);
            if (!TAB_ID_PATTERN.test(tid) || seenThemeIds.has(tid)) throw new ModError('THEME_ID', `主题 id 不合法或重复：${tid}`);
            seenThemeIds.add(tid);
            if (!isPlainObject(th.vars) || Object.keys(th.vars).length === 0) throw new ModError('THEME_VARS', `主题 ${tid} 至少需要声明一个 vars 颜色变量`);
            const vars = {};
            for (const [vk, vv] of Object.entries(th.vars)) {
                const spec = THEME_VAR_WHITELIST[vk];
                if (!spec) throw new ModError('THEME_VAR_FORBIDDEN', `主题变量 ${vk} 不在允许白名单内`);
                if (typeof vv !== 'string') throw new ModError('THEME_VAR_VALUE', `主题变量 ${vk} 必须是字符串颜色值`);
                const val = vv.trim();
                if (spec.format === 'hex' && !/^#[0-9a-fA-F]{6}$/.test(val)) throw new ModError('THEME_VAR_VALUE', `主题变量 ${vk} 需要 6 位十六进制颜色（如 #0B57D0）：${val}`);
                if (spec.format === 'rgb' && !/^\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}$/.test(val)) throw new ModError('THEME_VAR_VALUE', `主题变量 ${vk} 需要 R, G, B 格式（如 11, 87, 208）：${val}`);
                vars[vk] = val;
            }
            contributes.themes.push({ id: tid, name: requireString(th.name, 'theme.name', 1, 40), description: typeof th.description === 'string' ? th.description.slice(0, 120) : '', vars });
        }
    }

    // assets
    if (rawC.assets !== undefined) {
        if (!Array.isArray(rawC.assets)) throw new ModError('CONTRIBUTE_ASSETS', 'contributes.assets 必须是数组');
        for (const a of rawC.assets) {
            const p = typeof a === 'string' ? a : a?.path;
            const rel = assertSafeRelativePath(p, 'assets 路径');
            if (!rel.startsWith('assets/')) throw new ModError('CONTRIBUTE_ASSETS', `assets 声明的文件必须位于 assets/ 目录：${rel}`);
            const label = typeof a === 'object' && a !== null && typeof a.label === 'string' ? a.label.slice(0, 60) : rel.split('/').pop();
            contributes.assets.push({ path: rel, label });
        }
    }

    const nonEmptyCount = Object.values(contributes.icons).length + contributes.tabs.length + contributes.themes.length + (contributes.settings?.fields.length ? 1 : 0) + contributes.assets.length;
    if (nonEmptyCount === 0) throw new ModError('CONTRIBUTE_EMPTY', 'contributes 至少需要声明一个非空扩展点（icons / tabs / themes / settings / assets）');

    // 权限与扩展点绑定一致性
    const permSet = new Set(permissions);
    for (const [permId, def] of Object.entries(MOD_PERMISSIONS)) {
        if (!def.extensionPoint) continue;
        const ep = def.extensionPoint;
        const has = ep === 'icons' ? Object.keys(contributes.icons).length > 0
            : ep === 'tabs' ? contributes.tabs.length > 0
            : ep === 'themes' ? contributes.themes.length > 0
            : ep === 'settings' ? Boolean(contributes.settings?.fields.length)
            : ep === 'assets' ? contributes.assets.length > 0 : false;
        if (has && !permSet.has(permId)) {
            throw new ModError('PERMISSION_MISSING', `使用了扩展点 contributes.${ep}，必须在 permissions 中声明权限 ${permId}（见 PERMISSIONS.md 权限与扩展点对应表）`);
        }
    }

    const license = typeof manifest.license === 'string' ? manifest.license.slice(0, 40) : undefined;
    const homepage = typeof manifest.homepage === 'string' ? manifest.homepage.slice(0, 200) : undefined;
    if (homepage !== undefined && !/^https:\/\//i.test(homepage)) throw new ModError('MANIFEST_HOMEPAGE', 'homepage 仅允许 https:// 链接');
    // 仅保留实际非空的扩展点键，保证规范化结果二次 JSON 序列化后仍完全通过 mod.schema.json 与重新导入校验
    const cleanContrib = {};
    if (Object.keys(contributes.icons).length) cleanContrib.icons = contributes.icons;
    if (contributes.tabs.length) cleanContrib.tabs = contributes.tabs;
    if (contributes.themes.length) cleanContrib.themes = contributes.themes;
    if (contributes.settings) cleanContrib.settings = contributes.settings;
    if (contributes.assets.length) cleanContrib.assets = contributes.assets;
    const normalized = { id, name, version, author, description, minPluginVersion, permissions, contributes: cleanContrib };
    if (license) normalized.license = license;
    if (homepage) normalized.homepage = homepage;
    if (Array.isArray(manifest.keywords)) normalized.keywords = manifest.keywords.filter((k) => typeof k === 'string').slice(0, 10).map((k) => k.slice(0, 30));
    return normalized;
}

function pIdOf(permDef, declared) {
    for (const [id, def] of Object.entries(MOD_PERMISSIONS)) {
        if (def === permDef) return id;
    }
    return '';
}

function fieldDefault(field) {
    if (field.type === 'boolean') return true;
    if (field.type === 'number') return typeof field.min === 'number' ? field.min : 0;
    if (field.type === 'select') return field.options[0].value;
    return '';
}

function validateBlock(b, where, settingsSpec) {
    if (!isPlainObject(b) || !BLOCK_TYPES.includes(b.type)) throw new ModError('BLOCK_TYPE', `${where}.type 必须是 ${BLOCK_TYPES.join('/')}`);
    if (b.type === 'markdown' || b.type === 'text') return { type: b.type, content: requireString(b.content, `${where}.content`, 0, 8000) };
    if (b.type === 'notice') return { type: 'notice', text: requireString(b.text, `${where}.text`, 1, 1000) };
    if (b.type === 'kv') {
        if (!Array.isArray(b.items) || b.items.length === 0 || b.items.length > 30) throw new ModError('BLOCK_KV', `${where} kv 块 items 需为 1~30 项`);
        return { type: 'kv', items: b.items.map((it) => ({ label: requireString(it?.label, `${where}.label`, 1, 60), value: requireString(it?.value, `${where}.value`, 0, 300) })) };
    }
    if (b.type === 'link') {
        const url = requireString(b.url, `${where}.url`, 8, 500);
        if (!/^https:\/\//i.test(url)) throw new ModError('BLOCK_LINK_URL', `${where} 链接仅允许 https:// 地址`);
        return { type: 'link', label: requireString(b.label, `${where}.label`, 1, 60), url };
    }
    // setting 引用
    const key = requireString(b.key, `${where}.key`, 1, 40);
    if (!settingsSpec?.fields.some((f) => f.key === key)) throw new ModError('BLOCK_SETTING_REF', `${where} 引用的配置项 ${key} 未在 contributes.settings.fields 中声明`);
    return { type: 'setting', key };
}

/** 解析并严格校验模组 .zip；返回规范化清单与文件 Map（只含白名单内安全条目） */
export function parseModZip(input, opts = {}) {
    const pluginVersion = opts.pluginVersion || PLUGIN_VERSION;
    const zipBuf = Buffer.isBuffer(input) ? input : Buffer.from(input);
    if (zipBuf.length === 0) throw new ModError('ZIP_EMPTY', '压缩包为空');
    if (zipBuf.length > MOD_LIMITS.maxZipBytes) throw new ModError('ZIP_TOO_LARGE', `压缩包大小超过 ${MOD_LIMITS.maxZipBytes / 1048576} MB 上限`);

    let fileCount = 0;
    let declaredUncompressed = 0;
    let extracted;
    try {
        extracted = unzipSync(new Uint8Array(zipBuf), {
            filter: (f) => {
                const name = f.name;
                // 忽略 macOS 系统生成的垃圾目录项，但绝不解压它们
                if (name.endsWith('/')) return false;
                if (name.startsWith('__MACOSX/') || name.split('/').pop() === '.DS_Store') return false;
                assertSafeRelativePath(name, '压缩包条目');
                const unixMode = (Number(f.attrs || 0) >>> 16) & 0xffff;
                if ((unixMode & 0o170000) === 0o120000) throw new ModError('SYMLINK_FORBIDDEN', `压缩包禁止包含符号链接：${name}`);
                fileCount += 1;
                if (fileCount > MOD_LIMITS.maxFiles) throw new ModError('TOO_MANY_FILES', `压缩包内文件数超过 ${MOD_LIMITS.maxFiles} 个上限`);
                declaredUncompressed += Number(f.originalSize || 0);
                if (declaredUncompressed > MOD_LIMITS.maxUncompressedBytes) throw new ModError('ZIP_BOMB', `压缩包解压后总体积超过 ${MOD_LIMITS.maxUncompressedBytes / 1048576} MB 安全上限（疑似压缩炸弹）`);
                const ext = extLower(name);
                if (FORBIDDEN_EXTENSIONS.includes(ext)) throw new ModError('EXECUTABLE_FORBIDDEN', `模组包禁止包含脚本、可执行文件、HTML 或嵌套压缩包（${ext}）：${name}。本插件仅支持声明式模组`);
                const segs = name.split('/');
                if (segs.length === 1) {
                    if (!ALLOWED_ROOT_FILES.includes(name)) throw new ModError('INVALID_STRUCTURE', `根目录仅允许 ${ALLOWED_ROOT_FILES.join('、')}，不允许额外文件：${name}`);
                } else if (!ALLOWED_ROOT_DIRS.includes(segs[0])) {
                    throw new ModError('INVALID_STRUCTURE', `顶层目录仅允许 ${ALLOWED_ROOT_DIRS.join('/')}，不允许目录：${segs[0]}/`);
                }
                return true;
            },
        });
    } catch (err) {
        if (err instanceof ModError) throw err;
        throw new ModError('ZIP_CORRUPT', `压缩包无法解析或已损坏：${err?.message || String(err)}`);
    }

    const names = Object.keys(extracted);
    if (!names.includes('mod.json')) throw new ModError('MANIFEST_MISSING', '压缩包根目录缺少 mod.json（mod.json 必须放在 zip 第一层，不要多套一层文件夹）');
    const manifestBytes = extracted['mod.json'];
    if (manifestBytes.byteLength > MOD_LIMITS.maxManifestBytes) throw new ModError('MANIFEST_TOO_LARGE', 'mod.json 超过 256 KB 上限');

    let rawManifest;
    try {
        rawManifest = JSON.parse(Buffer.from(manifestBytes).toString('utf8'));
    } catch (e) {
        throw new ModError('MANIFEST_JSON', `mod.json 不是合法 JSON：${e.message}`);
    }
    const manifest = validateManifest(rawManifest, { pluginVersion });

    let actualTotal = 0;
    const files = new Map();
    for (const name of names) {
        const u8 = extracted[name];
        actualTotal += u8.byteLength;
        if (actualTotal > MOD_LIMITS.maxUncompressedBytes) throw new ModError('ZIP_BOMB', '解压后实际体积超出安全上限');
        const norm = assertSafeRelativePath(name, '条目');
        files.set(norm, Buffer.from(u8));
    }

    const warnings = [];
    const iconPreviews = {};
    for (const [slot, rel] of Object.entries(manifest.contributes.icons || {})) {
        const buf = files.get(rel);
        if (!buf) throw new ModError('ICON_MISSING', `contributes.icons 引用的图标文件不存在：${rel}`);
        const info = inspectIconBuffer(rel, buf);
        const slotSpec = ICON_SLOTS[slot];
        if (info.width && (info.width !== slotSpec.width || info.height !== slotSpec.height)) {
            warnings.push(`槽位「${slot}」推荐尺寸为 ${slotSpec.width}×${slotSpec.height}px，当前图标为 ${info.width}×${info.height}px（已按比例缩放显示）`);
        }
        iconPreviews[slot] = iconBufferToDataUrl(rel, buf);
    }
    for (const a of (manifest.contributes.assets || [])) {
        const buf = files.get(a.path);
        if (!buf) throw new ModError('ASSET_MISSING', `contributes.assets 引用的资源文件不存在：${a.path}`);
        if (buf.byteLength > MOD_LIMITS.maxAssetBytes) throw new ModError('ASSET_TOO_LARGE', `资源 ${a.path} 超过单文件 ${MOD_LIMITS.maxAssetBytes / 1048576} MB 上限`);
    }
    if (manifest.permissions.includes('storage.own')) {
        warnings.push('模组声明了 storage.own（模组独立存储空间）：将为模组建立隔离数据目录，不与其他模组或机器人数据共用');
    }

    return {
        manifest,
        files,
        iconPreviews,
        warnings,
        summary: { fileCount: names.length, uncompressedBytes: actualTotal, zipBytes: zipBuf.length },
    };
}
