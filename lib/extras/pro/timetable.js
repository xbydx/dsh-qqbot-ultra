/**
 * pro/timetable — v0.55.0 多方案课程表（结构化网格：自定义每周上课日、每天节数、每节时间点、每格课程）
 * 纯函数，无宿主依赖，便于单测与前端对齐。
 *
 * 数据结构：
 *   scheme = {
 *     id: 'tt-xxxx',
 *     name: '小明课表',
 *     weekDays: [1,2,3,4,5],          // 周一=1 … 周日=7，升序去重
 *     periods: [{ start: '08:00', end: '08:45' }, ...],  // 长度 = 每天节数（1~16）
 *     grid: { '1': { '0': { subject: '语文', room: '302', teacher: '王老师' } } },  // 周几 -> 节次下标(0 起) -> 格子
 *     updatedAt: 1700000000000
 *   }
 */
import { pad2, parseHHMM, minutesOf, defaultEnd, parseWeekday } from './time.js';

export const TT_MAX_SCHEMES = 12;
export const TT_MAX_PERIODS = 16;
export const TT_DEFAULT_PERIOD_COUNT = 8;
export const TT_DEFAULT_WEEKDAYS = [1, 2, 3, 4, 5];
export const TT_FORMAT_BUNDLE = 'dsh-qqbot-ultra.timetables';
export const TT_FORMAT_SINGLE = 'dsh-qqbot-ultra.timetable';
export const TT_EXPORT_VERSION = 1;

const clampInt = (v, min, max, dflt) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.max(min, Math.min(max, Math.trunc(n)));
};

export function ttSanitizeText(v, max = 40) {
  return String(v ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);
}

function toHHMM(v, fallback) {
  const s = parseHHMM(v, '');
  return s || fallback;
}

/** 按规律生成 N 节课的时间点：默认 08:00 开始、每节 45 分钟、课间 10 分钟。 */
export function ttDefaultPeriods(count = TT_DEFAULT_PERIOD_COUNT, opts = {}) {
  const n = clampInt(count, 1, TT_MAX_PERIODS, TT_DEFAULT_PERIOD_COUNT);
  const classMin = clampInt(opts.classMin ?? 45, 5, 300, 45);
  const breakMin = clampInt(opts.breakMin ?? 10, 0, 120, 10);
  let start = toHHMM(opts.start, '08:00');
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const s = minutesOf(start);
    const e = Math.min(23 * 60 + 59, s + classMin);
    out.push({ start, end: `${pad2(Math.floor(e / 60))}:${pad2(e % 60)}` });
    const nextStart = Math.min(23 * 60 + 59, e + breakMin);
    start = `${pad2(Math.floor(nextStart / 60))}:${pad2(nextStart % 60)}`;
  }
  return out;
}

/** 在已有 periods 末尾追加 1 节（沿用最后一节时长，课间按 breakMin）。 */
export function ttAppendPeriod(periods, breakMin = 10) {
  const list = Array.isArray(periods) ? periods.filter((p) => p && p.start) : [];
  const last = list[list.length - 1];
  const classMin = last && last.start && last.end ? Math.max(5, minutesOf(last.end) - minutesOf(last.start)) : 45;
  const startMin = last && last.end ? Math.min(23 * 60 + 59, minutesOf(last.end) + breakMin) : minutesOf('08:00');
  const start = `${pad2(Math.floor(startMin / 60))}:${pad2(startMin % 60)}`;
  const endMin = Math.min(23 * 60 + 59, startMin + (Number.isFinite(classMin) && classMin > 0 ? classMin : 45));
  const end = `${pad2(Math.floor(endMin / 60))}:${pad2(endMin % 60)}`;
  return [...list.map((p) => ({ start: p.start, end: p.end || defaultEnd(p.start, 45) })), { start, end }];
}

function ttGenId(name, taken) {
  const used = taken instanceof Set ? taken : new Set(Array.isArray(taken) ? taken : []);
  let base = String(name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20);
  if (!base || !/^[a-z0-9]/.test(base)) base = 'tt';
  let candidate = `tt-${base}`.slice(0, 32);
  let i = 2;
  while (used.has(candidate)) { candidate = `tt-${base}`.slice(0, 28) + `-${i}`; i += 1; }
  used.add(candidate);
  return candidate;
}

function ttCleanId(raw, fallbackName, taken) {
  const s = String(raw ?? '').trim().toLowerCase();
  const used = taken instanceof Set ? taken : new Set(Array.isArray(taken) ? taken : []);
  if (/^[a-z0-9][a-z0-9_-]{0,31}$/.test(s) && !used.has(s)) { used.add(s); return s; }
  return ttGenId(fallbackName, used);
}

/** 归一化单个课表方案（宽容输入 + 严格输出）。 */
export function ttNormalizeScheme(raw, opts = {}) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const taken = opts.taken instanceof Set ? opts.taken : new Set(Array.isArray(opts.taken) ? opts.taken : []);
  const name = ttSanitizeText(src.name ?? src.title, 30) || ttSanitizeText(opts.fallbackName, 30) || '未命名课表';
  const id = ttCleanId(src.id, name, taken);

  // 星期的多种写法：weekDays / weekdays / days / 仅中文键
  const rawDays = Array.isArray(src.weekDays) ? src.weekDays : Array.isArray(src.weekdays) ? src.weekdays : Array.isArray(src.days) ? src.days : null;
  let weekDays = [];
  if (rawDays) {
    for (const d of rawDays) {
      const wd = typeof d === 'number' ? d : parseWeekday(d);
      if (Number.isInteger(wd) && wd >= 1 && wd <= 7 && !weekDays.includes(wd)) weekDays.push(wd);
    }
  }
  weekDays = (weekDays.length ? weekDays : [...TT_DEFAULT_WEEKDAYS]).sort((a, b) => a - b);

  // 节次：允许 {start,end} 或 "08:00-08:45" 字符串
  const rawPeriods = Array.isArray(src.periods) ? src.periods.slice(0, TT_MAX_PERIODS) : [];
  let periods = [];
  for (let i = 0; i < rawPeriods.length; i += 1) {
    const p = rawPeriods[i];
    let start = '', end = '';
    if (typeof p === 'string') {
      const m = /^(\d{1,2}[:：]\d{2})\s*[-~—至]\s*(\d{1,2}[:：]\d{2})$/.exec(p.trim());
      if (m) { start = parseHHMM(m[1], ''); end = parseHHMM(m[2], ''); }
    } else if (p && typeof p === 'object') {
      start = parseHHMM(p.start, '');
      end = parseHHMM(p.end, '');
    }
    if (!start) start = periods.length ? defaultEnd(periods[periods.length - 1].end, 10) : '08:00';
    if (!end || minutesOf(end) <= minutesOf(start)) end = defaultEnd(start, 45);
    periods.push({ start, end });
  }
  if (!periods.length) periods = ttDefaultPeriods(TT_DEFAULT_PERIOD_COUNT);

  // 网格：周几（数字/字符串/中文）→ 节次下标（数字字符串，0 起）→ 格子
  const rawGrid = src.grid && typeof src.grid === 'object' && !Array.isArray(src.grid) ? src.grid : (src.cells && typeof src.cells === 'object' && !Array.isArray(src.cells) ? src.cells : {});
  const base = clampInt(src.periodIndexBase ?? opts.periodIndexBase ?? 0, 0, 1, 0);
  const grid = {};
  for (const [wdKey, rowRaw] of Object.entries(rawGrid)) {
    const wd = /^[1-7]$/.test(wdKey) ? Number(wdKey) : parseWeekday(wdKey.replace(/^day/i, ''));
    if (!(wd >= 1 && wd <= 7)) continue;
    if (!weekDays.includes(wd)) continue;
    if (!rowRaw || typeof rowRaw !== 'object') continue;
    const rowOut = {};
    for (const [idxKey, cellRaw] of Object.entries(rowRaw)) {
      const idx = Number(idxKey) - base;
      if (!Number.isInteger(idx) || idx < 0 || idx >= periods.length) continue;
      let subject = '', room = '', teacher = '', note = '';
      if (typeof cellRaw === 'string') subject = cellRaw;
      else if (cellRaw && typeof cellRaw === 'object') {
        subject = cellRaw.subject ?? cellRaw.title ?? cellRaw.name ?? '';
        room = cellRaw.room ?? cellRaw.location ?? '';
        teacher = cellRaw.teacher ?? '';
        note = cellRaw.note ?? '';
      }
      subject = ttSanitizeText(subject, 40);
      if (!subject) continue;
      const cell = { subject };
      room = ttSanitizeText(room, 40); if (room) cell.room = room;
      teacher = ttSanitizeText(teacher, 40); if (teacher) cell.teacher = teacher;
      note = ttSanitizeText(note, 120); if (note) cell.note = note;
      rowOut[String(idx)] = cell;
    }
    if (Object.keys(rowOut).length) grid[String(wd)] = rowOut;
  }

  return { id, name, weekDays, periods, grid, updatedAt: Number(src.updatedAt) || Date.now() };
}

/** 归一化方案数组（去重 id、限制数量）。 */
export function ttNormalizeTimetables(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const taken = new Set();
  const out = [];
  for (const item of list.slice(0, TT_MAX_SCHEMES * 2)) {
    if (out.length >= TT_MAX_SCHEMES) break;
    if (!item || typeof item !== 'object') continue;
    out.push(ttNormalizeScheme(item, { taken }));
  }
  return out;
}

/** 解析“机器人当前使用”的方案：找不到时回退到第一个方案。 */
export function ttResolveActive(timetables, activeId) {
  const list = Array.isArray(timetables) ? timetables : [];
  if (!list.length) return null;
  const key = String(activeId ?? '').trim();
  return list.find((t) => t.id === key) || list[0];
}

/** 方案 → 日历事件数组（供 eventsOnDate / 提醒 / 每日课表 / calendar 工具统一复用）。 */
export function ttSchemeEvents(scheme) {
  if (!scheme || typeof scheme !== 'object') return [];
  const periods = Array.isArray(scheme.periods) ? scheme.periods : [];
  const days = Array.isArray(scheme.weekDays) ? scheme.weekDays : [];
  const out = [];
  for (const wd of days) {
    const row = (scheme.grid && scheme.grid[String(wd)]) || {};
    for (let idx = 0; idx < periods.length; idx += 1) {
      const cell = row[String(idx)];
      if (!cell || !cell.subject) continue;
      const p = periods[idx] || {};
      out.push({
        id: `tt:${scheme.id || 'scheme'}:${wd}:${idx}`,
        title: cell.subject,
        weekday: wd,
        start: p.start || '08:00',
        end: p.end || defaultEnd(p.start || '08:00', 45),
        location: cell.room || '',
        teacher: cell.teacher || '',
        note: cell.note || '',
        kind: 'timetable',
        schemeId: scheme.id || '',
        schemeName: scheme.name || '',
        periodIndex: idx + 1
      });
    }
  }
  return out;
}

/** 导出为可导入的 JSON bundle（timetables 可传单个方案或多个方案）。 */
export function ttTimetableToBundle(timetables, activeId) {
  const list = Array.isArray(timetables) ? timetables : timetables ? [timetables] : [];
  return {
    format: TT_FORMAT_BUNDLE,
    version: TT_EXPORT_VERSION,
    periodIndexBase: 0,
    exportedAt: new Date().toISOString(),
    activeSchemeId: String(activeId ?? ''),
    timetables: list
  };
}

/** 解析导入的 JSON（字符串或对象）：支持 bundle、单方案包、方案数组、裸方案对象。 */
export function ttParseImport(input) {
  let obj = input;
  if (typeof input === 'string') {
    const text = input.trim();
    if (!text) throw new Error('导入内容为空');
    try { obj = JSON.parse(text); } catch { throw new Error('导入内容不是合法的 JSON，请检查文件是否完整'); }
  }
  if (!obj || typeof obj !== 'object') throw new Error('导入内容格式不正确：需要一个课表方案对象或方案列表');
  let list = null;
  if (Array.isArray(obj)) list = obj;
  else if (Array.isArray(obj.timetables)) list = obj.timetables;
  else if (Array.isArray(obj.schemes)) list = obj.schemes;
  else if (Array.isArray(obj.plans)) list = obj.plans;
  else if (obj.timetable && typeof obj.timetable === 'object') list = [obj.timetable];
  else if (obj.scheme && typeof obj.scheme === 'object') list = [obj.scheme];
  else if (Array.isArray(obj.periods) || obj.grid || Array.isArray(obj.weekDays) || Array.isArray(obj.weekdays)) list = [obj];
  if (!list || !list.length) throw new Error('导入内容中没有找到课表方案（需要 timetables / schemes / plans 数组或单个方案对象）');
  const timetables = ttNormalizeTimetables(list);
  if (!timetables.length) throw new Error('导入内容中没有可用的课表方案（至少需要 periods 或 grid 字段）');
  const activeSchemeId = String(obj.activeSchemeId ?? obj.active_scheme_id ?? '').trim();
  return { timetables, activeSchemeId };
}

/** 合并导入的方案到现有列表：id / 名称冲突时自动改名，超过上限时截断。 */
export function ttMergeImported(existing, imported) {
  const base = Array.isArray(existing) ? existing.map((s) => ({ ...s })) : [];
  const usedIds = new Set(base.map((s) => s.id));
  const taken = new Set(usedIds);
  const names = new Set(base.map((s) => String(s.name || '').toLowerCase()));
  const added = [];
  const renamed = [];
  let skipped = 0;
  for (const raw of Array.isArray(imported) ? imported : []) {
    if (base.length + added.length >= TT_MAX_SCHEMES) { skipped += 1; continue; }
    const s = ttNormalizeScheme(raw, { taken });
    let name = s.name;
    if (names.has(name.toLowerCase())) {
      let i = 2;
      let cand = `${name} ${i}`;
      while (names.has(cand.toLowerCase())) { i += 1; cand = `${name} ${i}`; }
      renamed.push({ from: name, to: cand });
      name = cand;
    }
    names.add(name.toLowerCase());
    added.push({ ...s, name });
  }
  return { timetables: [...base, ...added], added: added.length, renamed, skipped };
}
