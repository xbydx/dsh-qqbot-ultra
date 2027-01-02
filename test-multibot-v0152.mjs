/**
 * 多机器人 & 数据权限隔离测试（v0.15.2）
 *   node test-multibot-v0152.mjs
 * 覆盖：各机器人独立数据目录、共享工具服务的后缀命名与跨机器人拒绝、设置页 RPC 按 appId 路由、
 *       表情包库/记忆/语音/诊断/账号名单互不串数据、配置快照不共享数据目录、客户端 appId 透传。
 */
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// 隔离测试用的数据根：必须在 import 任何读取 PLUGIN_HOME 的模块之前设置
const HOME = mkdtempSync(join(tmpdir(), 'qqbot-multibot-'));
process.env.QQBOT_DATA_DIR = HOME;

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const tmp = mkdtempSync(join(tmpdir(), 'qqbot-multibot-tmp-'));
let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

// ── 1. 数据目录按 appId 隔离 + 旧目录迁移 ──
console.log('[1] 数据目录隔离');
await test('resolveBotDataDir：不同机器人得到不同目录，且不复用旧共享目录', async () => {
  const { resolveBotDataDir, safeAppId } = await import('./lib/shared/bot-storage.js');
  const a = resolveBotDataDir('stickers', 'BOT_A_1');
  const b = resolveBotDataDir('stickers', 'BOT_B_2');
  assert.notEqual(a, b);
  assert.ok(a.includes(join('bots', 'BOT_A_1', 'stickers')), a);
  assert.ok(b.includes(join('bots', 'BOT_B_2', 'stickers')), b);
  assert.ok(existsSync(a) && existsSync(b), '目录应自动创建');
  assert.equal(safeAppId('../../evil/x'), '______evil_x');
  assert.notEqual(resolveBotDataDir('memory', 'BOT_A_1'), resolveBotDataDir('memory', 'BOT_B_2'));
  assert.notEqual(resolveBotDataDir('reminders', 'BOT_A_1'), resolveBotDataDir('reminders', 'BOT_B_2'));
  assert.notEqual(resolveBotDataDir('tts', 'BOT_A_1'), resolveBotDataDir('tts', 'BOT_B_2'));
});

await test('旧版共享目录首次解析时自动复制到主机器人新目录（不丢老数据）', async () => {
  const legacyDir = join(HOME, 'memory');
  mkdirSync(legacyDir, { recursive: true });
  writeFileSync(join(legacyDir, 'memory.json'), JSON.stringify({ version: 1, items: [{ id: 'old1', content: '旧版记忆' }] }));
  const { resolveBotDataDir } = await import('./lib/shared/bot-storage.js');
  const migrated = resolveBotDataDir('memory', 'MAIN_BOT');
  const file = join(migrated, 'memory.json');
  assert.ok(existsSync(file), '旧 memory.json 应被复制过来');
  assert.ok(JSON.parse(readFileSync(file, 'utf8')).items.length === 1);
  // 其他机器人不会也继承这份旧数据
  const other = resolveBotDataDir('memory', 'OTHER_BOT');
  assert.equal(existsSync(join(other, 'memory.json')), false, '其他机器人不应继承主机器人旧记忆');
});

// ── 2. 工具守卫：后缀命名 + 跨机器人调用拒绝 + 权限各自独立 ──
console.log('[2] 工具守卫与权限隔离');
await test('共享 tools 服务：额外机器人工具带后缀、不覆盖主机器人同名工具、跨机器人调用被拒绝', async () => {
  const { createToolGuard, createPermissionCtx } = await import('./lib/security/tool-guard.js');
  const { PermissionService } = await import('./lib/security/permissions.js');
  const { claimAgent } = await import('./lib/gateway/agent-ownership.js');
  const sharedTools = new Map();
  const registry = { register(def) { sharedTools.set(def.name, def); } };
  const ctx = { get(name) { return name === 'tools' ? registry : undefined; } };

  const permA = { enabled: true, mode: 'developer' };
  const permB = { enabled: true, mode: 'developer' };
  const guardA = createToolGuard(new PermissionService({ getPermissions: () => permA }), () => undefined, { appId: 'BOT_A' });
  const guardB = createToolGuard(new PermissionService({ getPermissions: () => permB }), () => undefined, { appId: 'BOT_B' });
  const ctxA = createPermissionCtx(ctx, guardA);
  const ctxB = createPermissionCtx(ctx, guardB, { toolSuffix: 'BOT_B' });

  const calls = [];
  const makeDef = (tag) => ({ name: 'demo_tool', description: tag, execute: async () => { calls.push(tag); return { tag }; } });
  ctxA.get('tools').register(makeDef('A'));
  ctxB.get('tools').register(makeDef('B'));
  assert.ok(sharedTools.has('demo_tool'), '主机器人工具保持原名词');
  assert.ok(sharedTools.has('demo_tool_BOT_B'), '额外机器人工具自动加后缀');
  assert.equal(sharedTools.size, 2, '同名工具不能互相覆盖');

  // 已带后缀的工具不重复追加
  ctxB.get('tools').register({ name: 'qqbot_reply_BOT_B', execute: async () => 'x' });
  assert.ok(sharedTools.has('qqbot_reply_BOT_B'));
  assert.ok(!sharedTools.has('qqbot_reply_BOT_B_BOT_B'));

  const agentA = { id: 'agent-a' };
  const agentB = { id: 'agent-b' };
  const desktopAgent = { id: 'desktop-1' };
  claimAgent(agentA, 'BOT_A');
  claimAgent(agentB, 'BOT_B');

  assert.equal((await sharedTools.get('demo_tool').execute({}, { agent: agentA })).tag, 'A');
  assert.equal((await sharedTools.get('demo_tool_BOT_B').execute({}, { agent: agentB })).tag, 'B');
  // 桌面会话（无 QQ 归属）两边都不受影响
  assert.equal((await sharedTools.get('demo_tool').execute({}, { agent: desktopAgent })).tag, 'A');

  await assert.rejects(() => sharedTools.get('demo_tool_BOT_B').execute({}, { agent: agentA }), /跨机器人|权限隔离/, 'BOT_A 的会话不能调用 BOT_B 的工具');
  await assert.rejects(() => sharedTools.get('demo_tool').execute({}, { agent: agentB }), /跨机器人|权限隔离/, 'BOT_B 的会话不能调用 BOT_A 的工具');
});

await test('权限矩阵各自独立：同一个发送者在 A 是管理员、在 B 是普通用户', async () => {
  const { PermissionService } = await import('./lib/security/permissions.js');
  const shared = 'SAME_OPENID';
  const permA = { enabled: true, mode: 'custom', adminUsers: [shared], tiers: { normal: [], trusted: [], admin: ['send_file', 'reminder'] } };
  const permB = { enabled: true, mode: 'custom', adminUsers: [], normalUsers: [], trustedUsers: [], tiers: { normal: [], trusted: [], admin: ['send_file', 'reminder'] } };
  const svcA = new PermissionService({ getPermissions: () => permA });
  const svcB = new PermissionService({ getPermissions: () => permB });
  assert.equal(svcA.checkTool('qqbot_send_file', shared), null, 'A 机器人里此人是管理员 → 放行');
  assert.ok(svcB.checkTool('qqbot_send_file', shared), 'B 机器人里此人是普通用户且普通档无该权限 → 拒绝');
  // 改 A 的权限不影响 B
  permA.enabled = false;
  assert.equal(svcA.checkTool('qqbot_send_file', 'ANY_NORMAL'), null);
  assert.ok(svcB.checkTool('qqbot_send_file', 'ANY_NORMAL'), 'B 仍然拒绝');
});

// ── 3. 设置页 RPC 按 appId 路由：表情包库 / 记忆 / 语音 / 诊断 ──
console.log('[3] 设置页 RPC 按 appId 路由');
await test('表情包库 RPC：每个机器人只读写自己的库与目录', async () => {
  const dirA = join(tmp, 'stkA');
  const dirB = join(tmp, 'stkB');
  for (const [dir, items] of [[dirA, ['a1']], [dirB, ['b1', 'b2']]]) {
    mkdirSync(join(dir, '开心'), { recursive: true });
    const idx = [];
    for (const id of items) {
      writeFileSync(join(dir, '开心', `${id}.png`), PNG);
      idx.push({ id, file: `${id}.png`, name: id, emotion: '开心', scene: '', tags: ['测试'], kind: 'png', origin: 'custom', uses: 0, addedAt: 1, folder: '开心' });
    }
    writeFileSync(join(dir, 'index.json'), JSON.stringify({ items: idx }));
  }
  const configs = {
    BOT_A: { appId: 'BOT_A', extras: { sticker: { dir: dirA, convertToGif: false, autoLabel: false } }, vision: {} },
    BOT_B: { appId: 'BOT_B', extras: { sticker: { dir: dirB, convertToGif: false, autoLabel: false } }, vision: {} },
  };
  const { createStickerRpcHandler } = await import('./lib/host/sticker-rpc.js');
  const h = createStickerRpcHandler((appId) => configs[appId] ?? configs.BOT_A, {});
  const listA = await h('sticker.list', { appId: 'BOT_A' });
  const listB = await h('sticker.list', { appId: 'BOT_B' });
  assert.equal(listA.ok, true); assert.equal(listB.ok, true);
  assert.equal(listA.value.count, 1);
  assert.equal(listB.value.count, 2);
  assert.equal(listA.value.dir, dirA);
  assert.equal(listB.value.dir, dirB);
  // 不传 appId 默认主机器人（BOT_A）
  assert.equal((await h('sticker.list', {})).value.count, 1);
  // 在 B 上删一张不影响 A
  const rmB = await h('sticker.removeMany', { appId: 'BOT_B', ids: ['b1'] });
  assert.equal(rmB.value.removed, 1);
  assert.equal(existsSync(join(dirB, '开心', 'b1.png')), false);
  assert.equal(existsSync(join(dirA, '开心', 'a1.png')), true, 'A 的图片不能被 B 的删除波及');
  assert.equal((await h('sticker.list', { appId: 'BOT_A' })).value.count, 1);
});

await test('记忆管理 RPC：每个机器人只读写自己的 memory.json', async () => {
  const mem = await import('./lib/extras/memory/index.js');
  const { createMemoryRpcHandler } = await import('./lib/host/memory-rpc.js');
  const dirA = join(tmp, 'memA');
  const dirB = join(tmp, 'memB');
  mkdirSync(dirA, { recursive: true });
  mkdirSync(dirB, { recursive: true });
  const sA = { version: 1, items: [] };
  const sB = { version: 1, items: [] };
  mem.saveMemory(sA, { content: 'A 机器人的秘密记忆', kind: 'fact' }, { maxItems: 100 });
  mem.saveMemory(sB, { content: 'B 机器人的秘密记忆', kind: 'fact' }, { maxItems: 100 });
  mem.saveStore(dirA, sA);
  mem.saveStore(dirB, sB);
  const configs = {
    BOT_A: { appId: 'BOT_A', extras: { memory: { dir: dirA } } },
    BOT_B: { appId: 'BOT_B', extras: { memory: { dir: dirB } } },
  };
  const h = createMemoryRpcHandler((appId) => configs[appId] ?? configs.BOT_A);
  const a = await h('memory.list', { appId: 'BOT_A' });
  const b = await h('memory.list', { appId: 'BOT_B' });
  assert.deepEqual(a.value.items.map((i) => i.content), ['A 机器人的秘密记忆']);
  assert.deepEqual(b.value.items.map((i) => i.content), ['B 机器人的秘密记忆']);
  // 改 B 不影响 A
  await h('memory.update', { appId: 'BOT_B', id: b.value.items[0].id, content: 'B 被改了' });
  assert.equal(mem.loadStore(dirA).items[0].content, 'A 机器人的秘密记忆');
  assert.equal(mem.loadStore(dirB).items[0].content, 'B 被改了');
  // 删 B 全部不影响 A
  await h('memory.remove', { appId: 'BOT_B', id: b.value.items[0].id });
  assert.equal(mem.loadStore(dirA).items.length, 1);
  assert.equal(mem.loadStore(dirB).items.length, 0);
  // 默认（无目录覆盖）也按 appId 分目录
  const hDefault = createMemoryRpcHandler((appId) => ({ appId, extras: {} }));
  const defA = await hDefault('memory.list', { appId: 'BOT_A' });
  const defB = await hDefault('memory.list', { appId: 'BOT_B' });
  assert.notEqual(defA.value.dir, defB.value.dir);
  assert.ok(defA.value.dir.includes('BOT_A') && defB.value.dir.includes('BOT_B'));
});

await test('语音 RPC：按 appId 返回各自机器人的当前引擎/音色配置', async () => {
  const { createTtsRpcHandler } = await import('./lib/host/tts-rpc.js');
  const configs = {
    BOT_A: { appId: 'BOT_A', extras: { tts: { provider: 'edge', voice: 'zh-CN-XiaoyiNeural' } } },
    BOT_B: { appId: 'BOT_B', extras: { tts: { provider: 'mimo', voice: 'mimo-voice-b' } } },
  };
  const h = createTtsRpcHandler((appId) => configs[appId] ?? configs.BOT_A);
  const a = await h('tts.providers', { appId: 'BOT_A' });
  const b = await h('tts.providers', { appId: 'BOT_B' });
  assert.equal(a.value.current, 'edge');
  assert.equal(a.value.voice, 'zh-CN-XiaoyiNeural');
  assert.equal(b.value.current, 'mimo');
  assert.equal(b.value.voice, 'mimo-voice-b');
});

await test('运行诊断：按 appId 统计各自表情包库/记忆数量（不串数）', async () => {
  const { runDiagnostics } = await import('./lib/host/diagnostics.js');
  const { createMemoryRpcHandler } = await import('./lib/host/memory-rpc.js');
  const mem = await import('./lib/extras/memory/index.js');
  // 复用前面建好的 dirA(1张)/dirB(1张，b1已删)
  const dirA = join(tmp, 'stkA');
  const dirB = join(tmp, 'stkB');
  const dA = runDiagnostics({ appId: 'BOT_A', extras: { sticker: { dir: dirA }, memory: { dir: join(tmp, 'memA') } } }, { skipProbe: true });
  const dB = runDiagnostics({ appId: 'BOT_B', extras: { sticker: { dir: dirB }, memory: { dir: join(tmp, 'memB') } } }, { skipProbe: true });
  const byId = (d) => Object.fromEntries(d.items.map((i) => [i.id, i]));
  const sA = byId(dA).sticker; const sB = byId(dB).sticker;
  assert.equal(sA.status, 'ok');
  assert.ok(sA.detail.includes('1'), sA.detail);
  assert.ok(sB.status === 'ok' || sB.status === 'warn', sB.status);
  const mA = byId(dA).memory; const mB = byId(dB).memory;
  assert.ok(mA.detail.includes('1'), mA.detail);
  assert.ok(/0|无|空/.test(mB.detail), mB.detail);
  // 默认目录诊断也应按 appId 查看各自目录
  const dDef = runDiagnostics({ appId: 'BOT_A', extras: {} }, { skipProbe: true });
  const defDir = dDef.items.find((i) => i.id === 'sticker');
  assert.ok(defDir && defDir.detail.includes('BOT_A'), '默认目录应带 appId 隔离路径');
});

// ── 4. 账号名单（配对/白名单）各机器人独立并落盘 ──
console.log('[4] 账号名单隔离');
await test('额外机器人白名单/超管/配对码各自独立，改名单会触发落盘回调', async () => {
  const { MemberStore } = await import('./lib/runtime/member-store.js');
  const { PairingService } = await import('./lib/runtime/pairing-service.js');
  const storeA = new MemberStore(HOME, 'BOT_A');
  const storeB = new MemberStore(HOME, 'BOT_B');
  storeB.setMemberProfile('OPENID_B_USER', { nickname: 'B群友', scene: 'c2c', sceneName: '', claimedAt: 1 });
  storeB.claimOwner('OWNER_B', { nickname: 'B超管', scene: 'c2c', sceneName: '', claimedAt: 1 });
  assert.deepEqual(storeA.ownerIds(), [], 'A 的超管名单不受 B 影响');
  assert.deepEqual(Object.keys(storeA.memberProfiles()), []);
  assert.deepEqual(storeB.ownerIds(), ['OWNER_B']);
  // 重新从磁盘读（新实例）也能各读各的
  assert.deepEqual(new MemberStore(HOME, 'BOT_A').ownerIds(), []);
  assert.deepEqual(new MemberStore(HOME, 'BOT_B').ownerIds(), ['OWNER_B']);
  // 配对码各自独立文件：A 不认 B 的码
  const pairA = new PairingService({ stateFile: join(tmp, 'pairA.json') });
  const pairB = new PairingService({ stateFile: join(tmp, 'pairB.json') });
  const codeB = pairB.issue('allow-c2c');
  assert.equal(pairA.hasActiveCode(codeB.code), false, 'A 不认 B 的配对码');
  assert.equal(pairB.hasActiveCode(codeB.code), true);
  // 额外机器人改名单→落盘回调接线
  const accSrc = readFileSync(new URL('./lib/runtime/account-service.js', import.meta.url), 'utf8');
  assert.ok(accSrc.includes('this.onAccessChanged?.(this.config.access)'), '额外机器人改名单应回调落盘');
  assert.ok(accSrc.includes('new MemberStore(PLUGIN_HOME, config.appId'), '名单文件按 appId 隔离');
  assert.ok(accSrc.includes('createHash(\'sha256\').update(config.appId)'), '配对码状态文件按 appId 隔离');
  const bmSrc2 = readFileSync(new URL('./lib/gateway/bot-manager.js', import.meta.url), 'utf8');
  assert.ok(bmSrc2.includes('onAccessChanged: () =>') && bmSrc2.includes('access: cloneValue(runtime.config.access)'), 'bot-manager 应把额外机器人名单写回注册表');
  const bsSrc2 = readFileSync(new URL('./lib/gateway/bootstrap.js', import.meta.url), 'utf8');
  assert.ok(bsSrc2.includes('onAccessChanged: options.onAccessChanged'));
});

await test('账号 RPC 路由：按 appId 调用对应机器人的名单服务', async () => {
  const idxSrc = readFileSync(new URL('./lib/index.js', import.meta.url), 'utf8');
  assert.ok(idxSrc.includes('accountRpcHandler') && idxSrc.includes('managerRef?.accountServiceFor(payload?.appId)'), 'index.js 应按 appId 路由账号 RPC');
  const bmSrc = readFileSync(new URL('./lib/gateway/bot-manager.js', import.meta.url), 'utf8');
  assert.ok(bmSrc.includes('accountServiceFor(appId)') && bmSrc.includes('configFor(appId)'), 'bot-manager 应提供 configFor/accountServiceFor');
});

// ── 5. 多机器人配置不共享数据目录、额外机器人启用完整工具 ──
console.log('[5] 多机器人配置与工具');
await test('新增/迁移额外机器人：不会沿用主机器人的表情包库/记忆/提醒/语音输出目录', async () => {
  const { stripAllPerBotDirs, stripCollidingDirs } = await import('./lib/gateway/bot-snapshot.js');
  const primary = {
    extras: {
      sticker: { dir: '/data/shared-stickers', autoLabel: true },
      memory: { dir: '/data/shared-memory', isolation: true },
      reminder: { dir: '/data/shared-reminders' },
      tts: { outDir: '/data/shared-tts', provider: 'edge' },
      qqface: { outDir: '/custom/qqface' },
    },
    reply: { quote: true, split: true },
  };
  const snap = structuredClone(primary);
  const cleaned = stripAllPerBotDirs(snap);
  assert.equal(cleaned.extras.sticker.dir, undefined);
  assert.equal(cleaned.extras.memory.dir, undefined);
  assert.equal(cleaned.extras.reminder.dir, undefined);
  assert.equal(cleaned.extras.tts.outDir, undefined);
  assert.equal(cleaned.extras.tts.provider, 'edge', '非目录设置应保留');
  assert.equal(cleaned.extras.qqface.outDir, '/custom/qqface', '不涉及隔离的其它配置保持不变');
  assert.equal(primary.extras.sticker.dir, '/data/shared-stickers', '不能改到主机器人原配置');
  // 旧版已保存的额外机器人：与主机器人相同的目录 → 去掉；它自己独有的自定义目录 → 保留
  const legacySame = { extras: { sticker: { dir: '/data/shared-stickers' }, memory: { dir: '/own/mem' } } };
  const fixed = stripCollidingDirs(legacySame, primary);
  assert.equal(fixed.extras.sticker.dir, undefined);
  assert.equal(fixed.extras.memory.dir, '/own/mem');
});

await test('额外机器人注册完整工具（bootstrap 不再关掉 registerTools），工具名带后缀且做归属隔离', async () => {
  const bmSrc = readFileSync(new URL('./lib/gateway/bot-manager.js', import.meta.url), 'utf8');
  assert.ok(!/registerTools:\s*false/.test(bmSrc), 'bot-manager 不应再给额外机器人设置 registerTools:false');
  assert.ok(bmSrc.includes('toolSuffix: toolSuffix(runtime.appId)'));
  const bsSrc = readFileSync(new URL('./lib/gateway/bootstrap.js', import.meta.url), 'utf8');
  assert.ok(bsSrc.includes('createPermissionCtx(ctx, toolGuard, { toolSuffix: options.toolSuffix })'));
  assert.ok(/createToolGuard\(permissions, makeSenderResolver\(manager\), \{\s*appId: config\.appId/.test(bsSrc), '工具守卫应带当前机器人 appId');
  assert.ok(bsSrc.includes('resolveBotDataDir(\'reminders\', config.appId)') && bsSrc.includes('resolveBotDataDir(\'tts\', config.appId)'));
  const coreSrc = readFileSync(new URL('./lib/extras/core.js', import.meta.url), 'utf8');
  assert.ok(coreSrc.includes('resolveBotDataDir(\'stickers\', config.appId)') && coreSrc.includes('resolveBotDataDir(\'memory\', config.appId)'));
  assert.ok(coreSrc.includes('downloads', 'botId') || coreSrc.includes("join(cwd, 'downloads', botId)"));
  const smSrc = readFileSync(new URL('./lib/session/session-manager.js', import.meta.url), 'utf8');
  assert.ok(smSrc.includes('claimAgent(agent, this.config.appId)'));
});

await test('提示词按机器人实际工具名提示 qqbot_reply（带后缀）', async () => {
  const { turnMetaText } = await import('./lib/prompt/turn-meta.js');
  const base = { scope: 'group', peerId: 'G', senderId: 'U', senderName: '小明', at: Date.now(), now: Date.now() };
  assert.ok(turnMetaText(base).includes('qqbot_reply('));
  const extra = turnMetaText({ ...base, toolSuffix: 'BOT_B' });
  assert.ok(extra.includes('qqbot_reply_BOT_B('));
  assert.ok(!extra.includes('qqbot_reply('), '额外机器人不应提示不存在的无后缀工具名');
});

// ── 6. 客户端设置页 appId 透传 ──
console.log('[6] 设置页客户端');
await test('设置页所有按机器人区分的 RPC 都带 appId', async () => {
  const cl = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  assert.ok(cl.includes('const storageAppId = managerAppId ?? appId ?? void 0;'));
  assert.ok(cl.includes('function StickerManager({ convertToGif, autoLabel, appId })'));
  assert.ok(cl.includes('function TtsSettings({ tts, defaultValue, busy, onPatch, onPatchMany, appId })'));
  assert.ok(cl.includes('function MemoryManager({ appId })'));
  assert.ok(cl.includes('function DiagnosticsPanel({ appId })'));
  assert.ok(cl.includes('function PairClaimPanel({ purpose, title, description, hint, enabled = true, onChange, appId })'));
  assert.ok(cl.includes('createElement)(StickerPanel, {') && cl.includes('appId: storageAppId'), 'StickerPanel 应收到 storageAppId');
  assert.ok(cl.includes('_stickerH(StickerManager, props)'), 'StickerPanel 应把 appId 等 props 原样透传给 StickerManager');
  assert.ok(cl.includes('appId: props.appId') && (cl.match(/appId: storageAppId/g) || []).length >= 6, '各子组件均应收到 appId');
  // Sticker 原有 9 个 RPC + v0.56 新增 4 个只读目录 RPC，全部带 appId（withApp 或 _stickerWithApp）
  const lines = cl.split(/\r?\n/);
  const stickerCalls = lines.filter((l) => l.includes('rpcCall(STICKER_RPC_ENDPOINT'));
  assert.equal(stickerCalls.length, 13);
  for (const line of stickerCalls) assert.ok(line.includes('withApp(') || line.includes('_stickerWithApp('), `缺少 appId：${line.trim()}`);
  // 账号配对 RPC 6 个都带 appId
  const accountCalls = lines.filter((l) => l.includes('rpcCall(ACCOUNT_RPC_ENDPOINT'));
  assert.ok(accountCalls.length >= 6);
  assert.ok(cl.includes('...(appId ? { appId } : {})'));
  // 记忆/诊断/语音
  for (const line of lines.filter((l) => /rpcCall\((MEMORY|DIAG|TTS)_RPC_ENDPOINT/.test(l))) {
    assert.ok(line.includes('withApp(') || line.includes('appId ? { appId }'), `缺少 appId：${line.trim()}`);
  }
});

try {
  rmSync(tmp, { recursive: true, force: true });
  rmSync(HOME, { recursive: true, force: true });
} catch { /* 忽略清理失败 */ }
console.log(`\n全部通过：${passed} 项`);
process.exit(0);