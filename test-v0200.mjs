// v0.35.0 测试：设置页顶部「用户管理」（超管/管理员/白名单/访客/黑名单互斥名单）
//            + 斜杠指令拖拽权限面板（双排宫格 / 鼠标框选 / 拖到四个圆角权限块 / 点击权限块查看可用命令）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    normalizePermissions, validateAndCleanPermissionsPatch, PermissionService,
    DEFAULT_PERMISSION_CONFIG, DEFAULT_TIER_PERMISSIONS, COMMAND_GRANT_ROLES,
} from './lib/security/permissions.js';
import { pickBackupConfig, parseBackup, BACKUP_FORMAT, BACKUP_VERSION } from './lib/gateway/backup.js';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');

console.log('\n== v0.35.0 用户管理 + 斜杠命令拖拽权限面板测试 ==');

await test('1. 版本三处一致为 0.35.0，顶部用户管理与拖拽面板组件齐全', async () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.57.0');
    assert.equal(PLUGIN_VERSION, '0.57.0');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.57.0"'));
    assert.ok(client.includes('function SlashCommandPermissionBoard'));
    assert.ok(client.includes('const userManagementPanel = (0, react.createElement)("section"'));
    // v0.52.0：顶部栏目切换，用户管理为独立栏目，表单只渲染当前栏目
    assert.ok(client.includes('QQ_THEME_IDS = ["access", "appearance", "users", "chat"'));
    assert.ok(client.includes('"imqb-cfg-themes" }, activeThemePanel'));
    assert.ok(client.includes('activeTheme === "users" ? userManagementPanel : activeTheme === "chat" ? chatTheme : activeTheme === "model" ? modelTheme'));
    // 旧安全主题中不再重复放角色名单输入
    const depStart = client.indexOf('key: "perm-dependent"');
    const depEnd = client.indexOf('subblock("接入控制（私聊 / 群聊 / 斜杠命令准入）"', depStart);
    const dep = client.slice(depStart, depEnd);
    assert.ok(dep.includes('perm-users-moved'));
    assert.ok(!dep.includes('OpenIdListField'));
});

await test('2. 用户管理五角色：字段/文案/互斥优先级/默认推导齐全', async () => {
    for (const key of ['superadmin', 'admin', 'trusted', 'guest', 'blocked']) {
        assert.ok(client.includes(`role: "${key}"`), `USER_ROLE_FIELDS 缺少角色 ${key}`);
    }
    for (const key of ['superAdminUsers', 'adminUsers', 'trustedUsers', 'guestUsers', 'blockedUsers']) {
        assert.ok(client.includes(`key: "${key}"`), `USER_ROLE_FIELDS 缺少字段 ${key}`);
    }
    for (const label of ['超级管理员', '管理员', '白名单', '访客', '黑名单']) assert.ok(client.includes(label));
    // 五角色互斥：同一 OpenID 出现在多个名单时只保留最高优先级
    const n = normalizePermissions({
        superAdminUsers: ['u1', 'dup'], blockedUsers: ['dup', 'b1'], adminUsers: ['dup', 'a1', 'dupA'], trustedUsers: ['dup', 't1', 'a1'], guestUsers: ['dup', 't1', 'g1'],
    });
    assert.deepEqual(n.superAdminUsers, ['u1', 'dup']);
    assert.deepEqual(n.blockedUsers, ['b1']);
    assert.deepEqual(n.adminUsers, ['a1', 'dupA']);
    assert.deepEqual(n.trustedUsers, ['t1']);
    assert.deepEqual(n.guestUsers, ['g1']);
    assert.equal(n.commandGrants, null);
    // 默认配置包含新字段，旧配置归一化后补齐空数组/null
    for (const key of ['superAdminUsers', 'guestUsers', 'blockedUsers']) {
        assert.ok(Array.isArray(DEFAULT_PERMISSION_CONFIG[key]));
        assert.ok(Array.isArray(n[key]));
    }
    assert.equal(DEFAULT_PERMISSION_CONFIG.commandGrants, null);
    // 客户端互斥更新逻辑与默认授权推导存在
    assert.ok(client.includes('const updateUserRoleList = (meta, nextValues) => {'));
    assert.ok(client.includes('const clean = exclusiveUserRoles(picked);'));
    assert.ok(client.includes('const commandGrants = permissions.commandGrants ?? deriveCommandGrants(commands, permissions.tiers);'));
    assert.ok(client.includes('function deriveCommandGrants(commands, tiers)'));
});

await test('3. 命令授权配置校验：接受四权限块，拒绝缺角色/未知块/非法命令名', async () => {
    assert.deepEqual(COMMAND_GRANT_ROLES, ['superadmin', 'admin', 'trusted', 'guest']);
    const clean = validateAndCleanPermissionsPatch({
        superAdminUsers: [' s1 '], adminUsers: ['a1'], trustedUsers: ['t1'], guestUsers: ['g1'], blockedUsers: ['b1'],
        commandGrants: {
            superadmin: ['bot-me', '/Model', 'model'],
            admin: ['model', 'new', 'reset', 'clear'],
            trusted: ['new', 'reset', 'clear'],
            guest: ['stop'],
        },
    });
    assert.deepEqual(clean.superAdminUsers, ['s1']);
    assert.deepEqual(clean.blockedUsers, ['b1']);
    assert.deepEqual(clean.commandGrants.superadmin, ['bot-me', 'model']);
    assert.deepEqual(clean.commandGrants.admin, ['model', 'new', 'reset', 'clear']);
    assert.deepEqual(clean.commandGrants.guest, ['stop']);
    assert.throws(() => validateAndCleanPermissionsPatch({ commandGrants: { admin: [] } }), /必须是命令名数组|必须是对象或 null/);
    assert.throws(() => validateAndCleanPermissionsPatch({ commandGrants: { superadmin: [], admin: [], trusted: [], guest: [], root: [] } }), /不支持的权限块/);
    assert.throws(() => validateAndCleanPermissionsPatch({ commandGrants: { superadmin: ['bad name'], admin: [], trusted: [], guest: [] } }), /非法命令名/);
    assert.throws(() => validateAndCleanPermissionsPatch({ blockedUsers: [123] }), /必须是字符串数组/);
    // 空数组/去重/空行容忍
    const clean2 = validateAndCleanPermissionsPatch({ guestUsers: ['', 'g1', 'g1'], commandGrants: { superadmin: [], admin: [], trusted: [], guest: ['', 'stop', '/STOP'] } });
    assert.deepEqual(clean2.guestUsers, ['g1']);
    assert.deepEqual(clean2.commandGrants.guest, ['stop']);
});

await test('4. 角色判定优先级 + 黑名单在权限隔离关闭时仍拒绝工具/命令/所有消息', async () => {
    const perms = normalizePermissions({
        enabled: true, mode: 'custom',
        tiers: { normal: ['search', 'cmd_stop'], trusted: ['search', 'cmd_session'], admin: ['search', 'cmd_stop', 'cmd_session', 'cmd_model', 'cmd_preset'] },
        superAdminUsers: ['s1'], adminUsers: ['a1'], trustedUsers: ['t1'], guestUsers: ['g1'], blockedUsers: ['b1'],
    });
    const cfg = { permissions: perms };
    const svc = new PermissionService({ getPermissions: () => cfg.permissions, getOwnerIds: () => ['owner'] });
    assert.equal(svc.roleOf('owner'), 'superadmin');
    assert.equal(svc.roleOf('s1'), 'superadmin');
    assert.equal(svc.roleOf('b1'), 'blocked');
    assert.equal(svc.roleOf('a1'), 'admin');
    assert.equal(svc.roleOf('t1'), 'trusted');
    assert.equal(svc.roleOf('g1'), 'guest');
    assert.equal(svc.roleOf('stranger'), 'guest');
    assert.equal(svc.roleOf(''), undefined);
    assert.equal(svc.tierOf('owner'), 'admin');
    assert.equal(svc.tierOf('t1'), 'trusted');
    assert.equal(svc.tierOf('stranger'), 'normal');
    // 黑名单：即使关闭权限隔离也拒绝；普通工具有权限点或没有权限点都拒绝
    cfg.permissions = { ...perms, enabled: false };
    assert.equal(svc.checkCommand('bot-me', 'b1')?.denied, true);
    assert.equal(svc.checkTool('bing_search', 'b1')?.denied, true);
    assert.equal(svc.checkTool('some_unmapped_tool', 'b1')?.denied, true);
    assert.ok(svc.checkCommand('bot-me', 'b1').message.includes('黑名单'));
    assert.ok(svc.isBlocked('b1') && !svc.isBlocked('s1'));
    // 关闭隔离后普通用户放行
    assert.equal(svc.checkCommand('model', 'stranger'), null);
    assert.equal(svc.checkTool('bing_search', 'stranger'), null);
});

await test('5. 斜杠命令按四权限块严格判定（主名/别名、撤权、黑名单、未授权拒绝）', async () => {
    const grants = {
        superadmin: ['bot-me', 'stop', 'new', 'reset', 'clear', 'model', 'preset', 'find', 'search'],
        admin: ['bot-me', 'stop', 'new', 'reset', 'clear', 'model', 'preset', 'find', 'search'],
        trusted: ['bot-me', 'stop', 'new', 'reset', 'clear', 'find', 'search'],
        guest: ['bot-me', 'stop'],
    };
    const perms = normalizePermissions({
        enabled: true, mode: 'custom',
        superAdminUsers: ['s1'], adminUsers: ['a1'], trustedUsers: ['t1'], guestUsers: ['g1'], blockedUsers: ['b1'],
        commandGrants: grants,
    });
    const cfg = { permissions: perms };
    const svc = new PermissionService({ getPermissions: () => cfg.permissions, getOwnerIds: () => ['owner'] });
    // 访客只能使用基础命令
    assert.equal(svc.checkCommand('stop', 'stranger'), null);
    assert.equal(svc.checkCommand('bot-me', 'g1'), null);
    assert.equal(svc.checkCommand('new', 'guest1')?.denied, true);
    assert.ok(svc.checkCommand('model', 'stranger').message.includes('访客'));
    // 白名单：会话命令与别名可用，模型/预设不可用
    assert.equal(svc.checkCommand('new', 't1'), null);
    assert.equal(svc.checkCommand('reset', 't1'), null);
    assert.equal(svc.checkCommand('clear', 't1'), null);
    assert.equal(svc.checkCommand('model', 't1')?.denied, true);
    assert.equal(svc.checkCommand('preset', 't1')?.denied, true);
    // 管理员 / 超管 / owner 全部可用
    for (const who of ['a1', 's1', 'owner']) {
        assert.equal(svc.checkCommand('model', who), null);
        assert.equal(svc.checkCommand('preset', who), null);
    }
    // 黑名单一律拒绝
    assert.equal(svc.checkCommand('stop', 'b1')?.denied, true);
    assert.equal(svc.checkCommand('bot-me', 'b1')?.denied, true);
    // 从访客移除 /stop 后立即拒绝（说明是严格名单，不回退旧权限）
    cfg.permissions = { ...perms, commandGrants: { ...grants, guest: ['bot-me'] } };
    assert.equal(svc.checkCommand('stop', 'g1')?.denied, true);
    // 从所有权限块移除 /find（含别名 search）后，管理员也被拒绝
    cfg.permissions = { ...perms, commandGrants: { ...grants, superadmin: grants.superadmin.filter((n) => n !== 'find' && n !== 'search'), admin: grants.admin.filter((n) => n !== 'find' && n !== 'search') } };
    assert.equal(svc.checkCommand('find', 'a1')?.denied, true);
    assert.equal(svc.checkCommand('search', 'a1')?.denied, true);
    // 不在授权表且不是内置命令的新命令：回退旧规则（未映射 → 放行）
    assert.equal(svc.checkCommand('brand-new-command', 'g1'), null);
});

await test('6. 未设置 commandGrants 时沿用旧三级命令权限点推导（向后兼容）', async () => {
    const perms = normalizePermissions({ enabled: true, mode: 'custom', tiers: {
        normal: ['cmd_stop'], trusted: ['cmd_stop', 'cmd_session'], admin: ['cmd_stop', 'cmd_session', 'cmd_model', 'cmd_preset'],
    }, adminUsers: ['a1'], trustedUsers: ['t1'] });
    assert.equal(perms.commandGrants, null);
    const svc = new PermissionService({ getPermissions: () => perms, getOwnerIds: () => [] });
    assert.equal(svc.checkCommand('stop', 'guest1'), null);
    assert.equal(svc.checkCommand('new', 'guest1')?.denied, true);
    assert.equal(svc.checkCommand('new', 't1'), null);
    assert.equal(svc.checkCommand('model', 'a1'), null);
    assert.equal(svc.checkCommand('preset', 'anyone')?.denied, true);
    assert.equal(svc.checkCommand('bot-ping', 'anyone'), null);
    assert.equal(svc.checkCommand('stop', 'anyone'), null); // 未列入名单默认访客，normal 含 cmd_stop
    // 默认预设与常量保持一致
    assert.deepEqual(DEFAULT_PERMISSION_CONFIG.tiers, DEFAULT_TIER_PERMISSIONS);
});

await test('7. 备份/恢复保留五角色名单与命令授权表，并拒绝非法 commandGrants', async () => {
    const permissions = normalizePermissions({
        superAdminUsers: ['s1'], adminUsers: ['a1'], trustedUsers: ['t1'], guestUsers: ['g1'], blockedUsers: ['b1'],
        commandGrants: { superadmin: ['model', 'stop'], admin: ['model', 'stop'], trusted: ['stop'], guest: ['bot-me'] },
    });
    const picked = pickBackupConfig({ appId: '1001', permissions });
    assert.deepEqual(picked.permissions.superAdminUsers, ['s1']);
    assert.deepEqual(picked.permissions.blockedUsers, ['b1']);
    assert.deepEqual(picked.permissions.commandGrants.guest, ['bot-me']);
    const backup = {
        format: BACKUP_FORMAT, version: BACKUP_VERSION, activeAppId: '1001',
        primary: { appId: '1001', appSecret: 'secret-abcdef', config: { permissions } },
        bots: [],
    };
    const parsed = parseBackup(backup);
    assert.deepEqual(parsed.primary.config.permissions.superAdminUsers, ['s1']);
    assert.deepEqual(parsed.primary.config.permissions.commandGrants.trusted, ['stop']);
    const bad = JSON.parse(JSON.stringify(backup));
    bad.primary.config.permissions.commandGrants.root = ['stop'];
    assert.throws(() => parseBackup(bad), /不支持的权限块/);
    const bad2 = JSON.parse(JSON.stringify(backup));
    bad2.primary.config.permissions.blockedUsers = 'not-array';
    assert.throws(() => parseBackup(bad2), /必须是字符串数组|字符串数组/);
});

await test('8. 前端拖拽面板：双排宫格、四权限块圆角矩形、框选/拖拽/点击查看与灰白禁用', async () => {
    // 双排宫格（两列）与四个权限块（一行四个圆角矩形）
    assert.ok(client.includes('.imqb-cmdperm-grid { position: relative; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));'));
    assert.ok(client.includes('.imqb-cmdperm-roles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }'));
    assert.ok(client.includes('border: 1.5px solid var(--role-color, #9ca3af); border-radius: 14px;'));
    assert.ok(client.includes('.imqb-cmdperm-grid { grid-template-columns: minmax(0, 1fr); }') || client.includes('.imqb-cmdperm-grid { grid-template-columns: minmax(0, 1fr); }'));
    // 鼠标框选：pointerdown 起点、pointermove 画选框、命中卡片矩形框选、松开清理
    assert.ok(client.includes('setMarquee({'));
    assert.ok(client.includes('className: "imqb-cmdperm-marquee"'));
    assert.ok(client.includes('grid.querySelectorAll(".imqb-cmdperm-tile")'));
    assert.ok(client.includes('"aria-multiselectable": "true"'));
    assert.ok(client.includes('window.addEventListener("pointermove", onMove)'));
    assert.ok(client.includes('window.addEventListener("pointerup", finish)'));
    assert.ok(client.includes('window.addEventListener("pointercancel", finish)'));
    // 单个/多选拖动：ghost、命中权限块、分配
    assert.ok(client.includes('className: "imqb-cmdperm-ghost"'));
    assert.ok(client.includes('hit.closest(".imqb-cmdperm-role")'));
    assert.ok(client.includes('data-role": meta.id'));
    assert.ok(client.includes('const assignToRole = (role, primaryNames) => {'));
    assert.ok(client.includes('onPointerDown: (event) => {'));
    // 四个权限块按钮 + 标签与点击查看详情
    for (const label of ['超级管理员', '管理员', '白名单', '访客']) assert.ok(client.includes(`label: "${label}"`));
    assert.ok(client.includes('...COMMAND_ROLE_META.map((meta) => (0, react.createElement)("button"'));
    assert.ok(client.includes('`「${activeMeta.label}」可用的斜杠命令（${countOfRole(activeRole)} 个）`'));
    assert.ok(client.includes('onClick: () => removeFromRole(activeRole, commandNamesOf(command)'));
    assert.ok(client.includes('清空此权限'));
    // 权限隔离关闭时面板灰白禁用（沿用 v0.19.1 的 opacity + grayscale）
    assert.ok(client.includes('.imqb-cmdperm[data-disabled="true"] { opacity: 0.42; filter: grayscale(1); }'));
    assert.ok(client.includes('"data-disabled": disabled ? "true" : "false"'));
    assert.ok(client.includes('disabled: busy || !permissions.enabled,\n\t\t\t\t\tonChange: updateCommandGrants'));
    // 命令卡片显示 /name、别名、描述与已授权角色徽标
    assert.ok(client.includes('`/${command.name}`'));
    assert.ok(client.includes('`别名 /${command.aliases.join("、/")}`'));
    assert.ok(client.includes('className: "imqb-cmdperm-badges"'));
    assert.ok(client.includes('未授权'));
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
    for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
    process.exitCode = 1;
}
