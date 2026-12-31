// v0.35.0 测试：「模型与提示词」底部插件提示词只读展示，随设置实时重算
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.35.0 插件提示词只读展示测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const inbound = readFileSync(new URL('./lib/transport/inbound.js', import.meta.url), 'utf8');
const { RULES_TEXT } = await import('./lib/prompt/rules.js');
const { turnMetaText } = await import('./lib/prompt/turn-meta.js');

function loadPreviewBuilder() {
    const m = client.match(/\/\/ #region prompt-preview([\s\S]*?)\/\/ #endregion prompt-preview/);
    assert.ok(m, '缺少 prompt-preview 区块');
    const src = m[0].replace(/\/\/ #region prompt-preview/, '').replace(/\/\/ #endregion prompt-preview/, '');
    return new Function(`${src}\nreturn buildPluginPromptPreview;`)();
}
const build = loadPreviewBuilder();

await test('1. 版本三处一致为 0.35.0', async () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.51.0');
    assert.equal(PLUGIN_VERSION, '0.51.0');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.51.0"'));
});

await test('2. 「模型与提示词」最底部是「插件提示词（只读展示）」子块', async () => {
    const modelTheme = client.slice(client.indexOf('const modelTheme = theme("model"'), client.indexOf('const mediaTheme = theme("media"'));
    const idxHint = modelTheme.indexOf('subblock("补充提示词（群聊、私聊）"');
    const idxPreview = modelTheme.indexOf('subblock("插件提示词（只读展示）"');
    const idxMedia = client.indexOf('const mediaTheme = theme("media"');
    assert.ok(idxHint > 0 && idxPreview > idxHint, '插件提示词必须位于补充提示词之后');
    assert.ok(modelTheme.indexOf('PluginPromptPreview') > idxPreview && idxPreview < idxMedia);
    // 插件提示词是 modelTheme 的最后一个子块（其后只有 PluginPromptPreview 与闭合）
    assert.ok(modelTheme.slice(idxPreview).includes('config: form'));
    assert.ok(client.includes('每调整一个设置项后会自动重新计算并刷新这一栏'));
    assert.ok(client.includes('"data-readonly": "true"'));
    assert.ok(client.includes('<pre') === false && client.includes('"pre", { className: "imqb-prompttext", "aria-readonly": "true", tabIndex: 0, title: "只读预览，可上下滚动查看完整内容", "aria-label": `${item.title} 提示词预览` }') && client.includes('预览框可上下滚动查看完整内容'));
});

await test('3. 只读展示：预览组件内没有任何输入/按钮/可编辑控件', async () => {
    const comp = client.slice(client.indexOf('function PluginPromptPreview({ config })'), client.indexOf('/** v0.17.0：设置页最下方「诊断与修复」主题'));
    assert.ok(comp.includes('buildPluginPromptPreview(config)'));
    assert.ok(!/react\.createElement\)\("(input|textarea|select|button)"/.test(comp), '预览组件不得渲染可编辑控件');
    assert.ok(!comp.includes('contentEditable'));
    assert.ok(!comp.includes('onChange'));
    assert.ok(client.includes('.imqb-prompttext { margin: 0; padding: 8px 10px; max-height: 280px;'));
});

await test('4. 实时计算：提示词随每个设置项增删与参数变化更新', async () => {
    const base = build({ groupPrompt: '', directPrompt: '', extras: {} });
    const ids = (list) => list.map((x) => x.id);
    assert.deepEqual(ids(base), ['rules', 'turn-meta', 'background', 'groupReport', 'knowledgeOrganize', 'mediaInsight', 'aiJobs', 'briefing', 'stickerLabel', 'repair']);
    // 填写群/私聊补充提示词后立刻出现
    const withCustom = build({ groupPrompt: '只聊技术话题', directPrompt: '私聊用敬语', extras: {} });
    assert.ok(ids(withCustom).includes('groupPrompt') && ids(withCustom).includes('directPrompt'));
    assert.equal(withCustom.find((x) => x.id === 'groupPrompt').text, '只聊技术话题');
    // 关闭默认开启的功能后对应任务提示词消失
    const off = build({ extras: { groupReport: { enabled: false }, knowledge: { enabled: false }, mediaInsight: { enabled: false }, aiJobs: { enabled: false }, briefing: { enabled: false }, sticker: { enabled: false, autoLabel: false }, repair: { enabled: false } } });
    assert.deepEqual(ids(off), ['rules', 'turn-meta', 'background']);
    // 打开可选功能后出现对应提示词且带参数
    const on = build({ extras: {
        persona: { enabled: true, defaultName: '老板', defaultTone: '简洁', groups: 'g1=群友|活泼', users: '' },
        groupSummary: { enabled: true, maxMessages: 88, inject: true },
        translate: { enabled: true, mode: 'bilingual', targetLang: 'en', autoInbound: true, glossary: 'API=接口' },
        voiceDialog: { enabled: true, maxChars: 150, autoReply: false },
        heartbeat: { enabled: true }
    } });
    const map = Object.fromEntries(on.map((x) => [x.id, x]));
    assert.ok(ids(on).includes('groupReport'), '未关闭时默认展示 groupReport');
    assert.ok(map.persona.text.includes('默认称呼：老板') && map.persona.text.includes('群设定：g1=群友|活泼'));
    assert.ok(map.groupSummary.note.includes('最多保留 88 条消息'));
    assert.ok(map['translate-inbound'].text.includes('[自动翻译→English] {自动翻译后的内容}'));
    assert.ok(map['translate-inbound'].text.includes('请用English与用户原语言各回复一遍'));
    assert.ok(map['translate-task'].text.includes('术语表（必须遵守）：\nAPI=接口'));
    assert.ok(map.voiceDialog.text.includes('尽量不超过 150 字'));
    assert.ok(map.voiceDialog.note.includes('自动语音回复：关闭'));
    assert.ok(map.heartbeat.text.includes('不想说话时只输出 SILENT'));
    // 改 maxChars 后预览文本同步变化
    const v2 = build({ extras: { voiceDialog: { enabled: true, maxChars: 60, autoReply: true } } });
    assert.ok(v2.find((x) => x.id === 'voiceDialog').text.includes('尽量不超过 60 字'));
});

await test('5. 预览文本与运行时实际注入文案一致', async () => {
    const base = build({ extras: {} });
    assert.equal(base.find((x) => x.id === 'rules').text, RULES_TEXT);
    const sampleMeta = turnMetaText({ scope: 'group', sceneName: '示例', peerId: 'G1', senderName: '甲', senderId: 'U1', mentioned: true, at: Date.now(), now: Date.now(), unread: 1 });
    assert.ok(sampleMeta.includes('以上「当前场景」由 QQ 插件根据本轮真实消息生成，是判断当前聊天场景的唯一依据'));
    const meta = base.find((x) => x.id === 'turn-meta').text;
    assert.ok(meta.includes('以上「当前场景」由 QQ 插件根据本轮真实消息生成，是判断当前聊天场景的唯一依据'));
    assert.ok(meta.includes('回复方式：普通正文回复会自动 @ 并引用触发你的那条消息'));
    assert.ok(inbound.includes('请用自然口语化的短句直接回答，尽量不超过 ${maxChars} 字，方便后续语音播报'));
    const vd = build({ extras: { voiceDialog: { enabled: true, maxChars: 120, autoReply: true } } }).find((x) => x.id === 'voiceDialog');
    assert.ok(vd.text.includes('请用自然口语化的短句直接回答，尽量不超过 120 字，方便后续语音播报'));
    const tr = client.match(/你是专业翻译。请把下面的内容翻译成\$\{[^}]+\}[^`]+`/);
    assert.ok(tr, 'client 内翻译任务提示词模板应存在');
    const gr = readFileSync(new URL('./lib/extras/group-report/index.js', import.meta.url), 'utf8');
    assert.ok(gr.includes('你是群聊纪要助手。下面是 QQ 群聊记录'));
    assert.ok(base.find((x) => x.id === 'groupReport').text.startsWith('你是群聊纪要助手。下面是 QQ 群聊记录'));
    const st = readFileSync(new URL('./lib/extras/sticker/index.js', import.meta.url), 'utf8');
    assert.ok(st.includes('你是一个 QQ 表情包整理助手。'));
    assert.ok(base.find((x) => x.id === 'stickerLabel').text.startsWith('你是一个 QQ 表情包整理助手。'));
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
    for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
    process.exitCode = 1;
}
