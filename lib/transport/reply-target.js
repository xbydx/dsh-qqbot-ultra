/**
 * 出站回复目标解析与发送 — 被动回复三级兜底 + msg_id/event_id 区分。
 *
 * 从 gateway 层抽离，保持 bootstrap 只做组装。三级兜底：
 *   1. 优先显式 target.msgId；
 *   2. 超频/过期后，用缓存里「最近一条未超频未过期」的 target；
 *   3. 全部候选都超频/过期，才降级为主动推送（proactive）。
 */
import { MsgType } from '@tencent-connect/qqbot-nodejs';
import { getCachedReplyIds } from "./msgid-cache.js";
/**
 * 解析被动回复目标。
 *
 * 显式 msgId 须经 cache 确认未超平台被动窗口（群 5min/私聊 30min），
 * 否则跳过（延迟投递携带的旧 id 会被平台 40034005 拒绝）。
 *
 * @param allowEvent 是否允许返回互动事件 eventId。markdown 发送支持 event_id
 *   （bot.send 的 extra），传 true；文件发送 SDK 暂不支持 event_id，传 false
 *   跳过 event 候选，降级为 msg 候选或主动推送。
 */
export function resolveReplyTarget(target, limiter, allowEvent) {
    // 主动推送不占用、也不复用被动回复额度
    if (target.forceProactive) {
        return { scope: target.scope, targetId: target.targetId };
    }
    const cached = getCachedReplyIds(target.scope, target.targetId);
    const explicitMsgId = target.msgId;
    const candidates = [];
    // 显式 id 在 cache TTL 内（未超平台被动窗口）才置顶优先，否则跳过
    if (explicitMsgId !== undefined && cached.some((c) => c.id === explicitMsgId)) {
        candidates.push({ kind: 'msg', id: explicitMsgId });
    }
    for (const c of cached) {
        if (c.id === explicitMsgId)
            continue; // undefined 时恒 false，安全
        candidates.push(c);
    }
    for (const c of candidates) {
        if (c.kind === 'event' && !allowEvent)
            continue;
        if (limiter.checkLimit(c.id).allowed) {
            limiter.record(c.id);
            if (c.kind === 'event') {
                return { ...target, msgId: undefined, eventId: c.id };
            }
            return { ...target, msgId: c.id, eventId: undefined };
        }
    }
    return { ...target, msgId: undefined, eventId: undefined };
}
/**
 * 发送 markdown：区分 msg_id 与 event_id。
 * 带 eventId 时通过 bot.send 的 extra 填 event_id（SDK sendMarkdown 不支持）；
 * 否则走 bot.send 显式填 msg_id。
 *
 * v0.14.0：支持「引用指定消息 + @ 指定人」——
 *   opts.reply.mentionOpenId：群聊正文开头加 `<@!openid>`（QQ 群消息 @ 成员格式）；
 *   opts.reply.quoteMessageId：body.message_reference={ message_id }（引用消息，带 ignore_get_message_error）；
 * 引用发送失败时自动去掉引用重试一次，避免因旧消息过期/平台限制导致整条回复丢失。
 */
export async function sendResolvedMarkdown(bot, target, content, opts) {
    const mention = typeof opts?.reply?.mentionOpenId === 'string' ? opts.reply.mentionOpenId.trim() : '';
    const quoteId = typeof opts?.reply?.quoteMessageId === 'string' ? opts.reply.quoteMessageId.trim() : '';
    let text = content;
    if (mention && target.scope === 'group' && !text.startsWith(`<@!${mention}>`) && !text.startsWith(`<@${mention}>`)) {
        text = `<@!${mention}> ${text}`;
    }
    const build = (withQuote) => {
        const messageReference = withQuote && quoteId ? { message_id: quoteId, ignore_get_message_error: true } : undefined;
        if (target.eventId) {
            return bot.send({
                target: { scope: target.scope, targetId: target.targetId, msgId: undefined },
                msgType: MsgType.MARKDOWN,
                markdown: { content: text },
                keyboard: opts?.keyboard,
                ...(messageReference ? { messageReference } : {}),
                extra: { event_id: target.eventId },
            });
        }
        return bot.send({
            target: { scope: target.scope, targetId: target.targetId, msgId: target.msgId },
            msgType: MsgType.MARKDOWN,
            markdown: { content: text },
            keyboard: opts?.keyboard,
            ...(messageReference ? { messageReference } : {}),
        });
    };
    const useQuote = Boolean(quoteId && target.msgId);
    try {
        return await build(useQuote);
    }
    catch (err) {
        if (!useQuote)
            throw err;
        // 引用目标过期/平台拒绝引用：去掉 message_reference 兜底重发（@ 保留）
        return build(false);
    }
}
/**
 * 发送纯文本消息（msg_type=0，content 字段）。
 *
 * 与 sendMarkdown 区分：QQ 的内嵌格式（如系统表情 `<emoji:id>`）只在 content 中生效，
 * markdown 消息（msg_type=2）里写这些标记不会解析。SDK 的 sendText 在开启 markdownSupport
 * 时会自动改发 markdown，所以这里必须用 bot.send 显式指定 MsgType.TEXT。
 */
export function sendResolvedText(bot, target, content) {
    const resolved = { scope: target.scope, targetId: target.targetId };
    if (target.msgId)
        resolved.msgId = target.msgId;
    if (target.eventId)
        resolved.eventId = target.eventId;
    return bot.send({
        target: resolved,
        msgType: MsgType.TEXT,
        content,
    });
}
//# sourceMappingURL=reply-target.js.map