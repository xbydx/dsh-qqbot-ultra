/** 轻量 5 字段 cron 解析（分 时 日 月 周），以及每日/每周/间隔等友好调度的 nextRun 计算。 */

function parseField(spec, min, max, name) {
  const raw = String(spec ?? '').trim();
  if (!raw) throw new Error(`cron 缺少${name}字段`);
  const allowed = new Set();
  for (const part of raw.split(',')) {
    const [rangePart, stepPart] = part.split('/');
    const step = stepPart === undefined ? 1 : Number(stepPart);
    if (!Number.isInteger(step) || step <= 0) throw new Error(`cron ${name} 步长非法：${part}`);
    let start; let end;
    if (rangePart === '*') { start = min; end = max; }
    else if (rangePart.includes('-')) {
      const [a, b] = rangePart.split('-').map(Number);
      start = a; end = b;
    } else {
      start = Number(rangePart);
      end = stepPart === undefined ? start : max;
    }
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < min || end > max || start > end) {
      throw new Error(`cron ${name} 取值越界：${part}（允许 ${min}-${max}）`);
    }
    for (let v = start; v <= end; v += step) allowed.add(v === 7 && name === '周' ? 0 : v);
  }
  return allowed;
}

export function parseCron(expr) {
  const parts = String(expr ?? '').trim().split(/\s+/);
  if (parts.length !== 5) throw new Error('cron 需要 5 个字段：分 时 日 月 周，例如 0 8 * * *');
  const minute = parseField(parts[0], 0, 59, '分');
  const hour = parseField(parts[1], 0, 23, '时');
  const dom = parseField(parts[2], 1, 31, '日');
  const month = parseField(parts[3], 1, 12, '月');
  const rawDow = parseField(parts[4], 0, 7, '周');
  const dow = new Set([...rawDow].map((d) => (d === 7 ? 0 : d)));
  const domWild = parts[2] === '*';
  const dowWild = parts[4] === '*';
  return { source: parts.join(' '), minute, hour, dom, month, dow, domWild, dowWild };
}

export function cronMatches(cron, date) {
  if (!cron.minute.has(date.getMinutes())) return false;
  if (!cron.hour.has(date.getHours())) return false;
  if (!cron.month.has(date.getMonth() + 1)) return false;
  const dayOk = cron.dom.has(date.getDate());
  const weekOk = cron.dow.has(date.getDay());
  if (!cron.domWild && !cron.dowWild) return dayOk && weekOk;
  if (!cron.domWild) return dayOk;
  if (!cron.dowWild) return weekOk;
  return true;
}

/** 返回严格晚于 after 的下一次触发时间（毫秒）；一年内没有则返回 null */
export function nextCronTime(expr, after = Date.now()) {
  const cron = typeof expr === 'string' ? parseCron(expr) : expr;
  const d = new Date(after + 1);
  d.setSeconds(0, 0);
  const limit = after + 366 * 24 * 60 * 60 * 1000;
  while (d.getTime() <= limit) {
    if (!cron.month.has(d.getMonth() + 1)) {
      d.setMonth(d.getMonth() + 1, 1); d.setHours(0, 0, 0, 0);
      continue;
    }
    const dayOk = cron.dom.has(d.getDate());
    const weekOk = cron.dow.has(d.getDay());
    const dayMatch = cron.domWild && cron.dowWild ? true : (!cron.domWild && !cron.dowWild ? dayOk && weekOk : (!cron.domWild ? dayOk : (!cron.dowWild ? weekOk : true)));
    if (!dayMatch) {
      d.setDate(d.getDate() + 1); d.setHours(0, 0, 0, 0);
      continue;
    }
    if (!cron.hour.has(d.getHours())) {
      d.setHours(d.getHours() + 1, 0, 0, 0);
      continue;
    }
    if (!cron.minute.has(d.getMinutes())) {
      d.setMinutes(d.getMinutes() + 1, 0, 0);
      continue;
    }
    return d.getTime();
  }
  return null;
}

function nextDaily(hhmm, after) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? '').trim());
  if (!m) throw new Error('时间格式应为 HH:MM，例如 08:00');
  const hh = Number(m[1]); const mm = Number(m[2]);
  if (hh > 23 || mm > 59) throw new Error('时间超出范围');
  const d = new Date(after + 1);
  d.setHours(hh, mm, 0, 0);
  if (d.getTime() <= after) d.setDate(d.getDate() + 1);
  return d.getTime();
}

function nextWeekly(weekday, hhmm, after) {
  const wd = Number(weekday);
  if (!Number.isInteger(wd) || wd < 0 || wd > 7) throw new Error('weekday 应为 0-7（0/7=周日）');
  const want = wd === 7 ? 0 : wd;
  let t = nextDaily(hhmm, after);
  while (new Date(t).getDay() !== want) t = nextDaily(hhmm, t);
  return t;
}

/**
 * 计算下一次运行时间。支持：
 * - { type:'cron', cron }
 * - { type:'daily', time }
 * - { type:'weekly', weekday, time }
 * - { type:'hourly', minute }
 * - { type:'interval', minutes }
 */
export function computeNextRun(schedule, after = Date.now()) {
  if (!schedule || typeof schedule !== 'object') throw new Error('缺少调度配置');
  const type = String(schedule.type ?? '').toLowerCase();
  if (type === 'cron') return nextCronTime(String(schedule.cron ?? ''), after);
  if (type === 'daily') return nextDaily(schedule.time ?? '08:00', after);
  if (type === 'weekly') return nextWeekly(schedule.weekday ?? 1, schedule.time ?? '08:00', after);
  if (type === 'hourly') {
    const minute = Math.max(0, Math.min(59, Number(schedule.minute ?? 0) || 0));
    const d = new Date(after + 1);
    d.setMinutes(minute, 0, 0);
    if (d.getTime() <= after) d.setHours(d.getHours() + 1, minute, 0, 0);
    return d.getTime();
  }
  if (type === 'interval') {
    const minutes = Math.max(1, Math.min(7 * 24 * 60, Number(schedule.minutes ?? 60) || 60));
    return after + minutes * 60 * 1000;
  }
  throw new Error('不支持的调度类型：' + (type || '空') + '（支持 cron/daily/weekly/hourly/interval）');
}

export function describeSchedule(schedule) {
  if (!schedule) return '未设置';
  const type = String(schedule.type ?? '').toLowerCase();
  if (type === 'cron') return `cron ${schedule.cron}`;
  if (type === 'daily') return `每天 ${schedule.time ?? '08:00'}`;
  if (type === 'weekly') return `每周${['日', '一', '二', '三', '四', '五', '六'][Number(schedule.weekday ?? 1) % 7]} ${schedule.time ?? '08:00'}`;
  if (type === 'hourly') return `每小时第 ${schedule.minute ?? 0} 分`;
  if (type === 'interval') return `每 ${schedule.minutes ?? 60} 分钟`;
  return type;
}
