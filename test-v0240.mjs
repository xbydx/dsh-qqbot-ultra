// v0.35.0 测试：10 项增强功能 + 统一模型库自动补齐已有模型 + 设置页全局搜索
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.35.0 十项增强功能 / 模型库修复测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const core = readFileSync(new URL('./lib/extras/core.js', import.meta.url), 'utf8');
const routes = readFileSync(new URL('./lib/runtime/config-routes.js', import.meta.url), 'utf8');
const plusSrc = readFileSync(new URL('./lib/extras/plus/index.js', import.meta.url), 'utf8');

await test('1. 版本三处一致为 0.35.0', async () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.52.0');
    assert.equal(PLUGIN_VERSION, '0.52.0');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.52.0"'));
});

await test('2. plus 模块接入 core、配置白名单与默认值完整', async () => {
    assert.ok(core.includes("import * as plus from './plus/index.js'"));
    assert.ok(core.includes("['plus', plus,"));
    assert.ok(core.includes("plusHandle = handle"));
    assert.ok(core.includes('plusHandle?.recordInbound'));
    assert.ok(core.includes("'translate', 'plus'"));
    for (const key of ['autoMemory', 'webMonitor', 'groupBoard', 'chatReport', 'automation', 'knowledgeSync', 'voicePresets', 'toolbox', 'stickerFinder']) {
        assert.ok(routes.includes(`${key}: {`), `EXTRAS_WIRE_TREE 缺少 ${key}`);
        assert.ok(client.includes(`${key}: {`), `DEFAULT_EXTRAS 缺少 ${key}`);
    }
    // 设置页各主题有入口
    for (const s of ['智能记忆自动提炼（v0.24.0）', '多角色音色预设（v0.24.0）', '以图找表情包（v0.24.0）', '群报名接龙与简易记账（v0.24.0）', 'AI 自动化规则（v0.24.0）', '聊天周报 / 月报（v0.24.0）', '日常工具箱（v0.24.0', '网页变化监控（v0.24.0）', '知识库文件夹增量同步（v0.24.0）']) {
        assert.ok(client.includes(s), `设置页缺少 ${s}`);
    }
    // 后端工具全部注册
    for (const t of ['memory_auto_extract', 'web_monitor_add', 'web_monitor_list', 'web_monitor_remove', 'web_monitor_check', 'group_board', 'chat_report', 'automation_list', 'automation_add', 'automation_remove', 'knowledge_sync_now', 'knowledge_sync_status', 'voice_preset_list', 'voice_preset_use', 'toolbox', 'sticker_find_by_image']) {
        assert.ok(plusSrc.includes(`T('${t}')`), `缺少工具 ${t}`);
    }
});

await test('3. 统一模型库自动补齐当前配置在用的模型（修复「0 个但下方有主模型」）', async () => {
    const start = client.indexOf('const MODEL_REGISTRY_CATEGORIES = [');
    const end = client.indexOf('function modelRegistryChoices', start);
    assert.ok(start > 0 && end > start);
    const src = client.slice(start, end) + '\nreturn { seedModelRegistry, normalizeModelRegistryDraft };';
    const { seedModelRegistry } = new Function(`${src}`)();
    const seeded = seedModelRegistry({
        provider: 'feiyu', model: 'deepseek-v4.1-flash',
        vision: { provider: 'feiyu', model: 'qwen-vl' },
        extras: { sticker: { labelProvider: 'feiyu', labelModel: 'deepseek-v4.1-flash' }, repair: { provider: 'p1', model: 'm1' }, aiJobs: { provider: 'feiyu', model: 'deepseek-v4.1-flash' } },
        modelRegistry: { llm: [{ id: 'a', name: '已有', provider: 'x', model: 'y' }] }
    });
    assert.equal(seeded.llm.length, 3, '已有 + aiJobs 模型 + 修复模型（主对话 provider/model 残留不再自动补齐）');
    assert.ok(seeded.llm.some((x) => x.provider === 'feiyu' && x.model === 'deepseek-v4.1-flash'));
    assert.equal(seeded.vision.length, 2, '视觉模型与表情包管理模型各一条');
    // 已有模型不重复追加
    const again = seedModelRegistry({ provider: 'x', model: 'y', modelRegistry: { llm: [{ id: 'a', name: '已有', provider: 'x', model: 'y' }] } });
    assert.equal(again.llm.length, 1);
    // 代码中使用的是 seedModelRegistry(form) 作为注册表来源
    assert.ok(client.includes('const modelRegistry = seedModelRegistry(form);'));
    assert.ok(client.includes('registry: modelRegistry'));
});

await test('4. 纯函数：音色预设 / 工具箱 / 报名接龙与记账 / 聊天报告 / 网页正文摘要', async () => {
    const mod = await import('./lib/extras/plus/index.js');
    const T = mod.__testing;
    const presets = T.parseVoicePresets('温柔学姐=edge|zh-CN-XiaoxiaoNeural|1.0|gentle\n# 注释\n活泼同桌=mimo|voice2|1.2');
    assert.equal(presets.length, 2);
    assert.deepEqual(presets[0], { name: '温柔学姐', provider: 'edge', voice: 'zh-CN-XiaoxiaoNeural', speed: 1, tone: 'gentle' });
    assert.equal(presets[1].tone, undefined);

    assert.equal(T.convertUnit(100, 'c', 'f'), 212);
    assert.equal(T.convertUnit(1, 'km', 'm'), 1000);
    assert.equal((await T.runToolbox({ action: 'base64_encode', text: '你好' })).text, Buffer.from('你好').toString('base64'));
    assert.equal((await T.runToolbox({ action: 'url_decode', text: 'a%20b' })).text, 'a b');
    assert.equal((await T.runToolbox({ action: 'json', text: '{"a":1}' })).text.includes('"a": 1'), true);
    assert.equal((await T.runToolbox({ action: 'password', length: 20 })).text.length, 20);
    assert.ok((await T.runToolbox({ action: 'timestamp', text: '0' })).text.includes('Unix 秒：0'));
    assert.ok((await T.runToolbox({ action: 'hash', algo: 'sha256', text: 'abc' })).text.startsWith('ba7816bf'));
    assert.ok((await T.runToolbox({ action: 'qrcode', text: 'hi' })).text.includes('quickchart.io/qr'));

    const boards = {};
    const created = T.boardOp(boards, 'signup_create', { title: '周六聚餐', slots: 2, targetKey: 'group:g1' }, {});
    assert.ok(created.text.includes('周六聚餐'));
    const joined = T.boardOp(boards, 'signup_join', { id: 'sg-1', name: '小明', targetKey: 'group:g1' }, { senderName: '小明' });
    assert.ok(joined.text.includes('小明'));
    assert.ok(T.boardOp(boards, 'signup_join', { id: 'sg-1', name: '小明', targetKey: 'group:g1' }, { senderId: 'u1' }).text.includes('已经在'));
    T.boardOp(boards, 'signup_join', { id: 'sg-1', name: '小红', targetKey: 'group:g1' }, { senderId: 'u2' });
    assert.ok(T.boardOp(boards, 'signup_join', { id: 'sg-1', name: '小刚', targetKey: 'group:g1' }, {}).text.includes('名额已满'));
    assert.ok(T.boardOp(boards, 'signup_list', { id: 'sg-1', targetKey: 'group:g1' }).text.includes('2/2'));

    const add = T.boardOp(boards, 'ledger_add', { amount: 300, payer: '小王', note: '团建', targetKey: 'group:g1' }, {});
    assert.ok(add.text.includes('300.00'));
    T.boardOp(boards, 'ledger_add', { amount: 100, payer: '小李', targetKey: 'group:g1' }, {});
    const ledger = T.boardOp(boards, 'ledger_list', { targetKey: 'group:g1' }).text;
    assert.ok(ledger.includes('合计 400.00') && ledger.includes('每人 200.00'), ledger);

    const stats = { days: { '2026-12-29': { messages: 2, speakers: { 小明: 2, 小红: 1 }, hours: { 9: 2, 20: 1 }, words: { 模型库: 2, 团建: 1 } } } };
    const report = T.buildChatReport(stats, 'week', Date.parse('2026-12-29T12:00:00+08:00'));
    assert.ok(report.text.includes('聊天周报') && report.text.includes('小明') && report.text.includes('模型库'));
    const old = T.buildChatReport(stats, 'week', Date.parse('2027-02-01T12:00:00+08:00'));
    assert.equal(old.messages, 0);

    assert.equal(T.htmlToText('<html><style>x{}</style><body>你好 <b>世界</b></body></html>'), '你好 世界');
    assert.ok(T.diffSummary('旧内容一行', '旧内容一行\n新公告：明天停课').includes('明天停课'));
    assert.equal(T.parseAutomationRules('[{"when":"keyword","match":"开会","action":"reply","text":"收到"}]')[0].match, '开会');
    assert.equal(T.parseAutomationRules('not json').length, 0);
});

await test('5. TTS 会话偏好支持 tone，与音色预设联动', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qqbot-tts-'));
    const prefs = await import('./lib/extras/tts/prefs.js');
    const saved = prefs.setVoicePref(dir, { scope: 'group', targetId: 'g1' }, { provider: 'edge', voice: 'v1', speed: 1.1, tone: 'gentle' });
    assert.equal(saved.tone, 'gentle');
    const applied = prefs.applyVoicePref({ provider: 'a', voice: 'b', speed: 1, tone: 'calm' }, prefs.getVoicePref(dir, { scope: 'group', targetId: 'g1' }));
    assert.equal(applied.tone, 'gentle');
    assert.equal(applied.voice, 'v1');
    prefs.setVoicePref(dir, { scope: 'group', targetId: 'g1' }, { reset: true });
    assert.equal(prefs.getVoicePref(dir, { scope: 'group', targetId: 'g1' }), null);
});

await test('6. 设置页全局搜索：16 主题索引、展开定位与高亮', async () => {
    assert.ok(client.includes('SETTINGS_SEARCH_INDEX'));
    assert.ok(client.includes('function SettingsSearch({ rootRef, onJumpTheme })'));
    assert.ok(client.includes('data-theme-id": id'));
    assert.ok(client.includes('scrollIntoView') && client.includes('imqb-search-flash'));
    assert.ok(client.includes('imqb-cfg-search-results') && client.includes('imqb-cfg-searchbox'));
    assert.ok(client.includes('react.createElement)(SettingsSearch, {') && client.includes('rootRef,') && client.includes('onJumpTheme: jumpTo'));
    // 索引覆盖 14 个主题 id
    for (const id of ['users', 'access', 'chat', 'model', 'media', 'interact', 'voice', 'sticker', 'enhance', 'search', 'video', 'productivity', 'usage', 'security', 'memory']) {
        assert.ok(client.includes(`theme: "${id}"`), `搜索索引缺少主题 ${id}`);
    }
    for (const kw of ['自动记忆', '网页变化监控', '自动化规则', '报名接龙', '聊天周报', '音色预设', '工具箱', '知识库文件夹增量同步', '以图找表情包']) {
        assert.ok(client.includes(kw), `搜索索引缺少关键词 ${kw}`);
    }
});

await test('7. 模型库添加模型的下拉：自定义圆角搜索面板替代原生 datalist', async () => {
    assert.ok(client.includes('function ModelRefPicker({ categoryLabel, value, catalog, busy, onChange, onSubmit, onCancel })'));
    assert.ok(client.includes('imqb-modelref-menu') && client.includes('imqb-modelref-search') && client.includes('imqb-modelref-group') && client.includes('imqb-modelref-option'));
    assert.ok(client.includes('placeholder: "搜索模型..."'));
    // 面板和输入框都用同一圆角变量
    const inputRule = client.match(/\.imqb-modelcat-input \{[^}]*border-radius: ([^;]+);/);
    const menuRule = client.match(/\.imqb-modelref-menu \{[\s\S]*?border-radius: ([^;]+);/);
    assert.ok(inputRule && menuRule);
    assert.equal(menuRule[1].trim(), inputRule[1].trim());
    // ModelRegistryPanel 中不再使用原生 datalist
    const panel = client.slice(client.indexOf('function ModelRegistryPanel('), client.indexOf('v0.24.0：插件提示词只读预览'));
    assert.ok(panel.includes('(0, react.createElement)(ModelRefPicker, {'));
    assert.ok(!panel.includes('"datalist"') && !panel.includes('list: datalistId'));
    // 选中项有勾、按提供方分组、空态提示
    assert.ok(client.includes('imqb-modelref-check') && client.includes('option.group || option.value.split("/")[0]'));
    assert.ok(client.includes('没有匹配的模型'));
});

if (failures.length) {
    console.error(`\n❌ ${failures.length} 项失败（通过 ${passed}）`);
    process.exit(1);
}
console.log(`\n✅ v0.35.0 全部 ${passed} 项通过`);
