import { ConfigSchema } from "./config.js";
import { configureProcessGroups } from "./process/supervisor.js";
import { bootstrapGateway } from "./gateway/index.js";
import { createConnectionStatus } from "./gateway/connection-status.js";
import { createBotManager, createManagerRpcHandler } from "./gateway/bot-manager.js";
import { registerPluginRpc, rpcFailure } from "./rpc-carrier.js";
import { createAccountRpcHandler } from "./runtime/account-routes.js";
import { MANAGER_RPC_ENDPOINT, STICKER_RPC_ENDPOINT, TTS_RPC_ENDPOINT, DIAG_RPC_ENDPOINT, MEMORY_RPC_ENDPOINT, JOBS_RPC_ENDPOINT, REPAIR_RPC_ENDPOINT, USAGE_RPC_ENDPOINT, KNOWLEDGE_RPC_ENDPOINT, PLUGIN_HUB_RPC_ENDPOINT, DECODER_RPC_ENDPOINT } from "./shared/rpc-protocol.js";
import { createStickerRpcHandler } from "./host/sticker-rpc.js";
import { createTtsRpcHandler } from "./host/tts-rpc.js";
import { createMemoryRpcHandler } from "./host/memory-rpc.js";
import { createKnowledgeRpcHandler } from "./host/knowledge-rpc.js";
import { createRepairRpcHandler } from "./host/repair-rpc.js";
import { createDecoderRpcHandler } from "./host/decoder-rpc.js";
import { MODS_RPC_ENDPOINT } from "./extras/mods/constants.js";
import { createModsRpcHandler } from "./extras/mods/rpc.js";
import { runDiagnostics, exportDiagnosticsPackage } from "./host/diagnostics.js";
import { listDependencies, installDependency, installDependencyAsync } from "./host/dependency-manager.js";
import { jobsForBot } from "./runtime/jobs-registry.js";
import { rpcOk } from "./rpc-carrier.js";
import { getProfileDir, resolveEnv } from "./shared/index.js";
import { ensureCredentials, persistCredentialsToProfile, registerBoundCredentialRoutes } from "./setup/index.js";
// ── Cordis 插件元数据 ──
export const name = 'im-qqbot';
export const inject = ['agents'];
export const Config = ConfigSchema;
// ── 插件主体 ──
export async function apply(ctx, config) {
    // v0.57.0：在 DSH 宿主内把三个子进程分组默认置为停用，等待对应「包含的组件」apply 时认领启用；
    // 这样用户在插件详情页关掉某个组件（DSH 不再加载该组件）后，对应分组不会继续偷偷运行。
    try {
        const hostManaged = Boolean(ctx?.loader || ctx?.pluginPackages || (typeof ctx?.get === 'function' && (ctx.get('loader') || ctx.get('pluginPackages'))) || ctx?.baseUrl || process.env.DSH_PROFILE_DIR || process.env.DSH_PROFILE);
        configureProcessGroups({ managed: hostManaged });
    }
    catch { /* 监督器初始化失败不影响插件加载 */ }
    const agents = ctx.agents;
    const logger = ctx.logger ?? console;
    let appId = resolveEnv(config.appId, 'QQBOT_APPID');
    let appSecret = resolveEnv(config.appSecret, 'QQBOT_SECRET');
    // v0.15.2：设置页 RPC 按 appId 路由到各自机器人（每个机器人独立的配置/表情包库/记忆/提醒/诊断/账号名单）
    let managerRef = null;
    const resolveBotConfig = (appId) => (managerRef ? managerRef.configFor(appId) : config);
    const accountRpcHandler = async (method, payload = {}) => {
        const service = managerRef?.accountServiceFor(payload?.appId);
        if (!service)
            return rpcFailure('qqbot/account', '账号访问服务尚未就绪（机器人尚未启动）');
        return createAccountRpcHandler(service)(method, payload);
    };
    // ── v0.9.5：设置页「表情包与自定义表情」RPC（上传 / 列表 / 相似度询问）──
    // 无论是否已绑定都注册，设置页打开即可用；llm + attachments 服务由子 fiber 晚绑定，
    // 用于首次上传时让视觉模型看图自动命名（未配置 vision 时自动跳过，不影响上传）。
    const stickerServices = {};
    try {
        ctx.inject(['llm', 'attachments'], (scoped) => {
            try {
                stickerServices.llm = scoped.get('llm');
                stickerServices.attachments = scoped.get('attachments');
            }
            catch { /* 服务不可用时保持未就绪 */ }
        });
    }
    catch { /* 宿主不支持 injected 服务时忽略 */ }
    registerPluginRpc(ctx, STICKER_RPC_ENDPOINT, createStickerRpcHandler((botAppId) => resolveBotConfig(botAppId), stickerServices));
    // ── v0.10.0：设置页「语音合成」RPC（引擎列表 / 音色查询 / 试听）；同样不依赖绑定状态 ──
    registerPluginRpc(ctx, TTS_RPC_ENDPOINT, createTtsRpcHandler((botAppId) => resolveBotConfig(botAppId)));
    // ── v0.15.0：运行诊断 / 记忆管理设置页 RPC ──
    registerPluginRpc(ctx, DIAG_RPC_ENDPOINT, async (method, payload) => {
        if (method === 'diag.check')
            return { ok: true, value: await Promise.resolve(runDiagnostics(resolveBotConfig(payload?.appId))) };
        // v0.16.0 功能10：一键诊断包导出（脱敏配置 + 诊断结果 + 审计日志 + 任务状态 zip）
        if (method === 'diag.export')
            return { ok: true, value: await Promise.resolve(exportDiagnosticsPackage(resolveBotConfig(payload?.appId), { skipProbe: payload?.skipProbe === true })) };
        // v0.51.0：设置页「运行环境与依赖」——逐个功能依赖列出状态；外部安装必须 confirmed=true 才执行
        if (method === 'deps.list') {
            const cfg = resolveBotConfig(payload?.appId) ?? {};
            return { ok: true, value: listDependencies(cfg) };
        }
        if (method === 'deps.install') {
            const cfg = resolveBotConfig(payload?.appId) ?? {};
            const id = String(payload?.id ?? '').trim();
            // v0.52.0：改为异步非阻塞安装，避免 npm 安装时间长时宿主 RPC 断连（connection: invalid server-response failure）
            const result = await installDependencyAsync(id, { confirmed: payload?.confirmed === true, config: cfg });
            if (!result.ok) return { ok: false, error: { code: result.code || 'deps/install-failed', message: result.error || '安装失败' } };
            return { ok: true, value: { ...result, catalog: listDependencies(cfg) } };
        }
        return { ok: false, error: { code: 'qqbot/unknown-method', message: `未知的方法：${String(method)}` } };
    });
    registerPluginRpc(ctx, MEMORY_RPC_ENDPOINT, createMemoryRpcHandler((botAppId) => resolveBotConfig(botAppId)));
    // ── v0.19.0：设置页「知识库与网页阅读」文件管理面板 + 网盘接入（上传/删除/自动解析/AI 分类/网盘导入）──
    const knowledgeServices = { getBotEntry: (appId) => jobsForBot(appId) };
    try {
        ctx.inject(['llm'], (scoped) => {
            try { knowledgeServices.llm = scoped.get('llm'); } catch { /* 服务不可用时分类回退到扩展名规则 */ }
        });
    }
    catch { /* 宿主不支持 injected 服务时忽略 */ }
    registerPluginRpc(ctx, KNOWLEDGE_RPC_ENDPOINT, createKnowledgeRpcHandler((botAppId) => resolveBotConfig(botAppId), knowledgeServices));
    // ── v0.52.6：「格式转换与解码」在线工作台 / 图片工具箱 / 历史 / 投递箱 / 查重 RPC（按 appId 隔离，纯本地 0 Token）──
    registerPluginRpc(ctx, DECODER_RPC_ENDPOINT, createDecoderRpcHandler((botAppId) => resolveBotConfig(botAppId), { logger }));
    // ── v0.54.0：「模组与工坊」独立 RPC 端点（声明式模组、权限隔离、快照回滚、离线工坊与同源规范）──
    registerPluginRpc(ctx, MODS_RPC_ENDPOINT, createModsRpcHandler({ logger }));
    // ── v0.17.0：设置页最下方「诊断与修复」RPC（目录 / 诊断 / 修复 / 修复模型 / 导出详细报告，按 appId 路由）──
    const repairServices = {};
    try {
        ctx.inject(['llm'], (scoped) => {
            try { repairServices.llm = scoped.get('llm'); } catch { /* 服务不可用时修复模型功能会提示未就绪 */ }
        });
    }
    catch { /* 宿主不支持 injected 服务时忽略 */ }
    const applyRepairConfigPatch = async (botAppId, patch, currentCfg) => {
        const targetAppId = botAppId ?? currentCfg?.appId ?? config.appId;
        if (managerRef && typeof managerRef.configSet === 'function') {
            const result = managerRef.configSet({ appId: targetAppId, ...(patch ?? {}) });
            if (!result?.ok) throw new Error(result?.error?.message ?? '保存修复配置失败');
            return result;
        }
        // 尚未进入多机器人模式（例如绑定前）：直接合并进当前配置对象，尽力而为
        const cfg = resolveBotConfig(targetAppId);
        if (patch?.extras && cfg) {
            cfg.extras = cfg.extras ?? {};
            for (const [k, v] of Object.entries(patch.extras)) {
                cfg.extras[k] = v && typeof v === 'object' && !Array.isArray(v)
                    ? { ...(cfg.extras[k] ?? {}), ...v }
                    : v;
            }
        }
        if (patch?.vision && cfg) cfg.vision = { ...(cfg.vision ?? {}), ...patch.vision };
        return { ok: true };
    };
    registerPluginRpc(ctx, REPAIR_RPC_ENDPOINT, createRepairRpcHandler((botAppId) => resolveBotConfig(botAppId), {
        get llm() { return repairServices.llm ?? stickerServices.llm; },
        applyConfigPatch: applyRepairConfigPatch,
        logger,
    }));
    // ── v0.16.0 功能16：定时任务面板（提醒 + 订阅查看 / 暂停 / 删除，按 appId 路由）──
    registerPluginRpc(ctx, JOBS_RPC_ENDPOINT, async (method, payload = {}) => {
        try {
            const entry = jobsForBot(payload?.appId);
            if (method === 'jobs.list') {
                const taskHistory = (service, id, limit = 10) => {
                    const rows = typeof service?.recentHistory === 'function' ? service.recentHistory(1000) : [];
                    return rows
                        .filter((h) => h && String(h.id ?? '') === String(id))
                        .sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0))
                        .slice(0, limit)
                        .map((h) => ({ at: h.at ?? 0, status: h.status ?? '', error: h.error ?? '', durationMs: h.durationMs ?? 0, trigger: h.trigger ?? '', output: String(h.output ?? h.text ?? '').slice(0, 240) }));
                };
                const reminders = (entry?.reminderService?.list?.() ?? []).map((it) => ({ ...it, kind: 'reminder', history: taskHistory(entry?.reminderService, it.id) }));
                const subs = (entry?.subscriptionService?.list?.() ?? []).map((it) => ({ ...it, kind: 'subscription', history: taskHistory(entry?.subscriptionService, it.id) }));
                const aiJobs = (entry?.aiJobService?.list?.() ?? []).map((it) => ({ ...it, kind: 'aijob', history: (it.history ?? []).slice(-10).reverse().map((h) => ({ at: h.at ?? 0, status: h.status ?? '', error: h.error ?? '', durationMs: h.durationMs ?? 0, trigger: h.trigger ?? '', output: String(h.output ?? '').slice(0, 240) })) }));
                const briefings = (entry?.briefingService?.list?.() ?? []).map((it) => ({ ...it, kind: 'briefing', history: taskHistory(entry?.briefingService, it.id) }));
                const retry = { size: entry?.retryQueue?.size?.() ?? 0, items: (entry?.retryQueue?.items ?? []).map((it) => ({ id: it.id, attempts: it.attempts, nextAt: it.nextAt, content: String(it.payload?.content ?? '').slice(0, 80) })) };
                const history = [
                    ...(entry?.reminderService?.recentHistory?.(10) ?? []),
                    ...(entry?.subscriptionService?.recentHistory?.(10) ?? []),
                    ...(entry?.briefingService?.recentHistory?.(10) ?? []),
                    ...(entry?.aiJobService?.list?.() ?? []).flatMap((j) => (j.history ?? []).slice(-5).map((h) => ({ ...h, id: j.id, kind: 'aijob', trigger: h.trigger || 'schedule' }))),
                ].sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0)).slice(0, 30);
                return rpcOk({ reminders, subscriptions: subs, aiJobs, briefings, retry, history, registered: Boolean(entry) });
            }
            if (method === 'jobs.runNow') {
                const kind = ['reminder', 'subscription', 'aijob', 'briefing'].includes(payload?.kind) ? payload.kind : 'reminder';
                const id = String(payload?.id ?? '');
                if (kind === 'aijob') {
                    const svc = entry?.aiJobService;
                    const job = svc?.get?.(id);
                    if (!job) return rpcFailure('qqbot/jobs', '任务不存在或服务未启动');
                    const r = await svc.runJob(job, 'manual');
                    return r ? rpcOk({ ok: r.status !== 'error', status: r.status, error: r.error || '', id }) : rpcFailure('qqbot/jobs', '任务正在运行中，请稍候再试');
                }
                const svc = kind === 'subscription' ? entry?.subscriptionService : kind === 'briefing' ? entry?.briefingService : entry?.reminderService;
                if (!svc || typeof svc.runNow !== 'function') return rpcFailure('qqbot/jobs', '任务不存在或服务未启动');
                const r = await svc.runNow(id);
                return r?.ok ? rpcOk({ ok: true, id }) : rpcFailure('qqbot/jobs', r?.error || '执行失败或任务不存在');
            }
            if (method === 'jobs.history') {
                const history = [
                    ...(entry?.reminderService?.recentHistory?.(20) ?? []),
                    ...(entry?.subscriptionService?.recentHistory?.(20) ?? []),
                    ...(entry?.briefingService?.recentHistory?.(20) ?? []),
                    ...(entry?.aiJobService?.list?.() ?? []).flatMap((j) => (j.history ?? []).slice(-10).map((h) => ({ ...h, id: j.id, kind: 'aijob', trigger: h.trigger || 'schedule' }))),
                ].sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0)).slice(0, 100);
                return rpcOk({ history });
            }
            if (method === 'jobs.pause') {
                const kind = ['subscription', 'aijob', 'briefing'].includes(payload?.kind) ? payload.kind : 'reminder';
                const svc = kind === 'subscription' ? entry?.subscriptionService : kind === 'aijob' ? entry?.aiJobService : kind === 'briefing' ? entry?.briefingService : entry?.reminderService;
                const paused = Boolean(payload?.paused);
                const r = kind === 'aijob' ? svc?.setPaused?.(String(payload?.id ?? ''), paused) : svc?.setPaused?.(String(payload?.id ?? ''), paused);
                const ok = r === true || (r && typeof r === 'object');
                return ok ? rpcOk({ ok: true }) : rpcFailure('qqbot/jobs', '任务不存在或服务未启动');
            }
            if (method === 'jobs.remove') {
                const kind = ['subscription', 'aijob', 'briefing'].includes(payload?.kind) ? payload.kind : 'reminder';
                const svc = kind === 'subscription' ? entry?.subscriptionService : kind === 'aijob' ? entry?.aiJobService : kind === 'briefing' ? entry?.briefingService : entry?.reminderService;
                const ok = svc?.remove?.(String(payload?.id ?? '')) === true;
                return ok ? rpcOk({ ok: true }) : rpcFailure('qqbot/jobs', '任务不存在或服务未启动');
            }
            return rpcFailure('qqbot/unknown-method', `未知的方法：${String(method)}`);
        }
        catch (err) {
            return rpcFailure('qqbot/jobs', err instanceof Error ? err.message : String(err));
        }
    });
    // ── v0.52.0：「什么与什么」插件模块 RPC（按机器人沙箱隔离）──
    registerPluginRpc(ctx, PLUGIN_HUB_RPC_ENDPOINT, async (method, payload = {}) => {
        try {
            const entry = jobsForBot(payload?.appId);
            const svc = entry?.pluginHubService;
            if (!svc) return rpcFailure('qqbot/pluginhub', '插件管理服务尚未就绪（机器人尚未启动）');
            if (method === 'pluginhub.list') return rpcOk({ plugins: svc.list(), logs: svc.logs().slice(0, 20), sandbox: svc.sandbox });
            if (method === 'pluginhub.logs') return rpcOk({ logs: svc.logs().slice(0, Number(payload?.limit) || 30) });
            if (method === 'pluginhub.clearLogs') { svc.clearLogs(); return rpcOk({ ok: true }); }
            // [v0.52-bugfix] 本机设置页 RPC 由宿主负责来源与登录校验，服务端显式构造 trustedAdmin 上下文；
            // 不再用前端传来的 operatorId || ''（空 senderId 原先在 isAdmin 里直接放行，任何人改 payload 都能越权）。
            const adminExec = { trustedAdmin: true };
            if (method === 'pluginhub.install') { const rec = await svc.install(payload?.kind, payload, adminExec); return rpcOk({ plugin: rec, restartRequired: true }); }
            if (method === 'pluginhub.toggle') return rpcOk({ plugin: svc.toggle(String(payload?.id || ''), payload?.enabled !== false, adminExec) });
            if (method === 'pluginhub.uninstall') { const r = svc.uninstall(String(payload?.id || ''), { confirm: payload?.confirm === true, deleteData: payload?.deleteData === true }, adminExec); return rpcOk(r); }
            if (method === 'pluginhub.update') { const rec = await svc.update(String(payload?.id || ''), adminExec); return rpcOk({ plugin: rec, restartRequired: true }); }
            return rpcFailure('qqbot/unknown-method', `未知的方法：${String(method)}`);
        }
        catch (err) { return rpcFailure('qqbot/pluginhub', err instanceof Error ? err.message : String(err)); }
    });
    // ── v0.18.0：用量费用面板 RPC（按机器人统计 Token 与估算费用）──
    registerPluginRpc(ctx, USAGE_RPC_ENDPOINT, async (method, payload = {}) => {
        try {
            const entry = jobsForBot(payload?.appId);
            const tracker = entry?.usageTracker;
            if (!tracker) return rpcFailure('qqbot/usage', '用量统计服务尚未就绪（机器人尚未启动）');
            if (method === 'usage.turns') {
                const turns = tracker.turns({ limit: payload?.limit ?? 50, sessionId: payload?.sessionId || '', day: payload?.day || '' });
                return rpcOk({ turns });
            }
            if (method === 'usage.clear') {
                if (payload?.confirm !== true) return rpcFailure('qqbot/usage', '清空用量统计需要二次确认（confirm=true）');
                tracker.clearAll();
                return rpcOk({ cleared: true });
            }
            if (method !== 'usage.summary') return rpcFailure('qqbot/unknown-method', `未知的方法：${String(method)}`);
            const period = ['today', 'week', 'month', 'all'].includes(payload?.period) ? payload.period : 'today';
            const summary = tracker.summarize(period);
            return rpcOk({
                summary: summary.text,
                period,
                cost: summary.cost,
                total: summary.total,
                totalTokens: summary.totalTokens,
                byDay: (summary.byDay ?? []).slice(-14).map((d) => ({ day: d.day, input: d.input, output: d.output, cacheRead: d.cacheRead, cacheWrite: d.cacheWrite, requests: d.requests, cost: d.cost })),
                byModel: Object.entries(summary.total?.byModel ?? {}).map(([model, b]) => ({ model, input: b.input || 0, output: b.output || 0, cacheRead: b.cacheRead || 0, cacheWrite: b.cacheWrite || 0, requests: b.requests || 0, cost: ((b.input || 0) * (tracker.cfg?.inputPricePerM ?? 0) + (b.output || 0) * (tracker.cfg?.outputPricePerM ?? 0) + (b.cacheRead || 0) * (tracker.cfg?.cacheReadPricePerM ?? 0) + (b.cacheWrite || 0) * (tracker.cfg?.cacheWritePricePerM ?? 0)) / 1e6 })).sort((a, b) => b.cost - a.cost).slice(0, 12),
                currency: tracker.cfg?.currency ?? 'CNY',
                budgets: { daily: tracker.cfg?.dailyBudget ?? 0, monthly: tracker.cfg?.monthlyBudget ?? 0 },
            });
        }
        catch (err) {
            return rpcFailure('qqbot/usage', err instanceof Error ? err.message : String(err));
        }
    });
    // ── 凭据缺失时唤起扫码绑定 ──
    if (!appId || !appSecret) {
        logger.info('凭据未配置，启动扫码绑定...');
        // 关键：不 await 扫码结果。boot 会等 Loader 树稳定（loader.await()），
        // 无限期等待用户扫码会阻塞 Host ready——Desktop 界面无法进入、
        // Web 的 URL 延迟输出。绑定编排（路由/呈现/生命周期）在
        // ensureCredentials 的同步阶段即完成，凭据就绪后由异步链接管。
        void ensureCredentials(ctx, { logger, config: { ...config } })
            .then((credentials) => {
            if (!credentials) {
                // null 包括：扫码取消、手动提交（已另行持久化）、流程失败
                logger.info('扫码绑定流程结束（未获取凭据或已手动配置）');
                return;
            }
            // 持久化到 profile：成功则等待热更新重载，失败则用凭据直接启动。
            // 注意：不写入 process.env——resolveEnv 的 env 回退属于用户显式
            // export 的配置语义，运行时写入会与解绑清理不对齐（解绑后 HMR
            // 重载的新 fiber 仍从 env 读到旧凭据，状态停留 bound）
            const persisted = persistCredentialsToProfile(credentials, getProfileDir() ?? undefined, logger);
            if (persisted) {
                // 写入 cordis.patch.yml 会触发 dsh 热更新，自动重新加载本插件。
                logger.info('配置已保存，等待热更新重新加载...');
                return;
            }
            logger.warn('凭据未能持久化，本次进程将使用环境变量凭据启动（重启后需重新绑定）');
            // 本 fiber 已激活（ctx 有效），直接以凭据启动网关
            void bootstrapGateway(ctx, agents, {
                ...config,
                appId: credentials.appId,
                appSecret: credentials.appSecret,
            }, logger).catch((err) => {
                logger.error(`网关启动失败: ${err instanceof Error ? err.message : String(err)}`);
            });
        })
            .catch((err) => {
            // 全兜：unhandled rejection 会被宿主 fail-loud 判致命
            logger.error(`扫码绑定流程异常: ${err instanceof Error ? err.message : String(err)}`);
        });
        // apply 立即完成，插件 fiber 进入 ACTIVE，Host ready 不再被阻塞
        return;
    }
    // 已绑定：注册常驻路由（状态回显 + 手动编辑/更换凭据 + 配置编辑）。
    // 连接详情直读 SDK 的 connectionState（见 gateway/connection-status.ts），设置页据此显示状态点。
    const connection = createConnectionStatus();
    registerBoundCredentialRoutes(ctx, logger, appId, connection);
    const resolvedConfig = { ...config, appId, appSecret };
    const primaryHandle = await bootstrapGateway(ctx, agents, resolvedConfig, logger, connection, { accountRpcHandler });
    // 多机器人管理：主机器人由 bootstrapGateway 已启动，额外机器人由 manager 在同一 fiber 内拉起。
    const manager = createBotManager(ctx, agents, logger, resolvedConfig, connection, primaryHandle);
    managerRef = manager;
    registerPluginRpc(ctx, MANAGER_RPC_ENDPOINT, createManagerRpcHandler(manager));
    await manager.startAll();
}
//# sourceMappingURL=index.js.map
