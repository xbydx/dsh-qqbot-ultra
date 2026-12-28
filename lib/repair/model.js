/**
 * 修复模型调用（v0.17.0）。
 * 用 DSH 的 llm 服务让用户选择的模型参与修复决策：
 *   - 读取诊断结果 → 返回结构化 JSON 动作（fix/config/note）；
 *   - 动作经过白名单过滤（sanitizeModelActions），只允许内置检查项 id、安全配置分组和备注，绝不放行任意命令。
 */
import { ALL_REPAIR_ITEMS } from './catalog.js';
import { sanitizeModelActions } from './engine.js';

export const REPAIR_MODEL_PROMPT = `你是 dsh-qqbot-ultra（QQ 官方机器人插件）的「诊断与修复」助手。
用户刚刚运行了诊断（可能也跑了内置自动修复），下面是诊断结果。请只输出一个 JSON 对象，不要输出任何解释性文字或 Markdown 代码块之外的内容。

JSON 格式：
{
  "actions": [
    { "type": "fix", "itemId": "内置检查项 id", "reason": "为什么建议再修一次" },
    { "type": "config", "patch": { "extras 内的分组名": { ... } }, "reason": "为什么建议改这些配置" },
    { "type": "note", "text": "给用户的建议（中文，简短）" }
  ]
}

约束：
1. itemId 只能从提供的候选检查项 id 中选择；
2. config 只能包含以下分组：reply, tts, groupPolicy, security, permissions, sticker, repair；
3. 无法自动修复的问题（如缺少 Python/ffmpeg/凭据）请用 note 给出可操作建议；
4. 不要建议删除用户数据、不要建议执行任何 shell 命令、不要编造不存在的配置项；
5. actions 控制在 5 条以内，没有需要做的就返回 {"actions":[]}。`;

function finishError(finish) {
    switch (finish?.kind) {
        case 'error':
        case 'aborted':
            return new Error(finish.failure?.message ?? '模型调用失败');
        default:
            return undefined;
    }
}

/** 从模型文本中提取 JSON（容忍 ```json 代码块与前后说明文字）。 */
export function parseModelReply(text) {
    const raw = String(text ?? '').trim();
    if (!raw) return { actions: [], parseError: '模型返回为空' };
    const candidates = [];
    const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
    if (fenced) candidates.push(fenced[1].trim());
    candidates.push(raw);
    const first = raw.indexOf('{');
    const last = raw.lastIndexOf('}');
    if (first >= 0 && last > first) candidates.push(raw.slice(first, last + 1));
    for (const c of candidates) {
        try {
            const parsed = JSON.parse(c);
            if (parsed && typeof parsed === 'object') {
                if (!Array.isArray(parsed.actions)) return { actions: [], notes: [], parseError: '模型 JSON 缺少 actions 数组' };
                const { actions, out } = sanitizeModelActions(parsed.actions);
                return { actions, notes: out.notes, configPatch: out.configPatch, items: out.items, parseError: '' };
            }
        } catch { /* try next */ }
    }
    return { actions: [], notes: [], parseError: '无法解析模型返回的 JSON' };
}

/** 调修复模型；返回 { ok, enabled, notes, actions, configPatch, items, error? }。 */
export async function runRepairModel({ ctx, model, selections, diagnosticResults, repairResults }) {
    const provider = String(model?.provider ?? '').trim();
    const modelId = String(model?.model ?? '').trim();
    if (!provider || !modelId) return { ok: false, enabled: false, notes: [], actions: [], items: [], configPatch: {}, error: '未选择修复模型' };
    if (!ctx?.llm || typeof ctx.llm.stream !== 'function') return { ok: false, enabled: false, notes: [], actions: [], items: [], configPatch: {}, error: '当前宿主未提供 llm 服务，无法调用修复模型' };

    let BlockAssembler;
    let createUserMessage;
    try {
        const mod = await import('@deepseek-ai/dsh-llm');
        BlockAssembler = mod.BlockAssembler;
        createUserMessage = mod.createUserMessage;
    } catch (error) {
        return { ok: false, enabled: false, notes: [], actions: [], items: [], configPatch: {}, error: `无法加载宿主 llm 模块：${error?.message ?? error}` };
    }

    const payload = {
        appId: ctx.appId,
        selections: selections ?? [],
        candidateItemIds: ALL_REPAIR_ITEMS.map((it) => it.id),
        diagnostics: (diagnosticResults ?? []).map((r) => r.result ?? r),
        repairs: (repairResults ?? []).map((r) => ({ id: r.id, check: r.check, repair: r.repair })),
    };
    const prompt = `${REPAIR_MODEL_PROMPT}\n\n诊断数据：\n${JSON.stringify(payload, null, 2)}`;
    const message = createUserMessage({
        content: [{ type: 'text', text: prompt }],
        source: { kind: 'plugin:dsh-im-qqbot' },
    });
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 120000);
    try {
        const assembler = new BlockAssembler();
        for await (const chunk of ctx.llm.stream({ provider, model: modelId, messages: [message], maxTokens: 1200, signal: abort.signal })) {
            assembler.push(chunk);
        }
        const terminal = finishError(assembler.finish);
        if (terminal) throw terminal;
        const text = assembler.blocks().filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
        const parsed = parseModelReply(text);
        if (parsed.parseError) return { ok: false, enabled: true, notes: [], actions: [], items: [], configPatch: {}, error: parsed.parseError, raw: text.slice(0, 500) };
        return { ok: true, enabled: true, notes: parsed.notes ?? [], actions: parsed.actions ?? [], items: parsed.items ?? [], configPatch: parsed.configPatch ?? {}, error: '' };
    } catch (error) {
        return { ok: false, enabled: true, notes: [], actions: [], items: [], configPatch: {}, error: `调用修复模型失败：${error?.message ?? error}` };
    } finally {
        clearTimeout(timer);
    }
}