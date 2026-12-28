/**
 * extras — optional extension modules.
 *
 * 由 bootstrap 在主机器人工具注册点调用；每个模块互相隔离，单个模块失败只记录
 * 警告，不影响网关与其他工具。配置位于 `config.extras`（设置页「扩展功能」分区可编辑，
 * 也可在 cordis.patch.yml 手写）。
 */
import { join } from 'node:path';
import { homedir } from 'node:os';
import { resolveAgentCwd } from '../shared/dirs.js';
import { resolveBotDataDir, safeAppId } from '../shared/bot-storage.js';
import { installHeartbeat } from './heartbeat/index.js';
import * as tts from './tts/index.js';
import * as bilibili from './bilibili/index.js';
import * as token from './token/index.js';
import * as paper from './paper/index.js';
import * as qqmusic from './qqmusic/index.js';
import * as rebang from './rebang/index.js';
import * as video from './video/index.js';
import * as bing from './bing/index.js';
// v0.8.0 新增：表情包库 / 图片生成 / 语音识别 / 长期记忆 / QQ 系统表情
import * as sticker from './sticker/index.js';
import * as imagegen from './imagegen/index.js';
import * as asr from './asr/index.js';
import * as memory from './memory/index.js';
import * as qqface from './qqface/index.js';

/** 把候选值中 undefined 的键去掉，避免覆盖模块自带默认值 */
function compact(obj) {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
        if (v !== undefined)
            out[k] = v;
    }
    return out;
}

export async function registerExtras(ctx, config, logger, deps = {}) {
    const log = logger ?? console;
    const extras = config?.extras ?? {};
    // v0.15.0：统一的当前会话目标解析（memory 按用户/群隔离等需要）
    const resolveTarget = (agent) => {
        const agentId = agent?.id;
        if (typeof agentId === 'string' && agentId !== '') {
            const tracked = deps.turnTracker?.targetFor?.(agentId);
            if (tracked)
                return tracked;
        }
        return deps.manager?.findByAgent?.(agent)?.replyTarget;
    };
    const resolvedDeps = { ...deps, resolveTarget };
    // 附加工具默认全部自动加载（不再有「附加工具总开关」；旧配置里的 extras.enabled=false 会被忽略）。
    const cwd = resolveAgentCwd(config.cwd);
    // v0.15.2：每个机器人的下载/缓存/表情包/记忆目录按 appId 隔离，避免多机器人互相看到对方文件
    const botId = safeAppId(config.appId);
    const downloads = join(cwd, 'downloads', botId);
    const python = extras.pythonBin ?? process.env.QQBOT_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');
    const vision = config?.vision ?? {};
    const hasVision = Boolean(vision.provider && vision.model);
    // v0.13.0：表情包管理模型（独立于视觉理解模型）若在 DSH 里是纯文本声明的模型，启动时自动补 image 输入模态
    const stickerLabel = extras.sticker ?? {};
    if (stickerLabel.labelProvider && stickerLabel.labelModel) {
        void import('../media/vision-tool.js')
            .then(m => m.ensureVisionInputModal({ enabled: true, provider: stickerLabel.labelProvider, model: stickerLabel.labelModel }, log))
            .catch(() => { /* 非宿主环境 / settings.yaml 不可写时忽略，识别时会再给出可读错误 */ });
    }
    const plan = [
        ['tts', tts, compact({ ...(extras.tts ?? {}), outDir: extras.tts?.outDir ?? resolveBotDataDir('tts', config.appId) })],
        ['bilibili', bilibili, compact({
            ...(hasVision ? { visionProvider: vision.provider, visionModel: vision.model } : {}),
            ...(extras.bilibili ?? {}),
        })],
        ['token', token, {}],
        ['paper', paper, compact({
            ...(extras.paper ?? {}),
            pythonBin: extras.paper?.pythonBin ?? python,
            cacheDir: extras.paper?.cacheDir ?? join(downloads, 'papers'),
        })],
        ['qqmusic', qqmusic, {}],
        ['rebang', rebang, {}],
        ['video', video, compact({
            ...(config.provider ? { provider: config.provider } : {}),
            ...(config.model ? { model: config.model } : {}),
            ...(hasVision ? { visionProvider: vision.provider, visionModel: vision.model } : {}),
            ...(extras.video ?? {}),
            outDir: extras.video?.outDir ?? join(downloads, 'videos'),
            python: extras.video?.python ?? python,
        })],
        ['bing', bing, compact(extras.bing ?? {})],
        // ── v0.8.0 新增模块 ──
        // v0.9.2：qqface 除图片外还能发原生 QQ 系统表情（文本消息 content 里的 <emoji:id>）。
        // 注入当前会话发送目标解析 + 纯文本发送能力（都由网关层提供，缺失时工具自动退回图片模式）。
        ['qqface', qqface, compact({
            ...(extras.qqface ?? {}),
            outDir: extras.qqface?.outDir ?? join(downloads, 'qqface'),
            ...(typeof deps.sender?.sendText === 'function' ? { sendText: deps.sender.sendText } : {}),
            ...(deps.manager && deps.turnTracker ? {
                resolveTarget: (agent) => {
                    const agentId = agent?.id;
                    if (typeof agentId === 'string' && agentId !== '') {
                        const tracked = deps.turnTracker.targetFor?.(agentId);
                        if (tracked)
                            return tracked;
                    }
                    return deps.manager.findByAgent?.(agent)?.replyTarget;
                },
            } : {}),
        })],
        // v0.13.0：sticker 使用独立的「表情包管理模型」（extras.sticker.labelProvider / labelModel），
        // 不再借用 config.vision；未配置时不影响入库，只在缺少标签时跳过自动命名并给出可读提示。
        ['sticker', sticker, compact({
            ...(extras.sticker ?? {}),
            dir: extras.sticker?.dir || resolveBotDataDir('stickers', config.appId),
            pythonBin: extras.sticker?.pythonBin || python,
        })],
        ['imagegen', imagegen, compact({
            ...(extras.imagegen ?? {}),
            outDir: extras.imagegen?.outDir ?? join(downloads, 'images'),
            pythonBin: extras.imagegen?.pythonBin ?? python,
        })],
        ['asr', asr, compact({
            ...(extras.asr ?? {}),
            outDir: extras.asr?.outDir ?? join(downloads, 'voice'),
        })],
        ['memory', memory, compact({
            ...(extras.memory ?? {}),
            dir: extras.memory?.dir ?? resolveBotDataDir('memory', config.appId),
            isolation: extras.memory?.isolation !== false,
        })],
    ];
    const registered = [];
    const unavailable = [];
    // DSH 0.4 起 tools / llm 等服务的 fiber 激活晚于插件 apply：启动时直接
    // ctx.get('tools') 会拿到 undefined。用 ctx.inject 声明依赖，服务就绪后
    // 再由 Cordis 回调注册；插件卸载时子 fiber 随之销毁，工具自动注销。
    const registerWhenReady = (mod, modConfig, dependencies) => {
        try {
            ctx.inject(dependencies, async (scopedCtx) => {
                try {
                    await mod.apply(scopedCtx, modConfig, resolvedDeps);
                }
                catch (err) {
                    unavailable.push(mod.name ?? 'extras');
                    log.warn(`im-qqbot: extras 注册失败: ${err instanceof Error ? err.message : String(err)}`);
                }
            });
        }
        catch (err) {
            log.warn(`im-qqbot: extras 依赖 ${dependencies.join('/')} 不可用: ${err instanceof Error ? err.message : String(err)}`);
        }
    };
    for (const [name, mod, modConfig] of plan) {
        // 单独关闭某个工具模块：extras.<name>.enabled === false。未设时默认开启。
        if (extras[name]?.enabled === false) {
            log.info(`im-qqbot: extras/${name} 已关闭（extras.${name}.enabled=false）`);
            continue;
        }
        // video 调用 llm.stream 写脚本，其余仅需 tools；服务未激活时等 inject 回调。
        const dependencies = name === 'video' ? ['tools', 'llm'] : ['tools'];
        registerWhenReady(mod, modConfig, dependencies);
        registered.push(name);
    }
    let heartbeat;
    try {
        heartbeat = installHeartbeat(ctx, config, log, deps, extras.heartbeat ?? {});
        if (heartbeat)
            registered.push('heartbeat');
    }
    catch (err) {
        log.warn(`im-qqbot: extras/heartbeat 初始化失败: ${err instanceof Error ? err.message : String(err)}`);
    }
    log.info(`im-qqbot: extras 已排队注册 [${registered.join(', ')}]`);
    return {
        recordInbound: (messageCtx) => heartbeat?.recordInbound?.(messageCtx),
    };
}

export default { registerExtras };
