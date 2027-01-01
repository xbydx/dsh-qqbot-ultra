// v0.52.0 测试：数据存储位置（本地目录 + 云盘镜像同步 + 云盘断连自动回退本地）+ 配置校验 + 存储中心 UI
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'qqbot-v0400-'));
let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
  catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.stack ?? err}`); }
}
function mockCtx(services = {}) {
  const tools = [];
  const disposers = [];
  const ctx = {
    logger: { info: () => {}, warn: () => {}, error: () => {} },
    get: (name) => name === 'tools' ? { register: (def) => { tools.push(def); return () => {}; } } : services[name],
    effect: (fn) => { const d = fn(); if (typeof d === 'function') disposers.push(d); return () => {}; }
  };
  return { ctx, tools, dispose: () => { for (const d of disposers.splice(0)) { try { d(); } catch { /* ignore */ } } } };
}
async function execTool(defs, name, args = {}, exec = {}) {
  const def = defs.find((d) => d.name === name);
  assert.ok(def, `工具 ${name} 未注册`);
  const out = await def.execute(args, exec);
  return typeof out === 'string' ? out : (out?.text ?? JSON.stringify(out));
}
async function execLatestTool(defs, name, args = {}, exec = {}) {
  const matches = defs.filter((d) => d.name === name);
  const def = matches[matches.length - 1];
  assert.ok(def, `工具 ${name} 未注册`);
  const out = await def.execute(args, exec);
  return typeof out === 'string' ? out : (out?.text ?? JSON.stringify(out));
}

console.log('\n== v0.52.0 数据存储位置测试 ==');

const loc = await import('./lib/shared/data-location.js');
const storageMod = await import('./lib/shared/bot-storage.js');
const pro = await import('./lib/extras/pro/index.js');

await test('1. 版本三处一致为 0.54.0，设置页数据存储位置 UI 与搜索入口齐全', async () => {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, '0.54.0');
  const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
  assert.equal(PLUGIN_VERSION, '0.54.0');
  const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  assert.ok(client.includes('const PLUGIN_VERSION = "0.54.0"'));
  for (const marker of [
    '数据存储位置', '存储方式', '云盘优先（本地热数据 + 自动同步到云盘，云盘连不上自动回退本地）', '仅本地（默认，只保存在本机目录）',
    '本地存储位置（留空使用默认目录）', '云盘存储位置（云盘同步目录 / 挂载路径）', '云盘同步间隔（分钟）',
    'locationMode: "local", localDir: "", cloudDir: "", syncIntervalMinutes: 5', 'proSelect',
    '.imqb-cfg-form select.imqb-cfg-input', 'height: 36px', 'storage_sync', '断连时自动跳过并回退本地继续使用'
  ]) assert.ok(client.includes(marker), `client.js 缺少 ${marker}`);
  // 数据存储位置必须是「存储与缓存清理中心」里的第一个选项，位于启用开关之前
  const blockStart = client.indexOf('subblock("存储与缓存清理中心"');
  const locationPos = client.indexOf('数据存储位置', blockStart);
  const switchPos = client.indexOf('proSwitch("storage", "enabled"', blockStart);
  assert.ok(blockStart > 0 && locationPos > blockStart && switchPos > locationPos, '数据存储位置应排在存储与缓存清理中心最前面');
  const cfg = readFileSync(new URL('./lib/config.js', import.meta.url), 'utf8');
  assert.ok(cfg.includes('locationMode') && cfg.includes('cloudDir') && cfg.includes('syncIntervalMinutes'));
  const routes = readFileSync(new URL('./lib/runtime/config-routes.js', import.meta.url), 'utf8');
  for (const marker of ["locationMode: 'string', localDir: 'string', cloudDir: 'string', syncIntervalMinutes: 'number'", "'pro.storage.syncIntervalMinutes': [1, 1440]", "isStoragePath", "必须是 local 或 cloud"]) {
    assert.ok(routes.includes(marker), `config-routes.js 缺少 ${marker}`);
  }
  assert.ok(existsSync(new URL('./lib/shared/data-location.js', import.meta.url)));
});

await test('2. 配置白名单校验：接受合法存储位置字段，拒绝非法模式/相对路径/越界间隔', async () => {
  const { validateEditableConfigPatch } = await import('./lib/runtime/config-routes.js');
  const ok = validateEditableConfigPatch({ extras: { pro: { storage: {
    enabled: true, autoClean: false, retainDays: 30, intervalHours: 24,
    locationMode: 'cloud', localDir: '  ~/qqbot-data  ', cloudDir: '/mnt/cloud/qqbot-data', syncIntervalMinutes: 15
  } } } });
  assert.equal(ok.extras.pro.storage.locationMode, 'cloud');
  assert.equal(ok.extras.pro.storage.localDir, '~/qqbot-data');
  assert.equal(ok.extras.pro.storage.cloudDir, '/mnt/cloud/qqbot-data');
  assert.equal(ok.extras.pro.storage.syncIntervalMinutes, 15);
  const empty = validateEditableConfigPatch({ extras: { pro: { storage: { locationMode: 'local', localDir: '', cloudDir: '' } } } });
  assert.deepEqual(empty.extras.pro.storage, { locationMode: 'local', localDir: '', cloudDir: '' });
  assert.throws(() => validateEditableConfigPatch({ extras: { pro: { storage: { locationMode: 'nas' } } } }), /必须是 local 或 cloud/);
  assert.throws(() => validateEditableConfigPatch({ extras: { pro: { storage: { localDir: 'relative/path' } } } }), /必须是绝对路径或以 ~ 开头/);
  assert.throws(() => validateEditableConfigPatch({ extras: { pro: { storage: { cloudDir: 'cloud/data' } } } }), /必须是绝对路径或以 ~ 开头/);
  assert.throws(() => validateEditableConfigPatch({ extras: { pro: { storage: { syncIntervalMinutes: 0 } } } }), /必须在 1 到 1440 之间/);
  assert.throws(() => validateEditableConfigPatch({ extras: { pro: { storage: { syncIntervalMinutes: 2000 } } } }), /必须在 1 到 1440 之间/);
  const custom = validateEditableConfigPatch({ extras: { pro: { storage: { localDir: '/srv/qqbot-data', cloudDir: '/mnt/d/qqbot-data' } } } });
  assert.equal(custom.extras.pro.storage.cloudDir, '/mnt/d/qqbot-data');
});

await test('3. 数据存储位置解析 / 路径展开 / 可写探测 / 镜像同步纯函数', async () => {
  const home = join(root, 'home'); mkdirSync(home, { recursive: true });
  assert.equal(loc.expandStoragePath('~/qqbot-data', home), join(home, 'qqbot-data'));
  assert.equal(loc.expandStoragePath('/abs/data', home), '/abs/data');
  assert.equal(loc.expandStoragePath('', home), '');
  assert.equal(loc.isValidStoragePath('~/data'), true);
  assert.equal(loc.isValidStoragePath('/srv/data'), true);
  assert.equal(loc.isValidStoragePath('relative/data'), false);

  const localDir = join(root, 'qqbot-data');
  const cloudDir = join(root, 'cloud-data');
  const l = loc.resolveDataLocation({ locationMode: 'cloud', localDir, cloudDir }, { pluginHome: home, appId: 'app/1' });
  assert.equal(l.mode, 'cloud');
  assert.equal(l.localRoot, localDir);
  assert.equal(l.botLocalDir, join(localDir, 'bots', 'app_1'));
  assert.equal(l.cloudRoot, cloudDir);
  assert.equal(l.botCloudDir, join(cloudDir, 'bots', 'app_1'));
  assert.equal(l.cloudEnabled, true);
  const bad = loc.resolveDataLocation({ locationMode: 'local', localDir: 'rel', cloudDir: 'rel2' }, { pluginHome: home, appId: 'a' });
  assert.ok(bad.localError.includes('绝对路径') && bad.cloudError.includes('绝对路径'));
  assert.equal(bad.localRoot, home);

  // 不存在的云盘根目录：不能自动创建，必须判定不可用（避免云盘断连时误写到本地挂载点空目录）
  const missingCloud = join(root, 'not-mounted-cloud');
  assert.equal(loc.probeCloudRoot(missingCloud).ok, false);
  assert.equal(existsSync(missingCloud), false, '探测云盘根目录不应自动创建目录');
  // 本地目录允许自动创建并探测可写
  const localProbe = loc.probeWritableDir(join(root, 'new-local-dir'), { create: true });
  assert.equal(localProbe.ok, true);
  assert.ok(existsSync(join(root, 'new-local-dir')));
  const fileAsDir = join(root, 'not-a-dir'); writeFileSync(fileAsDir, 'x');
  assert.equal(loc.probeWritableDir(fileAsDir).ok, false);
  assert.equal(loc.probeCloudRoot(fileAsDir).ok, false);

  // 镜像同步：只补缺失/较新的文件、不删除云盘多余文件；未变化跳过
  const src = join(root, 'mirror-src'); const dst = join(root, 'mirror-dst');
  mkdirSync(join(src, 'sub'), { recursive: true });
  writeFileSync(join(src, 'a.txt'), 'one');
  writeFileSync(join(src, 'sub', 'b.txt'), 'two');
  let r = loc.syncDirMirror(src, dst);
  assert.equal(r.ok, true); assert.equal(r.copied, 2); assert.equal(r.skipped, 0);
  assert.equal(readFileSync(join(dst, 'a.txt'), 'utf8'), 'one');
  assert.equal(readFileSync(join(dst, 'sub', 'b.txt'), 'utf8'), 'two');
  writeFileSync(join(dst, 'cloud-only.txt'), 'keep');
  r = loc.syncDirMirror(src, dst);
  assert.equal(r.ok, true); assert.equal(r.copied, 0); assert.equal(r.skipped, 2);
  // 本地更新（大小变化或 mtime 更新）会重新复制
  writeFileSync(join(src, 'a.txt'), 'one-updated');
  const future = new Date(Date.now() + 5000); // 确保本地 mtime 晚于云盘副本
  const { utimesSync } = await import('node:fs');
  utimesSync(join(src, 'a.txt'), future, future);
  r = loc.syncDirMirror(src, dst);
  assert.equal(r.ok, true); assert.equal(r.copied, 1);
  assert.equal(readFileSync(join(dst, 'a.txt'), 'utf8'), 'one-updated');
  assert.equal(readFileSync(join(dst, 'cloud-only.txt'), 'utf8'), 'keep', '镜像不应删除云盘已有额外文件');
  // 修复：同步后保留源文件 mtime，未来时间戳的文件再次同步应为跳过而非反复复制
  r = loc.syncDirMirror(src, dst);
  assert.equal(r.ok, true); assert.equal(r.copied, 0); assert.equal(r.skipped, 2);
  // 子目录无权限读取时不能静默当作成功
  if (process.platform !== 'win32' && typeof process.getuid === 'function' && process.getuid() !== 0) {
    const lockedSrc = join(root, 'locked-src'); const lockedDst = join(root, 'locked-dst');
    mkdirSync(join(lockedSrc, 'locked'), { recursive: true });
    writeFileSync(join(lockedSrc, 'locked', 'secret.txt'), 'x');
    chmodSync(join(lockedSrc, 'locked'), 0o000);
    try {
      const lr = loc.syncDirMirror(lockedSrc, lockedDst);
      assert.equal(lr.ok, false, '读取失败应报告同步失败');
      assert.ok(lr.errors.length > 0);
    } finally { chmodSync(join(lockedSrc, 'locked'), 0o755); }
  }
  // 仅复制缺失文件（恢复/迁移）：不覆盖已存在文件
  const restoreSrc = join(root, 'restore-src'); const restoreDst = join(root, 'restore-dst');
  mkdirSync(join(restoreSrc, 'n'), { recursive: true });
  writeFileSync(join(restoreSrc, 'x.txt'), 'from-cloud');
  writeFileSync(join(restoreSrc, 'n', 'y.txt'), 'from-cloud-y');
  mkdirSync(join(restoreDst, 'n'), { recursive: true });
  writeFileSync(join(restoreDst, 'x.txt'), 'local-newer');
  const cr = loc.copyMissingTree(restoreSrc, restoreDst);
  assert.equal(cr.ok, true); assert.equal(cr.files, 1);
  assert.equal(readFileSync(join(restoreDst, 'x.txt'), 'utf8'), 'local-newer');
  assert.equal(readFileSync(join(restoreDst, 'n', 'y.txt'), 'utf8'), 'from-cloud-y');
});

await test('4. 机器人数据根目录注册表 + 自定义根目录隔离 + core 已接入', async () => {
  const customRoot = join(root, 'custom-root');
  storageMod.setBotDataRoot('custom-bot', customRoot);
  assert.equal(storageMod.getBotDataRoot('custom-bot'), customRoot);
  const d = storageMod.resolveBotDataDir('stickers', 'custom-bot');
  assert.equal(d, join(customRoot, 'bots', 'custom-bot', 'stickers'));
  assert.ok(existsSync(d));
  storageMod.setBotDataRoot('custom-bot', null);
  assert.notEqual(storageMod.getBotDataRoot('custom-bot'), customRoot);
  const core = readFileSync(new URL('./lib/extras/core.js', import.meta.url), 'utf8');
  for (const marker of [
    'prepareDataLocation(extras.pro?.storage ?? {}, { pluginHome: PLUGIN_HOME, appId: config.appId })',
    'setBotDataRoot(config.appId, dataRoot)', 'botDataRoot', 'pluginHome: dataRoot'
  ]) assert.ok(core.includes(marker), `core.js 缺少 ${marker}`);
  assert.ok(!core.includes('botDataDir: join(PLUGIN_HOME'), 'core 的机器人数据目录不应再硬编码 PLUGIN_HOME');
  // bootstrap 必须先应用数据存储位置，再初始化 persona/retry 等按机器人数据目录
  const bootstrap = readFileSync(new URL('./lib/gateway/bootstrap.js', import.meta.url), 'utf8');
  const bootPrep = bootstrap.indexOf('prepareDataLocation(config.extras?.pro?.storage');
  const bootSet = bootstrap.indexOf('setBotDataRoot(config.appId, preparedLocation.localRoot)');
  const bootPersona = bootstrap.indexOf('new PersonaStore');
  const bootRetry = bootstrap.indexOf('resolveBotDataDir(\'retry\', config.appId)');
  assert.ok(bootPrep > 0 && bootSet > bootPrep && bootPersona > bootSet && bootRetry > bootSet, 'bootstrap 应最先设置机器人数据根目录');
  // prepareDataLocation：旧默认目录迁移 + 本地为空时从云盘恢复缺失文件
  const oldHome = join(root, 'prep-old-home');
  const newLocal = join(root, 'prep-new-local');
  const prepCloud = join(root, 'prep-cloud');
  mkdirSync(join(oldHome, 'bots', 'prep-bot', 'memory'), { recursive: true });
  writeFileSync(join(oldHome, 'bots', 'prep-bot', 'memory', 'old.json'), 'old');
  mkdirSync(join(prepCloud, 'bots', 'prep-bot', 'knowledge'), { recursive: true });
  writeFileSync(join(prepCloud, 'bots', 'prep-bot', 'knowledge', 'cloud.md'), 'cloud');
  const prep = loc.prepareDataLocation({ locationMode: 'cloud', localDir: newLocal, cloudDir: prepCloud }, { pluginHome: oldHome, appId: 'prep-bot' });
  assert.equal(prep.migrated.ok, true); assert.equal(prep.migrated.files, 1);
  assert.equal(prep.cloudRestoreChecked, true); assert.equal(prep.restored.ok, true); assert.equal(prep.restored.files, 1);
  assert.equal(readFileSync(join(newLocal, 'bots', 'prep-bot', 'memory', 'old.json'), 'utf8'), 'old');
  assert.equal(readFileSync(join(newLocal, 'bots', 'prep-bot', 'knowledge', 'cloud.md'), 'utf8'), 'cloud');
  // 本地已有数据后再次启动：不重复恢复已删除的本地文件（避免复活用户删除的内容）
  rmSync(join(newLocal, 'bots', 'prep-bot', 'knowledge', 'cloud.md'));
  const prep2 = loc.prepareDataLocation({ locationMode: 'cloud', localDir: newLocal, cloudDir: prepCloud }, { pluginHome: oldHome, appId: 'prep-bot' });
  assert.equal(prep2.cloudRestoreChecked, false);
  assert.equal(existsSync(join(newLocal, 'bots', 'prep-bot', 'knowledge', 'cloud.md')), false);
});

await test('5. pro 存储位置配置解析与工具注册（storage_overview / storage_sync）', async () => {
  const cfg = pro.resolveSettings({ appId: 'a', storage: { locationMode: 'cloud', localDir: '~/qqbot-local', cloudDir: '/mnt/cloud/qb', syncIntervalMinutes: 9999 } });
  assert.equal(cfg.storage.locationMode, 'cloud');
  assert.equal(cfg.storage.localDir, '~/qqbot-local');
  assert.equal(cfg.storage.cloudDir, '/mnt/cloud/qb');
  assert.equal(cfg.storage.syncIntervalMinutes, 1440);
  const cfg2 = pro.resolveSettings({ appId: 'a', storage: { locationMode: 'weird', syncIntervalMinutes: 0 } });
  assert.equal(cfg2.storage.locationMode, 'local');
  assert.equal(cfg2.storage.syncIntervalMinutes, 5);
  assert.equal(cfg2.storage.localDir, '');
  assert.equal(cfg2.storage.cloudDir, '');
});

await test('6. 云盘优先：本地数据增量镜像到云盘；云盘目录缺失/不是目录时自动回退本地且本地照常可用', async () => {
  const base = join(root, 'sync-case');
  const botRoot = join(base, 'local', 'bots', 'app-cloud');
  mkdirSync(join(botRoot, 'knowledge'), { recursive: true });
  writeFileSync(join(botRoot, 'knowledge', 'doc1.md'), 'hello cloud');
  const cloudRoot = join(base, 'cloud');
  mkdirSync(cloudRoot, { recursive: true });
  const cloudBot = join(cloudRoot, 'bots', 'app-cloud');
  const { ctx, tools, dispose } = mockCtx();
  const records = { adminAgent: { turnMeta: { senderId: 'admin', senderName: '管理员' } } };
  const deps = {
    manager: { findByAgent: (a) => records[a?.id] },
    permissions: { roleOf: (id) => id === 'admin' ? 'admin' : 'guest' },
    sender: { sendMarkdown: async () => {} }
  };
  const adminExec = { agent: { id: 'adminAgent' } };
  try {
    const handle = pro.apply(ctx, {
      enabled: true, tickSeconds: 3600, appId: 'app-cloud',
      dir: join(botRoot, 'pro'), botDataDir: botRoot, pluginHome: join(base, 'local'),
      workspace: join(base, 'ws'), downloads: join(base, 'downloads'), exportsDir: join(botRoot, 'exports'), usageDir: join(botRoot, 'usage'),
      storage: { enabled: true, autoClean: false, retainDays: 30, intervalHours: 24, locationMode: 'cloud', localDir: join(base, 'local'), cloudDir: cloudRoot, syncIntervalMinutes: 5 },
      remote: { enabled: false }
    }, deps);
    assert.ok(handle, 'pro.apply 应返回句柄');
    const info = handle.locationInfo();
    assert.equal(info.cloudEnabled, true);
    assert.equal(info.cloudAvailable, true);
    assert.equal(info.fallback, false);
    assert.equal(info.botLocalDir, botRoot);
    const first = handle.syncStorage();
    assert.equal(first.ok, true);
    assert.equal(first.fallback, false);
    assert.equal(first.copied, 1);
    assert.equal(readFileSync(join(cloudBot, 'knowledge', 'doc1.md'), 'utf8'), 'hello cloud');
    assert.ok(existsSync(join(botRoot, 'knowledge', 'doc1.md')), '本地文件应保持不变');
    const second = handle.syncStorage();
    assert.equal(second.ok, true);
    assert.equal(second.copied, 0);
    assert.equal(second.skipped, 1);
    // 新增本地文件后再同步只补新文件
    writeFileSync(join(botRoot, 'knowledge', 'doc2.md'), 'second');
    const third = handle.syncStorage();
    assert.equal(third.ok, true);
    assert.equal(third.copied, 1);
    assert.equal(readFileSync(join(cloudBot, 'knowledge', 'doc2.md'), 'utf8'), 'second');
    const syncText = await execTool(tools, 'storage_sync', {}, adminExec);
    assert.ok(syncText.includes('数据存储位置') && syncText.includes('云盘优先') && syncText.includes('同步完成'));
    const ov = await execTool(tools, 'storage_overview', {}, adminExec);
    assert.ok(ov.includes('数据存储位置') && ov.includes('本地根目录') && ov.includes('云盘目录') && ov.includes('可清理'));
    handle.dispose();

    // 云盘目录缺失（未挂载）：自动回退本地，同步返回失败但不抛错，本地读写不受影响
    const missingCloud = join(base, 'missing-cloud');
    const handle2 = pro.apply(ctx, {
      enabled: true, tickSeconds: 3600, appId: 'app-cloud',
      dir: join(botRoot, 'pro'), botDataDir: botRoot, pluginHome: join(base, 'local'),
      workspace: join(base, 'ws'), downloads: join(base, 'downloads'), exportsDir: join(botRoot, 'exports'), usageDir: join(botRoot, 'usage'),
      storage: { enabled: true, autoClean: false, retainDays: 30, intervalHours: 24, locationMode: 'cloud', localDir: join(base, 'local'), cloudDir: missingCloud, syncIntervalMinutes: 5 },
      remote: { enabled: false }
    }, deps);
    const info2 = handle2.locationInfo();
    assert.equal(info2.cloudAvailable, false);
    assert.equal(info2.fallback, true);
    assert.ok(info2.cloudError.includes('目录不存在') || info2.cloudError.includes('未挂载'));
    assert.equal(existsSync(missingCloud), false, '云盘目录不存在时不应自动创建');
    const r2 = handle2.syncStorage();
    assert.equal(r2.ok, false);
    assert.equal(r2.fallback, true);
    assert.ok(r2.error.includes('回退本地'));
    assert.equal(existsSync(join(botRoot, 'knowledge', 'doc1.md')), true, '回退本地后本地数据仍可读');
    writeFileSync(join(botRoot, 'knowledge', 'offline.md'), 'written offline');
    assert.equal(readFileSync(join(botRoot, 'knowledge', 'offline.md'), 'utf8'), 'written offline');
    const syncText2 = await execLatestTool(tools, 'storage_sync', {}, adminExec);
    assert.ok(syncText2.includes('回退本地') && syncText2.includes('本地数据保持不变') === false);
    // 云盘路径是一个普通文件而不是目录：同样回退本地
    const fileCloud = join(base, 'cloud-file'); writeFileSync(fileCloud, 'not dir');
    const handle3 = pro.apply(ctx, {
      enabled: true, tickSeconds: 3600, appId: 'app-cloud',
      dir: join(botRoot, 'pro'), botDataDir: botRoot, pluginHome: join(base, 'local'),
      workspace: join(base, 'ws'), downloads: join(base, 'downloads'), exportsDir: join(botRoot, 'exports'), usageDir: join(botRoot, 'usage'),
      storage: { enabled: true, autoClean: false, retainDays: 30, intervalHours: 24, locationMode: 'cloud', localDir: join(base, 'local'), cloudDir: fileCloud, syncIntervalMinutes: 5 },
      remote: { enabled: false }
    }, deps);
    assert.equal(handle3.locationInfo().fallback, true);
    assert.equal(handle3.syncStorage().ok, false);
    handle2.dispose();
    handle3.dispose();

    // 仅本地模式：不向云盘同步，返回跳过
    const handle4 = pro.apply(ctx, {
      enabled: true, tickSeconds: 3600, appId: 'app-cloud',
      dir: join(botRoot, 'pro'), botDataDir: botRoot, pluginHome: join(base, 'local'),
      workspace: join(base, 'ws'), downloads: join(base, 'downloads'), exportsDir: join(botRoot, 'exports'), usageDir: join(botRoot, 'usage'),
      storage: { enabled: true, autoClean: false, retainDays: 30, intervalHours: 24, locationMode: 'local', localDir: join(base, 'local'), cloudDir: cloudRoot, syncIntervalMinutes: 5 },
      remote: { enabled: false }
    }, deps);
    const r4 = handle4.syncStorage();
    assert.equal(r4.ok, true);
    assert.equal(r4.notSynced, true);
    assert.equal(r4.skipped, 0);
    assert.equal(handle4.locationInfo().cloudEnabled, false);
    handle4.dispose();
  } finally { dispose(); }
});

await test('7. 旧默认目录迁移与本地为空时从云盘恢复（copyMissingTree）', async () => {
  const base = join(root, 'restore-case');
  const cloudBot = join(base, 'cloud', 'bots', 'app-r');
  mkdirSync(join(cloudBot, 'memory'), { recursive: true });
  writeFileSync(join(cloudBot, 'memory', 'memory.json'), JSON.stringify({ items: [{ text: 'from cloud' }] }));
  const localBot = join(base, 'local', 'bots', 'app-r');
  assert.equal(loc.isDirMissingOrEmpty(localBot), true);
  const res = loc.copyMissingTree(cloudBot, localBot);
  assert.equal(res.ok, true);
  assert.equal(res.files, 1);
  assert.equal(readFileSync(join(localBot, 'memory', 'memory.json'), 'utf8'), JSON.stringify({ items: [{ text: 'from cloud' }] }));
  assert.equal(loc.isDirMissingOrEmpty(localBot), false);
  // 本地已有文件不被云盘旧内容覆盖
  writeFileSync(join(localBot, 'memory', 'memory.json'), JSON.stringify({ items: [{ text: 'local' }] }));
  loc.copyMissingTree(cloudBot, localBot);
  assert.ok(readFileSync(join(localBot, 'memory', 'memory.json'), 'utf8').includes('local'));
});

try {
  const leftover = existsSync(root);
  if (leftover) rmSync(root, { recursive: true, force: true });
} catch { /* ignore */ }

console.log(`\n结果：${passed} 通过，${failures.length} 失败`);
if (failures.length) {
  for (const f of failures) console.error(`\n[FAIL] ${f.name}\n${f.err?.stack ?? f.err}`);
  process.exit(1);
}
