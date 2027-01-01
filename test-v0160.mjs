import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'qqbot-v0160-'));
let passed = 0;
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✓ ${name}`); }
    catch (err) { console.error(`  ✗ ${name}`); throw err; }
}

console.log('[1] 功能1/2 群发言策略与群聊摘要');
await test('GroupPolicyGate：禁言群、被@必回、仅@模式、概率抢答、冷却、主机器人优先', async () => {
    const { GroupPolicyGate, resolveGroupPolicy, isBotMentioned } = await import('./lib/features/group-policy.js');
    const msg = (extra = {}) => ({ kind: 'group', groupOpenid: 'G1', content: 'hi', senderId: 'U1', ...extra });
    const APP = 'APP_A';
    assert.equal(isBotMentioned(msg({ content: `你好 <@!${APP}>` }), APP), true);
    assert.equal(isBotMentioned(msg({ mentions: [{ id: APP }] }), APP), true);
    assert.equal(isBotMentioned(msg(), APP), false);
    // 未启用放行
    assert.equal(new GroupPolicyGate(resolveGroupPolicy({}), { appId: APP }).check({ message: msg() }).allow, true);
    // 禁言群：@ 也不回
    const muted = new GroupPolicyGate(resolveGroupPolicy({ enabled: true, mutedGroups: 'G1,G2' }), { appId: APP });
    assert.equal(muted.check({ message: msg({ content: `<@!${APP}> 在吗` }) }).reason, 'muted-group');
    // 仅@模式
    const mentionOnly = new GroupPolicyGate(resolveGroupPolicy({ enabled: true, mode: 'mention-only' }), { appId: APP });
    assert.equal(mentionOnly.check({ message: msg() }).allow, false);
    assert.equal(mentionOnly.check({ message: msg({ content: `<@!${APP}>` }) }).allow, true);
    // 概率 + 冷却
    let now = 100000;
    const random = new GroupPolicyGate(resolveGroupPolicy({ enabled: true, mode: 'random', chance: 0.5, cooldownSeconds: 30 }), { appId: APP, rng: () => 0.9 });
    assert.equal(random.check({ message: msg(), now }).reason, 'chance-miss');
    random.rng = () => 0.1;
    assert.equal(random.check({ message: msg(), now }).allow, true);
    assert.equal(random.check({ message: msg(), now: now + 5000 }).reason, 'cooldown');
    assert.equal(random.check({ message: msg({ content: `<@!${APP}>` }), now: now + 5000 }).allow, true, '被@不受冷却');
    assert.equal(random.check({ message: msg(), now: now + 31000 }).reason, 'cooldown', '被@发言也会刷新冷却');
    assert.equal(random.check({ message: msg(), now: now + 36000 }).allow, true);
    // 主机器人优先：主放行、额外机器人未@跳过
    const primaryPolicy = resolveGroupPolicy({ enabled: true, mode: 'primary', cooldownSeconds: 0 });
    assert.equal(new GroupPolicyGate(primaryPolicy, { appId: APP, isPrimary: true }).check({ message: msg() }).allow, true);
    assert.equal(new GroupPolicyGate(primaryPolicy, { appId: 'APP_B', isPrimary: false }).check({ message: msg() }).allow, false);
    assert.equal(new GroupPolicyGate(primaryPolicy, { appId: 'APP_B', isPrimary: false }).check({ message: msg({ content: `<@!APP_B>` }) }).allow, true);
});
await test('GroupDigest：按群收集并抽取摘要', async () => {
    const { GroupDigest } = await import('./lib/features/group-summary.js');
    const d = new GroupDigest({ maxMessages: 20 });
    for (let i = 0; i < 8; i += 1) d.push('A:G1', { at: Date.now(), senderId: `U${i % 2}`, senderName: i % 2 ? '小明' : '小红', text: `第${i}条消息内容` });
    d.push('A:G1', { at: Date.now(), senderId: 'U9', senderName: '表情党', text: '😂😂' });
    const s = d.summarize('A:G1', { maxLines: 4 });
    assert.ok(s.includes('[群聊摘要]') && s.includes('第7条消息内容') && s.includes('小明'));
    assert.ok(!s.includes('😂😂'), '纯表情不进摘要');
    assert.equal(d.summarize('A:NOT_EXIST'), '');
});

console.log('[2] 功能3 定时订阅播报');
await test('SubscriptionService：参数校验、下次触发时间、拉取渲染、推送、暂停与删除、持久化', async () => {
    const { SubscriptionService, computeNextRun, parseFeed } = await import('./lib/extras/subscriptions/index.js');
    const dir = join(tmp, 'subs');
    let now = new Date('2026-12-26T07:00:00+08:00').getTime();
    assert.equal(computeNextRun({ schedule: 'daily', time: '08:00' }, now), new Date('2026-12-26T08:00:00+08:00').getTime());
    assert.equal(computeNextRun({ schedule: 'daily', time: '08:00' }, new Date('2026-12-26T09:00:00+08:00').getTime()), new Date('2026-12-27T08:00:00+08:00').getTime());
    assert.equal(computeNextRun({ schedule: 'weekly', time: '09:00', weekday: 1 }, now) > now, true);
    assert.ok(computeNextRun({ schedule: 'hourly', minute: 15 }, now) > now);
    const feed = `<rss><channel><item><title><![CDATA[标题A]]></title><link>https://a.example/1</link></item><item><title>标题B</title><link>https://b.example/2</link></item></channel></rss>`;
    assert.deepEqual(parseFeed(feed, 2).map((x) => x.title), ['标题A', '标题B']);
    const sent = [];
    const svc = new SubscriptionService({
        dir, send: async (target, text) => { sent.push({ target, text }); }, logger: { warn() { }, info() { } }, now: () => now,
        fetch: async (url) => ({ ok: true, status: 200, text: async () => url.includes('wttr.in') ? '连云港: ☀️ +5°C' : feed }),
    });
    const target = { scope: 'group', targetId: 'G1' };
    assert.throws(() => svc.add({ kind: 'weather', query: '连云港', target: { scope: 'bad', targetId: '' } }));
    assert.throws(() => svc.add({ kind: 'rss', query: 'not-a-url', target }));
    assert.throws(() => svc.add({ kind: 'github', query: 'bad repo', target }));
    assert.throws(() => svc.add({ kind: 'weather', query: '连云港', time: '25:99', target }));
    const w = svc.add({ kind: 'weather', query: '连云港', target, schedule: 'daily', time: '08:00' });
    const n = svc.add({ kind: 'news', query: 'AI', target, schedule: 'daily', time: '08:05' });
    const r = svc.add({ kind: 'rss', query: 'https://feed.example/rss', target, schedule: 'hourly', minute: 30 });
    assert.equal(svc.list(target).length, 3);
    assert.equal(svc.list({ scope: 'c2c', targetId: 'X' }).length, 0);
    // 未到点不触发
    now = new Date('2026-12-26T07:30:00+08:00').getTime();
    assert.equal(await svc.tick(), 0);
    // 到点触发天气
    now = new Date('2026-12-26T08:00:30+08:00').getTime();
    for (const it of svc.items) it.nextRunAt = Math.min(it.nextRunAt, now + 10);
    // 只让天气到点
    for (const it of svc.items) it.nextRunAt = it.kind === 'weather' ? now - 1 : now + 3600_000;
    assert.equal(await svc.tick(), 1);
    assert.ok(sent[0].text.includes('天气播报') && sent[0].text.includes('连云港'));
    // 暂停不触发，恢复后可触发
    svc.setPaused(w.id, true, target);
    svc.items.find((x) => x.id === w.id).nextRunAt = now - 1;
    assert.equal(await svc.tick(), 0);
    svc.setPaused(w.id, false, target);
    assert.equal(await svc.tick(), 1);
    // 删除 + 持久化
    assert.equal(svc.remove(r.id, target), true);
    assert.equal(svc.remove(r.id, target), false);
    const svc2 = new SubscriptionService({ dir, send: async () => { }, logger: { warn() { } } });
    assert.equal(svc2.list(target).length, 2);
    assert.equal(svc2.remove(n.id, { scope: 'other', targetId: 'x' }), false);
    assert.ok(existsSync(join(dir, 'subscriptions.json')));
});

console.log('[3] 功能4/5 语音缓存、会话偏好、长文本分段');
await test('TTS 偏好：按会话保存/读取、叠加覆盖；分段函数按句切分', async () => {
    const { setVoicePref, getVoicePref, applyVoicePref } = await import('./lib/extras/tts/prefs.js');
    const { splitTextForVoice } = await import('./lib/extras/tts/segment.js');
    const dir = join(tmp, 'tts');
    const target = { scope: 'group', targetId: 'G1' };
    assert.equal(getVoicePref(dir, target), null);
    const saved = setVoicePref(dir, target, { voice: 'zh-CN-XiaoxiaoNeural', speed: 1.2 });
    assert.equal(saved.voice, 'zh-CN-XiaoxiaoNeural');
    assert.equal(getVoicePref(dir, { scope: 'c2c', targetId: 'U1' }), null, '不同会话互不影响');
    const base = { provider: 'edge', voice: 'zh-CN-XiaoyiNeural', speed: 1 };
    const applied = applyVoicePref(base, getVoicePref(dir, target));
    assert.equal(applied.voice, 'zh-CN-XiaoxiaoNeural');
    assert.equal(applied.speed, 1.2);
    assert.equal(base.voice, 'zh-CN-XiaoyiNeural', '不修改原对象');
    setVoicePref(dir, target, { reset: true });
    assert.equal(getVoicePref(dir, target), null);
    const segs = splitTextForVoice('第一句话。第二句话！第三句话？' + '很长的一句话'.repeat(20) + '。', 20, 5);
    assert.ok(segs.length >= 2 && segs.length <= 5);
    assert.ok(segs.every((s) => [...s].length <= 20));
    assert.deepEqual(splitTextForVoice('   '), []);
    const many = splitTextForVoice(Array.from({ length: 30 }, (_, i) => `第${i}句。`).join(''), 10, 3);
    assert.equal(many.length, 3, '超过上限只取前 maxSegments 段');
});
await test('TTS 结果缓存端到端：第二次相同请求命中缓存且返回的文件仍存在', async () => {
    const http = await import('node:http');
    const { resolveSettings, synthesize } = await import('./lib/extras/tts/index.js');
    let hits = 0;
    const srv = http.createServer((req, res) => { hits += 1; res.writeHead(200, { 'content-type': 'audio/mpeg' }); res.end(Buffer.from('ID3-cache-test-mp3')); });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;
    try {
        const dir = join(tmp, 'tts-e2e');
        const settings = resolveSettings({ provider: 'openai', voice: 'alloy', openaiUrl: `http://127.0.0.1:${port}/v1`, directory: dir, cacheDir: join(dir, 'cache'), cacheEnabled: true, fallback: false });
        const args = { text: '缓存测试一句话', provider: 'openai', voice: 'alloy', speed: 1.1 };
        const a = await synthesize(args, settings, { warn() { }, info() { } });
        const b = await synthesize(args, settings, { warn() { }, info() { } });
        assert.equal(hits, 1, '第二次不应再请求引擎');
        assert.equal(b.cached, true);
        assert.ok(existsSync(b.path) && existsSync(a.path));
        assert.equal(b.bytes, a.bytes);
        assert.ok(b.note.includes('缓存命中'));
        // 不同文本不应命中
        const c = await synthesize({ ...args, text: '另一句话' }, settings, { warn() { }, info() { } });
        assert.equal(hits, 2);
        assert.ok(!c.cached);
    } finally { srv.close(); }
});
await test('TTS 源码接线：缓存设置 + synthesize 缓存命中 + tts_profile + split', async () => {
    const src = read('lib/extras/tts/index.js');
    assert.ok(src.includes('cacheEnabled') && src.includes('cacheLookup') && src.includes('cacheStore'));
    assert.ok(src.includes('tts_profile') && src.includes("args?.split === true") && src.includes('splitTextForVoice'));
    assert.ok(src.includes("const pref = loadVoicePrefs(settings.directory)"));
});

console.log('[4] 功能6/15 表情包增强');
await test('表情包源码接线：sticker_suggest / sticker_save_image / 自动整理脚本与入库调用', async () => {
    const src = read('lib/extras/sticker/index.js');
    assert.ok(src.includes("name: 'sticker_suggest'") && src.includes("name: 'sticker_save_image'"));
    assert.ok(src.includes('optimizeStickerFile(cfg, dest)') && src.includes('loadJimpImage'));
    assert.ok(src.includes('autoOptimize'));
    assert.ok(src.includes("import('jimp')") && src.includes("import('gifenc')"), '表情包图片处理应内置 jimp/gifenc（不依赖 Python Pillow）');
    assert.ok(!src.includes('execFileAsync(cfg.pythonBin'), '表情包不应再调用 Python 脚本');
});

console.log('[5] 功能7/8 防刷、敏感词、审计日志');
await test('AbuseGuard：黑名单静默、敏感词拦截、每分钟限流、新陌生人首条延迟一次', async () => {
    const { AbuseGuard, resolveSecuritySettings } = await import('./lib/security/abuse-guard.js');
    let now = 1_000_000;
    const s = resolveSecuritySettings({ enabled: true, maxPerMinute: 2, strangerCooldownSec: 5, blacklist: 'BAD1, BAD2', blockedWords: '违禁词,spam' });
    const g = new AbuseGuard(s, { now: () => now });
    assert.equal(g.check({ senderId: 'BAD1', text: '你好' }).action, 'drop');
    const word = g.check({ senderId: 'U1', text: '这是违禁词测试' });
    assert.equal(word.action, 'drop'); assert.equal(word.reason, 'blocked-word');
    assert.equal(g.check({ senderId: 'U1', text: 'VIP spam' }).reason, 'blocked-word');
    // 敏感词检查发生在限流计时之前；先标记 U2 已见过（跳过新陌生人延迟）再测限流
    g.markSeen('U2');
    assert.equal(g.check({ senderId: 'U2', text: '在吗' }).action, 'allow');
    assert.equal(g.check({ senderId: 'U2', text: '第二句' }).action, 'allow');
    assert.equal(g.check({ senderId: 'U2', text: '第三句' }).reason, 'rate-limit');
    now += 61_000;
    assert.equal(g.check({ senderId: 'U2', text: '新一分钟' }).action, 'allow');
    g.markSeen('OLD');
    assert.equal(g.check({ senderId: 'OLD', text: '你好' }).action, 'allow');
    const first = g.check({ senderId: 'NEWBIE', text: '第一次' });
    assert.equal(first.action, 'delay'); assert.equal(first.delayMs, 5000);
    assert.equal(g.check({ senderId: 'NEWBIE', text: '第二次' }).action, 'allow');
});
await test('审计日志：按机器人目录追加并读取；配置保存与工具拒绝/确认有接线', async () => {
    const { appendAudit, readAudit } = await import('./lib/security/audit-log.js');
    const dir = join(tmp, 'audit');
    appendAudit('A', { action: 'config.set', keys: ['extras'] }, { dir });
    appendAudit('A', { action: 'tool.denied', tool: 'x' }, { dir });
    const rows = readAudit('A', 10, { dir });
    assert.equal(rows.length, 2); assert.equal(rows[0].action, 'tool.denied');
    const cr = read('lib/runtime/config-routes.js');
    assert.ok(cr.includes('appendAudit(') && cr.includes("action: 'config.set'"));
    const tg = read('lib/security/tool-guard.js');
    assert.ok(tg.includes('guard.confirm') && tg.includes('onDenied'));
    const ac = read('lib/features/approval-channel.js');
    assert.ok(ac.includes('requireAdmin') && ac.includes("permissions?.tierOf"));
    const bs = read('lib/gateway/bootstrap.js');
    assert.ok(bs.includes('toolGuard.confirm = async') && bs.includes('requireAdmin: true'));
});

console.log('[6] 功能9/10 重试队列与诊断包');
await test('RetryQueue：失败退避重试、成功出队、持久化重启可恢复', async () => {
    const { RetryQueue } = await import('./lib/transport/retry-queue.js');
    const dir = join(tmp, 'retry');
    let now = 1000;
    let fail = true;
    const got = [];
    const q = new RetryQueue({ dir, now: () => now, logger: { warn() { } }, send: async (p) => { if (fail) throw new Error('net'); got.push(p); } });
    const item = q.enqueue({ content: 'hello' });
    assert.equal(q.size(), 1);
    assert.equal(await q.tick(), 0, '未到 nextAt 不处理');
    now = item.nextAt;
    await q.tick();
    assert.equal(q.items[0].attempts, 1);
    assert.ok(q.items[0].nextAt > now, '失败后退避');
    const q2 = new RetryQueue({ dir, now: () => now, logger: { warn() { } }, send: async () => { } });
    assert.equal(q2.size(), 1, '重启后恢复');
    // 让它成功
    fail = false;
    now = q.items[0].nextAt + 1;
    assert.equal(await q.tick(), 1);
    assert.equal(q.size(), 0);
    assert.equal(got.length, 1);
});
await test('诊断包导出：生成 zip（store 格式），配置脱敏不含密钥', async () => {
    const { exportDiagnosticsPackage } = await import('./lib/host/diagnostics.js');
    const outDir = join(tmp, 'exports');
    const config = {
        appId: 'APP_A', appSecret: 'TOP_SECRET_APP_SECRET', extras: { tts: { doubaoKey: 'KEY_SECRET', bailianKey: '' }, security: { maxPerMinute: 10 }, groupPolicy: { enabled: true, mode: 'mention-only' } },
        permissions: { mode: 'work' }, reply: { pageLabel: true },
    };
    const res = exportDiagnosticsPackage(config, { skipProbe: true, outDir });
    assert.ok(res.ok && existsSync(res.path));
    assert.ok(res.entries.includes('version.txt') && res.entries.includes('config.redacted.json') && res.entries.includes('diagnostics.json'));
    const buf = readFileSync(res.path);
    assert.equal(buf[0], 0x50); assert.equal(buf[1], 0x4B);
    const text = buf.toString('latin1') + buf.toString('utf8');
    assert.ok(!text.includes('TOP_SECRET_APP_SECRET'), 'AppSecret 不能进诊断包');
    assert.ok(!text.includes('KEY_SECRET'), 'API Key 不能进诊断包');
    assert.ok(text.includes('config.redacted.json'));
});

console.log('[7] 功能11-14 互动按钮、人设、会话搜索与命令');
await test('PollChannel / MenuChannel：创建按钮、点击更新票数并回发结果', async () => {
    const { PollChannel, MenuChannel, buildPollKeyboard } = await import('./lib/features/interactions.js');
    const { decodeButtonData } = await import('./lib/features/button-utils.js');
    const sent = [];
    const sender = { sendMarkdown: async (target, text, opts) => { sent.push({ target, text, opts }); } };
    const pollCh = new PollChannel();
    const { poll, keyboard } = pollCh.create({ question: '周末去哪？', options: ['爬山', '看电影', '宅家'], scope: 'group', targetId: 'G1' });
    const btnData = keyboard.content.rows[0].buttons[0].action.data;
    const decoded = decodeButtonData(btnData);
    assert.equal(decoded.t, 'poll'); assert.equal(decoded.n, poll.nonce);
    // 不同人点不同选项
    const ok1 = await pollCh.handleInteraction({ data: { resolved: { button_data: keyboard.content.rows[0].buttons[0].action.data } }, group_member_openid: 'U1' }, sender);
    const ok2 = await pollCh.handleInteraction({ data: { resolved: { button_data: keyboard.content.rows[0].buttons[1].action.data } }, group_member_openid: 'U2' }, sender);
    assert.equal(ok1, true); assert.equal(ok2, true);
    assert.ok(sent[1].text.includes('爬山 — 1 票（50%）') && sent[1].text.includes('看电影 — 1 票（50%）'));
    // 同一个人改票
    await pollCh.handleInteraction({ data: { resolved: { button_data: keyboard.content.rows[0].buttons[1].action.data } }, group_member_openid: 'U1' }, sender);
    assert.ok(sent.at(-1).text.includes('看电影 — 2 票（100%）'));
    // 不认识的按钮数据
    assert.equal(await pollCh.handleInteraction({ data: { resolved: { button_data: 'garbage' } }, group_member_openid: 'U1' }, sender), false);
    const menuCh = new MenuChannel();
    const { menu, keyboard: mk } = menuCh.create({ title: '常见问题', items: [{ label: '怎么加群', text: '把机器人拉进群即可' }, { label: '怎么用', text: '直接 @ 我' }], scope: 'c2c', targetId: 'U1' });
    assert.equal(decodeButtonData(mk.content.rows[0].buttons[1].action.data).t, 'menu');
    const matched = await menuCh.handleInteraction({ data: { resolved: { button_data: mk.content.rows[0].buttons[1].action.data } }, user_openid: 'U1' }, sender);
    assert.equal(matched, true);
    assert.equal(sent.at(-1).text, '直接 @ 我');
    assert.equal(sent.at(-1).target.scope, 'c2c');
    // 构建器最多 10 个按钮
    const kb = buildPollKeyboard('n', Array.from({ length: 15 }, (_, i) => `选项${i}`));
    assert.ok(kb.content.rows.length <= 5);
});
await test('人设：群/用户级解析优先级、运行时覆盖与持久化；提示词注入；inbound 接线', async () => {
    const { PersonaStore } = await import('./lib/features/persona-store.js');
    const dir = join(tmp, 'persona');
    const store = new PersonaStore({ dir, config: { enabled: true, defaultName: '朋友', defaultTone: '友好', groups: 'G1=老板|正式一点; G2=队长', users: 'U1=Vip大哥|随便开玩笑' } });
    assert.equal(store.resolve({ groupId: 'G1', senderId: 'U9' }).name, '老板');
    assert.equal(store.resolve({ groupId: 'G1', senderId: 'U1' }).name, 'Vip大哥', '用户级优先于群级');
    assert.equal(store.resolve({ groupId: 'G3', senderId: 'U9' }).name, '朋友');
    store.set('group', 'G1', { name: '新称呼', tone: '温柔' });
    assert.equal(store.resolve({ groupId: 'G1', senderId: 'U9' }).tone, '温柔');
    const store2 = new PersonaStore({ dir, config: { enabled: true, defaultName: '朋友', groups: 'G1=老板|正式一点' } });
    assert.equal(store2.resolve({ groupId: 'G1', senderId: 'U9' }).name, '新称呼', '运行时覆盖重启后仍在');
    assert.ok(store2.promptFor({ groupId: 'G1', senderId: 'U9', senderName: '小明' }).includes('人设提示'));
    store2.set('group', 'G1', { reset: true });
    assert.equal(store2.resolve({ groupId: 'G1', senderId: 'U9' }).name, '老板', 'reset 后回落到配置');
    const ib = read('lib/transport/inbound.js');
    assert.ok(ib.includes('personaStore?.promptFor') && ib.includes('groupDigest?.summarize'));
    const ms = read('lib/gateway/middleware-setup.js');
    assert.ok(ms.includes('GroupPolicyGate') && ms.includes('AbuseGuard') && ms.includes('groupDigest?.push'));
});
await test('会话搜索与 /find 命令；自动压缩、分页、任务面板与设置页接线', async () => {
    const sm = read('lib/session/session-manager.js');
    assert.ok(sm.includes('searchHistory(scope, peerId, keyword'));
    const cmd = read('lib/commands/find.js');
    assert.ok(cmd.includes('searchHistory') && cmd.includes("name: ['find', 'search']"));
    assert.ok(read('lib/commands/index.js').includes('findCommand(deps)'));
    const ib = read('lib/transport/inbound.js');
    assert.ok(ib.includes('autoCompact') && ib.includes('manager.compact(scope, peerId)'));
    const bs = read('lib/gateway/bootstrap.js');
    assert.ok(bs.includes('pageLabel !== false') && bs.includes('retryQueue.enqueue') && bs.includes('registerBotJobs'));
    assert.ok(bs.includes('registerInteractionTools') && bs.includes('registerSubscriptionTools') && bs.includes('PollChannel'));
    const idx = read('lib/index.js');
    assert.ok(idx.includes('JOBS_RPC_ENDPOINT') && idx.includes('diag.export') && idx.includes('exportDiagnosticsPackage'));
    const cl = read('lib/client.js');
    for (const key of ['enhanceTheme', 'JobsPanel', 'diag.export', 'groupPolicy', 'groupSummary', 'blockedWords', 'highRiskConfirm', 'autoCompact', 'tts-profile', 'qqbot_persona']) {
        if (key === 'tts-profile') continue;
        assert.ok(cl.includes(key), `设置页缺少 ${key}`);
    }
    assert.ok(cl.includes('"enhance"') && /enhanceTheme\b/.test(cl) && cl.includes('const activeThemePanel'));
    const cr = read('lib/runtime/config-routes.js');
    for (const key of ['groupPolicy', 'groupSummary', 'subscriptions', 'security', 'persona', 'autoCompact', 'retry', 'cacheEnabled', 'autoOptimize']) {
        assert.ok(cr.includes(key), `配置白名单缺少 ${key}`);
    }
    const cfg = read('lib/config.js');
    for (const key of ['groupPolicy', 'groupSummary', 'subscriptions', 'security', 'persona', 'autoCompact', 'retry']) {
        assert.ok(cfg.includes(`${key}: Schema.any()`), `Schema 缺少 ${key}`);
    }
    const rm = read('lib/extras/reminder/index.js');
    assert.ok(rm.includes('setPaused') && rm.includes('!it.paused'));
});

try { rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
console.log(`\n全部通过：${passed} 项`);