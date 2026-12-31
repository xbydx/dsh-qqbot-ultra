// v0.35.0 测试：视觉理解开关移到「模型与提示词 → 图片模型」分支下方，「图片与文件」删除旧视觉开关与视觉模型输入框
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.35.0 视觉理解开关挪到图片模型分支 + 删除旧视觉模型输入框测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const configJs = readFileSync(new URL('./lib/config.js', import.meta.url), 'utf8');

await test('1. 版本三处一致为 0.35.0', async () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.51.0');
    assert.equal(PLUGIN_VERSION, '0.51.0');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.51.0"'));
});

await test('2. 「图片与文件」主题已删除旧的启用视觉理解开关与视觉模型输入框', async () => {
    const mediaTheme = client.slice(client.indexOf('const mediaTheme = theme("media"'), client.indexOf('const ttsOn = extrasValue("tts", "enabled");'));
    assert.ok(mediaTheme.length > 0);
    assert.ok(!mediaTheme.includes('label: "启用视觉理解"'), '旧位置不应再出现启用视觉理解开关');
    assert.ok(!mediaTheme.includes('key: "vision-enabled"'), '旧开关 key 应删除');
    assert.ok(!mediaTheme.includes('key: "vision-model"'), '旧视觉模型输入框 key 应删除');
    assert.ok(!mediaTheme.includes('id: "imqq-vision-model"'), '旧视觉模型输入框应从「图片与文件」移除');
    assert.equal((client.match(/id: "imqq-vision-model"/g) || []).length, 1, '视觉模型输入框只在统一模型库出现一次');
    assert.ok(!client.includes('applyVisionRef'), '旧视觉模型选择回调应清理');
    assert.ok(!client.includes('visionHelp'), '旧视觉模型提示文案应清理');
    assert.ok(mediaTheme.includes('className: "imqb-cfg-field", key: "extra-roots"') || mediaTheme.includes('key: "extra-roots"'));
});

await test('3. 「模型与提示词」统一模型库的图片模型分支下方有启用视觉理解开关', async () => {
    assert.ok(client.includes('function ModelRegistryPanel({') && client.includes('visionEnabled, onVisionEnabledChange,'));
    const panel = client.slice(client.indexOf('function ModelRegistryPanel('), client.indexOf('v0.24.0：插件提示词只读预览'));
    assert.ok(panel.includes('category.id === "vision" ? (0, react.createElement)("div", { className: "imqb-modelcat-vision"'));
    assert.ok(panel.includes('label: "启用视觉理解"'));
    assert.ok(panel.includes('checked: visionEnabled === true'));
    assert.ok(panel.includes('onChange: onVisionEnabledChange'));
    // 开关在分类列表（空态/列表）之后渲染，位于整个分类 section 内
    const listAt = panel.indexOf('items.length === 0 ?');
    const visionAt = panel.indexOf('category.id === "vision" ?');
    assert.ok(listAt > 0 && visionAt > listAt, '开关应渲染在图片模型分类列表之后');
    // 模型主题传入视觉开关状态与回调
    const modelTheme = client.slice(client.indexOf('const modelTheme = theme("model"'), client.indexOf('const mediaTheme = theme("media"'));
    assert.ok(modelTheme.includes('visionEnabled: vision.enabled,'));
    assert.ok(modelTheme.includes('visionRef,') && modelTheme.includes('onVisionRefChange:'));
    assert.ok(modelTheme.includes('onVisionEnabledChange: (value) => patch("vision", {'));
    assert.ok(modelTheme.includes('...vision,') && modelTheme.includes('enabled: value'));
    assert.ok(client.includes('.imqb-modelcat-vision {'));
});

await test('4. 视觉配置本身仍保留，仅调整界面位置', async () => {
    assert.ok(configJs.includes('vision: Schema.object({'));
    assert.ok(configJs.includes('enabled: Schema.boolean().default(false).description(\'是否启用视觉理解'));
    assert.ok(client.includes('const DEFAULT_VISION = {'));
    assert.ok(client.includes('const vision = form.vision ?? DEFAULT_VISION;'));
});

await test('5. 搜索索引把「视觉理解 / 视觉模型」归到模型主题', async () => {
    const modelEntry = client.slice(client.indexOf('{ theme: "model", label: "统一模型库'), client.indexOf('{ theme: "model", label: "Agent 预设'));
    assert.ok(modelEntry.includes('视觉理解') && modelEntry.includes('视觉模型'));
    const mediaEntry = client.slice(client.indexOf('{ theme: "media", label: "图片与文件'), client.indexOf('{ theme: "interact"'));
    assert.ok(mediaEntry.includes('图片与文件') && !mediaEntry.includes('视觉模型'));
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
    for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
    process.exitCode = 1;
}
