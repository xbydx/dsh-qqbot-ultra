// v0.52.0 测试：提问与审批主题重做 + 详细分类
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0; const failures = [];
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
  catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.52.0 提问与审批详细分类测试 ==');
const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');

await test('1. 版本三处一致为 0.57.0', async () => {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
  assert.equal(pkg.version, '0.57.0');
  assert.equal(PLUGIN_VERSION, '0.57.0');
  assert.ok(client.includes('const PLUGIN_VERSION = "0.57.0"'));
});

await test('2. 提问与审批按 5 个分区详细分类，顺序固定', async () => {
  const interact = client.slice(client.indexOf('const interactTheme = theme("interact"'), client.indexOf('const modelTheme = theme("model"'));
  const marks = [
    'subblock("提问设置"',
    'subblock("敏感权限私发给超级管理员"',
    'subblock("高危工具确认"',
    'features("提问方式"',
    'features("审批与安全规则"',
  ];
  let last = -1;
  for (const m of marks) {
    const at = interact.indexOf(m);
    assert.ok(at > last, `缺少分区或顺序错误：${m}`);
    last = at;
  }
  for (const key of ['imqq-ask-timeout-seconds', 'label: "提问超时时间（秒）"', 'min: 10', 'max: 3600', 'patch("askTimeoutMs", value * 1000)']) assert.ok(interact.includes(key), `提问设置缺少 ${key}`);
  for (const key of ['approvalPrivateToSuperAdmin', 'highRiskConfirm', 'extrasText("security", "confirmTools"']) assert.ok(interact.includes(key), `审批分区缺少 ${key}`);
});

await test('3. 高危工具确认从权限与安全移入提问与审批，不再重复出现', async () => {
  const sec = client.slice(client.indexOf('const securityTheme = theme("security"'), client.indexOf('const memoryTheme = theme("memory"'));
  assert.ok(!sec.includes('extrasSwitch("security", "highRiskConfirm"'), '高危确认开关不应留在权限与安全');
  assert.ok(!sec.includes('extrasText("security", "confirmTools"'), '高危工具名单不应留在权限与安全');
  assert.ok(sec.includes('高危工具确认已移至「提问与审批」主题'));
  assert.equal((client.match(/extrasSwitch\("security", "highRiskConfirm"/g) || []).length, 1);
  assert.equal((client.match(/extrasText\("security", "confirmTools"/g) || []).length, 1);
});

await test('4. 提问超时时间接入可编辑配置并做服务端校验', async () => {
  assert.ok(client.includes('"askTimeoutMs",\n\t\t\t"cwd"'));
  assert.ok(client.includes('fields.askTimeoutMs < 10000 || fields.askTimeoutMs > 3600000'));
  const { validateEditableConfigPatch } = await import('./lib/runtime/config-routes.js');
  assert.equal(validateEditableConfigPatch({ askTimeoutMs: 300000 }).askTimeoutMs, 300000);
  assert.equal(validateEditableConfigPatch({ askTimeoutMs: 10000 }).askTimeoutMs, 10000);
  assert.equal(validateEditableConfigPatch({ askTimeoutMs: 3600000 }).askTimeoutMs, 3600000);
  assert.throws(() => validateEditableConfigPatch({ askTimeoutMs: 9999 }));
  assert.throws(() => validateEditableConfigPatch({ askTimeoutMs: 3600001 }));
  assert.throws(() => validateEditableConfigPatch({ askTimeoutMs: 300000.5 }));
  assert.throws(() => validateEditableConfigPatch({ askTimeoutMs: '300000' }));
});

await test('5. 搜索索引覆盖新分区标题', async () => {
  const idx = client.slice(client.indexOf('const SETTINGS_SEARCH_INDEX = ['), client.indexOf('function SettingsSearch('));
  for (const s of ['section: "提问设置"', 'section: "敏感权限私发给超级管理员"', 'section: "高危工具确认"', 'section: "审批与安全规则"']) assert.ok(idx.includes(s), `搜索索引缺少 ${s}`);
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) { for (const f of failures) console.error(`\n[${f.name}]\n`, f.err); process.exitCode = 1; }
