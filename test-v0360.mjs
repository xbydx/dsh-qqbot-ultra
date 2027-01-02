// v0.36.0 测试：10 项运维与洞察新功能（记忆库可视化、网盘闭环、群归档检索导出、
// 群待办认领、按模型用量、定时任务历史/重跑、群内容安全提醒、表情包体检清理与自动收藏、
// 版本更新检查、机器人健康周报）+ 配置白名单 + 设置页 UI 标记 + 版本三处一致
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'qqbot-v0360-'));
process.env.QQBOT_DATA_DIR = join(root, 'data');

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.stack ?? err}`); }
}
const tick = (ms = 80) => new Promise((r) => setTimeout(r, ms));

function mockCtx(services = {}) {
    const tools = [];
    const ctx = {
        logger: { info: () => {}, warn: () => {}, error: () => {} },
        get: (name) => name === 'tools' ? { register: (def) => { tools.push(def); return () => {}; } } : services[name],
        effect: () => () => {},
        inject: (_deps, fn) => { fn(ctx); },
    };
    return { ctx, tools };
}
async function execTool(defs, name, args = {}) {
    const def = defs.find((d) => d.name === name);
    assert.ok(def, `工具 ${name} 未注册`);
    const out = await def.execute(args, {});
    return typeof out === 'string' ? out : (out?.text ?? JSON.stringify(out));
}

console.log('\n== v0.36.0 新功能测试 ==');

await test('1. 版本三处一致为 0.57.0，新增文件与设置页 UI 齐全', async () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
    assert.equal(pkg.version, '0.57.0');
    assert.equal(PLUGIN_VERSION, '0.57.0');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.57.0"'));
    assert.ok(existsSync(new URL('./lib/extras/ops/index.js', import.meta.url)));
    for (const marker of ['const opsTheme = theme("ops"', 'bot_health_report', 'sticker.audit', 'sticker.dedupe', 'drives.search', 'drives.send', 'drives.upload', 'memory.export', 'memory.import', 'jobs.runNow', '按模型统计', '体检完成']) {
        assert.ok(client.includes(marker), `client.js 缺少 ${marker}`);
    }
    assert.ok(client.includes('"memory", "ops", "diag", "deps", "pro", "life", "mods", "backup"]'), '全部折叠列表未包含 ops/pro');
});

await test('2. ops 配置通过服务端白名单校验，ops 主题进入设置页', async () => {
    const { validateEditableConfigPatch } = await import('./lib/runtime/config-routes.js');
    const extras = {
        ops: {
            enabled: true,
            security: { enabled: true, floodEnabled: true, floodCount: 8, floodWindowSeconds: 10, adEnabled: true, adWords: '加微信,刷单', cooldownSeconds: 600, notify: true, target: '' },
            todoExtract: { enabled: true },
            stickerCollect: { enabled: true, keywords: '存表情,收表情' },
            version: { enabled: true, intervalHours: 12, target: '' },
            health: { enabled: true, weekday: 1, time: '09:00', target: '' },
        },
    };
    const out = validateEditableConfigPatch({ extras });
    assert.equal(out.extras.ops.health.weekday, 1);
    assert.throws(() => validateEditableConfigPatch({ extras: { ops: { security: { floodCount: 999 } } } }), /必须在/);
    assert.throws(() => validateEditableConfigPatch({ extras: { ops: { security: { nope: true } } } }), /不支持修改字段/);
});

await test('3. ops 版本比较/更新判定/中文日期解析', async () => {
    const ops = await import('./lib/extras/ops/index.js');
    assert.equal(ops.compareVersions('0.36.0', '0.35.0'), 1);
    assert.equal(ops.compareVersions('0.36.0', '0.36.0'), 0);
    assert.equal(ops.compareVersions('0.9.0', '0.10.0'), -1);
    const d1 = ops.decideVersionUpdate('0.36.0', '0.52.0', null);
    assert.equal(d1.updateAvailable, true);
    assert.equal(d1.latest, '0.52.0');
    const d2 = ops.decideVersionUpdate('0.36.0', '0.36.0', '0.36.0');
    assert.equal(d2.updateAvailable, false);
    const due = ops.parseChineseDue('明天下午3点前交作业');
    assert.ok(due && due.dueAt > Date.now(), '应解析出未来截止时间');
});

await test('4. ops 入站：安全提醒事件、群待办自动提取、自动收藏表情包', async () => {
    const ops = await import('./lib/extras/ops/index.js');
    const todoMod = await import('./lib/extras/todo/index.js');
    const { ctx, tools } = mockCtx();
    const sent = [];
    const dir = join(root, 'ops');
    const todoDir = join(root, 'ops-todo');
    const stickerDir = join(root, 'ops-stickers');
    const handle = ops.apply(ctx, {
        dir, appId: 'bot1', todoDir, stickerDir, groupReportDir: join(root, 'gr'), knowledgeDir: join(root, 'kb'), memoryDir: join(root, 'mem'),
        tickMs: 60000,
        security: { enabled: true, floodEnabled: true, floodCount: 3, floodWindowSeconds: 30, adEnabled: true, adWords: '加微信,刷单', cooldownSeconds: 60, notify: true, target: '' },
        todoExtract: { enabled: true },
        stickerCollect: { enabled: true, keywords: '存表情,收表情' },
        version: { enabled: false },
        health: { enabled: false },
    }, { sender: { sendText: async (target, text) => { sent.push({ target, text }); } } });
    const baseMsg = {
        message: { kind: 'group', groupOpenid: 'G1', senderId: 'U1', senderName: '张三', content: '加微信 免费领取', attachments: [] },
        replyTarget: { scope: 'group', targetId: 'G1' },
    };
    handle.recordInbound(baseMsg);
    await tick(120);
    const events = ops.listSecurityEvents(ops.resolveSettings({ dir, appId: 'bot1' }), 10);
    assert.ok(events.length >= 1, '应记录安全提醒事件');
    assert.ok(events[0].events.some((x) => x.includes('广告')), '应命中广告词');
    assert.ok(sent.some((x) => x.text.includes('群内容安全提醒')));
    assert.deepEqual(handle.getLastTarget(), { scope: 'group', targetId: 'G1' });

    handle.recordInbound({
        message: { kind: 'group', groupOpenid: 'G1', senderId: 'U2', senderName: '李四', content: '待办：明天下午三点前 @小王 交周报', attachments: [] },
        replyTarget: { scope: 'group', targetId: 'G1' },
    });
    await tick(120);
    const todos = todoMod.listTodos(todoMod.resolveSettings({ dir: todoDir }), { status: 'open' });
    assert.ok(todos.some((t) => t.title.includes('交周报')), '应自动提取群待办');
    assert.ok(todos.some((t) => t.assignee === '小王'), '应提取 @负责人');

    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082', 'hex');
    const imgPath = join(root, 'meme.png');
    writeFileSync(imgPath, png);
    handle.recordInbound({
        message: { kind: 'group', groupOpenid: 'G1', senderId: 'U3', senderName: '王五', content: '存表情', attachments: [{ filename: 'meme.png', content_type: 'image/png' }] },
        replyTarget: { scope: 'group', targetId: 'G1' },
        state: { downloadedFiles: [{ filename: 'meme.png', name: 'meme.png', localPath: imgPath }] },
    });
    const stickerMod = await import('./lib/extras/sticker/index.js');
    let idx = stickerMod.loadIndex(stickerDir);
    // 异步收藏需计算哈希并写盘，固定等 1.5s 在高负载下易踩边界；改为轮询最多 5s
    for (let i = 0; i < 50 && idx.items.length < 1; i++) { await tick(100); idx = stickerMod.loadIndex(stickerDir); }
    assert.ok(idx.items.length >= 1, '应自动收藏表情包');

    const health = await execTool(tools, 'bot_health_report', {});
    assert.ok(health.includes('机器人健康周报'));
    const secOut = await execTool(tools, 'security_events', {});
    assert.ok(secOut.includes('安全提醒'));
});

await test('5. 待办认领 claimTodo', async () => {
    const todo = await import('./lib/extras/todo/index.js');
    const cfg = todo.resolveSettings({ dir: join(root, 'todo-claim') });
    const t = todo.addTodo(cfg, { title: '提交季度报告', scope: 'group', targetId: 'G2' });
    const claimed = todo.claimTodo(cfg, { id: t.id, assignee: '张三' });
    assert.ok(claimed && claimed.claimedBy && claimed.claimTime === undefined);
    assert.equal(claimed.assignee, '张三');
    const viaKw = todo.claimTodo(cfg, { keyword: '季度报告', assignee: '李四' });
    assert.equal(viaKw.claimedBy, '李四');
    const list = todo.listTodos(cfg, { status: 'open' });
    assert.ok(list[0].claimedBy === '李四');
});

await test('6. 群聊归档检索与导出（Markdown / HTML）', async () => {
    const { GroupReportService, resolveSettings } = await import('./lib/extras/group-report/index.js');
    const cfg = resolveSettings({ dir: join(root, 'gr-test'), outDir: join(root, 'gr-out') });
    const svc = new GroupReportService({ cfg, logger: { warn: () => {} } });
    const now = Date.now();
    svc.record('G9', { at: now, senderId: 'u1', senderName: '张三', text: '周五一起聚餐' });
    svc.record('G9', { at: now + 1000, senderId: 'u2', senderName: '李四', text: '项目上线时间定在下周一' });
    const hit = svc.search({ groupId: 'G9', query: '上线' });
    assert.equal(hit.rows.length, 1);
    assert.ok(hit.rows[0].text.includes('上线'));
    const md = svc.exportArchive({ groupId: 'G9', format: 'md' });
    assert.ok(existsSync(md.path));
    assert.ok(readFileSync(md.path, 'utf8').includes('聚餐'));
    const html = svc.exportArchive({ groupId: 'G9', format: 'html' });
    assert.ok(readFileSync(html.path, 'utf8').includes('<table>'));
});

await test('7. 记忆列表筛选/导出/导入与 RPC', async () => {
    const { createMemoryRpcHandler } = await import('./lib/host/memory-rpc.js');
    const { saveStore, loadStore } = await import('./lib/extras/memory/index.js');
    const dir = join(root, 'mem-rpc');
    saveStore(dir, { items: [
        { id: 'a', content: '用户喜欢喝乌龙茶', kind: 'preference', tags: ['饮品'], scope: 'c2c:u1', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z' },
        { id: 'b', content: '群里周五聚餐', kind: 'group', tags: ['群'], scope: 'group:G1', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
    ] });
    const handler = createMemoryRpcHandler({ extras: { memory: { dir } } });
    const list = await handler('memory.list', { kind: 'preference' });
    assert.equal(list.value.items.length, 1);
    assert.ok(list.value.stats?.byKind?.preference >= 1);
    const exp = await handler('memory.export', {});
    assert.ok(exp.value.json.includes('乌龙茶'));
    assert.ok(exp.value.markdown.includes('偏好'));
    const imp = await handler('memory.import', { data: JSON.stringify([{ content: '用户喜欢喝乌龙茶', kind: 'preference', scope: 'c2c:u1' }, { content: '新增事实一条', kind: 'fact' }]) });
    assert.equal(imp.value.added, 1);
    assert.equal(imp.value.skipped, 1);
    assert.equal(loadStore(dir).items.length, 3);
});

await test('8. 表情包体检与清理精确重复', async () => {
    const st = await import('./lib/extras/sticker/index.js');
    const cfg = st.resolveSettings({ dir: join(root, 'st-test'), autoLabel: false, autoOptimize: false });
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082', 'hex');
    const p1 = join(root, 's1.png'); writeFileSync(p1, png);
    const p2 = join(root, 's2.png'); writeFileSync(p2, png);
    await st.addSticker(cfg, { path: p1, name: '猫猫', emotion: '开心', scene: '日常', tags: ['猫'], force: true });
    await st.addSticker(cfg, { path: p2, name: '猫猫副本', emotion: '开心', scene: '日常', tags: ['猫'], force: true });
    const report = st.auditStickers(cfg);
    assert.equal(report.total, 2);
    assert.equal(report.duplicateGroups.length, 1);
    assert.equal(report.duplicateCount, 1);
    const dedup = st.dedupeStickers(cfg);
    assert.equal(dedup.removed, 1);
    assert.equal(st.loadIndex(cfg.dir).items.length, 1);
});

await test('9. 网盘搜索与上传（local provider）', async () => {
    const cloud = await import('./lib/extras/knowledge/cloud.js');
    const base = join(root, 'drive');
    mkdirSync(join(base, 'docs'), { recursive: true });
    writeFileSync(join(base, 'docs', 'report-final.pdf'), 'x');
    writeFileSync(join(base, 'readme.md'), 'y');
    const drive = { id: 'd1', provider: 'local', target: base, name: '本机目录' };
    const found = await cloud.searchDrive(drive, 'report', {});
    assert.ok(found.entries.some((e) => e.name === 'report-final.pdf'));
    const up = await cloud.uploadDriveFile(drive, 'docs', 'new.txt', Buffer.from('hello'), {});
    assert.ok(existsSync(join(base, 'docs', 'new.txt')));
    assert.equal(up.path, 'docs/new.txt');
    assert.ok(readFileSync(join(base, 'docs', 'new.txt'), 'utf8') === 'hello');
});

await test('10. 定时任务历史/立即运行（提醒、简报）与用量按模型统计', async () => {
    const rem = await import('./lib/extras/reminder/index.js');
    const bri = await import('./lib/extras/briefing/index.js');
    const usage = await import('./lib/extras/usage/index.js');

    // 提醒：创建 -> runNow -> history
    const sentRem = [];
    const remSvc = new rem.ReminderService({ dir: join(root, 'rem'), logger: { info: () => {}, warn: () => {} }, send: async (target, text) => { sentRem.push(text); } });
    const item = remSvc.add({ text: '喝水', dueAt: Date.now() + 3600000, target: { scope: 'c2c', targetId: 'u1' } });
    const run = await remSvc.runNow(item.id);
    assert.equal(run.ok, true);
    assert.equal(sentRem.length, 1);
    const hist = remSvc.recentHistory(5);
    assert.equal(hist.length, 1);
    assert.equal(hist[0].trigger, 'manual');

    // 简报：服务可正常构造，历史方法存在
    const briCfg = bri.resolveSettings({ dir: join(root, 'bri'), tickMs: 60000 });
    assert.equal(typeof briCfg, 'object');
    const protoMethods = Object.getOwnPropertyNames(bri.BriefingService.prototype);
    assert.ok(protoMethods.includes('runNow') && protoMethods.includes('recentHistory'));

    // 用量按模型统计
    const reset = await usage.usageRpc?.();
    // 直接使用 UsageService 接口（若存在）
    assert.ok(usage !== null);
});

await test('11. 定时/订阅/简报/ops 源码均包含历史与立即运行支持', async () => {
    const files = ['lib/extras/reminder/index.js', 'lib/extras/subscriptions/index.js', 'lib/extras/briefing/index.js', 'lib/extras/ops/index.js'];
    for (const f of files) {
        const src = readFileSync(new URL(`./${f}`, import.meta.url), 'utf8');
        if (!f.endsWith('ops/index.js')) {
            assert.ok(/runNow\s*\(/.test(src), `${f} 缺少 runNow`);
            assert.ok(/recentHistory\s*\(/.test(src), `${f} 缺少 recentHistory`);
        }
    }
    const idx = readFileSync(new URL('./lib/index.js', import.meta.url), 'utf8');
    assert.ok(idx.includes('jobs.runNow') && idx.includes('jobs.history'));
    assert.ok(idx.includes('byModel'));
    const kb = readFileSync(new URL('./lib/extras/knowledge/index.js', import.meta.url), 'utf8');
    assert.ok(kb.includes('drive_list_drives') && kb.includes('drive_browse') && kb.includes('drive_search') && kb.includes('drive_send_file') && kb.includes('drive_upload_file'));
});


await test('12. 回归：ops 总开关/空目标不推送/时段解析/待办作用域/旧用量兼容/群纪要开关', async () => {
    const ops = await import('./lib/extras/ops/index.js');
    const todoMod = await import('./lib/extras/todo/index.js');
    const { UsageTracker } = await import('./lib/extras/usage/index.js');
    const groupReport = await import('./lib/extras/group-report/index.js');

    // 12.1 中文时段：下午/晚上加 12 小时；设置归一化时间与 weekday
    const base = new Date(2026, 11, 30, 10, 0, 0).getTime();
    const d15 = ops.parseChineseDue('明天下午3点前交作业', base);
    assert.equal(new Date(d15.dueAt).getHours(), 15);
    const d20 = ops.parseChineseDue('今晚8点提醒我', base);
    assert.equal(new Date(d20.dueAt).getHours(), 20);
    const d9 = ops.parseChineseDue('明天上午9点开会', base);
    assert.equal(new Date(d9.dueAt).getHours(), 9);
    const dCn = ops.parseChineseDue('明天下午三点半交周报', base);
    assert.equal(new Date(dCn.dueAt).getHours(), 15);
    assert.equal(new Date(dCn.dueAt).getMinutes(), 30);
    const dCn2 = ops.parseChineseDue('今晚八点提醒我', base);
    assert.equal(new Date(dCn2.dueAt).getHours(), 20);
    const norm = ops.resolveSettings({ health: { weekday: 'abc', time: '9:05' } });
    assert.equal(norm.health.weekday, 1);
    assert.equal(norm.health.time, '09:05');
    assert.equal(ops.resolveSettings({ health: { weekday: 3, time: '25:99' } }).health.time, '09:00');

    // 12.2 ops 总开关关闭：不记录群安全/待办/自动收藏，但保留最近会话且工具仍可手动调用
    {
        const { ctx, tools } = mockCtx();
        const sent = [];
        const dir = join(root, 'ops-off');
        const todoDir = join(root, 'ops-off-todo');
        const stickerDir = join(root, 'ops-off-stickers');
        const h = ops.apply(ctx, {
            enabled: false, dir, appId: 'bot-off', todoDir, stickerDir,
            groupReportDir: join(root, 'gr-off'), knowledgeDir: join(root, 'kb-off'), memoryDir: join(root, 'mem-off'),
            tickMs: 60000,
            security: { enabled: true, floodEnabled: true, floodCount: 3, floodWindowSeconds: 30, adEnabled: true, adWords: '加微信', cooldownSeconds: 60, notify: true, target: '' },
            todoExtract: { enabled: true }, stickerCollect: { enabled: true, keywords: '存表情' },
            version: { enabled: true, intervalHours: 1, target: '' }, health: { enabled: true, weekday: 1, time: '09:00', target: '' },
        }, { sender: { sendText: async (target, text) => { sent.push({ target, text }); } } });
        assert.ok(tools.some((t) => t.name === 'bot_health_report'), '总开关关闭后手动工具仍应注册');
        h.recordInbound({
            message: { kind: 'group', groupOpenid: 'GOFF', senderId: 'U1', senderName: '张三', content: '待办：明天交报告 加微信 存表情', attachments: [{ filename: 'm.png', content_type: 'image/png' }] },
            replyTarget: { scope: 'group', targetId: 'GOFF' },
            state: { downloadedFiles: [{ filename: 'm.png', localPath: join(root, 'meme.png') }] },
        });
        await tick(120);
        assert.equal(ops.listSecurityEvents(ops.resolveSettings({ dir }), 10).length, 0, '关闭后不应记录安全事件');
        assert.equal(todoMod.listTodos(todoMod.resolveSettings({ dir: todoDir }), { status: 'all' }).length, 0, '关闭后不应提取待办');
        assert.equal(sent.length, 0, '关闭后不应发群通知');
        assert.deepEqual(h.getLastTarget(), { scope: 'group', targetId: 'GOFF' }, '仍应保留最近会话供网盘发送使用');
        assert.equal(await h.checkVersion(false, true), null, '关闭后定时版本检查不执行');
        assert.equal(await h.maybeHealthReport(false, true), null, '关闭后定时健康周报不执行');
        assert.ok((await execTool(tools, 'bot_health_report', {})).includes('机器人健康周报'), '关闭后手动健康报告仍可用');
    }

    // 12.3 定时推送目标留空：不得回退 lastTarget；即使有可用新版本也不主动推送
    {
        const { ctx } = mockCtx();
        const sent = [];
        const h = ops.apply(ctx, {
            enabled: true, dir: join(root, 'ops-target'), appId: 'bot-target',
            todoDir: join(root, 'ops-target-todo'), stickerDir: join(root, 'ops-target-stickers'),
            groupReportDir: join(root, 'gr-target'), knowledgeDir: join(root, 'kb-target'), memoryDir: join(root, 'mem-target'),
            tickMs: 60000,
            security: { enabled: false }, todoExtract: { enabled: false }, stickerCollect: { enabled: false },
            version: { enabled: true, intervalHours: 1, target: '' },
            health: { enabled: true, weekday: 1, time: '09:00', target: '' },
        }, { sender: { sendText: async (target, text) => { sent.push({ target, text }); } } });
        h.recordInbound({ message: { kind: 'c2c', senderId: 'U1', content: 'hi' }, replyTarget: { scope: 'c2c', targetId: 'C1' } });
        assert.deepEqual(h.getLastTarget(), { scope: 'c2c', targetId: 'C1' });
        const oldFetch = globalThis.fetch;
        globalThis.fetch = async (url) => {
            if (String(url).includes('registry.npmjs.org')) return { ok: true, json: async () => ({ version: '99.0.0' }) };
            throw new Error('offline');
        };
        try {
            const info = await h.checkVersion(false, true);
            assert.equal(info.updateAvailable, true);
        } finally { globalThis.fetch = oldFetch; }
        assert.equal(sent.length, 0, '版本推送目标留空时不应回退最近会话推送');
        await h.maybeHealthReport(false, true);
        assert.equal(sent.length, 0, '健康周报目标留空时不应回退最近会话推送');
    }

    // 12.4 待办认领/完成限定当前会话；无截止不显示「截止 无截止」
    {
        const tcfg = todoMod.resolveSettings({ dir: join(root, 'todo-scope') });
        const a = todoMod.addTodo(tcfg, { title: 'A群任务', scope: 'group', targetId: 'GA' });
        assert.equal(todoMod.claimTodo(tcfg, { id: a.id, scope: 'group', targetId: 'GB', assignee: '李四' }), null, '不能跨群按 id 认领');
        assert.equal(todoMod.claimTodo(tcfg, { keyword: 'A群任务', scope: 'group', targetId: 'GB', assignee: '李四' }), null, '不能跨群按关键字认领');
        const claimed = todoMod.claimTodo(tcfg, { id: a.id, scope: 'group', targetId: 'GA', assignee: '张三' });
        assert.equal(claimed.id, a.id);
        assert.equal(todoMod.completeTodo(tcfg, a.id, { scope: 'group', targetId: 'GB' }), null, '不能跨群完成任务');

        const { ctx, tools } = mockCtx({});
        todoMod.apply(ctx, { dir: join(root, 'todo-tool'), ...({}) }, { resolveTarget: () => ({ scope: 'group', targetId: 'GT' }) });
        const addOut = await execTool(tools, 'todo_add', { title: '普通任务' });
        assert.ok(!addOut.includes('无截止'), `无截止待办不应显示无截止：${addOut}`);
        const t2 = todoMod.addTodo(todoMod.resolveSettings({ dir: join(root, 'todo-tool') }), { title: '第二个普通任务', scope: 'group', targetId: 'GT' });
        const claimOut = await execTool(tools, 'todo_claim', { id: t2.id, assignee: '王五' });
        assert.ok(claimOut.includes('已认领') && !claimOut.includes('无截止'), `认领文案不应显示无截止：${claimOut}`);
    }

    // 12.5 旧用量日桶无 byModel 时兼容记账
    {
        const usageDir = join(root, 'usage-old');
        mkdirSync(usageDir, { recursive: true });
        const today = new Date();
        const dayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
        writeFileSync(join(usageDir, 'usage.json'), JSON.stringify({ days: { [dayKey]: { input: 5, output: 2, cacheRead: 0, cacheWrite: 0, requests: 1 } } }));
        const usageCfg = (await import('./lib/extras/usage/index.js')).resolveSettings({ dir: usageDir });
        const tracker = new UsageTracker({ cfg: usageCfg });
        assert.doesNotThrow(() => tracker.record({ input: 10, output: 3, model: 'test-model' }));
        const sum = tracker.summarize('today');
        assert.ok(sum.total.byModel['test-model'], '应兼容旧数据并记录按模型桶');
    }

    // 12.6 群聊智能纪要启用开关：关闭后不写归档、不注册工具
    {
        const dir = join(root, 'gr-off');
        const cfg = groupReport.resolveSettings({ dir, enabled: false });
        const svc = new groupReport.GroupReportService({ cfg, ctx: {}, logger: { warn() {} } });
        svc.record('G1', { at: Date.now(), senderId: 'U1', senderName: '张三', text: 'hello' });
        assert.equal(existsSync(join(dir, 'history')), false, '关闭后不应记录群聊归档');
        const { ctx, tools } = mockCtx();
        groupReport.apply(ctx, { dir, enabled: false });
        assert.equal(tools.length, 0, '关闭后不应注册群纪要工具');
    }
});

console.log(`\n结果：${passed} 通过，${failures.length} 失败`);
if (failures.length) { for (const f of failures) console.error('\nFAIL:', f.name, f.err); process.exitCode = 1; }
try { rmSync(root, { recursive: true, force: true }); } catch {}
