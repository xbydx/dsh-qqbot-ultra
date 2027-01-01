// v0.52.0 bugfix 专项回归测试（配套 [v0.52-bugfix] 代码注释）
// 全部测试在临时目录执行，镜像源/超限测试只使用本地 127.0.0.1 临时 HTTP 服务，不访问外网。
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import { UsageTracker, resolveSettings as usageSettings, apply as usageApply } from './lib/extras/usage/index.js';
import * as pluginhub from './lib/extras/pluginhub/index.js';
import { createBindRpcHandler } from './lib/setup/bind-routes.js';
import { BIND_METHODS } from './lib/shared/rpc-protocol.js';

const results = [];
async function test(name, fn) {
  try { await fn(); results.push([name, true]); console.log(`  ✅ ${name}`); }
  catch (err) { results.push([name, false, err]); console.log(`  ❌ ${name}: ${err?.stack || err?.message || err}`); }
}

const root = mkdtempSync(join(tmpdir(), 'qqbot-v052-bugfix-'));
const adminExec = { session: { senderId: 'admin' } };
const trustedExec = { trustedAdmin: true };

const makePluginDir = (name, ver = '1.0.0') => {
  const d = join(root, name);
  mkdirSync(join(d, 'src'), { recursive: true });
  writeFileSync(join(d, 'package.json'), JSON.stringify({ name, version: ver, main: 'index.js' }));
  writeFileSync(join(d, 'index.js'), 'export function apply() {}\n');
  writeFileSync(join(d, 'src', 'util.js'), 'export const x = 1;\n');
  return d;
};

const makeZip = (zipPath, baseDir) => {
  execFileSync('python3', ['-c', [
    'import os, sys, zipfile',
    'zp, base = sys.argv[1], sys.argv[2]',
    'with zipfile.ZipFile(zp, "w") as z:',
    '    for root, _, files in os.walk(base):',
    '        for f in files:',
    '            full = os.path.join(root, f)',
    '            arc = os.path.relpath(full, base).replace(os.sep, "/")',
    '            z.write(full, arc)',
  ].join('\n'), zipPath, baseDir]);
};

const makeHub = async (label) => {
  const defs = [];
  const dir = join(root, 'hub-' + label);
  const ctx = { get: () => ({ register: (d) => defs.push(d) }), logger: { info() {}, warn() {} } };
  const perms = { roleOf: (sid) => (sid === 'admin' ? 'admin' : sid === 'ghost-role' ? undefined : 'normal') };
  const h = await pluginhub.apply(ctx, { dir, appId: 'bot-' + label, mirror: 'http://127.0.0.1:1/registry', timeoutMs: 20000 }, { permissions: perms, services: {} });
  return { h, dir, defs, svc: h.service };
};

try {
  await test('B1. 压缩包根目录直接含 package.json + 单一 src/ 目录时不再误判缺清单（tar.gz 与 zip 均支持）', async () => {
    const src = makePluginDir('bf-root-src');
    const tgz = join(root, 'root-src.tar.gz');
    execFileSync('tar', ['-czf', tgz, '-C', src, '.']);
    const zp = join(root, 'root-src.zip');
    makeZip(zp, src);
    const H1 = await makeHub('arch-tar');
    const r1 = await H1.svc.install('zip', { file_path: tgz, confirm: true }, adminExec);
    assert.equal(r1.name, 'bf-root-src');
    const H2 = await makeHub('arch-zip');
    const r2 = await H2.svc.install('zip', { file_path: zp, confirm: true }, adminExec);
    assert.equal(r2.name, 'bf-root-src');
    // 单层外层目录包仍然兼容
    const outerBase = join(root, 'outer-wrap');
    mkdirSync(join(outerBase, 'pkg-outer'), { recursive: true });
    const innerSrc = makePluginDir('inner-outer-pkg');
    execFileSync('cp', ['-r', innerSrc + '/.', join(outerBase, 'pkg-outer')]);
    const zpOuter = join(root, 'outer-wrap.zip');
    makeZip(zpOuter, outerBase);
    const H3 = await makeHub('arch-outer');
    const r3 = await H3.svc.install('zip', { file_path: zpOuter, confirm: true }, adminExec);
    assert.equal(r3.name, 'inner-outer-pkg');
  });

  await test('B2. tar 符号链接「先建链接再写文件」越界攻击在解压前被拒绝，沙箱外不被写入', async () => {
    const outside = join(root, 'outside-target');
    mkdirSync(outside, { recursive: true });
    const evilTar = join(root, 'evil-sym.tar.gz');
    execFileSync('python3', ['-c', [
      'import sys, tarfile, io',
      'out, outside = sys.argv[1], sys.argv[2]',
      'with tarfile.open(out, "w:gz") as tf:',
      '    d = b\'{"name":"evil","version":"1.0.0"}\'',
      '    m = tarfile.TarInfo("package.json"); m.size = len(d); tf.addfile(m, io.BytesIO(d))',
      '    s = tarfile.TarInfo("linkdir"); s.type = tarfile.SYMTYPE; s.linkname = outside; tf.addfile(s)',
      '    b = b"PWNED"',
      '    f = tarfile.TarInfo("linkdir/pwn.txt"); f.size = len(b); tf.addfile(f, io.BytesIO(b))',
    ].join('\n'), evilTar, outside]);
    // 直接验证列表解析能准确拿到「链接名」而不是「链接目标」
    const listed = await pluginhub.listTarEntries(evilTar);
    assert.ok(listed.some((e) => e.isSymlink && e.path === 'linkdir'), 'listTarEntries 必须识别出 linkdir 为符号链接');
    const H = await makeHub('evil-tar');
    await assert.rejects(() => H.svc.install('zip', { file_path: evilTar, confirm: true }, adminExec), /符号链接/);
    assert.equal(existsSync(join(outside, 'pwn.txt')), false, '沙箱外绝不能被穿透写入');
    assert.equal(H.svc.list().length, 0, '失败安装不得留下插件记录');
    const tmpDir = join(H.dir, '.tmp');
    assert.equal(existsSync(tmpDir) ? readdirSync(tmpDir).length : 0, 0, '.tmp 临时目录必须清理干净');
  });

  await test('B3. tar 硬链接与带空格的 zip 符号链接也被拒绝', async () => {
    const hardTar = join(root, 'evil-hard.tar.gz');
    execFileSync('python3', ['-c', [
      'import sys, tarfile, io',
      'out = sys.argv[1]',
      'with tarfile.open(out, "w:gz") as tf:',
      '    d = b\'{"name":"hardtest","version":"1.0.0"}\'',
      '    m = tarfile.TarInfo("package.json"); m.size = len(d); tf.addfile(m, io.BytesIO(d))',
      '    h = tarfile.TarInfo("hard.txt"); h.type = tarfile.LNKTYPE; h.linkname = "package.json"; tf.addfile(h)',
    ].join('\n'), hardTar]);
    const H = await makeHub('evil-links');
    await assert.rejects(() => H.svc.install('zip', { file_path: hardTar, confirm: true }, adminExec), /符号链接/);

    const symZip = join(root, 'space-link.zip');
    execFileSync('python3', ['-c', [
      'import sys, zipfile',
      'zp = sys.argv[1]',
      'with zipfile.ZipFile(zp, "w") as z:',
      '    zi = zipfile.ZipInfo("evil link with spaces", (2026,1,1,0,0,0))',
      '    zi.external_attr = 0o120777 << 16',
      '    zi.create_system = 3',
      '    z.writestr(zi, "/etc/passwd")',
      '    z.writestr("package.json", "{\\"name\\":\\"z\\",\\"version\\":\\"1.0.0\\"}")',
    ].join('\n'), symZip]);
    await assert.rejects(() => H.svc.install('zip', { file_path: symZip, confirm: true }, adminExec), /符号链接/);
  });

  await test('B4. 权限 fail-closed：空会话/未知角色不能安装，toggle/uninstall/update 传 exec 时强制校验管理员', async () => {
    const H = await makeHub('perm');
    const src = makePluginDir('perm-demo');
    await assert.rejects(() => H.svc.install('local', { path: src, confirm: true }), /仅管理员/);
    await assert.rejects(() => H.svc.install('local', { path: src, confirm: true }, { session: { senderId: '   ' } }), /仅管理员/);
    await assert.rejects(() => H.svc.install('local', { path: src, confirm: true }, { session: { senderId: 'normal1' } }), /仅管理员/);
    await assert.rejects(() => H.svc.install('local', { path: src, confirm: true }, { session: { senderId: 'ghost-role' } }), /仅管理员/, '角色查询返回 undefined 时也不得放行');
    // 本机设置页 RPC 的可信内部上下文可正常安装
    const rec = await H.svc.install('local', { path: src, confirm: true }, trustedExec);
    await assert.rejects(async () => H.svc.toggle(rec.id, false, { session: { senderId: 'normal1' } }), /仅管理员/);
    assert.equal(H.svc.list()[0].enabled, true, '越权 toggle 不得生效');
    assert.equal(H.svc.toggle(rec.id, false, trustedExec).enabled, false);
    await assert.rejects(async () => H.svc.uninstall(rec.id, { confirm: true }, { session: { senderId: 'normal1' } }), /仅管理员/);
    await assert.rejects(async () => H.svc.update(rec.id, { session: { senderId: 'normal1' } }), /仅管理员/);
    assert.equal(H.svc.list().length, 1);
  });

  await test('B5. 卸载删除目录有沙箱边界保护：清单里 dir 指向沙箱外也不删除外部目录', async () => {
    const H = await makeHub('safe-del');
    const outsideKeep = join(root, 'must-not-delete');
    mkdirSync(outsideKeep, { recursive: true });
    writeFileSync(join(outsideKeep, 'keep.txt'), 'safe');
    H.h.__testing.store.plugins.push({ id: 'tampered', name: 'tampered', version: '1.0.0', source: 'local', enabled: true, dir: outsideKeep, installedAt: Date.now() });
    const r = H.svc.uninstall('tampered', { confirm: true, deleteData: true }, trustedExec);
    assert.equal(r.deleted, true);
    assert.equal(existsSync(join(outsideKeep, 'keep.txt')), true, '沙箱外目录绝不能被 uninstall 删除');
  });

  await test('B6. update 修复：锁版本 npm 包按包名更新、GitHub 保留原分支、权限上下文透传', async () => {
    const H = await makeHub('update');
    H.h.__testing.store.plugins.push(
      { id: 'u-npm', name: 'is-number', version: '6.0.0', source: 'npm', sourceUrl: 'is-number@6.0.0', enabled: true, dir: '', installedAt: 1 },
      { id: 'u-gh', name: 'ghdemo', version: '1.0.0', source: 'github', sourceUrl: 'https://github.com/u/ghdemo', branch: 'dev', enabled: true, dir: '', installedAt: 1 },
    );
    const calls = [];
    const origInstall = H.svc.install;
    H.svc.install = async (kind, args, exec) => { calls.push({ kind, args, exec }); return { kind, args }; };
    try {
      await H.svc.update('u-npm', trustedExec);
      await H.svc.update('u-gh', trustedExec);
    } finally { H.svc.install = origInstall; }
    assert.equal(calls[0].kind, 'npm');
    assert.equal(calls[0].args.spec, 'is-number', 'npm 更新应去掉 @6.0.0 锁版本号而不是重包装旧版本');
    assert.equal(calls[0].exec.trustedAdmin, true, 'update 必须透传 exec');
    assert.equal(calls[1].kind, 'github');
    assert.equal(calls[1].args.branch, 'dev', 'GitHub 更新应保留原分支');
  });

  await test('B7. 镜像源 URL 正则不再误判含 npmmirror.com 查询参数的 zip 链接，且带 ?query 的 zip 正确按 zip 解压', async () => {
    const src = makePluginDir('mirror-zip-pkg');
    const zp = join(root, 'mirror-pkg.zip');
    makeZip(zp, src);
    const zipBytes = readFileSync(zp);
    const server = http.createServer((req, res) => {
      if (req.url.startsWith('/huge.zip')) {
        res.writeHead(200, { 'Content-Length': String(300 * 1024 * 1024), 'Content-Type': 'application/zip' });
        res.write(Buffer.alloc(1024)); // 故意不写完整，客户端应只凭 Content-Length 头立即拒绝并释放连接
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/zip' });
      res.end(zipBytes);
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const H = await makeHub('mirror-http');
      const rec = await H.svc.install('mirror', { url: `${base}/pkg.zip?token=npmmirror.com`, confirm: true }, adminExec);
      assert.equal(rec.name, 'mirror-zip-pkg');
      await assert.rejects(() => H.svc.install('mirror', { url: `${base}/huge.zip`, confirm: true }, adminExec), /超过大小上限/);
      assert.equal(H.svc.list().length, 1, '超限下载失败后不得新增记录');
    } finally {
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
    }
  });

  await test('B8. 并发本地安装串行执行，两个不同插件都成功且不丢记录', async () => {
    const H = await makeHub('concurrent');
    const d1 = makePluginDir('concurrent-a');
    const d2 = makePluginDir('concurrent-b');
    await Promise.all([
      H.svc.install('local', { path: d1, confirm: true }, adminExec),
      H.svc.install('local', { path: d2, confirm: true }, adminExec),
    ]);
    const onDisk = JSON.parse(readFileSync(join(H.dir, 'installed.json'), 'utf8')).plugins.map((p) => p.name).sort();
    assert.deepEqual(onDisk, ['concurrent-a', 'concurrent-b']);
  });

  await test('U1. 用量数值归一化：字符串/NaN/负数不会拼坏或污染日桶与逐轮合计', async () => {
    const dir = join(root, 'usage-num');
    const t = new UsageTracker({ cfg: usageSettings({ dir, appId: 'bot-u' }) });
    t.record({ input: '120', output: '30', reasoning: 'oops', cacheRead: NaN, cacheWrite: -5, model: 'm', sessionId: 's1', turn: 1 });
    t.record({ input: 10, output: 5, model: 'm', sessionId: 's1', turn: 2 });
    const sum = t.summarize('today');
    assert.equal(sum.total.requests, 2);
    assert.equal(sum.total.input, 130, 'input 必须数值相加而不是字符串拼接');
    assert.equal(sum.total.output, 35);
    const turns = t.turns({ limit: 10 });
    assert.equal(turns.length, 2);
    assert.equal(turns[1].total, 120 + 30, '无效 reasoning/cache 清洗为 0 后合计保持干净');
  });

  await test('U2. usage_reset_today 同步清除今日逐轮明细但保留昨日；clearAll 同时重置预算告警状态', async () => {
    const defs = [];
    const dir = join(root, 'usage-reset');
    const deps = { manager: {} };
    const fakeCtx = { get: () => ({ register: (d) => defs.push(d) }), logger: { info() {}, warn() {} } };
    usageApply(fakeCtx, { dir, appId: 'bot-u2' }, deps);
    const t = deps.manager.usageTracker;
    const yest = new Date(); yest.setDate(yest.getDate() - 1);
    t.record({ input: 50, output: 10, model: 'm', at: yest.getTime() });
    t.record({ input: 100, output: 20, model: 'm' });
    assert.equal(t.turns({ limit: 10 }).length, 2);
    const resetDef = defs.find((d) => d.name === 'usage_reset_today');
    assert.ok(resetDef, '应注册 usage_reset_today 工具');
    await resetDef.execute({ confirm: false });
    assert.equal(t.turns({ limit: 10 }).length, 2, '未确认不应清空');
    await resetDef.execute({ confirm: true });
    const left = t.turns({ limit: 10 });
    assert.equal(left.length, 1, '今日逐轮明细应随今日汇总一起清空');
    assert.equal(left[0].input, 50, '昨日逐轮明细应保留');
    assert.equal(t.summarize('today').total.requests, 0);

    t.clearAll();
    assert.equal(t.load().records.length, 0);
    assert.deepEqual(t.load().days, {});
    t.load(); // reload clean
    // 人为写入告警标记后 clearAll 应一并清空
    const s = t.load(); s.alerts = { lastDaily: '2000-01-01', lastMonthly: '2000-01' }; t.save(s);
    t.clearAll();
    assert.deepEqual(t.load().alerts, {}, 'clearAll 应重置预算告警去重标记');
  });

  await test('B9. bind-routes unbind 校验 appId：目标与当前 profile 绑定不一致时拒绝且不解绑', async () => {
    let calls = 0;
    const handler = createBindRpcHandler(null, {}, {
      boundAppId: () => 'main-app-id',
      onUnbind: () => { calls += 1; return { persisted: true }; },
    });
    const bad = await handler(BIND_METHODS.unbind, { appId: 'extra-app-id' });
    assert.equal(bad.ok, false, '副号目标调用主号解绑端点必须返回失败');
    assert.equal(calls, 0, 'appId 不匹配时绝不能触发解绑');
    const good = await handler(BIND_METHODS.unbind, { appId: 'main-app-id' });
    assert.equal(good.ok, true);
    assert.equal(calls, 1);
  });

  await test('B10. client.js 静态检查：无 required 原生气泡、rebind 走确认弹窗、插件面板无 window.confirm 且超时放宽', async () => {
    const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
    assert.ok(!client.includes('required: true'), '不应残留 required: true');
    assert.ok(client.includes('noValidate: true'), '表单应设置 noValidate');
    assert.ok(client.includes('rpcCall(BIND_RPC_ENDPOINT, BIND_METHODS.unbind, { appId })'));
    const rebindIdx = client.indexOf('conn?.rebind ?');
    assert.ok(rebindIdx > 0);
    assert.ok(client.slice(rebindIdx, rebindIdx + 350).includes('onClick: () => setConfirmUnbind(true)'));
    const hubStart = client.indexOf('function PluginHubPanel(');
    const hubEnd = client.indexOf('/** v0.19.0：AI 知识库文件管理面板', hubStart);
    const hubCode = client.slice(hubStart, hubEnd);
    assert.ok(!hubCode.includes('window.confirm('), '插件中心不应再用 window.confirm');
    assert.ok(hubCode.includes('pendingUninstall') && hubCode.includes('pendingUpdate'));
    assert.ok(hubCode.includes('600000'));
  });
} finally {
  rmSync(root, { recursive: true, force: true });
}

const failed = results.filter((r) => !r[1]);
console.log(`\nbugfix 专项结果：${results.length - failed.length} 项通过，${failed.length} 项失败`);
if (failed.length) process.exit(1);
