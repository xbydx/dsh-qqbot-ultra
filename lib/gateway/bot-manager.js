/**
 * 多机器人管理器 —— 同一个 fiber 内并发运行多个 QQBot 运行时。
 *
 * 设计要点：
 * - 主机器人（primary）由 index.js 的 bootstrapGateway 启动，本模块只把它登记进
 *   runtimes，不重复调用 bootstrapGateway（避免双重 start / 双重 effect）。
 * - 额外机器人从 `<profileDir>/qqbot-bots.json` 读取，凭据以 0600 落盘；
 *   每个额外机器人调用一次 bootstrapGateway，关闭 RPC / 工具 / 媒体清理注册，
 *   避免 fetch 路由与工具名冲突。
 * - 所有运行时共享同一 fiber 的 ctx / agents；通过 TurnTracker 的 session 归属
 *   过滤，各机器人只投递自己的会话，不会重复回复。
 */
import { closeSync, existsSync, fchmodSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { bootstrapGateway } from './bootstrap.js';
import { createConnectionStatus } from './connection-status.js';
import { getProfileDir } from '../shared/index.js';
import { rpcOk, rpcFailure } from '../rpc-carrier.js';
import { MANAGER_METHODS } from '../shared/rpc-protocol.js';

const REGISTRY_FILE = 'qqbot-bots.json';
/** 与 runtime/config-routes.js 的 EDITABLE_CONFIG_KEYS 保持一致，另加 proactiveDelivery */
const CONFIG_EDITABLE_KEYS = new Set([
    'requireMention', 'streaming', 'showToolResults', 'debug',
    'provider', 'model', 'preset', 'groupPrompt', 'directPrompt',
    'messageHandlingMode', 'access', 'cwd', 'vision', 'sendFile',
    'proactiveDelivery',
]);

function safeError(error) {
    return error instanceof Error ? error.message : String(error);
}

function publicBot(runtime) {
    const state = runtime.connection?.get?.()?.state;
    return {
        appId: runtime.appId,
        name: runtime.name || runtime.appId,
        status: typeof state === 'string' ? state : (runtime.started ? 'connected' : 'disconnected'),
        isPrimary: runtime.isPrimary === true,
    };
}

function registryPath() {
    const profileDir = getProfileDir();
    return profileDir ? join(profileDir, REGISTRY_FILE) : undefined;
}

function readRegistry() {
    const path = registryPath();
    if (!path || !existsSync(path))
        return { activeAppId: undefined, primaryName: undefined, bots: [] };
    try {
        const parsed = JSON.parse(readFileSync(path, 'utf8'));
        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.bots))
            return { activeAppId: undefined, primaryName: undefined, bots: [] };
        const bots = parsed.bots
            .filter((bot) => bot && typeof bot.appId === 'string' && bot.appId && typeof bot.appSecret === 'string' && bot.appSecret)
            .map((bot) => ({
                appId: bot.appId,
                appSecret: bot.appSecret,
                name: typeof bot.name === 'string' ? bot.name : bot.appId,
                configPatch: bot.configPatch && typeof bot.configPatch === 'object' && !Array.isArray(bot.configPatch)
                    ? sanitizePatch(bot.configPatch)
                    : {},
            }));
        return {
            activeAppId: typeof parsed.activeAppId === 'string' ? parsed.activeAppId : undefined,
            primaryName: typeof parsed.primaryName === 'string' && parsed.primaryName.trim()
                ? parsed.primaryName.trim()
                : undefined,
            bots,
        };
    }
    catch {
        return { activeAppId: undefined, primaryName: undefined, bots: [] };
    }
}

function sanitizePatch(patch) {
    const out = {};
    for (const key of Object.keys(patch ?? {})) {
        if (CONFIG_EDITABLE_KEYS.has(key))
            out[key] = patch[key];
    }
    return out;
}

function writeRegistry(state, logger) {
    const path = registryPath();
    if (!path) {
        logger?.warn?.('im-qqbot: 无法确定 profile 目录，多机器人注册表仅保存在内存中');
        return false;
    }
    try {
        mkdirSync(dirname(path), { recursive: true });
        const fd = openSync(path, 'w', 0o600);
        try {
            fchmodSync(fd, 0o600);
            writeFileSync(fd, JSON.stringify(state, null, 2), 'utf8');
        }
        finally {
            closeSync(fd);
        }
        return true;
    }
    catch (error) {
        logger?.error?.(`im-qqbot: 写入多机器人注册表失败: ${safeError(error)}`);
        return false;
    }
}

function toolSuffix(appId) {
    return appId.replace(/[^a-zA-Z0-9_]/g, '_');
}

export function createBotManager(ctx, agents, logger, primaryConfig, primaryConnection, primaryHandle) {
    const runtimes = new Map();
    let activeAppId = primaryConfig.appId;
    let disposed = false;
    // 每次插件实例（fiber）重新创建都会生成新的 generation；客户端据此确认
    // “保存后已重载”确实发生，而不是只写进了注册表。
    const generation = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const persisted = readRegistry();
    let primaryName = persisted.primaryName || (primaryConfig.name || '主机器人');

    // 主机器人：复用 index.js 已启动的 handle，绝不重复 bootstrap。
    const primaryRuntime = {
        appId: primaryConfig.appId,
        name: primaryName,
        config: primaryConfig, // 同一对象：configSet 原地改后，中间件 resolveConfig 立即看到
        connection: primaryConnection,
        isPrimary: true,
        started: true,
        bot: primaryHandle?.bot,
        manager: primaryHandle?.manager,
        stop: primaryHandle?.stop,
    };
    runtimes.set(primaryRuntime.appId, primaryRuntime);

    for (const entry of persisted.bots) {
        if (entry.appId === primaryRuntime.appId || runtimes.has(entry.appId))
            continue;
        const config = {
            ...primaryConfig,
            appId: entry.appId,
            appSecret: entry.appSecret,
            name: entry.name,
            ...entry.configPatch,
        };
        runtimes.set(entry.appId, {
            appId: entry.appId,
            name: entry.name,
            config,
            configPatch: entry.configPatch,
            connection: undefined,
            isPrimary: false,
            started: false,
        });
    }
    if (persisted.activeAppId && runtimes.has(persisted.activeAppId))
        activeAppId = persisted.activeAppId;

    function save() {
        const bots = [];
        for (const runtime of runtimes.values()) {
            if (runtime.isPrimary)
                continue;
            bots.push({
                appId: runtime.appId,
                appSecret: runtime.config.appSecret,
                name: runtime.name,
                configPatch: { ...runtime.configPatch },
            });
        }
        return writeRegistry({ activeAppId, primaryName, bots }, logger);
    }

    /** 保存后异步请求插件重载；不能在 RPC handler 内 await，否则旧 fiber 会被提前卸载。 */
    function schedulePluginReload() {
        // 让 HMR 感知配置变化并重载插件：在 patch 文件里维护一行
        // `# im-qqbot reload <时间戳>` 注释标记（每次都更新同一行，不累积）。
        // reconcileProfile 只在模块/配置真正变化时才重启 fiber；qqbot-bots.json
        // 不在 HMR 比较范围内，所以必须触碰 cordis.patch.yml，客户端才能等到
        // 新的 generation，确认“保存后已真正重载”。
        setImmediate(() => {
            try {
                const dir = getProfileDir();
                if (!dir) {
                    logger.warn?.('im-qqbot: 无法确定 profile 目录，跳过保存后重载');
                    return;
                }
                const patchPath = join(dir, 'cordis.patch.yml');
                let content = '';
                try {
                    content = readFileSync(patchPath, 'utf8');
                }
                catch { /* 文件不存在按空内容处理 */ }
                const marker = '# im-qqbot reload';
                const stamp = `${marker} ${Date.now()}`;
                const lines = content.split('\n');
                const idx = lines.findIndex((line) => line.startsWith(marker));
                if (idx >= 0) {
                    lines[idx] = stamp;
                }
                else {
                    while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
                    lines.push('', stamp);
                }
                writeFileSync(patchPath, lines.join('\n'), 'utf8');
                logger.info?.('im-qqbot: 保存后插件重载已触发');
            }
            catch (error) {
                logger.warn?.(`im-qqbot: 触发保存后重载失败: ${safeError(error)}`);
            }
        });
    }

    async function startRuntime(runtime) {
        if (runtime.started || runtime.isPrimary)
            return;
        const connection = createConnectionStatus();
        runtime.connection = connection;
        try {
            const handle = await bootstrapGateway(ctx, agents, runtime.config, logger, connection, {
                registerRpc: false,
                registerTools: false,
                registerMediaCleanup: false,
                toolSuffix: toolSuffix(runtime.appId),
                effectKey: `im-qqbot.lifecycle.${runtime.appId}`,
            });
            runtime.bot = handle.bot;
            runtime.manager = handle.manager;
            runtime.stop = handle.stop;
            runtime.started = true;
            logger.info?.(`im-qqbot: 额外机器人已启动 appId=${runtime.appId}`);
        }
        catch (error) {
            runtime.startError = safeError(error);
            logger.error?.(`im-qqbot: 额外机器人启动失败 appId=${runtime.appId}: ${runtime.startError}`);
        }
    }

    async function startAll() {
        for (const runtime of runtimes.values()) {
            if (disposed)
                break;
            if (runtime.isPrimary)
                continue;
            // 单个机器人启动失败不影响其余机器人。
            await startRuntime(runtime);
        }
        ctx.effect(() => async () => {
            disposed = true;
            for (const runtime of runtimes.values()) {
                if (!runtime.isPrimary && runtime.stop) {
                    try {
                        await runtime.stop();
                    }
                    catch (error) {
                        logger.warn?.(`im-qqbot: 停止机器人 ${runtime.appId} 失败: ${safeError(error)}`);
                    }
                }
            }
        }, 'im-qqbot.bot-manager.lifecycle');
    }

    function list() {
        return {
            activeAppId,
            bots: Array.from(runtimes.values(), publicBot),
            generation,
        };
    }

    async function add(payload) {
        const appId = typeof payload?.appId === 'string' ? payload.appId.trim() : '';
        const appSecret = typeof payload?.appSecret === 'string' ? payload.appSecret.trim() : '';
        if (!appId || !appSecret)
            return { ok: false, error: { code: 'qqbot/manager', message: 'appId 与 appSecret 均不能为空' } };
        if (runtimes.has(appId))
            return { ok: false, error: { code: 'qqbot/manager', message: '该机器人已存在' } };
        const name = typeof payload?.name === 'string' && payload.name.trim() ? payload.name.trim() : appId;
        const configPatch = {};
        const config = { ...primaryConfig, appId, appSecret, name };
        const runtime = {
            appId,
            name,
            config,
            configPatch,
            connection: undefined,
            isPrimary: false,
            started: false,
        };
        runtimes.set(appId, runtime);
        await startRuntime(runtime);
        save();
        schedulePluginReload();
        return { ok: true, bot: publicBot(runtime), reloadRequested: true };
    }

    async function remove(payload) {
        const appId = typeof payload === 'string' ? payload : payload?.appId;
        const runtime = runtimes.get(appId);
        if (!runtime)
            return { ok: false, error: { code: 'qqbot/manager', message: '机器人不存在' } };
        if (runtime.isPrimary)
            return { ok: false, error: { code: 'qqbot/manager', message: '不能移除主机器人' } };
        if (runtime.stop) {
            try {
                await runtime.stop();
            }
            catch (error) {
                logger.warn?.(`im-qqbot: 停止机器人 ${appId} 失败: ${safeError(error)}`);
            }
        }
        runtimes.delete(appId);
        if (activeAppId === appId)
            activeAppId = primaryRuntime.appId;
        save();
        return { ok: true };
    }

    function select(payload) {
        const appId = typeof payload === 'string' ? payload : payload?.appId;
        if (!runtimes.has(appId))
            return { ok: false, error: { code: 'qqbot/manager', message: '机器人不存在' } };
        activeAppId = appId;
        save();
        return { ok: true, activeAppId };
    }

    function rename(payload) {
        const appId = typeof payload?.appId === 'string' ? payload.appId : '';
        const name = typeof payload?.name === 'string' ? payload.name.trim() : '';
        if (!name)
            return { ok: false, error: { code: 'qqbot/manager', message: '名称不能为空' } };
        if (name.length > 60)
            return { ok: false, error: { code: 'qqbot/manager', message: '名称不能超过 60 个字符' } };
        const runtime = runtimes.get(appId);
        if (!runtime)
            return { ok: false, error: { code: 'qqbot/manager', message: '机器人不存在' } };
        if (runtime.isPrimary) {
            primaryName = name;
        }
        runtime.name = name;
        runtime.config.name = name;
        save();
        return { ok: true, bot: publicBot(runtime) };
    }

    function resolveRuntime(appId) {
        return runtimes.get(appId) ?? runtimes.get(activeAppId) ?? primaryRuntime;
    }

    function safeConfig(runtime) {
        const { appSecret: _secret, ...rest } = runtime.config;
        return { ...rest, appId: runtime.appId };
    }

    function configGet(payload) {
        const appId = typeof payload?.appId === 'string' ? payload.appId : activeAppId;
        const runtime = resolveRuntime(appId);
        return {
            appId: runtime.appId,
            config: safeConfig(runtime),
            commands: [],
            modelOptions: { providers: [], presets: [] },
        };
    }

    function configSet(payload) {
        const appId = typeof payload?.appId === 'string' ? payload.appId : activeAppId;
        const runtime = resolveRuntime(appId);
        const patch = sanitizePatch(payload ?? {});
        delete patch.appId;
        // 原地改 config：主机器人中间件的 resolveConfig 读取同一个对象，立即生效。
        Object.assign(runtime.config, patch);
        if (!runtime.isPrimary)
            Object.assign(runtime.configPatch, patch);
        save();
        return { ok: true, config: safeConfig(runtime) };
    }

    return {
        runtimes,
        startAll,
        list,
        add,
        remove,
        select,
        rename,
        configGet,
        configSet,
        get activeAppId() { return activeAppId; },
    };
}

/** 把管理器方法映射为插件 RPC envelope；由 index.js 注册到 MANAGER_RPC_ENDPOINT。 */
export function createManagerRpcHandler(manager) {
    return async (method, payload, _signal) => {
        switch (method) {
            case MANAGER_METHODS.list:
                return rpcOk(manager.list());
            case MANAGER_METHODS.add: {
                const result = await manager.add(payload);
                return result.ok ? rpcOk(result) : rpcFailure(result.error?.code ?? 'qqbot/manager', result.error?.message ?? '添加机器人失败');
            }
            case MANAGER_METHODS.remove: {
                const result = await manager.remove(payload);
                return result.ok ? rpcOk(result) : rpcFailure(result.error?.code ?? 'qqbot/manager', result.error?.message ?? '移除机器人失败');
            }
            case MANAGER_METHODS.select: {
                const result = manager.select(payload);
                return result.ok ? rpcOk(result) : rpcFailure(result.error?.code ?? 'qqbot/manager', result.error?.message ?? '选择机器人失败');
            }
            case MANAGER_METHODS.rename: {
                const result = manager.rename(payload);
                return result.ok ? rpcOk(result) : rpcFailure(result.error?.code ?? 'qqbot/manager', result.error?.message ?? '重命名失败');
            }
            case MANAGER_METHODS.configGet:
                return rpcOk(manager.configGet(payload));
            case MANAGER_METHODS.configSet: {
                const result = manager.configSet(payload);
                return result.ok ? rpcOk(result) : rpcFailure(result.error?.code ?? 'qqbot/manager', result.error?.message ?? '保存配置失败');
            }
            default:
                return rpcFailure('qqbot/manager', `未知方法: ${method}`);
        }
    };
}
