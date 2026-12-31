import { randomUUID } from 'node:crypto';
import { decodeButtonData } from "./button-utils.js";
import { buildApprovalKeyboard, buildApprovalText } from "./approval-renderer.js";
const COMMAND_CLIP = 500;
/**
 * 从 session log 按 callId 找回被 gate 的命令（审批请求本身不重复携带 arguments）。
 * 对齐 TUI/web 的 `commandOf` 语义。
 */
function commandOf(req) {
    if (req.callId === undefined)
        return undefined;
    // 审批请求可能来自没有 live session 的上下文（例如跨进程/投影后的 Agent），
    // 此时只是拿不到命令原文，不能因此让整个审批失败。
    const events = req.agent.session?.snapshotEvents?.();
    if (!Array.isArray(events))
        return undefined;
    for (let i = events.length - 1; i >= 0; i -= 1) {
        const event = events[i];
        if (!event || event.type !== 'tool/call')
            continue;
        const data = event.data;
        if (String(data?.callId) !== String(req.callId))
            continue;
        const raw = data?.arguments;
        if (typeof raw !== 'string')
            return undefined;
        try {
            const parsed = JSON.parse(raw);
            if (parsed !== null && typeof parsed === 'object' && 'command' in parsed) {
                const command = parsed.command;
                if (typeof command === 'string')
                    return command;
            }
        }
        catch {
            // 非 JSON，回退到原始字符串
        }
        return raw.length <= COMMAND_CLIP ? raw : `${raw.slice(0, COMMAND_CLIP)}…`;
    }
    return undefined;
}
export class ApprovalChannel {
    pending = new Map();
    /** v0.43.0：按 nonce 索引待审批（私发给超级管理员后，点击发生在超管私聊，不再依赖原会话 key） */
    pendingByNonce = new Map();
    manager;
    sender;
    logger;
    config;
    targets;
    /**
     * @param targets 回合投递目标解析（与出站共享）。缺省时按会话 replyTarget 被动回复。
     */
    constructor(manager, sender, config, logger, targets) {
        this.manager = manager;
        this.sender = sender;
        this.config = config;
        this.logger = logger;
        this.targets = targets;
    }
    /**
     * 注册 approval/request waterfall answerer。
     *
     * 不再探测 approval 服务是否已挂载：它是 optional peer，挂载时机可能晚于
     * 本插件的 apply，一次性探测失败会让通道永久失效。监听事件本身不依赖服务
     * 存在——服务就绪后请求自然经过同一条瀑布，未挂载时不会有请求到达。
     *
     * `global` 是必需的：approval/request 按 agent 作用域派发，根作用域注册的
     * 监听器不带 global 会被作用域过滤掉。
     */
    install(ctx) {
        const self = this;
        ctx.on('approval/request', (req, next) => {
            const request = req;
            const nextFn = next;
            const record = self.manager.findBySessionId(request.agent.id);
            // 本回合按策略不投递到 QQ → 交给链上其他 answerer（Web/TUI）
            const target = record ? self.resolveTarget(request.agent.id, record) : undefined;
            if (record && target)
                return self.park(record, target, request);
            return nextFn();
        }, { global: true, prepend: true });
        this.logger.info('im-qqbot: QQ approval channel installed');
    }
    /** 会话回收时清理其 pending 审批，避免 Promise 悬挂 */
    cancelPending(sessionKey) {
        const entry = this.pending.get(sessionKey);
        if (!entry)
            return;
        this.pending.delete(sessionKey);
        this.pendingByNonce.delete(entry.nonce);
        this.removeAbort(entry);
        entry.resolve('cancelled');
    }
    /** 按钮点击决策：解码 button_data，校验点击者授权，settle pending 审批 */
    handleInteraction(event) {
        const peerId = event.group_openid ?? event.user_openid;
        if (!peerId)
            return false;
        const data = event.data?.resolved?.button_data;
        if (!data)
            return false;
        const button = decodeButtonData(data);
        if (!button || button.t !== 'approval')
            return false;
        // nonce 必须匹配 pending：旧卡片/其它会话的卡片点击不 settle（#94-3）
        // v0.43.0：按 nonce 找回待审批，私发给超级管理员后点击发生在超管私聊也能结算
        const entry = this.pendingByNonce.get(button.n);
        if (!entry)
            return false;
        const clicker = event.group_member_openid ?? event.user_openid;
        if (entry.requireSuperAdmin) {
            // v0.43.0：私发给超级管理员的敏感审批只认超级管理员点击（fail-closed）
            if (!clicker || this.manager?.permissions?.roleOf?.(clicker) !== 'superadmin') {
                this.logger.warn?.(`im-qqbot: 私发超管审批被拒绝（点击者不是超级管理员）：user=${clicker ?? '(missing)'} key=${entry.key ?? ''}`);
                return false;
            }
        } else {
            // 白名单模式下审批只认名单内用户；点击者身份缺失同样拒绝（fail-closed，#94-3）
            if (this.config.access.c2cMode === 'allowlist'
                && (!clicker || !this.config.access.c2cAllow.includes(clicker))) {
                this.logger.warn(`im-qqbot: approval button rejected (clicker not allowlisted): user=${clicker ?? '(missing)'} key=${entry.key ?? ''}`);
                return false;
            }
            // v0.16.0：高危工具确认只认管理员等级（普通/信任用户点允许无效）
            if (entry.request?.requireAdmin === true && this.manager?.permissions?.tierOf?.(clicker) !== 'admin') {
                this.logger.warn?.(`im-qqbot: 高危确认按钮被拒绝（点击者不是管理员）：user=${clicker ?? '(missing)'}`);
                return false;
            }
        }
        this.pending.delete(entry.key);
        this.pendingByNonce.delete(entry.nonce);
        this.removeAbort(entry);
        entry.resolve(button.d === 'allow' ? 'allowed-once' : 'rejected');
        return true;
    }
    /** 走 QQ 通道：发审批消息 + 挂起 Promise，等待用户决策 */
    async park(record, target, request) {
        const key = record.sessionKey;
        // 会话回收/取消可能在发送前发生：signal 已 abort 则直接失败
        if (request.signal?.aborted)
            return 'cancelled';
        const command = commandOf(request);
        const nonce = randomUUID().slice(0, 8);
        // v0.43.0：敏感权限私发给超级管理员（默认关闭；未配置超级管理员时回退当前会话）
        const privateMode = this.config.extras?.security?.approvalPrivateToSuperAdmin === true;
        let sendTargets = [target];
        let requireSuperAdmin = request.requireSuperAdmin === true;
        let extraText = '';
        if (privateMode) {
            let superAdmins = [];
            try {
                superAdmins = this.manager?.permissions?.superAdminIds?.() ?? [];
            }
            catch {
                superAdmins = [];
            }
            if (superAdmins.length > 0) {
                sendTargets = superAdmins.map((id) => ({ scope: 'c2c', targetId: id }));
                requireSuperAdmin = true;
                const origin = target?.scope === 'group'
                    ? `群聊（${target.targetId ?? '未知'}）`
                    : `私聊（${target?.targetId ?? '未知'}）`;
                extraText = `\n\n> 🔒 来源：${origin} · 仅私发给超级管理员审批`;
            }
            else {
                this.logger.warn?.(`im-qqbot: 已开启敏感审批私发超级管理员，但未配置超级管理员，回退当前会话 key=${key}`);
            }
        }
        const text = buildApprovalText(request, command) + extraText;
        let delivered = 0;
        for (const sendTarget of sendTargets) {
            try {
                await this.sender.sendMarkdown(sendTarget, text, { keyboard: buildApprovalKeyboard(nonce) });
                delivered += 1;
            }
            catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                this.logger.error(`im-qqbot: approval send failed key=${key} target=${sendTarget.scope}:${sendTarget.targetId}: ${msg}`);
            }
        }
        if (delivered === 0)
            return 'unavailable'; // 无法呈现审批，fail-closed
        return new Promise((resolve) => {
            const entry = { record, request, resolve, nonce, key, requireSuperAdmin };
            if (request.signal) {
                const onAbort = () => {
                    if (this.pending.get(key) !== entry)
                        return;
                    this.pending.delete(key);
                    this.pendingByNonce.delete(nonce);
                    resolve('cancelled');
                };
                entry.onAbort = onAbort;
                request.signal.addEventListener('abort', onAbort, { once: true });
            }
            this.pending.set(key, entry);
            this.pendingByNonce.set(nonce, entry);
            this.logger.info(`im-qqbot: approval sent to QQ, waiting for decision key=${key} private=${requireSuperAdmin}`);
        });
    }
    /** 本回合的投递目标；未注入解析器时沿用会话 replyTarget */
    resolveTarget(sessionId, record) {
        return this.targets ? this.targets.targetFor(sessionId) : record.replyTarget;
    }
    removeAbort(entry) {
        if (entry.onAbort && entry.request.signal) {
            entry.request.signal.removeEventListener('abort', entry.onAbort);
        }
    }
}
//# sourceMappingURL=approval-channel.js.map