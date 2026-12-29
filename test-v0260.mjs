// v0.31.0 测试：夸克网盘改为内置官方 quarkclouddrive Skill CLI（官方 OAuth 授权、官方接口浏览/下载）
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.31.0 夸克网盘官方 Skill 接入测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const cloudSrc = readFileSync(new URL('./lib/extras/knowledge/cloud.js', import.meta.url), 'utf8');
const protocolSrc = readFileSync(new URL('./lib/shared/rpc-protocol.js', import.meta.url), 'utf8');
const rpcSrc = readFileSync(new URL('./lib/host/knowledge-rpc.js', import.meta.url), 'utf8');

await test('1. 版本三处一致为 0.31.0', async () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.31.0');
    assert.equal(PLUGIN_VERSION, '0.31.0');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.31.0"'));
});

await test('2. 内置官方夸克网盘 Skill 脚本，移除 Cookie 网页版接口', async () => {
    const mod = await import('./lib/extras/knowledge/cloud.js');
    assert.ok(existsSync(mod.__testing.QUARKCLOUD_CLI), '缺少官方 quark-drive.cjs');
    assert.ok(existsSync(join(mod.__testing.QUARKCLOUD_SCRIPTS_DIR, 'hash-worker.cjs')), '缺少 hash-worker.cjs');
    assert.ok(!cloudSrc.includes('drive-pc.quark.cn'), '不应再调用网页版 Cookie 接口');
    assert.ok(!cloudSrc.includes('Cookie: quarkCookie'), '不应再使用 Cookie 鉴权');
    assert.ok(cloudSrc.includes("['browse', '--parent-fid', fid"), '浏览应调用官方 CLI browse');
    assert.ok(cloudSrc.includes("['download', '--fid', fid"), '下载应调用官方 CLI download');
    assert.ok(cloudSrc.includes("['login', '--token', token]"), '授权码登录应调用官方 CLI login --token');
    assert.ok(cloudSrc.includes("['get-user-info']"), '授权状态应调用官方 CLI get-user-info');
    assert.ok(cloudSrc.includes('quarkcloud-home'), '官方 CLI 凭据需按机器人隔离');
});

await test('3. 保存夸克网盘不再要求 Cookie，且不会保存密码', async () => {
    const mod = await import('./lib/extras/knowledge/cloud.js');
    const p = (mod.DRIVE_PROVIDERS || []).find((x) => x.id === 'quark');
    assert.ok(p && /官方 Skill/.test(p.label));
    const dir = mkdtempSync(join(tmpdir(), 'qqbot-quark-test-'));
    try {
        const d1 = mod.saveDrive({ dir }, { provider: 'quark', name: '夸克' });
        assert.equal(d1.provider, 'quark');
        assert.equal(d1.password, undefined);
        assert.equal(d1.passwordSet, false);
        assert.ok(d1.target.includes('官方 Skill'));
        const raw = JSON.parse(readFileSync(join(dir, 'drives.json'), 'utf8'));
        assert.equal(raw.drives[0].password, '');
        // 旧版本地配置里的 Cookie 在重新保存时被清空
        const d2 = mod.saveDrive({ dir }, { id: d1.id, provider: 'quark', name: '夸克改名', password: 'old-cookie-value-123456' });
        assert.equal(d2.name, '夸克改名');
        assert.equal(JSON.parse(readFileSync(join(dir, 'drives.json'), 'utf8')).drives[0].password, '');
        assert.equal(mod.listDrives({ dir })[0].passwordSet, false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

await test('4. 纯函数：官方 browse 返回项转换（file_type=0 文件夹、大小/时间、文件夹优先）', async () => {
    const mod = await import('./lib/extras/knowledge/cloud.js');
    const list = mod.__testing.quarkEntriesFromList([
        { fid: 'f1', filename: 'b.pdf', file_type: '1', category: 4, size: 1234, updated_at: 1700000000000 },
        { fid: 'd1', filename: '资料夹', file_type: '0', category: 0, size: 0, updated_at: 1700000001000 },
        { fid: 'a1', filename: 'a.txt', file_type: '1', size: 10 },
        { fid: 'bad', filename: '' },
        null,
    ]);
    assert.equal(list.length, 3);
    assert.equal(list[0].name, '资料夹');
    assert.equal(list[0].isDir, true);
    assert.equal(list[0].path, 'd1');
    assert.equal(list[1].name, 'a.txt');
    assert.equal(list[1].isDir, false);
    assert.equal(list.find((x) => x.path === 'f1').size, 1234);
    assert.equal(list.find((x) => x.path === 'f1').mtime, 1700000000000);
});

await test('5. 解析官方授权链接（verbose 日志 / 命令行提示两种格式）', async () => {
    const mod = await import('./lib/extras/knowledge/cloud.js');
    const url = 'https://pan.quark.cn/open/v1/oauth/agent?device_id=abc&agent_id=doubao#/agent-oauth';
    assert.equal(mod.__testing.extractQuarkAuthUrl(`{"data":{"authorize_page_url":"${url}"}}`), url);
    assert.equal(mod.__testing.extractQuarkAuthUrl(`已取消等待授权。🔗 [前往授权]${url}\n`), url);
    assert.equal(mod.__testing.extractQuarkAuthUrl('nothing'), '');
});

await test('6. 未授权状态、获取官方授权链接/二维码、无效授权码提示（真实官方 CLI）', async () => {
    const mod = await import('./lib/extras/knowledge/cloud.js');
    const dir = mkdtempSync(join(tmpdir(), 'qqbot-quark-live-'));
    try {
        const st = await mod.quarkAuth({ dir }, 'status');
        assert.equal(st.authorized, false);
        assert.equal(st.status, 'AUTH_REQUIRED');
        const started = await mod.quarkAuth({ dir }, 'start');
        assert.equal(started.authorized, false);
        assert.ok(/^https:\/\/pan\.quark\.cn\/open\/v1\/oauth\/agent\?/.test(started.authPageUrl), started.authPageUrl);
        assert.ok(started.authPageUrl.includes('agent_id=doubao'));
        let hasQrcode = true;
        try { createRequire(import.meta.url)('qrcode'); } catch { hasQrcode = false; }
        if (hasQrcode) assert.ok(started.qrImageDataUri.startsWith('data:image/svg+xml;base64,'), '应生成二维码 data URI');
        else assert.equal(typeof started.qrImageDataUri, 'string');
        const homeDir = join(dir, 'quarkcloud-home');
        assert.ok(existsSync(homeDir), '凭据目录应隔离在机器人知识库目录的 quarkcloud-home 下');
        const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]);
        assert.ok(walk(homeDir).some((f) => f.endsWith('config.json')), '官方 CLI 配置应写入当前机器人的隔离目录');
        assert.ok(!existsSync(new URL('./lib/extras/knowledge/quarkcloud/doubaocloud', import.meta.url)), '官方 CLI 不应向插件安装目录写入配置');
        await assert.rejects(() => mod.quarkAuth({ dir }, 'token', 'badcode'), /授权码已过期|授权码无效/);
        // 未授权时浏览给可读提示，而不是崩溃
        const saved = mod.saveDrive({ dir }, { provider: 'quark', name: '夸克测试' });
        const drive = mod.getDrive({ dir }, saved.id);
        await assert.rejects(() => mod.browseDrive(drive, '', { dir }), /尚未授权|授权已过期/);
        await assert.rejects(() => mod.downloadDriveFile(drive, 'fid123', 50 * 1024 * 1024, { dir }), /尚未授权|授权已过期/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

await test('7. RPC 与客户端接线：drives.quarkAuth + 官方授权链接/二维码/授权码 UI', async () => {
    assert.ok(protocolSrc.includes("drivesQuarkAuth: 'drives.quarkAuth'"));
    assert.ok(client.includes('drivesQuarkAuth: "drives.quarkAuth"'));
    assert.ok(rpcSrc.includes("method === 'drives.quarkAuth'"));
    assert.ok(rpcSrc.includes("await quarkAuth(cfg, action, payload?.code || '')"));
    assert.ok(client.includes('夸克网盘（官方 Skill 授权 · 可浏览下载）'));
    assert.ok(client.includes('quarkAuthAction'));
    assert.ok(client.includes('quarkAuthBox'));
    assert.ok(client.includes('获取授权链接 / 二维码'));
    assert.ok(client.includes('提交授权码'));
    assert.ok(client.includes('quarkPanel'));
    assert.ok(!client.includes('夸克网盘 Cookie'), '设置页不应再有 Cookie 输入框');
    assert.ok(!client.includes('获取 Cookie：浏览器登录 pan.quark.cn'), '设置页不应再引导复制 Cookie');
    assert.ok(client.includes('driveForm.provider !== "cmcloud" && driveForm.provider !== "quark"'));
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) { for (const f of failures) console.error(f.err); process.exit(1); }