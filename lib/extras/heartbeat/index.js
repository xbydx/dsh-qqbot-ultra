/**
 * heartbeat — 让机器人像群友一样在冷场时主动冒泡。
 *
 * 这是 dsh-qqbot-plus（zaofan, MIT）heartbeat 的 ultra 适配版：原版硬编码了作者
 * 自己的群与 /Users/yangfan 下的一组文件，这里改为：
 *  - 默认关闭（extras.heartbeat.enabled 必须显式设 true）；
 *  - 群聊记录来自插件内存里收到的群消息（按群缓冲，最多 60 条，进程重启即清空）；
 *  - 唤醒目标由配置的 groupId 自动匹配 SessionManager 中的群会话，无需手填 sessionId；
 *  - 静默约定：输出 `[SILENT]` 或 `SILENT` 即视为不说话（不需要额外的 reply_gate 工具）。
 *
 * 唤醒用 source.kind='schedule'，ultra 的 TurnTracker 会把它归为 internal，输出按
 * proactive 方式送到对应群的 QQ 地址（无需等用户先发消息）。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { PLUGIN_HOME } from '../../shared/dirs.js';

const DEFAULTS = {
    enabled: false,
    groupId: '',
    sessionId: '',
    quietMinutes: 20,
    maxQuietMinutes: 180,
    cooldownMinutes: 45,
    silentCooldownMinutes: 60,
    requireHumanReply: true,
    maxPerDay: 2,
    activeStart: 8,
    activeEnd: 24,
    chance: 0.35,
    tickSeconds: 300,
};
const MAX_BUFFER = 60;

function readState(file) {
    try {
        const parsed = JSON.parse(readFileSync(file, 'utf8'));
        return parsed && typeof parsed === 'object' ? parsed : {};
    }
    catch {
        return {};
    }
}

function writeState(file, state) {
    try {
        mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
        writeFileSync(file, JSON.stringify(state, null, 2), { mode: 0o600 });
    }
    catch {
        // 状态文件写失败不阻断心跳
    }
}

function dayKey(at) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date(at));
}

export function installHeartbeat(ctx, config, logger, deps = {}, heartbeatConfig = {}) {
    const cfg = { ...DEFAULTS, ...(heartbeatConfig ?? {}) };
    if (!cfg.enabled) {
        logger.info('im-qqbot: heartbeat 未启用（extras.heartbeat.enabled=false）');
        return undefined;
    }
    const manager = deps.manager;
    const agents = ctx.get('agents');
    if (!manager || typeof agents?.get !== 'function') {
        logger.warn('im-qqbot: heartbeat 需要 agents 服务与 SessionManager，已跳过');
        return undefined;
    }
    const stateFile = cfg.stateFile || join(PLUGIN_HOME, 'heartbeat.json');

    /** groupId → 最近群消息（只保留文本与发送者，最多 MAX_BUFFER 条） */
    const buffers = new Map();
    function recordInbound(messageCtx) {
        try {
            const msg = messageCtx?.message;
            if (!msg || msg.kind !== 'group')
                return;
            const groupId = msg.groupOpenid;
            if (!groupId)
                return;
            const text = typeof msg.content === 'string' ? msg.content.trim() : '';
            if (!text)
                return;
            const list = buffers.get(groupId) ?? [];
            list.push({
                at: Date.now(),
                who: msg.senderName || msg.senderId || '群友',
                text: text.slice(0, 300),
            });
            while (list.length > MAX_BUFFER)
                list.shift();
            buffers.set(groupId, list);
        }
        catch {
            // 记录失败不影响消息处理
        }
    }

    function recentGroupMessages(groupId, now) {
        const list = (buffers.get(groupId) ?? []).filter((e) => now - e.at <= 24 * 3600 * 1000);
        if (list.length === 0)
            return { last: 0, rows: [] };
        const rows = list.slice(-30).map((e) => `[${e.who}] ${e.text}`);
        return { last: list[list.length - 1].at, rows };
    }

    const state = readState(stateFile);
    let timer;
    let running = false;
    let stopped = false;

    function resolveTargetAgent() {
        if (cfg.sessionId) {
            const byId = agents.get(cfg.sessionId);
            if (byId)
                return { agent: byId, record: manager.findBySessionId?.(cfg.sessionId) };
        }
        const candidates = [];
        for (const record of manager.sessions?.values?.() ?? []) {
            if (record.scope !== 'group')
                continue;
            if (cfg.groupId && record.peerId !== cfg.groupId)
                continue;
            candidates.push(record);
        }
        candidates.sort((a, b) => (b.lastActivity ?? 0) - (a.lastActivity ?? 0));
        const record = candidates[0];
        return record ? { agent: record.agent, record } : undefined;
    }

    async function tick() {
        if (running || stopped)
            return;
        running = true;
        try {
            const now = Date.now();
            const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Shanghai', hour: 'numeric', hourCycle: 'h23' }).format(new Date(now)));
            const activeStart = Number(cfg.activeStart);
            const activeEnd = Number(cfg.activeEnd);
            const inActive = activeStart <= activeEnd
                ? hour >= activeStart && hour < activeEnd
                : hour >= activeStart || hour < activeEnd;
            if (!inActive)
                return;
            const today = dayKey(now);
            if (state.day !== today) {
                state.day = today;
                state.count = 0;
            }
            // pendingWakeAt：上次心跳唤醒后，观察机器人有没有真的发言
            if (state.pendingWakeAt) {
                const lastSelf = state.lastSpokeAt ?? 0;
                if (lastSelf >= state.pendingWakeAt) {
                    state.count = (state.count ?? 0) + 1;
                    state.lastSpokeAt = lastSelf;
                    delete state.pendingWakeAt;
                    writeState(stateFile, state);
                }
                else if (now - state.pendingWakeAt > 5 * 60 * 1000) {
                    delete state.pendingWakeAt;
                    state.lastSilentAt = now;
                    writeState(stateFile, state);
                }
                else {
                    return;
                }
            }
            if ((state.count ?? 0) >= Number(cfg.maxPerDay))
                return;
            const sinceSpoke = now - (state.lastSpokeAt ?? 0);
            if (sinceSpoke < Number(cfg.cooldownMinutes) * 60 * 1000)
                return;
            if (state.lastSilentAt && now - state.lastSilentAt < Number(cfg.silentCooldownMinutes) * 60 * 1000)
                return;
            let target;
            try {
                target = resolveTargetAgent();
            }
            catch (err) {
                logger.warn(`im-qqbot: heartbeat 查找会话失败: ${err instanceof Error ? err.message : String(err)}`);
                return;
            }
            if (!target?.agent)
                return;
            const record = target.record;
            const groupId = cfg.groupId || record?.peerId;
            if (!groupId)
                return;
            const recent = recentGroupMessages(groupId, now);
            if (recent.rows.length === 0)
                return;
            if (Number(cfg.requireHumanReply) !== 0 && (state.lastSpokeAt ?? 0) > 0 && recent.last <= state.lastSpokeAt)
                return;
            const quietMin = recent.last > 0 ? (now - recent.last) / 60000 : 9999;
            if (quietMin < Number(cfg.quietMinutes) || quietMin > Number(cfg.maxQuietMinutes))
                return;
            if (Math.random() > Number(cfg.chance))
                return;
            if (record?.agent?.status && record.agent.status !== 'idle')
                return;
            const prompt = [
                '【系统心跳】现在群里已经安静了一段时间，没有人新消息。',
                `群聊最近消息（你不在其中，按时间从旧到新）：`,
                ...recent.rows,
                '',
                '如果你有自然、简短、贴合当下话题的话想说，就直接输出 1~2 句正文即可（输出会自动发送到这个群）。',
                '可以调用 bili_hot、rebang_hot、bing_search 等工具找点有意思的话题，但不要刷屏，不要重复你最近说过的话。',
                '如果你不想说话，只输出 SILENT，不要输出任何其它文字。',
            ].join('\n');
            const message = createUserMessage({
                content: [{ type: 'text', text: prompt }],
                source: { kind: 'schedule' },
            });
            state.pendingWakeAt = now;
            state.lastQuietMin = Math.round(quietMin);
            writeState(stateFile, state);
            logger.info(`im-qqbot: heartbeat 唤醒会话 ${record?.sessionId ?? cfg.sessionId}（安静 ${Math.round(quietMin)} 分钟）`);
            await target.agent.followup(message);
        }
        catch (err) {
            logger.warn(`im-qqbot: heartbeat tick 失败: ${err instanceof Error ? err.message : String(err)}`);
        }
        finally {
            running = false;
        }
    }

    const tickMs = Math.max(60, Number(cfg.tickSeconds) || 300) * 1000;
    ctx.effect(() => {
        timer = setInterval(() => { void tick(); }, tickMs);
        timer.unref?.();
        const kick = setTimeout(() => { void tick(); }, 15000);
        kick.unref?.();
        return () => {
            stopped = true;
            clearInterval(timer);
            clearTimeout(kick);
        };
    }, 'im-qqbot.extras.heartbeat');

    logger.info(`im-qqbot: heartbeat 已启用（tick=${Math.round(tickMs / 1000)}s）`);
    return { recordInbound, tick };
}

export default { installHeartbeat };
