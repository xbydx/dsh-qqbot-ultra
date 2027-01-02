// v0.57.0 测试：插件只调用用户已有 provider；透传并实时同步 reasoningEffort；不改写宿主模型/provider 配置
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
  catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.stack ?? err}`); }
}

const { ModelResolver } = await import('./lib/model/model-resolver.js');
const { SessionManager } = await import('./lib/session/session-manager.js');
const { SettingsReader } = await import('./lib/model/settings-reader.js');
const vision = await import('./lib/media/vision-tool.js');
const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');

console.log('\n== v0.57.0 模型同步与宿主隔离测试 ==');

function makeResolver({ selection, providers = [], settingsRoute, settingsModels = [], settingsProviders = [] } = {}) {
  const services = new Map();
  if (selection !== undefined) services.set('agentDefaultModel', { currentSelection: () => selection });
  services.set('llm', {
    listProviders: () => providers,
    listModels: async (id) => [{ id: `${id}-m1`, name: `${id} M1` }, { id: `${id}-m2`, name: `${id} M2` }],
  });
  const ctx = { get: (name) => services.get(name) };
  const r = new ModelResolver(ctx, {}, { info() {}, warn() {}, debug() {} });
  r.prefs.prefsPath = join(tmpdir(), `imqb-test-prefs-${process.pid}.json`);
  r.settings = {
    readDefaultRoute: () => settingsRoute,
    readModels: () => settingsModels,
    readProviders: () => settingsProviders,
  };
  return r;
}

await test('1. 版本 0.57.0 三处一致', async () => {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, '0.57.0');
  assert.equal(PLUGIN_VERSION, '0.57.0');
  const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  assert.ok(client.includes('const PLUGIN_VERSION = "0.57.0";'));
});

await test('2. resolveDefault 优先宿主 agentDefaultModel，并原样透传 reasoningEffort', async () => {
  const r = makeResolver({
    selection: { provider: 'sta1n', model: 'deepseek-v4.1-flash', reasoningEffort: 'high' },
    settingsRoute: { provider: 'legacy', model: 'old-model', reasoningEffort: 'low' },
  });
  assert.deepEqual(r.resolveDefault(), { provider: 'sta1n', model: 'deepseek-v4.1-flash', reasoningEffort: 'high' });
  assert.deepEqual(r.getEffectiveRoute('qqbot:app:c2c:u1'), { provider: 'sta1n', model: 'deepseek-v4.1-flash', reasoningEffort: 'high' });
});

await test('3. 宿主无推理等级时不伪造；宿主不可用才回退只读 settings.yaml（保留其 reasoningEffort）', async () => {
  const noEffort = makeResolver({ selection: { provider: 'sta1n', model: 'deepseek-v4.1-flash' }, settingsRoute: { provider: 'legacy', model: 'old' } });
  assert.deepEqual(noEffort.resolveDefault(), { provider: 'sta1n', model: 'deepseek-v4.1-flash' });
  const fallback = makeResolver({ settingsRoute: { provider: 'legacy', model: 'old-model', reasoningEffort: 'medium' } });
  assert.deepEqual(fallback.resolveDefault(), { provider: 'legacy', model: 'old-model', reasoningEffort: 'medium' });
  const builtin = makeResolver({});
  assert.deepEqual(builtin.resolveDefault(), { provider: 'deepseek-official', model: 'deepseek-v4-flash' });
});

await test('4. per-peer 覆盖：同路由继承宿主 reasoningEffort，不同路由保持原样', async () => {
  const r = makeResolver({ selection: { provider: 'sta1n', model: 'deepseek-v4.1-flash', reasoningEffort: 'xhigh' } });
  r.prefs.overrides.set('same', { provider: 'sta1n', model: 'deepseek-v4.1-flash' });
  assert.deepEqual(r.getEffectiveRoute('same'), { provider: 'sta1n', model: 'deepseek-v4.1-flash', reasoningEffort: 'xhigh' });
  r.prefs.overrides.set('other', { provider: 'a', model: 'deepseek-v4-pro' });
  assert.deepEqual(r.getEffectiveRoute('other'), { provider: 'a', model: 'deepseek-v4-pro' });
  r.prefs.overrides.set('explicit', { provider: 'a', model: 'deepseek-v4-pro', reasoningEffort: 'low' });
  assert.deepEqual(r.getEffectiveRoute('explicit'), { provider: 'a', model: 'deepseek-v4-pro', reasoningEffort: 'low' });
  assert.deepEqual(r.getResumeRoute('same'), { provider: 'sta1n', model: 'deepseek-v4.1-flash', reasoningEffort: 'xhigh' });
});

await test('5. 供应商列表按 id 去重，不重复生成一模一样的提供商分组', async () => {
  const providers = [
    { id: 'sta1n', name: 'sta1n' },
    { id: 'a', name: 'a' },
    { id: 'sta1n', name: 'sta1n' },
    { id: 'feiyu', name: 'feiyu' },
    { id: 'a', name: 'a' },
  ];
  const r = makeResolver({ providers });
  assert.deepEqual(r.listProviders(), ['sta1n', 'a', 'feiyu']);
  const models = await r.listModels();
  assert.equal(models.length, 6, '每个 provider 的模型只列一次');
  assert.equal(new Set(models.map((m) => m.provider)).size, 3);
});

await test('6. syncAgentModel 通过 agent.model.select 同步 provider/model/reasoningEffort，相同选择不写', async () => {
  const resolver = makeResolver({ selection: { provider: 'sta1n', model: 'deepseek-v4.1-flash', reasoningEffort: 'high' } });
  let current = { provider: 'feiyu', model: 'deepseek-v4.1-flash', reasoningEffort: 'low' };
  const calls = [];
  const record = {
    sessionKey: 'qqbot:app:c2c:u1',
    agent: { model: { current: () => ({ ...current }), select: (sel) => { calls.push(sel); current = { ...sel }; } } },
  };
  const self = { modelResolver: resolver, logger: { info() {}, warn() {} } };
  assert.equal(SessionManager.prototype.syncAgentModel.call(self, record), true);
  assert.deepEqual(calls, [{ provider: 'sta1n', model: 'deepseek-v4.1-flash', reasoningEffort: 'high' }], '必须带上 reasoningEffort');
  assert.equal(SessionManager.prototype.syncAgentModel.call(self, record), false, '已一致时不重复写入');
  assert.equal(calls.length, 1);
  // 用户只改推理等级也要同步
  resolver.prefs.overrides.clear?.();
  resolver.resolveDefault = () => ({ provider: 'sta1n', model: 'deepseek-v4.1-flash', reasoningEffort: 'medium' });
  assert.equal(SessionManager.prototype.syncAgentModel.call(self, record), true);
  assert.equal(calls.at(-1).reasoningEffort, 'medium');
});

await test('7. 入站每轮在 followup/steer 前调用 syncAgentModel；openSession 恢复会话后也立即同步', async () => {
  const inbound = readFileSync(new URL('./lib/transport/inbound.js', import.meta.url), 'utf8');
  const syncIdx = inbound.indexOf('manager.syncAgentModel?.(record)');
  const followIdx = inbound.indexOf('record.agent.followup(message)');
  const steerIdx = inbound.indexOf('record.agent.steer(message)');
  assert.ok(syncIdx > 0, 'inbound.js 缺少 syncAgentModel 调用');
  assert.ok(syncIdx < followIdx && syncIdx < steerIdx, 'syncAgentModel 必须在 followup/steer 之前');
  const sm = readFileSync(new URL('./lib/session/session-manager.js', import.meta.url), 'utf8');
  const openIdx = sm.indexOf('async openSession(');
  const attachIdx = sm.indexOf('this.attachPrompt(agent, record);', openIdx);
  const syncOpenIdx = sm.indexOf('this.syncAgentModel(record);', openIdx);
  assert.ok(syncOpenIdx > openIdx && syncOpenIdx < attachIdx, 'openSession 中应在返回前同步模型选择');
});

await test('8. 插件代码不注册/不创建宿主 provider；视觉模态检查不再写宿主 settings.yaml', async () => {
  const files = [
    'lib/model/model-resolver.js', 'lib/model/settings-reader.js', 'lib/runtime/model-options.js',
    'lib/runtime/config-routes.js', 'lib/session/session-manager.js', 'lib/transport/inbound.js',
    'lib/setup/persist.js', 'lib/media/vision-tool.js', 'lib/host/sticker-rpc.js', 'lib/extras/core.js',
  ];
  for (const f of files) {
    const src = readFileSync(new URL(`./${f}`, import.meta.url), 'utf8');
    for (const forbidden of ['registerProvider', 'addProvider', 'providers.set(', 'llm-pi-ai.providers']) {
      assert.ok(!src.includes(forbidden), `${f} 不应出现 ${forbidden}`);
    }
  }
  const vt = readFileSync(new URL('./lib/media/vision-tool.js', import.meta.url), 'utf8');
  assert.ok(!vt.includes('writeFileSync') && !vt.includes('renameSync'), 'vision-tool 不应写文件');
  // no-op 且不改任何 settings.yaml
  const dir = mkdtempSync(join(tmpdir(), 'imqb-vision-'));
  const oldHome = process.env.DSH_HOME;
  try {
    const p = join(dir, 'settings.yaml');
    const original = 'llm-pi-ai:\n  providers:\n    sta1n:\n      models:\n        - id: m\n';
    writeFileSync(p, original, 'utf8');
    process.env.DSH_HOME = dir;
    vision.ensureVisionInputModal({ enabled: true, provider: 'sta1n', model: 'm' }, { info() {}, warn() {}, debug() {} });
    assert.equal(readFileSync(p, 'utf8'), original, 'settings.yaml 不应被改写');
    const rpc = readFileSync(new URL('./lib/host/sticker-rpc.js', import.meta.url), 'utf8');
    assert.ok(rpc.includes('async function ensureLabelModelInput(_cfg) { /* no-op */ }'));
  } finally {
    if (oldHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = oldHome;
    rmSync(dir, { recursive: true, force: true });
  }
});

await test('9. 配置保存只改插件自己的 modelRegistry，不复制宿主 llm-pi-ai providers', async () => {
  const persist = readFileSync(new URL('./lib/setup/persist.js', import.meta.url), 'utf8');
  assert.ok(persist.includes('updateProfileConfig'));
  assert.ok(!persist.includes('registerProvider') && !persist.includes('llm-pi-ai.providers'));
  const src = readFileSync(new URL('./lib/model/model-resolver.js', import.meta.url), 'utf8');
  assert.ok(!src.includes('setProvider') && !src.includes('registerProvider'));
});

console.log(`\n结果：${passed} 通过，${failures.length} 失败`);
if (failures.length > 0) {
  for (const f of failures) console.error(`FAIL: ${f.name}\n${f.err?.stack ?? f.err}`);
  process.exit(1);
}
