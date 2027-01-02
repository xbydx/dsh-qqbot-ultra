// v0.52.0 测试：交付文件（present）自动发送开关与单轮上限成为可编辑设置
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0; const failures = [];
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
  catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.52.0 文件发送可编辑选项测试 ==');
const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const routes = readFileSync(new URL('./lib/runtime/config-routes.js', import.meta.url), 'utf8');
const configSrc = readFileSync(new URL('./lib/config.js', import.meta.url), 'utf8');

await test('1. 版本三处一致为 0.57.0', async () => {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
  assert.equal(pkg.version, '0.57.0');
  assert.equal(PLUGIN_VERSION, '0.57.0');
  assert.ok(client.includes('const PLUGIN_VERSION = "0.57.0"'));
});

await test('2. 设置页「图片与文件 → 文件发送」包含开关与单轮上限控件', async () => {
  const media = client.slice(client.indexOf('const mediaTheme = theme("media"'), client.indexOf('const ttsOn ='));
  assert.ok(media.includes('subblock("文件发送"'));
  assert.ok(media.includes('label: "自动发送交付文件（present）"'));
  assert.ok(media.includes('checked: form.sendFile?.sendPresentedFiles !== false'));
  assert.ok(media.includes('imqq-sendfile-maxfiles'));
  assert.ok(media.includes('label: "单轮最多自动发送文件数"'));
  assert.ok(media.includes('min: 1') && media.includes('max: 20'));
  assert.ok(media.includes('patchSendFile({ sendPresentedFiles: value })'));
  assert.ok(media.includes('patchSendFile({ maxFiles: value })'));
  const idx = client.slice(client.indexOf('const SETTINGS_SEARCH_INDEX = ['), client.indexOf('function SettingsSearch('));
  assert.ok(idx.includes('theme: "media"') && idx.includes('section: "文件发送"'));
});

await test('3. 客户端规范化/校验/白名单包含新字段', async () => {
  assert.ok(client.includes('sendPresentedFiles: form.sendFile.sendPresentedFiles !== false'));
  assert.ok(client.includes('maxFiles: Number.isFinite(Number(form.sendFile.maxFiles))'));
  assert.ok(client.includes('if (sendPresentedFiles !== void 0 && typeof sendPresentedFiles !== "boolean") return false;'));
  assert.ok(client.includes('maxFiles < 1 || maxFiles > 20'));
  assert.ok(routes.includes("const SENDFILE_WIRE_KEYS = ['extraRoots', 'sendPresentedFiles', 'maxFiles']"));
});

await test('4. 服务端校验接受合法值并拒绝越界/错误类型', async () => {
  const { validateEditableConfigPatch } = await import('./lib/runtime/config-routes.js');
  const ok = validateEditableConfigPatch({ sendFile: { extraRoots: [], sendPresentedFiles: false, maxFiles: 8 } });
  assert.equal(ok.sendFile.sendPresentedFiles, false);
  assert.equal(ok.sendFile.maxFiles, 8);
  const ok2 = validateEditableConfigPatch({ sendFile: { sendPresentedFiles: true, maxFiles: 20 } });
  assert.equal(ok2.sendFile.maxFiles, 20);
  assert.throws(() => validateEditableConfigPatch({ sendFile: { maxFiles: 0 } }), /1 到 20/);
  assert.throws(() => validateEditableConfigPatch({ sendFile: { maxFiles: 21 } }), /1 到 20/);
  assert.throws(() => validateEditableConfigPatch({ sendFile: { maxFiles: 4.2 } }), /1 到 20/);
  assert.throws(() => validateEditableConfigPatch({ sendFile: { sendPresentedFiles: 'yes' } }));
  assert.throws(() => validateEditableConfigPatch({ sendFile: { extraRoots: 'x' } }));
});

await test('5. 后端配置字段默认值保持 true / 4，投递逻辑读取这些配置', async () => {
  assert.ok(configSrc.includes("sendPresentedFiles: Schema.boolean().default(true)"));
  assert.ok(configSrc.includes('maxFiles: Schema.number().default(4)'));
  const deliver = readFileSync(new URL('./lib/transport/deliverables.js', import.meta.url), 'utf8');
  assert.ok(deliver.includes('this.config.sendFile?.maxFiles ?? 4'));
  const outbound = readFileSync(new URL('./lib/transport/outbound.js', import.meta.url), 'utf8');
  assert.ok(outbound.includes('this.config.sendFile?.sendPresentedFiles === false'));
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) { for (const f of failures) console.error(`\n[${f.name}]\n`, f.err); process.exitCode = 1; }
