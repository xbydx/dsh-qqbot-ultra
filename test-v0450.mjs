// v0.52.0 测试：设置页保存栏固定底部、始终可见且不遮挡内容
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
let passed = 0; const failures = [];
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
  catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.52.0 固定底部保存栏测试 ==');
const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
await test('1. 版本三处一致为 0.57.0', async () => {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
  assert.equal(pkg.version, '0.57.0'); assert.equal(PLUGIN_VERSION, '0.57.0');
  assert.ok(client.includes('const PLUGIN_VERSION = "0.57.0"'));
});
await test('2. 保存栏为 fixed 底部固定条，带不透明背景/圆角/阴影/层级', async () => {
  const css = client.slice(client.indexOf('/* v0.45.0：保存栏固定在视口底部'), client.indexOf('.imqb-cfg-footer-actions'));
  assert.ok(css.includes('position: fixed; bottom: 0;'));
  assert.ok(css.includes('z-index: 50;'));
  assert.ok(css.includes('border-radius: 12px 12px 0 0;'));
  assert.ok(css.includes('box-shadow: 0 -8px 24px'));
  assert.ok(css.includes('background: var(--dsw-alias-bg-layer-1, #ffffff);'));
  assert.ok(css.includes('.imqb-cfg-form { padding-bottom: 92px; }'));
  assert.ok(client.includes('data-sticky-savebar'));
  assert.ok(client.includes('ref: footerRef'));
});
await test('3. 底栏按表单列宽定位并监听窗口/尺寸变化', async () => {
  for (const m of ['const footerRef = (0, react.useRef)(null);', 'foot.style.left = nextLeft;', 'foot.style.width = nextWidth;', 'window.addEventListener("resize", syncFooter);', 'new ResizeObserver(syncFooter)', 'foot.closest("form")', 'setInterval(syncFooter, 400)', 'clearInterval(alignTimer)']) assert.ok(client.includes(m), `缺少 ${m}`);
});
await test('4. 保存/撤销修改按钮仍在底栏内', async () => {
  const foot = client.slice(client.indexOf('className: "imqb-cfg-footer"'), client.indexOf('//#endregion\n\t\t//#region src/client/views.ts'));
  assert.ok(foot.includes('撤销修改') && foot.includes('保存中…') && foot.includes('"保存"'));
});
console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) { for (const f of failures) console.error(`\n[${f.name}]\n`, f.err); process.exitCode = 1; }
