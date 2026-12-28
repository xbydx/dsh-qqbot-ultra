/**
 * 工具层权限守卫（v0.12.0）。
 *
 * 插件注册的每个工具（qqbot_send_file / qqbot_describe_image / 各 extras 模块）
 * 在 execute 前按「当前 QQ 回合的发送者」做一次权限检查：
 *   - exec.agent → SessionManager.findByAgent → record.turnMeta.senderId
 *   - 非 QQ 回合（桌面续聊、主动推送、心跳冒泡）拿不到 senderId → 直接放行
 * 通过 createPermissionCtx 包装模块拿到的 ctx，拦截 get('tools').register 与
 * inject 回调，使各 extras 模块不用逐个改代码就能套上守卫。
 */
/** 从 exec 里解析当前发送者（无则返回 undefined） */
export function makeSenderResolver(manager) {
    return (exec) => {
        const agent = exec?.agent;
        if (agent === undefined || agent === null)
            return undefined;
        let record;
        try {
            record = manager?.findByAgent?.(agent);
        }
        catch {
            record = undefined;
        }
        const meta = record?.turnMeta;
        if (!meta || typeof meta.senderId !== 'string' || meta.senderId === '')
            return undefined;
        return { senderId: meta.senderId, scope: meta.scope, peerId: meta.peerId };
    };
}
import { ownerOfAgent as defaultOwnerOfAgent } from '../gateway/agent-ownership.js';
/** 创建一个守卫：wrapDefinition 把 execute 包上权限检查（保留原工具定义其余字段）
 *  options.appId：当前工具所属机器人；options.ownerOfAgent：查询当前会话属于哪个机器人（用于拒绝跨机器人调用）。 */
export function createToolGuard(service, resolveSender, options = {}) {
    const ownerOfAgent = typeof options.ownerOfAgent === 'function' ? options.ownerOfAgent : defaultOwnerOfAgent;
    const guard = {
        service,
        resolveSender,
        appId: options.appId,
        /** 返回 null=放行，否则返回拒绝信息 */
        check(toolName, exec) {
            // v0.15.2：先做机器人归属隔离——A 机器人的会话不允许调用 B 机器人的工具（哪怕同名/带后缀）
            if (options.appId !== undefined && options.appId !== null) {
                const owner = ownerOfAgent(exec?.agent);
                if (owner && owner !== String(options.appId))
                    return { message: `权限隔离：该工具属于机器人 ${options.appId}，当前会话属于机器人 ${owner}，已拒绝跨机器人调用（避免串数据）。` };
            }
            if (!service)
                return null;
            let senderId;
            try {
                senderId = resolveSender?.(exec)?.senderId;
            }
            catch {
                senderId = undefined;
            }
            return service.checkTool(toolName, senderId);
        },
        wrapDefinition(definition) {
            if (!definition || typeof definition.execute !== 'function' || definition.__permissionGuarded === true)
                return definition;
            const original = definition.execute;
            return {
                ...definition,
                __permissionGuarded: true,
                async execute(args, exec) {
                    const denied = guard.check(definition.name, exec);
                    if (denied) {
                        try { options.onDenied?.(definition.name, exec, denied); } catch { /* ignore */ }
                        throw new Error(denied.message);
                    }
                    // v0.16.0 功能8：高危工具执行前需管理员在 QQ 里点按钮确认
                    if (typeof guard.confirm === 'function') {
                        let allowed = true;
                        try { allowed = await guard.confirm(definition.name, args, exec); } catch { allowed = false; }
                        if (allowed === false)
                            throw new Error(`高危工具「${definition.name}」需要管理员在 QQ 里点击「允许一次」后才能执行（已拒绝或确认超时）。`);
                    }
                    return original.call(definition, args, exec);
                },
            };
        },
    };
    return guard;
}
/**
 * 包装一个 ctx：通过它拿到的 tools 服务（ctx.get('tools') / ctx.tools）
 * 注册工具时自动套上权限守卫；ctx.inject 的回调参数也会被同样包装。
 * 其他属性原样透传（函数绑定到原对象，避免 Cordis ctx 的 this 丢失）。
 */
export function createPermissionCtx(ctx, guard, options = {}) {
    if (!ctx || !guard)
        return ctx;
    const suffix = typeof options.toolSuffix === 'string' && options.toolSuffix !== '' ? options.toolSuffix : '';
    const registryCache = new WeakMap();
    const ctxCache = new WeakMap();
    const wrapRegistry = (registry) => {
        if (!registry || typeof registry.register !== 'function')
            return registry;
        const cached = registryCache.get(registry);
        if (cached)
            return cached;
        const proxy = new Proxy(registry, {
            get(target, prop) {
                if (prop === 'register') {
                    return (definition) => {
                        const guarded = guard.wrapDefinition(definition);
                        // v0.15.2：多机器人共用一个 tools 服务——额外机器人的工具名统一加 _<suffix>，避免同名覆盖；
                        // 已经自带后缀的（qqbot_send_file / qqbot_reply / reminder_* 等）不重复追加
                        if (suffix && guarded && typeof guarded.name === 'string' && guarded.name !== '' && !guarded.name.endsWith(`_${suffix}`))
                            return target.register({ ...guarded, name: `${guarded.name}_${suffix}` });
                        return target.register(guarded);
                    };
                }
                const value = Reflect.get(target, prop, target);
                return typeof value === 'function' ? value.bind(target) : value;
            },
        });
        registryCache.set(registry, proxy);
        return proxy;
    };
    const wrapCtx = (target) => {
        if (!target || typeof target !== 'object')
            return target;
        const cached = ctxCache.get(target);
        if (cached)
            return cached;
        const proxy = new Proxy(target, {
            get(obj, prop) {
                if (prop === 'get') {
                    return (name) => {
                        const service = obj.get(name);
                        if (name === 'tools')
                            return wrapRegistry(service);
                        return service;
                    };
                }
                if (prop === 'tools') {
                    const service = Reflect.get(obj, 'tools', obj);
                    return wrapRegistry(service);
                }
                if (prop === 'inject') {
                    return (dependencies, callback) => obj.inject(dependencies, (scoped) => callback(wrapCtx(scoped)));
                }
                const value = Reflect.get(obj, prop, obj);
                return typeof value === 'function' ? value.bind(obj) : value;
            },
        });
        ctxCache.set(target, proxy);
        return proxy;
    };
    return wrapCtx(ctx);
}