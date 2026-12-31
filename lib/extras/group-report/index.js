/**
 * group-report — 群聊智能纪要与导出：按群持久化消息，按今日/本周生成结构化纪要（议题、结论、待办、@相关人），可导出 Markdown 发回 QQ。
 * 数据：<dir>/history/YYYY-MM-DD.jsonl；导出：<outDir>/group-minutes-*.md（按机器人隔离）。
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expandHome, textOutput, todayKey, timestampSlug, completeText } from '../common.js';

export const name = 'qqbot-group-report';
export const inject = ['tools', 'llm'];
const HERE = dirname(fileURLToPath(import.meta.url));

export function resolveSettings(config = {}) {
  const r = config && typeof config === 'object' ? config : {};
  const home = process.env.HOME || process.env.USERPROFILE || '.';
  return {
    enabled: r.enabled !== false,
    dir: resolve(expandHome(r.dir || join(home, '.dsh-qqbot', 'group-report'))),
    outDir: resolve(expandHome(r.outDir || join(home, '.dsh-qqbot', 'exports'))),
    maxMessagesPerDay: Math.max(200, Math.min(10000, Number(r.maxMessagesPerDay ?? 4000) || 4000)),
    defaultPeriod: ['today', 'week'].includes(String(r.defaultPeriod)) ? String(r.defaultPeriod) : 'today',
  };
}

function localDayKey(ms) {
  return todayKey(new Date(ms));
}

export class GroupReportService {
  constructor(options = {}) {
    this.cfg = options.cfg;
    this.ctx = options.ctx;
    this.logger = options.logger ?? console;
    this.counts = new Map();
  }

  historyFile(dayKey) { return join(this.cfg.dir, 'history', `${dayKey}.jsonl`); }

  record(groupId, entry) {
    if (!this.cfg.enabled) return;
    const gid = String(groupId ?? '').trim();
    const text = String(entry?.text ?? '').trim();
    if (!gid || !text) return;
    const at = Number(entry.at) || Date.now();
    const day = localDayKey(at);
    const key = `${day}:${gid}`;
    const count = (this.counts.get(key) ?? 0) + 1;
    if (count > this.cfg.maxMessagesPerDay) return;
    this.counts.set(key, count);
    try {
      const file = this.historyFile(day);
      mkdirSync(dirname(file), { recursive: true });
      appendFileSync(file, JSON.stringify({ groupId: gid, at, senderId: String(entry.senderId ?? ''), senderName: String(entry.senderName ?? entry.senderId ?? '群友'), text: text.slice(0, 600) }) + '\n', 'utf8');
    } catch (err) {
      this.logger?.warn?.(`[qqbot-group-report] 记录群消息失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  readDay(day) {
    const file = this.historyFile(day);
    if (!existsSync(file)) return [];
    try {
      return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);
    } catch { return []; }
  }

  listDays() {
    try {
      return readdirSync(join(this.cfg.dir, 'history'))
        .filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f))
        .map((f) => f.slice(0, 10))
        .sort();
    } catch { return []; }
  }

  readRange(from, to) {
    const days = this.listDays().filter((d) => (!from || d >= from) && (!to || d <= to));
    const rows = [];
    for (const day of days) {
      for (const r of this.readDay(day)) rows.push({ ...r, day });
    }
    return rows;
  }

  /** 按关键词/发送人/日期检索归档群聊记录（不依赖模型） */
  search(options = {}) {
    const groupId = String(options.groupId ?? '').trim();
    const query = String(options.query ?? '').trim().toLowerCase();
    const sender = String(options.sender ?? '').trim().toLowerCase();
    const limit = Math.max(1, Math.min(500, Number(options.limit ?? 100) || 100));
    const allDays = this.listDays();
    const days = options.from || options.to
      ? allDays.filter((d) => (!options.from || d >= String(options.from)) && (!options.to || d <= String(options.to)))
      : allDays.slice(-60);
    const hits = [];
    for (const day of days.slice().reverse()) {
      const rows = this.readDay(day);
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        const r = rows[i];
        if (groupId && r.groupId !== groupId) continue;
        if (sender && !String(r.senderName ?? '').toLowerCase().includes(sender) && !String(r.senderId ?? '').toLowerCase().includes(sender)) continue;
        if (query && !String(r.text ?? '').toLowerCase().includes(query)) continue;
        hits.push({ ...r, day });
        if (hits.length >= limit) return { rows: hits, total: hits.length, truncated: true, days: days.length };
      }
    }
    return { rows: hits, total: hits.length, truncated: false, days: days.length };
  }

  /** 导出指定日期范围的群聊归档（Markdown / HTML） */
  exportArchive(options = {}) {
    const groupId = String(options.groupId ?? '').trim();
    const format = String(options.format ?? 'md').toLowerCase() === 'html' ? 'html' : 'md';
    const days = this.listDays();
    const from = options.from ? String(options.from) : (days[0] ?? localDayKey(Date.now()));
    const to = options.to ? String(options.to) : localDayKey(Date.now());
    const rows = this.readRange(from, to).filter((r) => !groupId || r.groupId === groupId).sort((a, b) => (a.at || 0) - (b.at || 0));
    if (rows.length === 0) throw new Error(`日期范围 ${from} ~ ${to} 内没有可导出的群聊记录`);
    const fmtTime = (at) => { const d = new Date(at); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
    const title = `${groupId || '全部群聊'} 群聊记录归档（${from} ~ ${to}）`;
    let content;
    if (format === 'html') {
      const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
      content = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;max-width:960px;margin:32px auto;padding:0 16px;line-height:1.65;color:#1f2328}h1{font-size:22px}table{border-collapse:collapse;width:100%;font-size:14px}td,th{border:1px solid #d0d7de;padding:6px 8px;vertical-align:top}th{background:#f6f8fa;text-align:left}.meta{color:#656d76;font-size:13px;margin-bottom:16px}pre{white-space:pre-wrap;font-family:inherit;margin:0}</style></head><body><h1>${esc(title)}</h1><p class="meta">共 ${rows.length} 条 · 导出时间 ${esc(new Date().toLocaleString('zh-CN', { hour12: false }))}</p><table><thead><tr><th>时间</th><th>发送人</th><th>内容</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(fmtTime(r.at))}</td><td>${esc(r.senderName || r.senderId || '群友')}</td><td><pre>${esc(r.text || '')}</pre></td></tr>`).join('')}</tbody></table></body></html>`;
    } else {
      content = `# ${title}\n\n> 共 ${rows.length} 条 · 导出时间 ${new Date().toLocaleString('zh-CN', { hour12: false })}\n\n`
        + rows.map((r) => `- \`${fmtTime(r.at)}\` **${String(r.senderName || r.senderId || '群友').replace(/[\r\n]/g, ' ')}**：${String(r.text || '').replace(/\n/g, '  \n  ')}`).join('\n')
        + '\n';
    }
    mkdirSync(this.cfg.outDir, { recursive: true });
    const safeGid = String(groupId || 'all').replace(/[^a-zA-Z0-9_-]/g, '_').slice(-24);
    const path = join(this.cfg.outDir, `group-archive-${safeGid}-${from}-${to}-${timestampSlug()}.${format}`);
    writeFileSync(path, content, 'utf8');
    return { path, count: rows.length, format, title, content };
  }

  collect(groupId, period = 'today', now = Date.now()) {
    const days = [];
    const count = period === 'week' ? 7 : 1;
    for (let i = 0; i < count; i += 1) days.push(localDayKey(now - i * 86400000));
    const rows = [];
    for (const day of days.reverse()) {
      for (const r of this.readDay(day)) if (r.groupId === groupId) rows.push(r);
    }
    return rows.slice(-1500);
  }

  async generate({ groupId, period = 'today', now = Date.now(), groupName = '' }) {
    const rows = this.collect(groupId, period, now);
    if (rows.length === 0) throw new Error(`最近${period === 'week' ? '一周' : '今天'}还没有记录到本群消息，无法生成纪要`);
    const speakers = new Map();
    for (const r of rows) speakers.set(r.senderName || r.senderId, (speakers.get(r.senderName || r.senderId) || 0) + 1);
    const title = `${groupName || groupId} 群聊纪要（${period === 'week' ? '本周' : '今日'}）`;
    const transcript = rows.slice(-800).map((r) => {
      const d = new Date(r.at);
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return `[${hh}:${mm}] ${r.senderName || r.senderId}: ${r.text}`;
    }).join('\n');
    const prompt = `你是群聊纪要助手。下面是 QQ 群聊记录（共 ${rows.length} 条，时间顺序）。请输出结构化 Markdown 纪要，必须包含：\n# ${title}\n## 一、讨论议题（按主题归纳，不要逐条转述）\n## 二、结论与决定\n## 三、待办事项（负责人 + 截止时间，如原文未提及则写“待定”）\n## 四、需要关注的人（@相关发言人）\n## 五、一句话总结\n要求：忠实原文、不编造；如果某部分没有内容写“暂无”。\n\n群聊记录：\n${transcript}`;
    const res = await completeText(this.ctx, prompt, { maxTokens: 2200, timeoutMs: 120000, plugin: 'qqbot-group-report' });
    let markdown = res.ok && res.text ? res.text.trim() : '';
    if (!markdown) {
      const top = [...speakers.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, c]) => `${n}(${c}条)`).join('、');
      const recent = rows.slice(-25).map((r) => `- **${r.senderName || r.senderId}**：${r.text}`).join('\n');
      markdown = `# ${title}\n\n> 模型不可用，以下为抽取式兜底纪要（${res.error ? res.error.slice(0, 100) : '未配置模型'}）。\n\n## 一、讨论议题\n- 活跃发言：${top}\n\n## 二、结论与决定\n- 暂无（未能调用 AI 归纳）\n\n## 三、待办事项\n- 请查看原始记录\n\n## 四、需要关注的人\n- ${top || '暂无'}\n\n## 五、一句话总结\n- 共记录 ${rows.length} 条消息\n\n## 原始记录（最近 25 条）\n${recent}\n`;
    }
    mkdirSync(this.cfg.outDir, { recursive: true });
    const safeGid = String(groupId).replace(/[^a-zA-Z0-9_-]/g, '_').slice(-24);
    const path = join(this.cfg.outDir, `group-minutes-${safeGid}-${timestampSlug()}.md`);
    writeFileSync(path, markdown, 'utf8');
    return { markdown, path, messageCount: rows.length, title };
  }
}

export const apply = (ctx, config = {}, deps = {}) => {
  const cfg = resolveSettings(config);
  const service = new GroupReportService({ cfg, ctx, logger: ctx.logger ?? console });
  deps.services && (deps.services.groupReport = service);
  const registry = ctx.get('tools');
  const base = { type: 'object', additionalProperties: false };
  if (!cfg.enabled) {
    ctx.logger?.info?.('[qqbot-group-report] 群聊智能纪要已关闭（不记录群消息、不注册工具）');
    return;
  }

  registry.register({
    name: 'group_minutes',
    description: 'Generate smart meeting minutes for THIS group chat (structured: 议题 / 结论 / 待办 / @相关人 / 总结) from recorded group messages, optionally today/week, export Markdown to a file and optionally send it back to the group. Use when user says 总结今天群里聊了什么/生成群纪要/导出会议纪要.',
    parameters: { ...base, properties: {
      period: { type: 'string', enum: ['today', 'week'], description: 'today (default) or week (last 7 days)' },
      send_file: { type: 'boolean', description: 'Also send the exported Markdown file to this QQ conversation' },
      group_id: { type: 'string', description: 'Optional group id (defaults to current group conversation)' },
    } },
    output: textOutput(),
    execute: async (args, exec) => {
      const target = deps.resolveTarget?.(exec?.agent);
      const groupId = String(args?.group_id ?? (target?.scope === 'group' ? target.targetId : '')).trim();
      if (!groupId) throw new Error('group_minutes 只能在群聊中使用，或显式提供 group_id');
      const period = args?.period === 'week' ? 'week' : 'today';
      const rec = await service.generate({ groupId, period });
      let sentNote = '';
      if (args?.send_file && deps.mediaSender?.sendFile && target?.targetId) {
        try { await deps.mediaSender.sendFile(target, rec.path); sentNote = '\n已把 Markdown 纪要文件发到当前会话。'; }
        catch (err) { sentNote = `\n发送文件失败：${err instanceof Error ? err.message : String(err)}（文件仍保存在本地：${rec.path}）`; }
      }
      return { text: `${rec.markdown}\n\n---\n已导出 Markdown：${rec.path}${sentNote}` };
    },
  });
  registry.register({
    name: 'group_archive_search',
    description: 'Search persisted group chat history by keyword, sender name/id and date range. Use when user asks 查一下群里之前谁说过什么/翻一下上周群聊记录/搜索群聊关键词. Defaults to current group and last 60 days.',
    parameters: { ...base, properties: {
      group_id: { type: 'string', description: 'Optional group id (defaults to current group)' },
      query: { type: 'string', description: 'Keyword to search in message text' },
      sender: { type: 'string', description: 'Sender name or QQ id filter' },
      from: { type: 'string', description: 'Start date YYYY-MM-DD (inclusive)' },
      to: { type: 'string', description: 'End date YYYY-MM-DD (inclusive)' },
      limit: { type: 'number', description: 'Max results (default 50, max 200)' },
    } },
    output: textOutput(),
    execute: async (args, exec) => {
      const target = deps.resolveTarget?.(exec?.agent);
      const groupId = String(args?.group_id ?? (target?.scope === 'group' ? target.targetId : '')).trim();
      const res = service.search({
        groupId,
        query: args?.query,
        sender: args?.sender,
        from: args?.from,
        to: args?.to,
        limit: Math.min(200, Number(args?.limit ?? 50) || 50),
      });
      if (res.rows.length === 0) return { text: `没有找到匹配的群聊记录${groupId ? `（群 ${groupId}）` : ''}。` };
      const lines = [`【群聊记录检索】找到 ${res.rows.length} 条${res.truncated ? '（已截断，可缩小范围）' : ''}`];
      for (const r of res.rows.slice().reverse()) {
        const d = new Date(r.at); const p = (n) => String(n).padStart(2, '0');
        lines.push(`· ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}｜${r.senderName || r.senderId || '群友'}：${String(r.text || '').slice(0, 200)}`);
      }
      return { text: lines.join('\n') };
    },
  });
  registry.register({
    name: 'group_archive_export',
    description: 'Export persisted group chat history for a date range as a Markdown or HTML file (and optionally send the file to the current QQ chat). Use when user asks 导出群聊记录/把上周群聊打包发我.',
    parameters: { ...base, properties: {
      group_id: { type: 'string' },
      from: { type: 'string', description: 'Start date YYYY-MM-DD (default earliest archived day)' },
      to: { type: 'string', description: 'End date YYYY-MM-DD (default today)' },
      format: { type: 'string', enum: ['md', 'html'] },
      send_file: { type: 'boolean' },
    } },
    output: textOutput(),
    execute: async (args, exec) => {
      const target = deps.resolveTarget?.(exec?.agent);
      const groupId = String(args?.group_id ?? (target?.scope === 'group' ? target.targetId : '')).trim();
      const rec = service.exportArchive({ groupId, from: args?.from, to: args?.to, format: args?.format });
      let sentNote = '';
      if (args?.send_file && deps.mediaSender?.sendFile && target?.targetId) {
        try { await deps.mediaSender.sendFile(target, rec.path); sentNote = '\n已把导出文件发到当前会话。'; }
        catch (err) { sentNote = `\n发送文件失败：${err instanceof Error ? err.message : String(err)}（文件仍保存在本地：${rec.path}）`; }
      }
      return { text: `已导出群聊归档：${rec.title}\n共 ${rec.count} 条 · 格式 ${rec.format}\n文件：${rec.path}${sentNote}` };
    },
  });
  registry.register({
    name: 'group_minutes_history',
    description: 'Check how many group messages are recorded and available for group_minutes (today/week) in the current group.',
    parameters: { ...base, properties: { group_id: { type: 'string' } } },
    output: textOutput(),
    execute: async (args, exec) => {
      const target = deps.resolveTarget?.(exec?.agent);
      const groupId = String(args?.group_id ?? (target?.scope === 'group' ? target.targetId : '')).trim();
      if (!groupId) return { text: '请在群聊中使用，或提供 group_id。' };
      const today = service.collect(groupId, 'today').length;
      const week = service.collect(groupId, 'week').length;
      return { text: `本群已记录消息：今日 ${today} 条，近 7 天 ${week} 条。` };
    },
  });
  ctx.logger?.info?.(`[qqbot-group-report] 群聊智能纪要已注册（dir=${cfg.dir}）`);
};
export const __testing = { resolveSettings, GroupReportService };
