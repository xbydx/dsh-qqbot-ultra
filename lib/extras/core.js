/**
 * extras — optional extension modules.
 *
 * 由 bootstrap 在主机器人工具注册点调用；每个模块互相隔离，单个模块失败只记录
 * 警告，不影响网关与其他工具。配置位于 `config.extras`（设置页「扩展功能」分区可编辑，
 * 也可在 cordis.patch.yml 手写）。
 */
import { join } from 'node:path';
import { homedir } from 'node:os';
import { resolveAgentCwd, PLUGIN_HOME } from '../shared/dirs.js';
import { resolveBotDataDir, safeAppId, setBotDataRoot } from '../shared/bot-storage.js';
import { prepareDataLocation } from '../shared/data-location.js';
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
// v0.18.0 新增功能模块
import * as knowledge from './knowledge/index.js';
import * as webread from './webread/index.js';
import * as aiJobs from './ai-jobs/index.js';
import * as todo from './todo/index.js';
import * as briefing from './briefing/index.js';
import * as groupReport from './group-report/index.js';
import * as stickerWorkshop from './sticker-workshop/index.js';
import * as voiceDialog from './voice-dialog/index.js';
import * as mediaInsight from './media-insight/index.js';
import * as officeTools from './office-tools/index.js';
import * as translate from './translate/index.js';
import * as usage from './usage/index.js';
import * as plus from './plus/index.js';
import * as ops from './ops/index.js';
import * as pro from './pro/index.js';
import * as life from './life/index.js';
// v0.52.0：邮箱接入 / 安全防护 / 多机器人协作 / 智能收件箱 / 群风格 / 跨群公告 / 小游戏 / 图片提取 / 插件升级
import * as hub from './hub/index.js';
import * as pluginhub from './pluginhub/index.js';
import * as decoder from './decoder/index.js';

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
    // v0.40.0：数据存储位置（本地根目录可配置；云盘模式把本地热数据镜像到云盘，断连自动回退本地）
    // 幂等准备：正常流程已在 bootstrap 开头调用过；这里兜底直接调用 registerExtras 的宿主/测试场景。
    const dataLocation = prepareDataLocation(extras.pro?.storage ?? {}, { pluginHome: PLUGIN_HOME, appId: config.appId });
    const dataRoot = dataLocation.localRoot;
    setBotDataRoot(config.appId, dataRoot);
    const botDataRoot = dataLocation.botDataRoot;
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
    // v0.18.0：按机器人隔离的新功能数据目录
    const exportsDir = extras.exportsDir || resolveBotDataDir('exports', config.appId);
    const knowledgeDir = extras.knowledge?.dir || resolveBotDataDir('knowledge', config.appId);
    const todoDir = extras.todo?.dir || resolveBotDataDir('todo', config.appId);
    const decoderFfmpegPath = extras.decoder?.ffmpegPath || '';
    const asrResolvedConfig = compact({
        ...(extras.asr ?? {}),
        decoderFfmpegPath,
        outDir: extras.asr?.outDir ?? join(downloads, 'voice'),
    });
    const stickerResolvedConfig = compact({
        ...(extras.sticker ?? {}),
        dir: extras.sticker?.dir || resolveBotDataDir('stickers', config.appId),
        pythonBin: extras.sticker?.pythonBin || python,
    });
    const imagegenResolvedConfig = compact({
        ...(extras.imagegen ?? {}),
        outDir: extras.imagegen?.outDir ?? join(downloads, 'images'),
        pythonBin: extras.imagegen?.pythonBin ?? python,
    });
    const plan = [
        ['tts', tts, compact({ ...(extras.tts ?? {}), decoderFfmpegPath, outDir: extras.tts?.outDir ?? resolveBotDataDir('tts', config.appId) })],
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
            ...(hasVision ? { visionProvider: vision.provider, visionModel: vision.model } : {}),
            ...(extras.video ?? {}),
            decoderFfmpegPath,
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
        ['asr', asr, asrResolvedConfig],
        ['memory', memory, compact({
            ...(extras.memory ?? {}),
            dir: extras.memory?.dir ?? resolveBotDataDir('memory', config.appId),
            isolation: extras.memory?.isolation !== false,
        })],
        // ── v0.18.0 新增 12 项功能 ──
        ['knowledge', knowledge, compact({
            ...(extras.knowledge ?? {}),
            dir: knowledgeDir,
            pythonBin: extras.knowledge?.pythonBin ?? python,
        })],
        ['webread', webread, compact({
            ...(extras.webread ?? {}),
            dir: extras.webread?.dir || resolveBotDataDir('webread', config.appId),
            knowledgeDir,
        })],
        ['aiJobs', aiJobs, compact({
            ...(extras.aiJobs ?? {}),
            dir: extras.aiJobs?.dir || resolveBotDataDir('ai-jobs', config.appId),
            ...(extras.aiJobs?.provider ? { provider: extras.aiJobs.provider } : {}),
            ...(extras.aiJobs?.model ? { model: extras.aiJobs.model } : {}),
        })],
        ['todo', todo, compact({ ...(extras.todo ?? {}), dir: todoDir })],
        ['briefing', briefing, compact({
            ...(extras.briefing ?? {}),
            dir: extras.briefing?.dir || resolveBotDataDir('briefing', config.appId),
            todoDir,
        })],
        ['groupReport', groupReport, compact({
            ...(extras.groupReport ?? {}),
            dir: extras.groupReport?.dir || resolveBotDataDir('group-report', config.appId),
            outDir: extras.groupReport?.outDir || exportsDir,
        })],
        ['stickerWorkshop', stickerWorkshop, compact({
            ...(extras.stickerWorkshop ?? {}),
            imagegen: imagegenResolvedConfig,
            sticker: stickerResolvedConfig,
        })],
        ['voiceDialog', voiceDialog, compact(extras.voiceDialog ?? {})],
        ['mediaInsight', mediaInsight, compact({
            ...(extras.mediaInsight ?? {}),
            decoderFfmpegPath,
            asr: asrResolvedConfig,
            outDir: extras.mediaInsight?.outDir || exportsDir,
        })],
        ['officeTools', officeTools, compact({
            ...(extras.officeTools ?? {}),
            outDir: extras.officeTools?.outDir || exportsDir,
            pythonBin: extras.officeTools?.pythonBin ?? python,
        })],
        ['translate', translate, compact({
            ...(extras.translate ?? {}),
            dir: extras.translate?.dir || resolveBotDataDir('translate', config.appId),
            ...(extras.translate?.provider ? { provider: extras.translate.provider } : {}),
            ...(extras.translate?.model ? { model: extras.translate.model } : {}),
        })],
        ['usage', usage, compact({
            ...(extras.usage ?? {}),
            appId: config.appId,
            dir: extras.usage?.dir || resolveBotDataDir('usage', config.appId),
            ...(extras.usage?.model ? { model: extras.usage.model } : {}),
        })],
        // v0.24.0：10 项增强能力合集（自动记忆/网页监控/群报名记账/聊天报告/自动化/知识库同步/音色预设/工具箱/以图找表情）
        ['plus', plus, {
            dataDir: extras.plus?.dir || resolveBotDataDir('plus', config.appId),
            appId: config.appId,
            memoryDir: extras.memory?.dir ?? resolveBotDataDir('memory', config.appId),
            knowledgeDir,
            pythonBin: python,
            ttsDir: extras.tts?.dir ?? resolveBotDataDir('tts', config.appId),
            stickerDir: extras.sticker?.dir || resolveBotDataDir('stickers', config.appId),
            extras,
            toolSuffix: deps.toolSuffix || '',
        }],
        // v0.36.0：运维与群洞察（安全提醒 / 群待办提取 / 自动收藏表情 / 版本检查 / 健康周报）
        ['ops', ops, compact({
            ...(extras.ops ?? {}),
            dir: extras.ops?.dir || resolveBotDataDir('ops', config.appId),
            appId: config.appId,
            todoDir,
            groupReportDir: extras.groupReport?.dir || resolveBotDataDir('group-report', config.appId),
            stickerDir: extras.sticker?.dir || resolveBotDataDir('stickers', config.appId),
            knowledgeDir,
            memoryDir: extras.memory?.dir ?? resolveBotDataDir('memory', config.appId),
            stickerConfig: stickerResolvedConfig,
            todoConfig: { dir: todoDir },
        })],
        // v0.38.0：实用增强（课表/学习助手/安静时段/存储清理/收藏夹/收集箱/模型兜底/打卡/安卓远程控制）
        ['pro', pro, compact({
            ...(extras.pro ?? {}),
            dir: extras.pro?.dir || resolveBotDataDir('pro', config.appId),
            appId: config.appId,
            botDataDir: botDataRoot,
            pluginHome: dataRoot,
            workspace: cwd,
            downloads,
            exportsDir,
            usageDir: extras.usage?.dir || resolveBotDataDir('usage', config.appId),
            extras,
            toolSuffix: deps.toolSuffix || '',
        })],
        // v0.39.0：效率与记忆（番茄专注/闪卡/倒数日/备份恢复/重复文件/临时文件分享）
        ['life', life, compact({
            ...(extras.life ?? {}),
            dir: extras.life?.dir || resolveBotDataDir('life', config.appId),
            appId: config.appId,
            botDataDir: botDataRoot,
            workspace: cwd,
            downloads,
            exportsDir,
            extras,
            toolSuffix: deps.toolSuffix || '',
        })],
        ['hub', hub, compact({
            ...(extras.hub ?? {}),
            dir: extras.hub?.dir || resolveBotDataDir('hub', config.appId),
            emailDir: extras.email?.dir || resolveBotDataDir('email', config.appId),
            appId: config.appId,
            botDataDir: botDataRoot,
            pluginHome: dataRoot,
            workspace: cwd,
            downloads,
            knowledgeDir,
            todoDir,
            vision,
            extras,
            email: extras.email ?? {},
            toolSuffix: deps.toolSuffix || '',
        })],
        ['pluginhub', pluginhub, compact({
            ...(extras.pluginhub ?? {}),
            dir: extras.pluginhub?.dir || resolveBotDataDir('plugins', config.appId),
            appId: config.appId,
            services: deps.services,
            permissions: deps.permissions,
            toolSuffix: deps.toolSuffix || '',
        })],
        // v0.52.0：「格式转换与解码」统一解码器（本地开源库内置，输出按 bot 隔离）
        ['decoder', decoder, compact({
            ...(extras.decoder ?? {}),
            appId: config.appId,
            dir: extras.decoder?.dir || resolveBotDataDir('decoder', config.appId),
            workspace: cwd,
            downloads,
            botDataDir: botDataRoot,
            knowledgeDir,
            stickersDir: stickerResolvedConfig.dir,
            toolSuffix: deps.toolSuffix || '',
        })],
    ];
    const registered = [];
    const unavailable = [];
    let plusHandle;
    let opsHandle;
    let proHandle;
    let lifeHandle;
    let hubHandle;
    // DSH 0.4 起 tools / llm 等服务的 fiber 激活晚于插件 apply：启动时直接
    // ctx.get('tools') 会拿到 undefined。用 ctx.inject 声明依赖，服务就绪后
    // 再由 Cordis 回调注册；插件卸载时子 fiber 随之销毁，工具自动注销。
    const registerWhenReady = (mod, modConfig, dependencies, modName) => {
        try {
            ctx.inject(dependencies, async (scopedCtx) => {
                try {
                    const handle = await mod.apply(scopedCtx, modConfig, resolvedDeps);
                    if (modName === 'plus' && handle) plusHandle = handle;
                    if (modName === 'ops' && handle) {
                        opsHandle = handle;
                        if (resolvedDeps.services) resolvedDeps.services.ops = handle;
                    }
                    if (modName === 'pro' && handle) {
                        proHandle = handle;
                        if (resolvedDeps.services) resolvedDeps.services.pro = handle;
                    }
                    if (modName === 'life' && handle) {
                        lifeHandle = handle;
                        if (resolvedDeps.services) resolvedDeps.services.life = handle;
                    }
                    if (modName === 'hub' && handle) {
                        hubHandle = handle;
                        if (resolvedDeps.services) resolvedDeps.services.hub = handle;
                    }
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
        // translate / voiceDialog / usage 的 enabled 是「功能默认开关」，模块仍需注册以提供手动工具与状态面板。
        // v0.33.0：officeTools 设置页不再显示开关，固定默认开启，旧配置里的 enabled=false 也不再关闭模块。
        const alwaysRegistered = new Set(['translate', 'voiceDialog', 'usage', 'officeTools', 'ops']);
        if (extras[name]?.enabled === false && !alwaysRegistered.has(name)) {
            log.info(`im-qqbot: extras/${name} 已关闭（extras.${name}.enabled=false）`);
            continue;
        }
        // 需要调用宿主 LLM 的模块等 tools + llm 就绪；其余仅需 tools
        const llmModules = new Set(['video', 'knowledge', 'aiJobs', 'briefing', 'groupReport', 'mediaInsight', 'translate', 'plus', 'hub']);
        const dependencies = name === 'hub' ? ['tools', 'llm', 'attachments'] : llmModules.has(name) ? ['tools', 'llm'] : ['tools'];
        registerWhenReady(mod, modConfig, dependencies, name);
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
        recordInbound: (messageCtx) => {
            try { heartbeat?.recordInbound?.(messageCtx); } catch { /* ignore */ }
            try { plusHandle?.recordInbound?.(messageCtx); } catch { /* ignore */ }
            try { opsHandle?.recordInbound?.(messageCtx); } catch { /* ignore */ }
            try { lifeHandle?.recordInbound?.(messageCtx); } catch { /* ignore */ }
            try { hubHandle?.recordInbound?.(messageCtx); } catch { /* ignore */ }
        },
        shouldBlockInbound: (messageCtx) => {
            try { return proHandle?.preInbound?.(messageCtx) === true; } catch { return false; }
        },
        get opsService() { return opsHandle; },
        get proService() { return proHandle; },
        get lifeService() { return lifeHandle; },
        get hubService() { return hubHandle; },
    };
}

export default { registerExtras };
