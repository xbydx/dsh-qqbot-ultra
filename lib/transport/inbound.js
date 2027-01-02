import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { classifySessionError } from "../session/errors.js";
import { classifyContentType, isVoiceContentType, } from "./attachment.js";
import { clearGroupHistory } from "../features/history-store.js";
import { ARCHIVED_SESSION_NOTICE, SESSION_BUSY_NOTICE } from "../shared/session-notice.js";
import { messageSenderName } from "../shared/message-sender-name.js";
/**
 * 已知的群名/对方昵称（可选增强）。QQ 群消息事件通常只带 group_openid，
 * 没有群名；这里只读取用户此前认领/保存过的资料，没有就返回 undefined，
 * 由 turn-meta 明确写「未知」，绝不编造。
 */
function resolveSceneName(manager, scope, peerId, senderId) {
    try {
        const store = manager.accountAccess?.store;
        if (!store)
            return undefined;
        const key = scope === 'group' ? peerId : senderId;
        const profile = store.memberProfiles?.()?.[key];
        const legacy = store.peerName?.(scope, peerId) ?? {};
        const candidate = scope === 'group'
            ? (profile?.sceneName || legacy.alias || legacy.name || profile?.nickname)
            : (legacy.alias || legacy.name || profile?.nickname || profile?.sceneName);
        if (typeof candidate !== 'string')
            return undefined;
        const name = candidate.trim().slice(0, 300);
        return name || undefined;
    }
    catch {
        return undefined;
    }
}
// ── 主处理函数 ──
/**
 * 入站失败时的用户可见提示。
 *
 * 归档与占用都要说清"消息没有处理"并给出下一步；其余失败原因未知，
 * 只说没成功、请重发，不把内部错误文本抛给用户。
 */
export function sessionFailureReply(err) {
    switch (classifySessionError(err)) {
        case 'session-archived':
            return ARCHIVED_SESSION_NOTICE;
        case 'session-busy':
            return SESSION_BUSY_NOTICE;
        default:
            return '⚠️ 这条消息没有处理成功，请稍后再发一次。\n'
                + '如果一直这样，可以在 DSH 里看看服务是否正常。';
    }
}
/**
 * 处理 QQ 入站消息（已经过 SDK 中间件链）
 */
export async function handleInbound(ctx, manager, config, logger, inputs, registry, options = {}) {
    const msg = ctx.message;
    const mwState = ctx.state;
    const { bot } = ctx;
    const scope = msg.kind === 'group' ? 'group' : 'c2c';
    const peerId = scope === 'group' ? (msg.groupOpenid ?? msg.senderId) : msg.senderId;
    const replyTarget = {
        scope,
        targetId: peerId,
        msgId: msg.messageId,
    };
    // ── 组装 agentBody（下载结果经 mwState.downloadedFiles 提供） ──
    const rawBody = assembleAgentBody(msg, mwState, scope, logger);
    if (!rawBody)
        return;
    // v0.16.0：群聊摘要（功能2）与群/用户人设称呼（功能13）注入到模型上下文
    let agentBody = rawBody;
    // v0.52.6 F5：入站图片二维码自动识别 + 链接防钓鱼提示（纯本地内置 jsQR，0 Token；设置页「格式转换与解码」可关闭）
    // 只扫描消息中间件已经下载到本地机器人物理目录的图片，不额外发网络请求；识别不到二维码时消息文本零改动。
    try {
        if (config.extras?.decoder?.qrAutoScan !== false && Array.isArray(mwState.downloadedFiles) && mwState.downloadedFiles.length) {
            const localImgPaths = mwState.downloadedFiles.map((f) => f?.localPath).filter(Boolean);
            if (localImgPaths.length) {
                const { scanLocalImagesForQr } = await import('../extras/decoder/media-extra.js');
                const qrNote = await scanLocalImagesForQr(localImgPaths, { maxFiles: 3 });
                if (qrNote) agentBody = `${agentBody}\n\n${qrNote}`;
            }
        }
    } catch (err) { logger?.warn?.(`[qqbot] 入站二维码自动识别跳过：${err?.message || err}`); }
    try {
        if (scope === 'group' && manager.groupSummaryEnabled) {
            const digest = manager.groupDigest?.summarize?.(`${config.appId}:${msg.groupOpenid ?? peerId}`);
            if (digest) agentBody = digest + '\n\n' + agentBody;
        }
        const persona = manager.personaStore?.promptFor?.({ groupId: scope === 'group' ? (msg.groupOpenid ?? peerId) : undefined, senderId: msg.senderId, senderName: messageSenderName(msg) ?? msg.senderName });
        if (persona) agentBody = persona + '\n' + agentBody;
    } catch { /* 注入失败不影响处理 */ }
    // v0.18.0 翻译与双语群聊：按会话开关自动翻译入站外语消息，或要求双语回复
    try {
        const trSvc = manager.translateService;
        if (trSvc?.augmentInbound) {
            let srcText = (msg.content ?? '').trim();
            if (!srcText) {
                const voiceParts = (mwState.processedAttachments ?? []).filter((p) => p.type === 'voice' && p.voiceText).map((p) => p.voiceText);
                srcText = voiceParts.join('\n').trim();
            }
            if (srcText) {
                const aug = await trSvc.augmentInbound(srcText, { scope, targetId: peerId });
                if (aug?.append) agentBody = aug.append + '\n' + agentBody;
            }
        }
    } catch { /* 翻译失败不影响消息处理 */ }
    // v0.18.0 语音对话模式：入站语音已自动转写，提示模型口语化简短回复，并登记本轮自动语音回复标记
    try {
        const vd = config.extras?.voiceDialog ?? {};
        const vdEnabled = vd.enabled === true;
        if (vdEnabled && mwState.voiceMessagePresent) {
            const maxChars = Math.max(20, Math.min(600, Number(vd.maxChars ?? 120) || 120));
            if (mwState.voiceDialogTriggered) {
                agentBody = `[语音对话模式] 用户刚刚发来 QQ 语音（已自动转写）。请用自然口语化的短句直接回答，尽量不超过 ${maxChars} 字，方便后续语音播报。\n` + agentBody;
                if (vd.autoReply !== false) {
                    manager.voiceReplyPending ??= new Map();
                    manager.voiceReplyPending.set(`${scope}:${peerId}`, Date.now());
                }
            } else if (mwState.voiceDialogError) {
                agentBody = `[语音对话模式] 入站语音自动转写失败（${mwState.voiceDialogError}）。可调用 voice_transcribe 重试或提示用户检查 ASR 配置。\n` + agentBody;
            }
        }
    } catch { /* 语音模式提示失败不影响处理 */ }
    // ── v0.14.0：登记最近消息（含群历史里未触发机器人的消息），供引用/@/逐条回复定位 ──
    if (registry !== undefined && registry !== null) {
        try {
            registry.recordHistory(scope, peerId, mwState.history);
            registry.record(scope, peerId, {
                messageId: msg.messageId,
                senderId: msg.senderId,
                senderName: messageSenderName(msg) ?? msg.senderName,
                text: (msg.content ?? '').trim(),
                at: Date.now(),
            });
        }
        catch { /* 登记失败不影响消息处理 */ }
    }
    logger.info(`Processing: scope=${scope} peerId=${peerId} body="${agentBody.slice(0, 200)}"`);
    // ── 获取或创建会话 ──
    let record;
    try {
        record = await manager.getOrCreate(scope, peerId, msg.senderId, replyTarget);
    }
    catch (err) {
        logger.error(`ERROR creating session: ${err instanceof Error ? err.message : String(err)}`);
        // 同一会话同一种原因连续失败时只提示一次：用户刚收到过同样的说明，
        // 再刷几条只会淹没有效信息（日志仍然逐条记录）。
        const kind = classifySessionError(err);
        if (!manager.shouldNotifyFailure(scope, peerId, kind)) {
            logger.info(`failure notice suppressed (repeated ${kind}): key=${scope}:${peerId}`);
            return;
        }
        // 兜底回复：会话创建失败时告知用户，避免静默无响应
        try {
            await bot.sendMarkdown(replyTarget, sessionFailureReply(err));
        }
        catch (sendErr) {
            logger.error(`fallback reply failed: ${sendErr instanceof Error ? sendErr.message : String(sendErr)}`);
        }
        return;
    }
    // 每轮入站前把宿主当前默认模型/推理等级（或 per-peer 覆盖）同步到会话，
    // 用户在 DSH 里改了默认模型或推理等级后，已有 QQ 会话本轮即可生效。
    try { manager.syncAgentModel?.(record); }
    catch (err) { logger?.warn?.(`[qqbot] 同步会话模型跳过：${err?.message || err}`); }
    // ── 本轮场景事实：供 qqbot:turn-meta 运行上下文读取（私聊/群聊、群 openid、对方、发送者）──
    // 必须在 followup/steer 之前写入：宿主在组装 prompt 时调用 turnContext() 读取它。
    const messageAt = Number(msg.timestamp);
    record.turnMeta = {
        scope,
        peerId,
        sceneName: resolveSceneName(manager, scope, peerId, msg.senderId),
        senderName: messageSenderName(msg),
        senderId: msg.senderId,
        messageId: msg.messageId,
        mentioned: scope === 'group' ? Boolean(mwState.mention?.wasMentioned) : undefined,
        at: Number.isFinite(messageAt) && messageAt > 0 ? messageAt : undefined,
        now: Date.now(),
        // v0.15.2：额外机器人的工具名带后缀，提示词里要给出实际工具名
        toolSuffix: options?.toolSuffix || undefined,
    };
    // ── 构建 UserMessage → followup / steer ──
    const content = [{ type: 'text', text: agentBody }];
    const message = createUserMessage({
        content,
        source: { kind: 'user' },
    });
    // 按宿主保证跨边界不变的 Message.id 登记 QQ 入站，出站据此认领回合归属
    //（不在 source 上写非契约字段，也不在 SessionRecord 上抢标记）。
    inputs.register(String(message.id));
    // 插话模式且任务运行中 → steer 补充到当前任务；否则 followup 开新任务
    const interject = config.messageHandlingMode === 'interrupt' && record.agent.status === 'running';
    // 群消息计入上下文后清空历史缓存（避免下次 @ 时重复组包）
    if (scope === 'group') {
        clearGroupHistory(config.appId, msg.groupOpenid ?? msg.senderId);
    }
    if (interject) {
        record.agent.steer(message);
        logger.info(`→ steer sent: key=${scope}:${peerId}`);
        return; // fire-and-forget：宿主在下一步边界消费
    }
    record.agent.followup(message);
    logger.info(`→ followup sent: key=${scope}:${peerId}`);
    // 等待 turn 收敛；排队模式下这也是并发守卫释放锁的时机
    try {
        await record.agent.whenIdle();
    }
    catch (err) {
        logger.warn(`whenIdle rejected: ${err instanceof Error ? err.message : String(err)}`);
    }
    // v0.16.0 功能12：会话消息数超过阈值后自动压缩旧历史（保留最近上下文）
    try {
        const ac = config.extras?.autoCompact;
        if (ac?.enabled === true && manager.countMessages && manager.compact) {
            const count = manager.countMessages(record);
            const threshold = Math.max(20, Math.min(2000, Number(ac.messageCount ?? 80) || 80));
            if (count >= threshold) {
                void manager.compact(scope, peerId).then((r) => {
                    if (r?.ok) logger.info(`im-qqbot: 自动压缩会话完成 key=${scope}:${peerId} shadowed=${r.shadowed ?? 0}`);
                }).catch(() => { });
            }
        }
    } catch { /* 自动压缩失败不影响回复 */ }
}
// ══════════════════════════════════════════════════════════════
// Body Assembly（5 层组装）
// ══════════════════════════════════════════════════════════════
/**
 * 组装 agentBody — AI 实际看到的完整上下文
 */
function assembleAgentBody(msg, state, scope, logger) {
    const isGroup = scope === 'group';
    const wasMentioned = state.mention?.wasMentioned ?? false;
    const userContent = buildUserContent(msg, state, logger);
    if (isEmptyMessage(userContent, msg.attachments, isGroup, wasMentioned))
        return null;
    const quotePart = buildQuotePart(state.quote);
    const userMessage = buildUserMessage(userContent, quotePart, msg.senderId, msg.senderName, isGroup, wasMentioned);
    const dynamicCtx = buildDynamicCtx(msg, state);
    const base = dynamicCtx ? `${dynamicCtx}${userMessage}` : userMessage;
    const agentBody = buildAgentBody(base, state.history, isGroup, wasMentioned);
    return agentBody;
}
/**
 * 判断消息是否为空：无文本/语音/附件，且非群聊 @。
 * 群聊被 @ 视为有效触发信号，即使内容为空也保留给 agent。
 */
function isEmptyMessage(userContent, attachments, isGroup, wasMentioned) {
    if (userContent)
        return false;
    if (attachments && attachments.length > 0)
        return false;
    if (isGroup && wasMentioned)
        return false;
    return true;
}
/**
 * Layer 1: 用户文本内容 + 语音转录 + 附件类型标签（媒体路径由 buildDynamicCtx 提供）
 */
function buildUserContent(msg, state, logger) {
    const parts = [];
    const text = (msg.content ?? '').trim();
    if (text) {
        parts.push(text);
    }
    const voiceTexts = extractVoiceTexts(msg.attachments, state.processedAttachments, logger);
    if (voiceTexts.length > 0) {
        for (const vt of voiceTexts) {
            const durationTag = vt.duration ? ` (${vt.duration}s)` : '';
            parts.push(`[Voice message${durationTag}] ${vt.text}`);
        }
    }
    // 附件类型标签（媒体路径由 buildDynamicCtx 提供，这里只提示「带了什么」）
    const attachmentTags = buildAttachmentTags(msg.attachments);
    if (attachmentTags) {
        parts.push(attachmentTags);
    }
    return parts.join('\n');
}
/**
 * Layer 2: 引用消息块
 */
function buildQuotePart(quote) {
    if (!quote?.text && !quote?.entry?.content)
        return '';
    const quoteText = quote.text || quote.entry?.content || 'Original content unavailable';
    return `[Quoted message begins]\n${quoteText}\n[Quoted message ends]\n[Current message]\n`;
}
/**
 * Layer 3: 带发送者标签的用户消息
 */
function buildUserMessage(userContent, quotePart, senderId, senderName, isGroup, wasMentioned) {
    if (!isGroup) {
        return `${quotePart}${userContent}`;
    }
    const mentionTag = wasMentioned ? ' (@you)' : '';
    const displayName = senderName ?? shortSenderId(senderId);
    const senderTag = `[${displayName} (${senderId})]`;
    return `${quotePart}${senderTag} ${userContent}${mentionTag}`;
}
/**
 * Layer 4: 媒体元数据上下文（图片/视频/文件本地路径 + 语音 ASR + 引用附件）
 */
function buildDynamicCtx(msg, state) {
    const lines = [];
    if (msg.attachments && msg.attachments.length > 0) {
        const downloadedByFilename = new Map((state.downloadedFiles ?? []).map(d => [d.filename, d]));
        const voices = [];
        // 一次遍历归类 + 生成媒体行
        for (const att of msg.attachments) {
            const kind = classifyContentType(att.content_type);
            if (kind === 'voice') {
                voices.push(att);
                continue;
            }
            const d = downloadedByFilename.get(att.filename);
            lines.push(`- ${renderMediaLine(kind, att.filename, d?.localPath, att.url, att.size)}`);
        }
        // 语音：有 ASR 文本带文本；否则带本地落盘路径（v0.8.0 起语音也会下载），可用 voice_transcribe 转写
        if (voices.length > 0) {
            const asrTexts = voices.map(a => a.asr_refer_text).filter(Boolean);
            if (asrTexts.length > 0) {
                lines.push(`- ASR: ${asrTexts.join(' | ')}`);
            }
            const localVoices = voices.map(a => downloadedByFilename.get(a.filename)?.localPath).filter(Boolean);
            if (localVoices.length > 0) {
                lines.push(`- Voice file: ${localVoices.join(', ')}（可用 voice_transcribe 转写成文字）`);
            }
            else if (asrTexts.length === 0) {
                const urls = voices.map(a => a.url).filter(Boolean);
                if (urls.length > 0)
                    lines.push(`- Voice: ${urls.join(', ')}`);
            }
        }
    }
    // 引用消息的附件（独立于当前消息媒体，不受上一步为空影响）
    const quoteAttachments = state.quote?.attachments;
    if (quoteAttachments && quoteAttachments.length > 0) {
        const downloadedQuote = new Map((state.downloadedQuoteFiles ?? []).map(d => [d.filename, d]));
        lines.push('[Reference attachments]');
        for (const qa of quoteAttachments) {
            const kind = classifyContentType(qa.contentType);
            const d = downloadedQuote.get(qa.filename ?? '');
            if (kind === 'voice') {
                if (qa.asrText)
                    lines.push(`  - Voice: ${qa.asrText}`);
                continue;
            }
            lines.push(`  - ${renderMediaLine(kind, qa.filename, d?.localPath, qa.url, undefined)}`);
        }
    }
    return lines.length > 0 ? lines.join('\n') + '\n\n' : '';
}
/**
 * 渲染单个媒体附件（image/video/file）的上下文行内容，不含列表前缀。
 * 当前消息与引用消息共用，保证附件格式统一。语音不在此处理（见 buildDynamicCtx）。
 */
function renderMediaLine(kind, filename, localPath, url, size) {
    switch (kind) {
        case 'image':
            return localPath
                ? `Image: ${localPath}`
                : `Image: ${url ?? filename ?? 'image'}`;
        case 'video':
            return localPath
                ? `Video: ${localPath}`
                : `Video: ${filename ?? 'video'} (download failed)`;
        case 'file':
            return localPath
                ? `File: ${localPath}`
                : `File: ${filename ?? 'file'} (${formatFileSize(size ?? 0)})`;
    }
}
/**
 * Layer 5: 最终 agentBody 拼合
 */
function buildAgentBody(base, history, isGroup, wasMentioned) {
    if (!isGroup || !wasMentioned || !history || history.length === 0) {
        return base;
    }
    const historyLines = history.map(h => {
        const name = h.senderName ?? shortSenderId(h.senderId);
        return `[${name} (${h.senderId})] ${h.content}`;
    });
    return [
        '[Chat history begins]',
        ...historyLines,
        '',
        '[Chat history ends]',
        '[Current message]',
        base,
    ].join('\n');
}
function extractVoiceTexts(attachments, processed, _logger) {
    const results = [];
    if (processed) {
        for (const pa of processed) {
            if (pa.type === 'voice' && pa.voiceText) {
                results.push({
                    text: pa.voiceText,
                    duration: pa.duration,
                    source: pa.voiceSource ?? 'stt',
                });
            }
        }
    }
    if (results.length === 0 && attachments) {
        for (const att of attachments) {
            if (isVoiceContentType(att.content_type) && att.asr_refer_text) {
                results.push({
                    text: att.asr_refer_text.trim(),
                    source: 'asr',
                });
            }
        }
    }
    return results;
}
/**
 * 附件类型标签（Layer 1 用户消息主体里的轻量提示）。
 * 只标注「带了什么类型的附件」，去重；媒体本地路径在 buildDynamicCtx 提供。
 */
function buildAttachmentTags(attachments) {
    if (!attachments || attachments.length === 0)
        return '';
    const labels = {
        image: '[图片]',
        video: '[视频]',
        file: '[文件]',
    };
    const seen = new Set();
    const tags = [];
    for (const att of attachments) {
        const kind = classifyContentType(att.content_type);
        if (kind === 'voice' || seen.has(kind))
            continue;
        seen.add(kind);
        const label = labels[kind];
        if (label)
            tags.push(label);
    }
    return tags.join(' ');
}
function formatFileSize(bytes) {
    if (bytes < 1024)
        return `${bytes}B`;
    if (bytes < 1024 * 1024)
        return `${(bytes / 1024).toFixed(1)}KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}
/** 发送者短标识长度（openid 前 N 位，无昵称时兜底） */
const SENDER_SHORT_ID_LEN = 8;
/** 无昵称时用 openid 前 N 位作为匿名标识 */
function shortSenderId(senderId) {
    return senderId.slice(0, SENDER_SHORT_ID_LEN);
}
//# sourceMappingURL=inbound.js.map
