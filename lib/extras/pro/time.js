/**
 * pro/time — 日程、安静时段、艾宾浩斯复习等纯函数（无宿主依赖，便于单测）。
 */
export const pad2 = (n) => String(n).padStart(2, '0');
export function dayKey(d = new Date()) {
  const dt = d instanceof Date ? d : new Date(d);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}
export function parseHHMM(raw, fallback = '') {
  const m = /^(\d{1,2})[:：](\d{2})$/.exec(String(raw ?? '').trim());
  if (!m) return fallback;
  const h = Number(m[1]), mi = Number(m[2]);
  if (h < 0 || h > 23 || mi < 0 || mi > 59) return fallback;
  return `${pad2(h)}:${pad2(mi)}`;
}
export function minutesOf(hhmm) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(hhmm ?? ''));
  if (!m) return 0;
  return Number(m[1]) * 60 + Number(m[2]);
}
/** 安静时段：支持跨午夜（23:00-07:00）与单日区间。start===end 视为未配置。 */
export function inQuietWindow(now, start = '23:00', end = '07:00') {
  const s = parseHHMM(start, ''), e = parseHHMM(end, '');
  if (!s || !e || s === e) return false;
  const dt = now instanceof Date ? now : new Date(now);
  const cur = dt.getHours() * 60 + dt.getMinutes();
  const a = minutesOf(s), b = minutesOf(e);
  if (a < b) return cur >= a && cur < b;
  return cur >= a || cur < b;
}
export function shortHHMM(hhmm) { return parseHHMM(hhmm, '09:00'); }
/** 周一=1 … 周日=7 */
export function isoWeekday(d = new Date()) {
  const dt = d instanceof Date ? d : new Date(d);
  const w = dt.getDay();
  return w === 0 ? 7 : w;
}
const WEEKDAY_NAMES = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 7, '天': 7, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7 };
export function parseWeekday(raw) {
  const s = String(raw ?? '').trim().replace(/^周|^星期|^礼拜/, '');
  if (s in WEEKDAY_NAMES) return WEEKDAY_NAMES[s];
  const n = Number(s);
  return Number.isInteger(n) && n >= 1 && n <= 7 ? n : 0;
}
/**
 * 解析设置页里的简易课表/日程，每行：
 *   周一 08:00-09:30 语文 @教室
 *   周一 08:00 语文（默认 1 小时）
 *   2027-01-05 14:00-15:00 家长会 @会议室
 * 以 # 开头为注释。返回事件数组 {id,title,weekday?,date?,start,end?,location?}。
 */
export function parseTimetableItems(text) {
  const out = [];
  let seq = 0;
  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    seq += 1;
    const dateMatch = /^(\d{4}[-/]\d{1,2}[-/]\d{1,2})\s+(\d{1,2}[:：]\d{2})(?:\s*[-~—至]\s*(\d{1,2}[:：]\d{2}))?\s+(.+)$/.exec(line);
    if (dateMatch) {
      const d = dateMatch[1].replace(/\//g, '-').split('-').map((x, i) => (i === 0 ? x : pad2(Number(x)))).join('-');
      const start = parseHHMM(dateMatch[2], '09:00');
      const end = dateMatch[3] ? parseHHMM(dateMatch[3], '') : null;
      const rest = dateMatch[4].trim();
      const at = rest.lastIndexOf('@');
      const title = (at > 0 ? rest.slice(0, at) : rest).trim();
      const location = at > 0 ? rest.slice(at + 1).trim() : '';
      if (title) out.push({ id: `tt-${seq}`, title, date: d, start, end: end || defaultEnd(start, 60), location });
      continue;
    }
    const weekMatch = /^(?:周|星期|礼拜)\s*([一二三四五六日天1-7])\s+(\d{1,2}[:：]\d{2})(?:\s*[-~—至]\s*(\d{1,2}[:：]\d{2}))?\s+(.+)$/.exec(line);
    if (weekMatch) {
      const weekday = parseWeekday(weekMatch[1]);
      const start = parseHHMM(weekMatch[2], '08:00');
      const end = weekMatch[3] ? parseHHMM(weekMatch[3], '') : null;
      const rest = weekMatch[4].trim();
      const at = rest.lastIndexOf('@');
      const title = (at > 0 ? rest.slice(0, at) : rest).trim();
      const location = at > 0 ? rest.slice(at + 1).trim() : '';
      if (title) out.push({ id: `tt-${seq}`, title, weekday, start, end: end || defaultEnd(start, 60), location });
    }
  }
  return out;
}
export function defaultEnd(start, addMin = 60) {
  const total = Math.min(23 * 60 + 59, minutesOf(start) + addMin);
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}
export function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}
export function parseDateKey(raw) {
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(String(raw ?? '').trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}
/** 展开某一天命中的事件（周课表 + 指定日期事件），按开始时间排序 */
export function eventsOnDate(events, date) {
  const key = dayKey(date);
  const wd = isoWeekday(date);
  return (events || []).filter((e) => e && (e.date === key || (e.weekday === wd && !e.date))).sort((a, b) => minutesOf(a.start) - minutesOf(b.start));
}
/** 解析 ICS 文本（支持 VEVENT 的 SUMMARY/DTSTART/DTEND/LOCATION/DESCRIPTION 及简单 FREQ=WEEKLY+BYDAY） */
export function parseICS(text) {
  const unfolded = String(text ?? '').replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').replace(/\r/g, '\n');
  const lines = unfolded.split('\n');
  const events = [];
  let cur = null;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') {
      if (cur && cur.summary && cur.startRaw) {
        const parsed = icsStart(cur.startRaw);
        if (parsed) {
          const ev = {
            id: `ics-${cur.uid || events.length + 1}-${parsed.date || parsed.weekday || 'x'}`,
            title: cur.summary,
            start: parsed.start,
            end: cur.endRaw ? (icsStart(cur.endRaw)?.start || defaultEnd(parsed.start)) : defaultEnd(parsed.start),
            location: cur.location || '',
            note: cur.description || ''
          };
          if (parsed.allDay) { ev.date = parsed.date; ev.start = '00:00'; ev.end = '23:59'; }
          else if (parsed.date) ev.date = parsed.date;
          else if (parsed.weekday) ev.weekday = parsed.weekday;
          if (cur.rrule) {
            const by = /BYDAY=([A-Z,]+)/.exec(cur.rrule);
            const until = /UNTIL=(\d{8})/.exec(cur.rrule);
            if (parsed.weekday && by) {
              delete ev.weekday;
              const map = { MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6, SU: 7 };
              for (const code of by[1].split(',')) {
                const wd = map[code.slice(-2)];
                if (wd) events.push({ ...ev, id: `${ev.id}-${wd}`, weekday: wd, ...(until ? { until: `${until[1].slice(0,4)}-${until[1].slice(4,6)}-${until[1].slice(6,8)}` } : {}) });
              }
            } else events.push(ev);
          } else events.push(ev);
        }
      }
      cur = null;
      continue;
    }
    if (!cur) continue;
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const keyPart = line.slice(0, idx).toUpperCase();
    const key = keyPart.split(';')[0];
    const value = unescapeIcs(line.slice(idx + 1));
    if (key === 'SUMMARY') cur.summary = value;
    else if (key === 'DTSTART') cur.startRaw = { value: line.slice(idx + 1), allDay: keyPart.includes('VALUE=DATE') };
    else if (key === 'DTEND') cur.endRaw = { value: line.slice(idx + 1), allDay: false };
    else if (key === 'LOCATION') cur.location = value;
    else if (key === 'DESCRIPTION') cur.description = value;
    else if (key === 'UID') cur.uid = value.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
    else if (key === 'RRULE') cur.rrule = value;
  }
  return events;
}
function unescapeIcs(s) {
  return String(s ?? '').replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
}
function icsStart(raw) {
  if (!raw) return null;
  const allDay = raw.allDay || /^\d{8}$/.test(raw.value);
  const m = /(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?/.exec(String(raw.value));
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  const start = m[4] ? `${m[4]}:${m[5]}` : '00:00';
  if (allDay) return { date, start: '00:00', allDay: true };
  const weekday = isoWeekday(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return { date, weekday, start };
}
/** 艾宾浩斯复习间隔（天） */
export const REVIEW_INTERVALS = [1, 2, 4, 7, 15, 30];
export function nextReviewAt(wrongCount = 1, now = new Date()) {
  const idx = Math.max(0, Math.min(REVIEW_INTERVALS.length - 1, Number(wrongCount || 1) - 1));
  return addDays(now, REVIEW_INTERVALS[idx]).getTime();
}
export function fmtTime(ts) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
