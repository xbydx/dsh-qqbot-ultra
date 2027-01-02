// v0.35.0 测试：彻底删除设置页「主对话大语言模型」配置项（UI、Schema、校验、备份、运行时读取）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.35.0 删除主对话大语言模型字段测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const configJs = readFileSync(new URL('./lib/config.js', import.meta.url), 'utf8');
const routesJs = readFileSync(new URL('./lib/runtime/config-routes.js', import.meta.url), 'utf8');

await test('1. 版本三处一致为 0.35.0', async () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.56.1');
    assert.equal(PLUGIN_VERSION, '0.56.1');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.56.1"'));
});

await test('2. 设置页不再渲染「大语言模型」输入框，可编辑字段与草稿校验已移除', async () => {
    assert.ok(!client.includes('id: "imqq-model"'), '不应再有主对话模型输入框');
    assert.ok(!client.includes('applyModelRef'), '不应再有主对话模型修改回调');
    assert.ok(!client.includes('modelHelp'), '不应再有主对话模型提示文案');
    assert.ok(!client.includes('当前主对话模型'), '统一模型库不再自动补齐主对话模型');
    const editable = client.slice(client.indexOf('const EDITABLE_KEYS = ['), client.indexOf('];', client.indexOf('const EDITABLE_KEYS = [')));
    assert.ok(!editable.includes('"provider"') && !editable.includes('"model"'), 'EDITABLE_KEYS 不应包含 provider/model');
    const parseFn = client.slice(client.indexOf('function parseConfigDraft(value)'), client.indexOf('function parseConfigDraft(value)') + 1800);
    assert.ok(!parseFn.includes('"provider"') && !parseFn.includes('"model"'), '草稿校验不应再接受 provider/model');
});

await test('3. Schema 与写入校验彻底移除 provider/model，写入接口直接拒绝', async () => {
    assert.ok(!configJs.includes("description('LLM provider name')"));
    assert.ok(!configJs.includes("description('Model name')"));
    const { EDITABLE_CONFIG_KEYS, validateEditableConfigPatch } = await import('./lib/runtime/config-routes.js');
    assert.ok(!EDITABLE_CONFIG_KEYS.has('provider') && !EDITABLE_CONFIG_KEYS.has('model'));
    assert.ok(!routesJs.includes("provider: stringSchema('provider')"));
    assert.ok(!routesJs.includes("model: stringSchema('model')"));
    assert.throws(() => validateEditableConfigPatch({ provider: 'feiyu', model: 'deepseek-v4.1-flash' }), /不支持的字段/);
    assert.throws(() => validateEditableConfigPatch({ provider: 'feiyu' }), /不支持的字段: provider/);
    assert.throws(() => validateEditableConfigPatch({ model: 'deepseek-v4.1-flash' }), /不支持的字段: model/);
    assert.deepEqual(validateEditableConfigPatch({ preset: 'default' }), { preset: 'default' });
});

await test('4. 备份导出/导入剔除旧 provider/model 字段', async () => {
    const backup = await import('./lib/gateway/backup.js');
    assert.ok(!backup.BACKUP_CONFIG_KEYS.includes('provider'));
    assert.ok(!backup.BACKUP_CONFIG_KEYS.includes('model'));
    const picked = backup.pickBackupConfig({ provider: 'feiyu', model: 'deepseek-v4.1-flash', preset: 'default' });
    assert.deepEqual(picked, { preset: 'default' });
    const parsed = backup.parseBackup({
        format: backup.BACKUP_FORMAT,
        version: backup.BACKUP_VERSION,
        primary: { appId: '10001', appSecret: 'sec', config: { provider: 'feiyu', model: 'deepseek-v4.1-flash', preset: 'default' } },
        bots: []
    });
    assert.deepEqual(parsed.primary.config, { preset: 'default' });
});

await test('5. 运行时不再读取 config.provider/model，直接走 DSH 默认链', async () => {
    const resolverSrc = readFileSync(new URL('./lib/model/model-resolver.js', import.meta.url), 'utf8');
    assert.ok(!resolverSrc.includes('this.config.provider') && !resolverSrc.includes('this.config.model'), '模型解析器不应再读取插件顶层 provider/model');
    assert.ok(!resolverSrc.includes('config 显式指定'), '默认模型优先级不再包含插件配置');
    assert.ok(/getResumeRoute\(sessionKey\)[\s\S]*?return this\.resolveDefault\(\);/.test(resolverSrc), '未命中 per-peer 偏好时直接走 resolveDefault 默认链');
    const core = readFileSync(new URL('./lib/extras/core.js', import.meta.url), 'utf8');
    assert.ok(!core.includes('config.provider') && !core.includes('config.model'), 'extras 不应再回退读取顶层 config.provider/model');
    assert.ok(routesJs.includes('provider: _retiredProvider, model: _retiredModel'), 'config.get 回显需剥除旧配置残留键');
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
    for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
    process.exitCode = 1;
}
