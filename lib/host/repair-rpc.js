/**
 * 「诊断与修复」RPC（v0.17.0）。
 * 端点：dsh-qqbot/repair
 * 方法：repair.catalog / repair.diagnose / repair.fixOne / repair.fix / repair.model / repair.export
 * 所有方法按 payload.appId 路由到对应机器人，数据路径与配置互不串台。
 */
import { REPAIR_CATALOG, ALL_REPAIR_ITEMS } from '../repair/catalog.js';
import {
    createRepairContext, diagnoseItems, repairItem, appendRepairJournal, sanitizeModelActions,
} from '../repair/engine.js';
import { runRepairModel } from '../repair/model.js';
import { exportRepairReport } from '../repair/report.js';
import { PLUGIN_VERSION } from '../shared/plugin-version.js';

const ALL_IDS = ALL_REPAIR_ITEMS.map((it) => it.id);
const ID_SET = new Set(ALL_IDS);

function normIds(items) {
    if (!Array.isArray(items) || items.length === 0) return [...ALL_IDS];
    const out = [];
    for (const raw of items) {
        const id = String(raw ?? '').trim();
        if (ID_SET.has(id) && !out.includes(id)) out.push(id);
    }
    return out.length ? out : [...ALL_IDS];
}

function summarize(results) {
    const s = { total: results.length, ok: 0, warn: 0, fail: 0 };
    for (const r of results) {
        const st = r?.result?.status ?? r?.check?.status ?? r?.status;
        if (st === 'ok') s.ok += 1;
        else if (st === 'warn') s.warn += 1;
        else if (st === 'fail') s.fail += 1;
    }
    return s;
}

export function createRepairRpcHandler(config, options = {}) {
    const cfgOf = typeof config === 'function' ? config : () => config;
    const logger = options.logger ?? console;
    const getCtx = (appId, modelOverride, allowPipInstall = false) => {
        const cfg = cfgOf(appId) ?? {};
        const ctx = createRepairContext({
            config: cfg,
            appId: appId ?? cfg.appId,
            home: options.home,
            logger,
            llm: options.llm,
            execProbe: options.execProbe,
            model: modelOverride ?? null,
            allowPipInstall: allowPipInstall === true,
            applyConfigPatch: options.applyConfigPatch
                ? (patch) => options.applyConfigPatch(appId ?? cfg.appId, patch, cfg)
                : null,
        });
        return ctx;
    };
    // v0.51.0：任何会触发外部 pip 安装的修复，都必须先经用户确认（payload.confirmed === true）
    const EXTERNAL_PIP_ITEMS = { 'env.pillow': 'Pillow', 'env.edge_tts': 'edge-tts' };
    const confirmRequired = async (ids, ctx) => {
        const needs = [];
        for (const id of ids) {
            if (!EXTERNAL_PIP_ITEMS[id]) continue;
            const one = await diagnoseItems([id], ctx);
            const r = one[0]?.result;
            if (r && r.status !== 'ok' && r.repairable) {
                const label = EXTERNAL_PIP_ITEMS[id];
                needs.push({
                    id,
                    name: label,
                    packages: [id === 'env.pillow' ? 'pillow' : 'edge-tts'],
                    what: `通过 pip 安装 Python 包 ${id === 'env.pillow' ? 'pillow' : 'edge-tts'}`,
                    why: id === 'env.pillow'
                        ? '表情包转 GIF、取首帧识别、感知相似度去重、办公图片压缩与视频质检需要 Pillow 图像库。'
                        : '默认免费语音引擎（edge）需要 edge-tts 命令，用于语音合成、自动语音回复与代码动画旁白。',
                    impact: '以当前用户身份安装到 Python 用户目录（pip install --user），不修改系统目录、插件配置与机器人数据；卸载可用 pip uninstall。',
                });
            }
        }
        return needs;
    };
    const resolveModel = (payload, cfg) => {
        const explicit = payload?.model;
        if (explicit && typeof explicit === 'object' && String(explicit.provider ?? '').trim() && String(explicit.model ?? '').trim()) {
            return { provider: String(explicit.provider).trim(), model: String(explicit.model).trim() };
        }
        const saved = cfg?.extras?.repair;
        if (saved && String(saved.provider ?? '').trim() && String(saved.model ?? '').trim()) {
            return { provider: String(saved.provider).trim(), model: String(saved.model).trim() };
        }
        return null;
    };

    return async (method, payload = {}) => {
        const appId = typeof payload?.appId === 'string' && payload.appId ? payload.appId : undefined;
        const cfg = cfgOf(appId) ?? {};
        const effectiveAppId = appId ?? cfg.appId ?? 'default';

        try {
            switch (method) {
                case 'repair.catalog': {
                    return {
                        ok: true,
                        value: {
                            catalog: REPAIR_CATALOG,
                            totalItems: ALL_IDS.length,
                            appId: effectiveAppId,
                            savedRepair: {
                                provider: String(cfg?.extras?.repair?.provider ?? ''),
                                model: String(cfg?.extras?.repair?.model ?? ''),
                            },
                        },
                    };
                }

                case 'repair.diagnose': {
                    const ids = normIds(payload?.items);
                    const ctx = getCtx(effectiveAppId, resolveModel(payload, cfg));
                    const raw = await diagnoseItems(ids, ctx);
                    const results = raw.map((r) => r.result);
                    return {
                        ok: true,
                        value: {
                            appId: effectiveAppId,
                            results,
                            summary: summarize(results.map((r) => ({ result: r }))),
                            checkedAt: Date.now(),
                        },
                    };
                }

                case 'repair.fixOne': {
                    const id = String(payload?.itemId ?? '').trim();
                    if (!ID_SET.has(id)) return { ok: false, error: { code: 'repair/bad-item', message: `未知检查项：${id}` } };
                    const ctx = getCtx(effectiveAppId, resolveModel(payload, cfg), payload?.confirmed === true);
                    if (payload?.confirmed !== true) {
                        const needs = await confirmRequired([id], ctx);
                        if (needs.length > 0) return { ok: false, error: { code: 'repair/confirm-required', message: '安装外部依赖需要用户确认后才能执行', needsConfirm: needs } };
                    }
                    const out = await repairItem(id, ctx);
                    appendRepairJournal(ctx, { itemId: id, status: out.repair?.ok ? (out.repair.skipped ? 'skipped' : 'fixed') : 'failed', detail: out.repair?.detail ?? '' });
                    return { ok: true, value: { appId: effectiveAppId, ...out } };
                }

                case 'repair.fix': {
                    const ids = normIds(payload?.items);
                    const ctx = getCtx(effectiveAppId, resolveModel(payload, cfg), payload?.confirmed === true);
                    if (payload?.confirmed !== true) {
                        const needs = await confirmRequired(ids, ctx);
                        if (needs.length > 0) return { ok: false, error: { code: 'repair/confirm-required', message: '安装外部依赖需要用户确认后才能执行', needsConfirm: needs } };
                    }
                    const diagRaw = await diagnoseItems(ids, ctx);
                    const diagnostics = diagRaw.map((r) => r.result);
                    const repairs = [];
                    for (const id of ids) {
                        const out = await repairItem(id, ctx);
                        repairs.push(out);
                        appendRepairJournal(ctx, { itemId: id, status: out.repair?.ok ? (out.repair.skipped ? 'skipped' : 'fixed') : 'failed', detail: out.repair?.detail ?? '' });
                    }
                    let modelResult = { used: false, notes: [], error: '' };
                    if (payload?.useModel !== false) {
                        const model = resolveModel(payload, cfg);
                        if (model) {
                            const modelOut = await runRepairModel({ ctx, model, selections: ids, diagnosticResults: diagRaw, repairResults: repairs });
                            const modelApplied = await applyModelOutcome(modelOut, ctx, ids, diagnostics, repairs);
                            modelResult = { used: modelOut.enabled || modelOut.ok, model, notes: modelOut.notes ?? [], error: modelOut.error ?? '', applied: modelApplied };
                        }
                    }
                    const finalDiagRaw = await diagnoseItems(ids, ctx);
                    return {
                        ok: true,
                        value: {
                            appId: effectiveAppId,
                            diagnostics,
                            repairs,
                            model: modelResult,
                            after: finalDiagRaw.map((r) => r.result),
                            summary: summarize(finalDiagRaw),
                        },
                    };
                }

                case 'repair.model': {
                    const ids = normIds(payload?.items);
                    const ctx = getCtx(effectiveAppId, resolveModel(payload, cfg));
                    const model = resolveModel(payload, cfg);
                    if (!model) return { ok: false, error: { code: 'repair/no-model', message: '尚未选择修复模型：请先在「修复模型」里选择 provider 与 model，或在上方保存默认修复模型' } };
                    const diagnostics = Array.isArray(payload?.diagnostics) && payload.diagnostics.length
                        ? payload.diagnostics
                        : (await diagnoseItems(ids, ctx)).map((r) => r.result);
                    const repairs = Array.isArray(payload?.repairs) ? payload.repairs : [];
                    const diagRaw = diagnostics.map((r) => ({ id: r.id, result: r }));
                    const modelOut = await runRepairModel({ ctx, model, selections: ids, diagnosticResults: diagRaw, repairResults: repairs });
                    const applied = await applyModelOutcome(modelOut, ctx, ids, diagnostics, repairs);
                    for (const entry of applied.items ?? []) {
                        appendRepairJournal(ctx, { itemId: entry.itemId, status: entry.repair?.ok ? 'fixed' : 'failed', detail: entry.repair?.detail ?? '', via: 'model' });
                    }
                    const afterRaw = await diagnoseItems(ids, ctx);
                    return {
                        ok: true,
                        value: {
                            appId: effectiveAppId,
                            model,
                            okModel: modelOut.ok,
                            error: modelOut.error ?? '',
                            notes: modelOut.notes ?? [],
                            actions: modelOut.actions ?? [],
                            applied,
                            after: afterRaw.map((r) => r.result),
                            summary: summarize(afterRaw),
                        },
                    };
                }

                case 'repair.export': {
                    const ctx = getCtx(effectiveAppId, resolveModel(payload, cfg));
                    const model = resolveModel(payload, cfg);
                    const exported = exportRepairReport({
                        appId: effectiveAppId,
                        mode: payload?.mode === 'repair' ? 'repair' : 'diagnose',
                        pluginVersion: PLUGIN_VERSION,
                        generatedAt: Date.now(),
                        selections: payload?.selections ?? [],
                        diagnosticResults: payload?.diagnostics ?? [],
                        repairResults: payload?.repairs ?? [],
                        model: payload?.model ?? model,
                        modelNotes: payload?.modelNotes ?? [],
                        config: cfg,
                        catalog: REPAIR_CATALOG,
                    }, ctx.paths, options.home);
                    return {
                        ok: true,
                        value: {
                            appId: effectiveAppId,
                            mdFile: exported.mdFile,
                            jsonFile: exported.jsonFile,
                            dir: exported.dir,
                            relativeDir: exported.relativeDir,
                            sizeChars: exported.markdown.length,
                            preview: exported.markdown.slice(0, 1200),
                        },
                    };
                }

                default:
                    return { ok: false, error: { code: 'repair/unknown-method', message: `未知的方法：${String(method)}` } };
            }
        } catch (error) {
            logger?.warn?.('[repair] rpc 失败', method, error);
            return { ok: false, error: { code: 'repair/failed', message: String(error?.message ?? error) } };
        }
    };
}

/** 应用修复模型给出的动作：仅白名单内的内置修复 + 安全配置补丁 + 备注。 */
async function applyModelOutcome(modelOut, ctx, ids, diagnostics, repairs) {
    const applied = { items: [], config: null, notes: modelOut?.notes ?? [], error: modelOut?.error ?? '' };
    if (!modelOut?.ok) return applied;
    const rawActions = Array.isArray(modelOut.actions) ? modelOut.actions : [];
    const { out } = sanitizeModelActions(rawActions);
    const candidateIds = [...new Set(out.items)].filter((id) => ID_SET.has(id));
    for (const itemId of candidateIds) {
        const outOne = await repairItem(itemId, ctx);
        applied.items.push({ itemId, repair: outOne.repair, check: outOne.check });
    }
    const patchExtras = out.configPatch ?? {};
    if (Object.keys(patchExtras).length && typeof ctx.applyConfigPatch === 'function') {
        try {
            await ctx.applyConfigPatch({ extras: patchExtras });
            applied.config = { ok: true, extras: Object.keys(patchExtras) };
        } catch (error) {
            applied.config = { ok: false, error: String(error?.message ?? error) };
        }
    } else if (Object.keys(patchExtras).length) {
        applied.config = { ok: false, error: '没有配置写入通道，模型建议的配置未应用' };
    }
    void ids; void diagnostics; void repairs;
    return applied;
}