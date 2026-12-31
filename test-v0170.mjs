// v0.17.0 测试：诊断与修复（目录 / 引擎 / 配置修复 / 数据修复 / 表情包索引修复 / 模型动作白名单 / 报告导出 / 多机器人隔离 / RPC）
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { REPAIR_CATALOG, ALL_REPAIR_ITEMS, findRepairItem } from './lib/repair/catalog.js';
import { createRepairContext, diagnoseItems, repairItem, diagnoseItemPublic, sanitizeModelActions } from './lib/repair/engine.js';
import { parseModelReply } from './lib/repair/model.js';
import { buildRepairReport } from './lib/repair/report.js';
import { createRepairRpcHandler } from './lib/host/repair-rpc.js';
import { PLUGIN_VERSION } from './lib/shared/plugin-version.js';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}

const root = mkdtempSync(join(tmpdir(), 'qqbot-repair-'));
const home = join(root, 'home');
mkdirSync(home, { recursive: true });

const probeCalls = [];
function makeProbe(overrides = {}) {
    return async (cmd, args) => {
        probeCalls.push([cmd, ...(args ?? [])].join(' '));
        const key = `${cmd} ${args?.[0] ?? ''}`;
        if (overrides[key]) return overrides[key];
        if (cmd === 'python' && args?.[0] === '--version') return { ok: true, output: 'Python 3.11.5' };
        if (cmd === 'python' && args?.[0] === '-c') return { ok: false, output: 'ModuleNotFoundError: No module named PIL' };
        if (cmd === 'python' && args?.[1] === '-m') return { ok: true, output: 'Successfully installed' };
        if (cmd === 'ffmpeg') return { ok: true, output: 'ffmpeg version 6' };
        if (cmd === 'edge-tts') return { ok: false, output: 'not found', message: 'not found' };
        return { ok: true, output: 'ok' };
    };
}

const baseConfig = (appId) => ({
    appId,
    appSecret: `secret-${appId}-abcdef`,
    extras: {
        reply: { quote: true, mention: true, split: true, splitMax: 3, splitDelayMs: 600 },
        tts: { provider: 'edge', tone: 'neutral', speed: 1, format: 'mp3', autoVoice: 'off', autoVoiceMaxChars: 60, cacheEnabled: true },
        groupPolicy: { enabled: false, mode: 'normal', chance: 0.3, cooldownSeconds: 30, mutedGroups: '' },
        security: { enabled: true, maxPerMinute: 0, strangerCooldownSec: 0, blacklist: '', blockedWords: '', blockedReply: true, highRiskConfirm: false, confirmTools: '', auditLog: true },
        sticker: { enabled: true, labelProvider: '', labelModel: '', autoLabel: true },
        repair: { enabled: true, provider: '', model: '' },
    },
    vision: { enabled: true, provider: '', model: '' },
});

console.log('\n== v0.17.0 诊断与修复测试 ==');

await test('1. 目录结构：5 个大项、>=30 个小项、每个小项有说明与修复方式', () => {
    assert.equal(REPAIR_CATALOG.length, 5);
    assert.ok(ALL_REPAIR_ITEMS.length >= 30, `items=${ALL_REPAIR_ITEMS.length}`);
    for (const it of ALL_REPAIR_ITEMS) {
        assert.ok(it.label && it.description);
        assert.ok(['auto', 'manual', 'model'].includes(it.repair));
        assert.ok(findRepairItem(it.id));
    }
    const ids = ALL_REPAIR_ITEMS.map((it) => it.id);
    assert.equal(new Set(ids).size, ids.length);
    console.log(`     共 ${REPAIR_CATALOG.length} 大项 / ${ALL_REPAIR_ITEMS.length} 小项`);
});

await test('2. 环境检查：python 可用 / Pillow 缺失可修 / ffmpeg 正常 / edge-tts 缺失可修 / Node 正常 / 目录可写', async () => {
    const cfg = baseConfig('1001');
    const ctx = createRepairContext({ config: cfg, appId: '1001', home, execProbe: makeProbe() });
    const res = await diagnoseItems(['env.node', 'env.python', 'env.pillow', 'env.ffmpeg', 'env.edge_tts', 'env.storage'], ctx);
    const map = Object.fromEntries(res.map((r) => [r.id, r.result]));
    assert.equal(map['env.node'].status, 'ok');
    assert.equal(map['env.python'].status, 'ok');
    assert.equal(map['env.pillow'].status, 'fail');
    assert.equal(map['env.pillow'].repairable, true);
    assert.equal(map['env.ffmpeg'].status, 'ok');
    assert.equal(map['env.edge_tts'].status, 'warn');
    assert.equal(map['env.edge_tts'].repairable, true);
    assert.equal(map['env.storage'].status, 'ok');
});

await test('3. 环境修复：pip install --user pillow 默认需用户确认，确认后才执行修复', async () => {
    const cfg = baseConfig('1001');
    const ctxNoConfirm = createRepairContext({
        config: cfg, appId: '1001', home,
        execProbe: makeProbe({ 'python -c': { ok: false, output: 'no PIL' } }),
    });
    const blocked = await repairItem('env.pillow', ctxNoConfirm);
    assert.equal(blocked.repair.ok, false);
    assert.equal(blocked.repair.requiresConfirm, true);
    assert.match(blocked.repair.detail, /用户先确认/);
    const ctxConfirmed = createRepairContext({
        config: cfg, appId: '1001', home,
        execProbe: makeProbe({ 'python -c': { ok: false, output: 'no PIL' } }),
        allowPipInstall: true,
    });
    const out = await repairItem('env.pillow', ctxConfirmed);
    assert.equal(out.repair.ok, true);
    assert.match(out.repair.detail, /pip install --user pillow/);
});

await test('4. 配置体检：越界/非法值全部识别并可自动修复写回', async () => {
    const cfg = baseConfig('1002');
    cfg.extras.reply.splitMax = 99;
    cfg.extras.reply.splitDelayMs = -5;
    cfg.extras.tts.provider = 'weird-engine';
    cfg.extras.tts.speed = 9;
    cfg.extras.tts.autoVoice = 'sometimes';
    cfg.extras.tts.autoVoiceMaxChars = 9999;
    cfg.extras.groupPolicy.mode = 'chaos';
    cfg.extras.groupPolicy.chance = 3;
    cfg.extras.groupPolicy.mutedGroups = 'abc, 123, 123, 456';
    cfg.extras.security.maxPerMinute = 9999;
    cfg.extras.security.blacklist = 'u1, , u2, u1';
    cfg.vision = { enabled: true, provider: 'pi-ai', model: '' };
    cfg.extras.sticker.labelProvider = 'pi-ai';
    cfg.extras.permissions = { enabled: true, mode: 'bogus', tiers: { normal: ['unknown.perm'], trusted: [], admin: [] }, trustedUsers: [], adminUsers: [] };
    cfg.extras.sticker.dir = join(root, 'not-a-dir-file');
    writeFileSync(join(root, 'not-a-dir-file'), 'x', 'utf8');

    const patches = [];
    const apply = async (patch) => { patches.push(patch); };
    const ctx = createRepairContext({ config: cfg, appId: '1002', home, execProbe: makeProbe(), applyConfigPatch: apply });
    const ids = ['config.reply', 'config.autoVoice', 'config.tts', 'config.groupPolicy', 'config.security', 'config.permissions', 'config.models', 'config.dirs'];
    const diag = await diagnoseItems(ids, ctx);
    for (const r of diag) assert.notEqual(r.result.status, 'ok', `${r.id} 应为异常: ${r.result.detail}`);
    const repaired = {};
    for (const id of ids) repaired[id] = await repairItem(id, ctx);
    for (const id of ids) assert.equal(repaired[id].repair.ok, true, `${id}: ${repaired[id].repair.detail}`);
    assert.equal(cfg.extras.reply.splitMax, 5);
    assert.equal(cfg.extras.reply.splitDelayMs, 150);
    assert.equal(cfg.extras.tts.provider, 'edge');
    assert.equal(cfg.extras.tts.speed, 2);
    assert.equal(cfg.extras.tts.autoVoice, 'off');
    assert.equal(cfg.extras.tts.autoVoiceMaxChars, 300);
    assert.equal(cfg.extras.groupPolicy.mode, 'normal');
    assert.equal(cfg.extras.groupPolicy.chance, 1);
    assert.equal(cfg.extras.groupPolicy.mutedGroups, '123,456');
    assert.equal(cfg.extras.security.maxPerMinute, 600);
    assert.equal(cfg.extras.security.blacklist, 'u1, u2');
    assert.equal(cfg.vision.provider, '');
    assert.equal(cfg.extras.sticker.labelProvider, '');
    assert.ok(['custom', 'chat', 'work', 'developer'].includes(cfg.extras.permissions.mode));
    assert.deepEqual(cfg.extras.permissions.tiers.normal, []);
    assert.equal(cfg.extras.sticker.dir, '');
    assert.ok(patches.length >= 1, '应已写回配置补丁（配置类修复会一次性归一化整份配置）');
});

await test('5. 配置健康时检查为 ok 且修复返回 skipped', async () => {
    const cfg = baseConfig('1003');
    const ctx = createRepairContext({ config: cfg, appId: '1003', home, execProbe: makeProbe() });
    const out = await repairItem('config.reply', ctx);
    assert.equal(out.check.status, 'ok');
    assert.equal(out.repair.skipped, true);
});

await test('6. 数据目录缺失可一键创建', async () => {
    const cfg = baseConfig('1004');
    const ctx = createRepairContext({ config: cfg, appId: '1004', home: join(root, 'fresh-home'), execProbe: makeProbe() });
    const diag = await diagnoseItemPublic('data.dirs', ctx);
    assert.equal(diag.status, 'warn');
    const out = await repairItem('data.dirs', ctx);
    assert.equal(out.repair.ok, true);
    for (const dir of Object.values(ctx.paths.dataDirs)) assert.ok(existsSync(dir), dir);
});

await test('7. 损坏 JSON：记忆文件备份并重置，诊断/修复幂等', async () => {
    const cfg = baseConfig('1005');
    const ctx = createRepairContext({ config: cfg, appId: '1005', home, execProbe: makeProbe() });
    mkdirSync(ctx.paths.dataDirs.memory, { recursive: true });
    writeFileSync(ctx.paths.memoryFile, '{ broken json', 'utf8');
    const diag = await diagnoseItemPublic('data.memory', ctx);
    assert.equal(diag.status, 'fail');
    const out = await repairItem('data.memory', ctx);
    assert.equal(out.repair.ok, true);
    assert.match(out.repair.detail, /已备份/);
    assert.deepEqual(JSON.parse(readFileSync(ctx.paths.memoryFile, 'utf8')), { version: 1, items: [] });
    const baks = readdirSync(ctx.paths.dataDirs.memory).filter((f) => f.includes('.bak-'));
    assert.equal(baks.length, 1);
    const after = await repairItem('data.memory', ctx);
    assert.equal(after.check.status, 'ok');
});

await test('8. 表情包索引：缺失文件清理 + 未入库图片补登记 + 重复条目去重', async () => {
    const cfg = baseConfig('1006');
    const ctx = createRepairContext({ config: cfg, appId: '1006', home, execProbe: makeProbe() });
    const sdir = ctx.paths.dataDirs.stickers;
    mkdirSync(join(sdir, '开心'), { recursive: true });
    writeFileSync(join(sdir, 'keep.png'), 'png1');
    writeFileSync(join(sdir, '开心', 'happy.gif'), 'gif1');
    writeFileSync(join(sdir, 'orphan.jpg'), 'jpg1');
    const index = {
        version: 1,
        items: [
            { id: '1', file: 'keep.png', name: '保留' },
            { id: '1', file: 'keep.png', name: '重复' },
            { id: '2', file: 'gone.png', name: '丢失' },
            { id: '3', file: 'happy.gif', folder: '开心', name: '被移动但可找回' },
        ],
    };
    writeFileSync(ctx.paths.stickerIndex, JSON.stringify(index), 'utf8');

    const miss = await diagnoseItemPublic('sticker.missingFiles', ctx);
    assert.equal(miss.status, 'warn');
    assert.match(miss.detail, /缺失文件 1 条/);
    assert.match(miss.detail, /路径需校正 1 条/);
    const fixMissing = await repairItem('sticker.missingFiles', ctx);
    assert.equal(fixMissing.repair.ok, true);

    const dup = await diagnoseItemPublic('sticker.duplicateEntries', ctx);
    assert.equal(dup.status, 'warn');
    const fixDup = await repairItem('sticker.duplicateEntries', ctx);
    assert.equal(fixDup.repair.ok, true);

    const orphan = await diagnoseItemPublic('sticker.orphanFiles', ctx);
    assert.equal(orphan.status, 'warn');
    assert.match(orphan.detail, /orphan\.jpg/);
    const fixOrphan = await repairItem('sticker.orphanFiles', ctx);
    assert.equal(fixOrphan.repair.ok, true);

    const saved = JSON.parse(readFileSync(ctx.paths.stickerIndex, 'utf8'));
    const files = saved.items.map((it) => it.file).sort();
    assert.deepEqual(files, ['keep.png', 'orphan.jpg', '开心/happy.gif']);
    const orphanItem = saved.items.find((it) => it.file === 'orphan.jpg');
    assert.ok(orphanItem.name.includes('orphan'));
    const finalDiag = await diagnoseItems(['sticker.missingFiles', 'sticker.duplicateEntries', 'sticker.orphanFiles', 'sticker.library'], ctx);
    for (const r of finalDiag) assert.equal(r.result.status, 'ok', `${r.id}: ${r.result.detail}`);
});

await test('9. 重试队列僵尸任务、订阅失败记录、提醒非法条目可修复', async () => {
    const cfg = baseConfig('1007');
    const ctx = createRepairContext({ config: cfg, appId: '1007', home, execProbe: makeProbe(), now: () => 1_800_000_000_000 });
    const now = 1_800_000_000_000;
    mkdirSync(ctx.paths.dataDirs.retry, { recursive: true });
    mkdirSync(ctx.paths.dataDirs.subscriptions, { recursive: true });
    mkdirSync(ctx.paths.dataDirs.reminders, { recursive: true });
    writeFileSync(ctx.paths.retryFile, JSON.stringify({ version: 1, items: [
        { id: 'r1', payload: { text: 'ok' }, nextAt: now - 1000, attempts: 1, maxAttempts: 5, createdAt: now - 5000 },
        { id: 'r2', payload: { text: 'zombie' }, nextAt: now - 1000, attempts: 5, maxAttempts: 5, createdAt: now - 5000 },
        { bad: true },
    ] }), 'utf8');
    writeFileSync(ctx.paths.subscriptionsFile, JSON.stringify({ version: 1, items: [
        { id: 's1', target: { scope: 'group', targetId: 'g' }, kind: 'weather', nextRunAt: now + 100000, lastError: 'timeout' },
    ] }), 'utf8');
    writeFileSync(ctx.paths.remindersFile, JSON.stringify({ version: 1, items: [
        { id: 'm1', target: { scope: 'c2c', targetId: 'u' }, text: '喝水', dueAt: now + 10000 },
        { id: 'bad', text: '缺目标', dueAt: 'NaN' },
    ] }), 'utf8');

    const r1 = await repairItem('runtime.retryBacklog', ctx);
    assert.equal(r1.repair.ok, true);
    const q = JSON.parse(readFileSync(ctx.paths.retryFile, 'utf8'));
    assert.deepEqual(q.items.map((it) => it.id), ['r1']);

    const r2 = await repairItem('runtime.subscriptionErrors', ctx);
    assert.equal(r2.repair.ok, true);
    const subs = JSON.parse(readFileSync(ctx.paths.subscriptionsFile, 'utf8'));
    assert.equal(subs.items[0].lastError, undefined);
    assert.ok(subs.items[0].nextRunAt <= now + 61_000);

    const r3 = await repairItem('runtime.reminderErrors', ctx);
    assert.equal(r3.repair.ok, true);
    const rem = JSON.parse(readFileSync(ctx.paths.remindersFile, 'utf8'));
    assert.deepEqual(rem.items.map((it) => it.id), ['m1']);
});

await test('10. 超过 24h 的 .tmp 残留文件会被清理，新 tmp 不动', async () => {
    const cfg = baseConfig('1008');
    const now = Date.now();
    const ctx = createRepairContext({ config: cfg, appId: '1008', home, execProbe: makeProbe(), now: () => now });
    mkdirSync(ctx.paths.dataDirs.tts, { recursive: true });
    const oldTmp = join(ctx.paths.dataDirs.tts, 'old.tmp');
    const freshTmp = join(ctx.paths.dataDirs.tts, 'fresh.tmp');
    writeFileSync(oldTmp, 'x'); writeFileSync(freshTmp, 'y');
    const old = new Date(now - 48 * 3600 * 1000);
    utimesSync(oldTmp, old, old);
    const diag = await diagnoseItemPublic('data.tmpFiles', ctx);
    assert.equal(diag.status, 'warn');
    const out = await repairItem('data.tmpFiles', ctx);
    assert.equal(out.repair.ok, true);
    assert.equal(existsSync(oldTmp), false);
    assert.equal(existsSync(freshTmp), true);
});

await test('11. 修复模型动作白名单：只允许内置项 / 安全配置分组 / 备注，拒绝 shell 与未知分组', () => {
    const { actions, out } = sanitizeModelActions([
        { type: 'fix', itemId: 'env.pillow' },
        { type: 'fix', itemId: 'rm -rf /' },
        { type: 'config', patch: { reply: { splitMax: 3 }, evil: { x: 1 }, tts: { speed: 1.2 } } },
        { type: 'note', text: '建议安装 ffmpeg' },
        { type: 'shell', cmd: 'whoami' },
    ]);
    assert.deepEqual(out.items, ['env.pillow']);
    assert.deepEqual(Object.keys(out.configPatch).sort(), ['reply', 'tts']);
    assert.equal(out.notes[0], '建议安装 ffmpeg');
    assert.equal(actions.filter((a) => a.type === 'shell').length, 0);
});

await test('12. parseModelReply 容错解析 fenced JSON / 前后说明文字 / 空返回', () => {
    const ok1 = parseModelReply('```json\n{"actions":[{"type":"note","text":"hi"}]}\n```');
    assert.equal(ok1.notes[0], 'hi');
    const ok2 = parseModelReply('说明文字... {"actions":[{"type":"fix","itemId":"data.dirs"}]} 结束');
    assert.deepEqual(ok2.items, ['data.dirs']);
    const bad = parseModelReply('not json');
    assert.ok(bad.parseError);
    const empty = parseModelReply('');
    assert.ok(empty.parseError);
});

await test('13. 报告：包含逐项明细 / 脱敏 / 修复模型备注 / 修复结果', () => {
    const { markdown, json } = buildRepairReport({
        appId: '1001', mode: 'repair', pluginVersion: PLUGIN_VERSION, generatedAt: Date.now(),
        selections: ['env.node', 'config.reply'],
        diagnosticResults: [
            { id: 'env.node', result: { id: 'env.node', status: 'ok', detail: 'Node v22', hint: '' } },
            { id: 'config.reply', result: { id: 'config.reply', status: 'fail', detail: 'splitMax 越界', hint: '点击修复' } },
        ],
        repairResults: [{ id: 'config.reply', check: { id: 'config.reply', status: 'fail' }, repair: { ok: true, detail: '已修正 splitMax' } }],
        modelNotes: ['模型建议：保持默认值'],
        config: { appId: '1001', appSecret: 'super-secret-value-xyz', extras: { tts: { doubaoKey: 'sk-abcd123456' } } },
        catalog: REPAIR_CATALOG,
        paths: { home: 'X:/home', exports: 'X:/home/exports' },
    });
    assert.match(markdown, /逐项明细/);
    assert.match(markdown, /已修正 splitMax/);
    assert.match(markdown, /环境与依赖/);
    assert.match(markdown, /模型建议：保持默认值/);
    assert.doesNotMatch(markdown, /super-secret-value-xyz/);
    assert.doesNotMatch(markdown, /sk-abcd123456/);
    assert.equal(json.schema, 'dsh-qqbot-ultra/repair-report@1');
    assert.equal(json.repairStats.fixed, 1);
});

await test('14. RPC 全链路 + 多机器人隔离：catalog / diagnose / fixOne / export 且 appId 之间数据不串台', async () => {
    const cfgA = baseConfig('A100');
    cfgA.extras.reply.splitMax = 77;
    const cfgB = baseConfig('B200');
    const home2 = join(root, 'multi-home');
    const patches = [];
    const configs = { A100: cfgA, B200: cfgB };
    const handler = createRepairRpcHandler((appId) => configs[appId] ?? configs.A100, {
        home: home2,
        execProbe: makeProbe(),
        applyConfigPatch: async (appId, patch) => { patches.push({ appId, patch }); },
        logger: { warn() {} },
    });
    // A 的索引损坏，B 的不存在（干净）
    const ctxA = createRepairContext({ config: cfgA, appId: 'A100', home: home2 });
    mkdirSync(ctxA.paths.dataDirs.stickers, { recursive: true });
    writeFileSync(ctxA.paths.stickerIndex, '{ corrupt', 'utf8');

    const cat = await handler('repair.catalog', { appId: 'B200' });
    assert.equal(cat.ok, true);
    assert.equal(cat.value.totalItems, ALL_REPAIR_ITEMS.length);

    const diagA = await handler('repair.diagnose', { appId: 'A100', items: ['config.reply', 'data.stickerIndex'] });
    assert.equal(diagA.ok, true);
    const mapA = Object.fromEntries(diagA.value.results.map((r) => [r.id, r]));
    assert.equal(mapA['config.reply'].status, 'fail');
    assert.equal(mapA['data.stickerIndex'].status, 'fail');

    const diagB = await handler('repair.diagnose', { appId: 'B200', items: ['config.reply', 'data.stickerIndex'] });
    const mapB = Object.fromEntries(diagB.value.results.map((r) => [r.id, r]));
    assert.equal(mapB['config.reply'].status, 'ok');
    assert.equal(mapB['data.stickerIndex'].status, 'ok');

    const fixA = await handler('repair.fixOne', { appId: 'A100', itemId: 'config.reply' });
    assert.equal(fixA.ok, true);
    assert.equal(fixA.value.repair.ok, true);
    assert.equal(cfgA.extras.reply.splitMax, 5);
    assert.equal(cfgB.extras.reply.splitMax, 3);
    assert.ok(patches.some((p) => p.appId === 'A100' && p.patch?.extras?.reply?.splitMax === 5));

    const exportB = await handler('repair.export', {
        appId: 'B200', mode: 'diagnose', selections: ['config.reply'],
        diagnostics: diagB.value.results, repairs: [], modelNotes: [],
    });
    assert.equal(exportB.ok, true);
    assert.ok(existsSync(exportB.value.mdFile));
    assert.ok(exportB.value.mdFile.includes('B200'));
    assert.ok(existsSync(exportB.value.jsonFile));

    const exportA = await handler('repair.export', {
        appId: 'A100', mode: 'repair', selections: ['config.reply'],
        diagnostics: diagA.value.results, repairs: [{ id: 'config.reply', repair: { ok: true, detail: 'ok' } }], modelNotes: ['A 的备注'],
    });
    assert.ok(exportA.value.mdFile.includes('A100'));
    const mdA = readFileSync(exportA.value.mdFile, 'utf8');
    const mdB = readFileSync(exportB.value.mdFile, 'utf8');
    assert.match(mdA, /A 的备注/);
    assert.doesNotMatch(mdB, /A 的备注/);
    assert.ok(mdA.includes('secret-A100-abcdef') === false, '报告不应含明文 appSecret');

    const modelNoModel = await handler('repair.model', { appId: 'B200', items: ['config.reply'] });
    assert.equal(modelNoModel.ok, false);
    assert.match(modelNoModel.error.message, /尚未选择修复模型/);

    const unknown = await handler('repair.fixOne', { appId: 'A100', itemId: 'no.such.item' });
    assert.equal(unknown.ok, false);
});

await test('15. 批量修复 repair.fix：先诊断再自动修复，返回 after 汇总', async () => {
    const cfg = baseConfig('C300');
    cfg.extras.tts.provider = 'bad';
    const handler = createRepairRpcHandler(() => cfg, {
        home: join(root, 'batch-home'), execProbe: makeProbe(),
        applyConfigPatch: async () => {}, logger: { warn() {} },
    });
    const res = await handler('repair.fix', { appId: 'C300', items: ['config.tts'], useModel: false });
    assert.equal(res.ok, true);
    assert.equal(res.value.diagnostics[0].status, 'fail');
    assert.equal(res.value.repairs[0].repair.ok, true);
    assert.equal(res.value.after[0].status, 'ok');
    assert.equal(res.value.model.used, false);
    assert.equal(cfg.extras.tts.provider, 'edge');
});

await test('16. 版本三处一致为 0.51.0', () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
    assert.equal(pkg.version, '0.51.0');
    assert.equal(PLUGIN_VERSION, '0.51.0');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.51.0"'));
    assert.ok(client.includes('const REPAIR_RPC_ENDPOINT = "dsh-qqbot/repair"'));
    assert.ok(client.includes('const memoryTheme = theme("memory", "长期记忆"'));
    assert.ok(client.includes('const diagTheme = theme("diag", "诊断与维护"'));
    assert.ok(client.includes('QQ_THEME_IDS = ["access", "appearance", "users", "chat", "model", "media", "interact", "voice", "sticker", "enhance", "search", "files", "video", "productivity", "usage", "security", "memory", "ops", "diag", "deps", "pro", "life", "backup"]'));
    assert.ok(client.includes('开始诊断') && client.includes('开始修复（先诊断再自动修复）'));
    assert.ok(client.includes('修复模型（可选）') && client.includes('导出详细诊断报告') && client.includes('imqq-repair-model'));
    assert.ok(!client.includes('设为默认修复模型'), 'v0.36.0 修复模型选择已统一到模型库，不再在修复面板重复提供');
    assert.ok(client.includes('imqb-repair-progress') && client.includes('imqb-repair-steps'));
    assert.ok(client.includes('REPAIR_RPC_ENDPOINT, REPAIR_METHODS.catalog'));
    assert.ok(client.includes('activeTheme === "security" ? securityTheme : activeTheme === "memory" ? memoryTheme : activeTheme === "ops" ? opsTheme : activeTheme === "diag" ? diagTheme : activeTheme === "deps" ? depsTheme : activeTheme === "pro" ? proTheme : activeTheme === "life" ? lifeTheme'), '长期记忆、运维与洞察、诊断与维护、运行环境与依赖、实用增强应作为最后主题渲染');
});

try { rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ }

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
    for (const f of failures) console.error(`\n[FAIL] ${f.name}\n`, f.err);
    process.exit(1);
}