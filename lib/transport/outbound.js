import { ARCHIVED_SESSION_NOTICE } from "../shared/session-notice.js";
import { chunkMarkdownText } from "./chunker.js";
import { OutboundBuffer } from "./outbound-buffer.js";
import { formatToolResult } from "./tool-presenter.js";
import { QqInputRegistry } from "./qq-input-origin.js";
import { TurnTracker } from "./turn-tracker.js";
import { parseEvent, extractTurnError, } from "./events.js";
export { parseStreamFrame } from "./events.js";
/** 不展示给用户的轮次错误码（底层传输/网络错误，对用户无意义，且常被重试兜住） */
const SILENT_TURN_ERROR_CODES = new Set(['STREAM_CLOSED']);
/** 是否为逐条回复工具（多机器人场景可能带 _<后缀>） */
function isReplyToolName(name) {
    return typeof name === 'string' && (name === 'qqbot_reply' || name.startsWith('qqbot_reply_'));
}
/** 提取同一 assistant 消息里 qqbot_reply 参数中的待发送文本 */
function collectReplyToolTexts(content) {
    const out = [];
    for (const block of content ?? []) {
        if (block?.type !== 'tool-call' || !isReplyToolName(block.name))
            continue;
        let args = block.arguments;
        if (typeof args === 'string') {
            try {
                args = JSON.parse(args);
            }
            catch {
                continue;
            }
        }
        if (args && typeof args.text === 'string' && args.text.trim())
            out.push(args.text);
    }
    return out;
}
/** 去重用的宽松文本指纹：忽略 @、空白、标点和符号，避免引号/句号差异漏判 */
function looseText(text) {
    return String(text ?? '')
        .replace(/<@!?[^>]+>/g, '')
        .replace(/(^|\s)@[^\s@]+/g, ' ')
        .replace(/[\s\p{P}\p{S}]+/gu, '')
        .toLowerCase();
}
/**
 * 出站路由器：持有会话级状态，按事件类型分发到处理器。
 * 回合归属与投递目标委托给 TurnTracker（与提问/审批/发文件共享）。
 */
class OutboundRouter {
    buffers = new Map();
    toolCalls = new Map();
    streamAttempts = new Map();
    /** 每会话本轮已声明的交付文件（deliverables/presented，轮末清空） */
    presentedFiles = new Map();
    /** 每会话已见过的 present callId（轮内去重，防事件重放导致重复投递） */
    presentedCalls = new Map();
    /**
     * 每会话最后一笔在途文本发送（assistant/message 的 flush 是 fire-and-forget，
     * turn/end 时需等待其完成再投递交付文件，保证回复文本先于文件到达用户）。
     */
    pendingText = new Map();
    /**
     * 每会话本轮已调用过 qqbot_reply：之后的 assistant 纯文本多为模型旁白/收尾
     * （如「已回复“xxx”。」），不应再作为普通消息发到 QQ。
     */
    replyToolUsed = new Set();
    manager;
    bot;
    config;
    logger;
    toolsRegistry;
    deliverer;
    tracker;
    /** v0.14.0：记录本轮 qqbot_reply 已发文本；assistant 正文与它完全重复时不再发第二遍 */
    replyLedger;
    usageTracker;
    constructor(manager, bot, config, logger, tracker, toolsRegistry, deliverer, replyLedger, usageTracker) {
        this.manager = manager;
        this.bot = bot;
        this.config = config;
        this.logger = logger;
        this.tracker = tracker;
        this.toolsRegistry = toolsRegistry;
        this.deliverer = deliverer;
        this.replyLedger = replyLedger;
        this.usageTracker = usageTracker;
    }
    /** v0.52.0 每轮用量尾注：以模型返回 usage 为准，缺失字段显示 —；可在设置页关闭 */
    usageFooter(sessionId) {
        const t = this.usageTracker;
        if (!t || t.cfg?.footerEnabled === false) return '';
        let rec = null;
        try { rec = t.lastTurn?.(sessionId); } catch { rec = null; }
        if (!rec) return '';
        const n = (v) => (v === undefined || v === null ? '—' : Number(v).toLocaleString('en-US'));
        if (t.cfg?.footerStyle === 'detailed') {
            const extra = rec.reasoning ? ` · 推理 ${n(rec.reasoning)}` : '';
            return `\n\n---\n🧮 本轮用量：输入 ${n(rec.input)} · 输出 ${n(rec.output)}${extra} · 缓存读 ${n(rec.cacheRead)} · 缓存写 ${n(rec.cacheWrite)} · 合计 ${n(rec.total)}`;
        }
        return `\n\n🧮 本轮用量：${n(rec.total)} tokens（输入 ${n(rec.input)} / 输出 ${n(rec.output)}${rec.cacheRead ? ` / 缓存 ${n(rec.cacheRead)}` : ''}）`;
    }
    /** 事件分发入口 */
    route(session, raw) {
        const sessionId = session.header.id;
        // v0.52.0：先记录本轮 usage，保证回复发送时能读取到本轮用量生成尾注（tracker 内部按 sid+seq 去重）
        try { this.usageTracker?.recordEvent?.(session, raw); } catch { /* ignore */ }
        if (raw.type === 'turn/start') {
            if (this.tracker.begin(sessionId, eventTurn(raw.data)))
                this.resetTurnState(sessionId);
            return;
        }
        if (raw.type === 'user/message') {
            this.tracker.note(sessionId, raw.data);
            return;
        }
        if (!this.tracker.isCurrent(sessionId, raw.type, eventTurn(raw.data)))
            return;
        const event = parseEvent(raw);
        if (event === undefined)
            return;
        const plan = this.tracker.planFor(sessionId);
        if (event.type === 'turn/end') {
            this.tracker.end(sessionId);
            this.finishTurn(sessionId, event, plan);
            return;
        }
        if (plan === undefined)
            return;
        const record = this.manager.findBySessionId(sessionId);
        switch (event.type) {
            case 'assistant/chunk':
                this.appendChunk(sessionId, plan, event.text);
                break;
            case 'assistant/message':
                this.onMessage(sessionId, plan, event);
                break;
            case 'tool/call':
                if (record !== undefined)
                    this.onToolCall(event);
                break;
            case 'tool/result':
                if (record !== undefined)
                    this.onToolResult(sessionId, record, plan, event);
                break;
            case 'deliverables/presented':
                this.onPresented(sessionId, event);
                break;
        }
    }
    /**
     * 实时流式帧入口（瞬态 agent/assistant-stream 事件）。
     *
     * attempt 语义：start 帧即新内容起点，无条件重置 buffer——清空旧 attempt 的
     * 累积文本但保留流式会话（QQ 流式 update 是全量替换，用户看到同一条消息被
     * 新内容重写）。不用 attemptId 对比判断"新 attempt"：agent replacement 后
     * attempt 计数重启、attemptId 可能与旧 agent 重叠（官方按 frame revision 的
     * gap 检测处理同一问题）。迟到帧（attemptId 不匹配）仍直接丢弃，防止旧
     * attempt 的尾巴混进新内容。
     */
    routeStreamFrame(agentId, delta) {
        if (delta.kind === 'attempt-start') {
            this.streamAttempts.set(agentId, delta.attemptId);
            this.buffers.get(agentId)?.reset();
            return;
        }
        // text-delta：首帧未见 start 时自愈记录，迟到帧丢弃
        const current = this.streamAttempts.get(agentId);
        if (current === undefined) {
            this.streamAttempts.set(agentId, delta.attemptId);
        }
        else if (current !== delta.attemptId) {
            return;
        }
        // 已有 buffer：目标在创建时已拍下，直接追加，避免每帧重新解析
        const existing = this.buffers.get(agentId);
        if (existing !== undefined) {
            existing.append(delta.text);
            return;
        }
        const plan = this.tracker.planFor(agentId);
        if (plan === undefined)
            return;
        this.appendChunk(agentId, plan, delta.text);
    }
    /** 获取或创建会话 buffer 并追加增量。目标在创建时拍下，本回合内不再改。 */
    appendChunk(sessionId, plan, text) {
        let buffer = this.buffers.get(sessionId);
        if (buffer === undefined) {
            buffer = new OutboundBuffer(plan.target, this.bot, this.config.textChunkLimit, this.logger, this.shouldStream(plan));
            this.buffers.set(sessionId, buffer);
        }
        buffer.append(text);
    }
    /** 被动回复且 c2c 有 msgId 才流式（群聊、主动推送均不流式） */
    shouldStream(plan) {
        return !plan.proactive
            && this.config.streaming
            && plan.target.scope === 'c2c'
            && !!plan.target.msgId;
    }
    /** 新回合开始：丢弃上一轮残留的出站状态 */
    resetTurnState(sessionId) {
        this.buffers.get(sessionId)?.cancel();
        this.buffers.delete(sessionId);
        this.streamAttempts.delete(sessionId);
        this.presentedFiles.delete(sessionId);
        this.presentedCalls.delete(sessionId);
        this.replyToolUsed.delete(sessionId);
    }
    /** 完整 assistant 消息：有流式 buffer 则 flush，否则直接发送文本块 */
    onMessage(sessionId, plan, event) {
        const buffer = this.buffers.get(sessionId);
        const hasBuffer = buffer !== undefined && buffer.text.trim().length > 0;
        const textParts = [];
        for (const block of event.content) {
            if (block.type === 'text' && block.text)
                textParts.push(block.text);
        }
        const fullText = textParts.join('\n');
        const candidateText = hasBuffer ? buffer.text : fullText;
        if (!candidateText.trim()) {
            this.buffers.delete(sessionId);
            return;
        }
        // 1) 同一条 assistant 消息里同时有正文和 qqbot_reply（模型常见失误）：
        //    正文与工具参数中的 text 相同（忽略引号/标点差异）时，正文不发，由工具只发一条。
        const replyTexts = collectReplyToolTexts(event.content);
        const candidateKey = looseText(candidateText);
        if (candidateKey && replyTexts.some(t => looseText(t) === candidateKey)) {
            this.logger.info(`im-qqbot: skip assistant text duplicated by same-message qqbot_reply sessionId=${sessionId}`);
            buffer?.cancel();
            this.buffers.delete(sessionId);
            return;
        }
        // 2) 本轮已经调用过 qqbot_reply：之后的纯文本是模型收尾旁白（「已回复…」等），不发给 QQ。
        if (this.replyToolUsed.has(sessionId)) {
            this.logger.info(`im-qqbot: skip assistant narration after qqbot_reply sessionId=${sessionId}`);
            buffer?.cancel();
            this.buffers.delete(sessionId);
            return;
        }
        if (hasBuffer) {
            const footer = this.usageFooter(sessionId);
            if (footer) buffer.append(footer);
            if (this.replyLedger?.isDuplicate(sessionId, buffer.text)) {
                // v0.14.0：本轮已通过 qqbot_reply 逐条发过同样内容，不再重复发一遍
                this.logger.info(`im-qqbot: skip duplicate assistant text (already sent via qqbot_reply) sessionId=${sessionId}`);
                buffer.cancel();
                this.buffers.delete(sessionId);
                return;
            }
            this.trackText(sessionId, buffer.flush());
            this.buffers.delete(sessionId);
            return;
        }
        if (this.replyLedger?.isDuplicate(sessionId, fullText)) {
            this.logger.info(`im-qqbot: skip duplicate assistant text (already sent via qqbot_reply) sessionId=${sessionId}`);
            this.buffers.delete(sessionId);
            return;
        }
        this.trackText(sessionId, this.send(plan.target, fullText + this.usageFooter(sessionId), 'sendMarkdown'));
        this.buffers.delete(sessionId);
    }
    /** 记录每会话最后一笔在途文本任务（自身吞错：错误已由 send/flush 内部记录） */
    trackText(sessionId, task) {
        this.pendingText.set(sessionId, task.catch(() => { }));
    }
    /** 工具调用：仅记录，不发送（避免刷屏，等待结果） */
    onToolCall(event) {
        this.toolCalls.set(event.callId, { name: event.name, args: event.arguments });
    }
    /** 工具结果：完全按 showToolResults 开关（关闭时不发送成功或失败结果） */
    onToolResult(sessionId, record, plan, event) {
        const call = this.toolCalls.get(event.callId);
        this.toolCalls.delete(event.callId);
        if (call === undefined)
            return;
        // 只有成功发出的 qqbot_reply 才让本轮后续纯文本失效；工具失败时模型还要靠正文解释错误。
        if (!event.isError && isReplyToolName(call.name))
            this.replyToolUsed.add(sessionId);
        if (!this.config.showToolResults)
            return;
        const text = formatToolResult(call.name, call.args, event.raw, this.toolsRegistry, record.agent);
        if (!text)
            return;
        void this.send(plan.target, text, 'sendToolResult');
    }
    /** 收集本轮声明的交付文件：事件总是先于 turn/end 到达，轮末统一投递 */
    onPresented(sessionId, event) {
        if (this.config.sendFile?.sendPresentedFiles === false)
            return;
        let calls = this.presentedCalls.get(sessionId);
        if (calls === undefined) {
            calls = new Set();
            this.presentedCalls.set(sessionId, calls);
        }
        if (calls.has(event.callId))
            return;
        calls.add(event.callId);
        const files = this.presentedFiles.get(sessionId) ?? [];
        files.push(...event.files);
        this.presentedFiles.set(sessionId, files);
    }
    /**
     * 轮次结束：文本先送达、再投递交付文件、最后清理状态，异常结束时告知用户。
     * 外层轮次失败不撤销已完成的声明（宿主契约），故失败轮的文件仍投递。
     */
    finishTurn(sessionId, event, plan) {
        const buffer = this.buffers.get(sessionId);
        // 文本 flush 可等待，保证回复先于交付文件到达用户
        let flushTask = Promise.resolve();
        if (buffer !== undefined) {
            if (buffer.text.trim() && !this.replyLedger?.isDuplicate(sessionId, buffer.text)) {
                const footer = this.usageFooter(sessionId);
                if (footer) buffer.append(footer);
                flushTask = buffer.flush();
            }
            else {
                if (buffer.text.trim())
                    this.logger.info(`im-qqbot: skip duplicate assistant flush (already sent via qqbot_reply) sessionId=${sessionId}`);
                buffer.cancel();
            }
            this.buffers.delete(sessionId);
        }
        this.streamAttempts.delete(sessionId);
        this.replyToolUsed.delete(sessionId);
        const files = this.presentedFiles.get(sessionId) ?? [];
        this.presentedFiles.delete(sessionId);
        this.presentedCalls.delete(sessionId);
        // assistant/message 已在轮内先行发送的文本可能仍在途：与 turn/end 自身的 flush 一起等待
        const pending = this.pendingText.get(sessionId) ?? Promise.resolve();
        this.pendingText.delete(sessionId);
        const failure = extractTurnError(event.reason);
        // 归档门禁拒绝的回合没有 user/message 归属，只有 blocked 一条线索：
        // 这里再看一次归档集合，把"什么都没发生"变成一句可操作的话。
        const archived = failure?.code === 'TURN_BLOCKED' && this.sessionArchived(sessionId);
        void (async () => {
            await Promise.all([flushTask, pending]);
            if (plan !== undefined && failure !== undefined && !SILENT_TURN_ERROR_CODES.has(failure.code)) {
                await this.send(plan.target, turnFailureNotice(failure, archived), 'sendTurnEndError');
            }
            if (files.length > 0 && this.deliverer !== undefined && plan !== undefined) {
                await this.deliverer.deliver(plan.target, files);
            }
            this.logger.debug(`im-qqbot: turn/end sessionId=${sessionId}`);
            this.replyLedger?.clear(sessionId);
        })();
    }
    /** 会话是否已归档；管理层未提供该能力时按未归档处理 */
    sessionArchived(sessionId) {
        return this.manager.isSessionArchived?.(sessionId) === true;
    }
    /** 统一发送：切分 + 逐 chunk 发送 + 错误记录 */
    async send(target, text, tag) {
        // v0.15.0：自动语音回复（仅普通对话回复；开启后短文本纯文字直接转语音条发送，失败回退文字）
        if (tag === 'sendMarkdown' && typeof this.bot.tryAutoVoice === 'function') {
            try {
                if (await this.bot.tryAutoVoice(target, text))
                    return;
            }
            catch { /* 回退文字发送 */ }
        }
        const chunks = chunkMarkdownText(text, this.config.textChunkLimit);
        for (const chunk of chunks) {
            try {
                await this.bot.sendMarkdown(target, chunk);
            }
            catch (err) {
                this.logger.error(`im-qqbot: ${tag} failed: ${err instanceof Error ? err.message : String(err)}`);
            }
        }
    }
}
function eventTurn(data) {
    return Number.isSafeInteger(data.turn) ? data.turn : undefined;
}
/**
 * 回合失败的用户可见文案。
 *
 * `blocked` 只有归档门禁这一条成因是确定的，其余仍按通用"被阻止"表述，
 * 避免把别的 pre-step 拒绝误说成归档。
 */
function turnFailureNotice(failure, archived) {
    if (failure.code === 'TURN_BLOCKED') {
        return archived
            ? ARCHIVED_SESSION_NOTICE
            : '⚠️ 这一轮没有处理成功，请重新发一次。\n'
                + '如果一直这样，可以在 DSH 里查看这条对话的状态。';
    }
    return `⚠️ 本轮异常结束\n\`${failure.code}\`: ${failure.message}`;
}
/** 按配置组装回合跟踪器（入站登记表需与 handleInbound 共享同一实例） */
export function createTurnTracker(manager, config, logger, inputs = new QqInputRegistry()) {
    return new TurnTracker(manager, inputs, { externalTurns: config.proactiveDelivery?.externalTurns ?? 'c2c' }, logger);
}
/**
 * 创建出站事件处理器
 *
 * 返回 durable 事件与实时流式帧两个入口，分别注册到
 * ctx.on('session/event') 与 ctx.on('agent/assistant-stream', ..., { global: true })。
 * toolsRegistry 用于工具结果的结构化展示；deliverer 用于轮末投递 present 声明的交付文件；
 * tracker 为回合归属的单一事实源，需与提问/审批/发文件共享时由调用方注入。
 */
export function createOutboundHandler(manager, bot, config, logger, toolsRegistry, deliverer, tracker, replyLedger, usageTracker) {
    const turns = tracker ?? createTurnTracker(manager, config, logger);
    const router = new OutboundRouter(manager, bot, config, logger, turns, toolsRegistry, deliverer, replyLedger, usageTracker);
    return {
        routeSessionEvent: (session, event) => router.route(session, event),
        routeStreamFrame: (agentId, delta) => router.routeStreamFrame(agentId, delta),
    };
}
//# sourceMappingURL=outbound.js.map