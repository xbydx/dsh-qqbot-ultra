/**
 * 群聊心跳扩展：长时间没人说话时，按配置唤醒群会话，让机器人考虑主动发言。
 *
 * 行为要点（与旧实现保持兼容）：
 *  - 仅在 extras.heartbeat.enabled 显式开启后生效；
 *  - 每个群单独缓存最近收到的文本消息，进程内最多 60 条，重启即丢失；
 *  - 优先使用配置的 sessionId，否则在群会话中找最近活跃的目标；
 *  - 唤醒消息的 source.kind 为 'schedule'，由上层按主动消息投递；
 *  - 模型回复 [SILENT]/SILENT 时不发言，下一次 tick 根据状态文件里的
 *    pendingWakeAt / lastSpokeAt 判断上一轮静默还是已发言。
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

const HISTORY_LIMIT = 60;
const TRANSCRIPT_LIMIT = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const WAKE_SETTLE_MS = 5 * MINUTE_MS;
const INITIAL_DELAY_MS = 15000;
const TIME_ZONE = 'Asia/Shanghai';
const FALLBACK_NAME = '群友';

/** 读取 JSON 状态；文件不存在、损坏或不是普通对象时都当作空状态。 */
function loadJsonObject(file) {
    try {
        const value = JSON.parse(readFileSync(file, 'utf8'));
        return value !== null && typeof value === 'object' ? value : {};
    }
    catch {
        return {};
    }
}

/** 持久化状态；磁盘异常只吞掉，不让心跳 tick 中断。 */
function saveJsonObject(file, value) {
    try {
        mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
        writeFileSync(file, JSON.stringify(value, null, 2), { mode: 0o600 });
    }
    catch {
        // 忽略持久化错误
    }
}

/** 按上海时区取日期键，例如 2026-01-31；用于跨天清零每日计数。 */
function calendarDay(at) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date(at));
}

/** 按上海时区取 0–23 的小时数。 */
function hourOfDay(at) {
    const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: TIME_ZONE,
        hour: 'numeric',
        hourCycle: 'h23',
    });
    return Number(formatter.format(new Date(at)));
}

/** 判断小时是否落在 [start, end) 内；start > end 表示跨午夜窗口。 */
function withinHours(hour, start, end) {
    if (start <= end)
        return hour >= start && hour < end;
    return hour >= start || hour < end;
}

/** 把错误转成日志里可读的文字。 */
function errorText(err) {
    return err instanceof Error ? err.message : String(err);
}

/** 群消息缓存：每个群保存 { at, who, text } 列表，超出上限丢弃最旧的。 */
function createGroupHistory() {
    const byGroup = new Map();

    function remember(messageCtx) {
        const raw = messageCtx?.message;
        if (!raw || raw.kind !== 'group')
            return;
        const group = raw.groupOpenid;
        if (!group)
            return;
        const body = typeof raw.content === 'string' ? raw.content.trim() : '';
        if (!body)
            return;

        let entries = byGroup.get(group);
        if (!entries) {
            entries = [];
            byGroup.set(group, entries);
        }
        entries.push({
            at: Date.now(),
            who: raw.senderName || raw.senderId || FALLBACK_NAME,
            text: body.slice(0, 300),
        });
        if (entries.length > HISTORY_LIMIT)
            entries.splice(0, entries.length - HISTORY_LIMIT);
    }

    /** 返回一天内的最近消息：最后时间戳 + 最多 30 行 "[发送者] 内容"。 */
    function snapshot(group, now) {
        const fresh = (byGroup.get(group) ?? []).filter((item) => now - item.at <= DAY_MS);
        if (fresh.length === 0)
            return { last: 0, rows: [] };
        const tail = fresh.slice(-TRANSCRIPT_LIMIT);
        return {
            last: fresh[fresh.length - 1].at,
            rows: tail.map((item) => `[${item.who}] ${item.text}`),
        };
    }

    return { remember, snapshot };
}

/** 选择唤醒目标：先按 sessionId 精确查，再按群范围找最近活跃会话。 */
function pickTarget(agents, manager, cfg) {
    if (cfg.sessionId) {
        const direct = agents.get(cfg.sessionId);
        if (direct) {
            return {
                agent: direct,
                record: manager.findBySessionId?.(cfg.sessionId),
            };
        }
    }

    const matches = [];
    for (const record of manager.sessions?.values?.() ?? []) {
        if (record.scope !== 'group')
            continue;
        if (cfg.groupId && record.peerId !== cfg.groupId)
            continue;
        matches.push(record);
    }
    matches.sort((left, right) => (right.lastActivity ?? 0) - (left.lastActivity ?? 0));
    const best = matches[0];
    return best ? { agent: best.agent, record: best } : undefined;
}

/** 组装发给群聊模型的心跳提示词。 */
function buildWakePrompt(rows) {
    return [
        '【系统心跳】现在群里已经安静了一段时间，没有人新消息。',
        '群聊最近消息（你不在其中，按时间从旧到新）：',
        ...rows,
        '',
        '如果你有自然、简短、贴合当下话题的话想说，就直接输出 1~2 句正文即可（输出会自动发送到这个群）。',
        '可以调用 bili_hot、rebang_hot、bing_search 等工具找点有意思的话题，但不要刷屏，不要重复你最近说过的话。',
        '如果你不想说话，只输出 SILENT，不要输出任何其它文字。',
    ].join('\n');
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
    const history = createGroupHistory();
    const state = loadJsonObject(stateFile);

    let timer;
    let busy = false;
    let disposed = false;

    async function tick() {
        if (busy || disposed)
            return;
        busy = true;
        try {
            const now = Date.now();
            if (!withinHours(hourOfDay(now), Number(cfg.activeStart), Number(cfg.activeEnd)))
                return;

            const today = calendarDay(now);
            if (state.day !== today) {
                state.day = today;
                state.count = 0;
            }

            // 上一轮唤醒后先观察：机器人真的发言则计入次数；超时未发言按静默处理；
            // 还在观察期内则本轮直接跳过。
            if (state.pendingWakeAt) {
                const spokeAt = state.lastSpokeAt ?? 0;
                if (spokeAt >= state.pendingWakeAt) {
                    state.count = (state.count ?? 0) + 1;
                    state.lastSpokeAt = spokeAt;
                    delete state.pendingWakeAt;
                    saveJsonObject(stateFile, state);
                }
                else if (now - state.pendingWakeAt > WAKE_SETTLE_MS) {
                    delete state.pendingWakeAt;
                    state.lastSilentAt = now;
                    saveJsonObject(stateFile, state);
                }
                else {
                    return;
                }
            }

            if ((state.count ?? 0) >= Number(cfg.maxPerDay))
                return;
            if (now - (state.lastSpokeAt ?? 0) < Number(cfg.cooldownMinutes) * MINUTE_MS)
                return;
            if (state.lastSilentAt && now - state.lastSilentAt < Number(cfg.silentCooldownMinutes) * MINUTE_MS)
                return;

            let target;
            try {
                target = pickTarget(agents, manager, cfg);
            }
            catch (err) {
                logger.warn(`im-qqbot: heartbeat 查找会话失败: ${errorText(err)}`);
                return;
            }
            if (!target?.agent)
                return;

            const record = target.record;
            const groupId = cfg.groupId || record?.peerId;
            if (!groupId)
                return;

            const recent = history.snapshot(groupId, now);
            if (recent.rows.length === 0)
                return;
            if (Number(cfg.requireHumanReply) !== 0 && (state.lastSpokeAt ?? 0) > 0 && recent.last <= state.lastSpokeAt)
                return;

            const quietMinutes = recent.last > 0 ? (now - recent.last) / MINUTE_MS : 9999;
            if (quietMinutes < Number(cfg.quietMinutes) || quietMinutes > Number(cfg.maxQuietMinutes))
                return;
            if (Math.random() > Number(cfg.chance))
                return;
            if (record?.agent?.status && record.agent.status !== 'idle')
                return;

            const wakeMessage = createUserMessage({
                content: [{ type: 'text', text: buildWakePrompt(recent.rows) }],
                source: { kind: 'schedule' },
            });
            state.pendingWakeAt = now;
            state.lastQuietMin = Math.round(quietMinutes);
            saveJsonObject(stateFile, state);

            const quietRounded = Math.round(quietMinutes);
            logger.info(`im-qqbot: heartbeat 唤醒会话 ${record?.sessionId ?? cfg.sessionId}（安静 ${quietRounded} 分钟）`);
            await target.agent.followup(wakeMessage);
        }
        catch (err) {
            logger.warn(`im-qqbot: heartbeat tick 失败: ${errorText(err)}`);
        }
        finally {
            busy = false;
        }
    }

    const intervalMs = Math.max(60, Number(cfg.tickSeconds) || 300) * 1000;
    ctx.effect(() => {
        timer = setInterval(() => { void tick(); }, intervalMs);
        timer.unref?.();
        const firstRun = setTimeout(() => { void tick(); }, INITIAL_DELAY_MS);
        firstRun.unref?.();
        return () => {
            disposed = true;
            clearInterval(timer);
            clearTimeout(firstRun);
        };
    }, 'im-qqbot.extras.heartbeat');

    logger.info(`im-qqbot: heartbeat 已启用（tick=${Math.round(intervalMs / 1000)}s）`);
    return {
        recordInbound: (messageCtx) => history.remember(messageCtx),
        tick,
    };
}

export default { installHeartbeat };
