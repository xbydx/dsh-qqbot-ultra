// v0.35.0 测试：提问与审批独立主题 + 模型与提示词统一模型库（分类、＋添加/列表/删除、配置校验、所有模型选择器接入）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.35.0 提问与审批独立 + 统一模型库测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const configJs = readFileSync(new URL('./lib/config.js', import.meta.url), 'utf8');
const routesJs = readFileSync(new URL('./lib/runtime/config-routes.js', import.meta.url), 'utf8');

await test('1. 版本三处一致为 0.35.0', async () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.52.0');
    assert.equal(PLUGIN_VERSION, '0.52.0');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.52.0"'));
});

await test('2. 提问与审批已独立成单独主题卡片，不再塞在聊天与回复里', async () => {
    assert.ok(client.includes('const interactTheme = theme("interact", "提问与审批"'));
    assert.ok(client.includes('activeTheme === "media" ? mediaTheme : activeTheme === "interact" ? interactTheme : activeTheme === "voice" ? voiceTheme'));
    assert.ok(client.includes('QQ_THEME_IDS = ["access", "appearance", "users", "chat", "model", "media", "interact", "voice"'));
    const chat = client.slice(client.indexOf('const chatTheme = theme("chat"'), client.indexOf('const interactTheme = theme("interact"'));
    assert.ok(!chat.includes('提问与审批'), '聊天与回复主题不应再包含提问与审批块');
    assert.ok(client.includes('features("提问方式", ['));
    assert.ok(client.includes('Agent 主动提问时，问题同时出现在 QQ 与桌面端'));
});

await test('3. 统一模型库后端：分类齐全、校验严格、配置白名单与快照支持', async () => {
    const mod = await import('./lib/shared/model-registry.js');
    assert.deepEqual(mod.MODEL_REGISTRY_CATEGORY_IDS, ['llm', 'video', 'vision', 'moderation', 'voice', 'videoGen']);
    const labels = mod.MODEL_REGISTRY_CATEGORIES.map((c) => c.label);
    for (const label of ['大语言模型', '视频模型', '图片模型', '审核模型', '语音模型', '视频生成模型']) assert.ok(labels.includes(label), `缺少分类 ${label}`);
    const sample = {
        llm: [{ id: 'a', name: '主对话', provider: 'deepseek', model: 'deepseek-chat' }],
        vision: [{ id: 'b', name: '', provider: 'pi-ai', model: 'qwen-vl-max' }],
        video: [], moderation: [], voice: [{ id: 'v', name: '语音识别', provider: 'openai', model: 'whisper-1' }], videoGen: [{ provider: 'vid', model: 'gen-1' }]
    };
    const clean = mod.validateModelRegistry(sample);
    assert.equal(clean.llm[0].name, '主对话');
    assert.equal(clean.vision[0].name, 'pi-ai/qwen-vl-max');
    assert.equal(clean.videoGen[0].id, 'model_videoGen_1');
    assert.deepEqual(mod.modelRegistryRefs(clean, 'llm'), ['deepseek/deepseek-chat']);
    assert.throws(() => mod.validateModelRegistry({ unknown: [] }), /不支持的模型分类/);
    assert.throws(() => mod.validateModelRegistry({ llm: [{ provider: 'a', model: '' }] }), /必须填写 provider 与 model/);
    assert.throws(() => mod.validateModelRegistry({ llm: [{ provider: 'a', model: 'b' }, { provider: 'a', model: 'b' }] }), /重复/);
    assert.ok(configJs.includes('modelRegistry: Schema.any()'));
    assert.ok(routesJs.includes("'modelRegistry'"));
    assert.ok(routesJs.includes('modelRegistry: (v) => validateModelRegistry(v)'));
    const { validateEditableConfigPatch } = await import('./lib/runtime/config-routes.js');
    const validated = validateEditableConfigPatch({ modelRegistry: sample });
    assert.equal(validated.modelRegistry.llm[0].provider, 'deepseek');
    assert.equal(validated.modelRegistry.vision.length, 1);
    assert.throws(() => validateEditableConfigPatch({ modelRegistry: { bad: [] } }), /不支持的模型分类/);
});

await test('4. 统一模型库面板：分类居左、＋居右、下方模型列表（含添加/删除）', async () => {
    assert.ok(client.includes('function ModelRegistryPanel({') && client.includes('visionEnabled, onVisionEnabledChange,'));
    assert.ok(client.includes('className: "imqb-modelcat"'));
    assert.ok(client.includes('className: "imqb-modelcat-head"'));
    assert.ok(client.includes('className: "imqb-modelcat-heading"'));
    assert.ok(client.includes('className: "imqb-modelcat-add"'));
    assert.ok(client.includes('className: "imqb-modelcat-list"'));
    assert.ok(client.includes('className: "imqb-modelcat-item"'));
    assert.ok(client.includes('const submitAdd = (categoryId) => {'));
    assert.ok(client.includes('const removeItem = (categoryId, itemId) => {'));
    assert.ok(client.includes('onChange(next);'));
    // CSS：分类头部左右分布（标题左、加号右），列表纵向排列
    assert.ok(client.includes('.imqb-modelcat-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }'));
    assert.ok(client.includes('.imqb-modelcat-list { display: flex; flex-direction: column; gap: 6px; }'));
    assert.ok(client.includes('.imqb-modelcat-add { flex: none; min-width: 32px;'));
    // 添加表单校验「提供方/模型」与重复检查
    assert.ok(client.includes('setDraftError("模型引用请写成「提供方/模型」，例如 deepseek/deepseek-chat");'));
    assert.ok(client.includes('setDraftError("该模型已在当前分类中，无需重复添加");'));
    // 六类均渲染
    for (const label of ['大语言模型', '视频模型', '图片模型', '审核模型', '语音模型', '视频生成模型']) assert.ok(client.includes(`label: "${label}"`), `面板缺少分类 ${label}`);
});

await test('5. 模型库接入配置保存，且设置页其他功能的模型选择器都从统一模型库取候选', async () => {
    assert.ok(client.includes('"modelRegistry",'));
    assert.ok(client.includes('if (form.modelRegistry !== void 0) normalized.modelRegistry = normalizeModelRegistryDraft(form.modelRegistry);'));
    assert.ok(client.includes('const llmModelChoices = modelRegistryChoices(modelRegistry, "llm");'));
    assert.ok(client.includes('const visionRegistryChoices = modelRegistryChoices(modelRegistry, "vision");'));
    // 统一模型库面板位于「模型与提示词」主题最上方（v0.35.0 起主对话「大语言模型」字段已彻底删除）
    const modelTheme = client.slice(client.indexOf('const modelTheme = theme("model"'), client.indexOf('const mediaTheme = theme("media"'));
    const panelAt = modelTheme.indexOf('subblock("统一模型库（所有模型在此统一管理）"');
    assert.ok(panelAt >= 0, '统一模型库面板应在模型主题里');
    assert.ok(!modelTheme.includes('id: "imqq-model"'), '主对话大语言模型字段已删除');
    // v0.35.0：视觉/表情包/修复/定时/翻译模型全部收拢到统一模型库分支下方
    assert.ok(client.includes('options: llmModelChoices || [],'));
    assert.ok(client.includes('const visionRegistryChoices = modelRegistryChoices(modelRegistry, "vision");'));
    assert.ok(client.includes('label: "视觉模型",') && client.includes('label: "表情包管理模型",'));
    assert.ok(client.includes('label: "启用视觉理解",') && client.includes('category.id === "vision"'));
    assert.ok(client.includes('label: "修复模型（可选）",') && client.includes('id: "imqq-repair-model"'));
    assert.ok(client.includes('id: "imqq-aiJobs-model"') && client.includes('options: llmModelChoices || [],'));
    assert.ok(client.includes('id: "imqq-translate-model"') && client.includes('options: llmModelChoices || [],'));
    assert.ok(!client.includes('modelChoices: llmModelChoices,'), '修复面板不应再单独传模型候选');
    // 不能再用宿主目录候选作为这些选择器的 options
    const afterRepair = client.slice(client.indexOf('function RepairPanel'), client.indexOf('const modelTheme = theme("model"'));
    assert.ok(!afterRepair.includes('options: modelChoices,'), '设置页模型选择器不能再直接使用宿主目录候选');
    assert.ok(!afterRepair.includes('options: visionChoices,'), '设置页视觉类选择器不能再直接使用宿主目录候选');
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
    for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
    process.exitCode = 1;
}
