// v0.52.0 测试：提问与审批 → 敏感权限私发给超级管理员
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ApprovalChannel } from './lib/features/approval-channel.js';

let passed = 0; const failures = [];
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
  catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.52.0 敏感权限私发给超级管理员测试 ==');
const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const routes = readFileSync(new URL('./lib/runtime/config-routes.js', import.meta.url), 'utf8');

function makeChannel({ privateOn = true, superAdmins = ['sa-1', 'sa-2'] } = {}) {
  const sent = [];
  const sender = { sendMarkdown: async (target, text, opts) => { sent.push({ target, text, keyboard: opts?.keyboard }); } };
  const permissions = {
    superAdminIds: () => superAdmins,
    roleOf: (id) => id === 'sa-1' || id === 'sa-2' ? 'superadmin' : (id === 'admin-1' ? 'admin' : 'guest'),
    tierOf: (id) => id === 'sa-1' || id === 'sa-2' || id === 'admin-1' ? 'admin' : 'normal',
  };
  const manager = { permissions, getSessionRecord: () => undefined };
  const config = { access: { c2cMode: 'open', c2cAllow: [] }, extras: { security: { approvalPrivateToSuperAdmin: privateOn } } };
  const logger = { info: () => {}, warn: () => {}, error: () => {} };
  const channel = new ApprovalChannel(manager, sender, config, logger);
  return { channel, sent };
}
function buttonData(keyboard, which = 0) {
  return keyboard.content.rows[0].buttons[which].action.data;
}

await test('1. 版本三处一致为 0.56.1', async () => {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
  assert.equal(pkg.version, '0.56.1');
  assert.equal(PLUGIN_VERSION, '0.56.1');
  assert.ok(client.includes('const PLUGIN_VERSION = "0.56.1"'));
});

await test('2. 设置页「提问与审批」包含私发超级管理员开关与搜索入口', async () => {
  const interact = client.slice(client.indexOf('const interactTheme = theme("interact"'), client.indexOf('const modelTheme = theme("model"'));
  assert.ok(interact.includes('subblock("敏感权限私发给超级管理员"'));
  assert.ok(interact.includes('extrasSwitch("security", "approvalPrivateToSuperAdmin"'));
  assert.ok(interact.includes('敏感操作审批私发给超级管理员'));
  const idx = client.slice(client.indexOf('const SETTINGS_SEARCH_INDEX = ['), client.indexOf('function SettingsSearch('));
  assert.ok(idx.includes('theme: "interact"') && idx.includes('section: "敏感权限私发给超级管理员"'));
  assert.ok(routes.includes("approvalPrivateToSuperAdmin: 'boolean'"));
  assert.ok(client.includes('approvalPrivateToSuperAdmin: false'));
});

await test('3. 配置校验：接受布尔值、拒绝字符串', async () => {
  const { validateEditableConfigPatch } = await import('./lib/runtime/config-routes.js');
  const ok = validateEditableConfigPatch({ extras: { security: { approvalPrivateToSuperAdmin: true } } });
  assert.equal(ok.extras.security.approvalPrivateToSuperAdmin, true);
  const ok2 = validateEditableConfigPatch({ extras: { security: { approvalPrivateToSuperAdmin: false } } });
  assert.equal(ok2.extras.security.approvalPrivateToSuperAdmin, false);
  assert.throws(() => validateEditableConfigPatch({ extras: { security: { approvalPrivateToSuperAdmin: 'yes' } } }));
});

await test('4. 开启后审批只 c2c 私发全部超级管理员，附来源，不发原群聊', async () => {
  const { channel, sent } = makeChannel({ privateOn: true });
  const pending = channel.park({ sessionKey: 'group:g1' }, { scope: 'group', targetId: 'g1' }, { toolName: 'shell', reason: '执行命令' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(sent.length, 2);
  assert.deepEqual(sent.map((x) => x.target), [{ scope: 'c2c', targetId: 'sa-1' }, { scope: 'c2c', targetId: 'sa-2' }]);
  assert.ok(sent.every((x) => x.text.includes('来源：群聊（g1）') && x.text.includes('仅私发给超级管理员审批')));
  // 普通用户/管理员点击无效
  const data = buttonData(sent[0].keyboard, 0);
  assert.equal(channel.handleInteraction({ user_openid: 'guest-1', data: { resolved: { button_data: data } } }), false);
  assert.equal(channel.handleInteraction({ user_openid: 'admin-1', data: { resolved: { button_data: data } } }), false);
  // 超级管理员点击允许一次 -> 结算
  assert.equal(channel.handleInteraction({ user_openid: 'sa-2', data: { resolved: { button_data: data } } }), true);
  assert.equal(await pending, 'allowed-once');
  // 旧卡片再次点击无效
  assert.equal(channel.handleInteraction({ user_openid: 'sa-1', data: { resolved: { button_data: data } } }), false);
});

await test('5. 超级管理员拒绝按钮生效；未配置超级管理员时回退当前会话', async () => {
  const { channel, sent } = makeChannel({ privateOn: true });
  const pending = channel.park({ sessionKey: 'c2c:u1' }, { scope: 'c2c', targetId: 'u1' }, { toolName: 't', reason: 'r' });
  await new Promise((r) => setTimeout(r, 10));
  const denyData = buttonData(sent[0].keyboard, 1);
  assert.equal(channel.handleInteraction({ user_openid: 'sa-1', data: { resolved: { button_data: denyData } } }), true);
  assert.equal(await pending, 'rejected');

  const fb = makeChannel({ privateOn: true, superAdmins: [] });
  const p2 = fb.channel.park({ sessionKey: 'group:g2' }, { scope: 'group', targetId: 'g2' }, { toolName: 't', reason: 'r' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(fb.sent.length, 1);
  assert.deepEqual(fb.sent[0].target, { scope: 'group', targetId: 'g2' });
  assert.ok(!fb.sent[0].text.includes('仅私发给超级管理员审批'));
  fb.channel.cancelPending('group:g2');
  assert.equal(await p2, 'cancelled');
});

await test('6. 默认关闭时仍走原会话，白名单校验与原有行为保持', async () => {
  const { channel, sent } = makeChannel({ privateOn: false });
  const pending = channel.park({ sessionKey: 'group:g3' }, { scope: 'group', targetId: 'g3' }, { toolName: 't', reason: 'r' });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(sent.map((x) => x.target), [{ scope: 'group', targetId: 'g3' }]);
  const data = buttonData(sent[0].keyboard, 0);
  assert.equal(channel.handleInteraction({ group_openid: 'g3', group_member_openid: 'guest-1', data: { resolved: { button_data: data } } }), true);
  assert.equal(await pending, 'allowed-once');
});

await test('7. 权限服务提供 superAdminIds（超管名单 + owner 去重）', async () => {
  const { PermissionService } = await import('./lib/security/permissions.js');
  const svc = new PermissionService({ getPermissions: () => ({ superAdminUsers: ['sa-1', ' sa-2 '], adminUsers: ['ad-1'] }), getOwnerIds: () => ['owner-1', 'sa-1'] });
  assert.deepEqual([...svc.superAdminIds()].sort(), ['owner-1', 'sa-1', 'sa-2']);
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) { for (const f of failures) console.error(`\n[${f.name}]\n`, f.err); process.exitCode = 1; }
