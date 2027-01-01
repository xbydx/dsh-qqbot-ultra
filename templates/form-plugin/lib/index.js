/**
 * dsh-qqbot-ultra 形态插件模板（宿主侧）
 *
 * 设计原则：
 * 1. 只做“形态层”：不修改 dsh-qqbot-ultra 的源码、配置或数据，不触碰凭据。
 * 2. 所有界面改动由 ./client 注入的作用域 CSS / 布局脚本完成，移除本插件即可恢复原貌。
 * 3. 宿主侧保持最小依赖，不静默安装任何外部组件。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const name = 'qqbot-form-pack';
export const inject = [];

const here = dirname(fileURLToPath(import.meta.url));

export function readFormConfig() {
  try {
    return JSON.parse(readFileSync(join(here, '..', 'form.config.json'), 'utf8'));
  } catch {
    return { id: 'unknown', title: '形态插件', options: {} };
  }
}

export async function apply(ctx = {}) {
  const cfg = readFormConfig();
  const logger = ctx.logger ?? console;
  try {
    logger.info?.(`[qqbot-form-pack] 已加载形态「${cfg.title}」（${cfg.id}），目标 dsh-qqbot-ultra ${cfg.targetVersion ?? ''}`);
  } catch { /* 日志不可用时忽略 */ }
  // 可选：若宿主提供服务器/服务注册能力，可在此暴露只读的形态状态接口；
  // 模板默认不注册任何 RPC，避免与 dsh-qqbot-ultra 的 RPC 命名空间冲突。
}
