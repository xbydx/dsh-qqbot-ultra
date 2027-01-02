/** QQBot Ultra 组件：解码与文件处理子进程（ffmpeg/python/rclone/npm 等，可独立开关）。 */
import { claimGroup, releaseGroup } from './supervisor.js';
import { killAllChildProcesses } from './child-processes.js';

export const name = 'qqbot-ultra-process-external';
export const inject = [];

export function apply(ctx) {
    claimGroup('external');
    if (typeof ctx?.effect === 'function') {
        ctx.effect(() => () => {
            releaseGroup('external');
            killAllChildProcesses();
        }, 'qqbot-ultra.process.external');
    } else {
        ctx?.on?.('dispose', () => { releaseGroup('external'); killAllChildProcesses(); });
    }
}

export default { name, inject, apply };
