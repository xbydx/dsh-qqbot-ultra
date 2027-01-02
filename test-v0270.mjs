// v0.35.0 测试：网盘接入拆成独立功能面板（不再藏在 AI 知识库文件管理里）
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
console.log('\n== v0.35.0 网盘接入独立功能测试 ==');

const client = (await import('node:fs')).readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');

await test('1. 版本三处一致为 0.35.0', async () => {
    const pkg = JSON.parse((await import('node:fs')).readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.57.0');
    assert.equal(PLUGIN_VERSION, '0.57.0');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.57.0"'));
});

await test('2. 网盘接入统一归入存储区，文件与知识库不再包含网盘子块', async () => {
    assert.ok(client.includes('function KnowledgePanel({ appId, driveOnly = false })'));
    const proStart = client.indexOf('const proTheme = theme("pro"');
    const proSrc = client.slice(proStart, client.indexOf('const lifeTheme = theme("life"'));
    assert.ok(proSrc.includes('subblock("存储与缓存清理中心"'), '存储子块应保留');
    assert.ok(proSrc.includes('知识库目录的 drive-downloads 文件夹'), '存储子块应说明网盘下载位置');
    assert.ok(proSrc.includes('(0, react.createElement)(KnowledgePanel, { key: "drive-panel", appId: storageAppId, driveOnly: true })'), '网盘面板应渲染在存储子块中');
    const filesSrc = client.slice(client.indexOf('const filesTheme = theme("files"'), client.indexOf('const videoTheme = theme("video"'));
    assert.ok(filesSrc.includes('subblock("AI 知识库文件管理（Windows 风格文件树 · 本地）"'));
    assert.ok(!filesSrc.includes('driveOnly: true'), '文件与知识库不应再渲染网盘面板');
    assert.ok(!filesSrc.includes('subblock("网盘接入'), '文件与知识库不应再有网盘接入子块');
    assert.ok(client.includes('if (driveOnly) return (0, react.createElement)("div", { className: "imqb-kb" }'));
    assert.ok(client.includes('driveOnly ? "我的网盘与导入" : "网盘接入（把网盘资料导入 AI 知识库）"'));
});

await test('3. 独立面板有「导入到知识库文件夹」选择，且导入使用所选目录', async () => {
    assert.ok(client.includes('导入到知识库文件夹'));
    assert.ok(client.includes('const [importDir, setImportDir] = (0, react.useState)("")'));
    assert.ok(client.includes('const [importFolders, setImportFolders] = (0, react.useState)([])'));
    assert.ok(client.includes('const targetDir = driveOnly ? importDir : dir;'));
    assert.ok(client.includes('withApp({ id: browse.driveId, path: remotePath || "", isDir: isDir === true, dir: targetDir })'));
    assert.ok(client.includes('if (driveOnly) {'));
    assert.ok(client.includes('setImportFolders(Array.isArray(res?.folders) ? res.folders : []);'));
});

await test('4. 设置页全局搜索：网盘关键词合并进存储索引，不再有独立夸克索引', async () => {
    assert.ok(client.includes('{ theme: "pro", label: "存储与缓存清理中心（数据存储位置 / 网盘接入 / 缓存清理）"'));
    assert.ok(client.includes('网盘 接入 webdav rclone 同步目录 本机目录 百度 onedrive 坚果云 移动云盘 夸克 夸克网盘 quark'));
    assert.ok(!client.includes('{ theme: "quark"'), '不应再有独立的夸克网盘主题索引');
    assert.ok(!client.includes('section: "网盘接入"'), '不应再有独立网盘接入分区');
    const filesStart = client.indexOf('const filesTheme = theme("files"');
    const filesSrc = client.slice(filesStart, client.indexOf('const videoTheme = theme("video"'));
    assert.ok(filesSrc.includes('subblock("知识库问答"'));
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
