/** 定时任务（提醒 + 订阅）运行期注册表（v0.16.0，功能16）：按 appId 索引，供设置页任务面板查询/暂停/删除。 */
const registry = new Map();

export function registerBotJobs(appId, entry) {
    if (!appId || !entry) return;
    registry.set(String(appId), entry);
}

export function unregisterBotJobs(appId, entry) {
    const key = String(appId ?? '');
    if (!key) return;
    if (!entry || registry.get(key) === entry) registry.delete(key);
}

export function jobsForBot(appId) {
    return registry.get(String(appId ?? '')) ?? null;
}

export function listAllJobBots() {
    return [...registry.keys()];
}