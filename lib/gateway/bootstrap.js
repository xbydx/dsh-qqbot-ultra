import { QQBot } from '@tencent-connect/qqbot-nodejs';
import { SessionManager } from "../session/index.js";
import { handleInbound, createOutboundHandler, createTurnTracker } from "../transport/index.js";
import { QqInputRegistry, inputOriginTtlMs } from "../transport/qq-input-origin.js";
import { parseStreamFrame } from "../transport/events.js";
import { ReplyLimiter } from "../transport/reply-limiter.js";
import { cacheMsgId, cacheEventId } from "../transport/msgid-cache.js";
import { resolveReplyTarget, sendResolvedMarkdown, sendResolvedText } from "../transport/reply-target.js";
import { QuestionChannel } from "../features/question-channel.js";
import { ApprovalChannel } from "../features/approval-channel.js";
import { decodeButtonData } from "../features/button-utils.js";
import { buildUserAgent, getProfileDir } from "../shared/index.js";
import { AccountAccessService } from "../runtime/account-service.js";
import { createAccountRpcHandler } from "../runtime/account-routes.js";
import { createConfigRpcHandler } from "../runtime/config-routes.js";
import { updateProfileConfig } from "../setup/persist.js";
import { createModelOptionsProvider } from "../runtime/model-options.js";
import { registerPluginRpc } from "../rpc-carrier.js";
import { ACCOUNT_RPC_ENDPOINT, CONFIG_RPC_ENDPOINT } from "../shared/rpc-protocol.js";
import { describeCommands } from "../commands/index.js";
import { setupMiddlewares } from "./middleware-setup.js";
import { startMediaCleanup } from "../media/media-cleaner.js";
import { ensureVisionInputModal, registerDescribeImageTool } from "../media/vision-tool.js";
import { registerSendFileTool } from "../media/send-file-tool.js";
import { registerReplyTool } from "../media/reply-tool.js";
import { registerReminderTools } from "../media/reminder-tools.js";
import { ReminderService, resolveReminderSettings } from "../extras/reminder/index.js";
import { resolveBotDataDir, setBotDataRoot } from "../shared/bot-storage.js";
import { prepareDataLocation } from "../shared/data-location.js";
import { PLUGIN_HOME } from "../shared/dirs.js";
import { MessageRegistry, ReplyLedger } from "../transport/message-registry.js";
import { splitReplyParts, splitDelayMs } from "../transport/reply-split.js";
import { resolveSettings as resolveTtsSettings, synthesize as synthesizeTts } from "../extras/tts/index.js";
import { getVoicePref, applyVoicePref } from "../extras/tts/prefs.js";
import { DeliverablesDeliverer } from "../transport/deliverables.js";
import { registerExtras } from "../extras/core.js";
import { PermissionService } from "../security/permissions.js";
import { createToolGuard, createPermissionCtx, makeSenderResolver } from "../security/tool-guard.js";
import { GroupDigest, resolveGroupSummarySettings } from "../features/group-summary.js";
import { PersonaStore } from "../features/persona-store.js";
import { resolveSecuritySettings } from "../security/abuse-guard.js";
import { appendAudit } from "../security/audit-log.js";
import { PollChannel, MenuChannel, registerInteractionTools } from "../features/interactions.js";
import { RetryQueue } from "../transport/retry-queue.js";
import { SubscriptionService, registerSubscriptionTools, resolveSubscriptionSettings } from "../extras/subscriptions/index.js";
import { registerBotJobs, unregisterBotJobs } from "../runtime/jobs-registry.js";
import { killAllChildProcesses } from "../process/child-processes.js";

/**
 * interaction 统一分发器：按 button_data 的顶层 `t` 判别字段，路由到对应
 * channel（question / approval / poll / menu）。
 */
async function dispatchInteraction(event, manager, sender) {
    const raw = event.data?.resolved?.button_data;
    if (!raw)
        return false;
    const button = decodeButtonData(raw);
    if (!button)
        return false;
    if (button.t === 'question')
        return manager.questionChannel?.handleInteraction(event) ?? false;
    if (button.t === 'approval')
        return manager.approvalChannel?.handleInteraction(event) ?? false;
    if (button.t === 'poll')
        return (await manager.pollChannel?.handleInteraction(event, sender)) ?? false;
    if (button.t === 'menu')
        return (await manager.menuChannel?.handleInteraction(event, sender)) ?? false;
    return false;
}

export async function bootstrapGateway(ctx, agents, config, logger, connection, options = {}) {
    // v0.40.0：启动最开始先应用「数据存储位置」，保证后面 persona/retry/reminder/订阅/tts 等
    // resolveBotDataDir 解析到自定义本地目录，并在此之前完成旧目录迁移与本地为空时的云盘恢复。
    const preparedLocation = prepareDataLocation(config.extras?.pro?.storage ?? {}, { pluginHome: PLUGIN_HOME, appId: config.appId });
    setBotDataRoot(config.appId, preparedLocation.localRoot);
    const manager = new SessionManager(ctx, agents, config, logger);
    // v0.18.0：新功能模块在 registerExtras 的 inject 回调里稍后挂载，这里用共享对象让中间件/生命周期按需取用
    const featureServices = {};
    // v0.16.0：群聊摘要 / 群用户人设（挂在 manager 上供 inbound 与中间件共用）
    const groupDigest = new GroupDigest(resolveGroupSummarySettings(config.extras?.groupSummary ?? {}));
    manager.groupDigest = groupDigest;
    manager.groupSummaryEnabled = config.extras?.groupSummary?.enabled === true && config.extras?.groupSummary?.inject !== false;
    manager.personaStore = new PersonaStore({ dir: resolveBotDataDir('persona', config.appId), config: config.extras?.persona ?? {} });
    manager.accountAccess = new AccountAccessService(config, logger, {
        useProfile: options.registerRpc !== false,
        onAccessChanged: options.onAccessChanged,
    });
    // ── 权限隔离（v0.12.0）：三级预设 + 按发送者 OpenID 判定 ──
    const permissions = new PermissionService({
        getPermissions: () => config.permissions,
        getOwnerIds: () => manager.accountAccess?.store?.ownerIds?.() ?? [],
    });
    manager.permissions = permissions;
    const toolGuard = createToolGuard(permissions, makeSenderResolver(manager), {
        appId: config.appId,
        onDenied: (tool, _exec, denied) => appendAudit(config.appId, { action: 'tool.denied', tool, reason: String(denied?.message ?? '').slice(0, 200) }),
    });
    const guardedToolCtx = createPermissionCtx(ctx, toolGuard, { toolSuffix: options.toolSuffix });
    if (options.registerRpc !== false) {
        const onUpdateConfig = (validated) => {
            const ok = updateProfileConfig(validated, getProfileDir() ?? undefined, undefined, undefined);
            if (ok) {
                setImmediate(() => {
                    try {
                        const hmr = ctx.get('hmr');
                        if (hmr?.reconcileProfile) void hmr.runExclusive(() => hmr.reconcileProfile(['im-qqbot'])).catch(() => { });
                    }
                    catch { /* hmr 服务缺席时忽略 */ }
                });
            }
            return ok;
        };
        registerPluginRpc(ctx, CONFIG_RPC_ENDPOINT, createConfigRpcHandler(logger, {
            currentConfig: () => config,
            boundAppId: () => config.appId || null,
            commands: () => describeCommands({ manager, config, logger }),
            modelOptions: createModelOptionsProvider(ctx, logger),
            onUpdateConfig,
        }));
        registerPluginRpc(ctx, ACCOUNT_RPC_ENDPOINT, options.accountRpcHandler ?? createAccountRpcHandler(manager.accountAccess));
    }
    // ── 回合归属：入站登记 + 回合跟踪，出站/提问/审批/发文件共享同一投递目标解析 ──
    const qqInputs = new QqInputRegistry({ ttlMs: inputOriginTtlMs(config.processingTimeoutMs) });
    const turnTracker = createTurnTracker(manager, config, logger, qqInputs);
    const messageRegistry = new MessageRegistry();
    const replyLedger = new ReplyLedger();
    // ── 初始化 QQ Bot SDK ──
    const userAgent = buildUserAgent();
    const bot = new QQBot({
        appId: config.appId,
        appSecret: config.appSecret,
        transport: 'websocket',
        baseUrl: process.env.QQBOT_BASE_URL?.replace(/\/+$/, '') || 'https://api.bot.qq.com',
        tokenBaseUrl: process.env.QQBOT_TOKEN_BASE_URL?.replace(/\/+$/, '') || 'https://api.bot.qq.com',
        userAgent,
        logger,
    });
    logger.info(`QQBot SDK initialized (UA: ${userAgent})`);
    bot.on('connection', (state, previous) => {
        logger.info(`gateway connection: ${previous} → ${state}`);
    });
    // ── 中间件链（v0.16.0：群发言策略 + 防刷/敏感词 + 群摘要记录）──
    setupMiddlewares(bot, config, manager, logger, { isPrimary: options.isPrimary !== false, groupDigest, services: featureServices });
    // ── 入站：经过中间件链后的消息交给 dsh agent ──
    bot.on('message', async (mCtx) => {
        const msg = mCtx.message;
        cacheMsgId(mCtx.replyTarget.scope, mCtx.replyTarget.targetId, mCtx.replyTarget.msgId);
        if (config.debug) {
            logger.debug(`← message (post-middleware): ${JSON.stringify(msg, null, 2).slice(0, 500)}`);
        }
        try {
            if (extras?.shouldBlockInbound?.(mCtx)) return;
        }
        catch { /* 入站拦截失败不影响消息处理 */ }
        try {
            extras?.recordInbound?.(mCtx);
        }
        catch { /* extras 记录失败不影响消息处理 */ }
        await handleInbound(mCtx, manager, config, logger, qqInputs, messageRegistry, { toolSuffix: options.toolSuffix, extras });
    });
    // ── 出站：dsh session/event → QQ 消息 ──
    let toolsRegistry;
    try {
        toolsRegistry = ctx.get('tools');
    }
    catch {
        toolsRegistry = undefined;
    }
    const replyLimiter = new ReplyLimiter({ limit: 4 });
    const autoReplyDecor = (rt) => {
        const replyCfg = config.reply ?? {};
        if (!rt.msgId)
            return undefined;
        const entry = messageRegistry.findByMessageId(rt.scope, rt.targetId, rt.msgId);
        const quoteMessageId = replyCfg.quote !== false ? rt.msgId : undefined;
        const mentionOpenId = rt.scope === 'group' && replyCfg.mention !== false ? entry?.senderId : undefined;
        if (!quoteMessageId && !mentionOpenId)
            return undefined;
        return { mentionOpenId, quoteMessageId };
    };
    // v0.16.0 功能9：消息发送失败重试队列（每个机器人独立目录，落盘重启不丢）
    const retryEnabled = config.extras?.retry?.enabled !== false;
    const retryQueue = new RetryQueue({
        dir: resolveBotDataDir('retry', config.appId),
        logger,
        send: async (payload) => {
            const rt = resolveReplyTarget(payload.target, replyLimiter, true);
            await sendResolvedMarkdown(bot, rt, payload.content, payload.opts || {});
        },
    });
    const sender = {
        sendMarkdown: async (target, content, opts) => {
            const replyCfg = config.reply ?? {};
            const canSplit = opts?.reply === undefined && opts?.keyboard === undefined && replyCfg.split !== false;
            const parts = canSplit ? splitReplyParts(content, replyCfg.splitMax ?? 3) : [content];
            let lastResult;
            for (let i = 0; i < parts.length; i += 1) {
                if (i > 0) {
                    const wait = splitDelayMs(replyCfg.splitDelayMs ?? 600);
                    if (wait > 0)
                        await new Promise((resolve) => setTimeout(resolve, wait));
                }
                const rt = resolveReplyTarget(target, replyLimiter, true);
                const reply = opts?.reply !== undefined ? opts.reply : autoReplyDecor(rt);
                // v0.16.0 功能11：长回复分页带页码
                const partText = parts.length > 1 && replyCfg.pageLabel !== false ? `（${i + 1}/${parts.length}）\n${parts[i]}` : parts[i];
                try {
                    lastResult = await sendResolvedMarkdown(bot, rt, partText, { ...opts, reply });
                }
                catch (err) {
                    if (opts?.keyboard !== undefined || retryEnabled === false)
                        throw err;
                    retryQueue.enqueue({ target: { scope: rt.scope, targetId: rt.targetId, msgId: rt.msgId }, content: partText, opts: {} });
                    logger.warn(`im-qqbot: 文本发送失败，已进入重试队列：${err instanceof Error ? err.message : String(err)}`);
                    return { queued: true };
                }
            }
            return lastResult;
        },
        // v0.16.0 功能4：自动语音回复也遵守当前会话记住的音色/语速偏好
        tryAutoVoice: async (target, text) => {
            const ttsCfg = config.extras?.tts ?? {};
            const vd = config.extras?.voiceDialog ?? {};
            const vdEnabled = vd.enabled === true && vd.autoReply !== false;
            const pendingKey = `${target.scope}:${target.targetId}`;
            const pendingAt = manager.voiceReplyPending?.get?.(pendingKey);
            const vdRequest = vdEnabled && Number.isFinite(pendingAt) && Date.now() - pendingAt <= Math.max(10000, Number(vd.replyTimeoutMs ?? 120000) || 120000);
            if (vdRequest) manager.voiceReplyPending?.delete?.(pendingKey);
            const mode = String(ttsCfg.autoVoice ?? 'off').toLowerCase();
            if (!vdRequest && mode !== 'c2c' && mode !== 'all')
                return false;
            if (!vdRequest && mode === 'c2c' && target.scope !== 'c2c')
                return false;
            if (/```|https?:\/\/|^\s*[#>*\-]|\|/.test(text))
                return false;
            const clean = String(text).replace(/<@!?[^>]+>/g, '').replace(/[*_`~]/g, '').replace(/\s+/g, ' ').trim();
            const maxChars = vdRequest
                ? Math.max(20, Math.min(600, Number(vd.maxChars ?? 120) || 120))
                : Math.max(10, Math.min(300, Number(ttsCfg.autoVoiceMaxChars ?? 60) || 60));
            if (!clean || [...clean].length > maxChars)
                return false;
            try {
                const ttsDir = ttsCfg.outDir || resolveBotDataDir('tts', config.appId);
                const baseSettings = resolveTtsSettings({ ...ttsCfg, outDir: ttsDir });
                const pref = getVoicePref(ttsDir, target);
                const settings = pref ? applyVoicePref(baseSettings, pref) : baseSettings;
                if (settings.limit < [...clean].length)
                    return false;
                const out = await synthesizeTts({ text: clean, provider: settings.provider, voice: settings.voice, speed: settings.speed, tone: settings.tone }, settings, logger);
                await mediaSender.sendVoice(resolveReplyTarget(target, replyLimiter, true), out.path);
                logger.info(`im-qqbot: autoVoice 已发送语音（${out.provider || settings.provider}，${[...clean].length} 字）`);
                return true;
            }
            catch (err) {
                logger.warn(`im-qqbot: autoVoice 合成/发送失败，回退文字：${err instanceof Error ? err.message : String(err)}`);
                return false;
            }
        },
        sendText: (target, content) => sendResolvedText(bot, resolveReplyTarget(target, replyLimiter, true), content),
        openStream: (target) => bot.openStream({
            target: { scope: target.scope, targetId: target.targetId, msgId: target.msgId },
        }),
    };
    const mediaSender = {
        sendImage: (target, source) => bot.sendImage(resolveReplyTarget(target, replyLimiter, false), source),
        sendVideo: (target, source) => bot.sendVideo(resolveReplyTarget(target, replyLimiter, false), source),
        sendVoice: (target, source) => bot.sendVoice(resolveReplyTarget(target, replyLimiter, false), source),
        sendFile: (target, source, opts) => bot.sendFile(resolveReplyTarget(target, replyLimiter, false), source, opts),
    };
    const deliverablesDeliverer = new DeliverablesDeliverer(sender, mediaSender, config, logger);
    const outbound = createOutboundHandler(manager, sender, config, logger, toolsRegistry, deliverablesDeliverer, turnTracker, replyLedger, featureServices.usage);
    const offSessionEvent = ctx.on('session/event', outbound.routeSessionEvent, { global: true });
    const offAssistantStream = ctx.on('agent/assistant-stream', (payload) => {
        const parsed = parseStreamFrame(payload);
        if (parsed !== undefined)
            outbound.routeStreamFrame(parsed.agentId, parsed.delta);
    }, { global: true });
    // ── 问答通道 ──
    const questionChannel = new QuestionChannel(manager, sender, config, logger, turnTracker);
    manager.questionChannel = questionChannel;
    questionChannel.install(ctx);
    // ── 审批通道 ──
    const approvalChannel = new ApprovalChannel(manager, sender, config, logger, turnTracker);
    manager.approvalChannel = approvalChannel;
    approvalChannel.install(ctx);
    // v0.16.0 功能14：投票 / 菜单按钮通道
    const pollChannel = new PollChannel(logger);
    const menuChannel = new MenuChannel(logger);
    manager.pollChannel = pollChannel;
    manager.menuChannel = menuChannel;
    // v0.16.0 功能8：高危工具需管理员点按钮确认（复用审批通道，requireAdmin 只认管理员）
    {
        const secCfg = resolveSecuritySettings(config.extras?.security ?? {});
        const defaultConfirm = ['qqbot_send_file', 'sticker_remove', 'sticker_removeMany', 'sticker_save_image'];
        const confirmList = secCfg.confirmTools.length > 0 ? secCfg.confirmTools : defaultConfirm;
        const suffix = options.toolSuffix ? `_${options.toolSuffix}` : '';
        toolGuard.confirm = async (toolName, args, exec) => {
            if (secCfg.highRiskConfirm !== true)
                return true;
            let bare = String(toolName);
            if (suffix && bare.endsWith(suffix))
                bare = bare.slice(0, -suffix.length);
            if (!confirmList.includes(toolName) && !confirmList.includes(bare))
                return true;
            const who = makeSenderResolver(manager)(exec);
            if (!who)
                return true;
            if (permissions.tierOf?.(who.senderId) === 'admin')
                return true;
            const record = manager.findByAgent?.(exec.agent);
            if (!record || typeof approvalChannel.park !== 'function')
                return false;
            const target = turnTracker.targetFor(record.sessionId) ?? record.replyTarget;
            const outcome = await approvalChannel.park(record, target, {
                toolName: bare,
                reason: `高危工具「${bare}」请求执行（申请人：${who.senderId}），需要管理员在 QQ 里点击「允许一次」。\n参数：${JSON.stringify(args ?? {}).slice(0, 200)}`,
                agent: exec.agent,
                requireAdmin: true,
            });
            appendAudit(config.appId, { action: outcome === 'allowed-once' ? 'tool.confirmed' : 'tool.confirm-rejected', tool: bare, outcome, senderId: who.senderId });
            return outcome === 'allowed-once';
        };
    }
    // ── 按钮点击回调（interaction）：统一分发到问答/审批/投票/菜单通道 ──
    bot.on('interaction', async (_iCtx, event) => {
        const scope = event.scene === 'group' ? 'group' : 'c2c';
        const targetId = scope === 'group' ? (event.group_openid ?? event.user_openid) : event.user_openid;
        cacheEventId(scope, targetId, event.id);
        const matched = await dispatchInteraction(event, manager, sender);
        await bot.acknowledgeInteraction(event.id, matched ? 0 : 3).catch(() => { });
    });
    bot.on('error', (err) => {
        logger.error(`bot error: ${err instanceof Error ? err.message : String(err)}`);
    });
    bot.on('disconnected', (event) => {
        const detail = `code=${event.code}${event.reason ? ` reason=${event.reason}` : ''}`;
        if (event.willReconnect)
            logger.warn(`Bot disconnected (${detail}), reconnecting...`);
        else
            logger.error(`Bot disconnected permanently (${detail}), giving up`);
    });
    bot.on('ready', () => {
        logger.info(`[im-qqbot] Bot ready! appId=${config.appId}`);
    });
    if (options.registerMediaCleanup !== false && config.media.enabled) {
        startMediaCleanup(ctx, config.media.ttlHours, logger);
    }
    // ── 工具注册 ──
    let extras;
    let reminderService;
    let subscriptionService;
    if (options.registerTools !== false) {
        ensureVisionInputModal(config.vision, logger);
        const stickerLabelModel = config.extras?.sticker;
        if (stickerLabelModel?.labelProvider && stickerLabelModel?.labelModel) {
            ensureVisionInputModal({ enabled: true, provider: stickerLabelModel.labelProvider, model: stickerLabelModel.labelModel }, logger);
        }
        registerDescribeImageTool(guardedToolCtx, config.vision, logger);
        registerSendFileTool(guardedToolCtx, mediaSender, manager, config, logger, turnTracker, options.toolSuffix);
        registerReplyTool(guardedToolCtx, sender, manager, config, logger, turnTracker, messageRegistry, replyLedger, options.toolSuffix);
        const reminderCfg = resolveReminderSettings({ ...(config.extras?.reminder ?? {}), dir: config.extras?.reminder?.dir || resolveBotDataDir('reminders', config.appId) });
        reminderService = new ReminderService({ dir: reminderCfg.dir, send: (target, text) => sender.sendMarkdown({ scope: target.scope, targetId: target.targetId }, text), logger });
        if (reminderCfg.enabled) {
            reminderService.start(reminderCfg.tickMs);
            registerReminderTools(guardedToolCtx, reminderService, manager, logger, turnTracker, options.toolSuffix);
        }
        // v0.16.0 功能14：投票 / 菜单工具
        registerInteractionTools(guardedToolCtx, { sender, pollChannel, menuChannel, manager, turnTracker, logger }, options.toolSuffix);
        // v0.16.0 功能3：定时订阅播报（天气 / RSS / GitHub / 新闻）
        const subCfg = resolveSubscriptionSettings({ ...(config.extras?.subscriptions ?? {}), dir: config.extras?.subscriptions?.dir || resolveBotDataDir('subscriptions', config.appId) });
        subscriptionService = new SubscriptionService({ dir: subCfg.dir, send: (target, text) => sender.sendMarkdown({ scope: target.scope, targetId: target.targetId }, text), logger });
        if (subCfg.enabled) {
            subscriptionService.start(subCfg.tickMs);
            registerSubscriptionTools(guardedToolCtx, subscriptionService, manager, logger, turnTracker, options.toolSuffix);
        }
        try {
            extras = await registerExtras(guardedToolCtx, config, logger, { manager, bot, sender, mediaSender, turnTracker, permissions, services: featureServices, toolSuffix: options.toolSuffix || '' });
        }
        catch (err) {
            logger.warn(`im-qqbot: extras 初始化失败: ${err instanceof Error ? err.message : String(err)}`);
        }
    }
    // v0.18.0 用量费用面板：统计每次 assistant/message 上报的 Token（回调按需读取 featureServices.usage）
    const offUsageEvent = ctx.on('session/event', (session, event) => {
        try { featureServices.usage?.recordEvent?.(session, event); } catch { /* 统计失败不影响会话 */ }
    }, { global: true });
    // v0.16.0 功能16：注册到任务面板注册表（提醒 + 订阅 + 待重试发送）
    if (retryEnabled)
        retryQueue.start(5000);
    const jobsEntry = {
        reminderService,
        subscriptionService,
        retryQueue,
        get aiJobService() { return featureServices.aiJobs; },
        get briefingService() { return featureServices.briefing; },
        get usageTracker() { return featureServices.usage; },
        get pluginHubService() { return featureServices.pluginHub; },
        get translateService() { return featureServices.translate; },
        get groupReportService() { return featureServices.groupReport; },
        get opsService() { return featureServices.ops; },
        get mediaSender() { return mediaSender; },
    };
    featureServices.retryQueue = retryQueue;
    registerBotJobs(config.appId, jobsEntry);
    // ── 生命周期 ──
    let disposed = false;
    let retryTimer;
    const sleep = (ms) => new Promise((resolve) => {
        retryTimer = setTimeout(() => {
            retryTimer = undefined;
            resolve();
        }, ms);
    });
    const BACKOFF_MS = [1000, 2000, 4000, 8000, 16000, 30000];
    const runStartLoop = async () => {
        for (let attempt = 0; attempt < BACKOFF_MS.length; attempt++) {
            if (disposed)
                return;
            try {
                await bot.start();
                return;
            }
            catch (err) {
                if (disposed)
                    return;
                logger.error(`Bot start failed (attempt ${attempt + 1}/${BACKOFF_MS.length}): ${err instanceof Error ? err.message : String(err)}`);
                connection?.recordStartFailure(err);
                await sleep(BACKOFF_MS[attempt]);
            }
        }
    };
    const cleanup = async () => {
        if (disposed)
            return;
        disposed = true;
        if (retryTimer !== undefined) {
            clearTimeout(retryTimer);
            retryTimer = undefined;
        }
        logger.info('Shutting down');
        offSessionEvent();
        offAssistantStream();
        try { offUsageEvent(); } catch { /* ignore */ }
        questionChannel.uninstall();
        unregisterBotJobs(config.appId, jobsEntry);
        retryQueue.stop();
        subscriptionService?.stop?.();
        reminderService?.stop?.();
        featureServices.aiJobs?.stop?.();
        featureServices.briefing?.stop?.();
        await manager.disposeAll();
        try { await bot.stop?.(); } catch { /* ignore */ }
        // 主机器人停止（插件整体停用/重载）时，兜底终止所有仍活动的按需子进程
        if (options.registerRpc !== false) {
            try { killAllChildProcesses(); } catch { /* ignore */ }
        }
    };
    ctx.effect(() => {
        logger.info(`Starting bot (appId=${config.appId})`);
        connection?.attach(bot);
        void runStartLoop();
        return cleanup;
    }, options.effectKey ?? 'im-qqbot.lifecycle');
    return { bot, manager, config, stop: cleanup };
}