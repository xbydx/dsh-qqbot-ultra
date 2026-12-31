// v0.35.0 测试：「启用权限隔离」移到「安全与权限」最上方，关闭时机器人权限胶囊也灰白淡化并禁用交互
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.35.0 启用权限隔离置顶 + 机器人权限胶囊联动测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');

await test('1. 版本三处一致为 0.35.0', async () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.51.0');
    assert.equal(PLUGIN_VERSION, '0.51.0');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.51.0"'));
});

await test('2. 「启用权限隔离」是安全与权限主题的第一个子项，位于机器人权限胶囊之前且在淡化容器之外', async () => {
    const sec = client.indexOf('const securityTheme = theme("security"');
    assert.ok(sec > 0);
    const switchIdx = client.indexOf('key: "perm-enabled"', sec);
    const dependentIdx = client.indexOf('key: "perm-dependent"', sec);
    const modeIdx = client.indexOf('permissionModeRow,', dependentIdx);
    const matrixIdx = client.indexOf('permissionMatrix,', dependentIdx);
    assert.ok(switchIdx > sec && switchIdx < dependentIdx, '启用权限隔离开关必须在 perm-dependent 容器之前');
    assert.ok(dependentIdx < modeIdx && modeIdx < matrixIdx, '机器人权限胶囊与权限矩阵都应位于 perm-dependent 容器内');
    // 开关是 securityTheme 的第一个参数：theme(...) 后紧跟 CfgSwitch（中间没有其他子项如 permissionModeRow）
    const between = client.slice(sec, switchIdx);
    assert.ok(between.includes('const securityTheme = theme("security"'));
    assert.ok(!between.includes('permissionModeRow'));
    // 开关本身不在淡化容器里（否则关掉后无法再点开）
    const dependentBlockStart = client.indexOf('"data-disabled": permissions.enabled ? "false" : "true",', dependentIdx);
    assert.ok(dependentBlockStart > dependentIdx);
    assert.ok(!client.slice(switchIdx, dependentIdx).includes('"data-disabled": permissions.enabled'));
    // 权限等级子块整体移入 perm-dependent 内（在胶囊之后）
    const subblockIdx = client.indexOf('subblock("权限等级（三级预设，可自由修改）"', dependentIdx);
    assert.ok(subblockIdx > modeIdx && subblockIdx < client.indexOf('subblock("接入控制（私聊 / 群聊 / 斜杠命令准入）"', dependentIdx));
});

await test('3. 关闭隔离时胶囊按钮禁用且容器样式灰白淡化，重新打开恢复', async () => {
    // 胶囊按钮 disabled 受 permissions.enabled 控制
    const modeBtn = client.slice(client.indexOf('const permissionModeRow ='), client.indexOf('const permissionMatrix ='));
    assert.ok(modeBtn.includes('className: "imqb-perm-mode-btn"'));
    assert.ok(modeBtn.includes('disabled: busy || !permissions.enabled,'));
    assert.ok(modeBtn.includes('onClick: () => applyPermissionMode(item.id)'));
    // 淡化容器同时包含 data-disabled / aria-disabled，样式为 opacity 0.42 + grayscale(1)，对按钮统一 not-allowed
    assert.ok(client.includes('.imqb-perm-dependent[data-disabled="true"] { opacity: 0.42; filter: grayscale(1); }'));
    assert.ok(client.includes('.imqb-perm-dependent[data-disabled="true"] .imqb-perm-check,\n.imqb-perm-dependent[data-disabled="true"] button { cursor: not-allowed; }'));
    assert.ok(client.includes('className: "imqb-perm-dependent",'));
    assert.ok(client.includes('"data-disabled": permissions.enabled ? "false" : "true",'));
    assert.ok(client.includes('"aria-disabled": permissions.enabled ? "false" : "true"'));
    // 四个胶囊按钮仍在（聊天 / 工作 / 开发者 / 自定义），颜色 data-color 样式保留
    for (const mode of ['chat', 'work', 'developer', 'custom']) assert.ok(client.includes(`id: "${mode}"`));
    assert.ok(client.includes('.imqb-perm-mode-btn[data-color="green"][data-active="true"] { background: #16a34a;'));
    // 关闭时胶囊与矩阵、恢复默认按钮共 3 处受 permissions.enabled 禁用
    assert.ok((client.match(/disabled: busy \|\| !permissions\.enabled,/g) || []).length >= 3);
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
    for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
    process.exitCode = 1;
}
