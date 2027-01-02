// v0.35.0 测试：设置页分类重组为 12 个「XX与XX」主题，相近功能合并、重复项归位
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.35.0 设置页分类重组测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');

const themes = [
    ['chat', '聊天与回复'],
    ['model', '模型与提示词'],
    ['media', '图片与文件'],
    ['interact', '提问与审批'],
    ['voice', '语音与对话'],
    ['sticker', '表情包与创作'],
    ['enhance', '群聊与增强'],
    ['search', '搜索与阅读'],
    ['files', '文件与知识库'],
    ['video', '视频与音乐'],
    ['productivity', '待办与定时'],
    ['usage', '翻译与用量'],
    ['security', '权限与安全'],
    ['memory', '长期记忆'],
    ['diag', '诊断与维护']
];

await test('1. 版本三处一致为 0.35.0', async () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.57.0');
    assert.equal(PLUGIN_VERSION, '0.57.0');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.57.0"'));
});

await test('2. 主要设置主题全部命名为「XX与XX」且渲染顺序正确', async () => {
    for (const [id, title] of themes) {
        assert.ok(client.includes(`theme("${id}", "${title}"`), `缺少主题 ${id} / ${title}`);
        if (id !== 'memory') assert.ok(/与/.test(title), `${title} 未采用 XX与XX 命名`);
    }
    const expected = 'activeTheme === "chat" ? chatTheme : activeTheme === "model" ? modelTheme : activeTheme === "media" ? mediaTheme : activeTheme === "interact" ? interactTheme : activeTheme === "voice" ? voiceTheme : activeTheme === "sticker" ? stickerTheme : activeTheme === "enhance" ? enhanceTheme : activeTheme === "assistant" ? assistantTheme : activeTheme === "email" ? emailTheme : activeTheme === "search" ? searchTheme : activeTheme === "files" ? filesTheme : activeTheme === "video" ? videoTheme : activeTheme === "productivity" ? productivityTheme : activeTheme === "usage" ? usageTheme : activeTheme === "pluginhub" ? pluginhubTheme : activeTheme === "decoder" ? decoderTheme : activeTheme === "security" ? securityTheme : activeTheme === "memory" ? memoryTheme : activeTheme === "ops" ? opsTheme : activeTheme === "diag" ? diagTheme : activeTheme === "deps" ? depsTheme : activeTheme === "pro" ? proTheme : activeTheme === "life" ? lifeTheme';
    assert.ok(client.includes(expected), '主题渲染顺序不符合新分类');
    assert.ok(client.includes('"imqb-cfg-themes" }, activeThemePanel'));
    assert.ok(client.includes('QQ_THEME_IDS = ["access", "appearance", "users", "chat", "model"'));
});

await test('3. 相近功能合并到同一主题，不再保留旧的重复卡片', async () => {
    const oldVars = ['commandsTheme', 'paperTheme', 'knowledgeTheme', 'creativeTheme', 'languageUsageTheme', 'diagnosticsTheme', 'repairTheme'];
    for (const v of oldVars) assert.ok(!client.includes(v), `旧主题变量 ${v} 仍残留`);
    const oldIds = ['theme("commands"', 'theme("paper"', 'theme("knowledge"', 'theme("creative"', 'theme("languageUsage"', 'theme("diagnostics"', 'theme("repair"'];
    for (const t of oldIds) assert.ok(!client.includes(t), `旧主题卡片 ${t} 仍存在`);
    // 提问与审批 -> 聊天与回复
    const chat = client.slice(client.indexOf('const chatTheme = theme("chat"'), client.indexOf('const modelTheme = theme("model"'));
    assert.ok(chat.includes('提问与审批'));
    // 办公文件工具箱 / 音视频转写 / 语音对话模式 / TTS 缓存 -> 语音与对话 / 图片与文件
    const voice = client.slice(client.indexOf('const voiceTheme = theme("voice"'), client.indexOf('const stickerTheme = theme("sticker"'));
    for (const key of ['语音对话模式', '音视频文件转写与摘要', 'extrasSwitch("tts", "cacheEnabled"']) assert.ok(voice.includes(key), `语音与对话缺少 ${key}`);
    // 表情包生成工坊 + 自动整理 -> 表情包与创作
    const sticker = client.slice(client.indexOf('const stickerTheme = theme("sticker"'), client.indexOf('const enhanceTheme = theme("enhance"'));
    for (const key of ['表情包生成工坊', 'extrasSwitch("sticker", "autoOptimize"']) assert.ok(sticker.includes(key), `表情包与创作缺少 ${key}`);
    // 搜索 + 论文 + 知识库/网页阅读 -> 搜索与阅读
    const search = client.slice(client.indexOf('const searchTheme = theme("search"'), client.indexOf('const videoTheme = theme("video"'));
    for (const key of ['联网搜索与热榜', '论文检索', '网页阅读与稍后读', '网页变化监控']) assert.ok(search.includes(key), `搜索与阅读缺少 ${key}`);
    // v0.37.0：文件与知识库拆为独立主题
    const files = client.slice(client.indexOf('const filesTheme = theme("files"'), client.indexOf('const videoTheme = theme("video"'));
    for (const key of ['知识库问答', 'AI 知识库文件管理', '知识库文件夹增量同步']) assert.ok(files.includes(key), `文件与知识库缺少 ${key}`);
    assert.ok(!files.includes('subblock("网盘接入'), '网盘接入已归入存储区');
    const pro = client.slice(client.indexOf('const proTheme = theme("pro"'), client.indexOf('const lifeTheme = theme("life"'));
    assert.ok(pro.includes('subblock("存储与缓存清理中心"') && pro.includes('key: "drive-panel"'), '网盘接入应归入存储区');
    // 群聊智能纪要 -> 群聊与增强；订阅播报 -> 待办与定时
    const enhance = client.slice(client.indexOf('const enhanceTheme = theme("enhance"'), client.indexOf('const searchTheme = theme("search"'));
    for (const key of ['群内发言策略', '群聊上下文摘要', '群聊智能纪要与导出', '群/用户级人设与称呼', '会话与可靠性']) assert.ok(enhance.includes(key), `群聊与增强缺少 ${key}`);
    const prod = client.slice(client.indexOf('const productivityTheme = theme("productivity"'), client.indexOf('const usageTheme = theme("usage"'));
    for (const key of ['待办与任务板', '每日简报', '定时 AI 任务', '定时订阅播报']) assert.ok(prod.includes(key), `待办与定时缺少 ${key}`);
    // 用量 / Token / 翻译 -> 翻译与用量
    const usage = client.slice(client.indexOf('const usageTheme = theme("usage"'), client.indexOf('const securityTheme = theme("security"'));
    for (const key of ['翻译与双语群聊', 'subblock("Token 用量"', '用量费用面板与预算告警']) assert.ok(usage.includes(key), `翻译与用量缺少 ${key}`);
    // 斜杠指令 + 防刷安全 -> 权限与安全
    const sec = client.slice(client.indexOf('const securityTheme = theme("security"'), client.indexOf('const memoryTheme = theme("memory"'));
    for (const key of ['启用权限隔离', '斜杠指令与权限分配', 'SlashCommandPermissionBoard', '限流防刷与内容安全', '接入控制']) assert.ok(sec.includes(key), `权限与安全缺少 ${key}`);
    // 主题依赖的局部开关常量必须在主题定义之前声明，避免暂时性死区
    for (const [decl, themeMarker] of [['const ttsOn = extrasValue("tts", "enabled");', 'const voiceTheme = theme("voice"'], ['const stickerOn = extrasValue("sticker", "enabled");', 'const stickerTheme = theme("sticker"'], ['const bingOn = extrasValue("bing", "enabled");', 'const searchTheme = theme("search"']]) {
        const di = client.indexOf(decl), ti = client.indexOf(themeMarker);
        assert.ok(di > 0 && ti > 0 && di < ti, `${decl} 必须在 ${themeMarker} 之前声明`);
    }
    for (const key of ['const stickerCfg = extrasGroup("sticker");', 'const stickerLabelProvider =', 'const stickerLabelModel =', 'const stickerLabelRef = modelRefOf({']) {
        assert.ok(client.indexOf(key) < client.indexOf('const stickerTheme = theme("sticker"'), `${key} 必须在表情包主题之前声明`);
    }
    // v0.52.0：长期记忆独立，运行诊断 + 诊断与修复 -> 诊断与维护
    const mem = client.slice(client.indexOf('const memoryTheme = theme("memory"'), client.indexOf('const diagTheme = theme("diag"'));
    for (const key of ['智能记忆自动提炼', '长期记忆管理']) assert.ok(mem.includes(key), `长期记忆缺少 ${key}`);
    assert.ok(!mem.includes('运行诊断') && !mem.includes('诊断与修复'), '诊断与维护不应留在长期记忆主题');
    const diag = client.slice(client.indexOf('const diagTheme = theme("diag"'), client.indexOf('/** v0.12.3'));
    for (const key of ['运行诊断', 'DiagnosticsPanel', '诊断与修复', 'RepairPanel']) assert.ok(diag.includes(key), `诊断与维护缺少 ${key}`);
});

await test('4. 顶部栏目 ID 列表与全部主题一一对应', async () => {
    const m = client.match(/QQ_THEME_IDS = \[([^\]]+)\]/);
    assert.ok(m);
    const ids = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    assert.deepEqual(ids, ['access', 'appearance', 'users', 'chat', 'model', 'media', 'interact', 'voice', 'sticker', 'enhance', 'assistant', 'email', 'search', 'files', 'video', 'productivity', 'usage', 'pluginhub', 'decoder', 'security', 'memory', 'ops', 'diag', 'deps', 'pro', 'life', 'mods', 'backup']);
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
    for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
    process.exitCode = 1;
}
