/**
 * v0.57.0：受「解码与文件处理子进程」分组（external）管理的 child_process 包装。
 *
 * 各 extras/host 模块把 `from 'node:child_process'` 换成这里的导入即可：
 * - spawn / execFile 会登记所有活动子进程；
 * - 分组被停用（详情页关掉组件或整个插件停用）时，立刻终止全部活动子进程，并阻止新的子进程启动；
 * - 分组重新启用后恢复正常调用；
 * - spawnSync / execSync 原样透传（短时同步探测，无法中断，但不属于长驻进程）。
 */
import { EventEmitter } from 'node:events';
import { spawn as rawSpawn, execFile as rawExecFile, execFileSync, spawnSync, execSync, fork as rawFork } from 'node:child_process';
import { promisify } from 'node:util';
import { isGroupEnabled, onGroupChange } from './supervisor.js';

const GROUP = 'external';
const tracked = new Set();

function disabledError() {
    const err = new Error('「解码与文件处理子进程」组件已停用，无法启动子进程');
    err.code = 'QQBOT_PROCESS_GROUP_DISABLED';
    return err;
}

function createDisabledChild() {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stdin = { write() { return false; }, end() { }, on() { return this; }, destroy() { } };
    child.pid = 0;
    child.exitCode = null;
    child.signalCode = null;
    child.killed = false;
    child.kill = () => true;
    child.unref = () => child;
    child.ref = () => child;
    process.nextTick(() => {
        const err = disabledError();
        try {
            if (child.listenerCount('error') > 0) child.emit('error', err);
            child.emit('close', -1, 'SIGTERM');
            child.emit('exit', -1, 'SIGTERM');
        } catch { /* ignore */ }
    });
    return child;
}

function remember(child) {
    if (!child || typeof child !== 'object') return child;
    tracked.add(child);
    const done = () => tracked.delete(child);
    try {
        child.once?.('exit', done);
        child.once?.('close', done);
        child.once?.('error', done);
    } catch { /* ignore */ }
    return child;
}

function terminate(child) {
    if (!child) return;
    try {
        if (child.exitCode !== null || child.signalCode !== null) return;
        if (process.platform === 'win32' && child.pid) {
            const killer = rawSpawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
            killer?.unref?.();
        } else {
            child.kill?.('SIGTERM');
        }
    } catch { /* ignore */ }
    const t = setTimeout(() => {
        try {
            if (child.exitCode === null && child.signalCode === null && !child.killed) child.kill?.('SIGKILL');
        } catch { /* ignore */ }
    }, 800);
    t.unref?.();
}

export function killAllChildProcesses() {
    for (const child of [...tracked]) terminate(child);
    tracked.clear();
}

export function activeChildProcessCount() {
    return tracked.size;
}

onGroupChange(GROUP, (enabled) => {
    if (!enabled) killAllChildProcesses();
});

export function spawn(command, args, options) {
    if (!isGroupEnabled(GROUP)) return createDisabledChild();
    return remember(rawSpawn(command, args, options));
}

export function execFile(file, args, options, callback) {
    // 兼容 Node 的重载：execFile(file, cb) / execFile(file, args, cb) / execFile(file, args, options, cb)
    if (typeof args === 'function') { callback = args; args = undefined; options = undefined; }
    else if (typeof options === 'function') { callback = options; options = undefined; }
    if (!isGroupEnabled(GROUP)) {
        if (typeof callback === 'function') process.nextTick(() => callback(disabledError(), '', ''));
        return createDisabledChild();
    }
    let child;
    const cb = typeof callback === 'function'
        ? (err, stdout, stderr) => { tracked.delete(child); callback(err, stdout, stderr); }
        : undefined;
    child = rawExecFile(file, args, options, cb);
    return remember(child);
}

export const execFileAsyncCustom = (file, args, options) => new Promise((resolve, reject) => {
    execFile(file, args, options, (err, stdout, stderr) => {
        if (err) {
            err.stdout = stdout;
            err.stderr = stderr;
            reject(err);
        } else {
            resolve({ stdout, stderr });
        }
    });
});
execFile[promisify.custom] = execFileAsyncCustom;

export function fork(modulePath, args, options) {
    if (!isGroupEnabled(GROUP)) return createDisabledChild();
    return remember(rawFork(modulePath, args, options));
}
fork[promisify.custom] = rawFork[promisify.custom];

export { execFileSync, spawnSync, execSync };
