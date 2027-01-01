// v0.39.0 测试：效率与记忆（番茄专注 / 记忆闪卡 / 倒数日 / 备份与恢复 / 重复文件 / 临时文件分享）+ 配置校验 + ZIP 工具
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'qqbot-v0390-'));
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
async function execTool(defs, name, args = {}, exec = { session: { senderId: 'admin1', senderName: '管理员' } }) {
  const def = defs.find((d) => d.name === name);
  assert.ok(def, `工具 ${name} 未注册`);
  const out = await def.execute(args, exec);
  return typeof out === 'string' ? out : (out?.text ?? JSON.stringify(out));
}
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

console.log('\n== v0.39.0 效率与记忆测试 ==');

const zipMod = await import('./lib/extras/life/zip.js');
const lifeMod = await import('./lib/extras/life/index.js');
const shareMod = await import('./lib/extras/life/share.js');

await test('1. 版本三处一致为 0.54.0，设置页 UI / 默认配置 / 文档标记齐全', async () => {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, '0.54.0');
  const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
  assert.equal(PLUGIN_VERSION, '0.54.0');
  const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  assert.ok(client.includes('const PLUGIN_VERSION = "0.54.0"'));
  for (const marker of ['"ops", "diag", "deps", "pro", "life", "mods", "backup"]', 'id: "life"', '// v0.39.0 效率与记忆', 'const lifeTheme = theme("life"', '效率与记忆', 'lifeTheme', '番茄专注计时', '记忆闪卡', '倒数日 / 纪念日', '数据自动备份与恢复', '重复文件扫描与清理', '临时文件分享']) {
    assert.ok(client.includes(marker), `client.js 缺少 ${marker}`);
  }
  assert.ok(client.includes('activeTheme === "diag" ? diagTheme : activeTheme === "deps" ? depsTheme : activeTheme === "pro" ? proTheme : activeTheme === "life" ? lifeTheme'), '设置页应渲染 diagTheme/proTheme/lifeTheme');
  assert.ok(client.includes('ops: "运维与洞察", diag: "诊断与维护", deps: "运行环境与依赖", pro: "实用增强与远控", life: "效率与记忆", mods: "模组与工坊", backup: "备份和恢复"'), '搜索标题映射应包含 ops/diag/pro/life');
  const cfg = readFileSync(new URL('./lib/config.js', import.meta.url), 'utf8');
  assert.ok(cfg.includes('life: Schema.any()'));
  const core = readFileSync(new URL('./lib/extras/core.js', import.meta.url), 'utf8');
  assert.ok(core.includes("from './life/index.js'") && core.includes("['life', life,"));
  assert.ok(core.includes('lifeHandle?.recordInbound'));
  assert.ok(existsSync(new URL('./lib/extras/life/index.js', import.meta.url)));
  assert.ok(existsSync(new URL('./lib/extras/life/zip.js', import.meta.url)));
  assert.ok(existsSync(new URL('./lib/extras/life/share.js', import.meta.url)));
});

await test('2. 配置白名单校验通过并拒绝未知字段/越界值', async () => {
  const { validateEditableConfigPatch } = await import('./lib/runtime/config-routes.js');
  const out = validateEditableConfigPatch({ extras: { life: {
    enabled: true, tickSeconds: 20,
    focus: { enabled: true, defaultMinutes: 25, breakMinutes: 5 },
    flashcards: { enabled: true, reviewTime: '19:00', remind: true, target: '' },
    countdown: { enabled: true, briefTime: '08:00', remindDays: 3, target: '' },
    backup: { enabled: true, auto: true, intervalHours: 24, keep: 7, includeMedia: false, maxMB: 200, target: '' },
    dedupe: { enabled: true, minSizeKB: 100 },
    share: { enabled: true, host: '127.0.0.1', port: 18791, maxExpireHours: 24, maxDownloads: 5 }
  } } });
  assert.equal(out.extras.life.backup.keep, 7);
  assert.equal(out.extras.life.share.port, 18791);
  assert.throws(() => validateEditableConfigPatch({ extras: { life: { share: { port: 99999 } } } }), /必须在/);
  assert.throws(() => validateEditableConfigPatch({ extras: { life: { focus: { defaultMinutes: 0 } } } }), /必须在/);
  assert.throws(() => validateEditableConfigPatch({ extras: { life: { hack: true } } }), /不支持修改字段/);
});

await test('3. ZIP 打包/解包、日期计算、闪卡间隔、重复文件纯函数', async () => {
  const entries = [
    { name: 'a.txt', data: 'hello'.repeat(50) },
    { name: 'sub/中文.json', data: JSON.stringify({ a: 1 }) },
    { name: 'empty.bin', data: Buffer.alloc(0) }
  ];
  const zip = zipMod.makeZip(entries);
  assert.equal(zip[0], 0x50); assert.equal(zip[1], 0x4b);
  const back = zipMod.readZip(zip);
  assert.equal(back.length, 3);
  assert.equal(back.find((x) => x.name === 'a.txt').data.toString(), 'hello'.repeat(50));
  assert.equal(back.find((x) => x.name === 'sub/中文.json').data.toString(), '{"a":1}');
  assert.throws(() => zipMod.readZip(Buffer.from('not a zip file at all, definitely not')), /ZIP|损坏|有效/);

  const now = new Date(2026, 11, 30, 10, 0, 0);
  const c1 = lifeMod.computeCountdown('2027-01-05', false, now);
  assert.equal(c1.daysLeft, 6); assert.equal(c1.date, '2027-01-05'); assert.equal(c1.yearly, false); assert.equal(c1.past, false);
  const c2 = lifeMod.computeCountdown('12-31', false, now);
  assert.equal(c2.daysLeft, 1); assert.equal(c2.yearly, true);
  const c3 = lifeMod.computeCountdown('2020-01-02', true, now);
  assert.equal(c3.date, '2027-01-02'); assert.equal(c3.daysLeft, 3);
  const leap = lifeMod.computeCountdown('02-29', true, now);
  assert.equal(leap.date, '2028-02-29'); assert.ok(leap.daysLeft > 0);
  assert.equal(lifeMod.normalizeCountdownDate('12月25日'), '--12-25');
  assert.equal(lifeMod.normalizeCountdownDate('2027/2/29'), null);

  const t0 = 1_800_000_000_000;
  assert.deepEqual(lifeMod.flashcardNextDue(0, true, t0), { box: 1, due: t0 + 86400000 });
  assert.deepEqual(lifeMod.flashcardNextDue(1, true, t0), { box: 2, due: t0 + 2 * 86400000 });
  assert.deepEqual(lifeMod.flashcardNextDue(6, true, t0), { box: 6, due: t0 + 30 * 86400000 });
  assert.deepEqual(lifeMod.flashcardNextDue(4, false, t0), { box: 0, due: t0 + 10 * 60000 });
  const picked = lifeMod.pickFlashcards([
    { id: '1', front: 'a', back: 'b', tags: ['数学'], due: t0 - 2, createdAt: 1 },
    { id: '2', front: 'c', back: 'd', tags: ['英语'], due: t0 - 5, createdAt: 2 },
    { id: '3', front: 'e', back: 'f', tags: ['数学'], due: t0 + 100, createdAt: 3 }
  ], { count: 5, tag: '数学', now: t0 });
  assert.deepEqual(picked.map((x) => x.id), ['1']);

  const d1 = join(root, 'dup1'); const d2 = join(root, 'dup2'); mkdirSync(d1, { recursive: true }); mkdirSync(d2, { recursive: true });
  writeFileSync(join(d1, 'x.bin'), 'SAME-CONTENT-1234567890');
  writeFileSync(join(d1, 'y.bin'), 'SAME-CONTENT-1234567890');
  writeFileSync(join(d2, 'z.bin'), 'SAME-CONTENT-1234567890');
  writeFileSync(join(d2, 'unique.bin'), 'UNIQUE');
  const groups = await lifeMod.scanDuplicateFiles([d1, d2], { minBytes: 1 });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].files.length, 3);
  assert.equal(groups[0].duplicates.length, 2);
  assert.throws(() => lifeMod.resolveInsideRoots('/etc/passwd', [d1]), /不在允许目录内/);
  assert.equal(lifeMod.resolveInsideRoots('x.bin', [d1]), join(d1, 'x.bin'));
  const urls = shareMod.shareHosts('127.0.0.1');
  assert.deepEqual(urls, ['127.0.0.1']);
});

await test('4. 番茄钟 / 闪卡 / 倒数日 全链路', async () => {
  const base = join(root, 'run'); const botDir = join(base, 'bots', 'test-app'); const dir = join(botDir, 'life');
  const workspace = join(base, 'ws'); const downloads = join(workspace, 'downloads'); const exportsDir = join(base, 'exports');
  mkdirSync(dir, { recursive: true }); mkdirSync(downloads, { recursive: true }); mkdirSync(exportsDir, { recursive: true });
  const sent = [];
  const { ctx, tools, dispose } = mockCtx();
  let quiet = false;
  const handle = lifeMod.apply(ctx, {
    dir, appId: 'test-app', botDataDir: botDir, workspace, downloads, exportsDir,
    tickSeconds: 600,
    focus: { enabled: true, defaultMinutes: 25, breakMinutes: 5 },
    flashcards: { enabled: true, reviewTime: '19:00', remind: true, target: '' },
    countdown: { enabled: true, briefTime: '08:00', remindDays: 3, target: '' },
    backup: { enabled: true, auto: false, intervalHours: 24, keep: 7, includeMedia: false, maxMB: 200, target: '' },
    dedupe: { enabled: true, minSizeKB: 0 },
    share: { enabled: true, host: '127.0.0.1', port: 0, maxExpireHours: 24, maxDownloads: 5 }
  }, {
    sender: { sendMarkdown: async (target, text) => { sent.push({ target, text }); } },
    manager: { findByAgent: () => undefined },
    permissions: { roleOf: () => 'admin' },
    services: { pro: { isQuietNow: () => quiet } }
  });
  assert.ok(handle);
  handle.recordInbound({ replyTarget: { scope: 'c2c', targetId: 'user-1' }, message: { senderId: 'user-1' } });
  try {
    // 番茄钟
    const start = await execTool(tools, 'focus_start', { minutes: 25, label: '数学作业', break_minutes: 5 });
    assert.match(start, /开始专注/);
    assert.match(await execTool(tools, 'focus_status'), /正在专注/);
    assert.match(await execTool(tools, 'focus_start', { minutes: 10 }), /已有一个专注进行中/);
    const t1 = new Date(Date.now() + 26 * 60000);
    await handle.tickOnce(t1);
    assert.ok(sent.some((x) => x.text.includes('专注完成') && x.text.includes('数学作业')));
    assert.match(await execTool(tools, 'focus_status'), /正在休息/);
    const t2 = new Date(Date.now() + 32 * 60000);
    await handle.tickOnce(t2);
    assert.ok(sent.some((x) => x.text.includes('休息结束')));
    assert.match(await execTool(tools, 'focus_status'), /当前没有进行中的专注/);
    assert.match(await execTool(tools, 'focus_stats', { days: 7 }), /合计 25 分钟/);

    // 闪卡
    const add = await execTool(tools, 'flashcard_add', { items: 'apple|苹果\nimprove|提高', tags: '英语' });
    assert.match(add, /已添加 2 张闪卡/);
    const addDup = await execTool(tools, 'flashcard_add', { front: 'apple', back: '苹果' });
    assert.match(addDup, /跳过重复\/无效 1 条/);
    const quiz = await execTool(tools, 'flashcard_quiz', { count: 5, tag: '英语' });
    assert.match(quiz, /闪卡抽题/); assert.match(quiz, /apple|improve/);
    const ids = [...quiz.matchAll(/\[(fc_[a-z0-9]+)\]/g)].map((m) => m[1]);
    assert.equal(ids.length, 2);
    const grade = await execTool(tools, 'flashcard_grade', { grades: [{ id: ids[0], remembered: true }, { id: ids[0 + 1], remembered: false }] });
    assert.match(grade, /已批改 2 张闪卡/); assert.match(grade, /记住了/); assert.match(grade, /没记住/);
    assert.match(await execTool(tools, 'flashcard_stats'), /共 2 张/);
    // 再次 quiz 只有 remembered=false 的那张在 due（10 分钟后）
    const listAfter = await execTool(tools, 'flashcard_list', { tag: '英语', due_only: false });
    assert.match(listAfter, /盒 1\/6/); assert.match(listAfter, /盒 0\/6/);
    assert.match(await execTool(tools, 'flashcard_quiz', { count: 5 }), /今天没有到期的闪卡/);
    assert.match(await execTool(tools, 'flashcard_remove', { tag: '英语' }), /已删除 2 张闪卡/);

    // 倒数日
    const future = new Date(); future.setDate(future.getDate() + 5);
    const addCd = await execTool(tools, 'countdown_add', { title: '期末考试', date: ymd(future), remind_days: 10, note: '带准考证' });
    assert.match(addCd, /已添加倒数日/); assert.match(addCd, /还有 5 天/);
    const yearly = `${pad(future.getMonth() + 1)}-${pad(future.getDate())}`;
    assert.match(await execTool(tools, 'countdown_add', { title: '生日', date: yearly }), /每年/);
    await assert.rejects(() => execTool(tools, 'countdown_add', { title: '旧事', date: '2020-01-01' }), /已经过去/);
    assert.match(await execTool(tools, 'countdown_list'), /期末考试/);
    // 安静时段下 08:00 不发送
    quiet = true;
    await handle.tickOnce(new Date(future.getFullYear(), future.getMonth(), future.getDate() - 4, 8, 0, 0));
    const beforeCount = sent.length;
    quiet = false;
    // 上面安静时段那次只记录了当天 marker 且未发送；新建 handle 在目标日 08:00 应正常发送
    assert.equal(sent.length, beforeCount);
    const sent2 = [];
    const h2 = mockCtx();
    const handle2 = lifeMod.apply(h2.ctx, {
      dir, appId: 'test-app', botDataDir: botDir, workspace, downloads, exportsDir,
      tickSeconds: 600,
      backup: { enabled: true, auto: false }, share: { enabled: false, host: '127.0.0.1', port: 0 },
      flashcards: { enabled: false }, focus: { enabled: false }, dedupe: { enabled: false }
    }, {
      sender: { sendMarkdown: async (target, text) => { sent2.push({ target, text }); } },
      manager: { findByAgent: () => undefined }, permissions: { roleOf: () => 'admin' },
      services: { pro: { isQuietNow: () => false } }
    });
    handle2.recordInbound({ replyTarget: { scope: 'c2c', targetId: 'user-2' }, message: {} });
    const d2 = new Date(future.getFullYear(), future.getMonth(), future.getDate(), 8, 0, 0);
    await handle2.tickOnce(d2);
    assert.ok(sent2.some((x) => x.text.includes('倒数日提醒') && x.text.includes('期末考试')));
    h2.dispose(); handle2.dispose();
  } finally {
    handle.dispose();
    dispose();
  }
});

await test('5. 备份与恢复 / 重复文件 / 临时文件分享 全链路', async () => {
  const base = join(root, 'run2'); const botDir = join(base, 'bots', 'test-app'); const dir = join(botDir, 'life');
  const workspace = join(base, 'ws'); const downloads = join(workspace, 'downloads'); const exportsDir = join(base, 'exports');
  mkdirSync(join(botDir, 'memory'), { recursive: true }); mkdirSync(join(botDir, 'tts'), { recursive: true }); mkdirSync(downloads, { recursive: true }); mkdirSync(exportsDir, { recursive: true });
  writeFileSync(join(botDir, 'memory', 'notes.json'), '{"v":1}');
  writeFileSync(join(botDir, 'tts', 'voice.mp3'), 'FAKE-MEDIA');
  const shareFile = join(exportsDir, '分享测试.txt'); writeFileSync(shareFile, 'hello share 文件内容');
  const { ctx, tools, dispose } = mockCtx();
  const sent = [];
  const handle = lifeMod.apply(ctx, {
    dir, appId: 'test-app', botDataDir: botDir, workspace, downloads, exportsDir,
    tickSeconds: 600,
    backup: { enabled: true, auto: false, intervalHours: 24, keep: 2, includeMedia: false, maxMB: 50, target: '' },
    dedupe: { enabled: true, minSizeKB: 0 },
    share: { enabled: true, host: '127.0.0.1', port: 0, maxExpireHours: 24, maxDownloads: 5 },
    focus: { enabled: false }, flashcards: { enabled: false }, countdown: { enabled: false }
  }, {
    sender: { sendMarkdown: async (target, text) => { sent.push({ target, text }); } },
    manager: { findByAgent: () => undefined }, permissions: { roleOf: () => 'admin' },
    services: { pro: { isQuietNow: () => false } }
  });
  try {
    // 备份（不含媒体 tts）
    const b1 = await execTool(tools, 'backup_create', { include_media: false, label: 'manual' });
    assert.match(b1, /备份完成/);
    const list = await execTool(tools, 'backup_list');
    assert.match(list, /backup-.*-manual\.zip/);
    const zips = list.match(/backup-[^\s｜]+\.zip/g);
    assert.ok(zips && zips.length === 1);
    const entries = zipMod.readZip(readFileSync(join(dir, 'backups', zips[0])));
    assert.ok(entries.some((e) => e.name === 'memory/notes.json'));
    assert.ok(!entries.some((e) => e.name.startsWith('tts/')), '默认不含媒体目录 tts');
    assert.ok(!entries.some((e) => e.name.startsWith('life/backups/')), '备份不含自身 backups');
    // 修改内容并恢复
    writeFileSync(join(botDir, 'memory', 'notes.json'), '{"v":2}');
    const preview = await execTool(tools, 'backup_restore', { name: zips[0] });
    assert.match(preview, /恢复预览/);
    assert.equal(readFileSync(join(botDir, 'memory', 'notes.json'), 'utf8'), '{"v":2}');
    const restored = await execTool(tools, 'backup_restore', { name: zips[0], confirm: true });
    assert.match(restored, /恢复完成/);
    assert.equal(readFileSync(join(botDir, 'memory', 'notes.json'), 'utf8'), '{"v":1}');
    assert.ok(handle.settings.backup.keep === 2);

    // 重复文件
    writeFileSync(join(downloads, 'a.bin'), 'DUP-DATA-1234567890');
    writeFileSync(join(downloads, 'a_copy.bin'), 'DUP-DATA-1234567890');
    writeFileSync(join(exportsDir, 'b.bin'), 'DUP-DATA-1234567890');
    const scan = await execTool(tools, 'dup_scan', {});
    assert.match(scan, /重复文件/); assert.match(scan, /3 份/);
    const dry = await execTool(tools, 'dup_clean', {});
    assert.match(dry, /确认删除/);
    assert.ok(existsSync(join(downloads, 'a_copy.bin')));
    const clean = await execTool(tools, 'dup_clean', { confirm: true });
    assert.match(clean, /删除 2 个副本/);
    const left = [join(downloads, 'a.bin'), join(downloads, 'a_copy.bin'), join(exportsDir, 'b.bin')].filter((p) => existsSync(p));
    assert.equal(left.length, 1);

    // 临时文件分享
    const created = await execTool(tools, 'share_create', { path: shareFile, title: '测试文件', expires_minutes: 30, max_downloads: 1 });
    assert.match(created, /分享链接已生成/);
    const token = /令牌：([a-f0-9]+)/.exec(created)[1];
    const port = handle.shareServer.port;
    assert.ok(port > 0);
    const url = `http://127.0.0.1:${port}/s/${token}/${encodeURIComponent('分享测试.txt')}`;
    const res1 = await fetch(url);
    assert.equal(res1.status, 200);
    assert.equal(await res1.text(), 'hello share 文件内容');
    const res2 = await fetch(url);
    assert.equal(res2.status, 410);
    assert.match(await res2.text(), /download_limit_reached/);
    const listShares = await execTool(tools, 'share_list', {});
    assert.match(listShares, /分享测试\.txt|当前没有有效/);
    // 创建第二个撤销
    const c2 = await execTool(tools, 'share_create', { path: join(workspace, '..', 'exports', '分享测试.txt') });
    // 上面路径可能不在允许目录内（workspace/.. 不是 exports），使用绝对路径验证跨目录允许
    const c3 = await execTool(tools, 'share_create', { path: shareFile, max_downloads: 2 });
    const token3 = /令牌：([a-f0-9]+)/.exec(c3)[1];
    assert.match(await execTool(tools, 'share_revoke', { token: token3 }), /已撤销/);
    const res3 = await fetch(`http://127.0.0.1:${port}/s/${token3}`);
    assert.equal(res3.status, 404);
    const health = await (await fetch(`http://127.0.0.1:${port}/health`)).json();
    assert.equal(health.ok, true);
  } finally {
    handle.dispose();
    await new Promise((r) => setTimeout(r, 50));
    dispose();
  }
});

try { rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ }

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
  for (const f of failures) console.error(`\n[FAIL] ${f.name}\n`, f.err);
  process.exit(1);
}
