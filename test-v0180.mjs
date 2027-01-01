// v0.36.0 测试：12 项新功能（知识库/网页阅读/定时 AI 任务/待办/每日简报/群聊纪要/
// 表情包工坊/语音对话/音视频转写摘要/办公工具箱/翻译双语/用量费用）+ 配置白名单 + 设置页 + RPC + 版本
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = mkdtempSync(join(tmpdir(), 'qqbot-v0180-'));
process.env.QQBOT_DATA_DIR = join(root, 'data');

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
const tick = () => new Promise((r) => setTimeout(r, 20));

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

try {
    await test('1. 版本三处一致为 0.54.0，新增模块文件齐全', async () => {
        const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
        const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
        const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
        assert.equal(pkg.version, '0.54.0');
        assert.equal(PLUGIN_VERSION, '0.54.0');
        assert.ok(client.includes('const PLUGIN_VERSION = "0.54.0"'));
        for (const f of ['lib/extras/common.js', 'lib/extras/cron-util.js', 'lib/extras/web-extract.js',
            'lib/extras/knowledge/index.js', 'lib/extras/knowledge/extract_text.py', 'lib/extras/webread/index.js',
            'lib/extras/ai-jobs/index.js', 'lib/extras/todo/index.js', 'lib/extras/briefing/index.js',
            'lib/extras/group-report/index.js', 'lib/extras/sticker-workshop/index.js', 'lib/extras/voice-dialog/index.js',
            'lib/extras/media-insight/index.js', 'lib/extras/office-tools/index.js', 'lib/extras/office-tools/officetool.py',
            'lib/extras/translate/index.js', 'lib/extras/usage/index.js']) {
            assert.ok(existsSync(new URL(`./${f}`, import.meta.url)), `缺少 ${f}`);
        }
        for (const t of ['chatTheme', 'modelTheme', 'mediaTheme', 'voiceTheme', 'stickerTheme', 'enhanceTheme', 'searchTheme', 'videoTheme', 'productivityTheme', 'usageTheme', 'securityTheme', 'memoryTheme']) assert.ok(client.includes(`const ${t} = theme(`), `缺少主题 ${t}`);
        assert.ok(client.includes('function UsagePanel'));
        assert.ok(client.includes('USAGE_RPC_ENDPOINT'));
    });

    await test('2. 新增配置组通过服务端白名单与范围校验', async () => {
        const { validateEditableConfigPatch } = await import('./lib/runtime/config-routes.js');
        const extras = {
            knowledge: { enabled: true, chunkSize: 600, topK: 4, maxChars: 300000 },
            webread: { enabled: true, maxChars: 20000, timeoutMs: 20000, autoSave: false },
            aiJobs: { enabled: true, tickMs: 30000, provider: '', model: '', maxHistory: 10 },
            todo: { enabled: true },
            briefing: { enabled: true, time: '08:00', city: '', newsKeywords: '', includeWeather: true, includeTodos: true, includeReminders: true, includeNews: true, useLlm: true, tickMs: 30000 },
            groupReport: { enabled: true, maxMessagesPerDay: 4000, defaultPeriod: 'today' },
            stickerWorkshop: { enabled: true, defaultToGif: false, autoSave: false, sendByDefault: false },
            voiceDialog: { enabled: false, autoTranscribe: true, autoReply: true, maxChars: 120, language: '', replyTimeoutMs: 120000 },
            mediaInsight: { enabled: true, maxMB: 500, maxTranscriptChars: 60000 },
            officeTools: { enabled: true, pythonBin: '', maxFiles: 10, imageQuality: 82 },
            translate: { enabled: false, mode: 'translate', targetLang: 'zh-CN', autoInbound: true, autoOutbound: false, glossary: '', provider: '', model: '' },
            usage: { enabled: true, inputPricePerM: 2, outputPricePerM: 8, cacheReadPricePerM: 0.5, cacheWritePricePerM: 2, dailyBudget: 0, monthlyBudget: 0, currency: 'CNY', alertTarget: '', model: '' },
        };
        const out = validateEditableConfigPatch({ extras });
        assert.equal(Object.keys(out.extras).length, 12);
        assert.throws(() => validateEditableConfigPatch({ extras: { knowledge: { chunkSize: 99999 } } }), /必须在/);
        assert.throws(() => validateEditableConfigPatch({ extras: { notAGroup: { enabled: true } } }), /不支持修改字段/);
        assert.throws(() => validateEditableConfigPatch({ extras: { voiceDialog: { maxChars: 10 } } }), /必须在/);
    });

    await test('3. cron 工具：解析、下一次触发与描述', async () => {
        const { nextCronTime, computeNextRun, describeSchedule } = await import('./lib/extras/cron-util.js');
        const base = Date.parse('2026-12-28T09:00:00+08:00');
        const next = nextCronTime('0 8 * * *', base);
        assert.ok(next > base);
        assert.equal(new Date(next).getHours(), 8);
        assert.equal(new Date(computeNextRun({ type: 'weekly', weekday: 5, time: '17:30' }, base)).getDay(), 5);
        assert.equal(describeSchedule({ type: 'interval', minutes: 30 }), '每 30 分钟');
        assert.equal(describeSchedule({ type: 'daily', time: '08:00' }), '每天 08:00');
    });

    await test('4. 知识库：添加文本、检索来源、列表/统计与删除', async () => {
        const kn = await import('./lib/extras/knowledge/index.js');
        const cfg = kn.resolveSettings({ dir: join(root, 'kn'), chunkSize: 120, topK: 3 });
        const { ctx, tools } = mockCtx();
        kn.apply(ctx, cfg);
        const addOut = await execTool(tools, 'knowledge_add', { title: '产品手册', text: '深度求索专注人工智能。\n\nQQ 机器人插件支持知识库问答与来源引用。'.repeat(6), source: 'unit-test' });
        assert.match(addOut, /已入库|已添加|产品手册/);
        const store = kn.loadStore(cfg);
        assert.equal(store.docs.length, 1);
        assert.ok(store.docs[0].chunks.length >= 2);
        const hits = kn.searchKnowledge(cfg, '知识库问答来源');
        assert.ok(hits.length > 0);
        assert.equal(hits[0].title, '产品手册');
        const searchOut = await execTool(tools, 'knowledge_search', { query: '知识库问答来源' });
        assert.match(searchOut, /产品手册/);
        const listOut = await execTool(tools, 'knowledge_list', {});
        assert.match(listOut, /产品手册/);
        const statsOut = await execTool(tools, 'knowledge_stats', {});
        assert.match(statsOut, /文档|片段|1/);
        const removeOut = await execTool(tools, 'knowledge_remove', { id: store.docs[0].id });
        assert.match(removeOut, /已删除|删除/);
        assert.equal(kn.loadStore(cfg).docs.length, 0);
    });

    await test('5. 知识库：解析转换后的 docx / xlsx 文件', async () => {
        const kn = await import('./lib/extras/knowledge/index.js');
        const office = await import('./lib/extras/office-tools/index.js');
        const ocfg = office.resolveSettings({ outDir: join(root, 'out') });
        const docx = await office.createOfficeFile(ocfg, { format: 'docx', title: '说明', sections: [{ heading: '背景', text: '这是一段用于知识库测试的说明文字' }] });
        const xlsx = await office.createOfficeFile(ocfg, { format: 'xlsx', title: '表格', rows: [['姓名', '分数'], ['小明', '95']] });
        const cfg = kn.resolveSettings({ dir: join(root, 'kn2') });
        const d1 = await kn.addDocument(cfg, { file_path: docx.path, title: '说明文档' });
        assert.ok(d1.chunks.some((c) => /背景|测试/.test(c.text)));
        const d2 = await kn.addDocument(cfg, { file_path: xlsx.path, title: '成绩表' });
        assert.ok(d2.chunks.some((c) => /小明/.test(c.text)));
    });

    await test('6. 网页阅读：正文摘要与稍后读增删查', async () => {
        const wr = await import('./lib/extras/webread/index.js');
        const { htmlToReadable } = await import('./lib/extras/web-extract.js');
        const page = htmlToReadable('<html><head><title>测试文章</title></head><body><h1>标题</h1><p>第一段内容。</p><p>第二段内容。</p><script>bad()</script></body></html>', 'https://example.com/a');
        assert.equal(page.title, '测试文章');
        assert.ok(page.text.includes('第一段内容'));
        assert.ok(!page.text.includes('bad()'));
        const cfg = wr.resolveSettings({ dir: join(root, 'wr') });
        const item = wr.addLater(cfg, { title: '稍后读文章', url: 'https://example.com/a', summary: '摘要', points: ['要点一'], text: '正文' });
        assert.equal(wr.loadLater(cfg).items.length, 1);
        const brief = wr.summarizeText('这是一段用于测试网页摘要功能的较长内容。'.repeat(10), 3);
        assert.ok(brief.summary.length > 0);
        assert.ok(Array.isArray(brief.points) && brief.points.length > 0, JSON.stringify(brief));
        assert.ok(item.id);
    });

    await test('7. 定时 AI 任务：创建、暂停、恢复、删除与持久化', async () => {
        const { AiJobService, normalizeSchedule } = await import('./lib/extras/ai-jobs/index.js');
        const cfg = { dir: join(root, 'aj'), tickMs: 30000, maxHistory: 3, maxPromptChars: 4000, provider: '', model: '' };
        const svc = new AiJobService({ cfg, sender: { sendMarkdown: async () => {} }, runText: async () => 'ok' });
        const job = svc.add({ name: '每日新闻', prompt: '汇总今天科技新闻', scheduleObj: normalizeSchedule({ type: 'daily', time: '08:00' }), target: { scope: 'group', targetId: 'g1' } });
        assert.equal(svc.list().length, 1);
        assert.ok(job.nextRunAt > Date.now());
        assert.ok(svc.setPaused(job.id, true));
        assert.equal(svc.get(job.id).paused, true);
        assert.ok(svc.setPaused(job.id, false));
        assert.equal(svc.get(job.id).paused, false);
        assert.equal(svc.remove(job.id), true);
        assert.equal(svc.list().length, 0);
        const reload = new AiJobService({ cfg });
        assert.equal(reload.list().length, 0);
    });

    await test('8. 待办任务板：新增/更新/完成/列表/报告/删除', async () => {
        const todo = await import('./lib/extras/todo/index.js');
        const cfg = todo.resolveSettings({ dir: join(root, 'td') });
        const it = todo.addTodo(cfg, { title: '交周报', due: '2026-12-31 18:00', assignee: '小王', priority: 'high', scope: 'group', targetId: 'g1' });
        assert.equal(it.status, 'open');
        assert.equal(todo.listTodos(cfg, { scope: 'group', targetId: 'g1' }).length, 1);
        const upd = todo.updateTodo(cfg, it.id, { due: '2027-01-02 10:00' });
        assert.equal(new Date(upd.dueAt).getDate(), 2);
        assert.match(upd.dueText, /2027-01-02/);
        assert.match(todo.todoReport(cfg, { scope: 'group', targetId: 'g1' }).text, /交周报/);
        assert.equal(todo.completeTodo(cfg, it.id).status, 'done');
        assert.equal(todo.removeTodo(cfg, it.id), true);
    });

    await test('9. 每日简报：添加、暂停别名、手动组装与删除', async () => {
        const br = await import('./lib/extras/briefing/index.js');
        const cfg = br.resolveSettings({ dir: join(root, 'bf'), todoDir: join(root, 'td2'), includeWeather: false, includeNews: false, includeReminders: false, includeTodos: false, useLlm: false, time: '08:00' });
        const svc = new br.BriefingService({ cfg, deps: { ctx: { get: () => null }, sender: { sendMarkdown: async () => {} } } });
        const item = svc.add({ target: { scope: 'c2c', targetId: 'u1' }, city: '' });
        assert.equal(svc.list().length, 1);
        assert.ok(svc.setPaused(item.id, true));
        assert.equal(svc.list()[0].paused, true);
        const text = await br.composeBriefing({ ctx: { get: () => null }, sender: { sendMarkdown: async () => {} } }, cfg, { ...item, useLlm: false }, 'manual');
        assert.match(text, /每日简报/);
        assert.equal(svc.remove(item.id), true);
    });

    await test('10. 群聊智能纪要：记录消息、收集与兜底生成导出', async () => {
        const gr = await import('./lib/extras/group-report/index.js');
        const cfg = gr.resolveSettings({ dir: join(root, 'gr'), outDir: join(root, 'out') });
        const svc = new gr.GroupReportService({ cfg, ctx: { get: () => null }, logger: { warn: () => {} } });
        svc.record('g1', { senderId: 'u1', senderName: '小王', text: '明天十点开会', at: Date.now() });
        svc.record('g1', { senderId: 'u2', senderName: '小李', text: '收到，主题是周报', at: Date.now() });
        assert.equal(svc.collect('g1', 'today').length, 2);
        const res = await svc.generate({ groupId: 'g1', period: 'today' });
        assert.ok(res.messageCount === 2);
        assert.ok(res.markdown.includes('群聊纪要'));
        assert.ok(readFileSync(res.path, 'utf8').length > 50);
    });

    await test('11. 办公工具箱：生成 docx/xlsx/pptx/md、PDF 合并拆分压缩、图片转换', async () => {
        const office = await import('./lib/extras/office-tools/index.js');
        const cfg = office.resolveSettings({ outDir: join(root, 'out') });
        for (const [args, min] of [[{ format: 'md', title: '周报', content: '本周完成 12 项功能', output_name: 'weekly' }, 10], [{ format: 'xlsx', title: '表', rows: [['A', 'B'], ['1', '2']] }, 1000], [{ format: 'docx', title: '文档', sections: [{ heading: '一', text: '内容' }] }, 1000], [{ format: 'pptx', title: '演示', slides: [{ title: '第一页', bullets: ['要点'] }] }, 1000]]) {
            const file = await office.createOfficeFile(cfg, args);
            assert.ok(statSync(file.path).size >= min, `${args.format} 输出过小`);
        }
        const py = `from pypdf import PdfWriter\nfor i in (1,2):\n    w = PdfWriter()\n    for j in range(2): w.add_blank_page(width=200, height=200)\n    w.write(f"${root}/p{i}.pdf")\n`;
        execFileSync('python3', ['-c', py]);
        const merged = await office.pdfTool(cfg, { action: 'merge', files: [`${root}/p1.pdf`, `${root}/p2.pdf`] });
        assert.equal(merged.pages, 4);
        const split = await office.pdfTool(cfg, { action: 'split', file_path: `${root}/p1.pdf`, pages: '1' });
        assert.equal(split.files.length, 1);
        const comp = await office.pdfTool(cfg, { action: 'compress', file_path: `${root}/p1.pdf` });
        assert.ok(comp.after > 0);
        const imgpy = `from PIL import Image\nImage.new('RGB',(400,300),(200,10,10)).save('${root}/a.png')\nImage.new('RGB',(800,600),(10,200,10)).save('${root}/b.png')`;
        execFileSync('python3', ['-c', imgpy]);
        const imgs = await office.imageConvert(cfg, { file_paths: [`${root}/a.png`, `${root}/b.png`], format: 'webp', max_side: 200, quality: 70 });
        assert.equal(imgs.filter((x) => !x.error).length, 2);
        assert.ok(imgs[1].width <= 200 && imgs[1].height <= 200);
    });

    await test('12. 用量统计：去重记录、按日汇总、估算费用与预算告警', async () => {
        const usage = await import('./lib/extras/usage/index.js');
        const cfg = usage.resolveSettings({ dir: join(root, 'us'), dailyBudget: 0.001, alertTarget: 'c2c:u1' });
        const tracker = new usage.UsageTracker({ cfg });
        const session = { header: { id: 's1', model: 'deepseek-chat' } };
        const ev = { type: 'assistant/message', seq: 1, usage: { input: 1000, output: 500, cacheRead: 100 } };
        tracker.recordEvent(session, ev);
        tracker.recordEvent(session, ev);
        const sum = tracker.summarize('today');
        assert.equal(sum.total.requests, 1);
        assert.equal(sum.total.input, 1000);
        assert.equal(sum.total.output, 500);
        assert.ok(sum.cost > 0);
        assert.ok(sum.text.includes('用量与费用估算'));
        const store = tracker.load();
        assert.equal(Object.values(store.days).length, 1);
    });

    await test('13. 翻译与双语：每会话开关与入站增强', async () => {
        const tr = await import('./lib/extras/translate/index.js');
        const cfg = tr.resolveSettings({ dir: join(root, 'tr'), enabled: true, mode: 'bilingual', targetLang: 'zh-CN', autoInbound: true });
        const svc = new tr.TranslateService({ cfg, ctx: { get: () => null }, logger: { warn: () => {} } });
        const target = { scope: 'group', targetId: 'g1' };
        const eff = svc.setChat(target, { enabled: true, mode: 'bilingual', targetLang: 'zh-CN' });
        assert.equal(eff.mode, 'bilingual');
        const aug = await svc.augmentInbound('Hello everyone, the meeting starts at ten.', target);
        assert.ok(aug.append.includes('双语回复要求'));
        assert.equal(tr.__testing.looksLikeTarget('今天天气很好', 'zh-CN'), true);
        assert.equal(tr.__testing.looksLikeTarget('Hello everyone', 'zh-CN'), false);
        assert.equal(svc.effective({ scope: 'c2c', targetId: 'u2' }).enabled, true);
    });

    await test('14. 语音对话模式：默认值、范围钳制与状态工具', async () => {
        const vd = await import('./lib/extras/voice-dialog/index.js');
        const cfg = vd.resolveSettings({ enabled: true, maxChars: 9999, replyTimeoutMs: 1 });
        assert.equal(cfg.maxChars, 600);
        assert.equal(cfg.replyTimeoutMs, 10000);
        const { ctx, tools } = mockCtx();
        await vd.apply(ctx, cfg);
        assert.equal(tools.length, 1);
        assert.equal(tools[0].name, 'voice_dialog_status');
        const out = await execTool(tools, 'voice_dialog_status');
        assert.match(out, /语音对话模式/);
        assert.match(out, /已开启/);
    });

    await test('15. 音视频转写摘要：中文分句章节与缺文件错误', async () => {
        const mi = await import('./lib/extras/media-insight/index.js');
        const chapters = mi.__testing.splitIntoChapters('第一句话。第二句话。第三句话。第四句话。', 60, 2);
        assert.equal(chapters.length, 2);
        assert.equal(chapters[0].time, '00:00');
        const cfg = mi.resolveSettings({ outDir: join(root, 'media') });
        await assert.rejects(() => mi.transcribeMedia(cfg, { file_path: join(root, 'missing.mp3') }), /不存在|找不到/);
    });

    await test('16. 表情包工坊：默认值与缺图参数可读报错', async () => {
        const sw = await import('./lib/extras/sticker-workshop/index.js');
        const cfg = sw.resolveSettings({ defaultToGif: true, autoSave: true });
        assert.equal(cfg.defaultToGif, true);
        assert.equal(cfg.autoSave, true);
        await assert.rejects(() => sw.makeSticker(cfg, {}), /prompt|图片|描述/);
    });

    await test('17. 12 个模块经 core 注册，40 个新工具全部可用', async () => {
        const mod = await import('./lib/extras/core.js');
        const { ctx, tools } = mockCtx({ llm: { stream: async function* () {} }, attachments: { saveImage: async () => ({}) } });
        const logger = { info: () => {}, warn: () => {} };
        const res = await mod.registerExtras(ctx, { appId: 'test0180', cwd: root, provider: 'p', model: 'm', extras: { enabled: true } }, logger, { manager: { sessions: new Map() }, sender: { sendMarkdown: async () => {} } });
        assert.ok(res);
        const names = new Set(tools.map((t) => t.name));
        const expected = ['knowledge_add', 'knowledge_search', 'knowledge_list', 'knowledge_remove', 'knowledge_stats',
            'web_read', 'read_later_add', 'read_later_list', 'read_later_read', 'read_later_remove',
            'ai_job_add', 'ai_job_list', 'ai_job_remove', 'ai_job_pause', 'ai_job_run',
            'todo_add', 'todo_list', 'todo_done', 'todo_update', 'todo_remove', 'todo_report',
            'briefing_add', 'briefing_list', 'briefing_remove', 'briefing_pause', 'briefing_send_now',
            'group_minutes', 'group_minutes_history', 'sticker_make', 'voice_dialog_status',
            'media_transcribe', 'media_summarize', 'office_create', 'pdf_tool', 'image_convert',
            'translate_text', 'translate_mode', 'translate_status', 'usage_summary', 'usage_reset_today'];
        for (const n of expected) assert.ok(names.has(n), `core 未注册 ${n}`);
        // 每个新工具都应是 JSON Schema 参数 + output.render
        for (const t of tools.filter((x) => expected.includes(x.name))) {
            assert.equal(t.parameters.type, 'object', `${t.name} parameters`);
            assert.equal(typeof t.output?.render, 'function', `${t.name} output.render`);
        }
    });

    await test('18. 后端 RPC 协议与任务面板支持 AI 任务/简报/用量', async () => {
        const proto = await import('./lib/shared/rpc-protocol.js');
        assert.equal(proto.USAGE_RPC_ENDPOINT, 'dsh-qqbot/usage');
        assert.equal(proto.USAGE_METHODS.summary, 'usage.summary');
        const idx = readFileSync(new URL('./lib/index.js', import.meta.url), 'utf8');
        assert.ok(idx.includes("kind === 'aijob'") && idx.includes("kind === 'briefing'"));
        assert.ok(idx.includes("USAGE_RPC_ENDPOINT") && idx.includes("usage.summary"));
        const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
        assert.ok(client.includes('data?.aiJobs') && client.includes('data?.briefings'));
        assert.ok(client.includes('theme("search", "搜索与阅读"'));
        assert.ok(client.includes('theme("usage", "翻译与用量"'));
        assert.ok(client.includes('theme("voice", "语音与对话"'));
        const cfgJs = readFileSync(new URL('./lib/config.js', import.meta.url), 'utf8');
        for (const k of ['knowledge', 'webread', 'aiJobs', 'todo', 'briefing', 'groupReport', 'stickerWorkshop', 'voiceDialog', 'mediaInsight', 'officeTools', 'translate', 'usage']) {
            assert.ok(cfgJs.includes(k), `lib/config.js 未说明 ${k}`);
        }
    });
} finally {
    await tick();
    rmSync(root, { recursive: true, force: true });
}

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
    for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
    process.exit(1);
}
