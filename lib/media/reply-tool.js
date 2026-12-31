/**
 * 内置 qqbot_reply 工具（v0.14.0）——「引用指定消息 + @ 指定人 + 逐条回复」。
 *
 * 典型场景：群里多人同时发言/多条消息排队合并进来，AI 需要一条一条地分别回复每个人：
 *   第 1 次 qqbot_reply({ to: "张三", text: "..." })  → 单独一条消息，开头 @张三 并引用张三刚才那条消息
 *   第 2 次 qqbot_reply({ to: "李四", text: "..." })  → 单独一条消息，开头 @李四 并引用李四刚才那条消息
 *
 * 目标解析顺序：
 *   - message_id：按消息 ID（完整或前缀）定位要引用的那条消息（QQ 平台拒绝引用时会自动去掉引用重发）；
 *   - to：被回复人的昵称 / openid / 前缀（按当前会话最近消息登记表查此人最近一条消息）；
 *   - 都省略：引用当前触发消息（本轮 inbound 的那条）。
 *
 * 每次调用只发一条消息；返回里带 to / mention / quoted，方便模型确认。
 */
export const REPLY_TOOL_NAME = 'qqbot_reply';

const DESCRIPTION = 'Send ONE QQ reply message that quotes a specific message and @-mentions its sender. '
    + 'Use this when several people/messages need separate answers in a busy group chat: call it once per person/point, '
    + 'one short reply each — every call sends its own separate message, automatically @-mentions the target sender in groups '
    + 'and quotes their message (message_reference). Parameters: text (required) is the reply body; '
    + 'to (optional) is the nickname or openid of the person you are answering (omit = the person who just messaged you); '
    + 'message_id (optional) quotes an exact earlier message id/prefix instead of the person\'s latest message; '
    + 'quote / mention (optional booleans) override the default on/off for this single reply. '
    + 'Do NOT also write the same reply text (or any normal answer text) in the same assistant message as the qqbot_reply call, and after the tool succeeds do NOT write a closing summary such as "已回复…" — end the turn silently. Only use normal text for content not sent via qqbot_reply.';

/** 解析显式 target（"c2c:openid" / "group:openid"），非法返回 undefined */
function parseTarget(input) {
    const idx = input.indexOf(':');
    if (idx <= 0)
        return undefined;
    const scope = input.slice(0, idx);
    const targetId = input.slice(idx + 1);
    if (!targetId || (scope !== 'c2c' && scope !== 'group'))
        return undefined;
    return { scope, targetId };
}

function currentTarget(agent, manager, targets) {
    const agentId = agent?.id;
    let fromTurn;
    if (targets !== undefined && typeof agentId === 'string' && agentId !== '') {
        fromTurn = targets.targetFor(agentId);
    }
    return fromTurn ?? manager.findByAgent(agent)?.replyTarget;
}

function senderLabel(entry) {
    if (!entry)
        return '';
    return entry.senderName || entry.senderId || '';
}

/**
 * 纯函数：根据入参 + 最近消息登记表，算出这次回复的发送计划。
 * @returns {{ target: object, entry: object|undefined, quoteMessageId: string|undefined, mentionOpenId: string|undefined, to: string }}
 */
export function planReply({ baseTarget, args, config, registry }) {
    const scope = baseTarget.scope;
    const peerId = baseTarget.targetId;
    const replyCfg = config?.reply ?? {};
    let entry;
    if (typeof args.message_id === 'string' && args.message_id.trim() !== '') {
        entry = registry.findByMessageId(scope, peerId, args.message_id.trim());
        if (entry === undefined)
            throw new Error(`qqbot_reply: 找不到消息 ${args.message_id.trim()}（可能已过期）。可省略 message_id，改用 to 指定人，或不传 to 直接回复当前消息。`);
    }
    else if (typeof args.to === 'string' && args.to.trim() !== '') {
        entry = registry.findBySender(scope, peerId, args.to.trim());
        if (entry === undefined) {
            const names = registry.senders(scope, peerId, 8).map((s) => s.senderName ? `${s.senderName}(${s.senderId.slice(0, 8)}…)` : s.senderId.slice(0, 8) + '…');
            throw new Error(`qqbot_reply: 没找到「${args.to.trim()}」最近发的消息。${names.length > 0 ? `当前会话最近发过言的有：${names.join('、')}` : '当前会话最近没有可引用的消息，可省略 to 直接回复当前消息。'}`);
        }
    }
    else {
        entry = (baseTarget.msgId ? registry.findByMessageId(scope, peerId, baseTarget.msgId) : undefined) ?? registry.latest(scope, peerId);
    }
    const wantMention = typeof args.mention === 'boolean' ? args.mention : replyCfg.mention !== false;
    const wantQuote = typeof args.quote === 'boolean' ? args.quote : replyCfg.quote !== false;
    const quoteMessageId = wantQuote ? (entry?.messageId || baseTarget.msgId || undefined) : undefined;
    const mentionOpenId = wantMention && scope === 'group' ? (entry?.senderId || undefined) : undefined;
    // 工具里也可以显式传 target 覆盖（"group:openid" / "c2c:openid"）
    let target = { ...baseTarget };
    if (typeof args.target === 'string' && args.target.trim() !== '') {
        const parsed = parseTarget(args.target.trim());
        if (parsed === undefined)
            throw new Error(`qqbot_reply: target 格式错误，需要 c2c:openid 或 group:openid，收到: ${args.target}`);
        target = { ...parsed };
    }
    return { target, entry, quoteMessageId, mentionOpenId, to: senderLabel(entry) };
}

export function registerReplyTool(ctx, sender, manager, config, logger, targets, registry, ledger, suffix) {
    try {
        ctx.inject(['tools'], (scopedCtx) => {
            try {
                registerReplyToolWhenReady(scopedCtx, sender, manager, config, logger, targets, registry, ledger, suffix);
            }
            catch (err) {
                logger.warn(`im-qqbot: qqbot_reply 工具注册失败: ${err instanceof Error ? err.message : String(err)}`);
            }
        });
    }
    catch (err) {
        logger.warn(`im-qqbot: tools 服务不可用，${suffix ? `qqbot_reply_${suffix}` : REPLY_TOOL_NAME} 工具未注册: ${err instanceof Error ? err.message : String(err)}`);
    }
}

function registerReplyToolWhenReady(ctx, sender, manager, config, logger, targets, registry, ledger, suffix) {
    const TOOL_NAME = suffix ? `qqbot_reply_${suffix}` : REPLY_TOOL_NAME;
    const tools = ctx.get('tools');
    if (!tools?.register) {
        logger.warn(`im-qqbot: tools 服务不可用，${TOOL_NAME} 工具未注册`);
        return;
    }
    const definition = {
        name: TOOL_NAME,
        description: DESCRIPTION,
        parameters: {
            type: 'object',
            properties: {
                text: { type: 'string', description: 'Reply body text for this single message (plain text or QQ markdown). One short reply per call.' },
                to: { type: 'string', description: 'Optional: nickname or openid of the person you are replying to. Their latest message in this conversation will be quoted and (in groups) they will be @-mentioned. Omit to reply to the person who just sent the current message.' },
                message_id: { type: 'string', description: 'Optional: exact message id (or a unique id prefix) to quote. Takes precedence over `to`.' },
                quote: { type: 'boolean', description: 'Optional: true = quote the target message, false = do not quote. Defaults to the plugin reply.quote setting (usually true in groups).' },
                mention: { type: 'boolean', description: 'Optional: true = @ the target sender in a group, false = no @. Defaults to the plugin reply.mention setting (usually true in groups).' },
                target: { type: 'string', description: 'Optional override: "group:openid" or "c2c:openid". Usually omit to reply in the current conversation.' },
            },
            required: ['text'],
            additionalProperties: false,
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    sent: { type: 'boolean' },
                    to: { type: 'string' },
                    mentioned: { type: 'boolean' },
                    quoted: { type: 'boolean' },
                    messageId: { type: 'string' },
                },
                required: ['sent', 'to', 'mentioned', 'quoted'],
                additionalProperties: false,
            },
            render: (_args, value) => {
                const v = value;
                const extra = [
                    v.mentioned ? '已@' : '',
                    v.quoted ? '已引用' : '',
                ].filter(Boolean).join('、');
                return [{ type: 'text', text: `已单独发送${v.to ? `回复 ${v.to}` : ''}${extra ? `（${extra}）` : ''}` }];
            },
        },
        async execute(args, exec) {
            const text = typeof args.text === 'string' ? args.text : '';
            if (text.trim() === '')
                throw new Error('qqbot_reply: `text` 不能为空');
            const baseTarget = currentTarget(exec?.agent, manager, targets);
            if (baseTarget === undefined)
                throw new Error('qqbot_reply: 无法确定当前 QQ 会话，请在 QQ 会话回合里使用');
            const plan = planReply({ baseTarget, args, config, registry });
            if (plan.target.scope !== baseTarget.scope || plan.target.targetId !== baseTarget.targetId) {
                // 显式 target 覆盖时不带当前会话的 msgId 锚点
                plan.target = { scope: plan.target.scope, targetId: plan.target.targetId };
            }
            const reply = { mentionOpenId: plan.mentionOpenId, quoteMessageId: plan.quoteMessageId };
            const sentTarget = { ...plan.target, quoteMessageId: plan.quoteMessageId };
            const result = await sender.sendMarkdown(sentTarget, text, { reply });
            const sessionId = manager.findByAgent(exec?.agent)?.sessionId ?? (typeof exec?.agent?.id === 'string' ? exec.agent.id : undefined);
            if (typeof sessionId === 'string')
                ledger?.record(sessionId, text);
            const messageId = typeof result?.id === 'string' ? result.id : '';
            logger.info?.(`im-qqbot: qqbot_reply 已发送 → ${plan.target.scope}:${plan.target.targetId} to=${plan.to || '-'} mention=${Boolean(plan.mentionOpenId)} quote=${Boolean(plan.quoteMessageId)}`);
            return {
                sent: true,
                to: plan.to,
                mentioned: Boolean(plan.mentionOpenId),
                quoted: Boolean(plan.quoteMessageId),
                ...(messageId ? { messageId } : {}),
            };
        },
    };
    tools.register(definition);
    logger.info(`im-qqbot: ${TOOL_NAME} 工具已注册（逐条回复：@ 指定人 + 引用指定消息）`);
}