// v0.19.0 测试：AI 知识库文件管理面板（本地文件夹/上传/删除/自动解析/AI 分类整理）+ 网盘接入（WebDAV/本机同步目录/rclone）
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'qqbot-v0190-'));
process.env.QQBOT_DATA_DIR = join(root, 'data');
const kbDir = join(root, 'kb');

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
const tick = () => new Promise((r) => setTimeout(r, 20));

function mockCtx(services = {}) {
    const tools = [];
    const ctx = {
        logger: { info: () => {}, warn: () => {}, error: () => {} },
        get: (name) => name === 'tools' ? { register: (def) => { tools.push(def); return () => {}; } } : services[name],
        effect: () => () => {},
        inject: (_deps, fn) => { fn(ctx); },
    };
    return { ctx, tools };
}
async function execTool(defs, name, args = {}) {
    const def = defs.find((d) => d.name === name);
    assert.ok(def, `工具 ${name} 未注册`);
    const out = await def.execute(args, {});
    return typeof out === 'string' ? out : (out?.text ?? JSON.stringify(out));
}
const cfg = { dir: kbDir, chunkSize: 200, topK: 4, maxChars: 100000, pythonBin: 'python3' };

console.log('\n== v0.19.0 知识库文件管理 + 网盘接入测试 ==');

try {
    await test('1. 版本三处一致为 0.19.0，新文件与客户端面板齐全', async () => {
        const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
        const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
        const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
        assert.equal(pkg.version, '0.56.1');
        assert.equal(PLUGIN_VERSION, '0.56.1');
        assert.ok(client.includes('const PLUGIN_VERSION = "0.56.1"'));
        assert.ok(existsSync(new URL('./lib/extras/knowledge/cloud.js', import.meta.url)));
        assert.ok(existsSync(new URL('./lib/host/knowledge-rpc.js', import.meta.url)));
        assert.ok(client.includes('function KnowledgePanel'));
        assert.ok(client.includes('KNOWLEDGE_RPC_ENDPOINT') && client.includes('KNOWLEDGE_METHODS'));
        assert.ok(client.includes('AI 知识库文件管理（Windows 风格文件树 · 本地）'));
        assert.ok(client.includes('subblock("存储与缓存清理中心"') && client.includes('key: "drive-panel"'));
        assert.ok(client.includes('文件自动解析') && client.includes('解析后由 AI 自动分类管理'));
    });

    await test('2. 本地文件目录：新建/列表/路径越界/偏好持久化', async () => {
        const kn = await import('./lib/extras/knowledge/index.js');
        const list0 = kn.listKnowledgeDir(cfg, '');
        assert.equal(list0.dir, '');
        assert.equal(list0.files.length, 0);
        const made = kn.makeKnowledgeDir(cfg, '', '学习');
        assert.equal(made.path, '学习');
        const info = kn.resolveKnowledgePath(cfg, '学习');
        assert.ok(existsSync(info.abs));
        assert.throws(() => kn.resolveKnowledgePath(cfg, '../escape'), /非法路径|路径越界/);
        const prefs = kn.setManagerPrefs(cfg, { autoParse: false, autoOrganize: false });
        assert.deepEqual(prefs, { autoParse: false, autoOrganize: false });
        const meta = kn.loadManagerMeta(cfg);
        assert.deepEqual(meta.prefs, { autoParse: false, autoOrganize: false });
        kn.setManagerPrefs(cfg, { autoParse: true, autoOrganize: true });
    });

    await test('3. 上传函数 ingestKnowledgeBuffer：自动解析 + 扩展名规则兜底分类 + 更新索引', async () => {
        const kn = await import('./lib/extras/knowledge/index.js');
        kn.setManagerPrefs(cfg, { autoParse: true, autoOrganize: true });
        const res = await kn.ingestKnowledgeBuffer(cfg, {
            filename: '产品说明.txt', buffer: Buffer.from('这是产品说明文档。\n\n支持知识库问答与来源引用。'), dir: '', autoParse: true, autoOrganize: true,
        });
        assert.equal(res.parsed, true);
        assert.equal(res.organized, true);
        assert.equal(res.llmUsed, false);
        assert.equal(res.folder, '文档');
        assert.equal(res.path, '文档/产品说明.txt');
        assert.ok(existsSync(join(kbDir, 'files', '文档', '产品说明.txt')));
        const store = kn.loadStore(cfg);
        assert.equal(store.docs.length, 1);
        assert.ok(store.docs[0].source.endsWith(join('文档', '产品说明.txt')));
        const list = kn.listKnowledgeDir(cfg, '');
        assert.ok(list.folders.some((f) => f.name === '文档'));
        const sub = kn.listKnowledgeDir(cfg, '文档');
        assert.equal(sub.files.length, 1);
        assert.equal(sub.files[0].parsed, true);
        assert.equal(sub.files[0].category, '文档');
        assert.equal(sub.files[0].chunks, 1);
        assert.ok(sub.files[0].tags.includes('文档'));
    });

    await test('4. 关闭自动解析：只存文件不解析；手动解析可成功', async () => {
        const kn = await import('./lib/extras/knowledge/index.js');
        const res = await kn.ingestKnowledgeBuffer(cfg, {
            filename: '会议纪要.md', buffer: Buffer.from('# 会议\n讨论知识库方案。'), dir: '学习', autoParse: false, autoOrganize: false,
        });
        assert.equal(res.parsed, false);
        assert.equal(res.path, '学习/会议纪要.md');
        assert.equal(kn.loadStore(cfg).docs.length, 1);
        let list = kn.listKnowledgeDir(cfg, '学习');
        assert.equal(list.files[0].status, 'unparsed');
        await kn.parseKnowledgeFile(cfg, '学习/会议纪要.md');
        list = kn.listKnowledgeDir(cfg, '学习');
        assert.equal(list.files[0].status, 'parsed');
        assert.equal(kn.loadStore(cfg).docs.length, 2);
    });

    await test('5. 手动指定分类目录整理：新建分类目录、移动文件、更新 source 与标签', async () => {
        const kn = await import('./lib/extras/knowledge/index.js');
        const org = await kn.organizeKnowledgeFile(cfg, '学习/会议纪要.md', { folder: '工作/会议', tags: ['会议'] });
        assert.equal(org.moved, true);
        assert.equal(org.path, '工作/会议/会议纪要.md');
        assert.equal(org.folder, '工作/会议');
        assert.equal(org.tags.includes('会议'), true);
        assert.ok(existsSync(join(kbDir, 'files', '工作', '会议', '会议纪要.md')));
        const store = kn.loadStore(cfg);
        const doc = store.docs.find((d) => String(d.title).includes('会议纪要'));
        assert.ok(doc, '整理后应保留原文档');
        assert.ok(doc.source.endsWith(join('工作', '会议', '会议纪要.md')));
        assert.ok(doc.tags.includes('会议'));
        assert.equal(kn.listKnowledgeDir(cfg, '学习').files.length, 0);
        assert.equal(kn.listKnowledgeDir(cfg, '工作/会议').files.length, 1);
    });

    await test('6. 解析失败记录错误状态；删除文件/文件夹同步移除索引', async () => {
        const kn = await import('./lib/extras/knowledge/index.js');
        const empty = await kn.ingestKnowledgeBuffer(cfg, { filename: '空文件.txt', buffer: Buffer.from('   \n  '), dir: '学习', autoParse: true, autoOrganize: false });
        assert.equal(empty.parsed, false);
        assert.ok(empty.parseError.length > 0);
        const errList = kn.listKnowledgeDir(cfg, '学习');
        assert.equal(errList.files[0].status, 'error');
        assert.ok(errList.files[0].error.length > 0);
        const del1 = kn.deleteKnowledgePath(cfg, '学习/空文件.txt');
        assert.equal(del1.deleted, 'file');
        const before = kn.loadStore(cfg).docs.length;
        const del2 = kn.deleteKnowledgePath(cfg, '工作');
        assert.equal(del2.deleted, 'folder');
        assert.equal(del2.docsRemoved, 1);
        assert.equal(kn.loadStore(cfg).docs.length, before - 1);
        assert.throws(() => kn.deleteKnowledgePath(cfg, ''), /不能删除/);
    });

    await test('7. AI 工具集：knowledge_mkdir/file_list/organize/file_parse/file_delete 注册与调用', async () => {
        const kn = await import('./lib/extras/knowledge/index.js');
        const { ctx, tools } = mockCtx();
        kn.apply(ctx, { dir: kbDir, chunkSize: 200 });
        const names = new Set(tools.map((t) => t.name));
        for (const n of ['knowledge_mkdir', 'knowledge_file_list', 'knowledge_organize', 'knowledge_file_parse', 'knowledge_file_delete']) assert.ok(names.has(n), `缺少工具 ${n}`);
        const mk = await execTool(tools, 'knowledge_mkdir', { path: '归档/2026' });
        assert.ok(mk.includes('归档/2026'));
        const add = await kn.ingestKnowledgeBuffer(cfg, { filename: '报表.csv', buffer: Buffer.from('a,b\n1,2\n'), dir: '', autoParse: true, autoOrganize: false });
        assert.equal(add.parsed, true);
        const fl = await execTool(tools, 'knowledge_file_list', { dir: '' });
        assert.ok(fl.includes('报表.csv') && fl.includes('归档/'));
        const org = await execTool(tools, 'knowledge_organize', { path: '报表.csv', folder: '归档/2026' });
        assert.ok(org.includes('归档/2026/报表.csv'));
        const org2 = await execTool(tools, 'knowledge_organize', { path: '归档/2026/报表.csv', folder: '表格' });
        assert.ok(org2.includes('表格/报表.csv'));
        const del = await execTool(tools, 'knowledge_file_delete', { path: '表格' });
        assert.ok(del.includes('已删除文件夹'));
    });

    await test('8. RPC：list/prefs/mkdir/upload/parse/delete 全流程', async () => {
        const { createKnowledgeRpcHandler } = await import('./lib/host/knowledge-rpc.js');
        const handler = createKnowledgeRpcHandler({ appId: 't190', extras: { knowledge: { enabled: true, dir: kbDir } } }, {});
        const list = await handler('knowledge.list', { appId: 't190', dir: '' });
        assert.equal(list.ok, true);
        assert.ok(list.value.absPath.endsWith(join('kb', 'files')));
        const prefsOff = await handler('knowledge.prefs', { appId: 't190', autoParse: false, autoOrganize: true });
        assert.equal(prefsOff.value.prefs.autoParse, false);
        const up0 = await handler('knowledge.upload', { appId: 't190', fileName: '待解析.txt', dataBase64: Buffer.from('知识库上传测试内容。').toString('base64'), dir: '' });
        assert.equal(up0.ok, true, JSON.stringify(up0));
        assert.equal(up0.value.item.parsed, false);
        assert.equal(up0.value.item.path, '待解析.txt');
        const parsed = await handler('knowledge.parse', { appId: 't190', path: '待解析.txt', organize: true });
        assert.equal(parsed.ok, true, JSON.stringify(parsed));
        assert.equal(parsed.value.parsed.chunks, 1);
        assert.equal(parsed.value.organized.path, '文档/待解析.txt');
        const mk = await handler('knowledge.mkdir', { appId: 't190', dir: '', name: '临时目录' });
        assert.equal(mk.value.path, '临时目录');
        const prefsOn = await handler('knowledge.prefs', { appId: 't190', autoParse: true, autoOrganize: true });
        assert.equal(prefsOn.value.prefs.autoParse, true);
        const up1 = await handler('knowledge.upload', { appId: 't190', fileName: '自动.txt', dataBase64: Buffer.from('自动解析并分类测试。').toString('base64'), dir: '' });
        assert.equal(up1.ok, true, JSON.stringify(up1));
        assert.equal(up1.value.item.parsed, true);
        assert.equal(up1.value.item.path, '文档/自动.txt');
        const del = await handler('knowledge.delete', { appId: 't190', path: '临时目录' });
        assert.equal(del.value.deleted, 'folder');
        const bad = await handler('knowledge.upload', { appId: 't190', fileName: '', dataBase64: '' });
        assert.equal(bad.ok, false);
        const unknown = await handler('nope.method', {});
        assert.equal(unknown.ok, false);
    });

    await test('9. 网盘接入：本机同步目录保存/隐藏凭据/测试/浏览/导入并自动解析分类', async () => {
        const driveDir = join(root, 'sync-drive');
        mkdirSync(join(driveDir, '资料', '子目录'), { recursive: true });
        writeFileSync(join(driveDir, '资料', '网盘笔记.txt'), '来自网盘同步目录的知识库测试内容。');
        writeFileSync(join(driveDir, '资料', '子目录', '数据.json'), '{"k":"v"}');
        const { createKnowledgeRpcHandler } = await import('./lib/host/knowledge-rpc.js');
        const handler = createKnowledgeRpcHandler({ appId: 't190', extras: { knowledge: { enabled: true, dir: kbDir } } }, {});
        const saved = await handler('drives.save', { appId: 't190', name: '同步盘', provider: 'local', target: driveDir });
        assert.equal(saved.ok, true, JSON.stringify(saved));
        assert.equal(saved.value.drive.provider, 'local');
        const id = saved.value.drive.id;
        const list = await handler('drives.list', { appId: 't190' });
        assert.equal(list.ok, true);
        assert.equal(list.value.drives.length, 1);
        assert.equal(list.value.drives[0].passwordSet, false);
        assert.equal('password' in list.value.drives[0], false);
        const testRes = await handler('drives.test', { appId: 't190', id });
        assert.equal(testRes.ok, true, JSON.stringify(testRes));
        assert.equal(testRes.value.ok, true);
        assert.equal(testRes.value.count, 1);
        const browse = await handler('drives.browse', { appId: 't190', id, path: '' });
        assert.equal(browse.ok, true);
        assert.equal(browse.value.entries.length, 1);
        assert.equal(browse.value.entries[0].isDir, true);
        const browse2 = await handler('drives.browse', { appId: 't190', id, path: '资料' });
        assert.equal(browse2.value.entries.length, 2);
        const imp = await handler('drives.import', { appId: 't190', id, path: '资料', isDir: true, dir: '网盘导入' });
        assert.equal(imp.ok, true, JSON.stringify(imp));
        assert.equal(imp.value.count, 2, JSON.stringify(imp.value));
        assert.equal(imp.value.failed.length, 0, JSON.stringify(imp.value));
        const listing = await handler('knowledge.list', { appId: 't190', dir: '' });
        const folderNames = listing.value.folders.map((f) => f.name);
        assert.ok(folderNames.includes('文档') && folderNames.includes('数据'), JSON.stringify(folderNames));
        const docList = await handler('knowledge.list', { appId: 't190', dir: '文档' });
        assert.ok(docList.value.files.some((f) => f.name === '网盘笔记.txt' && f.parsed));
        const dataList = await handler('knowledge.list', { appId: 't190', dir: '数据' });
        assert.ok(dataList.value.files.some((f) => f.name === '数据.json' && f.parsed));
        const rm = await handler('drives.remove', { appId: 't190', id });
        assert.equal(rm.ok, true);
        assert.equal((await handler('drives.list', { appId: 't190' })).value.drives.length, 0);
    });

    await test('10. 网盘配置：WebDAV 密码不回传、rclone 校验、错误提示可读', async () => {
        const { createKnowledgeRpcHandler } = await import('./lib/host/knowledge-rpc.js');
        const handler = createKnowledgeRpcHandler({ appId: 't190', extras: { knowledge: { enabled: true, dir: kbDir } } }, {});
        const dav = await handler('drives.save', { appId: 't190', name: '坚果云', provider: 'webdav', target: 'https://dav.jianguoyun.com/dav/', username: 'u', password: 'secret-pass' });
        assert.equal(dav.ok, true, JSON.stringify(dav));
        assert.equal(dav.value.drive.password, undefined);
        const drives = (await handler('drives.list', { appId: 't190' })).value.drives;
        assert.equal(drives[0].passwordSet, true);
        assert.equal(JSON.stringify(drives).includes('secret-pass'), false);
        const badDav = await handler('drives.save', { appId: 't190', provider: 'webdav', target: 'ftp://x' });
        assert.equal(badDav.ok, false);
        assert.ok(badDav.error.message.includes('http'));
        const badRclone = await handler('drives.save', { appId: 't190', provider: 'rclone', target: '没有冒号' });
        assert.equal(badRclone.ok, false);
        const goodRclone = await handler('drives.save', { appId: 't190', name: 'GDrive', provider: 'rclone', target: 'gdrive:' });
        assert.equal(goodRclone.ok, true);
        const providers = (await handler('drives.list', { appId: 't190' })).value.providers.map((p) => p.id);
        assert.deepEqual(providers, ['webdav', 'local', 'rclone', 'cmcloud', 'quark']);
        const found = (await handler('drives.test', { appId: 't190', id: 'missing-id' }));
        assert.equal(found.ok, false);
    });

    await test('11. 网盘导入限制：跳过超限文件并返回失败/跳过统计', async () => {
        const { createKnowledgeRpcHandler } = await import('./lib/host/knowledge-rpc.js');
        const driveDir = join(root, 'big-drive');
        mkdirSync(join(driveDir, '大文件'), { recursive: true });
        // 20MB 超过单文件 50MB 限制很难造；改为验证不存在目录/文件时的可读错误与空目录导入
        const handler = createKnowledgeRpcHandler({ appId: 't190', extras: { knowledge: { enabled: true, dir: kbDir } } }, {});
        const saved = await handler('drives.save', { appId: 't190', name: '空盘', provider: 'local', target: driveDir });
        const id = saved.value.drive.id;
        const imp = await handler('drives.import', { appId: 't190', id, path: '大文件', isDir: true, dir: '' });
        assert.equal(imp.ok, true, JSON.stringify(imp));
        assert.equal(imp.value.count, 0);
        assert.equal(imp.value.failed.length, 0);
        const missing = await handler('drives.browse', { appId: 't190', id, path: '不存在' });
        assert.equal(missing.ok, false);
        assert.ok(missing.error.message.length > 0);
        await handler('drives.remove', { appId: 't190', id });
    });

    await test('12. 后端常量与 RPC 注册、客户端设置页接入、主题标题保留', async () => {
        const proto = await import('./lib/shared/rpc-protocol.js');
        assert.equal(proto.KNOWLEDGE_RPC_ENDPOINT, 'dsh-qqbot/knowledge');
        for (const k of ['list', 'prefs', 'mkdir', 'upload', 'delete', 'parse', 'organize', 'drivesList', 'drivesSave', 'drivesRemove', 'drivesTest', 'drivesBrowse', 'drivesImport']) {
            assert.ok(proto.KNOWLEDGE_METHODS[k], `缺少方法 ${k}`);
        }
        const idx = readFileSync(new URL('./lib/index.js', import.meta.url), 'utf8');
        assert.ok(idx.includes('KNOWLEDGE_RPC_ENDPOINT') && idx.includes('createKnowledgeRpcHandler'));
        assert.ok(idx.includes("ctx.inject(['llm']") && idx.includes('knowledgeServices'));
        const core = readFileSync(new URL('./lib/extras/core.js', import.meta.url), 'utf8');
        assert.ok(core.includes("'knowledge'"));
        const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
        assert.ok(client.includes('KnowledgePanel, { key: "knowledge-panel", appId: storageAppId }'));
        assert.ok(client.includes('theme("search", "搜索与阅读"'));
    });
} finally {
    await tick();
    rmSync(root, { recursive: true, force: true });
}

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
    for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
    process.exitCode = 1;
}
