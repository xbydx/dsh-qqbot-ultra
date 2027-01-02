/**
 * asr — 语音消息转文字（入站语音识别）。
 *
 * 工具 voice_transcribe({ file_path | url, language? })：
 *   1. 下载/读取音频（QQ 语音一般是 silk，也可能是 amr/mp3/wav/m4a/ogg）
 *   2. silk → 用可选依赖 silk-wasm 解码成 24k PCM 并封装 WAV；其它格式交给 ffmpeg 转 16k 单声道 WAV
 *   3. POST 到 OpenAI 兼容的 /audio/transcriptions 接口（如硅基流动 SenseVoice、Whisper 等）
 *   4. 返回识别文本（并写一份同名 .txt 旁路文件）
 *
 * 配置（extras.asr）：
 *   baseUrl   接口根地址，如 https://api.siliconflow.cn/v1（也可用环境变量 QQ_ASR_API_BASE）
 *   apiKey    API Key（也可用环境变量 QQ_ASR_API_KEY）
 *   model     识别模型，默认 FunAudioLLM/SenseVoiceSmall
 *   ffmpegPath  ffmpeg 可执行文件（默认由 runtime-tools 探测本机外部安装的 ffmpeg，也可在此或设置页指定路径）
 *   outDir / timeoutMs / maxMB
 */
import { execFile } from '../../process/child-processes.js';
import { existsSync, mkdirSync, rm, statSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { resolveFfmpegPath } from '../../shared/runtime-tools.js';

export const name = 'qqbot-asr-tool';
export const inject = ['tools'];

const TAG = '[qqbot-asr-tool]';
const execFileAsync = promisify(execFile);

function expandHome(p) {
  const s = String(p ?? '').trim();
  if (s === '~') return process.env.USERPROFILE || process.env.HOME || s;
  if (s.startsWith('~/') || s.startsWith('~\\')) return join(expandHome('~'), s.slice(2));
  return s;
}

export function resolveSettings(config) {
  const raw = config && typeof config === 'object' ? config : {};
  return {
    baseUrl: String(raw.baseUrl ?? process.env.QQ_ASR_API_BASE ?? '').trim().replace(/\/+$/, ''),
    apiKey: String(raw.apiKey ?? process.env.QQ_ASR_API_KEY ?? '').trim(),
    model: String(raw.model ?? 'FunAudioLLM/SenseVoiceSmall').trim(),
    ffmpeg: resolveFfmpegPath(String(raw.ffmpegPath ?? ''), String(raw.decoderFfmpegPath ?? '')),
    outDir: resolve(expandHome(raw.outDir ?? join(process.cwd(), 'downloads', 'voice'))),
    timeoutMs: Math.max(5000, Number(raw.timeoutMs ?? 120_000)),
    maxMB: Math.max(1, Number(raw.maxMB ?? 30)),
  };
}

/** PCM16LE 单声道 → WAV 头 */
export function wavFromPcm(pcm, sampleRate) {
  const header = Buffer.alloc(44);
  const dataSize = pcm.length;
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, pcm]);
}

async function ensureDir(dir) { mkdirSync(dir, { recursive: true }); }

async function downloadToFile(url, dest, maxBytes, timeoutMs) {
  const parsed = new URL(url);
  if (!/^https?:$/.test(parsed.protocol)) throw new Error('voice_transcribe: 只支持 http/https 链接');
  const resp = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!resp.ok) throw new Error(`voice_transcribe: 下载失败 HTTP ${resp.status}`);
  const len = Number(resp.headers.get('content-length') || 0);
  if (len && len > maxBytes) throw new Error(`voice_transcribe: 音频超过 ${Math.round(maxBytes / 1024 / 1024)}MB`);
  const buf = Buffer.from(await resp.arrayBuffer());
  if (buf.length > maxBytes) throw new Error(`voice_transcribe: 音频超过 ${Math.round(maxBytes / 1024 / 1024)}MB`);
  await writeFile(dest, buf);
}

async function runFfmpeg(cfg, args) {
  if (!cfg.ffmpeg) {
    throw new Error('voice_transcribe: 未检测到外部安装的 FFmpeg，该音频格式无法直接转为识别所需 WAV。请先安装 FFmpeg 并加入 PATH（Windows：winget install --id Gyan.FFmpeg -e；macOS：brew install ffmpeg；Ubuntu/Debian：sudo apt-get install -y ffmpeg），或在「格式转换与解码 → 自定义 ffmpeg 路径（全局统一）」填写路径。提示：QQ 的 SILK 语音条可直接用内置 silk-wasm 解码，不依赖 FFmpeg。');
  }
  try {
    await execFileAsync(cfg.ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', ...args], { timeout: cfg.timeoutMs, maxBuffer: 4 * 1024 * 1024 });
  } catch (err) {
    const stderr = err?.stderr ? String(err.stderr).trim().slice(0, 300) : '';
    throw new Error(`voice_transcribe: ffmpeg 转码失败（${stderr || (err instanceof Error ? err.message : String(err))}）`);
  }
}

/**
 * 把任意音频转成可上传的 wav/pcm 文件；返回 { path, cleanup }。
 * silk 优先用 silk-wasm 解码（ffmpeg 大多不带 silk 解码器），失败再退回 ffmpeg。
 */
export async function toWav(cfg, src, workDir) {
  const ext = extname(src).toLowerCase();
  await ensureDir(workDir);
  const stem = `asr-${Date.now()}-${randomUUID().slice(0, 6)}`;
  const wav = join(workDir, `${stem}.wav`);

  if (ext === '.wav' || ext === '.mp3' || ext === '.m4a' || ext === '.ogg' || ext === '.oga' || ext === '.flac' || ext === '.opus' || ext === '.aac' || ext === '.webm') {
    return { path: src, cleanup: [] };
  }
  if (ext === '.silk' || ext === '.slk' || ext === '.silk3') {
    try {
      const { loadSilk } = await import('../decoder/silk.js');
      const mod = await loadSilk();
      const bytes = await readFile(src);
      const decoded = await mod.decode(bytes, 24000);
      const pcm = Buffer.from(decoded.data);
      await writeFile(wav, wavFromPcm(pcm, 24000));
      return { path: wav, cleanup: [wav] };
    } catch (err) {
      if (/SILK 编解码组件缺失/.test(String(err?.message || ''))) {
        throw new Error('voice_transcribe: 插件内置 silk-wasm 文件缺失，请重新安装插件（无需另装第三方软件）');
      }
      // 解码失败继续尝试 ffmpeg
    }
  }
  // amr / silk 兜底 或其它未知格式：ffmpeg 转 16k 单声道 wav
  await runFfmpeg(cfg, ['-i', src, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav]);
  if (!existsSync(wav)) throw new Error('voice_transcribe: 转码后没有生成文件');
  return { path: wav, cleanup: [wav] };
}

export async function transcribe(cfg, args) {
  const language = typeof args?.language === 'string' && args.language.trim() ? args.language.trim() : '';
  await ensureDir(cfg.outDir);
  const maxBytes = cfg.maxMB * 1024 * 1024;
  let src;
  let cleanupSrc = false;
  let workDir = cfg.outDir;
  const urlArg = String(args?.url ?? '').trim();
  const pathArg = String(args?.file_path ?? '').trim();
  if (pathArg) {
    src = resolve(expandHome(pathArg));
    if (!existsSync(src)) throw new Error(`voice_transcribe: 找不到音频文件 ${src}`);
  } else if (urlArg) {
    const guess = extname(new URL(urlArg).pathname).toLowerCase() || '.silk';
    src = join(cfg.outDir, `dl-${Date.now()}-${randomUUID().slice(0, 6)}${guess}`);
    await downloadToFile(urlArg, src, maxBytes, cfg.timeoutMs);
    cleanupSrc = true;
  } else {
    throw new Error('voice_transcribe: 需要 file_path 或 url');
  }
  if (statSync(src).size > maxBytes) throw new Error(`voice_transcribe: 音频超过 ${Math.round(maxBytes / 1024 / 1024)}MB`);

  const converted = await toWav(cfg, src, workDir);
  try {
    if (!cfg.baseUrl || !cfg.apiKey) {
      throw new Error('voice_transcribe: 未配置 ASR 接口，请在 extras.asr 里设置 baseUrl / apiKey（OpenAI 兼容的 /audio/transcriptions）');
    }
    const data = new Uint8Array(await readFile(converted.path));
    const form = new FormData();
    form.append('model', cfg.model);
    form.append('file', new Blob([data], { type: 'audio/wav' }), basename(converted.path).replace(/\.[^.]+$/, '.wav'));
    if (language) form.append('language', language);
    const resp = await fetch(`${cfg.baseUrl}/audio/transcriptions`, {
      method: 'POST', headers: { authorization: `Bearer ${cfg.apiKey}` }, body: form, signal: AbortSignal.timeout(cfg.timeoutMs),
    });
    const raw = await resp.text();
    if (!resp.ok) {
      let detail = raw.slice(0, 300);
      try { const j = JSON.parse(raw); detail = j?.error?.message ?? j?.message ?? detail; } catch { /* 保持原文 */ }
      throw new Error(`voice_transcribe: 接口返回 HTTP ${resp.status}：${detail}`);
    }
    let text = '';
    try {
      const j = JSON.parse(raw);
      text = String(j?.text ?? j?.result ?? j?.transcription ?? '').trim();
    } catch {
      text = raw.trim();
    }
    if (!text) throw new Error('voice_transcribe: 接口没有返回识别文本');
    const sidecar = `${converted.path.replace(/\.[^.]+$/, '')}.txt`;
    try { await writeFile(sidecar, text, 'utf8'); } catch { /* 旁路文件失败不影响主流程 */ }
    return { text, audio: converted.path, model: cfg.model };
  } finally {
    for (const f of converted.cleanup) { try { await rm(f, { force: true }); } catch { /* 忽略清理失败 */ } }
    if (cleanupSrc) { try { await rm(src, { force: true }); } catch { /* 忽略清理失败 */ } }
  }
}

const PARAMS = {
  type: 'object',
  properties: {
    file_path: { type: 'string', description: '本地音频绝对路径（QQ 语音消息下载后位于 ~/.dsh-qqbot/media，常见为 .silk/.amr/.mp3）。' },
    url: { type: 'string', description: '或直接给音频链接（http/https）。' },
    language: { type: 'string', description: '可选语言提示，如 zh、en、yue、ja。' },
  },
  additionalProperties: false,
};

export const apply = (ctx, config = {}) => {
  const registry = ctx.get('tools');
  if (typeof registry?.register !== 'function') {
    ctx.logger?.warn(`${TAG} tools 服务不可用，工具未注册`);
    return;
  }
  const cfg = resolveSettings(config);
  registry.register({
    name: 'voice_transcribe',
    description: 'Transcribe a voice/audio message to text (speech-to-text). Handles QQ voice files (.silk/.amr) and common audio formats (wav/mp3/m4a/ogg/flac). Use this when a voice message arrives without text, or when the user asks what was said in an audio file.',
    parameters: PARAMS,
    output: {
      schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
      render: (_args, value) => [{ type: 'text', text: value.text }],
    },
    execute: async (args) => {
      const r = await transcribe(cfg, args ?? {});
      return { text: `语音转写结果：\n${r.text}` };
    },
  });
  const ready = `${TAG} voice_transcribe 已注册（model=${cfg.model}${cfg.baseUrl ? '' : '，尚未配置 baseUrl/apiKey'}）`;
  console.log(ready);
  ctx.logger?.info(ready);
};

export const __testing = { resolveSettings, toWav, transcribe, wavFromPcm };