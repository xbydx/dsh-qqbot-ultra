/** v0.57.0：插件进程分组组件（详情页可独立开关）回归测试。 */
import assert from 'node:assert/strict';
import { promisify } from 'node:util';
import { readFileSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
    configureProcessGroups, claimGroup, releaseGroup, isGroupEnabled,
    createManagedInterval, createManagedService, stopManagedTimer,
    processGroupSnapshot, resetProcessSupervisorForTests,
} from './lib/process/supervisor.js';
import { spawn, execFile, activeChildProcessCount, killAllChildProcesses } from './lib/process/child-processes.js';

const root = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 1. 包导出与组件模块可解析
const tasksMod = await import('dsh-qqbot-ultra/process/tasks');
const serversMod = await import('dsh-qqbot-ultra/process/servers');
const externalMod = await import('dsh-qqbot-ultra/process/external');
for (const mod of [tasksMod, serversMod, externalMod]) {
    assert.equal(typeof mod.apply, 'function');
    assert.equal(typeof mod.name, 'string');
}
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
for (const p of ['./process/tasks', './process/servers', './process/external']) {
    assert.ok(pkg.exports[p], `package exports 缺少 ${p}`);
}
const patch = readFileSync(join(root, 'cordis.patch.yml'), 'utf8');
for (const id of ['im-qqbot', 'im-qqbot-tasks', 'im-qqbot-servers', 'im-qqbot-external']) {
    assert.ok(patch.includes(`id: ${id}`), `cordis.patch.yml 缺少组件 ${id}`);
}

// 2. DSH 宿主模式下默认停用三个子分组，组件 apply 认领后启用、dispose 后停用
resetProcessSupervisorForTests();
configureProcessGroups({ managed: true });
assert.equal(isGroupEnabled('core'), true);
assert.equal(isGroupEnabled('tasks'), false);
assert.equal(isGroupEnabled('servers'), false);
assert.equal(isGroupEnabled('external'), false);
let cleanups = [];
const fakeCtx = { effect(fn) { const c = fn(); if (typeof c === 'function') cleanups.push(c); } };
tasksMod.apply(fakeCtx);
serversMod.apply(fakeCtx);
externalMod.apply(fakeCtx);
assert.equal(isGroupEnabled('tasks'), true);
assert.equal(isGroupEnabled('servers'), true);
assert.equal(isGroupEnabled('external'), true);
for (const c of cleanups) c();
cleanups = [];
assert.equal(isGroupEnabled('tasks'), false);
assert.equal(isGroupEnabled('servers'), false);
assert.equal(isGroupEnabled('external'), false);

// 3. 受控定时器：关闭分组暂停、重新开启自动恢复、stop 后不再恢复
resetProcessSupervisorForTests();
configureProcessGroups({ managed: true });
let ticks = 0;
const timer = createManagedInterval('tasks', () => { ticks += 1; }, 10, { label: 'test-timer' });
assert.equal(timer.active, false);
assert.equal(timer.wanted, true);
claimGroup('tasks');
assert.equal(timer.active, true);
await sleep(45);
assert.ok(ticks >= 1, '组启用后定时器应触发');
releaseGroup('tasks');
assert.equal(timer.active, false);
const frozen = ticks;
await sleep(40);
assert.equal(ticks, frozen, '组停用后定时器不应继续触发');
claimGroup('tasks');
await sleep(40);
assert.ok(ticks > frozen, '组重新启用后应恢复触发');
timer.stop();
const afterStop = ticks;
await sleep(35);
assert.equal(ticks, afterStop, '显式 stop 后不应恢复');
stopManagedTimer(timer);

// 4. 受控本地服务：关闭分组释放监听，重新开启恢复
let started = 0;
let stopped = 0;
const svc = createManagedService('servers', {
    label: 'test-server',
    start: async () => { started += 1; },
    stop: async () => { stopped += 1; },
});
await svc.activate();
assert.equal(started, 0, 'servers 未认领前不应启动');
claimGroup('servers');
await sleep(10);
assert.equal(started, 1);
assert.equal(svc.active, true);
releaseGroup('servers');
await sleep(10);
assert.equal(stopped, 1);
assert.equal(svc.active, false);
claimGroup('servers');
await sleep(10);
assert.equal(started, 2);
assert.equal(svc.active, true);
await svc.deactivate();
assert.equal(stopped, 2);

// 5. 子进程包装：分组停用时阻止启动；启用时可执行并在停用分组时被终止
resetProcessSupervisorForTests();
configureProcessGroups({ managed: true });
const run = promisify(execFile);
await assert.rejects(() => run(process.execPath, ['-e', 'console.log(1)']), /组件已停用/);
claimGroup('external');
const ok = await run(process.execPath, ['-e', 'console.log("hi-v0570")']);
assert.match(ok.stdout, /hi-v0570/);
assert.equal(typeof ok.stderr, 'string');
// 长驻子进程：停用分组时被杀死
const long = spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 30000)']);
let closed = false;
long.once('close', () => { closed = true; });
await sleep(100);
assert.ok(activeChildProcessCount() >= 1);
releaseGroup('external');
await sleep(30);
await sleep(500);
assert.equal(closed, true, '停用外部子进程分组后长驻子进程应退出');
// 停用状态下的 spawn 不再真正启动，并发出 close 事件
const blocked = spawn(process.execPath, ['-e', 'process.exit(0)']);
await new Promise((resolve) => blocked.once('close', resolve));
claimGroup('external');
killAllChildProcesses();

// 6. 组件 locale 元数据文件完整
for (const key of ['tasks', 'servers', 'external']) {
    for (const lang of ['en', 'zh']) {
        const data = JSON.parse(readFileSync(join(root, `lib/process/${key}/locale/${lang}.json`), 'utf8'));
        assert.ok(data.meta?.title?.includes('QQBot Ultra'));
        assert.ok(data.meta?.description?.length > 10);
    }
}
// 7. 真实 life/share 本地 HTTP 服务随 servers 分组开关释放/恢复端口
resetProcessSupervisorForTests();
configureProcessGroups({ managed: true });
claimGroup('servers');
const lifeMod = await import('./lib/extras/life/index.js');
const tmpLife = join(root, '.tmp-v0570-life');
rmSync(tmpLife, { recursive: true, force: true });
mkdirSync(tmpLife, { recursive: true });
const effectCleanups = [];
const lifeCtx = {
    get: () => ({ register() { } }),
    effect(fn) { const c = fn(); if (typeof c === 'function') effectCleanups.push(c); },
    logger: { info() { }, warn() { }, debug() { }, error() { } },
};
const lifeHandle = lifeMod.apply(lifeCtx, {
    dir: join(tmpLife, 'life'), appId: 'test-app', botDataDir: tmpLife,
    workspace: join(tmpLife, 'ws'), downloads: join(tmpLife, 'ws', 'downloads'), exportsDir: join(tmpLife, 'exports'),
    tickSeconds: 600, share: { enabled: true, host: '127.0.0.1', port: 0 },
    focus: { enabled: false }, flashcards: { enabled: false }, countdown: { enabled: false }, dedupe: { enabled: false }, backup: { enabled: false, auto: false },
}, { sender: { sendMarkdown: async () => { } }, manager: { findByAgent: () => undefined }, permissions: { roleOf: () => 'admin' }, services: {} });
await sleep(80);
assert.equal(lifeHandle.shareServer.status().listening, true, 'servers 启用时文件分享服务应监听');
releaseGroup('servers');
await sleep(80);
assert.equal(lifeHandle.shareServer.status().listening, false, '关闭 servers 组件后应释放 HTTP 端口');
claimGroup('servers');
await sleep(80);
assert.equal(lifeHandle.shareServer.status().listening, true, '重新开启 servers 组件后应恢复监听');
for (const c of effectCleanups) { try { c(); } catch { } }
lifeHandle.dispose();
await sleep(30);
rmSync(tmpLife, { recursive: true, force: true });
resetProcessSupervisorForTests();
console.log('v0.57.0 process groups: all checks passed');
