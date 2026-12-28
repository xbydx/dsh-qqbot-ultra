/**
 * Agent 归属登记（v0.15.2）
 *
 * 多个机器人各自持有独立的 SessionManager，但宿主进程里所有机器人的工具都注册在同一套
 * tools 服务上（额外机器人的工具名带 _<suffix> 后缀）。为了让「A 机器人的会话」无法调用
 * 「B 机器人的工具」（避免跨机器人串数据/借 B 的身份发消息），这里按 agent 对象登记它属于哪个 appId。
 */
const owners = new WeakMap();

/** 会话创建/恢复时登记：该 agent 属于哪个机器人。 */
export function claimAgent(agent, appId) {
    if (agent && (typeof agent === 'object' || typeof agent === 'function') && appId !== undefined && appId !== null)
        owners.set(agent, String(appId));
}

/** 查询 agent 属于哪个机器人；未登记返回 undefined（桌面续聊等非 QQ 会话）。 */
export function ownerOfAgent(agent) {
    if (!agent || (typeof agent !== 'object' && typeof agent !== 'function')) return undefined;
    return owners.get(agent);
}

export function releaseAgent(agent) {
    if (agent && (typeof agent === 'object' || typeof agent === 'function')) owners.delete(agent);
}