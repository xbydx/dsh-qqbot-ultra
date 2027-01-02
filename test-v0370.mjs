// v0.37.0 测试：设置页分类重组（新增「文件与知识库」主题 + 搜索索引/标题/跳转修复）
// + 知识库 Windows 风格文件树后端 RPC 与前端结构/CSS 标记
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'qqbot-v0370-'));
let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.stack ?? err}`); }
}

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');

await test('1. 版本三处一致为 0.56.1', async () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.56.1');
    assert.equal(PLUGIN_VERSION, '0.56.1');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.56.1"'));
});

await test('2. 新增「文件与知识库」独立主题，顺序与折叠 ID 一致', async () => {
    assert.ok(client.includes('theme("files", "文件与知识库"'));
    assert.ok(client.includes('activeTheme === "chat" ? chatTheme : activeTheme === "model" ? modelTheme : activeTheme === "media" ? mediaTheme : activeTheme === "interact" ? interactTheme : activeTheme === "voice" ? voiceTheme : activeTheme === "sticker" ? stickerTheme : activeTheme === "enhance" ? enhanceTheme : activeTheme === "assistant" ? assistantTheme : activeTheme === "email" ? emailTheme : activeTheme === "search" ? searchTheme : activeTheme === "files" ? filesTheme : activeTheme === "video" ? videoTheme : activeTheme === "productivity" ? productivityTheme : activeTheme === "usage" ? usageTheme : activeTheme === "pluginhub" ? pluginhubTheme : activeTheme === "decoder" ? decoderTheme : activeTheme === "security" ? securityTheme : activeTheme === "memory" ? memoryTheme : activeTheme === "ops" ? opsTheme : activeTheme === "diag" ? diagTheme : activeTheme === "deps" ? depsTheme : activeTheme === "pro" ? proTheme : activeTheme === "life" ? lifeTheme'));
    const ids = [...client.match(/QQ_THEME_IDS = \[([^\]]+)\]/)[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    assert.deepEqual(ids, ['access', 'appearance', 'users', 'chat', 'model', 'media', 'interact', 'voice', 'sticker', 'enhance', 'assistant', 'email', 'search', 'files', 'video', 'productivity', 'usage', 'pluginhub', 'decoder', 'security', 'memory', 'ops', 'diag', 'deps', 'pro', 'life', 'mods', 'backup']);
    assert.ok(client.includes('"memory", "ops", "diag", "deps", "pro", "life", "mods", "backup"]'), '栏目列表需包含 ops/diag/pro/life');
    const files = client.slice(client.indexOf('const filesTheme = theme("files"'), client.indexOf('const videoTheme = theme("video"'));
    for (const key of ['subblock("知识库问答"', 'subblock("AI 知识库文件管理（Windows 风格文件树 · 本地）"', 'subblock("知识库文件夹增量同步（v0.24.0）"']) assert.ok(files.includes(key), `文件与知识库缺少 ${key}`);
    const pro = client.slice(client.indexOf('const proTheme = theme("pro"'), client.indexOf('const lifeTheme = theme("life"'));
    assert.ok(pro.includes('subblock("存储与缓存清理中心"') && pro.includes('key: "drive-panel"'), '网盘接入应归入存储区');
    assert.ok(!files.includes('subblock("网盘接入'), '文件与知识库不应再包含网盘接入');
    const search = client.slice(client.indexOf('const searchTheme = theme("search"'), client.indexOf('const filesTheme = theme("files"'));
    for (const key of ['联网搜索与热榜', '论文检索', '网页阅读与稍后读', '网页变化监控']) assert.ok(search.includes(key), `搜索与阅读缺少 ${key}`);
    assert.ok(!search.includes('subblock("知识库问答"'), '知识库问答不应留在搜索与阅读');
    assert.ok(!search.includes('subblock("网盘接入'), '网盘接入应移入文件与知识库');
});

await test('3. 设置搜索索引覆盖所有主题并修复标题、选择器与错误条目', async () => {
    const idx = client.slice(client.indexOf('const SETTINGS_SEARCH_INDEX = ['), client.indexOf('function SettingsSearch('));
    const themesInIndex = new Set([...idx.matchAll(/theme: "([^"]+)"/g)].map((m) => m[1]));
    for (const id of ['users', 'access', 'chat', 'model', 'media', 'interact', 'voice', 'sticker', 'enhance', 'search', 'files', 'video', 'productivity', 'usage', 'pluginhub', 'decoder', 'security', 'memory', 'ops', 'diag']) {
        assert.ok(themesInIndex.has(id), `搜索索引缺少主题 ${id}`);
    }
    assert.ok(idx.includes('文件管理 文件树 文件夹 目录'), '搜索索引缺少文件树关键词');
    assert.ok(!idx.includes('{ theme: "access", label: "访问控制'), '访问控制不应指向接入与绑定主题');
    assert.ok(idx.includes('{ theme: "security", label: "接入控制'), '接入控制应归入权限与安全主题');
    assert.ok(!/theme: "enhance"[^\n]*群内容安全提醒/.test(idx), '群内容安全提醒应属于运维主题');
    assert.ok(!/theme: "productivity"[^\n]*日常工具箱/.test(idx), '日常工具箱应属于群聊与增强');
    const titles = client.slice(client.indexOf('const themeTitle = (themeId) => {'), client.indexOf('const jump = (hit) => {'));
    for (const [k, v] of [['access', '接入与绑定'], ['media', '图片与文件'], ['usage', '翻译与用量'], ['files', '文件与知识库'], ['ops', '运维与洞察'], ['security', '权限与安全']]) {
        assert.ok(titles.includes(`${k}: "${v}"`), `主题标题 ${k} 应为 ${v}`);
    }
    assert.ok(!titles.includes('access: "安全与权限"'));
    assert.ok(client.includes('querySelector(`[data-theme-id="imqb-theme-${hit.theme}"], [data-theme-id="${hit.theme}"]`)'), '搜索跳转选择器应匹配 imqb-theme- 前缀');
    assert.ok(client.includes('}, 160);'), '展开主题后跳转等待时间应足够');
});

await test('4. 文件树后端：knowledge.tree 列出目录、hasChildren 与父级', async () => {
    const kb = join(tmp, 'kb');
    mkdirSync(join(kb, 'files', 'docs', 'sub'), { recursive: true });
    mkdirSync(join(kb, 'files', 'empty'), { recursive: true });
    writeFileSync(join(kb, 'files', 'docs', 'a.txt'), 'hello');
    const { listKnowledgeFolders } = await import('./lib/extras/knowledge/index.js');
    const cfg = { dir: kb };
    const root = listKnowledgeFolders(cfg, '');
    assert.equal(root.dir, '');
    assert.equal(root.parent, null);
    assert.equal(root.root, resolve(kb, 'files'));
    assert.deepEqual(root.folders.map((f) => f.name), ['docs', 'empty']);
    assert.equal(root.folders.find((f) => f.name === 'docs').hasChildren, true);
    assert.equal(root.folders.find((f) => f.name === 'empty').hasChildren, false);
    const docs = listKnowledgeFolders(cfg, 'docs');
    assert.equal(docs.parent, '');
    assert.deepEqual(docs.folders.map((f) => f.name), ['sub']);
    assert.equal(docs.folders[0].path, 'docs/sub');
    assert.equal(docs.folders[0].hasChildren, false);
    const deep = listKnowledgeFolders(cfg, 'docs/sub');
    assert.equal(deep.parent, 'docs');
    assert.equal(deep.folders.length, 0);
    assert.throws(() => listKnowledgeFolders(cfg, 'no-such-dir'), /文件夹不存在/);
});

await test('5. knowledge.tree RPC 接入与路径逃逸防护', async () => {
    const kb = join(tmp, 'kb2');
    mkdirSync(join(kb, 'files', 'a', 'b'), { recursive: true });
    writeFileSync(join(kb, 'files', 'a', 'x.txt'), 'x');
    const { createKnowledgeRpcHandler } = await import('./lib/host/knowledge-rpc.js');
    const handler = createKnowledgeRpcHandler({ appId: 'bot1', extras: { knowledge: { dir: kb } } });
    const res = await handler('knowledge.tree', { appId: 'bot1', dir: '' });
    assert.equal(res.ok, true);
    assert.deepEqual(res.value.folders.map((f) => f.name), ['a']);
    assert.equal(res.value.folders[0].hasChildren, true);
    const sub = await handler('knowledge.tree', { appId: 'bot1', dir: 'a' });
    assert.equal(sub.ok, true);
    assert.equal(sub.value.folders[0].path, 'a/b');
    const bad = await handler('knowledge.tree', { appId: 'bot1', dir: '../../etc' });
    assert.equal(bad.ok, false, '路径逃逸应被拒绝');
    const proto = readFileSync(new URL('./lib/shared/rpc-protocol.js', import.meta.url), 'utf8');
    assert.ok(proto.includes("tree: 'knowledge.tree'"));
});

await test('6. 前端文件树面板结构、懒加载与样式齐全', async () => {
    for (const marker of ['const fetchFolders = async (parentPath, force = false, silent = false)', 'const expandFolder = async', 'const toggleFolder = async', 'const refreshTree = async', 'const [recentDirs, setRecentDirs]', 'const fmFiltered = (0, react.useMemo)', 'KNOWLEDGE_METHODS.tree', 'tree: "knowledge.tree"', 'imqb-fm-shell', 'imqb-fm-side', 'imqb-fm-tree', 'imqb-fm-quick', 'imqb-fm-pathbar', 'imqb-fm-filterbar', 'imqb-fm-list', 'imqb-fm-badge', 'imqb-fm-actions', 'AI 分类', '拖拽文件到此处上传到']) {
        assert.ok(client.includes(marker), `client.js 缺少 ${marker}`);
    }
    assert.ok(client.includes('Array.from(event.target.files ?? []); event.target.value = ""; void uploadFiles(files);'), '文件选择后需先拷贝 FileList 再清空 input，否则上传为空');
    const of = client.slice(client.indexOf('const openFolder = async (path) => {'), client.indexOf('const openFolder = async (path) => {') + 500);
    assert.ok(of.includes('if (target) await expandFolder(target);'), '点击打开文件夹时应在文件树中展开该目录');
    const cf = client.slice(client.indexOf('const createFolder = async () => {'), client.indexOf('const createFolder = async () => {') + 1400);
    assert.ok(cf.indexOf('await refreshTree()') > 0 && cf.indexOf('setNotice(mkNotice)') > cf.indexOf('await refreshTree()'), '新建文件夹提示应在刷新列表后设置，避免被 loadDir 清空');
    for (const css of ['.imqb-fm-shell', '.imqb-fm-side', '.imqb-fm-tree', '.imqb-fm-node.is-active', '.imqb-fm-badge[data-kind="doc"]', '.imqb-fm-badge[data-kind="pdf"]', '.imqb-fm-row.is-head', '.imqb-fm-empty', '@media (max-width: 920px)', '@media (max-width: 560px)', 'prefers-reduced-motion']) {
        assert.ok(client.includes(css), `client.js 缺少文件树样式 ${css}`);
    }
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
rmSync(tmp, { recursive: true, force: true });
if (failures.length) {
    for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
    process.exitCode = 1;
}
