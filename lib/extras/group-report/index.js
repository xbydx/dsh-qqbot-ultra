/**
 * group-report — 群聊智能纪要与导出：按群持久化消息，按今日/本周生成结构化纪要（议题、结论、待办、@相关人），可导出 Markdown 发回 QQ。
 * 数据：<dir>/history/YYYY-MM-DD.jsonl；导出：<outDir>/group-minutes-*.md（按机器人隔离）。
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
