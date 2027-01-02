import { createManagedInterval, stopManagedTimer } from '../../process/supervisor.js';
/**
 * heartbeat：冷场时唤醒群会话，让机器人自己决定要不要主动说话。
 *
 * 结构：
 *   存储层   readSnapshot / writeSnapshot + 逐群消息环形缓存
 *   判定层   collectGate() 汇总“此刻能否考虑唤醒”的原因，返回 null 表示放行
 *   执行层   tick() 取得判定结果后，再筛选目标群、检查发言意愿并投递
 *
 * 兼容约定：状态文件字段（day/count/pendingWakeAt/lastSpokeAt/lastSilentAt/lastQuietMin）
 * 与旧版一致；唤醒消息 source.kind='schedule'；模型只输出 SILENT 即保持沉默。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createUserMessage } from '@deepseek-ai/dsh-llm';
import { resolveBotDataDir } from '../../shared/bot-storage.js';

const DEFAULTS = {
    enabled: false, groupId: '', sessionId: '',
    quietMinutes: 20, maxQuietMinutes: 180,
    cooldownMinutes: 45, silentCooldownMinutes: 60,
    requireHumanReply: true, maxPerDay: 2,
    activeStart: 8, activeEnd: 24,
    chance: 0.35, tickSeconds: 300,
};

const SH = 'Asia/Shanghai';
const MIN = 60000;
const LOG = 'im-qqbot: heartbeat ';
const DAY_FORMAT = new Intl.DateTimeFormat('en-CA', { timeZone: SH });
const HOUR_FORMAT = new Intl.DateTimeFormat('en-US', { timeZone: SH, hour: 'numeric', hourCycle: 'h23' });
const PROMPT_TOP = [
    '【系统心跳】群里已经安静了一段时间，没有新消息。',
    '群聊最近消息（你不在其中，按时间从旧到新）：',
];
const PROMPT_BOTTOM = [
    '',
    '如果有自然、简短、贴合当下话题的话想说，直接输出 1~2 句正文即可（会自动发到这个群）。',
    '也可以调用 bili_hot、rebang_hot、bing_search 等工具找话题，但不要刷屏，不要重复最近说过的话。',
    '不想说话时只输出 SILENT，不要输出任何其它文字。',
];

const errText = (err) => (err instanceof Error ? err.message : String(err));

function readSnapshot(file) {
    try {
        const value = JSON.parse(readFileSync(file, 'utf8'));
        return value && typeof value === 'object' ? value : {};
    } catch { return {}; }
}

function writeSnapshot(file, snapshot) {
    try {
        mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
        writeFileSync(file, JSON.stringify(snapshot, null, 2), { mode: 0o600 });
    } catch { /* 持久化失败不阻断心跳 */ }
}

/** 每个群一份消息列表；新消息追加，超过 60 条时从头部裁掉。 */
function createRing() {
    const groups = new Map();
    return {
        push(ctx) {
            const m = ctx?.message;
            if (!m || m.kind !== 'group' || !m.groupOpenid) return;
            if (typeof m.content !== 'string') return;
            const text = m.content.trim();
            if (!text) return;
            const entry = { at: Date.now(), who: m.senderName || m.senderId || '群友', text: text.slice(0, 300) };
            const list = groups.get(m.groupOpenid) || [];
            list.push(entry);
            if (list.length > 60) list.splice(0, list.length - 60);
            if (!groups.has(m.groupOpenid)) groups.set(m.groupOpenid, list);
        },
        /** 取最近 24 小时内的最后一条时间与最多 30 行转写。 */
        window(groupId, now) {
            const fresh = (groups.get(groupId) || []).filter((e) => now - e.at <= 86400000);
            return {
                last: fresh.length ? fresh[fresh.length - 1].at : 0,
                rows: fresh.slice(-30).map((e) => `[${e.who}] ${e.text}`),
            };
        },
    };
}

/** 按 sessionId 精确查找，否则在群会话里取 lastActivity 最大者。 */
function locateSession(agents, manager, cfg) {
    if (cfg.sessionId) {
        const agent = agents.get(cfg.sessionId);
        if (agent) return { agent, record: manager.findBySessionId?.(cfg.sessionId) };
    }
    const pool = [...(manager.sessions?.values?.() || [])].filter((r) => r.scope === 'group' && (!cfg.groupId || r.peerId === cfg.groupId));
    pool.sort((x, y) => (y.lastActivity ?? 0) - (x.lastActivity ?? 0));
    const record = pool[0];
    return record ? { agent: record.agent, record } : undefined;
}

export function installHeartbeat(ctx, config, logger, deps = {}, heartbeatConfig = {}) {
    const cfg = Object.assign({}, DEFAULTS, heartbeatConfig || {});
    if (!cfg.enabled) { logger.info(LOG + '未启用（extras.heartbeat.enabled=false）'); return undefined; }
    const manager = deps.manager;
    const agents = ctx.get('agents');
    if (!manager || typeof agents?.get !== 'function') { logger.warn(LOG + '需要 agents 服务与 SessionManager，已跳过'); return undefined; }

    const stateFile = cfg.stateFile || join(resolveBotDataDir('heartbeat', config?.appId), 'heartbeat.json');
    const ring = createRing();
    const state = readSnapshot(stateFile);
    let inFlight = false, disposed = false, interval;

    /** 判断一组 [start, end) 小时窗口，start>end 时按跨午夜处理。 */
    const hourAllowed = (now) => {
        const h = Number(HOUR_FORMAT.format(new Date(now)));
        const a = Number(cfg.activeStart), b = Number(cfg.activeEnd);
        return a <= b ? (h >= a && h < b) : (h >= a || h < b);
    };

    /** 处理上一轮唤醒的结果；返回 true 表示本轮应暂停。 */
    const settleWake = (now) => {
        if (!state.pendingWakeAt) return false;
        const self = state.lastSpokeAt ?? 0;
        if (self >= state.pendingWakeAt) {
            state.count = (state.count ?? 0) + 1;
            state.lastSpokeAt = self;
            delete state.pendingWakeAt;
            writeSnapshot(stateFile, state);
            return false;
        }
        if (now - state.pendingWakeAt > 300000) {
            delete state.pendingWakeAt;
            state.lastSilentAt = now;
            writeSnapshot(stateFile, state);
            return false;
        }
        return true;
    };

    /** 所有前置闸门；返回 null 表示可以继续寻找唤醒目标，否则返回原因标签。 */
    const collectGate = (now) => {
        if (!hourAllowed(now)) return 'window';
        const day = DAY_FORMAT.format(new Date(now));
        if (state.day !== day) { state.day = day; state.count = 0; }
        if (settleWake(now)) return 'observing';
        if ((state.count ?? 0) >= Number(cfg.maxPerDay)) return 'daily-limit';
        if (now - (state.lastSpokeAt ?? 0) < Number(cfg.cooldownMinutes) * MIN) return 'cooldown';
        if (state.lastSilentAt && now - state.lastSilentAt < Number(cfg.silentCooldownMinutes) * MIN) return 'silent-cooldown';
        return null;
    };

    /** 真正尝试唤醒；所有不满足的条件都安静地放弃。 */
    const attemptWake = async (now) => {
        // v0.38.0：安静时段（设置页「实用增强 → 安静时段」）跳过冷场主动冒泡
        try {
            const q = config?.extras?.pro?.quiet;
            if (q?.enabled === true) {
                const { inQuietWindow } = await import('../pro/time.js');
                if (inQuietWindow(new Date(now), q.start || '23:00', q.end || '07:00')) return;
            }
        } catch { /* 安静时段检查失败不影响原有逻辑 */ }
        let target;
        try { target = locateSession(agents, manager, cfg); }
        catch (err) { logger.warn(LOG + '查找会话失败: ' + errText(err)); return; }
        if (!target?.agent) return;
        const groupId = cfg.groupId || target.record?.peerId;
        if (!groupId) return;

        const recent = ring.window(groupId, now);
        if (!recent.rows.length) return;
        if (Number(cfg.requireHumanReply) !== 0 && (state.lastSpokeAt ?? 0) > 0 && recent.last <= state.lastSpokeAt) return;

        const quiet = recent.last > 0 ? (now - recent.last) / MIN : 9999;
        if (quiet < Number(cfg.quietMinutes) || quiet > Number(cfg.maxQuietMinutes)) return;
        if (Math.random() > Number(cfg.chance)) return;
        const agentStatus = target.record?.agent?.status;
        if (agentStatus && agentStatus !== 'idle') return;

        const prompt = PROMPT_TOP.concat(recent.rows, PROMPT_BOTTOM).join('\n');
        const wakeMessage = createUserMessage({ content: [{ type: 'text', text: prompt }], source: { kind: 'schedule' } });
        state.pendingWakeAt = now;
        state.lastQuietMin = Math.round(quiet);
        writeSnapshot(stateFile, state);
        logger.info(`${LOG}唤醒会话 ${target.record?.sessionId ?? cfg.sessionId}（安静 ${Math.round(quiet)} 分钟）`);
        await target.agent.followup(wakeMessage);
    };

    async function tick() {
        if (inFlight || disposed) return;
        inFlight = true;
        try {
            const now = Date.now();
            if (collectGate(now)) return;
            await attemptWake(now);
        } catch (err) {
            logger.warn(LOG + 'tick 失败: ' + errText(err));
        } finally { inFlight = false; }
    }

    const period = Math.max(60, Number(cfg.tickSeconds) || 300) * 1000;
    ctx.effect(() => {
        interval = createManagedInterval('tasks', () => { void tick(); }, period, { label: 'heartbeat' });
        const first = setTimeout(() => { void tick(); }, 15000);
        first.unref?.();
        return () => { disposed = true; stopManagedTimer(interval); clearTimeout(first); };
    }, 'im-qqbot.extras.heartbeat');

    logger.info(`${LOG}已启用（tick=${Math.round(period / 1000)}s）`);
    return {
        recordInbound(messageCtx) { try { ring.push(messageCtx); } catch { /* 忽略坏消息 */ } },
        tick,
    };
}

export default { installHeartbeat };
