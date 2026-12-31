import { errorHandler, messageFilter, accessPolicy, mentionGate, contentSanitizer, rateLimiter, slashCommand, typingIndicator, quoteRef, historyBuffer, envelopeFormatter, } from '@tencent-connect/qqbot-nodejs';
import { buildCommandList } from "../commands/index.js";
import { attachmentProcessor } from "../middleware/attachment.js";
import { questionAnswer } from "../middleware/question-answer.js";
import { createMessageHandlingMiddleware } from "../middleware/message-handling.js";
import { getHistoryStore, historyGroupKey } from "../features/history-store.js";
import { messageSenderName } from "../shared/message-sender-name.js";
import { AbuseGuard, resolveSecuritySettings } from "../security/abuse-guard.js";
import { GroupPolicyGate } from "../features/group-policy.js";
import { appendAudit } from "../security/audit-log.js";
export function setupMiddlewares(bot, config, manager, logger, options = {}) {
    // 配置冲突是设置页的并发写入保护，不应作为 QQ 消息处理错误冒泡到 SDK
    // 的 errorHandler（那会把内部错误原文发到群里）。消息路径读取失败时
    // 退回当前 fiber 持有的 config.access，设置页仍会照常提示刷新。
    const currentAccess = () => {
        try {
            return manager.accountAccess?.currentAccess() ?? config.access;
        }
        catch (error) {
            logger.warn?.(`im-qqbot: 读取访问设置失败，使用当前配置: ${error instanceof Error ? error.message : String(error)}`);
            return config.access;
        }
    };
    // 1. 错误兜底（最外层洋葱皮）
    bot.use(errorHandler());
    // 2. 消息过滤：bot 回声 + 消息去重
    bot.use(messageFilter({ skipSelfEcho: false }));
    // resolveConfig 读取实时 config：多机器人管理器 configSet 原地改 requireMention 后立即生效，无需重启。
    // 群聊「被叫到」判定：QQ @ 机器人，或正文直接叫它的名字（大肥鱼 / 大肥鱼DeepSeek / 肥鱼）；
    // 斜杠命令放行，避免群里不 @ 就完全用不了命令。未被叫到的群消息只记录为上下文，不唤起模型。
    const callNames = ['大肥鱼deepseek', '大肥鱼', '肥鱼'];
    const mention = mentionGate({
        resolveConfig: () => ({ requireMentionInGroup: config.requireMention }),
        isImplicitMention: (ctx) => {
            if (ctx.message.kind !== 'group')
                return false;
            const text = String(ctx.message.content ?? '').trim();
            if (!text)
                return false;
            if (text.startsWith('/'))
                return true;
            const lower = text.toLowerCase();
            return callNames.some((name) => lower.includes(name));
        },
    });
    const limit = rateLimiter();
    // 有效网页邀请是加白入口，必须先于访问控制；普通消息仍走下方策略。
    bot.use(async (ctx, next) => {
        try {
            if (manager.permissions?.isBlocked?.(ctx.message.senderId)) {
                ctx.stop('permission:blocked');
                return;
            }
        }
        catch { /* ignore */ }
        const service = manager.accountAccess;
        const content = ctx.message.content
            .replaceAll(`<@!${config.appId}>`, '').replaceAll(`<@${config.appId}>`, '').trim();
        if (!service || !content || content.length > 32 || !service.isActivePairCode(content)) {
            await next();
            return;
        }
        await mention(ctx, async () => limit(ctx, async () => {
            try {
                const result = service.beginClaimFromMessage(ctx.replyTarget.scope, ctx.replyTarget.targetId, content, ctx.message.senderId, messageSenderName(ctx.message));
                await ctx.bot.sendText(ctx.replyTarget, result.message);
            }
            catch (err) {
                logger.error(`im-qqbot: 认领处理失败: ${err instanceof Error ? err.message : String(err)}`);
                try {
                    await ctx.bot.sendText(ctx.replyTarget, '⚠️ 认领处理失败，请稍后重试。');
                }
                catch { /* reply best-effort */ }
            }
            ctx.stop('claim-result');
        }));
    });
    // 3. 访问控制（空名单 = 拒绝所有人，fail-closed）
    bot.use((ctx, next) => {
        const access = currentAccess();
        return accessPolicy({
            c2c: { mode: access.c2cMode, allow: access.c2cAllow },
            group: { mode: access.groupMode, allow: access.groupAllow },
            onBlock: (_ctx, reason) => { if (config.debug)
                logger.debug('Access blocked: ' + reason); },
        })(ctx, next);
    });
    // 3.2 v0.20.0：用户管理黑名单——名单内用户的消息在准入后直接丢弃（斜杠命令/工具另有兜底拒绝）
    bot.use((ctx, next) => {
        try {
            if (manager.permissions?.isBlocked?.(ctx.message.senderId)) {
                if (config.debug)
                    logger.debug?.(`permission blocked: sender=${ctx.message.senderId}`);
                ctx.stop('permission:blocked');
                return;
            }
        }
        catch { /* 权限服务异常不阻断正常消息 */ }
        return next();
    });
    // 3.5 v0.16.0：群发言策略（功能1）+ 防刷/黑名单/敏感词（功能7、8）
    const security = resolveSecuritySettings(config.extras?.security ?? {});
    const abuse = new AbuseGuard(security);
    const policyGate = new GroupPolicyGate(config.extras?.groupPolicy ?? {}, { appId: config.appId, isPrimary: options.isPrimary !== false });
    const policyLog = (action, detail) => { if (security.auditLog !== false) appendAudit(config.appId, { action, ...detail }); };
    bot.use(async (ctx, next) => {
        const verdictPolicy = policyGate.check({ message: ctx.message });
        if (!verdictPolicy.allow) {
            if (config.debug) logger.debug?.(`group-policy skip: ${verdictPolicy.reason} group=${ctx.message.groupOpenid ?? ''}`);
            ctx.stop(`group-policy:${verdictPolicy.reason}`);
            return;
        }
        const senderId = ctx.message.senderId;
        const text = String(ctx.message.content ?? '');
        const verdict = abuse.check({ senderId, text });
        if (verdict.action === 'drop') {
            if (verdict.reason === 'blocked-word' || verdict.reason === 'blacklist') policyLog('inbound.blocked', { senderId, reason: verdict.reason, groupId: ctx.message.groupOpenid ?? '' });
            if (verdict.notify && verdict.reason === 'blocked-word') {
                const now = Date.now();
                if (now - (abuse.lastBlockedNotify.get(senderId) ?? 0) > 10_000) {
                    abuse.lastBlockedNotify.set(senderId, now);
                    try { await ctx.bot.sendText(ctx.replyTarget, '⚠️ 消息包含不当内容，已被拦截。'); } catch { /* best-effort */ }
                }
            }
            ctx.stop(`abuse:${verdict.reason}`);
            return;
        }
        if (verdict.action === 'delay') {
            logger.info?.(`im-qqbot: 新陌生人首条消息延迟 ${Math.round(verdict.delayMs / 1000)}s 处理 sender=${senderId}`);
            await new Promise((resolve) => setTimeout(resolve, Math.min(verdict.delayMs, 30_000)));
        }
        await next();
    });
    // 4. 群历史缓冲 — 放在门控之前，确保所有消息（含未 @bot）都计入上下文
    //    store 走共享单例（getHistoryStore），groupKey 带 appId 前缀，供回复后清空
    bot.use(historyBuffer({
        limit: config.historyLimit,
        store: getHistoryStore(),
        recordOnSkip: true,
        groupKey: (ctx) => {
            const gid = ctx.message.groupOpenid;
            if (ctx.message.kind !== 'group' || !gid)
                return undefined;
            return historyGroupKey(config.appId, gid);
        },
    }));
    // 5. 群聊摘要 / 智能纪要记录 — 放在「是否叫到机器人」门控之前，确保所有群消息都进入上下文与纪要
    bot.use(async (ctx, next) => {
        try {
            if (ctx.message.kind === 'group' && ctx.message.groupOpenid) {
                const rawText = String(ctx.message.content ?? '');
                const cleanText = rawText.replace(/<@!?[^>]+>/g, '').replace(/\s+/g, ' ').trim();
                const entry = { at: Number(ctx.message.timestamp) || Date.now(), senderId: ctx.message.senderId, senderName: messageSenderName(ctx.message) ?? ctx.message.senderName, text: cleanText || rawText };
                options.groupDigest?.push(`${config.appId}:${ctx.message.groupOpenid}`, entry);
                options.services?.groupReport?.record?.(ctx.message.groupOpenid, entry);
            }
        }
        catch { /* 摘要记录失败不影响消息 */ }
        await next();
    });
    // 5.5 群聊 @bot / 叫名字 门控（requireMention=true 时，未被叫到的消息不唤起模型、也不输出任何旁白）
    bot.use(mention);
    // 6. 内容清洗（去 @marker、表情标签、多余空白）
    bot.use(contentSanitizer({
        parseFaceTags: true,
    }));
    // 7. 三层限流（sender / group / global）
    bot.use(limit);
    // 8. 斜杠命令（在 concurrencyGuard 之前，命令匹配后不排队直接响应）
    const slash = slashCommand({
        // 关闭 autoHelp：help 命令由 qqbot 注册为 /bot-help，
        // 避免 SDK 再自动注册一个无前缀的 /help 造成重复
        autoHelp: false,
        commands: buildCommandList({ manager, config, logger }),
    });
    bot.use(slash.middleware);
    bot.use(async (ctx, next) => {
        if (ctx.message.content.trim().startsWith('/')) {
            let error = '斜杠命令服务尚未就绪。';
            try {
                error = manager.accountAccess ? manager.accountAccess.commandAccessError(ctx.message.senderId) : '斜杠命令服务尚未就绪。';
            }
            catch (cause) {
                logger.warn?.(`im-qqbot: 命令权限检查失败: ${cause instanceof Error ? cause.message : String(cause)}`);
                error = config.debug ? '命令权限检查失败，请刷新配置后重试。' : '命令暂不可用，请稍后重试。';
            }
            await ctx.bot.sendText(ctx.replyTarget, error ?? '未知命令，请发送 /bot-help 查看可用命令。');
            ctx.stop(error ? 'slash-command-access-denied' : 'unknown-command');
            return;
        }
        await next();
    });
    // 8.5. 待答问题截获（在 concurrencyGuard 之前，答案消息不排队直接作答）
    bot.use(questionAnswer(manager));
    // 9. 消息处理方式：排队（同 peer 串行 + 忙时缓冲合并）／插话（不串行直通）
    //    斜杠命令与待答问题在上方，不受影响。插话模式不挂守卫，消息直接抵达
    //    handleInbound 后由 agent.steer() 补充到当前任务。
    const handling = createMessageHandlingMiddleware(config);
    if (handling)
        bot.use(handling);
    // 10. C2C 输入状态指示
    bot.use(typingIndicator());
    // 11. 引用消息解析（记录 + 解析被引用原文）
    bot.use(quoteRef({
        maxSize: 500,
        preferMsgElements: true,
    }));
    // 11.5. 附件下载（file 附件下载到本地，供 @提及 / 工具访问）
    bot.use(attachmentProcessor(config, logger));
    // 12. 上下文组装（将 history + quote + sender 组成 envelope）
    bot.use(envelopeFormatter({
        historyLimit: config.historyLimit,
        includeQuote: true,
        includeSender: true,
    }));
}
//# sourceMappingURL=middleware-setup.js.map
