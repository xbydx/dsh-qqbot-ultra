/**
 * 按钮互动（v0.16.0，功能14）：投票 qqbot_poll + 菜单 qqbot_menu。
 * 复用 QQ 按钮回调（interaction）通道，button_data 的 t 为 'poll' / 'menu'。
 */
import { randomUUID } from 'node:crypto';
import { buttonLabel, encodeButtonData, decodeButtonData } from './button-utils.js';

function makeNonce() { return randomUUID().slice(0, 8); }

export function buildPollKeyboard(nonce, options) {
    const buttons = options.slice(0, 10).map((opt, i) => ({
        id: `poll-${i}`,
        render_data: { label: buttonLabel(`${i + 1}. ${opt}`), visited_label: buttonLabel(`✓ ${opt}`), style: i % 2 === 0 ? 1 : 0 },
        action: { type: 1, permission: { type: 2 }, click_limit: 1, data: encodeButtonData({ t: 'poll', n: nonce, i }) },
        group_id: `poll-${nonce}`,
    }));
    const rows = [];
    for (let i = 0; i < buttons.length; i += 2) rows.push({ buttons: buttons.slice(i, i + 2) });
    return { content: { rows } };
}

export function renderPollResult(poll) {
    const counts = poll.options.map(() => 0);
    for (const idx of Object.values(poll.votes)) if (Number.isInteger(idx) && counts[idx] !== undefined) counts[idx] += 1;
    const total = Object.keys(poll.votes).length;
    const lines = [`📊 ${poll.question}（共 ${total} 票）`];
    poll.options.forEach((opt, i) => {
        const pct = total > 0 ? Math.round((counts[i] / total) * 100) : 0;
        lines.push(`${i + 1}. ${opt} — ${counts[i]} 票（${pct}%）`);
    });
    return lines.join('\n');
}

export class PollChannel {
    constructor(logger) { this.logger = logger; this.polls = new Map(); }

    create({ question, options, scope, targetId }) {
        const nonce = makeNonce();
        const poll = { nonce, question, options: options.slice(), votes: {}, scope, targetId, createdAt: Date.now() };
        this.polls.set(nonce, poll);
        return { poll, keyboard: buildPollKeyboard(nonce, poll.options) };
    }

    async handleInteraction(event, sender) {
        const button = decodeButtonData(event.data?.resolved?.button_data);
        if (!button || button.t !== 'poll') return false;
        const poll = this.polls.get(button.n);
        if (!poll) return false;
        const i = Number(button.i);
        if (!Number.isInteger(i) || i < 0 || i >= poll.options.length) return false;
        const voter = event.group_member_openid ?? event.user_openid ?? 'unknown';
        poll.votes[voter] = i;
        const text = renderPollResult(poll);
        try {
            await sender.sendMarkdown({ scope: poll.scope, targetId: poll.targetId }, text, { keyboard: buildPollKeyboard(poll.nonce, poll.options) });
        } catch (err) {
            this.logger?.warn?.(`im-qqbot: 投票结果发送失败: ${err instanceof Error ? err.message : String(err)}`);
        }
        return true;
    }
}

export function buildMenuKeyboard(nonce, items) {
    const buttons = items.slice(0, 10).map((it, i) => ({
        id: `menu-${i}`,
        render_data: { label: buttonLabel(it.label || String(i + 1)), visited_label: buttonLabel(it.label || String(i + 1)), style: 0 },
        action: { type: 1, permission: { type: 2 }, click_limit: 1, data: encodeButtonData({ t: 'menu', n: nonce, i }) },
        group_id: `menu-${nonce}`,
    }));
    const rows = [];
    for (let i = 0; i < buttons.length; i += 2) rows.push({ buttons: buttons.slice(i, i + 2) });
    return { content: { rows } };
}

export class MenuChannel {
    constructor(logger) { this.logger = logger; this.menus = new Map(); }

    create({ title, items, scope, targetId }) {
        const nonce = makeNonce();
        const menu = { nonce, title, items: items.slice(), scope, targetId, createdAt: Date.now() };
        this.menus.set(nonce, menu);
        return { menu, keyboard: buildMenuKeyboard(nonce, menu.items) };
    }

    async handleInteraction(event, sender) {
        const button = decodeButtonData(event.data?.resolved?.button_data);
        if (!button || button.t !== 'menu') return false;
        const menu = this.menus.get(button.n);
        if (!menu) return false;
        const item = menu.items[Number(button.i)];
        if (!item) return false;
        const scope = menu.scope || (event.group_openid ? 'group' : 'c2c');
        const targetId = menu.targetId || (scope === 'group' ? event.group_openid : event.user_openid);
        try {
            await sender.sendMarkdown({ scope, targetId }, item.text || item.label || '');
        } catch (err) {
            this.logger?.warn?.(`im-qqbot: 菜单回应发送失败: ${err instanceof Error ? err.message : String(err)}`);
        }
        return true;
    }
}

const OUT = {
    schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
    render: (_a, v) => [{ type: 'text', text: v.text }],
};

function currentTarget(agent, manager, targets) {
    const id = agent?.id;
    const fromTurn = targets && typeof id === 'string' && id ? targets.targetFor?.(id) : undefined;
    return fromTurn ?? manager?.findByAgent?.(agent)?.replyTarget;
}

export function registerInteractionTools(ctx, deps, suffix) {
    const nameOf = (base) => (suffix ? `${base}_${suffix}` : base);
    const { sender, pollChannel, menuChannel, manager, turnTracker, logger } = deps;
    try {
        ctx.inject(['tools'], (scopedCtx) => {
            const tools = scopedCtx.get('tools');
            if (!tools?.register) return;
            tools.register({
                name: nameOf('qqbot_poll'),
                description: 'Post a button poll in THIS QQ conversation. Users click one option (one click per person, repeat clicks update their vote and re-post the tally). Use for "投个票/选哪个/大家意见" requests.',
                parameters: {
                    type: 'object',
                    properties: {
                        question: { type: 'string', description: 'Poll question, e.g. 「周末去哪玩？」' },
                        options: { type: 'array', items: { type: 'string' }, description: '2-10 options (button labels longer than 10 chars are truncated).' },
                    },
                    required: ['question', 'options'],
                    additionalProperties: false,
                },
                output: OUT,
                execute: async (args, exec) => {
                    const target = currentTarget(exec?.agent, manager, turnTracker);
                    if (!target?.targetId) throw new Error('qqbot_poll: 无法确定当前 QQ 会话');
                    const options = (Array.isArray(args?.options) ? args.options : []).map((s) => String(s).trim()).filter(Boolean).slice(0, 10);
                    if (options.length < 2) throw new Error('qqbot_poll: 至少需要 2 个选项');
                    const { poll, keyboard } = pollChannel.create({ question: String(args?.question ?? '').trim() || '投票', options, scope: target.scope, targetId: target.targetId });
                    await sender.sendMarkdown({ scope: target.scope, targetId: target.targetId }, `📊 ${poll.question}\n请点击下方按钮投票：`, { keyboard });
                    return { text: `已发起投票（${poll.nonce}）：${poll.question}｜选项：${options.join(' / ')}` };
                },
            });
            tools.register({
                name: nameOf('qqbot_menu'),
                description: 'Send a clickable button menu in THIS QQ conversation. When the user clicks an item, the bot replies with that item\'s text (e.g. FAQ answers, quick options).',
                parameters: {
                    type: 'object',
                    properties: {
                        title: { type: 'string', description: 'Menu title text shown above the buttons.' },
                        items: {
                            type: 'array',
                            items: {
                                type: 'object',
                                properties: { label: { type: 'string' }, text: { type: 'string', description: 'Reply sent when this item is clicked.' } },
                                required: ['label', 'text'],
                                additionalProperties: false,
                            },
                            description: '1-10 menu items.',
                        },
                    },
                    required: ['title', 'items'],
                    additionalProperties: false,
                },
                output: OUT,
                execute: async (args, exec) => {
                    const target = currentTarget(exec?.agent, manager, turnTracker);
                    if (!target?.targetId) throw new Error('qqbot_menu: 无法确定当前 QQ 会话');
                    const items = (Array.isArray(args?.items) ? args.items : [])
                        .filter((it) => it && typeof it.label === 'string' && typeof it.text === 'string')
                        .map((it) => ({ label: it.label.trim(), text: it.text })).filter((it) => it.label).slice(0, 10);
                    if (items.length === 0) throw new Error('qqbot_menu: 至少需要 1 个菜单项');
                    const { menu, keyboard } = menuChannel.create({ title: String(args?.title ?? '').trim() || '请选择', items, scope: target.scope, targetId: target.targetId });
                    await sender.sendMarkdown({ scope: target.scope, targetId: target.targetId }, `📋 ${menu.title}`, { keyboard });
                    return { text: `已发送菜单（${menu.nonce}）：${menu.title}｜${items.map((it) => it.label).join(' / ')}` };
                },
            });
            logger?.info?.(`im-qqbot: 互动按钮工具已注册（${nameOf('qqbot_poll')} / qqbot_menu）`);
        });
    } catch (err) {
        logger?.warn?.(`im-qqbot: 互动按钮工具注册失败: ${err instanceof Error ? err.message : String(err)}`);
    }
}