// v0.52.4 补充修复回归：副机器人视图保护主号绑定面板；hub/pro 管理员判定 fail-closed
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as hub from './lib/extras/hub/index.js';
import * as pro from './lib/extras/pro/index.js';

const results = [];
async function test(name, fn) { try { await fn(); results.push([name, true]); console.log('  ✅ ' + name); } catch (err) { results.push([name, false]); console.log('  ❌ ' + name + ': ' + (err?.stack || err)); } }
const root = mkdtempSync(join(tmpdir(), 'qqbot-v0524-'));

await test('1. 副机器人视图不再渲染主号 BindPanelBody，给出明确提示（防误删主号凭据）', async () => {
  const src = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  assert.ok(src.includes('data-bind-guard'), '缺少副机器人绑定保护标记');
  assert.ok(src.includes('managerAppId !== null ? (0, react.createElement)("div", {'), '副机器人视图应走提示而不是 BindPanelBody');
  assert.ok(src.includes('当前正在管理副机器人（AppID：'), '缺少中文提示');
  assert.ok(src.includes('const managerAppId = managerAppIdOf(activeBotSnap);'), 'QQBotView 应计算 managerAppId');
  const saveIdx = src.indexOf('onCancel ? "保存凭据" : "保存"');
  const beforeSave = src.slice(Math.max(0, saveIdx - 600), saveIdx);
  assert.ok(beforeSave.includes('disabled: busy') && !beforeSave.includes('!appSecret.trim()'), '凭据保存按钮不应因空值禁用，否则行内红框红字无法触发');
});

await test('1b. life 模块管理员判定也已改为 fail-closed', async () => {
  const lifeSrc = readFileSync(new URL('./lib/extras/life/index.js', import.meta.url), 'utf8');
  assert.ok(lifeSrc.includes('if (!sid) return false;'), 'life 缺少 fail-closed 判定');
  assert.ok(!lifeSrc.includes('if (!senderId) return true;'), 'life 仍残留 fail-open');
  assert.ok(lifeSrc.includes('role === \'admin\' || role === \'superadmin\''), 'life 应仅放行管理员角色');
});

await test('2. hub 管理员工具 fail-closed：空 exec/空 senderId/未知角色均拒绝，管理员与 trustedAdmin 放行', async () => {
  const dir = join(root, 'hub'); mkdirSync(dir, { recursive: true });
  const tools = new Map();
  const ctx = { logger: { info() {}, warn() {}, error() {} }, get: (k) => k === 'tools' ? { register: (d) => tools.set(d.name, d) } : undefined };
  const cfg = { enabled: true, dir, appId: 'bot-h', toolSuffix: '', email: { enabled: true, accounts: '' } };
  const h = await hub.apply(ctx, cfg, { permissions: { roleOf: (id) => id === 'admin1' ? 'admin' : undefined }, manager: {}, sender: {} });
  const send = tools.get('email_send');
  assert.ok(send, 'email_send 应已注册');
  const args = { to: 'nobody@example.com', subject: 't', text: 'x' };
  await assert.rejects(() => send.execute(args), /仅管理员/);
  await assert.rejects(() => send.execute(args, { session: {} }), /仅管理员/);
  await assert.rejects(() => send.execute(args, { session: { senderId: '  ' } }), /仅管理员/);
  await assert.rejects(() => send.execute(args, { session: { senderId: 'unknown' } }), /仅管理员/);
  // 管理员与 trustedAdmin 应越过权限门（后续可能因无邮箱账号失败，但不应再报“仅管理员”）
  for (const exec of [{ trustedAdmin: true }, { session: { senderId: 'admin1' } }]) {
    try { await send.execute(args, exec); } catch (e) { assert.ok(!/仅管理员/.test(String(e?.message || e)), '不应被管理员门拦截：' + e?.message); }
  }
  assert.equal(typeof h, 'object');
});

await test('3. pro isAdminExec fail-closed + 安静时段无 senderId 不再默认按管理员放行', async () => {
  const dir = join(root, 'pro'); mkdirSync(dir, { recursive: true });
  const tools = new Map();
  const ctx = { logger: { info() {}, warn() {}, error() {} }, get: (k) => k === 'tools' ? { register: (d) => tools.set(d.name, d) } : undefined };
  const perms = { roleOf: (id) => id === 'admin1' ? 'admin' : undefined };
  const handle = pro.apply(ctx, { dir, appId: 'bot-p', toolSuffix: '', quiet: { enabled: true, start: '00:00', end: '23:59', blockInbound: true, allowAdmin: true } }, { permissions: perms });
  try {
    assert.equal(handle.isAdminExec({ trustedAdmin: true }), true);
    assert.equal(handle.isAdminExec(undefined), false);
    assert.equal(handle.isAdminExec({ session: {} }), false);
    assert.equal(handle.isAdminExec({ session: { senderId: 'unknown' } }), false);
    const okExec = { session: { senderId: 'admin1' } };
    assert.equal(handle.isAdminExec(okExec), true);
    assert.equal(handle.preInbound({ message: { senderId: '', content: 'x' }, replyTarget: { scope: 'c2c', targetId: 'u1' } }), true, '无 senderId 的事件应被安静时段拦截');
    assert.equal(handle.preInbound({ message: { senderId: 'admin1', content: 'x' }, replyTarget: { scope: 'c2c', targetId: 'u1' } }), false, '明确管理员应可穿透安静时段');
  } finally { handle.dispose(); }
});

console.log(`\nv0.52.4 补充修复结果：${results.filter(r => r[1]).length} 项通过，${results.filter(r => !r[1]).length} 项失败`);
if (results.some(r => !r[1])) process.exit(1);
