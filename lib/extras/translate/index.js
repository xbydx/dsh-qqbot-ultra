/**
 * translate — 翻译与双语群聊：/translate 式按需翻译；开启后群/私聊可自动翻译入站消息或要求双语回复。
 * 每会话独立开关保存在 <dir>/translate-settings.json；翻译调用宿主 LLM（无需额外 API Key）。
 */
import { resolve, join } from 'node:path';
import { expandHome, readJson, writeJson, textOutput, completeText, targetKey } from '../common.js';

export const name = 'qqbot-translate-tool';
export const inject = ['tools', 'llm'];

export function resolveSettings(config = {}) {
  const r = config && typeof config === 'object' ? config : {};
  const home = process.env.HOME || process.env.USERPROFILE || '.';
  const modeRaw = String(r.mode ?? 'translate').toLowerCase();
  return {
    dir: resolve(expandHome(r.dir || join(home, '.dsh-qqbot', 'translate'))),
    enabled: r.enabled === true,
    mode: ['translate', 'bilingual'].includes(modeRaw) ? modeRaw : 'translate',
    targetLang: String(r.targetLang ?? r.target_lang ?? 'zh-CN').trim() || 'zh-CN',
    autoInbound: r.autoInbound !== false,
    autoOutbound: r.autoOutbound === true,
    glossary: String(r.glossary ?? '').trim(),
    provider: String(r.provider ?? '').trim(),
    model: String(r.model ?? '').trim(),
  };
}

const LANG_NAMES = {
  'zh': '中文', 'zh-cn': '简体中文', 'zh-hans': '简体中文', 'zh-tw': '繁体中文', 'en': 'English', 'en-us': 'English', 'ja': '日本語', 'ko': '한국어', 'fr': 'Français', 'de': 'Deutsch', 'es': 'Español', 'ru': 'Русский', 'ar': 'العربية',
};
function langLabel(code) {
  const k = String(code ?? '').toLowerCase();
  return LANG_NAMES[k] || code || '中文';
}
function looksLikeTarget(text, targetLang) {
  const s = String(text ?? '');
  if (!s.trim()) return true;
  const cjk = (s.match(/[\u3400-\u9fff]/g) ?? []).length;
  const latin = (s.match(/[A-Za-z]/g) ?? []).length;
  const total = cjk + latin;
  if (total === 0) return true;
  const t = String(targetLang ?? '').toLowerCase();
  if (t.startsWith('zh')) return cjk / total > 0.35;
  if (t.startsWith('en')) return latin / total > 0.65 && cjk / total < 0.1;
  if (t.startsWith('ja')) return cjk / total > 0.2;
  if (t.startsWith('ko')) return (s.match(/[\uac00-\ud7af]/g) ?? []).length > 0;
  return false;
}

export class TranslateService {
  constructor(options = {}) {
    this.cfg = options.cfg;
    this.ctx = options.ctx;
    this.logger = options.logger ?? console;
    this.file = join(this.cfg.dir, 'translate-settings.json');
  }
  loadChats() {
    const raw = readJson(this.file, { chats: {} });
    return { chats: raw && typeof raw.chats === 'object' && raw.chats ? raw.chats : {} };
  }
  saveChats(store) { writeJson(this.file, store); }
  effective(target) {
    const base = { enabled: this.cfg.enabled, mode: this.cfg.mode, targetLang: this.cfg.targetLang, autoInbound: this.cfg.autoInbound };
    const key = targetKey(target);
    if (!key) return base;
    const ov = this.loadChats().chats[key];
    if (!ov || typeof ov !== 'object') return base;
    return {
      enabled: ov.enabled !== undefined ? Boolean(ov.enabled) : base.enabled,
      mode: ['translate', 'bilingual'].includes(ov.mode) ? ov.mode : base.mode,
      targetLang: String(ov.targetLang || base.targetLang),
      autoInbound: ov.autoInbound !== undefined ? Boolean(ov.autoInbound) : base.autoInbound,
    };
  }
  setChat(target, patch = {}) {
    const key = targetKey(target);
    if (!key) throw new Error('无法确定当前会话');
    const store = this.loadChats();
    const cur = store.chats[key] ?? {};
    if (patch.enabled !== undefined) cur.enabled = Boolean(patch.enabled);
    if (patch.mode && ['translate', 'bilingual'].includes(patch.mode)) cur.mode = patch.mode;
    if (patch.targetLang || patch.target_lang) cur.targetLang = String(patch.targetLang ?? patch.target_lang);
    if (patch.autoInbound !== undefined) cur.autoInbound = Boolean(patch.autoInbound);
    store.chats[key] = cur;
    this.saveChats(store);
    return this.effective(target);
  }
  async translateText(text, opts = {}) {
    const src = String(text ?? '').trim();
    if (!src) return { ok: false, text: '', error: '没有需要翻译的文本' };
    const targetLang = opts.targetLang || opts.target_lang || this.cfg.targetLang;
    const sourceLang = opts.sourceLang || opts.source_lang || 'auto';
    const glossary = String(opts.glossary ?? this.cfg.glossary ?? '').trim();
    const prompt = `你是专业翻译。请把下面的内容翻译成${langLabel(targetLang)}${sourceLang && sourceLang !== 'auto' ? `（源语言：${langLabel(sourceLang)}）` : ''}。\n要求：忠于原意、自然流畅；只输出译文，不要解释，不要添加引号。${glossary ? `\n术语表（必须遵守）：\n${glossary}` : ''}\n\n原文：\n${src}`;
    const res = await completeText(this.ctx, prompt, { provider: opts.provider || this.cfg.provider || undefined, model: opts.model || this.cfg.model || undefined, maxTokens: 2000, timeoutMs: 60000, plugin: 'qqbot-translate' });
    return { ok: res.ok, text: res.text || '', error: res.error || '' };
  }
  /** 入站消息增强：返回追加给模型的上下文文本（空字符串表示不处理） */
  async augmentInbound(text, target) {
    const eff = this.effective(target);
    if (!eff.enabled || !eff.autoInbound) return { append: '', effective: eff };
    const original = String(text ?? '').trim();
    if (!original || original.length > 4000) return { append: '', effective: eff };
    const need = !looksLikeTarget(original, eff.targetLang);
    if (!need) return { append: '', effective: eff };
    const tr = await this.translateText(original, { targetLang: eff.targetLang });
    const lines = [];
    if (tr.ok && tr.text) lines.push(`[自动翻译→${langLabel(eff.targetLang)}] ${tr.text}`);
    else lines.push(`[自动翻译失败：${tr.error || '未知错误'}]`);
    if (eff.mode === 'bilingual') lines.push(`[双语回复要求] 请用${langLabel(eff.targetLang)}与用户原语言各回复一遍（先用用户原语言，再附${langLabel(eff.targetLang)}译文），保持内容一致。`);
    return { append: lines.join('\n'), effective: eff, translated: tr.ok ? tr.text : '' };
  }
}

export const apply = (ctx, config = {}, deps = {}) => {
  const cfg = resolveSettings(config);
  const service = new TranslateService({ cfg, ctx, logger: ctx.logger ?? console });
  deps.services && (deps.services.translate = service);
  if (deps.manager) deps.manager.translateService = service;
  const registry = ctx.get('tools');
  const base = { type: 'object', additionalProperties: false };
  const current = (exec) => deps.resolveTarget?.(exec?.agent) ?? { scope: 'c2c', targetId: '' };

  registry.register({
    name: 'translate_text',
    description: 'Translate text between languages (uses the host LLM). Use when user asks 翻译一下这段话 / 把这句话翻成英文/日文; supports source_lang, target_lang and optional glossary (术语表).',
    parameters: { ...base, properties: {
      text: { type: 'string' },
      source_lang: { type: 'string', description: 'auto or zh/en/ja/ko/...' },
      target_lang: { type: 'string', description: 'Target language, e.g. zh-CN, en, ja' },
      glossary: { type: 'string', description: 'Term consistency glossary, one term per line' },
    }, required: ['text'] },
    output: textOutput(),
    execute: async (args) => {
      const res = await service.translateText(args?.text, { sourceLang: args?.source_lang, targetLang: args?.target_lang, glossary: args?.glossary });
      if (!res.ok) throw new Error(`翻译失败：${res.error}`);
      return { text: res.text };
    },
  });

  registry.register({
    name: 'translate_mode',
    description: 'Enable/disable automatic translation or bilingual replies for THIS QQ chat (each group/user independent). mode=translate auto-translates incoming foreign messages; mode=bilingual also asks the bot to reply bilingually. Persisted per chat.',
    parameters: { ...base, properties: {
      enabled: { type: 'boolean' },
      mode: { type: 'string', enum: ['translate', 'bilingual'] },
      target_lang: { type: 'string', description: 'Target language, default zh-CN' },
      auto_inbound: { type: 'boolean' },
    } },
    output: textOutput(),
    execute: async (args, exec) => {
      const target = current(exec);
      if (!target?.targetId) throw new Error('translate_mode: 无法确定当前 QQ 会话');
      const eff = service.setChat(target, { ...(args ?? {}), autoInbound: args?.auto_inbound });
      return { text: `本会话翻译设置已更新：${eff.enabled ? '已开启' : '已关闭'}｜模式：${eff.mode === 'bilingual' ? '双语回复' : '自动翻译'}｜目标语言：${langLabel(eff.targetLang)}｜自动处理入站：${eff.autoInbound ? '是' : '否'}` };
    },
  });

  registry.register({
    name: 'translate_status',
    description: 'Show current translation settings for this chat and global config.',
    parameters: { ...base, properties: {} },
    output: textOutput(),
    execute: async (_args, exec) => {
      const target = current(exec);
      const eff = service.effective(target);
      return { text: `本会话：${eff.enabled ? '已开启' : '未开启'}｜模式：${eff.mode}｜目标语言：${langLabel(eff.targetLang)}｜术语表：${cfg.glossary ? '已配置' : '未配置'}\n全局默认：${cfg.enabled ? '开启' : '关闭'}｜${cfg.mode}｜${langLabel(cfg.targetLang)}` };
    },
  });
  ctx.logger?.info?.(`[qqbot-translate-tool] 已注册翻译工具（dir=${cfg.dir}）`);
};
export const __testing = { resolveSettings, TranslateService, looksLikeTarget, langLabel };
