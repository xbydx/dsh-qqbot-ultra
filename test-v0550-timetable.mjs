// v0.55.0 测试：课程表多方案网格（自定义上课日/节数/时间点 + 多方案导入导出 + 机器人课表工具 + 提醒/每日课表联动）
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'qqbot-v0550-'));
process.env.QQBOT_DATA_DIR = join(root, 'data');
let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
  catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.stack ?? err}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pro = await import('./lib/extras/pro/index.js');
const tt = await import('./lib/extras/pro/timetable.js');
const time = await import('./lib/extras/pro/time.js');

function mockCtx() {
  const tools = [];
  const ctx = {
    logger: { info: () => {}, warn: () => {}, error: () => {} },
    get: (name) => name === 'tools' ? { register: (def) => { tools.push(def); return () => {}; } } : undefined,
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

console.log('\n== v0.55.0 课程表多方案测试 ==');

await test('1. 版本 0.57.0 三处一致 + 新增文件/UI 标记齐全 + 无外部 CDN/危险 HTML', async () => {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, '0.57.0');
  const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
  assert.equal(PLUGIN_VERSION, '0.57.0');
  const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  assert.ok(client.includes('const PLUGIN_VERSION = "0.57.0";'));
  assert.ok(client.includes('function TtTimeInput'), '缺少课表时间输入组件 TtTimeInput');
  assert.ok(!client.includes('type: "time"'), '不应使用原生 time 控件（12 小时制下会被截断）');
  for (const marker of ['function TimetableSchemesEditor', 'const TIMETABLE_UI_CSS', '"data-timetable-editor": "true"', '"data-tt-scheme-select": "true"', '"data-tt-period-count": "true"', '"data-tt-cell": key', '"data-tt-import-input": "true"', 'ttNormalizeTimetables', 'dsh-qqbot-ultra.timetables']) {
    // 客户端只需关键 UI 标记；ttNormalizeTimetables 属后端，单独校验后端文件
    if (marker === 'ttNormalizeTimetables' || marker === 'dsh-qqbot-ultra.timetables') continue;
    assert.ok(client.includes(marker), `client.js 缺少 ${marker}`);
  }
  assert.ok(client.includes('TimetableSchemesEditor'), '设置页未挂载 TimetableSchemesEditor');
  assert.ok(client.includes('patchProCalendar'), '缺少课表局部更新辅助');
  // 样式块无外链、组件不使用 dangerouslySetInnerHTML
  const cssStart = client.indexOf('const TIMETABLE_UI_CSS = `');
  const cssEnd = client.indexOf('`;', cssStart);
  const css = client.slice(cssStart, cssEnd);
  assert.ok(!/https?:\/\//.test(css), '课表样式不应包含外链');
  assert.ok(!/@import|url\(/.test(css), '课表样式不应引用外部资源');
  const compStart = client.indexOf('function TimetableSchemesEditor(props)');
  const compEnd = client.indexOf('/** v0.47.0：Material 3 Expressive', compStart);
  const comp = client.slice(compStart, compEnd);
  assert.ok(!comp.includes('dangerouslySetInnerHTML'), '课表组件禁止 dangerouslySetInnerHTML');
  assert.ok(!/https?:\/\//.test(comp), '课表组件不应联网');
  // 默认配置包含多方案字段
  assert.ok(client.includes('timetables: [], activeSchemeId: ""'), 'DEFAULT_EXTRAS.pro.calendar 缺少多方案默认值');
  // 后端文件与 Schema 描述
  const ttSrc = readFileSync(new URL('./lib/extras/pro/timetable.js', import.meta.url), 'utf8');
  assert.ok(ttSrc.includes('export function ttNormalizeTimetables'));
  const cfg = readFileSync(new URL('./lib/config.js', import.meta.url), 'utf8');
  assert.ok(cfg.includes('timetables:[{id,name,weekDays,periods,grid,updatedAt}],activeSchemeId'));
  // 回归基线：旧版标记仍在
  for (const marker of ['// v0.38.0 实用增强与安卓远程控制', 'const proTheme = theme("pro"', '课表 / 日历提醒']) assert.ok(client.includes(marker), `回归标记丢失: ${marker}`);
});

await test('2. 默认时间点 / 追加节次 纯函数', async () => {
  const p4 = tt.ttDefaultPeriods(4);
  assert.deepEqual(p4, [
    { start: '08:00', end: '08:45' },
    { start: '08:55', end: '09:40' },
    { start: '09:50', end: '10:35' },
    { start: '10:45', end: '11:30' }
  ]);
  assert.equal(tt.ttDefaultPeriods(0).length, 1);
  assert.equal(tt.ttDefaultPeriods(99).length, 16);
  const custom = tt.ttDefaultPeriods(2, { start: '13:30', classMin: 40, breakMin: 15 });
  assert.deepEqual(custom, [{ start: '13:30', end: '14:10' }, { start: '14:25', end: '15:05' }]);
  // 追加：沿用最后一节时长 45 分钟、课间 10 分钟
  const p5 = tt.ttAppendPeriod(p4);
  assert.equal(p5.length, 5);
  assert.deepEqual(p5[4], { start: '11:40', end: '12:25' });
  // 23:59 上限不越界
  const late = tt.ttDefaultPeriods(3, { start: '23:30', classMin: 40, breakMin: 10 });
  assert.ok(late.every((p) => time.parseHHMM(p.end, '') !== ''), '时间需保持合法 HH:MM');
});

await test('3. 方案归一化：自定义上课日/节数/时间点/格子，限额与容错', async () => {
  const raw = {
    id: 'XiaoMing_TT',
    name: '  小明 课表  ',
    weekDays: ['1', 3, 5, 9, 0, 5],
    periods: ['08:00-08:40', { start: '8:50', end: '9:30' }, { start: '10:00' }],
    grid: {
      '1': { '0': '语文', '2': { title: '数学', location: '302', teacher: '王老师', note: '带尺子' } },
      '2': { '0': { subject: '不应保留（周二不在上课日）' } },
      '3': { '1': { subject: '' }, '5': { subject: '超出节数' } },
      周五: { '1': { subject: '英语' } }
    }
  };
  const s = tt.ttNormalizeScheme(raw);
  assert.equal(s.name, '小明 课表');
  assert.equal(s.id, 'xiaoming_tt'); // 非法字符被清洗并小写
  assert.deepEqual(s.weekDays, [1, 3, 5]);
  assert.equal(s.periods.length, 3);
  assert.deepEqual(s.periods[0], { start: '08:00', end: '08:40' });
  assert.deepEqual(s.periods[1], { start: '08:50', end: '09:30' });
  assert.deepEqual(s.periods[2], { start: '10:00', end: '10:45' }); // 缺结束时间按 45 分钟补齐
  assert.equal(s.grid['1']['0'].subject, '语文');
  assert.deepEqual(s.grid['1']['2'], { subject: '数学', room: '302', teacher: '王老师', note: '带尺子' });
  assert.equal(s.grid['2'], undefined);
  assert.equal(s.grid['3'], undefined);
  assert.equal(s.grid['5']['1'].subject, '英语');
  // 1 起始的 periodIndexBase 兼容
  const s1 = tt.ttNormalizeScheme({ name: '一基索引', periods: [{ start: '08:00', end: '08:45' }, { start: '08:55', end: '09:40' }], grid: { '1': { '1': '第一节', '2': '第二节', '3': '越界' } }, periodIndexBase: 1 });
  assert.equal(s1.grid['1']['0'].subject, '第一节');
  assert.equal(s1.grid['1']['1'].subject, '第二节');
  assert.equal(s1.grid['1']['2'], undefined);
  // 上限：节数截断 16、名称截断 30、方案最多 12 且 id 唯一
  const many = tt.ttNormalizeScheme({ name: 'x'.repeat(80), periods: tt.ttDefaultPeriods(16), weekDays: [1] });
  assert.equal(many.name.length, 30);
  const tooMany = tt.ttNormalizeScheme({ name: '超多节', periods: tt.ttDefaultPeriods(16).concat([{ start: '20:00', end: '20:45' }]) });
  assert.equal(tooMany.periods.length, 16);
  const list = [];
  for (let i = 0; i < 15; i += 1) list.push({ name: `方案${i}`, weekDays: [1, 2], periods: tt.ttDefaultPeriods(2) });
  const norm = tt.ttNormalizeTimetables(list);
  assert.equal(norm.length, 12);
  assert.equal(new Set(norm.map((s) => s.id)).size, 12);
  // 空输入回退默认值
  const dflt = tt.ttNormalizeScheme({});
  assert.deepEqual(dflt.weekDays, [1, 2, 3, 4, 5]);
  assert.equal(dflt.periods.length, 8);
  assert.equal(dflt.name, '未命名课表');
  // 当前方案解析回退
  assert.equal(tt.ttResolveActive(norm, '不存在').id, norm[0].id);
  assert.equal(tt.ttResolveActive(norm, norm[3].id).id, norm[3].id);
  assert.equal(tt.ttResolveActive([], 'x'), null);
});

await test('4. 事件生成 / 导入导出 / 合并去重', async () => {
  const scheme = tt.ttNormalizeScheme({
    id: 'jia', name: '姐姐课表', weekDays: [1, 3], periods: tt.ttDefaultPeriods(3),
    grid: { '1': { '0': { subject: '钢琴', room: '琴房', teacher: '李老师' }, '2': { subject: '画画' } }, '3': { '1': { subject: '舞蹈' } } }
  });
  const events = tt.ttSchemeEvents(scheme);
  assert.equal(events.length, 3);
  const piano = events.find((e) => e.id === 'tt:jia:1:0');
  assert.ok(piano);
  assert.equal(piano.title, '钢琴');
  assert.equal(piano.start, '08:00');
  assert.equal(piano.end, '08:45');
  assert.equal(piano.location, '琴房');
  assert.equal(piano.teacher, '李老师');
  assert.equal(piano.periodIndex, 1);
  assert.equal(piano.kind, 'timetable');
  assert.equal(events.find((e) => e.id === 'tt:jia:3:1').periodIndex, 2);

  const bundle = tt.ttTimetableToBundle([scheme], 'jia');
  assert.equal(bundle.format, 'dsh-qqbot-ultra.timetables');
  assert.equal(bundle.version, 1);
  assert.equal(bundle.activeSchemeId, 'jia');
  assert.equal(bundle.timetables.length, 1);

  // 解析：bundle / JSON 字符串 / 数组 / 单方案包 / 裸方案
  const pBundle = tt.ttParseImport(JSON.stringify(bundle));
  assert.equal(pBundle.timetables.length, 1);
  assert.equal(pBundle.timetables[0].grid['1']['0'].subject, '钢琴');
  assert.equal(pBundle.activeSchemeId, 'jia');
  assert.equal(tt.ttParseImport([{ name: 'A', weekDays: [2], periods: tt.ttDefaultPeriods(1) }]).timetables.length, 1);
  assert.equal(tt.ttParseImport({ timetable: { name: 'B', weekDays: [2], periods: tt.ttDefaultPeriods(1) } }).timetables.length, 1);
  assert.equal(tt.ttParseImport({ name: 'C', weekDays: [4], periods: [{ start: '09:00', end: '09:45' }] }).timetables.length, 1);
  assert.equal(tt.ttParseImport({ schemes: [{ name: 'D', weekDays: [1], periods: tt.ttDefaultPeriods(1) }, { name: 'E', weekDays: [1], periods: tt.ttDefaultPeriods(1) }] }).timetables.length, 2);
  assert.throws(() => tt.ttParseImport('not json'), /JSON/);
  assert.throws(() => tt.ttParseImport('{}'), /没有找到/);
  assert.throws(() => tt.ttParseImport({ foo: 1 }), /没有找到/);

  // 合并：id/名称冲突自动改名，超上限截断
  const existing = [tt.ttNormalizeScheme({ id: 'jia', name: '姐姐课表', weekDays: [1], periods: tt.ttDefaultPeriods(1) })];
  const merged = tt.ttMergeImported(existing, [
    { id: 'jia', name: '姐姐课表', weekDays: [2], periods: tt.ttDefaultPeriods(1), grid: { '2': { '0': '奥数' } } },
    { id: 'newone', name: '新方案', weekDays: [3], periods: tt.ttDefaultPeriods(1) }
  ]);
  assert.equal(merged.timetables.length, 3);
  assert.equal(merged.added, 2);
  assert.equal(merged.renamed.length, 1);
  assert.equal(merged.renamed[0].from, '姐姐课表');
  assert.equal(merged.renamed[0].to, '姐姐课表 2');
  assert.notEqual(merged.timetables[1].id, 'jia');
  assert.equal(merged.timetables[1].grid['2']['0'].subject, '奥数');
  assert.equal(merged.timetables[2].name, '新方案');
  // 超上限：现有 12 个再导入 → 全部跳过
  const full = [];
  for (let i = 0; i < 12; i += 1) full.push(tt.ttNormalizeScheme({ id: `s${i}`, name: `方案${i}`, weekDays: [1], periods: tt.ttDefaultPeriods(1) }));
  const capped = tt.ttMergeImported(full, [{ id: 'zz', name: '导入', weekDays: [1], periods: tt.ttDefaultPeriods(1) }]);
  assert.equal(capped.added, 0);
  assert.equal(capped.skipped, 1);
  assert.equal(capped.timetables.length, 12);
});

await test('5. resolveSettings 归一化 + 配置白名单校验放行多方案字段', async () => {
  const cfg = pro.resolveSettings({
    calendar: {
      enabled: true, items: '', briefTime: '7:05', remindMinutes: 999,
      activeSchemeId: 'nope',
      timetables: [
        { id: 'a', name: 'A', weekDays: [1, 3, 5], periods: tt.ttDefaultPeriods(4), grid: { '1': { '0': '语文' } } },
        { name: 'B', weekDays: [2], periods: tt.ttDefaultPeriods(2) }
      ]
    }
  });
  assert.equal(cfg.calendar.briefTime, '07:05');
  assert.equal(cfg.calendar.remindMinutes, 240);
  assert.equal(cfg.calendar.timetables.length, 2);
  assert.equal(cfg.calendar.timetables[0].periods.length, 4);
  assert.equal(cfg.calendar.timetables[1].periods.length, 2);
  assert.equal(cfg.calendar.activeSchemeId, cfg.calendar.timetables[0].id); // 失效 id 回退第一个
  // 未配置时默认空数组
  const dflt = pro.resolveSettings({});
  assert.deepEqual(dflt.calendar.timetables, []);
  assert.equal(dflt.calendar.activeSchemeId, '');

  const { validateEditableConfigPatch } = await import('./lib/runtime/config-routes.js');
  const out = validateEditableConfigPatch({ extras: { pro: { calendar: { enabled: true, items: '', timetables: cfg.calendar.timetables, activeSchemeId: cfg.calendar.activeSchemeId } } } });
  assert.equal(out.extras.pro.calendar.timetables.length, 2);
  assert.equal(out.extras.pro.calendar.activeSchemeId, cfg.calendar.activeSchemeId);
  assert.equal(out.extras.pro.calendar.timetables[0].periods.length, 4);
  // 非法类型 / 超上限应被拒绝
  assert.throws(() => validateEditableConfigPatch({ extras: { pro: { calendar: { timetables: 'oops' } } } }), /必须是数组/);
  assert.throws(() => validateEditableConfigPatch({ extras: { pro: { calendar: { timetables: [1, 2] } } } }), /必须是对象/);
  assert.throws(() => validateEditableConfigPatch({ extras: { pro: { calendar: { timetables: new Array(13).fill({ name: 'x', weekDays: [1], periods: [] }) } } } }), /最多 12 个/);
  assert.throws(() => validateEditableConfigPatch({ extras: { pro: { calendar: { timetables: [{ name: 'x', periods: new Array(40).fill(null) }] } } } }), /过多/);
  assert.throws(() => validateEditableConfigPatch({ extras: { pro: { calendar: { timetables: [{ name: 'x', weekDays: '周一' }] } } } }), /weekDays 必须是数组/);
});

async function buildHandle(calendarOverride, extraRoot) {
  const { ctx, tools } = mockCtx();
  const sent = [];
  const workspace = join(root, 'workspace-' + Math.random().toString(36).slice(2, 6)); mkdirSync(workspace, { recursive: true });
  const botDataDir = join(root, 'bots', 'test'); mkdirSync(botDataDir, { recursive: true });
  const downloads = join(workspace, 'downloads'); mkdirSync(downloads, { recursive: true });
  const exportsDir = join(root, 'exports'); mkdirSync(exportsDir, { recursive: true });
  const usageDir = join(root, 'usage'); mkdirSync(usageDir, { recursive: true });
  const records = { adminAgent: { turnMeta: { senderId: 'admin', senderName: '管理员' }, replyTarget: { scope: 'group', targetId: 'g1' } } };
  const deps = {
    manager: { findByAgent: (a) => records[a?.id] },
    resolveTarget: (a) => records[a?.id]?.replyTarget,
    permissions: { roleOf: (id) => id === 'admin' ? 'admin' : 'guest' },
    sender: { sendMarkdown: async (target, text) => { sent.push({ target, text }); } }
  };
  const handle = pro.apply(ctx, {
    enabled: true, tickSeconds: 3600, dir: join(root, 'pro-data-' + Math.random().toString(36).slice(2, 6)), botDataDir, workspace, downloads, exportsDir, usageDir,
    appId: 'test-bot', extras: { usage: { inputPricePerM: 2, outputPricePerM: 8, dailyBudget: 0, monthlyBudget: 0, currency: 'CNY' } },
    calendar: Object.assign({ enabled: true, items: '', briefTime: '07:00', remindMinutes: 10, target: 'group:g1' }, calendarOverride),
    study: { enabled: false, reviewTime: '20:00', remind: false, target: '', words: '', poems: '' },
    quiet: { enabled: false, start: '23:00', end: '07:00', blockInbound: true, allowAdmin: true },
    storage: { enabled: true, autoClean: false, retainDays: 30, intervalHours: 24 },
    bookmarks: { enabled: true },
    collect: { enabled: true, members: '', remindHours: 24, target: '' },
    modelGuard: { enabled: false, primary: '', fallbacks: '', cooldownMinutes: 5, timeoutMs: 45000 },
    budget: { enabled: false, dailyLimit: 0, monthlyLimit: 0, pauseOnExceed: true, alertTarget: '' },
    habit: { enabled: false, keywords: '打卡', remindTime: '21:00', target: '' },
    remote: { enabled: false, host: '127.0.0.1', port: 0, allowShell: false, allowWrite: false, token: '' },
    ...(extraRoot || {})
  }, deps);
  return { handle, tools, sent };
}

const SCHEME_A = {
  id: 'xiaoming', name: '小明课表', weekDays: [1, 3, 5],
  periods: tt.ttDefaultPeriods(4),
  grid: {
    '1': { '0': { subject: '语文', room: '302', teacher: '王老师' }, '2': { subject: '体育', room: '操场' } },
    '3': { '1': { subject: '数学', room: '302', teacher: '李老师' } },
    '5': { '3': { subject: '美术', room: '画室', teacher: '陈老师', note: '带水彩笔' } }
  }
};
const SCHEME_B = {
  id: 'jiejie', name: '姐姐课表', weekDays: [2, 4],
  periods: tt.ttDefaultPeriods(6, { start: '13:30' }),
  grid: { '2': { '0': { subject: '钢琴', room: '琴房', teacher: '张老师' } }, '4': { '5': { subject: '英语', room: '201' } } }
};
const CAL = {
  items: '周一 07:30-08:00 早读 @教室',
  briefTime: '07:00', remindMinutes: 10, target: 'group:g1',
  timetables: [SCHEME_A, SCHEME_B], activeSchemeId: 'xiaoming'
};

await test('6. 课后工具：timetable_schemes / timetable_day / timetable_week / timetable_current', async () => {
  const { handle, tools } = await buildHandle(CAL);
  try {
    // schemes
    const schemesTxt = await execTool(tools, 'timetable_schemes', {});
    assert.ok(schemesTxt.includes('共 2 个'));
    assert.ok(schemesTxt.includes('小明课表（id: xiaoming）'));
    assert.ok(schemesTxt.includes('周一、周三、周五｜每天 4 节｜已排 4 格｜★ 当前使用'));
    assert.ok(schemesTxt.includes('姐姐课表（id: jiejie）｜周二、周四｜每天 6 节｜已排 2 格'));
    assert.ok(!schemesTxt.includes('姐姐课表（id: jiejie）｜周二、周四｜每天 6 节｜已排 2 格｜★'));

    // day: by weekday (default scheme)
    const mon = await execTool(tools, 'timetable_day', { weekday: 1 });
    assert.ok(mon.includes('【周一 · 小明课表】'));
    assert.ok(mon.includes('· 第1节 08:00-08:45 语文 @302（王老师）'));
    assert.ok(mon.includes('· 第3节 09:50-10:35 体育 @操场'));
    assert.ok(!mon.includes('数学'));
    // day: by date (2027-01-06 is Wednesday)
    const wed = await execTool(tools, 'timetable_day', { date: '2027-01-06' });
    assert.ok(wed.includes('【1月6日 周三 · 小明课表】'));
    assert.ok(wed.includes('第2节 08:55-09:40 数学 @302（李老师）'));
    // day: non-class day
    const tue = await execTool(tools, 'timetable_day', { weekday: 2 });
    assert.ok(tue.includes('这一天不是「小明课表」的上课日'));
    assert.ok(tue.includes('周一、周三、周五'));
    // day: other scheme by name
    const sis = await execTool(tools, 'timetable_day', { scheme: '姐姐课表', weekday: 2 });
    assert.ok(sis.includes('【周二 · 姐姐课表】'));
    assert.ok(sis.includes('第1节 13:30-14:15 钢琴 @琴房（张老师）'));
    // day: unknown scheme error
    await assert.rejects(() => execTool(tools, 'timetable_day', { scheme: '不存在' }), /没有找到课程表方案/);
    // day: bad date
    await assert.rejects(() => execTool(tools, 'timetable_day', { date: '2027/13/40x' }), /日期格式无法识别/);
    // day: tomorrow keyword works
    const tmr = await execTool(tools, 'timetable_day', { date: 'tomorrow' });
    assert.ok(tmr.includes('小明课表'), 'tomorrow 关键字应能解析');

    // week
    const weekTxt = await execTool(tools, 'timetable_week', {});
    assert.ok(weekTxt.includes('【小明课表 · 每周课表】上课日：周一、周三、周五｜每天 4 节（08:00 起）'));
    assert.ok(weekTxt.includes('周一：\n· 第1节 08:00-08:45 语文 @302（王老师）'));
    assert.ok(weekTxt.includes('周三：'));
    assert.ok(weekTxt.includes('周五：\n· 第4节 10:45-11:30 美术 @画室（陈老师）'));
    const weekSis = await execTool(tools, 'timetable_week', { scheme: 'jiejie' });
    assert.ok(weekSis.includes('【姐姐课表 · 每周课表】上课日：周二、周四｜每天 6 节（13:30 起）'));
    assert.ok(weekSis.includes('周四：\n· 第6节 18:05-18:50 英语 @201'));

    // current: during class (Mon 2027-01-04 08:10 → 第1节剩余 35 分钟, 下一节 体育 09:50)
    const cur = await execTool(tools, 'timetable_current', { date: '2027-01-04', time: '08:10' });
    assert.ok(cur.includes('【小明课表 · 08:10 周一】'));
    assert.ok(cur.includes('· 正在上课：第1节 08:00-08:45 语文 @302（王老师）（还有 35 分钟下课）'));
    assert.ok(cur.includes('· 下一节：第3节 09:50-10:35 体育 @操场（100 分钟后开始）'));
    // current: before class
    const before = await execTool(tools, 'timetable_current', { date: '2027-01-04', time: '07:00' });
    assert.ok(before.includes('· 现在没有正在上的课'));
    assert.ok(before.includes('· 下一节：第1节 08:00-08:45 语文 @302（王老师）（60 分钟后开始）'));
    // current: after all classes on Monday → next is Wednesday 数学
    const after = await execTool(tools, 'timetable_current', { date: '2027-01-04', time: '20:00' });
    assert.ok(after.includes('· 现在没有正在上的课'));
    assert.ok(after.includes('· 下一节：1月6日 周三 第2节 08:55-09:40 数学 @302（李老师）'));
    // current: bad time
    await assert.rejects(() => execTool(tools, 'timetable_current', { time: '25:99' }), /time 格式应为 HH:MM/);
    // calendar_list includes structured timetable events (next 14 days)
    const listTxt = await execTool(tools, 'calendar_list', { days: 14 });
    assert.ok(listTxt.includes('语文 @302（王老师）'));
    assert.ok(!listTxt.includes('钢琴'), '默认只纳入当前使用方案，不混入其他方案课程');
    assert.ok(listTxt.includes('早读 @教室'));
    // calendar_today returns non-empty text
    const todayTxt = await execTool(tools, 'calendar_today', {});
    assert.ok(typeof todayTxt === 'string' && todayTxt.length > 0);
    // calendar_today with scheme preview works for any scheme
    const todaySis = await execTool(tools, 'calendar_today', { scheme: '姐姐课表' });
    assert.ok(todaySis.includes('今天没有日程安排') || todaySis.includes('姐姐课表'));
    // pro_help 列出新增课表工具
    const overview = await execTool(tools, 'pro_help', {});
    for (const n of ['timetable_schemes', 'timetable_day', 'timetable_week', 'timetable_current']) assert.ok(overview.includes(n), `pro_help 缺少 ${n}`);
  } finally { handle.dispose(); }
});

await test('7. 课前提醒 + 每日课表自动纳入当前方案（tickOnce 模拟时间）', async () => {
  const { handle, tools, sent } = await buildHandle(CAL);
  try {
    // 2027-01-04 是周一；07:00 每日课表
    await handle.tickOnce(new Date(2027, 0, 4, 7, 0));
    await sleep(30);
    const brief = sent.find((s) => s.text.includes('今日日程'));
    assert.ok(brief, '07:00 未发送每日课表');
    assert.ok(brief.text.includes('【今日日程 1月4日 周一 · 小明课表】'));
    assert.ok(brief.text.includes('· 07:30-08:00 早读 @教室'));
    assert.ok(brief.text.includes('· 第1节 08:00-08:45 语文 @302（王老师）'));
    assert.ok(brief.text.includes('· 第3节 09:50-10:35 体育 @操场'));
    assert.ok(!brief.text.includes('钢琴'), '每日课表不应包含其他方案课程');
    // 07:50 课前 10 分钟提醒（语文 08:00）
    await handle.tickOnce(new Date(2027, 0, 4, 7, 50));
    await sleep(30);
    const reminder = sent.find((s) => s.text.includes('上课提醒'));
    assert.ok(reminder, '07:50 未发送上课提醒');
    assert.ok(reminder.text.includes('⏰ 上课提醒：10 分钟后上课'));
    assert.ok(reminder.text.includes('第1节 08:00-08:45 语文 @302（王老师）'));
    // 第二次同一分钟不重复发送（marker 去重）
    const countBefore = sent.length;
    await handle.tickOnce(new Date(2027, 0, 4, 7, 50));
    await sleep(30);
    assert.equal(sent.length, countBefore, '同一提醒不应重复发送');
    // 09:40 体育课前提醒（09:50 开始）
    await handle.tickOnce(new Date(2027, 0, 4, 9, 40));
    await sleep(30);
    const pe = sent.filter((s) => s.text.includes('上课提醒')).find((s) => s.text.includes('体育'));
    assert.ok(pe && pe.text.includes('⏰ 上课提醒：10 分钟后上课'), '体育课前提醒未发送');
    // 周二（2027-01-05 07:00）：小明课表当天无课 → 不发送每日课表
    const beforeTue = sent.length;
    await handle.tickOnce(new Date(2027, 0, 5, 7, 0));
    await sleep(30);
    assert.equal(sent.length, beforeTue, '无课日不应发送每日课表');
  } finally { handle.dispose(); }

  // 切换当前方案为姐姐课表：周二 13:20 提醒钢琴课
  const h2 = await buildHandle({ ...CAL, activeSchemeId: 'jiejie', remindMinutes: 10 });
  try {
    await h2.handle.tickOnce(new Date(2027, 0, 5, 13, 20));
    await sleep(30);
    const r = h2.sent.find((s) => s.text.includes('上课提醒'));
    assert.ok(r, '姐姐课表周二 13:20 未发送钢琴课提醒');
    assert.ok(r.text.includes('第1节 13:30-14:15 钢琴 @琴房（张老师）'));
    // 周二 07:00 每日课表 = 姐姐课表（有课）
    await h2.handle.tickOnce(new Date(2027, 0, 5, 7, 0));
    await sleep(30);
    const b = h2.sent.find((s) => s.text.includes('今日日程'));
    assert.ok(b && b.text.includes('【今日日程 1月5日 周二 · 姐姐课表】'));
    assert.ok(b.text.includes('钢琴 @琴房（张老师）'));
  } finally { h2.handle.dispose(); }
});

await test('8. 无方案 / 未启用 / 旧版配置兼容', async () => {
  // 只有旧版 items 的传统配置（无 timetables 字段）
  const { handle, tools } = await buildHandle({ items: '周一 08:00-09:30 语文 @教室', timetables: undefined, activeSchemeId: undefined });
  try {
    const schemesTxt = await execTool(tools, 'timetable_schemes', {});
    assert.ok(schemesTxt.includes('还没有课程表方案'));
    await assert.rejects(() => execTool(tools, 'timetable_day', { weekday: 1 }), /还没有课程表方案/);
    const listTxt = await execTool(tools, 'calendar_list', { days: 14 });
    assert.ok(listTxt.includes('08:00-09:30 语文 @教室'));
    const todayTxt = await execTool(tools, 'calendar_today', {});
    assert.ok(typeof todayTxt === 'string' && todayTxt.length > 0);
  } finally { handle.dispose(); }

  // calendar.enabled = false → 课表工具报未启用
  const h2 = await buildHandle({ ...CAL, enabled: false });
  try {
    await assert.rejects(() => execTool(h2.tools, 'timetable_schemes', {}), /课表\/日历提醒未启用/);
    await assert.rejects(() => execTool(h2.tools, 'timetable_day', { weekday: 1 }), /课表\/日历提醒未启用/);
    await assert.rejects(() => execTool(h2.tools, 'calendar_today', {}), /课表\/日历提醒未启用/);
  } finally { h2.handle.dispose(); }
});

console.log(`\n== 结果：${passed} 通过，${failures.length} 失败 ==`);
for (const f of failures) console.log(`FAILED: ${f.name}\n${f.err?.stack ?? f.err}`);
process.exit(failures.length ? 1 : 0);
