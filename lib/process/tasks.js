/** QQBot Ultra 组件：核心常驻后台任务（可独立开关）。 */
import { claimGroup, releaseGroup } from './supervisor.js';

export const name = 'qqbot-ultra-process-tasks';
export const inject = [];

export function apply(ctx) {
    claimGroup('tasks');
    if (typeof ctx?.effect === 'function') {
        ctx.effect(() => () => releaseGroup('tasks'), 'qqbot-ultra.process.tasks');
    } else {
        ctx?.on?.('dispose', () => releaseGroup('tasks'));
    }
}

export default { name, inject, apply };
