// v0.31.0 测试：网盘接入拆成独立功能面板（不再藏在 AI 知识库文件管理里）
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.31.0 网盘接入独立功能测试 ==');

const client = (await import('node:fs')).readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');

await test('1. 版本三处一致为 0.31.0', async () => {
    const pkg = JSON.parse((await import('node:fs')).readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.31.0');
    assert.equal(PLUGIN_VERSION, '0.31.0');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.31.0"'));
});

await test('2. 网盘接入有独立子块，AI 知识库文件管理标题不再带网盘接入', async () => {
    assert.ok(client.includes('function KnowledgePanel({ appId, driveOnly = false, quarkOnly = false })'));
    assert.ok(client.includes('subblock("网盘接入（v0.27.0 · 独立功能：WebDAV / 本机目录 / rclone / 移动云盘）"'));
    // v0.31.0：夸克网盘拆为独立主题模块
    assert.ok(client.includes('const quarkTheme = theme("quark", "夸克网盘"'));
    assert.ok(client.includes('key: "quark-panel", appId: storageAppId, driveOnly: true, quarkOnly: true'));
    assert.ok(client.includes('(0, react.createElement)(KnowledgePanel, { key: "drive-panel", appId: storageAppId, driveOnly: true })'));
    assert.ok(client.includes('subblock("AI 知识库文件管理（v0.19.0 · 本地面板）"'));
    assert.ok(!client.includes('AI 知识库文件管理（v0.19.0 · 本地面板 + 网盘接入）'));
    assert.ok(client.includes('if (driveOnly || quarkOnly) return (0, react.createElement)("div", { className: "imqb-kb" }'));
    assert.ok(client.includes('const driveBox = // 网盘接入'));
    assert.ok(client.includes('driveOnly ? "我的网盘与导入" : "网盘接入（把网盘资料导入 AI 知识库）"'));
});

await test('3. 独立面板有「导入到知识库文件夹」选择，且导入使用所选目录', async () => {
    assert.ok(client.includes('导入到知识库文件夹'));
    assert.ok(client.includes('const [importDir, setImportDir] = (0, react.useState)("")'));
    assert.ok(client.includes('const [importFolders, setImportFolders] = (0, react.useState)([])'));
    assert.ok(client.includes('const targetDir = driveOnly ? importDir : dir;'));
    assert.ok(client.includes('withApp({ id: browse.driveId, path: remotePath || "", isDir: isDir === true, dir: targetDir })'));
    assert.ok(client.includes('if (driveOnly || quarkOnly) {'));
    assert.ok(client.includes('setImportFolders(Array.isArray(res?.folders) ? res.folders : []);'));
});

await test('4. 设置页全局搜索：网盘接入独立索引项，知识库索引不再混入网盘', async () => {
    assert.ok(client.includes('{ theme: "search", label: "网盘接入（WebDAV / 同步目录 / rclone / 移动云盘）"'));
    assert.ok(client.includes('{ theme: "quark", label: "夸克网盘（官方 Skill 授权 · 浏览/下载/导入）"'));
    assert.ok(client.includes('section: "网盘接入"'));
    const startIdx = client.indexOf('label: "知识库问答与文件管理"');
    const oldLine = client.slice(startIdx, client.indexOf('\n', startIdx));
    assert.ok(!oldLine.includes('网盘'), '知识库索引关键词不应再混入网盘');
});

await test('5. RPC：网盘导入到指定知识库子文件夹生效', async () => {
    const { createKnowledgeRpcHandler } = await import('./lib/host/knowledge-rpc.js');
    const root = mkdtempSync(join(tmpdir(), 'qqbot-drive-standalone-'));
    try {
        const kbDir = join(root, 'kb');
        const src = join(root, 'src');
        mkdirSync(kbDir, { recursive: true });
        mkdirSync(src, { recursive: true });
        writeFileSync(join(src, '笔记.txt'), '独立网盘功能导入目标目录测试内容。');
        const handler = createKnowledgeRpcHandler({ appId: 'bot-x', extras: { knowledge: { dir: kbDir } } }, {});
        await handler('knowledge.prefs', { appId: 'bot-x', autoParse: false, autoOrganize: false });
        const saved = await handler('drives.save', { appId: 'bot-x', provider: 'local', name: '同步盘', target: src });
        const id = saved.value.drive.id;
        const imp = await handler('drives.import', { appId: 'bot-x', id, path: '笔记.txt', isDir: false, dir: '独立导入' });
        assert.equal(imp.ok, true, JSON.stringify(imp));
        assert.equal(imp.value.count, 1, JSON.stringify(imp.value));
        assert.equal(imp.value.imported[0].path, '独立导入/笔记.txt', JSON.stringify(imp.value.imported));
        const listIn = await handler('knowledge.list', { appId: 'bot-x', dir: '独立导入' });
        assert.ok(listIn.value.files.some((f) => f.name === '笔记.txt'), JSON.stringify(listIn.value.files));
    } finally { rmSync(root, { recursive: true, force: true }); }
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) { for (const f of failures) console.error(f.err); process.exit(1); }
