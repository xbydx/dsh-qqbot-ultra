/**
 * 存储位置内置官方 Skill 云盘（仅中国移动云盘 cm-cloud-manage）专项测试
 * 覆盖六条硬要求：默认不装、确认才装、查重复用、异常回退、三档状态、切换不卸载；
 * 以及 zip 穿越防护、多机器人隔离、后台任务并发去重/取消、配置白名单与 UI 接线；
 * 并专项验证「夸克网盘 Skill 存储选项已彻底移除」：Provider 列表、前端面板、配置校验、RPC 门控、历史残留全部无夸克路径。
 * 所有安装/网络均在临时目录与内存伪造包中完成，不触碰用户真实 ~/.dsh 或真实网盘。
 */
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipSync, strToU8 } from 'fflate';
// 隔离插件默认数据根（dirs.js 在模块加载时读取 QQBOT_DATA_DIR），确保测试绝不向真实 ~/.dsh-qqbot 建目录
const TEST_PLUGIN_HOME = mkdtempSync(join(tmpdir(), 'qqbot-sk-plugin-home-'));
process.env.QQBOT_DATA_DIR = TEST_PLUGIN_HOME;
process.on('exit', () => { try { rmSync(TEST_PLUGIN_HOME, { recursive: true, force: true }); } catch { /* ignore */ } });
const ss = await import('./lib/extras/pro/storage-skills.js');
const { createKnowledgeRpcHandler } = await import('./lib/host/knowledge-rpc.js');
const { validateEditableConfigPatch } = await import('./lib/runtime/config-routes.js');
const { resolveSettings: proResolveSettings } = await import('./lib/extras/pro/index.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cases = [];
const test = (name, fn) => cases.push({ name, fn });

function makeEnv(label = 't') {
  const root = mkdtempSync(join(tmpdir(), `qqbot-sk-${label}-`));
  const skillRoot = join(root, 'dsh-skills');
  const installRoot = join(root, 'install-root');
  const botStorageRoot = join(root, 'bot-a-state');
  for (const d of [root, skillRoot, installRoot, botStorageRoot]) mkdirSync(d, { recursive: true });
  return {
    root, skillRoot, installRoot, botStorageRoot,
    opts: { skillRoots: [skillRoot], installRoot, botStorageRoot },
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

function writeFakeSkill(dir, { name, version = '3.0.1', canonicalId = '', scripts = {} }) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\ndisplayName: 测试Skill\nversion: ${version}\n${canonicalId ? `metadata:\n  canonicalSkillId: ${canonicalId}\n` : ''}---\n\n# ${name}\n`, 'utf8');
  for (const [fn, content] of Object.entries(scripts)) {
    mkdirSync(join(dir, 'scripts'), { recursive: true });
    writeFileSync(join(dir, 'scripts', fn), content, 'utf8');
  }
}

function fakeZipResponse(filesObj) {
  const zipped = zipSync(filesObj, { level: 6 });
  return new Response(zipped, { status: 200, headers: { 'content-type': 'application/zip' } });
}

test('1. 默认本地、默认不安装不下载：Provider 列表只有 cmcloud，status / pro 默认配置零网络零写入副作用', async () => {
  const env = makeEnv('default');
  try {
    assert.deepEqual(ss.STORAGE_DRIVE_PROVIDERS.map((p) => p.id), ['cmcloud'], 'Skill 云盘 Provider 只能有 cmcloud，不含 quark');
    let fetchCalls = 0;
    const fetchImpl = async () => { fetchCalls++; throw new Error('不该发起下载'); };
    const cfg = { appId: 'bot_default' };
    for (let i = 0; i < 3; i++) {
      const ov = await ss.getStorageSkillOverview(cfg, { ...env.opts, fetchImpl });
      assert.equal(ov.selectedProvider, 'local');
      assert.equal(ov.effectiveProvider, 'local');
      assert.equal(ov.defaultIsLocal, true);
      assert.equal(ov.uninstallOnSwitch, false);
      assert.equal(ov.providers.length, 1);
      assert.equal(ov.providers[0].id, 'cmcloud');
      assert.equal(ov.providers[0].statusLevel, 'not_installed');
      assert.equal(ov.providers[0].statusLabel, '未安装');
      assert.equal(ov.providers[0].needsDownload, true, '未安装须注明需额外下载');
      assert.ok(ov.providers[0].downloadNote.includes('需额外下载'));
      assert.equal(ov.providers[0].quarkCliReadyNote, undefined, '不再返回任何夸克专属字段');
    }
    const proCfg = proResolveSettings({ appId: 'bot_default' });
    assert.equal(proCfg.storage.driveTarget, 'local', 'pro 配置默认 driveTarget 必须是 local');
    assert.equal(fetchCalls, 0, '状态查询不允许下载');
    assert.deepEqual(readdirSync(env.installRoot), [], '默认不应往安装目录写任何文件');
  } finally { env.cleanup(); }
});

test('2. 未确认绝不安装：底层与 RPC 两层 confirmed!==true 均拒绝且无网络请求；RPC 明确拒绝 provider=quark', async () => {
  const env = makeEnv('gate');
  try {
    let fetchCalls = 0;
    const fetchImpl = async () => { fetchCalls++; return fakeZipResponse({}); };
    await assert.rejects(() => ss.installOfficialSkillIfNeeded('cmcloud', { ...env.opts, fetchImpl }), /尚未确认选择安装/);
    assert.throws(() => ss.getStorageDriveProvider('quark'), /不支持的存储云盘类型/);
    const rpc = createKnowledgeRpcHandler({ appId: 'bot_gate' }, { storageSkillOpts: { ...env.opts, fetchImpl } });
    for (const payload of [
      { kind: 'prepare', provider: 'cmcloud' },
      { kind: 'prepare', provider: 'cmcloud', confirmed: false },
      { kind: 'prepare', provider: 'local', confirmed: true },
      { kind: 'prepare', provider: 'quark', confirmed: true },
      { kind: 'authEntry', provider: 'quark' },
      { kind: 'authVerify', provider: 'quark' },
      { kind: 'syncNow', provider: 'quark' },
    ]) {
      const res = await rpc('drives.storageSkillStartJob', { appId: 'bot_gate', ...payload });
      assert.equal(res.ok, true);
      assert.equal(res.value.ok, false, `必须拒绝：${JSON.stringify(payload)}`);
      if (payload.provider === 'quark') assert.ok(res.value.error.includes('已停用') || res.value.error.includes('中国移动云盘'));
    }
    assert.equal(fetchCalls, 0, '被拒绝的请求不得产生任何下载');
    assert.deepEqual(readdirSync(env.installRoot), [], '被拒绝的请求不得往安装目录写任何文件');
  } finally { env.cleanup(); }
});

test('3. 安装前本地查重：移动云盘同 ID / 改名目录命中直接复用，第三方命名空间冒充不认、不重装、不联网、不覆盖', async () => {
  const env = makeEnv('dedupe');
  try {
    const customDir = join(env.skillRoot, 'my-renamed-cm-dir');
    writeFakeSkill(customDir, { name: 'cm-cloud-manage', version: '3.0.1' });
    writeFileSync(join(customDir, 'SENTINEL_KEEP.txt'), '不许覆盖我', 'utf8');
    // 非官方命名空间的同名目录：不能被官方 cmcloud 误认
    const fakeOrgRoot = join(env.skillRoot, '@org-fakeother');
    writeFakeSkill(join(fakeOrgRoot, 'cm-cloud-manage'), { name: 'cm-cloud-manage-fake', version: '9.9.9' });
    writeFakeSkill(join(fakeOrgRoot, 'cm-fake-skillmd'), { name: 'cm-cloud-manage', version: '9.9.9' });
    assert.equal(ss.findLocalInstalledSkill('cmcloud', { skillRoots: [fakeOrgRoot] }).installed, false, '@org 命名空间必须匹配官方 org-vt43r0t0');

    const cm = ss.findLocalInstalledSkill('cmcloud', env.opts);
    assert.equal(cm.installed, true);
    assert.equal(cm.reused, true);
    assert.equal(cm.dir, customDir, '即使文件夹名改过，也应按 SKILL.md name 查到同一官方 Skill');

    let fetchCalls = 0;
    const fetchImpl = async () => { fetchCalls++; throw new Error('命中查重时不允许下载'); };
    const inst = await ss.installOfficialSkillIfNeeded('cmcloud', { ...env.opts, fetchImpl, confirmed: true });
    assert.equal(inst.reused, true);
    assert.equal(inst.downloaded, false);
    assert.equal(fetchCalls, 0, '已装直接复用不应联网下载');
    assert.equal(readFileSync(join(customDir, 'SENTINEL_KEEP.txt'), 'utf8'), '不许覆盖我');
    assert.equal(existsSync(join(env.installRoot, 'cm-cloud-manage')), false, '复用时不应再新装一份');
    const ov = await ss.getStorageSkillOverview({ appId: 'bot_dedupe' }, env.opts);
    assert.equal(ov.providers[0].statusLabel, '已安装');
    assert.equal(ov.providers[0].needsDownload, false);
  } finally { env.cleanup(); }
});

test('4. 本地锁文件 .skills_store_lock.json 按 installDir 命中官方包也直接复用', async () => {
  const env = makeEnv('lockfile');
  try {
    const instDir = join(env.skillRoot, '@org-vt43r0t0', 'cm-cloud-manage');
    writeFakeSkill(instDir, { name: 'cm-cloud-manage', version: '3.0.1' });
    writeFileSync(join(env.skillRoot, '.skills_store_lock.json'), JSON.stringify({
      version: 1,
      skills: { '@org-vt43r0t0/cm-cloud-manage': { name: '中国移动云盘Skill', namespace: { handle: 'org-vt43r0t0' }, publicSlug: 'cm-cloud-manage', installDir: instDir } },
    }), 'utf8');
    const f = ss.findLocalInstalledSkill('cmcloud', env.opts);
    assert.equal(f.installed, true);
    assert.equal(f.dir, instDir);
    assert.equal(f.source, 'lockfile');
  } finally { env.cleanup(); }
});

test('5. 确认后按需安装：从官方商店下载 cm-cloud-manage zip → 剥外层目录解压 → SKILL 校验 → 锁文件合并保留旧项 → 二次复用', async () => {
  const env = makeEnv('install');
  try {
    writeFileSync(join(env.installRoot, '.skills_store_lock.json'), JSON.stringify({ version: 1, skills: { '@other/pkg': { name: 'other' } } }), 'utf8');
    const urls = [];
    const fetchImpl = async (u) => {
      urls.push(String(u));
      return fakeZipResponse({
        'cm-cloud-manage-3.0.0/SKILL.md': strToU8('---\nname: cm-cloud-manage\nversion: 3.0.1\n---\n# cmcloud\n'),
        'cm-cloud-manage-3.0.0/scripts/cm_cloud.py': strToU8('# official script placeholder\n'),
      });
    };
    const inst = await ss.installOfficialSkillIfNeeded('cmcloud', { ...env.opts, fetchImpl, confirmed: true });
    assert.equal(inst.installed, true);
    assert.equal(inst.downloaded, true);
    assert.equal(inst.reused, false);
    assert.equal(urls.length, 1);
    assert.ok(urls[0].startsWith('https://api.skillhub.cn/api/v1/download?slug=cm-cloud-manage&namespace=org-vt43r0t0'), `下载地址须指向官方接口：${urls[0]}`);
    const targetDir = join(env.installRoot, 'cm-cloud-manage');
    assert.equal(existsSync(join(targetDir, 'SKILL.md')), true, '顶层包装目录应被剥掉，SKILL.md 直接在目标根目录');
    assert.equal(existsSync(join(targetDir, 'cm-cloud-manage-3.0.0')), false);
    const lock = JSON.parse(readFileSync(join(env.installRoot, '.skills_store_lock.json'), 'utf8'));
    assert.ok(lock.skills['@other/pkg'], '锁文件里原有其他 Skill 记录必须保留');
    assert.ok(lock.skills['@org-vt43r0t0/cm-cloud-manage'], '新装 Skill 应登记进官方兼容锁文件');
    assert.equal(readdirSync(env.installRoot).some((n) => n.startsWith('.staging-')), false);

    const again = await ss.installOfficialSkillIfNeeded('cmcloud', { ...env.opts, fetchImpl, confirmed: true });
    assert.equal(again.reused, true);
    assert.equal(again.downloaded, false);
    assert.equal(urls.length, 1, '第二次安装已存在时不应再次下载');
  } finally { env.cleanup(); }
});

test('6. zip 安全：拒绝目录穿越 ../ 与非 zip 内容，失败不留残留文件', async () => {
  const env = makeEnv('zipsafe');
  try {
    const evilZip = zipSync({ 'SKILL.md': strToU8('---\nname: cm-cloud-manage\n---\n'), '../escape-evil.txt': strToU8('evil') });
    await assert.rejects(
      () => ss.installOfficialSkillIfNeeded('cmcloud', { ...env.opts, confirmed: true, fetchImpl: async () => new Response(evilZip, { status: 200 }) }),
      /目录穿越|不安全/
    );
    assert.equal(existsSync(join(env.root, 'escape-evil.txt')), false);
    assert.equal(existsSync(join(env.installRoot, 'cm-cloud-manage')), false);
    await assert.rejects(
      () => ss.installOfficialSkillIfNeeded('cmcloud', { ...env.opts, confirmed: true, fetchImpl: async () => new Response('<html>error</html>', { status: 200 }) }),
      /不是有效的 zip/
    );
    assert.equal(readdirSync(env.installRoot).some((n) => n.startsWith('.staging-')), false, '失败后不得残留 .staging 临时目录');
  } finally { env.cleanup(); }
});

test('7. 状态三档准确：未安装 / 已安装 / 已授权可用（仅已授权且可写才显示可用）', async () => {
  const env = makeEnv('levels');
  try {
    const cfg = { appId: 'bot_levels' };
    const p0 = (await ss.getStorageSkillOverview(cfg, env.opts)).providers.find((p) => p.id === 'cmcloud');
    assert.equal(p0.statusLabel, '未安装');
    assert.equal(p0.needsDownload, true);

    const opts2 = { ...env.opts, skillRoots: [env.skillRoot, env.installRoot] };
    writeFakeSkill(join(env.installRoot, 'cm-cloud-manage'), { name: 'cm-cloud-manage', version: '3.0.1' });
    const p1 = (await ss.getStorageSkillOverview(cfg, opts2)).providers.find((p) => p.id === 'cmcloud');
    assert.equal(p1.statusLabel, '已安装');
    assert.equal(p1.needsDownload, false);

    ss.writeStorageSkillState(cfg, { authCache: { cmcloud: { authorized: true, writable: false, checkedAt: Date.now() } } }, opts2);
    assert.equal((await ss.getStorageSkillOverview(cfg, opts2)).providers.find((p) => p.id === 'cmcloud').statusLabel, '已安装');

    ss.writeStorageSkillState(cfg, { authCache: { cmcloud: { authorized: true, writable: true, accountName: '移动用户', checkedAt: Date.now() } } }, opts2);
    const p2 = (await ss.getStorageSkillOverview(cfg, opts2)).providers.find((p) => p.id === 'cmcloud');
    assert.equal(p2.statusLabel, '已授权可用');
    assert.equal(p2.statusLevel, 'authorized');
    assert.equal(p2.needsDownload, false);
    assert.equal(p2.downloadNote.includes('需要额外下载'), false);
  } finally { env.cleanup(); }
});

test('8. 六条之⑥：启用移动云盘后切回本地存储，绝不自动卸载或删除已安装的 Skill 目录与文件', async () => {
  const env = makeEnv('keepinstalled');
  try {
    const opts2 = { ...env.opts, skillRoots: [env.skillRoot, env.installRoot] };
    const cDir = join(env.installRoot, 'cm-cloud-manage');
    writeFakeSkill(cDir, { name: 'cm-cloud-manage', version: '3.0.1' });
    writeFileSync(join(cDir, 'KEEP_ME.txt'), 'keep', 'utf8');

    const cfg = { appId: 'bot_keep' };
    ss.writeStorageSkillState(cfg, { selectedProvider: 'cmcloud', effectiveProvider: 'cmcloud' }, opts2);
    assert.equal(ss.getEffectiveStorageProvider(cfg, opts2), 'cmcloud');
    assert.equal(ss.readStorageSkillState(cfg, opts2).selectedProvider, 'cmcloud');

    const rpc = createKnowledgeRpcHandler({ appId: 'bot_keep' }, { storageSkillOpts: opts2 });
    const r1 = await rpc('drives.storageSkillSelectLocal', { appId: 'bot_keep' });
    assert.equal(r1.ok, true);
    assert.equal(r1.value.ok, true);
    assert.equal(r1.value.overview.selectedProvider, 'local');
    assert.equal(ss.readStorageSkillState(cfg, opts2).selectedProvider, 'local');
    assert.equal(existsSync(cDir), true, '切回本地后移动云盘 Skill 目录必须保留');
    assert.equal(readFileSync(join(cDir, 'KEEP_ME.txt'), 'utf8'), 'keep');

    ss.writeStorageSkillState(cfg, { selectedProvider: 'cmcloud', effectiveProvider: 'cmcloud' }, opts2);
    ss.selectLocalStorage(cfg, opts2);
    assert.equal(existsSync(cDir), true);
    // 磁盘里若存在任何历史遗留目录，插件绝不主动清理用户目录（保留现状）
    const legacyDir = join(env.skillRoot, 'quarkclouddrive');
    writeFakeSkill(legacyDir, { name: 'quarkclouddrive', version: '1.0.24' });
    ss.selectLocalStorage(cfg, opts2);
    assert.equal(existsSync(legacyDir), true, '插件不主动删除用户磁盘上任何已有目录');
  } finally { env.cleanup(); }
});

test('9. 异常回退：下载失败 / Job 抛错 / 云盘不可写或上传失败均给中文原因并自动回退本地、不卸载 Skill', async () => {
  const env = makeEnv('fallback');
  try {
    const opts2 = { ...env.opts, skillRoots: [env.skillRoot, env.installRoot] };
    const cDirPre = join(env.installRoot, 'cm-cloud-manage');
    writeFakeSkill(cDirPre, { name: 'cm-cloud-manage', version: '3.0.1' });
    const cfg = { appId: 'bot_fallback' };

    const envDl = makeEnv('dlfail');
    try {
      await assert.rejects(
        () => ss.installOfficialSkillIfNeeded('cmcloud', { ...envDl.opts, confirmed: true, fetchImpl: async () => new Response('unavailable', { status: 503 }) }),
        /HTTP 503/
      );
      assert.equal(readdirSync(envDl.installRoot).some((n) => n.startsWith('.staging-')), false);
    } finally { envDl.cleanup(); }

    ss.writeStorageSkillState(cfg, { selectedProvider: 'cmcloud', effectiveProvider: 'cmcloud' }, opts2);
    const jStart = ss.startStorageSkillJob(cfg, 'prepare', 'cmcloud', {
      ...opts2,
      runFn: async () => { throw new Error('模拟下载超时：官方商店连接超时（30秒）'); },
    });
    assert.ok(jStart.jobId);
    let snap = null;
    for (let i = 0; i < 30; i++) { await sleep(30); snap = ss.getStorageSkillJob(cfg, jStart.jobId); if (snap?.status === 'done') break; }
    assert.equal(snap.status, 'done');
    assert.equal(snap.result.ok, false);
    assert.ok(/模拟下载超时/.test(snap.result.error));
    const stAfter = ss.readStorageSkillState(cfg, opts2);
    assert.equal(stAfter.selectedProvider, 'local', '安装失败后必须自动回退本地存储');
    assert.equal(stAfter.effectiveProvider, 'local');
    assert.ok(stAfter.fallbackReason.includes('回退本地') && stAfter.fallbackReason.includes('中国移动云盘'), `回退原因需明确中文提示：${stAfter.fallbackReason}`);
    assert.equal(existsSync(cDirPre), true, '失败回退时绝不卸载/删除已存在的 Skill');

    ss.writeStorageSkillState(cfg, { selectedProvider: 'cmcloud', effectiveProvider: 'cmcloud' }, opts2);
    const syncRes = await ss.syncStorageDriveToCloud({ ...cfg, botDataDir: join(env.root, 'bot-data') }, 'cmcloud', opts2);
    assert.equal(syncRes.ok, false);
    assert.equal(syncRes.fallback, true);
    assert.ok(syncRes.fallbackReason && syncRes.fallbackReason.includes('回退本地'));
    assert.equal(ss.readStorageSkillState(cfg, opts2).selectedProvider, 'local');
    assert.equal(existsSync(cDirPre), true);

    // 本地 state.json 被人工写入已下线的 'quark' → 读取自动归一 local，getEffectiveStorageProvider 绝不返回 quark
    writeFileSync(join(env.botStorageRoot, 'state.json'), JSON.stringify({ version: 1, selectedProvider: 'quark', effectiveProvider: 'quark' }), 'utf8');
    assert.equal(ss.readStorageSkillState(cfg, env.opts).selectedProvider, 'local');
    assert.equal(ss.getEffectiveStorageProvider(cfg, env.opts), 'local');
  } finally { env.cleanup(); }
});

test('10. 多机器人隔离：A 的启用状态、凭据目录与后台 Job 对 B 不可见、不可取消', async () => {
  const env = makeEnv('isolation');
  try {
    const cfgA = { appId: 'bot_A_unique' };
    const cfgB = { appId: 'bot_B_unique' };
    const rootA = join(env.root, 'state-A');
    const rootB = join(env.root, 'state-B');
    ss.writeStorageSkillState(cfgA, { selectedProvider: 'cmcloud', effectiveProvider: 'cmcloud' }, { ...env.opts, botStorageRoot: rootA });
    assert.equal(ss.readStorageSkillState(cfgB, { ...env.opts, botStorageRoot: rootB }).selectedProvider, 'local');
    assert.equal(ss.readStorageSkillState(cfgB, { ...env.opts, botStorageRoot: rootB }).effectiveProvider, 'local');
    assert.notEqual(rootA, rootB);

    const jA = ss.startStorageSkillJob(cfgA, 'authVerify', 'cmcloud', {
      botStorageRoot: rootA,
      runFn: async (job) => { while (!job.cancelRequested) await sleep(20); return { ok: false, cancelled: true }; },
    });
    assert.equal(ss.getStorageSkillJob(cfgB, jA.jobId), null);
    assert.equal(ss.cancelStorageSkillJob(cfgB, jA.jobId).cancelled, false);
    await sleep(30);
    assert.equal(ss.getStorageSkillJob(cfgA, jA.jobId).status, 'running');
    assert.equal(ss.cancelStorageSkillJob(cfgA, jA.jobId).cancelled, true);
    await sleep(60);
    assert.equal(ss.getStorageSkillJob(cfgA, jA.jobId).status, 'done');
  } finally { env.cleanup(); }
});

test('11. 后台任务并发去重（连点不重复下载安装）与超时杀进程树不卡死', async () => {
  const env = makeEnv('jobs');
  try {
    let calls = 0;
    const cfg = { appId: 'bot_concurrent' };
    const runFn = async () => { calls++; await sleep(120); return { ok: true, message: 'done' }; };
    const a = ss.startStorageSkillJob(cfg, 'prepare', 'cmcloud', { ...env.opts, runFn });
    const b = ss.startStorageSkillJob(cfg, 'prepare', 'cmcloud', { ...env.opts, runFn });
    assert.equal(a.jobId, b.jobId, '相同任务运行中重复触发应复用同一 Job');
    assert.equal(b.alreadyRunning, true);
    await sleep(180);
    assert.equal(calls, 1);
    assert.equal(ss.getStorageSkillJob(cfg, a.jobId).status, 'done');

    const t0 = Date.now();
    const r = await ss.runCommandAsync(process.execPath, ['-e', 'setTimeout(()=>{}, 30000)'], { timeoutMs: 1000 });
    assert.ok(Date.now() - t0 < 3500, '超时子进程必须被及时终止');
    assert.notEqual(r.code, 0);
    assert.ok(r.error.includes('超时'));
  } finally { env.cleanup(); }
});

test('12. 配置白名单与 pro resolveSettings 仅允许 driveTarget=local|cmcloud：写入拒绝 quark，旧配置 quark 归一 local', () => {
  for (const v of ['local', 'cmcloud']) {
    const r = validateEditableConfigPatch({ extras: { pro: { storage: { driveTarget: v } } } });
    assert.equal(r.extras.pro.storage.driveTarget, v);
  }
  assert.throws(() => validateEditableConfigPatch({ extras: { pro: { storage: { driveTarget: 'quark' } } } }), /driveTarget 必须是 local 或 cmcloud/);
  assert.throws(() => validateEditableConfigPatch({ extras: { pro: { storage: { driveTarget: 'nas' } } } }), /driveTarget 必须是 local 或 cmcloud/);
  assert.equal(proResolveSettings({ storage: { driveTarget: 'cmcloud' } }).storage.driveTarget, 'cmcloud');
  assert.equal(proResolveSettings({ storage: { driveTarget: 'quark' } }).storage.driveTarget, 'local', '旧配置残留 quark 必须静默归一为 local');
  assert.equal(proResolveSettings({ storage: { driveTarget: 'bad' } }).storage.driveTarget, 'local');
  assert.equal(proResolveSettings({}).storage.driveTarget, 'local');
  assert.throws(() => validateEditableConfigPatch({ extras: { pro: { storage: { locationMode: 'nas' } } } }), /必须是 local 或 cloud/);
});

test('13. 干净删除核查：后端实现与前端面板无任何夸克代码/卡片/授权码输入框，主按钮仍为纯色蓝', async () => {
  const { readFileSync: rf } = await import('node:fs');
  const client = rf(new URL('./lib/client.js', import.meta.url), 'utf8');
  const backend = rf(new URL('./lib/extras/pro/storage-skills.js', import.meta.url), 'utf8');
  const backendBody = backend.slice(backend.indexOf("import { spawn }"));
  assert.equal(/quark|夸克/i.test(backendBody), false, 'storage-skills.js 代码主体不得残留 quark/夸克');

  const ps = client.indexOf('function StorageDriveLocationPanel(');
  const pe = client.indexOf('function KnowledgePanel(');
  const panel = client.slice(ps, pe);
  assert.equal(/quark|夸克|isQuark|tokenInput/i.test(panel), false, '前端 StorageDriveLocationPanel 不得残留夸克卡片/文案/授权码输入框');
  assert.ok(client.includes('StorageDriveLocationPanel, { key: "storage-drive-skill-panel"'));
  assert.ok(client.includes('locationMode: "local", localDir: "", cloudDir: "", syncIntervalMinutes: 5'));
  assert.ok(panel.includes('"确认选择（中国移动云盘）"'));
  assert.ok(panel.includes('取消（不安装）'));
  assert.ok(client.includes('.imqb-dep-btn--primary { border: 0; color: #fff; background: #0B57D0 !important; background-image: none !important;'), '主按钮应为纯色蓝而非渐变');
  assert.ok(client.includes('void launchJob("prepare", pid, { confirmed: true })'), '确认弹窗必须显式携带 confirmed:true');
  assert.ok(backend.includes('cm-cloud-manage') && backend.includes('org-vt43r0t0'), '移动云盘官方包信息必须保留');

  const cloudMod = rf(new URL('./lib/extras/knowledge/cloud.js', import.meta.url), 'utf8');
  assert.ok(cloudMod.includes('quarkAuth'), '旧的 v0.29 知识库网盘模块不受本次存储选项调整影响');
});

test('14. RPC 方法与协议映射完整（status/selectLocal/startJob/job/cancelJob 五件套保留给移动云盘与本地使用）', async () => {
  const { readFileSync: rf } = await import('node:fs');
  const client = rf(new URL('./lib/client.js', import.meta.url), 'utf8');
  const proto = rf(new URL('./lib/shared/rpc-protocol.js', import.meta.url), 'utf8');
  const handler = rf(new URL('./lib/host/knowledge-rpc.js', import.meta.url), 'utf8');
  for (const m of ['storageDriveStatus', 'storageDriveSelectLocal', 'storageDriveStartJob', 'storageDriveJob', 'storageDriveCancelJob']) {
    assert.ok(client.includes(`${m}: "drives.`), `client.js 缺 ${m}`);
    assert.ok(proto.includes(`${m}:`), `rpc-protocol.js 缺 ${m}`);
  }
  for (const ep of ['drives.storageSkillStatus', 'drives.storageSkillSelectLocal', 'drives.storageSkillStartJob', 'drives.storageSkillJob', 'drives.storageSkillCancelJob']) {
    assert.ok(handler.includes(`'${ep}'`), `knowledge-rpc.js 缺 ${ep}`);
  }
});

console.log('\n== 存储位置官方 Skill 云盘（仅移动云盘）专项测试 ==');
let pass = 0, fail = 0;
for (const c of cases) {
  try { await c.fn(); console.log(`  ✅ ${c.name}`); pass++; }
  catch (err) { console.error(`  ❌ ${c.name}\n     ${err?.stack || err}`); fail++; }
}
console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
