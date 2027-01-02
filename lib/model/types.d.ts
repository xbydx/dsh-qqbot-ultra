/**
 * 模型路由层类型定义
 */
/** 模型路由 */
export interface ModelRoute {
    provider: string;
    model: string;
    /** 推理等级（DSH ModelSelection.reasoningEffort）；未指定时交给适配器默认 */
    reasoningEffort?: string;
}
/** 模型信息条目 */
export interface ModelEntry {
    provider: string;
    id: string;
    name?: string;
}
//# sourceMappingURL=types.d.ts.map