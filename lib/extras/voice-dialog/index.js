/**
 * voice-dialog — 语音对话模式配置解析。实际入站转写钩子在 middleware/attachment.js，
 * 自动语音回复钩子在 gateway/bootstrap.js 的 tryAutoVoice；本模块注册一个状态查询工具。
 */
import { textOutput } from '../common.js';

export const name = 'qqbot-voice-dialog';
export const inject = ['tools'];

export function resolveSettings(config = {}) {
  const r = config && typeof config === 'object' ? config : {};
  return {
    enabled: r.enabled === true,
    autoTranscribe: r.autoTranscribe !== false,
    autoReply: r.autoReply !== false,
    maxChars: Math.max(20, Math.min(600, Number(r.maxChars ?? 120) || 120)),
    language: String(r.language ?? '').trim(),
    replyTimeoutMs: Math.max(10000, Math.min(300000, Number(r.replyTimeoutMs ?? 120000) || 120000)),
  };
}

export const apply = (ctx, config = {}) => {
  const cfg = resolveSettings(config);
  const registry = ctx.get('tools');
  registry.register({
    name: 'voice_dialog_status',
    description: 'Show whether voice dialogue mode (auto-transcribe incoming QQ voice + auto voice reply) is enabled and its current settings.',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    output: textOutput(),
    execute: async () => ({
      text: `语音对话模式：${cfg.enabled ? '已开启' : '未开启'}\n入站语音自动转写：${cfg.autoTranscribe ? '是' : '否'}${cfg.language ? `（语言：${cfg.language}）` : ''}\n自动语音回复：${cfg.autoReply ? `是（最多 ${cfg.maxChars} 字）` : '否'}\n提示：需要在「语音识别」配置 ASR 接口，在「语音合成」配置 TTS 引擎；未配置时无法自动转写/播报。`,
    }),
  });
  ctx.logger?.info?.(`[qqbot-voice-dialog] 已注册语音对话模式（enabled=${cfg.enabled}）`);
};
export const __testing = { resolveSettings };
