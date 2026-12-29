// v0.31.0 测试：用户管理可折叠 + 夸克网盘独立模块
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.31.0 用户管理折叠 + 夸克网盘独立模块测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');

await test('1. 版本三处一致为 0.31.0', async () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.31.0');
    assert.equal(PLUGIN_VERSION, '0.31.0');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.31.0"'));
});

await test('2. 用户管理模块可折叠，且参与全部折叠/展开', async () => {
    assert.ok(client.includes('const usersOpen = collapsed.users !== true;'));
    assert.ok(client.includes('className: "imqb-users-toggle"'));
    assert.ok(client.includes('"aria-expanded": usersOpen'));
    assert.ok(client.includes('"aria-controls": "imqb-users-body"'));
    assert.ok(client.includes('onToggleTheme("users")'));
    assert.ok(client.includes('usersOpen ? (0, react.createElement)("div", { className: "imqb-users-grid", id: "imqb-users-body" }'));
    assert.ok(client.includes('.imqb-users-chevron {'));
    assert.ok(client.includes('.imqb-users[data-open] .imqb-users-chevron { transform: rotate(0deg); }'));
    assert.ok(client.includes('QQ_THEME_IDS = ["users",'));
    assert.ok(client.includes('"data-open": usersOpen ? "" : void 0'));
});

await test('3. 设置页新增独立「夸克网盘」模块（可折叠主题卡片）', async () => {
    assert.ok(client.includes('const quarkTheme = theme("quark", "夸克网盘"'));
    assert.ok(client.includes('key: "quark-panel", appId: storageAppId, driveOnly: true, quarkOnly: true'));
    assert.ok(client.includes('searchTheme, quarkTheme, videoTheme'));
    assert.ok(client.includes('"quark", "video"'));
});

await test('4. 夸克模块只显示夸克网盘：授权、保存、浏览/下载/导入入口齐全', async () => {
    assert.ok(client.includes('function KnowledgePanel({ appId, driveOnly = false, quarkOnly = false })'));
    assert.ok(client.includes('allProviders.filter((p) => p.id === "quark")'));
    assert.ok(client.includes('allProviders.filter((p) => p.id !== "quark")'));
    assert.ok(client.includes('visibleDrives'));
    assert.ok(client.includes('const saveQuarkDrive = async () => {'));
    assert.ok(client.includes('"保存夸克网盘接入"'));
    assert.ok(client.includes('quarkOnly ? (0, react.createElement)("div", { key: "quark-module-auth" }, quarkAuthBox())'));
    assert.ok(client.includes('获取授权链接 / 二维码'));
    assert.ok(client.includes('提交授权码'));
});

await test('5. 通用「网盘接入」不再重复出现夸克，且两个模块都能定位搜索', async () => {
    const generic = client.slice(client.indexOf('subblock("网盘接入（v0.27.0'), client.indexOf('subblock("网页阅读与稍后读"'));
    assert.ok(generic.includes('driveOnly: true'));
    assert.ok(!generic.includes('quarkOnly'));
    assert.ok(!client.includes('subblock("网盘接入（v0.27.0 · 独立功能：WebDAV / 本机目录 / rclone / 移动云盘 / 夸克网盘）"'));
    assert.ok(client.includes('{ theme: "quark", label: "夸克网盘（官方 Skill 授权 · 浏览/下载/导入）"'));
    assert.ok(client.includes('{ theme: "users", label: "用户管理'));
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
    for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
    process.exitCode = 1;
}
