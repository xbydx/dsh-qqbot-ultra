// v0.38.0 测试：实用增强与安卓远程控制（课表/学习助手/安静时段/存储清理/收藏夹/收集箱/模型兜底与预算/打卡/远程桥）+ 配置校验 + 设置页 UI
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, mkdirSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'qqbot-v0380-'));
process.env.QQBOT_DATA_DIR = join(root, 'data');
let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
  catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.stack ?? err}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function mockCtx(services = {}) {
  const tools = [];
  const ctx = {
    logger: { info: () => {}, warn: () => {}, error: () => {} },
    get: (name) => name === 'tools' ? { register: (def) => { tools.push(def); return () => {}; } } : services[name],
    effect: () => () => {},
    inject: (_d, fn) => { fn(ctx); }
  };
  return { ctx, tools };
}
async function execTool(defs, name, args = {}, exec = {}) {
  const def = defs.find((d) => d.name === name);
  assert.ok(def, `工具 ${name} 未注册`);
  const out = await def.execute(args, exec);
  return typeof out === 'string' ? out : (out?.text ?? JSON.stringify(out));
}

console.log('\n== v0.38.0 实用增强与远控测试 ==');

const time = await import('./lib/extras/pro/time.js');
const pro = await import('./lib/extras/pro/index.js');
const remote = await import('./lib/extras/pro/remote.js');

await test('1. 版本与设置页 UI / 默认配置齐全', async () => {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, '0.56.1');
  const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  for (const marker of ['"ops", "diag", "deps", "pro", "life", "mods", "backup"]', 'id: "pro"', '// v0.38.0 实用增强与安卓远程控制', 'const proTheme = theme("pro"', '实用增强与远控', 'proTheme', '安卓远程控制', '课表 / 日历提醒', '模型故障自动兜底与预算熔断']) {
    assert.ok(client.includes(marker), `client.js 缺少 ${marker}`);
  }
  const cfg = readFileSync(new URL('./lib/config.js', import.meta.url), 'utf8');
  assert.ok(cfg.includes('pro: Schema.any()'));
});

await test('2. 配置白名单校验通过并拒绝未知字段/越界值', async () => {
  const { validateEditableConfigPatch } = await import('./lib/runtime/config-routes.js');
  const out = validateEditableConfigPatch({ extras: { pro: {
    enabled: true, tickSeconds: 30,
    calendar: { enabled: true, items: '周一 08:00-09:30 语文 @教室', briefTime: '07:00', remindMinutes: 10, target: '' },
    study: { enabled: true, reviewTime: '20:00', remind: true, target: '', words: 'apple=苹果', poems: '' },
    quiet: { enabled: false, start: '23:00', end: '07:00', blockInbound: true, allowAdmin: true },
    storage: { enabled: true, autoClean: false, retainDays: 30, intervalHours: 24 },
    bookmarks: { enabled: true },
    collect: { enabled: true, members: '张三,李四', remindHours: 24, target: '' },
    modelGuard: { enabled: true, primary: '', fallbacks: 'a/b', cooldownMinutes: 5, timeoutMs: 45000 },
    budget: { enabled: true, dailyLimit: 5, monthlyLimit: 50, pauseOnExceed: true, alertTarget: '' },
    habit: { enabled: true, keywords: '打卡', remindTime: '21:00', target: '' },
    remote: { enabled: false, host: '127.0.0.1', port: 18790, allowShell: false, allowWrite: false, token: '' }
  } } });
  assert.equal(out.extras.pro.budget.dailyLimit, 5);
  assert.throws(() => validateEditableConfigPatch({ extras: { pro: { remote: { port: 99999 } } } }), /必须在/);
  assert.throws(() => validateEditableConfigPatch({ extras: { pro: { hack: true } } }), /不支持修改字段/);
});

await test('3. 课表解析 / 安静时段 / ICS 解析纯函数', async () => {
  const items = time.parseTimetableItems('# 注释\n周一 08:00-09:30 语文 @教室\n2027-01-05 14:00 家长会 @会议室\n周三 10:00 数学');
  assert.equal(items.length, 3);
  assert.equal(items[0].weekday, 1); assert.equal(items[0].start, '08:00'); assert.equal(items[0].end, '09:30'); assert.equal(items[0].location, '教室');
  assert.equal(items[1].date, '2027-01-05'); assert.equal(items[1].end, '15:00');
  assert.equal(time.inQuietWindow(new Date(2026, 0, 1, 23, 30), '23:00', '07:00'), true);
  assert.equal(time.inQuietWindow(new Date(2026, 0, 1, 6, 59), '23:00', '07:00'), true);
  assert.equal(time.inQuietWindow(new Date(2026, 0, 1, 12, 0), '23:00', '07:00'), false);
  const ics = 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:a1\nSUMMARY:数学课\nDTSTART:20270105T080000\nDTEND:20270105T093000\nLOCATION:101\nEND:VEVENT\nBEGIN:VEVENT\nSUMMARY:周会\nDTSTART:20270105T100000\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE\nEND:VEVENT\nEND:VCALENDAR';
  const evs = time.parseICS(ics);
  assert.equal(evs.length, 3);
  assert.equal(evs[0].title, '数学课'); assert.equal(evs[0].date, '2027-01-05'); assert.equal(evs[0].start, '08:00');
  assert.ok(evs.some((e) => e.title === '周会' && e.weekday === 1));
  assert.ok(time.nextReviewAt(2, new Date(2026, 0, 1)) > new Date(2026, 0, 1).getTime() + 86400000);
});

await test('4. 远程路径限制 / ZIP 生成 / 模型兜底纯函数', async () => {
  const ws = join(root, 'ws'); mkdirSync(ws, { recursive: true });
  assert.equal(pro.resolveInsideRoots('a.txt', [ws]), join(ws, 'a.txt'));
  assert.throws(() => pro.resolveInsideRoots('/etc/passwd', [ws]), /不在允许目录内/);
  assert.throws(() => pro.resolveInsideRoots(join(ws, '..', 'x'), [ws]), /不在允许目录内/);
  const zip = pro.makeZip([{ name: '张三/a.txt', data: 'hello' }, { name: '李四/b.txt', data: 'world' }]);
  assert.equal(zip[0], 0x50); assert.equal(zip[1], 0x4b);
  const st = { failedRoutes: {} };
  const calls = [];
  const res = await pro.runWithFallback({ candidates: [{ provider: 'p', model: 'm1' }, { provider: 'p', model: 'm2' }], state: st, cooldownMs: 60000, call: async (c) => { calls.push(c.model); return c.model === 'm1' ? { ok: false, error: 'rate limit' } : { ok: true, text: 'hi' }; } });
  assert.equal(res.ok, true); assert.equal(res.fallback, true); assert.equal(res.used, 'p/m2');
  assert.ok(st.failedRoutes['p/m1'] > Date.now());
  const res2 = await pro.runWithFallback({ candidates: [{ provider: 'p', model: 'm1' }, { provider: 'p', model: 'm2' }], state: st, cooldownMs: 60000, call: async (c) => ({ ok: true, text: c.model }) });
  assert.equal(res2.ok, true); assert.equal(res2.used, 'p/m2');
  assert.equal(calls.length, 2);
});

await test('5. 实用增强工具全链路（日历/错题本/收藏夹/收集箱/打卡/存储清理/远程桥）', async () => {
  const { ctx, tools } = mockCtx();
  const sent = [];
  const workspace = join(root, 'workspace'); mkdirSync(workspace, { recursive: true });
  const botDataDir = join(root, 'bots', 'test'); mkdirSync(botDataDir, { recursive: true });
  const downloads = join(workspace, 'downloads'); mkdirSync(downloads, { recursive: true });
  const exportsDir = join(root, 'exports'); mkdirSync(exportsDir, { recursive: true });
  const usageDir = join(root, 'usage'); mkdirSync(usageDir, { recursive: true });
  const records = {
    adminAgent: { turnMeta: { senderId: 'admin', senderName: '管理员' }, replyTarget: { scope: 'group', targetId: 'g1' } },
    guestAgent: { turnMeta: { senderId: 'guest', senderName: '小明' }, replyTarget: { scope: 'group', targetId: 'g1' } }
  };
  const deps = {
    manager: { findByAgent: (a) => records[a?.id] },
    resolveTarget: (a) => records[a?.id]?.replyTarget,
    permissions: { roleOf: (id) => id === 'admin' ? 'admin' : 'guest' },
    sender: { sendMarkdown: async (target, text) => { sent.push({ target, text }); } }
  };
  const handle = pro.apply(ctx, {
    enabled: true, tickSeconds: 3600, dir: join(root, 'pro-data'), botDataDir, workspace, downloads, exportsDir, usageDir,
    appId: 'test-bot', extras: { usage: { inputPricePerM: 2, outputPricePerM: 8, dailyBudget: 0, monthlyBudget: 0, currency: 'CNY' } },
    calendar: { enabled: true, items: '', briefTime: '07:00', remindMinutes: 10, target: 'group:g1' },
    study: { enabled: true, reviewTime: '20:00', remind: true, target: '', words: 'apple=苹果\nbook=书', poems: '上句=下句' },
    quiet: { enabled: false, start: '23:00', end: '07:00', blockInbound: true, allowAdmin: true },
    storage: { enabled: true, autoClean: false, retainDays: 30, intervalHours: 24 },
    bookmarks: { enabled: true },
    collect: { enabled: true, members: '小明,小红', remindHours: 24, target: '' },
    modelGuard: { enabled: true, primary: '', fallbacks: '', cooldownMinutes: 5, timeoutMs: 45000 },
    budget: { enabled: true, dailyLimit: 0, monthlyLimit: 0, pauseOnExceed: true, alertTarget: '' },
    habit: { enabled: true, keywords: '打卡', remindTime: '21:00', target: '' },
    remote: { enabled: true, host: '127.0.0.1', port: 0, allowShell: false, allowWrite: false, token: '' }
  }, deps);
  assert.ok(handle);
  const adminExec = { agent: { id: 'adminAgent' } };
  const guestExec = { agent: { id: 'guestAgent' } };
  // 日历
  const addTxt = await execTool(tools, handle.settings.toolSuffix ? 'calendar_add' : 'calendar_add', { title: '数学课', weekday: 1, start: '08:00', end: '09:30', location: '101' });
  assert.ok(addTxt.includes('数学课'));
  const listTxt = await execTool(tools, 'calendar_list', { days: 14 });
  assert.ok(listTxt.includes('数学课'));
  const icsTxt = await execTool(tools, 'calendar_import_ics', { text: 'BEGIN:VEVENT\nSUMMARY:家长会\nDTSTART:20270105T140000\nEND:VEVENT' });
  assert.ok(icsTxt.includes('已导入 1'));
  // 错题本
  const ms = await execTool(tools, 'mistake_add', { subject: '数学', question: '1+1=?', answer: '2', analysis: '基础题' }, guestExec);
  assert.ok(ms.includes('已录入错题'));
  const id = /\[(ms-[^\]]+)\]/.exec(ms)[1];
  const review = await execTool(tools, 'mistake_review', { subject: '数学' }, guestExec);
  assert.ok(!review.includes('基础题'));
  const check = await execTool(tools, 'study_check', { id, correct: true }, guestExec);
  assert.ok(check.includes('答对')); assert.ok(check.includes('2'));
  const dict = await execTool(tools, 'dictation_make', { mode: 'dictation', count: 2 });
  assert.ok(dict.includes('答案'));
  // 收藏夹（工具 + 引用消息自动收藏）
  const bm = await execTool(tools, 'bookmark_save', { text: 'https://example.com 好文章', tags: ['阅读'] }, guestExec);
  assert.ok(bm.includes('已收藏'));
  const quoteCtx = { message: { senderId: 'guest', senderName: '小明', content: '收藏' }, replyTarget: { scope: 'group', targetId: 'g1' }, state: { quote: { text: '老师布置的作业：第 10 页' } } };
  assert.equal(handle.preInbound(quoteCtx), true);
  assert.ok(sent.some((x) => x.text.includes('已收藏到本会话收藏夹')));
  const bl = await execTool(tools, 'bookmark_list', {}, guestExec);
  assert.ok(bl.includes('第 10 页') && bl.includes('好文章'));
  const be = await execTool(tools, 'bookmark_export', {}, guestExec);
  assert.ok(be.includes('bookmarks-') && existsSync(be.split('：').pop()));
  // 收集箱
  const cc = await execTool(tools, 'collect_create', { title: '作文', deadline: '2030-01-01 18:00', members: '小明,小红' }, guestExec);
  const taskId = /\[(ct-[^\]]+)\]/.exec(cc)[1];
  const sub = await execTool(tools, 'collect_submit', { task_id: taskId, text: '我的作文内容' }, guestExec);
  assert.ok(sub.includes('已归档'));
  const sub2 = await execTool(tools, 'collect_submit', { task_id: taskId, text: '我的作文内容' }, guestExec);
  assert.ok(sub2.includes('未重复归档'));
  const miss = await execTool(tools, 'collect_missing', { task_id: taskId }, guestExec);
  assert.ok(miss.includes('小红') && !miss.includes('小明'));
  const pack = await execTool(tools, 'collect_pack', { task_id: taskId }, guestExec);
  const zipPath = pack.split('：').pop();
  assert.ok(existsSync(zipPath) && readFileSync(zipPath).subarray(0, 2).toString() === 'PK');
  // 打卡
  const hi = { message: { senderId: 'guest', senderName: '小明', content: '打卡' }, replyTarget: { scope: 'group', targetId: 'g1' } };
  assert.equal(handle.preInbound(hi), true);
  assert.ok(sent.some((x) => x.text.includes('打卡成功')));
  assert.equal(handle.preInbound(hi), true);
  assert.ok(sent.some((x) => x.text.includes('已经打过卡')));
  const hs = await execTool(tools, 'habit_status', {}, guestExec);
  assert.ok(hs.includes('小明'));
  const bf = await execTool(tools, 'habit_backfill', { user: '小红', date: '2026-01-01' }, adminExec);
  assert.ok(bf.includes('补卡'));
  // 安静时段
  const now = new Date();
  const fmt = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  await execTool(tools, 'quiet_set', { enabled: true, start: fmt(new Date(now.getTime() - 60000)), end: fmt(new Date(now.getTime() + 60000)), blockInbound: true, allowAdmin: true }, adminExec);
  assert.equal(handle.preInbound({ message: { senderId: 'guest', senderName: '小明', content: '普通问题' }, replyTarget: { scope: 'group', targetId: 'g1' } }), true);
  assert.equal(handle.preInbound({ message: { senderId: 'admin', senderName: '管理员', content: '管理指令' }, replyTarget: { scope: 'group', targetId: 'g1' } }), false);
  await execTool(tools, 'quiet_set', { enabled: false }, adminExec);
  // 存储清理
  const oldFile = join(downloads, 'old.bin'); writeFileSync(oldFile, Buffer.alloc(2048, 1));
  const oldTime = new Date(Date.now() - 40 * 86400000); utimesSync(oldFile, oldTime, oldTime);
  const fresh = join(downloads, 'fresh.bin'); writeFileSync(fresh, 'x');
  const ov = await execTool(tools, 'storage_overview', {}, adminExec);
  assert.ok(ov.includes('可清理') && ov.includes('受保护'));
  const dry = await execTool(tools, 'storage_clean', { categories: ['downloads'], older_than_days: 30 }, adminExec);
  assert.ok(dry.includes('清理预览') && existsSync(oldFile));
  const real = await execTool(tools, 'storage_clean', { categories: ['downloads'], older_than_days: 30, dry_run: false, confirm: true }, adminExec);
  assert.ok(real.includes('清理完成') && !existsSync(oldFile) && existsSync(fresh));
  // 预算熔断
  const day = new Date().toLocaleDateString('sv-SE');
  writeFileSync(join(usageDir, 'usage.json'), JSON.stringify({ days: { [day]: { input: 900000000, output: 0, cacheRead: 0, cacheWrite: 0, requests: 3 } } }));
  await execTool(tools, 'budget_status', {});
  // 远程控制桥
  await sleep(80);
  const st = await execTool(tools, 'remote_status', {});
  assert.ok(st.includes('运行中'));
  const port = handle.remoteBridge.getStatus().port;
  assert.ok(port > 0);
  const pr = await execTool(tools, 'remote_pair_code', {}, adminExec);
  const code = /配对码：(\d{6})/.exec(pr)[1];
  const pairRes = await fetch(`http://127.0.0.1:${port}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, deviceName: '测试安卓' }) });
  assert.equal(pairRes.status, 200);
  const paired = await pairRes.json();
  assert.ok(paired.ok && paired.token);
  const auth = { authorization: `Bearer ${paired.token}`, 'content-type': 'application/json' };
  const ping = await (await fetch(`http://127.0.0.1:${port}/api/command`, { method: 'POST', headers: auth, body: JSON.stringify({ command: 'ping', args: { echo: 'hi' } }) })).json();
  assert.equal(ping.ok, true); assert.equal(ping.echo, 'hi');
  const ls = await (await fetch(`http://127.0.0.1:${port}/api/command`, { method: 'POST', headers: auth, body: JSON.stringify({ command: 'list_files', args: { path: workspace } }) })).json();
  assert.ok(ls.ok && Array.isArray(ls.entries));
  const bad = await fetch(`http://127.0.0.1:${port}/api/command`, { method: 'POST', headers: auth, body: JSON.stringify({ command: 'run_shell', args: { command: 'echo hi' } }) });
  assert.equal(bad.status, 403);
  const unauth = await fetch(`http://127.0.0.1:${port}/api/device`);
  assert.equal(unauth.status, 401);
  const audit = await execTool(tools, 'remote_audit', {}, adminExec);
  assert.ok(audit.includes('ping'));
  handle.dispose();
});

console.log(`\nTOTAL pass=${passed} fail=${failures.length}`);
if (failures.length) { for (const f of failures) console.error(f.name, f.err); try { rmSync(root, { recursive: true, force: true }); } catch {} process.exit(1); }
try { rmSync(root, { recursive: true, force: true }); } catch {}
