/**
 * media-insight — 音视频文件转写与摘要：用 ffmpeg/ASR 转写本地音频或视频，再用模型生成摘要与章节时间点，导出 Markdown。
 */
import { resolveFfprobePath, resolveFfmpegPath } from '../../shared/runtime-tools.js';
import { execFile } from '../../process/child-processes.js';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { promisify } from 'node:util';
import { expandHome, textOutput, timestampSlug, completeText } from '../common.js';
import { resolveSettings as resolveAsrSettings, transcribe } from '../asr/index.js';

export const name = 'qqbot-media-insight';
export const inject = ['tools', 'llm'];
const execFileAsync = promisify(execFile);

export function resolveSettings(config = {}) {
  const r = config && typeof config === 'object' ? config : {};
  const home = process.env.HOME || process.env.USERPROFILE || '.';
  return {
    asr: resolveAsrSettings(r.asr ?? r),
    outDir: resolve(expandHome(r.outDir || join(home, '.dsh-qqbot', 'exports'))),
    maxMB: Math.max(5, Math.min(2000, Number(r.maxMB ?? 500) || 500)),
    maxTranscriptChars: Math.max(2000, Math.min(200000, Number(r.maxTranscriptChars ?? 60000) || 60000)),
    ffprobe: resolveFfprobePath(String(r.ffprobe ?? r.ffprobePath ?? ''), String(r.decoderFfmpegPath ?? '')),
    ffmpeg: resolveFfmpegPath(String(r.ffmpegPath ?? ''), String(r.decoderFfmpegPath ?? '')),
  };
}

async function mediaDuration(file, cfg) {
  if (!cfg.ffprobe) {
    return { duration: 0, durationNote: '未检测到外部安装的 FFprobe（随 FFmpeg 一起提供），无法读取精确时长；不影响转写文本，但章节时间点为估算值。可在「格式转换与解码 → 自定义 ffmpeg 路径（全局统一）」指定外部 FFmpeg 安装目录。' };
  }
  try {
    const { stdout } = await execFileAsync(cfg.ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { timeout: 15000, windowsHide: true });
    const n = Number(String(stdout).trim());
    return Number.isFinite(n) && n > 0 ? { duration: n, durationNote: '' } : { duration: 0, durationNote: 'FFprobe 返回的时长无效，章节时间点将按内容估算（近似值）。' };
  } catch (err) {
    const msg = err instanceof Error ? err.message.split('\n')[0].slice(0, 120) : String(err);
    return { duration: 0, durationNote: `FFprobe 读取媒体时长失败（文件编码不受支持或已损坏）：${msg}；章节时间点为估算值。` };
  }
}

function fmtTime(sec) {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const ss = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${p(m)}:${p(ss)}` : `${p(m)}:${p(ss)}`;
}

function splitIntoChapters(text, duration, count = 4) {
  const clean = String(text ?? '').trim();
  if (!clean) return [];
  const sentences = clean.split(/(?<=[。！？!?])|(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  if (sentences.length === 0) return [];
  const dur = duration > 0 ? duration : 60 * 5;
  const chapters = [];
  const per = Math.max(1, Math.ceil(sentences.length / count));
  for (let i = 0; i < Math.min(count, Math.ceil(sentences.length / per)); i += 1) {
    const slice = sentences.slice(i * per, (i + 1) * per);
    if (slice.length === 0) continue;
    const start = (dur / Math.max(1, Math.ceil(sentences.length / per))) * i;
    const headline = slice[0].replace(/[。！？!?\.]+$/, '').slice(0, 40);
    chapters.push({ time: fmtTime(start), headline, gist: slice.slice(0, 3).join(' ').slice(0, 220) });
  }
  return chapters;
}

export async function transcribeMedia(cfg, args = {}) {
  const filePath = String(args.file_path ?? '').trim();
  if (!filePath) throw new Error('需要 file_path（本地音频或视频文件路径）');
  const abs = resolve(expandHome(filePath));
  if (!existsSync(abs)) throw new Error(`找不到媒体文件：${abs}`);
  const st = statSync(abs);
  if (!st.isFile()) throw new Error(`不是文件：${abs}`);
  if (st.size > cfg.maxMB * 1024 * 1024) throw new Error(`媒体文件超过 ${cfg.maxMB}MB 上限`);
  const { duration, durationNote } = await mediaDuration(abs, cfg);
  const res = await transcribe(cfg.asr, { file_path: abs, language: args.language });
  const transcript = String(res.text ?? '').trim();
  if (!transcript) throw new Error('转写结果为空');
  const clipped = transcript.slice(0, cfg.maxTranscriptChars);
  return { path: abs, duration, durationNote, transcript: clipped, truncated: transcript.length > clipped.length, model: res.model, audio: res.audio };
}

export async function summarizeMedia(ctx, cfg, args = {}) {
  const tr = await transcribeMedia(cfg, args);
  const title = String(args.title ?? '').trim() || tr.path.split(/[\\/]/).pop() || '音视频';
  const chapters = splitIntoChapters(tr.transcript, tr.duration, 5);
  const chapterLines = chapters.map((c) => `- [${c.time}] ${c.headline}：${c.gist}`).join('\n');
  const prompt = `请根据以下音视频转写稿生成中文摘要，使用 Markdown，包含：\n# ${title}\n## 内容摘要\n## 核心要点（3-6 条）\n## 章节时间点\n（章节时间点可参考下方近似分段：${chapterLines || '无'}；如时间与内容明显不符，请保留近似时间并注明“近似”）\n## 待办/结论（如有）\n不要编造转写稿里没有的信息。\n\n转写稿：\n${tr.transcript}`;
  const res = await completeText(ctx, prompt, { maxTokens: 2000, timeoutMs: 120000, plugin: 'qqbot-media-insight' });
  let markdown = res.ok && res.text ? res.text.trim() : '';
  if (!markdown) {
    markdown = `# ${title}\n\n> 未配置可用的 LLM，以下为转写稿与按时间均分的近似章节。\n\n## 转写稿\n${tr.transcript}\n\n## 章节时间点（近似）\n${chapterLines || '暂无'}\n`;
  }
  if (tr.duration > 0) markdown += `\n\n---\n时长约 ${fmtTime(tr.duration)}；章节时间点为按转写内容均分的近似值。`;
  if (tr.durationNote) markdown += `\n\n> 时长读取说明：${tr.durationNote}`;
  mkdirSync(cfg.outDir, { recursive: true });
  const safeName = title.replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, '_').slice(0, 40) || 'media';
  const outPath = join(cfg.outDir, `media-summary-${safeName}-${timestampSlug()}.md`);
  writeFileSync(outPath, markdown, 'utf8');
  const transcriptPath = join(cfg.outDir, `media-transcript-${safeName}-${timestampSlug()}.txt`);
  writeFileSync(transcriptPath, tr.transcript, 'utf8');
  return { ...tr, markdown, outPath, transcriptPath };
}

export const apply = (ctx, config = {}, deps = {}) => {
  const cfg = resolveSettings(config);
  const registry = ctx.get('tools');
  const base = { type: 'object', additionalProperties: false };
  const params = {
    ...base,
    properties: {
      file_path: { type: 'string', description: 'Absolute local path of audio/video (mp3/wav/m4a/ogg/mp4/mov/mkv/webm...).' },
      language: { type: 'string', description: 'Optional language hint, e.g. zh, en' },
      title: { type: 'string' },
    },
    required: ['file_path'],
  };
  registry.register({
    name: 'media_transcribe',
    description: 'Transcribe a local audio or video file to text (uses ffmpeg to extract audio + configured ASR). Returns transcript saved as a txt file. Use when user sends an audio/video file and wants 转写/字幕.',
    parameters: params,
    output: textOutput(),
    execute: async (args) => {
      const tr = await transcribeMedia(cfg, args ?? {});
      mkdirSync(cfg.outDir, { recursive: true });
      const safeName = (tr.path.split(/[\\/]/).pop() || 'media').replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, '_').slice(0, 40);
      const outPath = join(cfg.outDir, `media-transcript-${safeName}-${timestampSlug()}.txt`);
      writeFileSync(outPath, tr.transcript, 'utf8');
      return { text: `【音视频转写】${tr.path}（时长 ${tr.duration ? fmtTime(tr.duration) : '未知'}）${tr.durationNote ? '\n⚠️ ' + tr.durationNote : ''}\n${tr.transcript.slice(0, 6000)}${tr.truncated ? '\n…（已截断）' : ''}\n\n转写稿已保存：${outPath}` };
    },
  });
  registry.register({
    name: 'media_summarize',
    description: 'Transcribe a local audio or video file and produce an AI summary with key points and approximate chapter timestamps; exports a Markdown file. Use when user says 帮我总结这个视频/音频.',
    parameters: { ...params, properties: { ...params.properties, send_file: { type: 'boolean', description: 'Send exported Markdown to current QQ chat' } } },
    output: textOutput(),
    execute: async (args, exec) => {
      const r = await summarizeMedia(ctx, cfg, args ?? {});
      let sent = '';
      if (args?.send_file && deps.mediaSender?.sendFile) {
        const target = deps.resolveTarget?.(exec?.agent);
        if (target?.targetId) {
          try { await deps.mediaSender.sendFile(target, r.outPath); sent = '\n已发送 Markdown 摘要文件到当前会话。'; }
          catch (err) { sent = `\n发送文件失败：${err instanceof Error ? err.message : String(err)}`; }
        }
      }
      return { text: `${r.markdown}\n\n---\n摘要文件：${r.outPath}\n转写稿：${r.transcriptPath}${sent}` };
    },
  });
  ctx.logger?.info?.(`[qqbot-media-insight] 已注册音视频转写与摘要工具（outDir=${cfg.outDir}）`);
};
export const __testing = { resolveSettings, transcribeMedia, summarizeMedia, splitIntoChapters };
