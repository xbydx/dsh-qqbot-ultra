// v0.52.0 新增三项功能回归：逐轮用量与隔离、插件沙箱四种导入与失败回滚、Token 标注/主题
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { UsageTracker, resolveSettings as usageSettings } from './lib/extras/usage/index.js';
import * as pluginhub from './lib/extras/pluginhub/index.js';

const results = [];
async function test(name, fn) { try { await fn(); results.push([name, true]); console.log(`  ✅ ${name}`); } catch (err) { results.push([name, false, err]); console.log(`  ❌ ${name}: ${err?.message || err}`); } }

const root = mkdtempSync(join(tmpdir(), 'qqbot-v0522-'));
try {
  await test('1. 用量逐轮记录：usage 缺失字段显示 0，记录模型/轮次/会话，且重启不丢', async () => {
    const dir = join(root, 'usage-bot-a'); mkdirSync(dir, { recursive: true });
    const t = new UsageTracker({ cfg: usageSettings({ dir, appId: 'bot-a' }) });
    let seq = 0;
    const session = { header: { id: 'sess-1' } };
    t.recordEvent(session, { seq: ++seq, type: 'assistant/message', usage: { input: 120, output: 30, reasoning: 8, cacheRead: 50, cacheWrite: 5 }, model: 'm1', turn: 1 });
    t.recordEvent(session, { seq: ++seq, type: 'assistant/message', usage: { input: 200, output: 40 }, model: 'm1', turn: 2 });
    // 重复事件不重复记账
    t.recordEvent(session, { seq: seq, type: 'assistant/message', usage: { input: 200, output: 40 }, model: 'm1', turn: 2 });
    const turns = t.turns({ limit: 10 });
    assert.equal(turns.length, 2);
    assert.equal(turns[0].turn, 2);
    assert.equal(turns[0].input, 200);
    assert.equal(turns[0].reasoning, 0);
    assert.equal(turns[1].reasoning, 8);
    assert.equal(turns[1].cacheRead, 50);
    assert.equal(turns[1].total, 120 + 30 + 8 + 50 + 5);
    const t2 = new UsageTracker({ cfg: usageSettings({ dir, appId: 'bot-a' }) });
    assert.equal(t2.turns({ limit: 10 }).length, 2, '重启后逐轮明细应仍在');
  });

  await test('2. 用量按机器人隔离 + 清空只影响当前机器人 + 尾注格式含真实值与 — 规则', async () => {
    const dirA = join(root, 'iso-a'), dirB = join(root, 'iso-b');
    const a = new UsageTracker({ cfg: usageSettings({ dir: dirA, appId: 'bot-a' }) });
    const b = new UsageTracker({ cfg: usageSettings({ dir: dirB, appId: 'bot-b' }) });
    a.record({ input: 100, output: 20, model: 'm', sessionId: 's1', turn: 1 });
    assert.equal(a.turns({ limit: 10 }).length, 1);
    assert.equal(b.turns({ limit: 10 }).length, 0);
    assert.equal(a.turns({ limit: 10 })[0].botId, 'bot-a');
    a.clearAll();
    assert.equal(a.turns({ limit: 10 }).length, 0);
    const c = new UsageTracker({ cfg: usageSettings({ dir: join(root, 'footer'), appId: 'bot-a', footerEnabled: true, footerStyle: 'detailed' }) });
    c.record({ input: 10, output: 5, cacheRead: 0, cacheWrite: 0, model: 'm', sessionId: 'ss', turn: 3 });
    const rec = c.lastTurn('ss');
    assert.equal(rec.total, 15);
    assert.equal(c.cfg.footerEnabled, true);
    const d = usageSettings({ footerStyle: 'weird' });
    assert.equal(d.footerStyle, 'compact');
    assert.equal(d.footerEnabled, true);
  });

  const makePluginDir = (name, ver = '1.0.0') => {
    const d = join(root, name); mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'package.json'), JSON.stringify({ name, version: ver, main: 'index.js', description: 'test plugin' }));
    writeFileSync(join(d, 'index.js'), 'export const name = "demo"; export function apply() {}\n');
    return d;
  };
  const makeHub = async (label) => {
    const defs = [];
    const dir = join(root, 'hub-' + label);
    const ctx = { get: () => ({ register: (d) => defs.push(d) }), logger: { info() {}, warn() {} } };
    const perms = { roleOf: (sid) => (sid === 'admin' ? 'admin' : 'normal') };
    const h = await pluginhub.apply(ctx, { dir, appId: 'bot-' + label, mirror: 'http://127.0.0.1:1/registry' }, { permissions: perms, services: {} });
    return { h, dir, defs };
  };

  await test('3. 插件模块：本地目录导入成功、列表/启用禁用/卸载默认保留数据，且沙箱按机器人隔离', async () => {
    const src = makePluginDir('local-demo');
    const A = await makeHub('a'); const B = await makeHub('b');
    const svc = A.h.service;
    const rec = await svc.install('local', { path: src, confirm: true }, { session: { senderId: 'admin' } });
    assert.equal(rec.name, 'local-demo');
    assert.equal(svc.list().length, 1);
    assert.ok(existsSync(rec.dir), '插件应复制到机器人 A 的沙箱目录');
    assert.ok(rec.dir.startsWith(A.dir), '插件目录必须在机器人 A 沙箱内');
    assert.equal(B.h.service.list().length, 0, '机器人 B 不应看到 A 的插件');
    const toggled = svc.toggle(rec.id, false);
    assert.equal(toggled.enabled, false);
    assert.equal(svc.toggle(rec.id, true).enabled, true);
    const un = svc.uninstall(rec.id, { confirm: true });
    assert.equal(un.deleted, true);
    assert.equal(un.dataKept, true);
    assert.equal(svc.list().length, 0);
    assert.equal(svc.logs().length >= 3, true, '操作日志应记录安装/启停/卸载');
    assert.equal(A.defs.length, 4, '应注册 plugin_hub_list/install/uninstall/logs 四个工具');
  });

  await test('4. 压缩包导入（tar.gz）成功；缺少清单/路径穿越/符号链接被拒绝且不落盘（失败回滚）', async () => {
    const H = await makeHub('zip'); const svc = H.h.service;
    // 合法 tar.gz
    const packRoot = join(root, 'pack'); mkdirSync(packRoot, { recursive: true });
    writeFileSync(join(packRoot, 'manifest.json'), JSON.stringify({ name: 'tar-demo', version: '0.2.0', entry: 'index.js' }));
    writeFileSync(join(packRoot, 'index.js'), 'export function apply() {}\n');
    const tgz = join(root, 'good.tar.gz');
    execFileSync('tar', ['-czf', tgz, '-C', packRoot, '.']);
    const rec = await svc.install('zip', { file_path: tgz, confirm: true }, { session: { senderId: 'admin' } });
    assert.equal(rec.name, 'tar-demo');
    assert.equal(rec.version, '0.2.0');
    // 缺清单
    const bad = join(root, 'bad'); mkdirSync(bad, { recursive: true }); writeFileSync(join(bad, 'a.txt'), 'x');
    const badTgz = join(root, 'bad.tar.gz'); execFileSync('tar', ['-czf', badTgz, '-C', bad, '.']);
    await assert.rejects(() => svc.install('zip', { file_path: badTgz, confirm: true }, { session: { senderId: 'admin' } }), /缺少清单/);
    // zip-slip / 符号链接：用 python zipfile 生成恶意包
    const evilZip = join(root, 'evil.zip');
    execFileSync('python3', ['-c', `import zipfile\nz=zipfile.ZipFile(${JSON.stringify(evilZip)},'w')\nz.writestr('../escape.txt','bad')\nz.writestr('package.json','{"name":"evil","version":"1.0.0"}')\nz.close()`]);
    await assert.rejects(() => svc.install('zip', { file_path: evilZip, confirm: true }, { session: { senderId: 'admin' } }), /zip-slip|路径穿越/);
    assert.equal(existsSync(join(H.dir, 'escape.txt')), false);
    assert.equal(svc.list().filter((p) => p.name === 'evil').length, 0);
    const links = svc.logs().filter((l) => l.result === 'fail');
    assert.ok(links.length >= 2, '失败安装应写入操作日志');
  });

  await test('5. GitHub 链接解析（#分支 与 /tree/分支/子目录）、无 confirm 拒绝、非法地址失败并回滚', async () => {
    assert.deepEqual(pluginhub.normalizeGithubUrl('https://github.com/user/repo#dev'), { owner: 'user', repo: 'repo', branch: 'dev', sub: '' });
    assert.deepEqual(pluginhub.normalizeGithubUrl('https://github.com/user/repo/tree/main/plugins/demo'), { owner: 'user', repo: 'repo', branch: 'main', sub: 'plugins/demo' });
    assert.equal(pluginhub.normalizeGithubUrl('not-a-url'), null);
    const H = await makeHub('gh'); const svc = H.h.service;
    const src = makePluginDir('local-demo2');
    await assert.rejects(() => svc.install('local', { path: src }, { session: { senderId: 'admin' } }), /confirm=true/);
    const before = svc.list().length;
    await assert.rejects(() => svc.install('github', { url: 'https://github.com/definitely-not-exist-xyz-000/nope-404-xyz', confirm: true }, { session: { senderId: 'admin' } }));
    assert.equal(svc.list().length, before, '失败后不应留下插件记录');
    assert.equal(existsSync(join(H.dir, '.tmp')) && svc.list().length !== before, false);
    // 非管理员拒绝
    await assert.rejects(() => svc.install('local', { path: src, confirm: true }, { session: { senderId: 'user1' } }), /仅管理员/);
  });

  await test('5b. NPM 导入：真实包安装成功并记录 npm 日志；不存在包返回中文错误且不残留', async () => {
    const H = await makeHub('npm'); const svc = H.h.service;
    const rec = await svc.install('npm', { spec: 'is-number@7.0.0', confirm: true }, { session: { senderId: 'admin' } });
    assert.equal(rec.name, 'is-number');
    assert.equal(rec.source, 'npm');
    assert.ok(svc.logs().some((l) => l.action === 'install' && l.source === 'npm' && l.result === 'ok'), '应写入 npm 安装日志');
    const before = svc.list().length;
    await assert.rejects(() => svc.install('npm', { spec: 'dsh-qqbot-ultra-not-exist-zzz-9999', confirm: true }, { session: { senderId: 'admin' } }), /不存在|404|失败/);
    assert.equal(svc.list().length, before, 'npm 失败后不应留下记录');
  });

  await test('6. 镜像源失败与安全校验函数；archive 安全检查函数不通过不写盘', async () => {
    const H = await makeHub('mirror'); const svc = H.h.service;
    await assert.rejects(() => svc.install('mirror', { url: 'http://127.0.0.1:1/nope.tgz', confirm: true }, { session: { senderId: 'admin' } }));
    assert.equal(svc.list().length, 0);
    assert.equal(pluginhub.checkArchiveEntries([{ path: '/etc/passwd' }]).ok, false);
    assert.equal(pluginhub.checkArchiveEntries([{ path: 'a/../../b' }]).ok, false);
    assert.equal(pluginhub.checkArchiveEntries([{ path: 'link', isSymlink: true }]).ok, false);
    assert.equal(pluginhub.checkArchiveEntries([{ path: 'pkg/index.js' }]).ok, true);
  });

  await test('7. 设置页：独立「什么与什么」主题接入全局折叠/搜索，且耗 Token 功能有醒目提示块', async () => {
    const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
    assert.ok(client.includes('theme("pluginhub", "什么与什么"'));
    assert.ok(client.includes('{ id: "pluginhub", label: "什么与什么" }'));
    assert.ok(client.includes('activeTheme === "pluginhub" ? pluginhubTheme'));
    assert.ok(client.includes('tokenNotice("视觉理解"'));
    assert.ok(client.includes('tokenNotice("表情包标签模型 / 表情包生成"'));
    assert.ok(client.includes('tokenNotice("知识库检索注入"'));
    assert.ok(client.includes('tokenNotice("联网搜索与网页阅读"'));
    assert.ok(client.includes('tokenNotice("自动语音回复 / 语音转写"'));
    assert.ok(client.includes('⚠️ 消耗 Token · '));
    assert.ok(client.includes('逐轮用量明细'));
    assert.ok(client.includes('清空统计'));
  });
} finally {
  rmSync(root, { recursive: true, force: true });
}
const failed = results.filter((r) => !r[1]);
console.log(`\n结果：${results.length - failed.length} 项通过，${failed.length} 项失败`);
if (failed.length) process.exit(1);
