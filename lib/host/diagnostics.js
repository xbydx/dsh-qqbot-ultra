/**
 * 运行诊断（v0.15.0）：给设置页「运行诊断」主题用。
 * 检查本机依赖（python + Pillow / ffmpeg）、表情包库与模型、视觉/语音/记忆/提醒配置、回复方式等。
 * 纯函数，不抛异常（每项独立 try/catch），返回 { items:[{ id, label, status:'ok'|'warn'|'fail'|'info', detail, hint }], version, generatedAt }。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createZip } from '../shared/zip.js';
import { PLUGIN_HOME } from '../shared/dirs.js';
import { readAudit } from '../security/audit-log.js';
import { safeAppId } from '../shared/bot-storage.js';
import { homedir } from 'node:os';
import { PLUGIN_VERSION } from '../shared/plugin-version.js';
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

    // python + Pillow
    if (skipProbe) {
        add('python', 'Python', 'info', `已跳过检测（${python}）`);
        add('pillow', 'Pillow（图像处理）', 'info', '已跳过检测');
        add('ffmpeg', 'ffmpeg（音频转码）', 'info', '已跳过检测');
    }
    else {
        const py = run(python, ['-c', 'import sys;print(sys.version.split()[0])']);
        if (py.ok)
            add('python', 'Python', 'ok', `${python} ${py.out.split(/\r?\n/)[0]}`);
        else
            add('python', 'Python', 'fail', `无法运行 ${python}：${py.err.split(/\r?\n/)[0] || '未安装或不在 PATH'}`, '安装 Python 3 并在 PATH 中，或在配置 extras.pythonBin 指定解释器路径；转 GIF、表情包感知去重、论文下载会用到。');
        const pil = py.ok ? run(python, ['-c', 'import PIL;print(PIL.__version__)']) : { ok: false, err: 'python 不可用' };
        if (pil.ok)
            add('pillow', 'Pillow（图像处理）', 'ok', `Pillow ${pil.out.split(/\r?\n/)[0]}`);
        else
            add('pillow', 'Pillow（图像处理）', 'warn', '未安装 Pillow', `运行：${python} -m pip install pillow；影响：表情包转 GIF、感知相似度去重（>80% 提示）、GIF/BMP 首帧识别。`);
        const ff = run(extras.tts?.ffmpegPath || 'ffmpeg', ['-version']);
        if (ff.ok)
            add('ffmpeg', 'ffmpeg（音频转码）', 'ok', ff.out.split(/\r?\n/)[0].slice(0, 80));
        else
            add('ffmpeg', 'ffmpeg（音频转码）', 'warn', '未找到 ffmpeg', '安装 ffmpeg 并在 PATH 中（或在语音合成里填 ffmpeg 路径）；影响：silk 语音条转码、语音转写。');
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
