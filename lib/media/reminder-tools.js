/**
 * 定时提醒工具（v0.15.0）：reminder_add / reminder_list / reminder_remove。
 * 到点由 ReminderService 用 sender 主动发消息到创建提醒的会话。
 */
import { parseDueAt } from '../extras/reminder/index.js';

const OUT = {
    schema: {
        type: 'object',
        properties: { text: { type: 'string' } },
        required: ['text'],
        additionalProperties: false,
    },
    render: (_args, value) => [{ type: 'text', text: value.text }],
};

function currentTarget(agent, manager, targets) {
    const agentId = agent?.id;
    let fromTurn;
    if (targets !== undefined && typeof agentId === 'string' && agentId !== '') {
        fromTurn = targets.targetFor(agentId);
    }
    return fromTurn ?? manager.findByAgent?.(agent)?.replyTarget;
}

const fmtTime = (ms) => new Date(ms).toLocaleString('zh-CN', { hour12: false });
const REPEAT_LABEL = { none: '一次性', daily: '每天同一时间', weekly: '每周同一时间' };

export function registerReminderTools(ctx, service, manager, logger, targets, suffix) {
    const nameOf = (base) => (suffix ? `${base}_${suffix}` : base);
    try {
        ctx.inject(['tools'], (scopedCtx) => {
            try {
                const tools = scopedCtx.get('tools');
                if (!tools?.register) {
                    logger.warn('im-qqbot: tools 服务不可用，提醒工具未注册');
                    return;
                }
                tools.register({
                    name: nameOf('reminder_add'),
                    description: 'Create a timed reminder that proactively messages THIS QQ conversation when due. Use for "提醒我…/到点告诉我/明天早上叫我" requests. Give either delay_seconds (seconds from now) or at (ISO time like "2026-12-27T08:00:00+08:00" or epoch ms/s). repeat: none (default) | daily | weekly. The reminder text is sent as-is to this chat.',
                    parameters: {
                        type: 'object',
                        properties: {
                            text: { type: 'string', description: 'Reminder message to send when due (what to remind about).' },
                            delay_seconds: { type: 'number', description: 'Delay in seconds from now (e.g. 600 = 10 minutes later). Prefer this for relative times like "10分钟后/半小时后/明天早上8点" converted to seconds.' },
                            at: { type: 'string', description: 'Absolute due time: ISO-8601 string with timezone (e.g. 2026-12-27T08:00:00+08:00) or epoch seconds/ms as string.' },
                            repeat: { type: 'string', enum: ['none', 'daily', 'weekly'], description: 'Repeat rule: none = once (default), daily = every day at the same time, weekly = every week.' },
                        },
                        required: ['text'],
                        additionalProperties: false,
                    },
                    output: OUT,
                    async execute(args, exec) {
                        const target = currentTarget(exec?.agent, manager, targets);
                        if (!target || typeof target.targetId !== 'string' || !target.targetId)
                            throw new Error('reminder_add: 无法确定当前 QQ 会话，请在 QQ 对话里使用');
                        const dueAt = parseDueAt(args, Date.now());
                        if (dueAt === null)
                            throw new Error('reminder_add: 需要提供 delay_seconds（从现在起多少秒）或 at（ISO 时间/时间戳）；绝对时间不能早于当前时间');
                        const item = service.add({ target: { scope: target.scope, targetId: target.targetId }, text: args.text, dueAt, repeat: args.repeat, createdBy: exec?.agent?.id ?? '' });
                        const repeat = REPEAT_LABEL[item.repeat] || REPEAT_LABEL.none;
                        return { text: `已创建提醒（${item.id}）：${fmtTime(item.dueAt)} · ${repeat}\n内容：${item.text}` };
                    },
                });
                tools.register({
                    name: nameOf('reminder_list'),
                    description: 'List pending timed reminders of THIS QQ conversation.',
                    parameters: { type: 'object', properties: {}, additionalProperties: false },
                    output: OUT,
                    async execute(_args, exec) {
                        const target = currentTarget(exec?.agent, manager, targets);
                        if (!target)
                            throw new Error('reminder_list: 无法确定当前 QQ 会话');
                        const rows = service.list({ scope: target.scope, targetId: target.targetId });
                        if (rows.length === 0)
                            return { text: '当前会话没有待触发的提醒。' };
                        return { text: `当前会话有待触发提醒 ${rows.length} 条：\n` + rows.map((it) => `- ${it.id}｜${fmtTime(it.dueAt)}｜${REPEAT_LABEL[it.repeat] || it.repeat}｜${it.text}`).join('\n') };
                    },
                });
                tools.register({
                    name: nameOf('reminder_remove'),
                    description: 'Cancel a pending timed reminder of THIS QQ conversation by its id (get ids from reminder_list or reminder_add).',
                    parameters: {
                        type: 'object',
                        properties: { id: { type: 'string', description: 'Reminder id, e.g. r1abc2def.' } },
                        required: ['id'],
                        additionalProperties: false,
                    },
                    output: OUT,
                    async execute(args, exec) {
                        const target = currentTarget(exec?.agent, manager, targets);
                        if (!target)
                            throw new Error('reminder_remove: 无法确定当前 QQ 会话');
                        const ok = service.remove(String(args.id ?? '').trim(), { scope: target.scope, targetId: target.targetId });
                        if (!ok)
                            throw new Error(`reminder_remove: 当前会话没有 id 为「${args.id}」的提醒（可用 reminder_list 查看）`);
                        return { text: `已取消提醒：${args.id}` };
                    },
                });
                logger.info(`im-qqbot: 定时提醒工具已注册（${nameOf('reminder_add')} / reminder_list / reminder_remove）`);
            }
            catch (err) {
                logger.warn(`im-qqbot: 提醒工具注册失败: ${err instanceof Error ? err.message : String(err)}`);
            }
        });
    }
    catch (err) {
        logger.warn(`im-qqbot: 提醒工具依赖 tools 不可用: ${err instanceof Error ? err.message : String(err)}`);
    }
}