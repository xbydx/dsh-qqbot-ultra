// v0.35.0 测试：用户管理可折叠 + 夸克网盘独立模块
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.35.0 用户管理折叠 + 夸克网盘独立模块测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');

await test('1. 版本三处一致为 0.35.0', async () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.57.0');
    assert.equal(PLUGIN_VERSION, '0.57.0');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.57.0"'));
});

await test('2. 用户管理模块为独立顶部栏目，使用统一大标题卡片且不再折叠', async () => {
    assert.ok(client.includes('QQ_THEME_IDS = ["access", "appearance", "users",'));
    assert.ok(client.includes('{ id: "users", label: "用户管理" }'));
    assert.ok(client.includes('className: "imqb-users imqb-theme"'));
    assert.ok(client.includes('"data-theme-id": "users"'));
    assert.ok(client.includes('id: "imqb-users-body"'));
    assert.ok(client.includes('"imqb-users-grid" }, ...USER_ROLE_FIELDS.map'));
    assert.ok(!client.includes('className: "imqb-users-toggle"'), '用户管理不应再渲染折叠按钮');
    assert.ok(!client.includes('usersOpen ?'), '用户管理不应再按折叠状态隐藏内容');
});

await test('3. 取消夸克网盘独立栏目：QQ_THEME_IDS 不再包含 quark，也不再单独渲染夸克主题', async () => {
    assert.ok(!client.includes('"quark", "video"'));
    assert.ok(!client.includes('theme("quark"'));
    assert.ok(!client.includes('quarkTheme'));
    assert.ok(client.includes('QQ_THEME_IDS = ["access", "appearance", "users", "chat", "model", "media", "interact", "voice", "sticker", "enhance", "assistant", "email", "search", "files", "video"'));
    const navBlock = client.slice(client.indexOf('const QQ_THEME_NAV = ['), client.indexOf('];', client.indexOf('const QQ_THEME_NAV = [')));
    assert.ok(!navBlock.includes('夸克网盘'));
});

await test('4. 夸克网盘合并为存储区网盘类型之一，授权与下载到本地入口齐全', async () => {
    assert.ok(client.includes('function KnowledgePanel({ appId, driveOnly = false })'));
    assert.ok(!client.includes('quarkOnly'));
    assert.ok(client.includes('const providers = allProviders;'));
    assert.ok(client.includes('{ id: "quark", label: "夸克网盘（官方 Skill 授权 · 可浏览下载）"'));
    assert.ok(client.includes('const downloadFromDrive = async (entry) => {'));
    assert.ok(client.includes('KNOWLEDGE_METHODS.drivesDownload'));
    assert.ok(client.includes('driveBusy === "download:" + e.path ? "下载中…" : "下载到本地"'));
    assert.ok(client.includes('获取授权链接 / 二维码'));
    assert.ok(client.includes('提交授权码'));
    assert.ok(client.includes('driveForm.provider === "quark" ? quarkAuthBox() : null'));
});

await test('5. 所有网盘接入归入「实用增强与远控 → 存储与缓存清理中心」并可搜索', async () => {
    const proStart = client.indexOf('const proTheme = theme("pro"');
    const proSrc = client.slice(proStart, client.indexOf('const lifeTheme = theme("life"'));
    assert.ok(proSrc.includes('subblock("存储与缓存清理中心"'));
    assert.ok(proSrc.includes('知识库目录的 drive-downloads 文件夹'));
    assert.ok(proSrc.includes('(0, react.createElement)(KnowledgePanel, { key: "drive-panel", appId: storageAppId, driveOnly: true })'));
    const files = client.slice(client.indexOf('const filesTheme = theme("files"'), client.indexOf('const videoTheme = theme("video"'));
    assert.ok(!files.includes('driveOnly: true'));
    assert.ok(client.includes('{ theme: "pro", label: "存储与缓存清理中心（数据存储位置 / 网盘接入 / 缓存清理）"'));
    assert.ok(client.includes('{ theme: "users", label: "用户管理'));
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
    for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
    process.exitCode = 1;
}
