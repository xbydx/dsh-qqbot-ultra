// v0.35.0 测试：统一模型库「删除」自动补齐的当前使用中模型无效的问题修复
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.35.0 统一模型库删除修复测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');

function loadRegistryFns() {
    const start = client.indexOf('const MODEL_REGISTRY_CATEGORIES = [');
    const end = client.indexOf('function modelRegistryChoices', start);
    assert.ok(start > 0 && end > start);
    const src = client.slice(start, end) + '\nreturn { normalizeModelRegistryDraft, seedModelRegistry };';
    return new Function(`${src}`)();
}

await test('1. 版本三处一致为 0.35.0', async () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.56.1');
    assert.equal(PLUGIN_VERSION, '0.56.1');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.56.1"'));
});

await test('2. 复现截图场景：删除「当前视觉模型 / 当前表情包管理模型」后不再自动补回', async () => {
    const { seedModelRegistry } = loadRegistryFns();
    const form = {
        provider: 'feiyu', model: 'deepseek-v4.1-flash',
        vision: { provider: 'feiyu', model: 'deepseek-v4.1-flash' },
        extras: { sticker: { labelProvider: 'stalin', labelModel: 'deepseek-v4.1-flash' } },
    };
    const seeded = seedModelRegistry(form);
    assert.equal(seeded.vision.length, 2, '初始应自动补出 2 个图片模型');
    // 模拟点「删除」：从列表移除视觉模型，并写入 hidden 标记
    const remain = seeded.vision.filter((x) => x.provider !== 'feiyu');
    assert.equal(remain.length, 1);
    const formAfterDelete = { ...form, modelRegistry: { vision: remain, hidden: ['vision|feiyu/deepseek-v4.1-flash'] } };
    const seeded2 = seedModelRegistry(formAfterDelete);
    assert.equal(seeded2.vision.length, 1, '删除后应只剩表情包管理模型');
    assert.equal(seeded2.vision[0].provider, 'stalin');
    assert.ok(!seeded2.vision.some((x) => x.provider === 'feiyu'), '被删除的当前视觉模型不应自动补回');
    // 再删掉剩下的表情包管理模型 → 图片模型为空
    const formAfterDelete2 = { ...formAfterDelete, modelRegistry: { vision: [], hidden: ['vision|feiyu/deepseek-v4.1-flash', 'vision|stalin/deepseek-v4.1-flash'] } };
    assert.equal(seedModelRegistry(formAfterDelete2).vision.length, 0);
    // 不影响其他分类自动补齐
    const seeded3 = seedModelRegistry(formAfterDelete2);
    assert.equal(seeded3.llm.length, 0, 'v0.35.0 起主对话模型字段已删除，旧配置残留的 provider/model 不再自动补进 llm 分类');
});

await test('3. 手动重新添加同分类同模型时恢复显示（添加会清掉对应 hidden）', async () => {
    const { seedModelRegistry, normalizeModelRegistryDraft } = loadRegistryFns();
    const form = {
        vision: { provider: 'feiyu', model: 'deepseek-v4.1-flash' },
        modelRegistry: { vision: [{ id: 'm1', name: '自己加的', provider: 'feiyu', model: 'deepseek-v4.1-flash' }], hidden: ['vision|feiyu/deepseek-v4.1-flash'] },
    };
    const seeded = seedModelRegistry(form);
    assert.equal(seeded.vision.length, 1, '显式条目优先展示，不受 hidden 影响');
    assert.equal(seeded.vision[0].name, '自己加的');
    assert.ok(Array.isArray(normalizeModelRegistryDraft(form.modelRegistry).hidden));
    assert.deepEqual(normalizeModelRegistryDraft({ hidden: ['a|b/c', 123, 'a|b/c'] }).hidden, ['a|b/c']);
});

await test('4. 删除逻辑写入 hidden 标记、添加逻辑清除标记（静态接线）', async () => {
    assert.ok(client.includes('if (hidden.includes(`${categoryId}|${ref}`)) return;'));
    assert.ok(client.includes('const removed = current.find((item) => item.id === itemId);'));
    assert.ok(client.includes('const key = `${categoryId}|${removed.provider}/${removed.model}`;'));
    assert.ok(client.includes('next.hidden = hidden;'));
    assert.ok(client.includes("next.hidden = (Array.isArray(next.hidden) ? next.hidden : []).filter((key) => key !== `${categoryId}|${provider}/${model}`);"));
    assert.ok(client.includes('if (key === "hidden") {'));
    assert.ok(client.includes('点「删除」会隐藏该模型且不再自动补回（不会改动正在使用的配置）'));
});

await test('5. 后端校验与归一化允许 hidden，且仍拒绝未知分类/非法 hidden', async () => {
    const mod = await import('./lib/shared/model-registry.js');
    const sample = {
        llm: [{ id: 'a', name: '主', provider: 'deepseek', model: 'deepseek-chat' }],
        vision: [],
        hidden: ['vision|feiyu/deepseek-v4.1-flash', 'vision|feiyu/deepseek-v4.1-flash', '  '],
    };
    const clean = mod.validateModelRegistry(sample);
    assert.deepEqual(clean.hidden, ['vision|feiyu/deepseek-v4.1-flash']);
    assert.deepEqual(mod.normalizeModelRegistry(sample).hidden, ['vision|feiyu/deepseek-v4.1-flash']);
    assert.throws(() => mod.validateModelRegistry({ hidden: 'x' }), /hidden 必须是数组/);
    assert.throws(() => mod.validateModelRegistry({ hidden: [123] }), /hidden\[0\]/);
    assert.throws(() => mod.validateModelRegistry({ bad: [] }), /不支持的模型分类/);
    // 配置保存白名单校验接受 hidden
    const { validateEditableConfigPatch } = await import('./lib/runtime/config-routes.js');
    const validated = validateEditableConfigPatch({ modelRegistry: sample });
    assert.deepEqual(validated.modelRegistry.hidden, ['vision|feiyu/deepseek-v4.1-flash']);
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) { for (const f of failures) console.error(f.err); process.exit(1); }
