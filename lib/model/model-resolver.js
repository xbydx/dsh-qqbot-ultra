import { PrefsStore } from "./prefs-store.js";
import { SettingsReader } from "./settings-reader.js";
export class ModelResolver {
    prefs;
    settings;
    ctx;
    config;
    logger;
    constructor(ctx, config, logger) {
        this.ctx = ctx;
        this.config = config;
        this.logger = logger;
        this.prefs = new PrefsStore(config.debug ? (msg) => this.logger?.debug(msg) : undefined, { onError: (msg) => this.logger?.warn(`im-qqbot: ${msg}`) });
        // settings.yaml 仅作只读兜底（DSH 0.4+ 已改用 cordis 配置，不再依赖该文件）
        this.settings = new SettingsReader();
    }
    /**
     * 获取指定 sessionKey 的有效模型路由（create 用）
     *
     * 优先级：per-peer 偏好 > 宿主当前默认模型（含推理等级）
     */
    getEffectiveRoute(sessionKey) {
        const override = this.prefs.getOverride(sessionKey);
        if (override)
            return this.withDefaultEffort(override);
        return this.resolveDefault();
    }
    /**
     * per-peer 覆盖未指定推理等级时，如果它和宿主默认模型是同一条路由，
     * 沿用宿主默认的 reasoningEffort；否则保持原样（交给适配器默认）。
     */
    withDefaultEffort(route) {
        if (!route?.provider || !route?.model || route.reasoningEffort !== undefined)
            return route;
        const fallback = this.resolveDefault();
        if (fallback.provider === route.provider && fallback.model === route.model && fallback.reasoningEffort !== undefined) {
            return { ...route, reasoningEffort: fallback.reasoningEffort };
        }
        return route;
    }
    /**
     * 获取 resume 时覆盖 session 的模型路由
     *
     * 优先级：per-peer 偏好 > 默认链（宿主 agentDefaultModel > 旧 settings.yaml 只读兜底）
     * v0.30.0：默认模型由 DSH 管理，插件不再保存主对话模型配置。
     *
     * 这里不返回 undefined，因为未装 installModelSelection，system-prompt 的
     * {{model}} 变量直接读 agent.options.model——若无值会抛
     * "prompt variable {{model}} has no value for this assembly"。
     * 因此兜底到默认链，确保 agent.options.model 始终有值。
     */
    getResumeRoute(sessionKey) {
        const override = this.prefs.getOverride(sessionKey);
        if (override)
            return this.withDefaultEffort(override);
        return this.resolveDefault();
    }
    /**
     * 设置 per-peer 模型偏好并持久化到隔离文件
     */
    setOverride(sessionKey, route) {
        this.prefs.setOverride(sessionKey, route);
    }
    /**
     * 清除 per-peer 模型偏好并持久化
     */
    clearOverride(sessionKey) {
        this.prefs.clearOverride(sessionKey);
    }
    /**
     * 是否存在指定 session 的模型偏好
     */
    hasOverride(sessionKey) {
        return this.prefs.hasOverride(sessionKey);
    }
    /**
     * 获取指定 sessionKey 的最新 sessionId（fork 后记录，重启恢复用）
     */
    getSessionId(sessionKey) {
        return this.prefs.getSessionId(sessionKey);
    }
    /** sessionId → sessionKey（prefs 的反向查找） */
    findSessionKey(sessionId) {
        return this.prefs.findSessionKey(sessionId);
    }
    /**
     * 记录指定 sessionKey 的最新 sessionId（fork 后调用）并持久化
     */
    setSessionId(sessionKey, sessionId) {
        this.prefs.setSessionId(sessionKey, sessionId);
    }
    /**
     * 清除指定 sessionKey 的 sessionId 记录
     */
    clearSessionId(sessionKey) {
        this.prefs.clearSessionId(sessionKey);
    }
    /**
     * 获取指定 sessionKey 的 per-peer preset 覆盖
     */
    getPreset(sessionKey) {
        return this.prefs.getPreset(sessionKey);
    }
    /**
     * 设置 per-peer preset 覆盖并持久化
     */
    setPreset(sessionKey, presetId) {
        this.prefs.setPreset(sessionKey, presetId);
    }
    /**
     * 清除 per-peer preset 覆盖并持久化
     */
    clearPreset(sessionKey) {
        return this.prefs.clearPreset(sessionKey);
    }
    /**
     * 解析默认模型路由（不含 per-peer 偏好）
     *
     * 优先级：宿主 agentDefaultModel（用户当前在 DSH 里的默认模型与推理等级）> settings.yaml 只读兜底
     * 最终兜底 deepseek-official/deepseek-v4-flash，确保 {{model}} 变量始终有值。
     * 注意：这里只读用户已有的 provider/model，绝不新建或修改宿主 provider。
     */
    resolveDefault() {
        const fromHost = this.readFromHost();
        if (fromHost)
            return fromHost;
        const fromSettings = this.settings.readDefaultRoute();
        if (fromSettings)
            return fromSettings;
        return { provider: 'deepseek-official', model: 'deepseek-v4-flash' };
    }
    /**
     * 列出所有可用模型
     *
     * 优先走 ctx.llm 服务动态发现，服务不可用或失败时回退 settings.yaml 静态配置。
     */
    async listModels() {
        const llm = this.getLlmService();
        if (!llm)
            return this.settings.readModels();
        try {
            const providers = this.dedupeProviders(llm.listProviders());
            const entries = [];
            for (const provider of providers) {
                const providerId = typeof provider === 'string' ? provider : provider.id;
                try {
                    const models = await llm.listModels(providerId);
                    for (const model of models) {
                        entries.push({ provider: providerId, id: model.id, name: model.name });
                    }
                }
                catch (err) {
                    // 单个 provider 失败，跳过
                    this.logger?.debug(`ModelResolver: provider ${providerId} 模型列表获取失败: ${err instanceof Error ? err.message : String(err)}`);
                }
            }
            if (entries.length > 0)
                return entries;
        }
        catch (err) {
            this.logger?.warn(`ModelResolver: 动态发现模型失败，回退 settings.yaml: ${err instanceof Error ? err.message : String(err)}`);
        }
        return this.settings.readModels();
    }
    /**
     * 列出可用 provider 名称
     */
    listProviders() {
        const llm = this.getLlmService();
        if (llm) {
            const providers = this.dedupeProviders(llm.listProviders());
            if (providers.length > 0) {
                const first = providers[0];
                if (typeof first === 'string')
                    return providers;
                return providers.map((p) => p.id);
            }
        }
        return this.settings.readProviders();
    }
    // ── 私有方法 ──
    /**
     * 宿主 provider 列表按 id 去重（同一 id 只保留首个，显示名相同也不重复生成 tab/分组），
     * 避免模型选择器里出现一模一样的提供商分组。
     */
    dedupeProviders(providers) {
        const seen = new Set();
        const out = [];
        for (const p of providers ?? []) {
            const id = typeof p === 'string' ? p : p?.id;
            if (!id || seen.has(id))
                continue;
            seen.add(id);
            out.push(p);
        }
        return out;
    }
    readFromHost() {
        try {
            const agentDefaultModel = this.getService('agentDefaultModel');
            if (agentDefaultModel && typeof agentDefaultModel.currentSelection === 'function') {
                const selection = agentDefaultModel.currentSelection();
                if (selection?.provider && selection?.model) {
                    const route = { provider: selection.provider, model: selection.model };
                    // DSH 的 ModelSelection 带 reasoningEffort；以前只透传 provider/model，
                    // 导致用户在 DSH 里改过的推理等级对机器人完全不生效。
                    if (typeof selection.reasoningEffort === 'string' && selection.reasoningEffort.trim())
                        route.reasoningEffort = selection.reasoningEffort.trim();
                    return route;
                }
            }
        }
        catch (err) {
            if (this.config.debug) {
                this.logger?.debug(`ModelResolver: host service failed: ${err instanceof Error ? err.message : String(err)}`);
            }
        }
        return undefined;
    }
    /** 统一的 Cordis 服务访问（可选获取：服务未注入时静默返回 undefined，避免 Proxy 抛错） */
    getService(name) {
        try {
            const ctxAny = this.ctx;
            return typeof ctxAny.get === 'function' ? ctxAny.get(name) : undefined;
        }
        catch {
            return undefined;
        }
    }
    /** 获取 ctx.llm 服务（最小接口收窄，不可用时返回 undefined） */
    getLlmService() {
        try {
            const llm = this.getService('llm');
            if (llm && typeof llm.listProviders === 'function' && typeof llm.listModels === 'function') {
                return llm;
            }
        }
        catch (err) {
            this.logger?.warn(`ModelResolver: ctx.llm 服务访问失败: ${err instanceof Error ? err.message : String(err)}`);
        }
        return undefined;
    }
}
//# sourceMappingURL=model-resolver.js.map