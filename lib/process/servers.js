/** QQBot Ultra 组件：本地服务端口（文件分享 / 远程控制桥，可独立开关）。 */
import { claimGroup, releaseGroup } from './supervisor.js';

export const name = 'qqbot-ultra-process-servers';
export const inject = [];

export function apply(ctx) {
    claimGroup('servers');
    if (typeof ctx?.effect === 'function') {
        ctx.effect(() => () => releaseGroup('servers'), 'qqbot-ultra.process.servers');
    } else {
        ctx?.on?.('dispose', () => releaseGroup('servers'));
    }
}

export default { name, inject, apply };
