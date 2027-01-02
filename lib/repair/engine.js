/**
 * 诊断与修复引擎（v0.17.0）。
 *
 * 纯模块：不直接依赖 DSH / QQ SDK，文件与命令探测均可注入，便于单元测试。
 * 每个检查项返回 { id, status: 'ok'|'warn'|'fail', detail, hint?, fix? }：
 *   - fix 是内置自动修复描述（applyFix 执行），供「修复」按钮在同一次流程里使用；
 *   - 无 fix 时表示只给建议（manual）。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, statSync, copyFileSync, unlinkSync, accessSync, constants as fsConstants } from 'node:fs';
import { join, dirname, resolve, basename, relative, extname, sep } from 'node:path';
import { homedir } from 'node:os';
import { execFile } from '../process/child-processes.js';
import { PLUGIN_HOME } from '../shared/dirs.js';
import { safeAppId, expandHomePath, getBotDataRoot } from '../shared/bot-storage.js';
import {
    MODE_IDS, PERMISSION_IDS, TIER_IDS, DEFAULT_PERMISSION_CONFIG, normalizePermissions,
} from '../security/permissions.js';
import { normalizeTone } from '../extras/tts/tone.js';
import { resolveFfmpegPath, resolveFfprobePath, probeTool, ffmpegInstallHint } from '../shared/runtime-tools.js';
import { fileURLToPath } from 'node:url';

export const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']);
const TTS_PROVIDERS = ['edge', 'doubao', 'mimo', 'bailian', 'gptsovits', 'openai'];
const VOICE_MODES = ['off', 'c2c', 'all'];
const GROUP_POLICY_MODES = ['normal', 'mention-only', 'random', 'primary'];
const TTS_FORMATS = ['mp3', 'silk'];
import { ALL_REPAIR_ITEMS } from './catalog.js';
const ALL_ITEM_IDS = ALL_REPAIR_ITEMS.map((it) => it.id);
const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const defaultExecProbe = (cmd, args, timeoutMs = 15000) => new Promise((resolveProbe) => {
    try {
        execFile(cmd, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (error, stdout, stderr) => {
            const out = `${stdout ?? ''}\n${stderr ?? ''}`.trim();
            resolveProbe({ ok: !error, code: error?.code ?? 0, output: out.slice(0, 2000), message: error?.message ?? '' });
        });
    } catch (error) {
        resolveProbe({ ok: false, code: -1, output: '', message: error?.message ?? String(error) });
    }
});

function safeJsonParse(file) {
    if (!existsSync(file)) return { exists: false, ok: true, value: null };
    try {
        return { exists: true, ok: true, value: JSON.parse(readFileSync(file, 'utf8')) };
    } catch (error) {
        return { exists: true, ok: false, error: String(error?.message ?? error) };
    }
}

function isWritableDir(dir) {
    try {
        mkdirSync(dir, { recursive: true });
        accessSync(dir, fsConstants.W_OK);
        const probe = join(dir, `.repair-probe-${process.pid}-${Date.now()}`);
        writeFileSync(probe, 'ok', 'utf8');
        try { unlinkSync(probe); } catch { /* ignore */ }
        return true;
    } catch { return false; }
}

function deepClone(value) {
    try { return JSON.parse(JSON.stringify(value)); } catch { return value; }
}

function deepMerge(target, patch) {
    if (!patch || typeof patch !== 'object') return target;
    for (const [key, value] of Object.entries(patch)) {
        if (value && typeof value === 'object' && !Array.isArray(value) && target[key] && typeof target[key] === 'object' && !Array.isArray(target[key])) {
            deepMerge(target[key], value);
        } else {
            target[key] = value;
        }
    }
    return target;
}

function strList(v) {
    return String(v ?? '').split(/[,，\n]+/).map((s) => s.trim()).filter(Boolean);
}

function toInt(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.round(n) : fallback;
}

function toNum(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

function clampInt(value, min, max, fallback) {
    const n = toInt(value, fallback);
    return Math.min(max, Math.max(min, n));
}

function clampNum(value, min, max, fallback) {
    const n = toNum(value, fallback);
    return Math.min(max, Math.max(min, n));
}

function timestampTag() {
    return new Date().toISOString().replace(/[:.]/g, '-');
}

function readJsonOrNull(file) {
    const r = safeJsonParse(file);
    return r.exists && r.ok && r.value && typeof r.value === 'object' ? r.value : null;
}

function writeJsonAtomic(file, value) {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmp, JSON.stringify(value, null, 1), 'utf8');
    renameSync(tmp, file);
}

function backupFile(file) {
    if (!existsSync(file)) return '';
    const bak = `${file}.bak-${timestampTag()}`;
    try { copyFileSync(file, bak); return bak; } catch { return ''; }
}

function walkFiles(dir, depth = 3, out = []) {
    if (!existsSync(dir) || depth < 0) return out;
    let entries = [];
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
    for (const entry of entries) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walkFiles(full, depth - 1, out);
        else if (entry.isFile()) out.push(full);
    }
    return out;
}

/** 解析当前机器人的数据路径（与运行时完全一致：<PLUGIN_HOME>/bots/<safeAppId>/<kind>）。 */
export function resolveRepairPaths(config, appId, home) {
    const id = safeAppId(appId ?? config?.appId);
    const extras = config?.extras ?? {};
    const configuredLocal = String(extras?.pro?.storage?.localDir ?? '').trim();
    const resolvedHome = home || (configuredLocal ? resolve(expandHomePath(configuredLocal, homedir())) : getBotDataRoot(appId ?? config?.appId));
    home = resolvedHome || PLUGIN_HOME;
    const botRoot = join(home, 'bots', id);
    const custom = (raw, fallback) => {
        const s = String(raw ?? '').trim();
        return s ? resolve(expandHomePath(s, homedir())) : fallback;
    };
    const dataDirs = {
        stickers: custom(extras?.sticker?.dir, join(botRoot, 'stickers')),
        memory: custom(extras?.memory?.dir, join(botRoot, 'memory')),
        reminders: custom(extras?.reminder?.dir, join(botRoot, 'reminders')),
        subscriptions: custom(extras?.subscriptions?.dir, join(botRoot, 'subscriptions')),
        tts: custom(extras?.tts?.outDir, join(botRoot, 'tts')),
        retry: join(botRoot, 'retry'),
        persona: join(botRoot, 'persona'),
        audit: join(botRoot, 'audit'),
        repair: join(botRoot, 'repair'),
    };
    return {
        home,
        appId: id,
        botRoot,
        exports: join(home, 'exports'),
        downloads: join(home, 'downloads'),
        dataDirs,
        stickerIndex: join(dataDirs.stickers, 'index.json'),
        memoryFile: join(dataDirs.memory, 'memory.json'),
        remindersFile: join(dataDirs.reminders, 'reminders.json'),
        subscriptionsFile: join(dataDirs.subscriptions, 'subscriptions.json'),
        retryFile: join(dataDirs.retry, 'queue.json'),
        personaFile: join(dataDirs.persona, 'personas.json'),
        voicePrefsFile: join(dataDirs.tts, 'voice-prefs.json'),
        auditFile: join(dataDirs.audit, 'audit.jsonl'),
        repairJournal: join(dataDirs.repair, 'journal.jsonl'),
    };
}

/** 创建诊断/修复上下文；RPC 与测试都通过它驱动 engine。 */
export function createRepairContext(options = {}) {
    const config = options.config ?? {};
    const appId = options.appId ?? config.appId ?? 'default';
    const home = options.home ?? resolveRepairPaths(config, appId).home;
    const paths = resolveRepairPaths(config, appId, options.home);
    return {
        config,
        appId,
        home,
        paths,
        logger: options.logger ?? console,
        execProbe: options.execProbe ?? defaultExecProbe,
        applyConfigPatch: options.applyConfigPatch ?? null,
        llm: options.llm ?? null,
        model: options.model ?? null,
        now: options.now ?? Date.now,
        // 外部依赖安装（pip）默认禁止：必须由设置页确认框显示说明并经用户确认后，由 RPC 显式打开
        allowPipInstall: options.allowPipInstall === true,
    };
}

// ─────────────────────────── 配置校验 ───────────────────────────

function buildConfigFix(config) {
    const extras = config?.extras ?? {};
    const reply = extras.reply ?? {};
    const tts = extras.tts ?? {};
    const gp = extras.groupPolicy ?? {};
    const sec = extras.security ?? {};
    const perm = extras.permissions;
    const issues = [];
    const patchExtras = {};
    const patch = {};

    // config.reply
    {
        const next = {};
        const splitMax = reply.splitMax ?? 3;
        if (!Number.isFinite(Number(splitMax)) || toInt(splitMax, 3) < 1 || toInt(splitMax, 5) > 5) next.splitMax = clampInt(splitMax, 1, 5, 3);
        const delay = reply.splitDelayMs ?? 600;
        if (!Number.isFinite(Number(delay)) || toInt(delay, 600) < 0 || toInt(delay, 600) > 10000) next.splitDelayMs = clampInt(delay, 150, 10000, 600);
        for (const key of ['split', 'quote', 'mention', 'pageLabel']) {
            if (reply[key] !== undefined && typeof reply[key] !== 'boolean') next[key] = Boolean(reply[key]);
        }
        if (Object.keys(next).length) { issues.push(`回复参数越界/类型错误：${Object.keys(next).join('、')}`); patchExtras.reply = { ...(patchExtras.reply ?? {}), ...next }; }
    }

    // config.autoVoice（实际字段：extras.tts.autoVoice = off|c2c|all，extras.tts.autoVoiceMaxChars = 10~300）
    {
        const nextTts = {};
        const mode = tts.autoVoice;
        if (mode !== undefined && !VOICE_MODES.includes(mode)) {
            nextTts.autoVoice = 'off';
            issues.push(`自动语音模式非法（${String(mode)}）→ off`);
        }
        const maxChars = tts.autoVoiceMaxChars ?? extras.autoVoiceMaxChars;
        if (maxChars !== undefined && (!Number.isFinite(Number(maxChars)) || toInt(maxChars, 60) < 10 || toInt(maxChars, 60) > 300)) {
            nextTts.autoVoiceMaxChars = clampInt(maxChars, 10, 300, 60);
            issues.push(`自动语音字数上限越界→ ${nextTts.autoVoiceMaxChars}`);
        }
        if (Object.keys(nextTts).length) patchExtras.tts = { ...(patchExtras.tts ?? {}), ...nextTts };
    }

    // config.tts
    {
        const next = {};
        if (tts.provider !== undefined && !TTS_PROVIDERS.includes(tts.provider)) { next.provider = 'edge'; issues.push(`默认语音引擎非法（${String(tts.provider)}）→ edge`); }
        if (tts.tone !== undefined && extras?.tts?.tone !== undefined && normalizeTone(tts.tone, '') === '') {
            next.tone = 'neutral';
            issues.push(`语气值非法（${String(tts.tone)}）→ neutral`);
        }
        if (tts.speed !== undefined) {
            const sp = toNum(tts.speed, NaN);
            if (!Number.isFinite(sp) || sp < 0.5 || sp > 2) { next.speed = clampNum(tts.speed, 0.5, 2, 1); issues.push(`语速越界（${String(tts.speed)}）→ ${next.speed}`); }
        }
        if (tts.format !== undefined && !TTS_FORMATS.includes(tts.format)) { next.format = 'mp3'; issues.push(`语音格式非法（${String(tts.format)}）→ mp3`); }
        if (tts.cacheEnabled !== undefined && typeof tts.cacheEnabled !== 'boolean') { next.cacheEnabled = Boolean(tts.cacheEnabled); issues.push('语音缓存开关类型异常'); }
        if (tts.splitLong !== undefined && typeof tts.splitLong !== 'boolean') { next.splitLong = Boolean(tts.splitLong); issues.push('长文本分段开关类型异常'); }
        if (tts.timeoutSec !== undefined) {
            const to = toInt(tts.timeoutSec, 0);
            if (to < 5 || to > 300) { next.timeoutSec = clampInt(tts.timeoutSec, 5, 300, 60); issues.push(`语音超时越界（${String(tts.timeoutSec)}）→ ${next.timeoutSec}`); }
        }
        if (Object.keys(next).length) patchExtras.tts = { ...(patchExtras.tts ?? {}), ...next };
    }

    // config.groupPolicy
    {
        const next = {};
        if (gp.mode !== undefined && !GROUP_POLICY_MODES.includes(gp.mode)) { next.mode = 'normal'; issues.push(`群策略模式非法（${String(gp.mode)}）→ normal`); }
        const prob = gp.chance;
        if (prob !== undefined) {
            const p = toNum(prob, NaN);
            if (!Number.isFinite(p) || p < 0 || p > 1) {
                next.chance = clampNum(prob, 0, 1, 0.2);
                issues.push(`群抢答概率越界→ ${next.chance}`);
            }
        }
        if (gp.cooldownSeconds !== undefined) {
            const cd = toInt(gp.cooldownSeconds, -1);
            if (cd < 0 || cd > 86400) { next.cooldownSeconds = clampInt(gp.cooldownSeconds, 0, 86400, 10); issues.push(`群冷却秒数越界→ ${next.cooldownSeconds}`); }
        }
        for (const key of ['enabled']) {
            if (gp[key] !== undefined && typeof gp[key] !== 'boolean') { next[key] = Boolean(gp[key]); issues.push(`群策略 ${key} 类型异常`); }
        }
        if (gp.mutedGroups !== undefined) {
            const rawStr = Array.isArray(gp.mutedGroups) ? gp.mutedGroups.join(',') : String(gp.mutedGroups ?? '');
            const rawTokens = rawStr.split(/[,，\n]+/).map((s) => s.trim()).filter(Boolean);
            const cleaned = [...new Set(rawTokens.filter((s) => /^-?\d+$/.test(s)))];
            if (cleaned.join(',') !== rawTokens.join(',') || Array.isArray(gp.mutedGroups)) {
                next.mutedGroups = cleaned.join(',');
                issues.push(`群策略禁言群列表含非法/重复值，已清理为 ${cleaned.length} 条`);
            }
        }
        if (Object.keys(next).length) patchExtras.groupPolicy = next;
    }

    // config.security
    {
        const next = {};
        if (sec.enabled !== undefined && typeof sec.enabled !== 'boolean') { next.enabled = Boolean(sec.enabled); issues.push('安全拦截开关类型异常'); }
        for (const key of ['auditLog', 'highRiskConfirm', 'blockedReply', 'approvalPrivateToSuperAdmin']) {
            if (sec[key] !== undefined && typeof sec[key] !== 'boolean') { next[key] = Boolean(sec[key]); issues.push(`安全项 ${key} 类型异常`); }
        }
        if (sec.maxPerMinute !== undefined) {
            const v = toInt(sec.maxPerMinute, -1);
            if (v < 0 || v > 600) { next.maxPerMinute = clampInt(sec.maxPerMinute, 0, 600, 20); issues.push(`每分钟上限越界→ ${next.maxPerMinute}`); }
        }
        if (sec.strangerCooldownSec !== undefined) {
            const v = toInt(sec.strangerCooldownSec, -1);
            if (v < 0 || v > 3600) { next.strangerCooldownSec = clampInt(sec.strangerCooldownSec, 0, 3600, 10); issues.push(`陌生人延迟越界→ ${next.strangerCooldownSec}`); }
        }
        for (const key of ['blacklist', 'blockedWords', 'confirmTools']) {
            if (sec[key] === undefined) continue;
            const rawStr = Array.isArray(sec[key]) ? sec[key].join(',') : String(sec[key] ?? '');
            const tokens = rawStr.split(/[,，\n]+/).map((s) => s.trim()).filter(Boolean);
            const cleaned = [...new Set(tokens)];
            const changed = cleaned.join(', ') !== rawStr.trim() || Array.isArray(sec[key]);
            if (changed) {
                next[key] = cleaned.join(', ');
                issues.push(`安全名单 ${key} 已去空/去重（${cleaned.length} 条）`);
            }
        }
        if (Object.keys(next).length) patchExtras.security = next;
    }

    // config.permissions
    if (perm !== undefined) {
        const normalized = normalizePermissions(perm);
        if (JSON.stringify(normalized) !== JSON.stringify(perm)) {
            // 额外检测是否存在未知权限项或非法模式
            const rawTiers = perm?.tiers && typeof perm.tiers === 'object' ? perm.tiers : {};
            const unknown = Object.values(rawTiers).flatMap((l) => (Array.isArray(l) ? l : [])).filter((id) => !PERMISSION_IDS.includes(id));
            const badMode = perm?.mode !== undefined && !MODE_IDS.includes(perm.mode);
            const missingTier = TIER_IDS.filter((t) => !Array.isArray(rawTiers[t]));
            const reasons = [];
            if (badMode) reasons.push(`模式非法（${String(perm?.mode)}）`);
            if (unknown.length) reasons.push(`未知权限项 ${unknown.length} 个`);
            if (missingTier.length) reasons.push(`缺失权限等级 ${missingTier.join('/')}`);
            if (!reasons.length) reasons.push('权限配置结构不规范');
            issues.push(`权限预设：${reasons.join('，')} → 已归一化`);
            patchExtras.permissions = normalized;
        }
    }

    // config.models
    {
        const fixPair = (keys, obj, label) => {
            const [pk, mk] = keys;
            if (!obj || typeof obj !== 'object') return;
            const p = String(obj[pk] ?? '').trim();
            const m = String(obj[mk] ?? '').trim();
            if (Boolean(p) !== Boolean(m)) {
                const cleared = { [pk]: '', [mk]: '' };
                if (label === 'vision') patch.vision = { ...(patch.vision ?? {}), ...cleared };
                if (label === 'stickerLabel') patchExtras.sticker = { ...(patchExtras.sticker ?? {}), ...cleared };
                if (label === 'repair') patchExtras.repair = { ...(patchExtras.repair ?? {}), ...cleared };
                issues.push(`${label} 模型只填了${p ? ' provider' : ' model'}，已清空成对配置`);
            }
        };
        fixPair(['provider', 'model'], config.vision, 'vision');
        fixPair(['labelProvider', 'labelModel'], extras.sticker, 'stickerLabel');
        fixPair(['provider', 'model'], extras.repair, 'repair');
    }

    // config.dirs
    {
        const dirKeys = [
            ['sticker', 'dir', extras.sticker?.dir],
            ['memory', 'dir', extras.memory?.dir],
            ['reminder', 'dir', extras.reminder?.dir],
            ['subscriptions', 'dir', extras.subscriptions?.dir],
            ['tts', 'outDir', extras.tts?.outDir],
        ];
        for (const [label, key, raw] of dirKeys) {
            if (raw === undefined || raw === null || String(raw).trim() === '') continue;
            const expanded = resolve(expandHomePath(String(raw).trim(), homedir()));
            let bad = false;
            let why = '';
            try {
                if (existsSync(expanded)) {
                    if (!statSync(expanded).isDirectory()) { bad = true; why = '路径指向文件而非目录'; }
                } else {
                    const parent = dirname(expanded);
                    // 找到最近的已存在祖先，确认可以创建
                    let cursor = parent;
                    while (cursor && !existsSync(cursor)) {
                        const up = dirname(cursor);
                        if (up === cursor) break;
                        cursor = up;
                    }
                    if (!existsSync(cursor) || !statSync(cursor).isDirectory()) { bad = true; why = '父级路径不存在'; }
                }
            } catch (error) { bad = true; why = String(error?.message ?? error); }
            if (bad) {
                issues.push(`${label} 目录配置无效（${String(raw)}）：${why} → 恢复默认目录`);
                patchExtras[label] = { ...(patchExtras[label] ?? {}), [key]: '' };
            }
        }
    }

    if (Object.keys(patchExtras).length) patch.extras = patchExtras;
    return { issues, patch };
}

// ─────────────────────────── 各类检查 ───────────────────────────

function jsonFileCheck(ctx, file, resetValue, label, validate) {
    const parsed = safeJsonParse(file);
    if (!parsed.exists) return { status: 'ok', detail: `${label} 尚未生成，首次使用时自动创建` };
    if (!parsed.ok) {
        return {
            status: 'fail',
            detail: `${label} JSON 解析失败：${parsed.error}`,
            hint: '可点击修复：自动备份损坏文件为 .bak-时间戳 并重置为空结构',
            fix: { type: 'jsonReset', file, reset: resetValue, label },
        };
    }
    if (validate) {
        const verdict = validate(parsed.value);
        if (verdict !== true) {
            return {
                status: 'fail',
                detail: `${label} 结构异常：${verdict}`,
                hint: '可点击修复：自动备份并重置为空结构',
                fix: { type: 'jsonReset', file, reset: resetValue, label },
            };
        }
    }
    return { status: 'ok', detail: `${label} 正常（${Math.round(statSync(file).size / 1024 * 10) / 10} KB）` };
}

function stickerFileResolve(dir, item) {
    if (!item || typeof item !== 'object') return '';
    const candidates = [];
    if (item.file) {
        const f = String(item.file);
        candidates.push(join(dir, f));
        if (item.folder) candidates.push(join(dir, String(item.folder), basename(f)));
        candidates.push(join(dir, basename(f)));
    }
    for (const c of candidates) {
        if (existsSync(c)) return resolve(c);
    }
    return '';
}

function normalizeStickerIndex(value) {
    if (!value || typeof value !== 'object' || !Array.isArray(value.items)) return null;
    return value;
}

function scanStickerImages(dir) {
    const images = [];
    for (const full of walkFiles(dir, 2)) {
        const rel = relative(dir, full).split(sep).join('/');
        if (rel === 'index.json' || rel.endsWith('.bak') || baseAt(rel).startsWith('.repair-')) continue;
        if (rel.includes('/.')) continue;
        const ext = extname(full).toLowerCase();
        if (IMAGE_EXTS.has(ext)) images.push(rel);
    }
    return images;
}
function baseAt(rel) { return rel.split('/').pop() ?? rel; }

function nextStickerId(items) {
    let max = 0;
    for (const it of items) {
        const m = /^s?(\d+)$/.exec(String(it?.id ?? ''));
        if (m) max = Math.max(max, Number(m[1]));
    }
    return max + 1;
}

async function diagnoseItem(id, ctx) {
    const { config, paths, execProbe } = ctx;
    const extras = config?.extras ?? {};
    const pythonBin = String(extras?.sticker?.pythonBin ?? '').trim() || 'python';

    switch (id) {
        // ── 环境 ──
        case 'env.node': {
            const major = Number(process.versions.node.split('.')[0]);
            return major >= 20
                ? { status: 'ok', detail: `Node ${process.version}（要求 >= 20）` }
                : { status: 'fail', detail: `Node ${process.version} 过低，要求 >= 20`, hint: '升级 Node.js 到 20 或更高版本' };
        }
        case 'env.python': {
            const probe = await execProbe(pythonBin, ['--version']);
            if (probe.ok) return { status: 'ok', detail: `发现 Python：${probe.output.split('\n')[0] || 'OK'}（仅中国移动云盘需要；其他能力已内置）` };
            return { status: 'warn', detail: `未检测到 Python（${probe.message || probe.output || '未找到命令'}）`, hint: '仅中国移动云盘需要 Python 3.10+，其余功能已全部内置不受影响；需要移动云盘时在设置页「运行环境与依赖 → Python」查看中文安装步骤' };
        }
        case 'env.pillow': {
            const need = ['jimp', 'webp-wasm', 'gifenc'];
            const missing = need.filter((m) => !existsSync(join(PLUGIN_ROOT, 'node_modules', ...m.split('/'))));
            if (!missing.length) return { status: 'ok', detail: '已内置 jimp / webp-wasm / gifenc（无需 Pillow）' };
            return { status: 'fail', detail: `内置图片处理库缺失：${missing.join('、')}`, hint: '请重新安装插件（npm install）恢复内置依赖，无需安装 Python Pillow' };
        }
        case 'env.ffmpeg': {
            const ffShared = String(extras?.decoder?.ffmpegPath || extras?.tts?.ffmpegPath || extras?.video?.ffmpegPath || extras?.asr?.ffmpegPath || extras?.mediaInsight?.ffmpegPath || '').trim();
            const bin = resolveFfmpegPath(ffShared);
            const fpBin = resolveFfprobePath(String(extras?.mediaInsight?.ffprobePath ?? extras?.decoder?.ffprobePath ?? '').trim(), ffShared);
            const probe = bin ? probeTool(bin, ['-version']) : { ok: false, out: '', err: '未找到 ffmpeg' };
            const fpp = fpBin ? probeTool(fpBin, ['-version']) : { ok: false, out: '', err: '未找到 ffprobe' };
            if (probe.ok && fpp.ok) return { status: 'ok', detail: `外部安装的 ffmpeg / ffprobe 可用：${bin}（${probe.out.split('\n')[0]?.slice(0, 70) || ''}）` };
            return { status: 'fail', detail: `未检测到外部安装的 FFmpeg / FFprobe（ffmpeg：${bin || '缺失'}；ffprobe：${fpBin || '缺失'}）`, hint: '请在本机安装 FFmpeg（含 ffprobe）并加入 PATH：' + ffmpegInstallHint() + '。或在「格式转换与解码 → 自定义 ffmpeg 路径（全局统一）」填写完整路径后重试' };
        }
        case 'env.edge_tts': {
            const ok = existsSync(join(PLUGIN_ROOT, 'node_modules', 'msedge-tts', 'package.json'));
            if (ok) return { status: 'ok', detail: '已内置 msedge-tts（纯 JS，无需 edge-tts 命令或 Python）' };
            return { status: 'warn', detail: '内置 msedge-tts 缺失', hint: '请重新安装插件恢复内置依赖（npm install），无需 pip install edge-tts' };
        }
        case 'env.storage': {
            const bad = [];
            const targets = [ctx.home, join(ctx.home, 'bots'), dirname(ctx.paths.botRoot), ctx.paths.exports];
            for (const dir of targets) {
                if (dir && !isWritableDir(dir)) bad.push(dir);
            }
            if (!bad.length) return { status: 'ok', detail: `插件数据目录可写：${ctx.home}` };
            return { status: 'fail', detail: `目录不可写：${bad.join('、')}`, hint: '可点击修复尝试创建目录；若仍失败请检查磁盘权限', fix: { type: 'dirs', dirs: targets } };
        }

        // ── 配置 ──
        case 'config.credentials': {
            const appId = String(config?.appId ?? '').trim();
            const secret = String(config?.appSecret ?? '').trim();
            if (!appId || !secret) return { status: 'fail', detail: `凭据不完整：${!appId ? '缺少 appId' : '缺少 appSecret'}`, hint: '请在机器人账号配置里填写 QQ 开放平台 appId / appSecret（无法自动生成）' };
            const placeholders = ['your_app_secret', 'xxx', 'todo', '<appsecret>', 'appsecret'];
            if (placeholders.includes(secret.toLowerCase())) return { status: 'fail', detail: 'appSecret 疑似占位文本', hint: '请替换为 QQ 开放平台后台的真实 AppSecret' };
            return { status: 'ok', detail: `凭据已配置（appId=${appId}，appSecret 已隐藏）` };
        }
        case 'config.reply':
        case 'config.autoVoice':
        case 'config.tts':
        case 'config.groupPolicy':
        case 'config.security':
        case 'config.permissions':
        case 'config.models':
        case 'config.dirs': {
            const { issues, patch } = buildConfigFix(config);
            const prefix = {
                'config.reply': '回复参数',
                'config.autoVoice': '自动语音',
                'config.tts': '语音合成配置',
                'config.groupPolicy': '群发言策略',
                'config.security': '安全防刷配置',
                'config.permissions': '权限预设',
                'config.models': '模型成对配置',
                'config.dirs': '自定义目录配置',
            }[id];
            const mine = issues.filter((line) => {
                if (id === 'config.reply') return line.startsWith('回复参数');
                if (id === 'config.autoVoice') return line.startsWith('自动语音');
                if (id === 'config.tts') return line.startsWith('默认语音') || line.startsWith('语气值') || line.startsWith('语速') || line.startsWith('语音格式') || line.startsWith('语音缓存') || line.startsWith('长文本分段') || line.startsWith('语音超时');
                if (id === 'config.groupPolicy') return line.startsWith('群策略') || line.startsWith('群抢答') || line.startsWith('群冷却');
                if (id === 'config.security') return /安全|每分钟上限|陌生人|黑名单|敏感词|高危确认/.test(line);
                if (id === 'config.permissions') return line.startsWith('权限预设');
                if (id === 'config.models') return line.includes('模型只填了');
                if (id === 'config.dirs') return line.includes('目录配置无效');
                return false;
            });
            if (!mine.length) return { status: 'ok', detail: `${prefix}正常` };
            return {
                status: 'fail',
                detail: `${prefix}存在问题：${mine.join('；')}`,
                hint: '可点击修复：自动按合法范围/结构归一化并写回配置',
                fix: { type: 'config', patch, issues: mine },
            };
        }

        // ── 数据文件 ──
        case 'data.dirs': {
            const dirs = Object.entries(paths.dataDirs);
            const missing = dirs.filter(([, dir]) => !existsSync(dir)).map(([kind]) => kind);
            const unwritable = dirs.filter(([, dir]) => existsSync(dir) && !isWritableDir(dir)).map(([kind]) => kind);
            if (!missing.length && !unwritable.length) return { status: 'ok', detail: `${dirs.length} 个模块数据目录全部存在且可写` };
            return {
                status: unwritable.length ? 'fail' : 'warn',
                detail: `${missing.length ? `缺失目录：${missing.join('、')}` : ''}${missing.length && unwritable.length ? '；' : ''}${unwritable.length ? `不可写：${unwritable.join('、')}` : ''}`,
                hint: '可点击修复：自动创建缺失目录并校验可写权限',
                fix: { type: 'dirs', dirs: dirs.map(([, d]) => d) },
            };
        }
        case 'data.stickerIndex': return jsonFileCheck(ctx, paths.stickerIndex, { version: 1, items: [] }, '表情包索引 index.json', (v) => normalizeStickerIndex(v) ? true : '缺少 items 数组');
        case 'data.memory': return jsonFileCheck(ctx, paths.memoryFile, { version: 1, items: [] }, '记忆 memory.json', (v) => Array.isArray(v?.items) ? true : '缺少 items 数组');
        case 'data.reminders': return jsonFileCheck(ctx, paths.remindersFile, { version: 1, items: [] }, '提醒 reminders.json', (v) => Array.isArray(v?.items) ? true : '缺少 items 数组');
        case 'data.subscriptions': return jsonFileCheck(ctx, paths.subscriptionsFile, { version: 1, items: [] }, '订阅 subscriptions.json', (v) => Array.isArray(v?.items) ? true : '缺少 items 数组');
        case 'data.retry': return jsonFileCheck(ctx, paths.retryFile, { version: 1, items: [] }, '重试队列 queue.json', (v) => Array.isArray(v?.items) ? true : '缺少 items 数组');
        case 'data.persona': return jsonFileCheck(ctx, paths.personaFile, { version: 1, profiles: {} }, '人设 personas.json', (v) => v && typeof v.profiles === 'object' && !Array.isArray(v.profiles) ? true : '缺少 profiles 对象');
        case 'data.voicePrefs': return jsonFileCheck(ctx, paths.voicePrefsFile, { version: 1, profiles: {} }, '语音偏好 voice-prefs.json', (v) => v && typeof v.profiles === 'object' && !Array.isArray(v.profiles) ? true : '缺少 profiles 对象');
        case 'data.tmpFiles': {
            const now = ctx.now();
            const roots = [...new Set([...Object.values(paths.dataDirs), paths.downloads])];
            const stale = [];
            for (const root of roots) {
                for (const file of walkFiles(root, 3)) {
                    if (!/\.tmp$/i.test(file)) continue;
                    try {
                        if (now - statSync(file).mtimeMs > 24 * 3600 * 1000) stale.push(file);
                    } catch { /* ignore */ }
                }
            }
            if (!stale.length) return { status: 'ok', detail: '没有发现超过 24 小时的残留 .tmp 临时文件' };
            const listed = stale.slice(0, 8).map((f) => relative(ctx.home, f)).join('、');
            return {
                status: 'warn',
                detail: `发现 ${stale.length} 个残留临时文件：${listed}${stale.length > 8 ? ' 等' : ''}`,
                hint: '可点击修复：直接删除超过 24 小时的 .tmp 残留文件',
                fix: { type: 'removeFiles', files: stale },
            };
        }

        // ── 表情包 ──
        case 'sticker.missingFiles': {
            const parsed = safeJsonParse(paths.stickerIndex);
            if (!parsed.exists || !parsed.ok || !Array.isArray(parsed.value?.items)) return { status: 'ok', detail: '表情包索引尚未建立或为空，无可检查项' };
            const missing = [];
            const moved = [];
            for (const item of parsed.value.items) {
                if (!item || typeof item !== 'object') continue;
                const file = String(item.file ?? '');
                if (!file) { missing.push(item); continue; }
                const at = join(paths.dataDirs.stickers, file);
                if (existsSync(at)) continue;
                const found = stickerFileResolve(paths.dataDirs.stickers, item);
                if (found) moved.push({ id: item.id, from: file, to: relative(paths.dataDirs.stickers, found).split(sep).join('/') });
                else missing.push(item);
            }
            if (!missing.length && !moved.length) return { status: 'ok', detail: `索引 ${parsed.value.items.length} 条记录指向的文件全部存在` };
            const parts = [];
            if (missing.length) parts.push(`缺失文件 ${missing.length} 条`);
            if (moved.length) parts.push(`路径需校正 ${moved.length} 条`);
            return {
                status: 'warn',
                detail: `索引与文件不一致：${parts.join('，')}`,
                hint: '可点击修复：校正可找到的路径、清理确实缺失文件的条目',
                fix: { type: 'stickerIndex', action: 'pruneAndFixPaths', missingIds: missing.map((m) => String(m.id ?? '')), moved },
            };
        }
        case 'sticker.orphanFiles': {
            const dir = paths.dataDirs.stickers;
            if (!existsSync(dir)) return { status: 'ok', detail: '表情包目录尚未创建' };
            const parsed = safeJsonParse(paths.stickerIndex);
            const index = parsed.exists && parsed.ok && Array.isArray(parsed.value?.items) ? parsed.value : { version: 1, items: [] };
            const known = new Set();
            for (const item of index.items) {
                const found = stickerFileResolve(dir, item);
                if (found) known.add(resolve(found));
            }
            const images = scanStickerImages(dir);
            const orphans = images.filter((rel) => !known.has(resolve(join(dir, rel))));
            if (!orphans.length) return { status: 'ok', detail: `表情包目录 ${images.length} 张图片全部已登记` };
            return {
                status: 'warn',
                detail: `发现 ${orphans.length} 张未入库图片：${orphans.slice(0, 8).join('、')}${orphans.length > 8 ? ' 等' : ''}`,
                hint: '可点击修复：把未入库图片补登记进索引（保持原文件位置，不覆盖已有标签）',
                fix: { type: 'stickerIndex', action: 'addOrphans', orphans },
            };
        }
        case 'sticker.duplicateEntries': {
            const parsed = safeJsonParse(paths.stickerIndex);
            if (!parsed.exists || !parsed.ok || !Array.isArray(parsed.value?.items)) return { status: 'ok', detail: '表情包索引为空，无重复条目' };
            const seenIds = new Set();
            const seenFiles = new Set();
            const dupes = [];
            for (const item of parsed.value.items) {
                const id = String(item?.id ?? '');
                const file = item?.file ? resolve(join(paths.dataDirs.stickers, String(item.file))) : '';
                if ((id && seenIds.has(id)) || (file && seenFiles.has(file))) dupes.push(`${id || '?'}(${item?.file ?? '?'})`);
                if (id) seenIds.add(id);
                if (file) seenFiles.add(file);
            }
            if (!dupes.length) return { status: 'ok', detail: `索引 ${parsed.value.items.length} 条记录无重复 id 或重复文件` };
            return {
                status: 'warn',
                detail: `发现 ${dupes.length} 条重复条目：${dupes.slice(0, 8).join('、')}${dupes.length > 8 ? ' 等' : ''}`,
                hint: '可点击修复：保留每组第一条，移除重复条目',
                fix: { type: 'stickerIndex', action: 'dedupe' },
            };
        }
        case 'sticker.library': {
            const dir = paths.dataDirs.stickers;
            const parsed = safeJsonParse(paths.stickerIndex);
            const items = parsed.exists && parsed.ok && Array.isArray(parsed.value?.items) ? parsed.value.items : [];
            if (!items.length) return { status: 'ok', detail: '表情包库为空（可在聊天中上传或使用 QFace）' };
            const labeled = items.filter((it) => String(it?.name ?? '').trim() && it.name !== '未命名表情包').length;
            const folders = new Set(items.map((it) => String(it?.folder ?? '')).filter(Boolean));
            let bytes = 0;
            for (const f of walkFiles(dir, 2)) { try { bytes += statSync(f).size; } catch { /* ignore */ } }
            return {
                status: 'ok',
                detail: `共 ${items.length} 个表情包（${(bytes / 1024 / 1024).toFixed(2)} MB），已命名/打标 ${labeled} 个（${Math.round(labeled / items.length * 100)}%），标签文件夹 ${folders.size} 个`,
            };
        }

        // ── 运行状态 ──
        case 'runtime.retryBacklog': {
            const parsed = safeJsonParse(paths.retryFile);
            if (!parsed.exists) return { status: 'ok', detail: '重试队列尚未生成（无发送失败积压）' };
            if (!parsed.ok || !Array.isArray(parsed.value?.items)) return { status: 'fail', detail: '重试队列文件损坏', hint: '可点击修复：备份并重置为空队列', fix: { type: 'jsonReset', file: paths.retryFile, reset: { version: 1, items: [] }, label: '重试队列' } };
            const now = ctx.now();
            const items = parsed.value.items;
            const invalid = items.filter((it) => !it || typeof it !== 'object' || !it.id || !it.payload || !Number.isFinite(it.nextAt));
            const zombies = items.filter((it) => it && typeof it === 'object' && !invalid.includes(it) && (
                (Number(it.attempts ?? 0) >= Number(it.maxAttempts ?? 3))
                || (Number.isFinite(it.createdAt) && now - it.createdAt > 7 * 24 * 3600 * 1000)
                || (Number.isFinite(it.nextAt) && it.nextAt < now - 7 * 24 * 3600 * 1000)
            ));
            if (!invalid.length && !zombies.length) return { status: 'ok', detail: `重试队列待处理 ${items.length - invalid.length} 条，无积压/非法条目` };
            return {
                status: 'warn',
                detail: `重试队列异常：非法条目 ${invalid.length} 条，达到上限或超过 7 天的僵尸任务 ${zombies.length} 条`,
                hint: '可点击修复：移除非法条目与僵尸任务，保留仍可重试的消息',
                fix: { type: 'retryPrune' },
            };
        }
        case 'runtime.subscriptionErrors': {
            const parsed = safeJsonParse(paths.subscriptionsFile);
            if (!parsed.exists || !parsed.ok || !Array.isArray(parsed.value?.items)) return { status: 'ok', detail: '没有订阅任务或订阅文件为空' };
            const failed = parsed.value.items.filter((it) => it && it.lastError);
            if (!failed.length) return { status: 'ok', detail: `订阅任务 ${parsed.value.items.length} 个，全部正常` };
            return {
                status: 'warn',
                detail: `${failed.length} 个订阅任务存在推送失败记录：${failed.slice(0, 5).map((it) => `${it.id ?? '?'}(${String(it.lastError).slice(0, 40)})`).join('、')}`,
                hint: '可点击修复：清除 lastError 并将下次运行时间重排到 1 分钟后（不删除订阅）',
                fix: { type: 'subscriptionRecover' },
            };
        }
        case 'runtime.reminderErrors': {
            const parsed = safeJsonParse(paths.remindersFile);
            if (!parsed.exists || !parsed.ok || !Array.isArray(parsed.value?.items)) return { status: 'ok', detail: '没有提醒任务或提醒文件为空' };
            const bad = parsed.value.items.filter((it) => !(it && typeof it.id === 'string' && it.target && typeof it.text === 'string' && Number.isFinite(it.dueAt)));
            if (!bad.length) return { status: 'ok', detail: `提醒任务 ${parsed.value.items.length} 条全部合法` };
            return {
                status: 'warn',
                detail: `提醒文件含 ${bad.length} 条非法条目（缺少 id/目标/文本/到期时间）`,
                hint: '可点击修复：清理非法条目，保留合法提醒',
                fix: { type: 'reminderPrune' },
            };
        }
        case 'runtime.auditLog': {
            const checks = [];
            for (const file of [paths.auditFile, paths.repairJournal]) {
                const dir = dirname(file);
                if (!isWritableDir(dir)) { checks.push(`${basename(file)} 目录不可写`); continue; }
                if (existsSync(file)) {
                    try {
                        const size = statSync(file).size;
                        if (size > 5 * 1024 * 1024) checks.push(`${basename(file)} ${(size / 1024 / 1024).toFixed(1)} MB 偏大，建议归档`);
                    } catch (error) { checks.push(`${basename(file)} 无法读取：${error.message}`); }
                }
            }
            return checks.length
                ? { status: 'warn', detail: checks.join('；'), hint: '日志文件过大可手动归档或删除历史日志（不影响配置）' }
                : { status: 'ok', detail: '审计日志与修复日志目录可写，体积正常' };
        }
        case 'runtime.exportsDir': {
            const dir = paths.exports;
            if (isWritableDir(dir)) return { status: 'ok', detail: `诊断报告导出目录可写：${dir}` };
            return { status: 'fail', detail: `导出目录不可写：${dir}`, hint: '可点击修复尝试创建；仍失败请检查磁盘权限', fix: { type: 'dirs', dirs: [dir] } };
        }
        default:
            return { status: 'fail', detail: `未知检查项：${id}`, hint: '请更新插件或刷新设置页重试' };
    }
}

// ─────────────────────────── 修复动作 ───────────────────────────

async function applyFix(fix, ctx) {
    if (!fix || typeof fix !== 'object') return { ok: false, detail: '该检查项没有内置自动修复，请按建议手动处理' };
    const { paths, config } = ctx;
    switch (fix.type) {
        case 'config': {
            if (!ctx.applyConfigPatch) return { ok: false, detail: '当前环境无法写入配置（缺少配置写入通道）' };
            const patch = fix.patch ?? {};
            if (!Object.keys(patch).length) return { ok: false, detail: '没有需要写入的配置修正' };
            await ctx.applyConfigPatch(patch);
            deepMerge(config, patch);
            return { ok: true, detail: `已自动修正并写回配置：${(fix.issues ?? []).join('；') || '配置已归一化'}` };
        }
        case 'dirs': {
            const failed = [];
            for (const dir of fix.dirs ?? []) {
                try { mkdirSync(dir, { recursive: true }); if (!isWritableDir(dir)) failed.push(dir); } catch { failed.push(dir); }
            }
            return failed.length
                ? { ok: false, detail: `目录创建/校验失败：${failed.join('、')}` }
                : { ok: true, detail: `已创建并验证 ${fix.dirs.length} 个目录可写` };
        }
        case 'jsonReset': {
            const bak = backupFile(fix.file);
            writeJsonAtomic(fix.file, fix.reset);
            return { ok: true, detail: `已重置 ${fix.label ?? basename(fix.file)}${bak ? `（损坏文件已备份为 ${relative(paths.home, bak)}）` : ''}` };
        }
        case 'pip': {
            if (ctx.allowPipInstall !== true) {
                return { ok: false, manual: true, requiresConfirm: true, detail: `安装外部依赖 ${fix.pkg} 需要用户先确认：请在设置页确认框阅读「装什么 / 为什么装 / 影响范围」并点击确认后再执行` };
            }
            const probe = await ctx.execProbe(fix.python || 'python', ['-m', 'pip', 'install', '--user', fix.pkg], 180000);
            if (probe.ok) return { ok: true, detail: `已执行 pip install --user ${fix.pkg}：${probe.output.split('\n').slice(-3).join(' ').slice(0, 240)}` };
            return { ok: false, detail: `pip 安装 ${fix.pkg} 失败：${probe.output || probe.message || '未知错误'}` };
        }
        case 'removeFiles': {
            let removed = 0;
            for (const file of fix.files ?? []) {
                try { unlinkSync(file); removed += 1; } catch { /* ignore */ }
            }
            return { ok: removed > 0, detail: `已清理 ${removed}/${fix.files.length} 个残留 .tmp 文件` };
        }
        case 'stickerIndex': return applyStickerFix(fix, ctx);
        case 'retryPrune': return applyRetryPrune(ctx);
        case 'subscriptionRecover': return applySubscriptionRecover(ctx);
        case 'reminderPrune': return applyReminderPrune(ctx);
        default:
            return { ok: false, detail: `未知修复动作：${fix.type}` };
    }
}

function applyStickerFix(fix, ctx) {
    const dir = ctx.paths.dataDirs.stickers;
    const now = ctx.now();
    const parsed = safeJsonParse(ctx.paths.stickerIndex);
    const current = parsed.exists && parsed.ok && Array.isArray(parsed.value?.items) ? parsed.value : { version: 1, items: [] };
    let items = deepClone(current.items);
    const before = items.length;
    let note = '';

    if (fix.action === 'pruneAndFixPaths') {
        const missingIds = new Set((fix.missingIds ?? []).filter((x) => x !== ''));
        const missingByObject = [];
        const kept = [];
        for (const item of items) {
            if (!item || typeof item !== 'object') continue;
            if (item.file && existsSync(join(dir, String(item.file)))) { kept.push(item); continue; }
            const found = stickerFileResolve(dir, item);
            if (found) {
                item.file = relative(dir, found).split(sep).join('/');
                kept.push(item);
            } else {
                missingByObject.push(item);
            }
        }
        // 如果 missingIds 与对象匹配失败，仅删除可明确判定的缺失对象
        const filtered = kept.filter((it) => !missingIds.has(String(it.id ?? '')));
        items = filtered;
        note = `校正路径 ${(fix.moved ?? []).length} 条，清理缺失文件条目 ${before - items.length} 条`;
    } else if (fix.action === 'dedupe') {
        const seenIds = new Set();
        const seenFiles = new Set();
        const kept = [];
        for (const item of items) {
            if (!item || typeof item !== 'object') continue;
            const id = String(item.id ?? '');
            const file = item.file ? resolve(join(dir, String(item.file))) : '';
            if ((id && seenIds.has(id)) || (file && seenFiles.has(file))) continue;
            if (id) seenIds.add(id);
            if (file) seenFiles.add(file);
            kept.push(item);
        }
        items = kept;
        note = `移除重复条目 ${before - items.length} 条`;
    } else if (fix.action === 'addOrphans') {
        let nextId = nextStickerId(items);
        let added = 0;
        for (const rel of fix.orphans ?? []) {
            const full = join(dir, rel);
            if (!existsSync(full)) continue;
            const ext = extname(full).toLowerCase();
            const folder = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
            const name = basename(rel, extname(rel));
            items.push({
                id: String(nextId++),
                file: rel,
                folder,
                ext,
                kind: ext === '.gif' ? 'gif' : 'image',
                bytes: statSync(full).size,
                name,
                emotion: '',
                scene: '',
                tags: [],
                note: '',
                origin: 'custom',
                labeledBy: '',
                createdAt: now,
            });
            added += 1;
        }
        note = `补登记未入库图片 ${added} 张`;
    }
    writeJsonAtomic(ctx.paths.stickerIndex, { version: 1, items });
    return { ok: true, detail: `表情包索引已修复：${note || `条目 ${before} → ${items.length}`}` };
}

function applyRetryPrune(ctx) {
    const file = ctx.paths.retryFile;
    const parsed = safeJsonParse(file);
    if (!parsed.exists || !parsed.ok || !Array.isArray(parsed.value?.items)) {
        if (parsed.exists && !parsed.ok) {
            const bak = backupFile(file);
            writeJsonAtomic(file, { version: 1, items: [] });
            return { ok: true, detail: `重试队列损坏，已重置${bak ? '（已备份）' : ''}` };
        }
        return { ok: true, detail: '重试队列为空，无需修复' };
    }
    const now = ctx.now();
    const before = parsed.value.items.length;
    const kept = parsed.value.items.filter((it) => it && typeof it === 'object' && it.id && it.payload && Number.isFinite(it.nextAt) && !(
        (Number(it.attempts ?? 0) >= Number(it.maxAttempts ?? 3))
        || (Number.isFinite(it.createdAt) && now - it.createdAt > 7 * 24 * 3600 * 1000)
        || (Number.isFinite(it.nextAt) && it.nextAt < now - 7 * 24 * 3600 * 1000)
    ));
    writeJsonAtomic(file, { ...parsed.value, items: kept });
    return { ok: true, detail: `已清理重试队列异常/僵尸任务 ${before - kept.length} 条，保留 ${kept.length} 条` };
}

function applySubscriptionRecover(ctx) {
    const file = ctx.paths.subscriptionsFile;
    const parsed = safeJsonParse(file);
    if (!parsed.ok || !Array.isArray(parsed.value?.items)) return { ok: true, detail: '订阅文件为空，无需修复' };
    const now = ctx.now();
    let fixed = 0;
    for (const it of parsed.value.items) {
        if (it && it.lastError) {
            delete it.lastError;
            it.nextRunAt = now + 60 * 1000;
            fixed += 1;
        }
    }
    if (fixed) writeJsonAtomic(file, parsed.value);
    return { ok: true, detail: `已清除 ${fixed} 个订阅任务的失败记录并重排到 1 分钟后` };
}

function applyReminderPrune(ctx) {
    const file = ctx.paths.remindersFile;
    const parsed = safeJsonParse(file);
    if (!parsed.ok || !Array.isArray(parsed.value?.items)) return { ok: true, detail: '提醒文件为空，无需修复' };
    const before = parsed.value.items.length;
    const kept = parsed.value.items.filter((it) => it && typeof it.id === 'string' && it.target && typeof it.text === 'string' && Number.isFinite(it.dueAt));
    writeJsonAtomic(file, { ...parsed.value, items: kept });
    return { ok: true, detail: `已清理非法提醒 ${before - kept.length} 条，保留 ${kept.length} 条` };
}

// ─────────────────────────── 对外 API ───────────────────────────

function publicResult(id, res) {
    return { id, status: res.status, detail: res.detail, hint: res.hint ?? '', repairable: Boolean(res.fix) };
}

export async function diagnoseItemPublic(id, ctx) {
    const res = await diagnoseItem(id, ctx);
    return publicResult(id, res);
}

export async function diagnoseItems(ids, ctx) {
    const results = [];
    for (const id of ids) {
        try {
            const res = await diagnoseItem(id, ctx);
            results.push({ id, ok: true, result: publicResult(id, res) });
        } catch (error) {
            results.push({ id, ok: true, result: { id, status: 'fail', detail: `检查异常：${error?.message ?? error}`, hint: '', repairable: false } });
        }
    }
    return results;
}

/** 单步：先诊断选中项，再对可修项依次执行内置修复。 */
export async function repairItem(id, ctx) {
    let diag;
    try { diag = await diagnoseItem(id, ctx); }
    catch (error) { return { id, status: 'fail', check: { id, status: 'fail', detail: `检查异常：${error?.message ?? error}` }, repair: { ok: false, detail: '诊断阶段异常，未执行修复' } }; }
    const check = publicResult(id, diag);
    if (diag.status === 'ok') return { id, check, repair: { ok: true, skipped: true, detail: '检查通过，无需修复' } };
    if (!diag.fix) return { id, check, repair: { ok: false, manual: true, detail: diag.hint || '该检查项需要手动处理，没有内置自动修复' } };
    try {
        const out = await applyFix(diag.fix, ctx);
        return { id, check, repair: out };
    } catch (error) {
        return { id, check, repair: { ok: false, detail: `修复执行失败：${error?.message ?? error}` } };
    }
}

/** 供 RPC 与测试用：把每条修复写入该机器人的 repair/journal.jsonl。 */
export function appendRepairJournal(ctx, entry) {
    try {
        const file = ctx.paths.repairJournal;
        mkdirSync(dirname(file), { recursive: true });
        const line = JSON.stringify({ at: new Date(ctx.now()).toISOString(), appId: ctx.appId, ...entry }) + '\n';
        writeFileSync(file, line, { encoding: 'utf8', flag: 'a' });
        return true;
    } catch { return false; }
}

/** 模型修复允许的动作：只允许内置修复 id、安全配置补丁、备注建议，绝不允许任意 shell。 */
export function sanitizeModelActions(rawActions) {
    const actions = [];
    const out = { items: [], configPatch: {}, notes: [] };
    if (!Array.isArray(rawActions)) return { actions, out };
    const validIds = new Set(ALL_ITEM_IDS);
    for (const act of rawActions) {
        if (!act || typeof act !== 'object') continue;
        if (act.type === 'fix' && validIds.has(act.itemId)) {
            actions.push(act);
            out.items.push(String(act.itemId));
        } else if (act.type === 'config' && act.patch && typeof act.patch === 'object' && !Array.isArray(act.patch)) {
            // 只接受 extras 内的已知安全键，不接受任意顶层字段
            const cleaned = {};
            const allowedGroups = ['reply', 'tts', 'groupPolicy', 'security', 'permissions', 'sticker', 'repair'];
            for (const [k, v] of Object.entries(act.patch)) {
                if (allowedGroups.includes(k) && v && typeof v === 'object' && !Array.isArray(v)) cleaned[k] = v;
            }
            if (Object.keys(cleaned).length) {
                out.configPatch = { ...out.configPatch, ...cleaned };
                actions.push({ type: 'config', patch: cleaned, reason: String(act.reason ?? '') });
            }
        } else if (act.type === 'note' && act.text) {
            actions.push({ type: 'note', text: String(act.text) });
            out.notes.push(String(act.text));
        }
    }
    return { actions, out };
}