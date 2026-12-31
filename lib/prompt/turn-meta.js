export const TURN_META_CONTEXT_NAME = 'qqbot:turn-meta';
export const TURN_META_ORDER = 100;
/** 相对时间：历史或未知返回空串，刚刚/近未来返回"刚刚"，否则 N 秒/分钟/小时/天前。 */
export function relTime(at, now) {
    if (at === undefined || now === undefined || !Number.isFinite(at) || !Number.isFinite(now))
        return '';
    const diff = Math.max(0, Math.floor((now - at) / 1000));
    if (diff < 60)
        return '刚刚';
    if (diff < 3600)
        return `${Math.floor(diff / 60)} 分钟前`;
    if (diff < 86400)
        return `${Math.floor(diff / 3600)} 小时前`;
    return `${Math.floor(diff / 86400)} 天前`;
}
/** 消息发出时刻的本地时间（HH:mm），仅在有 at 时给出。 */
export function clockOf(at) {
    if (at === undefined || !Number.isFinite(at))
        return '';
    const d = new Date(at);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
}
/**
 * 生成本轮元信息文本；无有效信息时返回空串（空 section 会被丢弃）。
 *
 * 第一行必须是「当前场景」：群聊/私聊只由 QQ 事件本身决定（msg.kind），
 * 并且每轮重新生成。旧会话历史里可能残留旧版人设写死的「场合：群聊」等标注，
 * 因此这里明确声明本段才是当前事实，避免模型拿历史/人设里的场景当现况。
 */
export function turnMetaText(meta) {
    if (!meta || (meta.scope !== 'group' && meta.scope !== 'c2c'))
        return '';
    const isGroup = meta.scope === 'group';
    const parts = [];
    parts.push('【当前 QQ 会话场景 · 实时信息】');
    parts.push(isGroup
        ? '当前场景：QQ 群聊（多人群聊，不是私聊）'
        : '当前场景：QQ 私聊（一对一的私聊，不是群聊）');
    const scene = typeof meta.sceneName === 'string' ? meta.sceneName.trim() : '';
    if (isGroup) {
        parts.push(`所在群：${scene ? `「${scene}」` : '群名称未知（QQ 平台未向机器人提供）'}${meta.peerId ? `；群 openid：${meta.peerId}` : ''}`);
    }
    else {
        parts.push(`聊天对象：${scene ? `「${scene}」` : '昵称未知（QQ 平台未向机器人提供）'}${meta.peerId ? `；对方 openid：${meta.peerId}` : ''}`);
    }
    const who = meta.senderName ? (meta.senderId ? `${meta.senderName}（QQ ${meta.senderId}）` : meta.senderName) : (meta.senderId ? `QQ ${meta.senderId}` : '');
    if (who)
        parts.push(`发送者：${who}`);
    if (isGroup && meta.mentioned)
        parts.push(`@：${meta.senderName ? `「${meta.senderName}」` : '本轮消息'} @ 了你`);
    const rel = relTime(meta.at, meta.now);
    const clock = clockOf(meta.at);
    if (rel)
        parts.push(clock ? `时间：${clock}（${rel}）` : `时间：${rel}`);
    if (isGroup && meta.unread !== undefined && meta.unread > 0)
        parts.push(`待处理消息：${meta.unread} 条`);
    // v0.14.0：引用/@/逐条回复指引（工具由插件注册；模型据此在多人多条消息时逐人逐条回复）
    // v0.15.2：额外机器人的工具名带 _<appId后缀>，这里按当前机器人的实际名称提示模型
    const replyTool = meta.toolSuffix ? `qqbot_reply_${meta.toolSuffix}` : 'qqbot_reply';
    if (isGroup) {
        parts.push(`回复方式：普通正文回复会自动 @ 并引用触发你的那条消息；若同时有多个人/多条消息需要分别回复，请逐条回复——对每个人各调用一次 ${replyTool}({ to: "对方昵称或openid", text: "回复内容" })，每次只发一条、会自动 @ 并引用对应那人的消息。调用 ${replyTool} 时，同一条回复里不要再写普通正文或重复文字，调用成功后直接结束本轮，不要输出「已回复…」之类旁白；已用 ${replyTool} 发过的内容也不要再写进普通正文。`);
    }
    else {
        parts.push(`回复方式：想连续说几句或回复之前某条消息时，可用 ${replyTool}({ text: "回复内容", to: "对方昵称" }) 逐条单独发送（自动引用对应消息）。调用 ${replyTool} 时，同一条回复里不要再写普通正文或重复文字，调用成功后直接结束本轮，不要输出「已回复…」之类旁白；已用 ${replyTool} 发过的内容不要再写进普通正文。`);
    }
    parts.push(`场景说明：以上「当前场景」由 QQ 插件根据本轮真实消息生成，是判断当前聊天场景的唯一依据。历史消息、旧人设或旧提示词中若残留「场合：群聊」「场合：私聊」或相反的场景标注，均属过期信息，请忽略并以本段为准。`);
    return parts.join('\n');
}
//# sourceMappingURL=turn-meta.js.map
