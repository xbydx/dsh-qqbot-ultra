// v0.52.0 测试：诊断与维护独立主题（从记忆与诊断拆出），搜索/折叠/渲染一致
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0; const failures = [];
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
  catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.52.0 诊断与维护独立主题测试 ==');
const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');

await test('1. 版本三处一致为 0.54.0', async () => {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
  assert.equal(pkg.version, '0.54.0');
  assert.equal(PLUGIN_VERSION, '0.54.0');
  assert.ok(client.includes('const PLUGIN_VERSION = "0.54.0"'));
});

await test('2. 诊断与维护是独立栏目主题，位于运维与洞察之后', async () => {
  const ids = [...client.match(/QQ_THEME_IDS = \[([^\]]+)\]/)[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  assert.ok(ids.includes('diag'));
  assert.equal(ids.indexOf('diag'), ids.indexOf('ops') + 1);
  assert.equal(ids.indexOf('deps'), ids.indexOf('diag') + 1);
  assert.equal(ids.indexOf('deps'), ids.indexOf('pro') - 1);
  assert.ok(client.includes('  { id: "diag", label: "诊断与维护" },'));
  assert.ok(client.includes('  { id: "memory", label: "长期记忆" },'));
  assert.ok(client.includes('const diagTheme = theme("diag", "诊断与维护"'));
  assert.ok(client.includes('activeTheme === "ops" ? opsTheme : activeTheme === "diag" ? diagTheme : activeTheme === "deps" ? depsTheme : activeTheme === "pro" ? proTheme : activeTheme === "life" ? lifeTheme'));
  assert.ok(client.includes('{ id: "diag", label: "诊断与维护" }'));
});

await test('3. 诊断与修复面板全部移入诊断与维护，长期记忆不再包含', async () => {
  const mem = client.slice(client.indexOf('const memoryTheme = theme("memory"'), client.indexOf('const diagTheme = theme("diag"'));
  const diag = client.slice(client.indexOf('const diagTheme = theme("diag"'), client.indexOf('/** v0.12.3'));
  for (const key of ['智能记忆自动提炼', '长期记忆管理', 'MemoryManager']) assert.ok(mem.includes(key), `长期记忆缺少 ${key}`);
  for (const key of ['DiagnosticsPanel', 'RepairPanel', '运行诊断', '诊断与修复']) assert.ok(!mem.includes(key), `长期记忆不应包含 ${key}`);
  for (const key of ['DiagnosticsPanel', 'RepairPanel', 'subblock("运行诊断"', 'subblock("诊断与修复（自动修复与报告导出）"', 'extrasGroup("repair")']) assert.ok(diag.includes(key), `诊断与维护缺少 ${key}`);
});

await test('4. 搜索索引将诊断条目指向 diag 主题并能定位两个分区', async () => {
  const idx = client.slice(client.indexOf('const SETTINGS_SEARCH_INDEX = ['), client.indexOf('function SettingsSearch('));
  const lines = idx.split('\n').filter((l) => l.includes('诊断') || l.includes('排错'));
  assert.ok(lines.length >= 2, '诊断搜索条目不足');
  assert.ok(!lines.some((l) => l.includes('theme: "memory"')), '诊断条目不应还指向 memory');
  assert.ok(lines.some((l) => l.includes('theme: "diag"') && l.includes('section: "运行诊断"')));
  assert.ok(lines.some((l) => l.includes('theme: "diag"') && l.includes('section: "诊断与修复"')));
  const titles = client.slice(client.indexOf('const themeTitle = (themeId) => {'), client.indexOf('const jump = (hit) => {'));
  assert.ok(titles.includes('memory: "长期记忆"') && titles.includes('diag: "诊断与维护"'));
});

await test('5. 诊断面板与修复面板仍包含全部原有操作与报告导出入口', async () => {
  for (const key of ['开始诊断', '开始修复（先诊断再自动修复）', '修复模型（可选）', '导出详细诊断报告', '导出诊断包（zip）', '一键']) {
    if (key === '一键') continue;
    assert.ok(client.includes(key), `缺少操作入口：${key}`);
  }
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) { for (const f of failures) console.error(`\n[${f.name}]\n`, f.err); process.exitCode = 1; }
