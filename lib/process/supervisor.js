/**
 * v0.57.0：进程分组监督器。
 *
 * DSH 插件详情页的「包含的组件」会把本插件拆成 4 个可独立开关的组件：
 *   1. im-qqbot（主插件入口）：主进程与网关（QQ 机器人、会话、RPC、设置页）；
 *   2. im-qqbot-tasks：核心常驻后台任务（各类定时器/调度循环）；
 *   3. im-qqbot-servers：本地服务端口（文件分享、安卓远程控制桥）；
 *   4. im-qqbot-external：解码与文件处理子进程（ffmpeg/python/rclone/npm 等，及解码热文件夹监视）。
 *
 * 三个子组件各自在 apply 时调用 claimGroup(group) 启用对应分组，在 dispose 时调用
 * releaseGroup(group) 停用并停止全部分组资源。主插件在 DSH 宿主内启动时会把未被认领的
 * 分组默认设为停用（这样用户在详情页关掉某个组件、DSH 不再加载该组件时，该分组不会
 * 偷偷运行）；单元测试/独立调用 bootstrapGateway 时没有 loader，默认全部启用。
 *
 * 该状态放在 globalThis 的 Symbol 上，保证不同子路径入口（bundle 中的多行组件）共享同一份状态。
 */
const STORE_KEY = Symbol.for('dsh-qqbot-ultra.process-supervisor.v1');
const GROUPS = ['core', 'tasks', 'servers', 'external'];

function createStore() {
    return {
        managed: false,
        claimed: { tasks: false, servers: false, external: false },
        enabled: { core: true, tasks: true, servers: true, external: true },
        timers: new Set(),
        services: new Set(),
        listeners: new Map(),
    };
}

function store() {
    if (!globalThis[STORE_KEY]) globalThis[STORE_KEY] = createStore();
    const s = globalThis[STORE_KEY];
    // 防御：测试里重置模块或旧结构缺字段
    if (!s.enabled) s.enabled = { core: true, tasks: true, servers: true, external: true };
    if (!s.claimed) s.claimed = { tasks: false, servers: false, external: false };
    if (!s.timers) s.timers = new Set();
    if (!s.services) s.services = new Set();
    if (!s.listeners) s.listeners = new Map();
    return s;
}

function safeCall(fn, label) {
    try {
        const r = fn();
        if (r && typeof r.catch === 'function') r.catch(() => { });
    } catch (err) {
        // 停止清理失败不能影响其他资源停止
        console.warn?.(`[qqbot-process] ${label} failed: ${err instanceof Error ? err.message : String(err)}`);
    }
}

/** 主插件在 apply 时调用：DSH 宿主内子分组默认停用，等待对应组件 apply 认领。 */
export function configureProcessGroups({ managed = false } = {}) {
    const s = store();
    s.managed = managed === true;
    if (!s.managed) return;
    for (const g of ['tasks', 'servers', 'external']) {
        if (!s.claimed[g] && s.enabled[g]) setGroupEnabled(g, false);
    }
}

/** 监听某个分组的开关变化，返回取消监听函数。 */
export function onGroupChange(group, listener) {
    const s = store();
    const set = s.listeners.get(group) ?? new Set();
    set.add(listener);
    s.listeners.set(group, set);
    return () => set.delete(listener);
}

export function isGroupEnabled(group) {
    const s = store();
    return s.enabled[group] !== false;
}

export function claimGroup(group) {
    const s = store();
    if (GROUP_VALID(group)) s.claimed[group] = true;
    setGroupEnabled(group, true);
}

export function releaseGroup(group) {
    const s = store();
    if (GROUP_VALID(group)) s.claimed[group] = false;
    setGroupEnabled(group, false);
}

function GROUP_VALID(group) {
    return GROUPS.includes(group);
}

/** 设置分组开关，并立即暂停/恢复该分组下的定时器、本地服务与子进程。 */
export function setGroupEnabled(group, enabled) {
    if (!GROUP_VALID(group)) return;
    const s = store();
    const next = enabled !== false;
    if (s.enabled[group] === next) {
        if (next) resumeGroup(s, group);
        return;
    }
    s.enabled[group] = next;
    if (!next) suspendGroup(s, group);
    else resumeGroup(s, group);
    for (const listener of [...(s.listeners.get(group) ?? [])]) {
        try { listener(next); } catch { /* ignore */ }
    }
}

function suspendGroup(s, group) {
    for (const entry of [...s.timers]) {
        if (entry.group === group) safeCall(() => entry.api.suspend(), `suspend timer ${entry.label || group}`);
    }
    for (const entry of [...s.services]) {
        if (entry.group === group) safeCall(() => entry.api._stopNow(), `stop service ${entry.label || group}`);
    }
}

function resumeGroup(s, group) {
    for (const entry of [...s.timers]) {
        if (entry.group === group) safeCall(() => entry.api.resume(), `resume timer ${entry.label || group}`);
    }
    for (const entry of [...s.services]) {
        if (entry.group === group) safeCall(() => entry.api._startNow(), `start service ${entry.label || group}`);
    }
}

/**
 * 创建一个受分组开关控制的周期定时器（setInterval 替代品）。
 * 返回对象兼容 `timer.unref()`；停止请调用 stop() 或 stopManagedTimer(timer)。
 */
export function createManagedInterval(group, fn, ms, options = {}) {
    const s = store();
    const intervalMs = Math.max(1, Number(ms) || 1);
    const entry = { group, label: options.label || '', timer: null, wanted: false, api: null };
    const startNative = () => {
        if (entry.timer || !entry.wanted || !isGroupEnabled(group)) return;
        entry.timer = setInterval(() => {
            if (!isGroupEnabled(group)) return;
            try { fn(); } catch (err) { options.onError?.(err); }
        }, intervalMs);
        if (options.unref !== false) entry.timer.unref?.();
    };
    const stopNative = () => {
        if (entry.timer) { clearInterval(entry.timer); entry.timer = null; }
    };
    const api = {
        start() { entry.wanted = true; startNative(); return api; },
        stop() { entry.wanted = false; stopNative(); s.timers.delete(entry); return api; },
        suspend() { stopNative(); },
        resume() { if (entry.wanted) startNative(); },
        unref() { return api; },
        ref() { return api; },
        get active() { return Boolean(entry.timer); },
        get wanted() { return entry.wanted; },
        get group() { return group; },
    };
    entry.api = api;
    s.timers.add(entry);
    if (options.autoStart !== false) api.start();
    return api;
}

/** 兼容旧代码里 `clearInterval(this.timer)` 的写法。 */
export function stopManagedTimer(timer) {
    if (!timer) return;
    if (typeof timer.stop === 'function') { try { timer.stop(); } catch { /* ignore */ } return; }
    try { clearInterval(timer); } catch { /* ignore */ }
}

/**
 * 创建一个受分组开关控制的本地服务（HTTP server 等）。
 * activate() 表示业务上希望它运行；分组关闭时暂停监听，分组重新开启时自动恢复监听。
 */
export function createManagedService(group, { start, stop, label = '' } = {}) {
    const s = store();
    const entry = { group, label, wanted: false, running: false, starting: null, api: null };
    const doStart = () => {
        if (entry.starting) return entry.starting;
        if (!entry.wanted || !isGroupEnabled(group)) return Promise.resolve();
        entry.starting = Promise.resolve()
            .then(() => start?.())
            .then(() => { entry.running = true; })
            .catch((err) => { console.warn?.(`[qqbot-process] start service ${label} failed: ${err instanceof Error ? err.message : String(err)}`); })
            .finally(() => { entry.starting = null; });
        return entry.starting;
    };
    const doStop = () => {
        if (!entry.running && !entry.starting) return Promise.resolve();
        return Promise.resolve()
            .then(() => stop?.())
            .catch(() => { })
            .finally(() => { entry.running = false; });
    };
    const api = {
        async activate() { entry.wanted = true; await doStart(); return api; },
        async deactivate() { entry.wanted = false; await doStop(); return api; },
        async restart() { entry.running = false; await doStop(); await doStart(); return api; },
        _startNow() { return doStart(); },
        _stopNow() { return doStop(); },
        get wanted() { return entry.wanted; },
        get active() { return entry.running; },
        get group() { return group; },
        get label() { return label; },
    };
    entry.api = api;
    s.services.add(entry);
    return api;
}

/** 测试辅助：读取当前分组状态快照。 */
export function processGroupSnapshot() {
    const s = store();
    return {
        managed: s.managed,
        claimed: { ...s.claimed },
        enabled: { ...s.enabled },
        timers: [...s.timers].map((e) => ({ group: e.group, label: e.label, wanted: e.wanted, active: Boolean(e.timer) })),
        services: [...s.services].map((e) => ({ group: e.group, label: e.label, wanted: e.wanted, running: e.running })),
    };
}

/** 测试辅助：重置监督器状态（仅测试使用）。 */
export function resetProcessSupervisorForTests() {
    const s = store();
    for (const entry of [...s.timers]) { try { entry.api.stop(); } catch { /* ignore */ } }
    for (const entry of [...s.services]) { try { entry.api._stopNow(); } catch { /* ignore */ } }
    s.timers.clear();
    s.services.clear();
    s.managed = false;
    s.claimed = { tasks: false, servers: false, external: false };
    s.enabled = { core: true, tasks: true, servers: true, external: true };
    // 保留 listeners（child-processes 在模块加载时注册），仅清理不再需要的业务监听
    for (const [g, set] of s.listeners) {
        if (set.size === 0) s.listeners.delete(g);
    }
}
