// v0.36.0 测试：所有功能模型选择统一收拢到「模型与提示词 → 统一模型库」；移除重复黑名单入口；澄清语音自动回复选项
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.36.0 重复选项整合到统一入口测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const modelTheme = client.slice(client.indexOf('const modelTheme = theme("model"'), client.indexOf('const mediaTheme = theme("media"'));
const panel = client.slice(client.indexOf('function ModelRegistryPanel('), client.indexOf('v0.24.0：插件提示词只读预览'));
const mediaTheme = client.slice(client.indexOf('const mediaTheme = theme("media"'), client.indexOf('const ttsOn = extrasValue("tts", "enabled");'));
const stickerTheme = client.slice(client.indexOf('const stickerTheme = theme("sticker"'), client.indexOf('const enhanceTheme = theme("enhance"'));
const productivityTheme = client.slice(client.indexOf('const productivityTheme = theme("productivity"'), client.indexOf('const usageTheme = theme("usage"'));
const usageTheme = client.slice(client.indexOf('const usageTheme = theme("usage"'), client.indexOf('const securityTheme = theme("security"'));
const memoryTheme = client.slice(client.indexOf('const memoryTheme = theme("memory"'), client.indexOf('const staleHostNotice'));
const repairPanel = client.slice(client.indexOf('function RepairPanel('), client.indexOf('function SegmentedRow'));

await test('1. 版本三处一致为 0.56.1', async () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.56.1');
    assert.equal(PLUGIN_VERSION, '0.56.1');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.56.1"'));
});

await test('2. 不再有重复的「大语言模型」输入框，所有功能模型只在统一模型库出现一次', async () => {
    // 大语言模型只作为统一模型库的分类名出现，不再有输入框
    assert.equal((client.match(/label: "大语言模型"/g) || []).length, 1, '大语言模型只能作为分类标签出现一次');
    assert.ok(client.indexOf('label: "大语言模型"') < client.indexOf('function ModelRegistryPanel'), '分类名定义应在模型库分类常量里，不是输入框');
    assert.ok(!client.includes('id: "imqq-model"'), '主对话大语言模型字段已删除');
    assert.ok(!client.includes('label: "大语言模型",\n\t\t\t\t\t\tvalue'), '不应存在大语言模型输入框');
    for (const id of ['imqq-vision-model', 'imqq-sticker-label-model', 'imqq-repair-model', 'imqq-aiJobs-model', 'imqq-translate-model']) {
        assert.equal((client.match(new RegExp(`id: "${id}"`, 'g')) || []).length, 1, `${id} 应全局唯一`);
        assert.ok(panel.includes(`id: "${id}"`), `${id} 应在统一模型库面板内`);
    }
});

await test('3. 其它主题不再散落模型选择器', async () => {
    for (const theme of [mediaTheme, stickerTheme, productivityTheme, usageTheme, memoryTheme]) {
        assert.ok(!theme.includes('imqq-sticker-label-model'));
        assert.ok(!theme.includes('imqq-aiJobs-model'));
        assert.ok(!theme.includes('imqq-translate-model'));
        assert.ok(!theme.includes('imqq-repair-model'));
        assert.ok(!theme.includes('ComboboxField'));
    }
    // 修复面板不再有模型选择框与保存按钮
    assert.ok(!repairPanel.includes('ComboboxField'));
    assert.ok(!repairPanel.includes('imqq-repair-model'));
    assert.ok(!repairPanel.includes('设为默认修复模型'));
    assert.ok(repairPanel.includes('当前修复模型') || repairPanel.includes('未选择修复模型'));
});

await test('4. 统一模型库按分类提示用途并接入保存动作', async () => {
    assert.ok(panel.includes('label: "启用视觉理解",') && panel.includes('label: "视觉模型",') && panel.includes('label: "表情包管理模型",'));
    assert.ok(panel.includes('label: "修复模型（可选）",') && panel.includes('label: "定时 AI 任务默认模型（留空跟随机器人当前模型）",') && panel.includes('label: "翻译专用模型（留空跟随机器人当前模型）",'));
    assert.ok(modelTheme.includes('onVisionRefChange:') && modelTheme.includes('onStickerLabelRefChange:'));
    assert.ok(modelTheme.includes('onRepairRefChange:') && modelTheme.includes('patchExtrasMany("repair", { enabled: true'));
    assert.ok(modelTheme.includes('onAiJobsRefChange:') && modelTheme.includes('patchExtrasMany("aiJobs", { provider: parsed.provider, model: parsed.model })'));
    assert.ok(modelTheme.includes('onTranslateRefChange:') && modelTheme.includes('patchExtrasMany("translate", { provider: parsed.provider, model: parsed.model })'));
});

await test('5. 重复的「黑名单」入口已整合到顶部用户管理', async () => {
    assert.ok(!client.includes('extrasText("security", "blacklist"'), '安全主题不应再显示黑名单输入框');
    assert.ok(!client.includes('id: "imqq-ex-security-blacklist"'));
    assert.ok(client.includes('key: "security-blacklist-moved"') && client.includes('「用户管理 → 黑名单」'));
    assert.ok(client.includes('key: "blockedUsers"') && client.includes('label: "黑名单"'), '顶部用户管理黑名单入口保留');
});

await test('6. 两个「自动语音回复」选项已区分命名', async () => {
    assert.ok(client.includes('label: "自动语音回复（短文字回复直接发成语音条）"'));
    assert.ok(client.includes('extrasSwitch("voiceDialog", "autoReply", "语音消息触发的回复自动回语音"'));
    assert.ok(!client.includes('extrasSwitch("voiceDialog", "autoReply", "自动语音回复"'), '旧重复标签应改名');
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
    for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
    process.exitCode = 1;
}
