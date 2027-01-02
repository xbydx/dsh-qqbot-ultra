// v0.35.0 测试：关闭「启用权限隔离」时，下方权限矩阵/说明/恢复默认/等级名单整体灰白淡化并禁用交互
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}

console.log('\n== v0.35.0 权限隔离关闭时的附属选项淡化测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');

await test('1. 版本三处一致为 0.35.0', async () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.56.1');
    assert.equal(PLUGIN_VERSION, '0.56.1');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.56.1"'));
});

await test('2. 权限隔离关闭时下方区域应用灰白淡化样式（含过渡与禁用光标）', async () => {
    assert.ok(client.includes('.imqb-perm-dependent { display: flex; flex-direction: column; min-width: 0; transition: opacity .18s ease, filter .18s ease; }'));
    assert.ok(client.includes('.imqb-perm-dependent[data-disabled="true"] { opacity: 0.42; filter: grayscale(1); }'));
    assert.ok(client.includes('.imqb-perm-dependent[data-disabled="true"] .imqb-perm-check,\n.imqb-perm-dependent[data-disabled="true"] button { cursor: not-allowed; }'));
});

await test('3. 权限矩阵/提示/恢复默认/等级名单被包在 data-disabled 容器中，并随开关禁用', async () => {
    assert.ok(client.includes('className: "imqb-perm-dependent",'));
    assert.ok(client.includes('"data-disabled": permissions.enabled ? "false" : "true",'));
    assert.ok(client.includes('"aria-disabled": permissions.enabled ? "false" : "true"'));
    // v0.35.0：用户角色名单移到页面最上方「用户管理」后，依赖区内仍有矩阵勾选框与「恢复默认预设」受权限隔离开关控制
    assert.ok(client.includes('disabled: busy || !permissions.enabled,'));
    assert.ok((client.match(/disabled: busy \|\| !permissions\.enabled,/g) || []).length >= 2);
    // 容器中依次包含矩阵、提示、恢复默认和「名单已移到用户管理」提示，不再重复放角色名单输入
    const start = client.indexOf('key: "perm-dependent"');
    const end = client.indexOf('subblock("接入控制（私聊 / 群聊 / 斜杠命令准入）"', start);
    const block = client.slice(start, end);
    for (const key of ['permissionMatrix', 'perm-tip', 'perm-actions', '恢复默认预设', 'perm-users-moved', '用户管理']) {
        assert.ok(block.includes(key), `依赖区域缺少 ${key}`);
    }
    assert.ok(!block.includes('OpenIdListField'), '角色名单输入应移到页面顶部用户管理，避免重复');
    // 斜杠指令拖拽面板也随权限隔离开关灰白禁用
    assert.ok(client.includes('disabled: busy || !permissions.enabled,\n\t\t\t\t\tonChange: updateCommandGrants'));
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
    for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
    process.exitCode = 1;
}
