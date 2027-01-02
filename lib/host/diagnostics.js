/**
 * 运行诊断（v0.15.0）：给设置页「运行诊断」主题用。
 * 检查本机依赖（python + Pillow / ffmpeg）、表情包库与模型、视觉/语音/记忆/提醒配置、回复方式等。
 * 纯函数，不抛异常（每项独立 try/catch），返回 { items:[{ id, label, status:'ok'|'warn'|'fail'|'info', detail, hint }], version, generatedAt }。
 */
import { spawnSync } from '../process/child-processes.js';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createZip } from '../shared/zip.js';
import { PLUGIN_HOME } from '../shared/dirs.js';
import { readAudit } from '../security/audit-log.js';
import { safeAppId } from '../shared/bot-storage.js';
import { homedir } from 'node:os';
import { PLUGIN_VERSION } from '../shared/plugin-version.js';
import { resolveFfmpegPath, resolveFfprobePath, probeTool, ffmpegInstallHint } from '../shared/runtime-tools.js';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
const PLUGIN_ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), '../..');
import { resolveBotDataDir } from '../shared/bot-storage.js';

function run(cmd, args, timeout = 5000) {
    try {
        const res = spawnSync(cmd, args, { encoding: 'utf8', timeout, windowsHide: true });
        if (res.error)
            return { ok: false, out: '', err: res.error.message };
        return { ok: res.status === 0, out: String(res.stdout || '').trim(), err: String(res.stderr || '').trim() };
    }
    catch (err) {
        return { ok: false, out: '', err: err instanceof Error ? err.message : String(err) };
    }
}

function readJson(file) {
    try {
        return JSON.parse(readFileSync(file, 'utf8'));
    }
    catch {
        return undefined;
    }
}

export function runDiagnostics(config = {}, options = {}) {
    const items = [];
    const add = (id, label, status, detail, hint = '') => items.push({ id, label, status, detail, hint });
    const skipProbe = options.skipProbe === true;
    const extras = config?.extras ?? {};
    const python = extras.pythonBin || (process.platform === 'win32' ? 'python' : 'python3');

    add('version', '插件版本', 'ok', `v${PLUGIN_VERSION}`);
    add('node', 'Node.js', 'ok', process.version);

    // 内置组件 + 可选 Python
    if (skipProbe) {
        add('python', 'Python（可选·仅中国移动云盘）', 'info', `已跳过检测（${python}）`);
        add('pillow', '内置图片处理库（jimp / webp-wasm / gifenc）', 'info', '已跳过检测');
        add('ffmpeg', '外部 FFmpeg / FFprobe', 'info', '已跳过检测');
    }
    else {
        const py = run(python, ['-c', 'import sys;print(sys.version.split()[0])']);
        if (py.ok)
            add('python', 'Python（可选·仅中国移动云盘）', 'ok', `${python} ${py.out.split(/\r?\n/)[0]}（其余格式转换/解码/办公/表情包能力已内置，不再依赖 Python）`);
        else
            add('python', 'Python（可选·仅中国移动云盘）', 'info', `未检测到 Python（${python}）`, '仅中国移动云盘官方 CLI 需要 Python 3.10+；其余功能已全部内置，不安装不影响使用。需要时在设置页「运行环境与依赖」查看中文步骤。');
        const need = ['jimp', 'webp-wasm', 'gifenc'];
        const missing = need.filter((m) => !existsSync(join(PLUGIN_ROOT, 'node_modules', ...m.split('/'))));
        if (!missing.length)
            add('pillow', '内置图片处理库（jimp / webp-wasm / gifenc）', 'ok', '已内置（已替代 Pillow，无需安装任何第三方软件）');
        else
            add('pillow', '内置图片处理库（jimp / webp-wasm / gifenc）', 'fail', `内置图片处理库缺失：${missing.join('、')}`, '请重新安装插件（npm install）恢复内置依赖，无需安装 Pillow。');
        const ffShared = String(extras.decoder?.ffmpegPath || extras.tts?.ffmpegPath || extras.video?.ffmpegPath || extras.asr?.ffmpegPath || extras.mediaInsight?.ffmpegPath || '');
        const ffBin = resolveFfmpegPath(ffShared);
        const fpBin = resolveFfprobePath(String(extras.mediaInsight?.ffprobePath || extras.decoder?.ffprobePath || ''), ffShared);
        const ff = ffBin ? probeTool(ffBin, ['-version']) : { ok: false, out: '', err: '未找到 ffmpeg' };
        const fp = fpBin ? probeTool(fpBin, ['-version']) : { ok: false, out: '', err: '未找到 ffprobe' };
        if (ff.ok && fp.ok)
            add('ffmpeg', '外部 FFmpeg / FFprobe', 'ok', `外部安装可用：${ff.out.split(/\r?\n/)[0].slice(0, 60)} · ${fp.out.split(/\r?\n/)[0].slice(0, 50)}（${ffBin}）`);
        else
            add('ffmpeg', '外部 FFmpeg / FFprobe', 'fail', `未检测到外部安装的 FFmpeg / FFprobe（ffmpeg：${ffBin || '缺失'}；ffprobe：${fpBin || '缺失'}）`, '请在本机安装 FFmpeg（含 ffprobe）并加入 PATH：' + ffmpegInstallHint() + '。也可在「格式转换与解码 → 自定义 ffmpeg 路径（全局统一）」填写完整路径后重试。');
    }

    // 表情包库
    try {
        const sCfg = extras.sticker ?? {};
        const dir = sCfg.dir || resolveBotDataDir('stickers', config?.appId);
        const idx = readJson(join(dir, 'index.json'));
        if (existsSync(dir) && idx && Array.isArray(idx.items)) {
            const folders = new Set(idx.items.map((it) => it.folder).filter(Boolean));
            add('sticker', '表情包库', 'ok', `${idx.items.length} 张，标签文件夹 ${folders.size} 个（${dir}）`);
        }
        else {
            add('sticker', '表情包库', 'info', `目录尚未创建（${dir}）`, '在「表情包与自定义表情」上传第一张表情后会自动创建。');
        }
        if (sCfg.labelProvider && sCfg.labelModel)
            add('stickerModel', '表情包管理模型', 'ok', `${sCfg.labelProvider}/${sCfg.labelModel}`);
        else
            add('stickerModel', '表情包管理模型', 'warn', '未配置', '在「表情包与自定义表情 → 表情包管理模型」选择模型；否则上传表情不会自动命名打标签。');
    }
    catch (err) {
        add('sticker', '表情包库', 'warn', err instanceof Error ? err.message : String(err));
    }

    // 视觉理解
    if (config?.vision?.enabled !== false && config?.vision?.provider && config?.vision?.model)
        add('vision', '图片理解模型', 'ok', `${config.vision.provider}/${config.vision.model}`);
    else
        add('vision', '图片理解模型', 'info', '未配置', '仅「看图理解」工具需要，不影响文字聊天。');

    // 语音合成
    try {
        const t = extras.tts ?? {};
        const provider = String(t.provider || 'edge');
        const needKey = { doubao: 'doubaoKey', mimo: 'mimoKey', bailian: 'bailianKey', openai: 'openaiKey', gptsovits: 'gptUrl' }[provider];
        const missingKey = needKey === 'gptUrl' ? !t.gptUrl : needKey ? !t[needKey] : false;
        if (missingKey)
            add('tts', '语音合成', 'warn', `当前引擎 ${provider} 缺少密钥/地址`, '在「语音合成」里补齐密钥；也可切回免费的 edge 引擎。');
        else
            add('tts', '语音合成', 'ok', `当前引擎 ${provider}${t.voice ? `，音色 ${t.voice}` : ''}`);
        const autoMode = ['c2c', 'all'].includes(String(t.autoVoice || 'off')) ? String(t.autoVoice) : '';
        const autoMax = Math.max(10, Math.min(300, Number(t.autoVoiceMaxChars ?? 60) || 60));
        add('ttsExtras', '语音高级选项', 'info', `自动回退 ${t.fallback !== false ? '开' : '关'}；自动语音回复 ${autoMode ? `${autoMode === 'all' ? '私聊+群聊' : '仅私聊'}，≤${autoMax} 字发语音` : '关（不发语音）'}`);
    }
    catch (err) {
        add('tts', '语音合成', 'warn', err instanceof Error ? err.message : String(err));
    }

    // 记忆 / 提醒 / 权限 / 回复
    try {
        const m = extras.memory ?? {};
        const dir = m.dir || resolveBotDataDir('memory', config?.appId);
        const store = readJson(join(dir, 'memory.json'));
        add('memory', '长期记忆', 'ok', `${Array.isArray(store?.items) ? store.items.length : 0} 条（${dir}）`);
    }
    catch (err) {
        add('memory', '长期记忆', 'warn', err instanceof Error ? err.message : String(err));
    }
    try {
        const r = extras.reminder ?? {};
        const dir = r.dir || resolveBotDataDir('reminders', config?.appId);
        const store = readJson(join(dir, 'reminders.json'));
        add('reminder', '定时提醒', r.enabled === false ? 'info' : 'ok', r.enabled === false ? '已在配置中关闭' : `待触发 ${Array.isArray(store?.items) ? store.items.length : 0} 条`);
    }
    catch (err) {
        add('reminder', '定时提醒', 'warn', err instanceof Error ? err.message : String(err));
    }
    try {
        const sub = extras.subscriptions ?? {};
        const dir = sub.dir || resolveBotDataDir('subscriptions', config?.appId);
        const store = readJson(join(dir, 'subscriptions.json'));
        add('subscriptions', '定时订阅', sub.enabled === false ? 'info' : 'ok', sub.enabled === false ? '已在配置中关闭' : `${Array.isArray(store?.items) ? store.items.length : 0} 条（${dir}）`);
    } catch (err) { add('subscriptions', '定时订阅', 'warn', err instanceof Error ? err.message : String(err)); }
    try {
        const sec = extras.security ?? {};
        const gp = extras.groupPolicy ?? {};
        add('security', '安全与防刷', 'info', `限流 ${sec.maxPerMinute ?? 0} 条/分 · 新陌生人延迟 ${sec.strangerCooldownSec ?? 0}s · 黑名单 ${String(sec.blacklist ?? '').trim() ? '已配置' : '无'} · 敏感词 ${String(sec.blockedWords ?? '').trim() ? '已配置' : '无'} · 高危确认 ${sec.highRiskConfirm === true ? '开' : '关'}`);
        add('groupPolicy', '群发言策略', gp.enabled === true ? 'ok' : 'info', gp.enabled === true ? `模式 ${gp.mode || 'normal'} · 概率 ${gp.chance ?? 0.3} · 冷却 ${gp.cooldownSeconds ?? 30}s` : '未启用（默认行为）');
    } catch (err) { add('security', '安全与防刷', 'warn', err instanceof Error ? err.message : String(err)); }
    const p = config?.permissions ?? {};
    add('permissions', '权限隔离', p.enabled === false ? 'info' : 'ok', p.enabled === false ? '已关闭（所有人生效全部工具，黑名单仍拦截）' : `已开启，档位 ${p.mode || 'work'}，超管 ${(p.superAdminUsers || []).length} / 管理员 ${(p.adminUsers || []).length} / 白名单 ${(p.trustedUsers || []).length} / 访客 ${(p.guestUsers || []).length} / 黑名单 ${(p.blockedUsers || []).length} 人；斜杠命令授权 ${p.commandGrants ? '已自定义' : '默认推导'}`);
    const rp = config?.reply ?? {};
    add('reply', '回复方式', 'info', `引用 ${rp.quote !== false ? '开' : '关'} · @ 触发者 ${rp.mention !== false ? '开' : '关'} · 分条发送 ${rp.split !== false ? `开（最多 ${rp.splitMax ?? 3} 条，间隔 ${rp.splitDelayMs ?? 600}ms）` : '关'}`);

    return { version: PLUGIN_VERSION, generatedAt: new Date().toISOString(), items };
}

/** v0.16.0 功能10：一键诊断包导出（zip：脱敏配置 + 诊断结果 + 审计日志 + 重试队列/定时任务状态）。 */
export function exportDiagnosticsPackage(config = {}, options = {}) {
    const appId = String(config?.appId ?? '');
    const diag = runDiagnostics(config, { skipProbe: options.skipProbe === true });
    const redact = (value, depth = 0) => {
        if (depth > 8) return '[deep]';
        if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
        if (value && typeof value === 'object') {
            const out = {};
            for (const [k, v] of Object.entries(value)) {
                if (/secret|token|apikey|api_key|password|credential/i.test(k) || /^(.*Key|accessKey|secretKey)$/.test(k)) out[k] = v ? '***' : '';
                else out[k] = redact(v, depth + 1);
            }
            return out;
        }
        return value;
    };
    const safe = {};
    for (const [k, v] of Object.entries(config ?? {})) {
        if (k === 'appSecret') continue;
        safe[k] = redact(v);
    }
    const entries = [
        { name: 'version.txt', data: `dsh-qqbot-ultra v${PLUGIN_VERSION}
appId=${appId}
generatedAt=${new Date().toISOString()}
` },
        { name: 'diagnostics.json', data: JSON.stringify(diag, null, 2) },
        { name: 'config.redacted.json', data: JSON.stringify(safe, null, 2) },
    ];
    try {
        const audit = readAudit(appId, 200);
        if (audit.length > 0) entries.push({ name: 'audit.tail.json', data: JSON.stringify(audit, null, 2) });
    } catch { /* ignore */ }
    for (const [name, kind] of [['reminders', 'reminders'], ['subscriptions', 'subscriptions'], ['retry', 'retry']]) {
        try {
            const dir = resolveBotDataDir(kind, appId);
            const file = join(dir, kind === 'retry' ? 'queue.json' : `${name}.json`);
            if (existsSync(file)) entries.push({ name: `${name}.json`, data: readFileSync(file, 'utf8').slice(0, 200_000) });
        } catch { /* ignore */ }
    }
    const zip = createZip(entries);
    const outDir = options.outDir || join(PLUGIN_HOME, 'exports');
    mkdirSync(outDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = join(outDir, `qqbot-diag-${safeAppId(appId)}-${stamp}.zip`);
    writeFileSync(file, zip);
    return { ok: true, path: file, filename: file.split(/[\\/]/).pop(), bytes: zip.length, entries: entries.map((e) => e.name), summary: diag.items.filter((it) => it.status === 'warn' || it.status === 'fail').length };
}
