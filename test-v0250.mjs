// v0.35.0 测试：网盘接入新增中国移动云盘（内置官方 cm-cloud-manage Skill CLI）
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.35.0 中国移动云盘网盘接入测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const cloudSrc = readFileSync(new URL('./lib/extras/knowledge/cloud.js', import.meta.url), 'utf8');
const rpcSrc = readFileSync(new URL('./lib/host/knowledge-rpc.js', import.meta.url), 'utf8');
const protocolSrc = readFileSync(new URL('./lib/shared/rpc-protocol.js', import.meta.url), 'utf8');

await test('1. 版本三处一致为 0.35.0', async () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.56.1');
    assert.equal(PLUGIN_VERSION, '0.56.1');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.56.1"'));
});

await test('2. 内置官方 Skill 脚本与依赖齐全（去掉了 __pycache__）', async () => {
    const base = new URL('./lib/extras/knowledge/cmcloud/', import.meta.url);
    for (const rel of ['scripts/cm_cloud_auth_api.py', 'scripts/cm_cloud_files_api.py', 'scripts/cm_cloud_cli_api.py', 'scripts/cm_cloud_operation_api.py', 'scripts/core_main.py', 'IDaaS_AUT_KMS_v3.1.1']) {
        assert.ok(existsSync(new URL(rel, base)), `缺少 ${rel}`);
    }
});

await test('3. cloud.js 注册 cmcloud 提供商，保存网盘不强制 target，并导出授权/浏览/下载', async () => {
    const mod = await import('./lib/extras/knowledge/cloud.js');
    const p = (mod.DRIVE_PROVIDERS || []).find((x) => x.id === 'cmcloud');
    assert.ok(p, 'DRIVE_PROVIDERS 缺少 cmcloud');
    assert.ok(p.label.includes('中国移动云盘'));
    assert.ok(typeof mod.cmcloudAuth === 'function');
    const dir = mkdtempSync(join(tmpdir(), 'qqbot-cm-test-'));
    try {
        const drive = mod.saveDrive({ dir }, { provider: 'cmcloud', name: '我的移动云盘', target: '' });
        assert.equal(drive.provider, 'cmcloud');
        assert.ok(drive.target.includes('个人云'));
        const list = mod.listDrives({ dir });
        assert.equal(list.length, 1);
        assert.equal(list[0].provider, 'cmcloud');
        // 非 cmcloud 仍然强制 target
        assert.throws(() => mod.saveDrive({ dir }, { provider: 'webdav', name: 'x', target: '' }), /请填写/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
    assert.ok(cloudSrc.includes("browseCmcloud(cfg, path)"));
    assert.ok(cloudSrc.includes("cmcloud' )") || cloudSrc.includes("provider === 'cmcloud'"));
    assert.ok(cloudSrc.includes("HOME: home"));
});

await test('4. RPC 与客户端接线：drives.cmcloudAuth + cfg 透传 + 二维码/链接 UI', async () => {
    assert.ok(protocolSrc.includes("drivesCmcloudAuth: 'drives.cmcloudAuth'"));
    assert.ok(client.includes('drivesCmcloudAuth: "drives.cmcloudAuth"'));
    assert.ok(rpcSrc.includes("method === 'drives.cmcloudAuth'"));
    assert.ok(rpcSrc.includes('await cmcloudAuth(cfg, action)'));
    assert.ok(rpcSrc.includes('await testDrive(drive, cfg)'));
    assert.ok(rpcSrc.includes('await browseDrive(drive, payload?.path || \'\', cfg)'));
    assert.ok(rpcSrc.includes('downloadDriveFile(drive, remotePath, MAX_DRIVE_FILE_BYTES, cfg)'));
    assert.ok(client.includes('中国移动云盘（官方 Skill · 不限速）'));
    assert.ok(client.includes('获取授权链接 / 二维码'));
    assert.ok(client.includes('我已完成授权'));
    assert.ok(client.includes('qrImageDataUri'));
    assert.ok(client.includes('authPageUrl'));
    assert.ok(client.includes('browse.displayPath || browse.path'));
    assert.ok(client.includes('!showDriveForm && cmcloudPanel ? cmcloudAuthBox() : null'));
});

await test('5. 真实调用 auth login：未授权时返回授权链接 + 二维码，且凭据写入隔离 HOME', async () => {
    const py = spawnSync('python3', ['--version'], { encoding: 'utf8' });
    if (py.status !== 0) { console.log('    （无 python3，跳过真实 CLI 测试）'); return; }
    const mod = await import('./lib/extras/knowledge/cloud.js');
    const dir = mkdtempSync(join(tmpdir(), 'qqbot-cm-live-'));
    try {
        const res = mod.cmcloudAuth({ dir, pythonBin: 'python3' }, 'login');
        assert.equal(res.authorized, false);
        assert.equal(res.status, 'AUTH_REQUIRED');
        assert.ok(res.qrImageDataUri.startsWith('data:image/png;base64,'), '应返回二维码 data URI');
        assert.ok(res.authPageUrl.startsWith('https://'), '应返回授权链接');
        assert.ok(existsSync(join(dir, 'cmcloud-home', '.cmcloud')), '凭据目录应隔离在机器人知识库目录的 cmcloud-home 下');
        // 未授权浏览给出清晰中文引导（不是原始 AUTH_REQUIRED 堆栈）
        const drive = mod.saveDrive({ dir }, { provider: 'cmcloud', name: '移动云盘' });
        await assert.rejects(() => mod.browseDrive(drive, '', { dir, pythonBin: 'python3' }), /尚未授权.*获取授权链接/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

await test('6. 信封解析与错误信息单元测试', async () => {
    const mod = await import('./lib/extras/knowledge/cloud.js');
    const t = mod.__testing.parseCmcloudEnvelope;
    const env = t('[cmcloud-auth] log line\n{"schemaVersion":"1","status":"SUCCESS","data":{"x":1},"error":null,"traceId":"t1"}\n', '', 0);
    assert.equal(env.status, 'SUCCESS');
    assert.equal(env.data.x, 1);
    assert.throws(() => t('not json', 'boom', 2), /返回异常/);
    const e = mod.__testing.cmcloudError({ status: 'AUTH_REQUIRED' });
    assert.ok(e.message.includes('尚未授权'));
    assert.equal(mod.__testing.cmcloudTime('2026-12-29T10:00:00Z'), Date.parse('2026-12-29T10:00:00Z'));
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) { for (const f of failures) console.error(f.err); process.exit(1); }
