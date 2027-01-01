// qqbot-video-tool — builds a short code-animation video from a brief/script.
//
// The shape of the pipeline is: resolve a style + BGM from local packs, ask the
// model for one self-contained canvas page, add a soundtrack (synthetic bed,
// Edge TTS narration, or both), then hand the page to the renderer helper.
// The tool surface lives in contracts.js; prompt copy in prompts.js; the
// catalog/process/LLM plumbing in library.js.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { qcFrames, synthAudioBed } from './video-helpers.mjs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { BGM_KEYWORDS, TOOL_DECLARATIONS } from './contracts.js'
import { animationPrompt, critiquePrompt, storyboardPrompt } from './prompts.js'
import {
  completeText, createStyleIndex, createTrackList, dimensionsFor, evenlySpacedCuts,
  flatten, htmlFromReply, locateTrack, parseTrailingJson, pluginMessage, readStylePrompt,
  run, slugify, withTimeout,
} from './library.js'
import { fallbackPage } from './fallback-page.js'

export const name = 'qqbot-video-tool'
export const inject = ['tools', 'llm']

const HERE = dirname(fileURLToPath(import.meta.url))

/** Where each helper lives unless an env var or plugin config redirects it. */
const DEFAULT_ROUTES = {
  renderer: process.env.QQBOT_VIDEO_RENDERER || join(HERE, 'video-render.mjs'),
  preview: process.env.QQBOT_VIDEO_PREVIEW || join(HERE, 'video-preview.mjs'),
  // v0.52.1：视频 QC 与环境音床改为插件内置 JS；旁白改为内置 msedge-tts，不再依赖 Python / edge-tts CLI
  audioMix: process.env.QQBOT_VIDEO_MIX || join(HERE, 'mix-audio.mjs'),
  styleRoot: process.env.QQBOT_VIDEO_STYLE_ROOT || '',
  bgmRoot: process.env.QQBOT_BGM_ROOT || '',
}

const AUDIO_CHOICES = ['bed', 'voice', 'both', 'none']
const CANVAS_TAG = /<canvas[\s>]/i
const SCRIPT_TAG = /<script[\s>]/i
const SEEK_HOOK = /window\.__seek\s*=|function\s+__seek\s*\(/
const NARRATOR = { voice: 'zh-CN-XiaoyiNeural', rate: '+5%' }
const MAX_SPOKEN_CHARS = 600
const MAX_SHEET_BYTES = 12 * 1024 * 1024
const FAILURE_TAIL = 500

/** Merge plugin config over env-derived routes; every value becomes concrete. */
function resolveSettings(config) {
  const pick = (given, fallback) => (given === undefined ? fallback : String(given))
  return {
    provider: String(config.provider ?? 'zhipu'),
    model: String(config.model ?? 'aliyun/deepseek-v4.1-flash-1017'),
    maxTokens: Number(config.maxTokens ?? 16000),
    timeoutMs: Number(config.timeoutMs ?? 240000),
    outDir: String(config.outDir ?? join(homedir(), '.dsh', 'qqbot-settings', 'videos')),
    visionProvider: String(config.visionProvider ?? 'zhipu'),
    visionModel: String(config.visionModel ?? 'aliyun/qwen3-vl-plus'),
    styleRoot: pick(config.styleRoot, DEFAULT_ROUTES.styleRoot),
    bgmRoot: pick(config.bgmRoot, DEFAULT_ROUTES.bgmRoot),
    renderer: String(config.renderer ?? DEFAULT_ROUTES.renderer),
    preview: String(config.preview ?? DEFAULT_ROUTES.preview),
    audioMix: String(config.audioMix ?? DEFAULT_ROUTES.audioMix),
    ffmpegPath: String(config.ffmpegPath || config.decoderFfmpegPath || '').trim(),
  }
}

/** Exported entry point: registers the six tools when the host provides tools+llm. */
export function apply(ctx, config = {}) {
  const tools = ctx.get('tools')
  const llm = ctx.get('llm')
  if (!tools?.register || !llm) {
    ctx.logger?.warn('[qqbot-video-tool] tools/llm 不可用，工具未注册')
    return
  }
  const cfg = resolveSettings(config)
  const attachments = ctx.get('attachments')
  const styles = createStyleIndex(cfg.styleRoot)

  /** Node helpers are scripts; run them with the very interpreter hosting us. */
  const nodeHelper = (script, argv, timeoutMs) => run(process.execPath, [script, ...argv], timeoutMs, cfg.ffmpegPath ? { FFMPEG_BIN: cfg.ffmpegPath } : undefined)

  async function generate(execution, prompt, maxTokens) {
    return completeText(llm, {
      provider: cfg.provider,
      model: cfg.model,
      messages: [pluginMessage(prompt)],
      maxTokens,
      signal: withTimeout(execution.signal, cfg.timeoutMs),
    })
  }

  /** Synthesize narration (at most 600 flattened characters) into `outMp3` using built-in msedge-tts. */
  async function narrate(text, outMp3) {
    const spoken = flatten(text).slice(0, MAX_SPOKEN_CHARS)
    if (!spoken) return null
    const msedge = await import('msedge-tts')
    const { MsEdgeTTS, OUTPUT_FORMAT } = msedge
    const tts = new MsEdgeTTS({ connectionTimeoutMs: 20000, synthesisTimeoutMs: 60000 })
    try {
      await tts.setMetadata(NARRATOR.voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3)
      const { audioStream } = tts.toStream(spoken, { rate: NARRATOR.rate, pitch: '+0Hz', volume: '+0%' })
      await pipeline(audioStream, createWriteStream(outMp3))
    } finally {
      try { tts.close() } catch { /* ignore */ }
    }
    return outMp3
  }

  /** Optional vision pass over the contact sheet; any failure means "no notes". */
  async function reviewSheet(imagePath, signal) {
    if (!attachments?.saveImage) return ''
    const bytes = await readFile(imagePath)
    if (bytes.length > MAX_SHEET_BYTES) return ''
    const attachment = await attachments.saveImage({
      data: new Uint8Array(bytes),
      mediaType: 'image/jpeg',
      name: 'video-preview.jpg',
    })
    const request = createUserMessage({
      content: [{ type: 'image', attachment }, { type: 'text', text: critiquePrompt() }],
      source: { kind: 'plugin', plugin: 'qqbot-video-tool' },
    })
    return completeText(llm, {
      provider: cfg.visionProvider,
      model: cfg.visionModel,
      messages: [request],
      maxTokens: 300,
      signal,
    })
  }

  /** QC frames via built-in JS helper; null when the helper fails or reports no frames. */
  async function frameQuality(framesDir, fps = 30) {
    if (!framesDir) return null
    try {
      const report = await qcFrames(framesDir, fps)
      return report?.ok ? report : null
    } catch {
      return null
    }
  }

  /* ------------------------------------------------------------------ */
  /* video_styles                                                         */
  /* ------------------------------------------------------------------ */

  async function listStyles(args) {
    const needle = flatten(args.query).toLowerCase()
    const entries = await styles.index()
    if (!needle) {
      const perFolder = new Map()
      entries.forEach((entry) => perFolder.set(entry.dir, (perFolder.get(entry.dir) || 0) + 1))
      const summary = [...perFolder].map(([folder, count]) => `- ${folder}: ${count}`).join('\n')
      return {
        text: `【代码动画风格】共 ${entries.length} 种\n${summary}\n\n想看某类就传 query，例如 赛博朋克 / 水墨 / 粒子 / 漫画。`,
      }
    }
    const limit = Math.min(Math.max(Number(args.limit) || 10, 1), 30)
    const matches = entries
      .filter((entry) => `${entry.id} ${entry.name} ${entry.dir}`.toLowerCase().includes(needle))
      .slice(0, limit)
    if (!matches.length) return { text: `没有找到匹配「${args.query}」的风格。` }
    const rows = matches.map((entry) => `- ${entry.id} ｜ ${entry.name} ｜ ${entry.dir}`).join('\n')
    return { text: `【代码动画风格】匹配「${args.query}」\n${rows}\n\n把 ID 传给 make_video(style=...)。` }
  }

  /* ------------------------------------------------------------------ */
  /* bgm_list                                                             */
  /* ------------------------------------------------------------------ */

  async function listBgm(args) {
    const needle = flatten(args.query).toLowerCase()
    const tracks = await createTrackList(cfg.bgmRoot)
    const alias = BGM_KEYWORDS.find((entry) => entry.pattern.test(needle))?.folder || ''
    let chosen
    if (alias) chosen = tracks.filter((track) => track.dir === alias)
    else if (needle) chosen = tracks.filter((track) => `${track.name} ${track.dir}`.toLowerCase().includes(needle))
    else chosen = tracks
    if (!chosen.length) return { text: needle ? `没有匹配「${args.query}」的 BGM。` : 'BGM 目录为空。' }

    const folders = new Map()
    chosen.forEach((track) => {
      if (!folders.has(track.dir)) folders.set(track.dir, [])
      folders.get(track.dir).push(track.name)
    })
    const blocks = [...folders].map(([folder, names]) =>
      `## ${folder}\n${names.map((title) => `- ${title}`).join('\n')}`)
    return { text: `【本地 BGM】\n${blocks.join('\n')}\n\n把名字传给 make_video(music="...")。` }
  }

  /* ------------------------------------------------------------------ */
  /* video_plan                                                           */
  /* ------------------------------------------------------------------ */

  async function planVideo(args, execution) {
    const brief = flatten(args.brief)
    if (!brief) throw new Error('video_plan: brief 不能为空')
    const seconds = Math.min(Math.max(Number(args.duration) || 30, 6), 90)
    let data = args.data
    if (!data && args.data_file) data = JSON.parse(await readFile(String(args.data_file), 'utf8'))

    const prompt = storyboardPrompt({ brief, data, seconds })
    const reply = await generate(execution, prompt, 6000)
    const braced = reply.match(/\{[\s\S]*\}/)
    if (!braced) throw new Error('video_plan: 模型没有返回 JSON')
    let plan
    try {
      plan = JSON.parse(braced[0])
    } catch (failure) {
      throw new Error(`video_plan: JSON 解析失败: ${failure.message}`)
    }
    if (!Array.isArray(plan.chapters) || plan.chapters.length === 0) {
      throw new Error('video_plan: chapters 为空')
    }
    return { text: JSON.stringify(plan, null, 2) }
  }

  /* ------------------------------------------------------------------ */
  /* video_preview                                                        */
  /* ------------------------------------------------------------------ */

  async function previewVideo(args) {
    const htmlPath = String(args.html || '').trim()
    if (!htmlPath) throw new Error('video_preview: html 不能为空')
    const seconds = Math.min(Math.max(Number(args.duration) || 12, 2), 90)
    const sheet = join(cfg.outDir, `${Date.now()}-preview.jpg`)
    const stdout = await nodeHelper(cfg.preview, [
      '--html', htmlPath, '--out', sheet, '--duration', String(seconds),
    ], 120000)
    const report = parseTrailingJson(stdout)
    if (!report?.ok) throw new Error(`video_preview: ${report?.error || 'failed'}`)
    return { path: String(report.path), frames: 9, framesDir: String(report.framesDir || '') }
  }

  /* ------------------------------------------------------------------ */
  /* make_video                                                           */
  /* ------------------------------------------------------------------ */

  /** Load a text side-input (spec_file / html_path) with a named error. */
  async function readTextInput(path, label) {
    try {
      return (await readFile(String(path), 'utf8')).trim()
    } catch (failure) {
      throw new Error(`读取 ${label} 失败: ${failure.message}`)
    }
  }

  async function readJsonInput(path) {
    try {
      return JSON.parse(await readFile(String(path), 'utf8'))
    } catch (failure) {
      throw new Error(`读取 data_file 失败: ${failure.message}`)
    }
  }

  /** Build the soundtrack for a prepared work directory; '' means silent. */
  async function produceAudio({ directory, seconds, cuts, mode, musicPath, voiceWanted, narrationText, logger }) {
    try {
      let bed = ''
      let voice = ''
      if (musicPath) bed = musicPath
      else if (mode === 'bed' || mode === 'both') {
        bed = join(directory, 'bed.wav')
        synthAudioBed(seconds, cuts, bed)
      }
      if (mode === 'voice' || mode === 'both' || voiceWanted) {
        voice = join(directory, 'voice.mp3')
        await narrate(narrationText, voice)
      }
      if (bed && voice) {
        const mixed = join(directory, 'audio.m4a')
        await nodeHelper(cfg.audioMix, [
          '--bed', bed, '--voice', voice, '--out', mixed, '--bed-volume', musicPath ? '0.32' : '0.55',
        ], 60000)
        return mixed
      }
      return bed || voice || ''
    } catch (failure) {
      logger?.warn?.(`[qqbot-video-tool] 音频生成失败，视频静音: ${failure instanceof Error ? failure.message : String(failure)}`)
      return ''
    }
  }

  async function makeVideo(args, execution) {
    const brief = flatten(args.brief)
    const script = flatten(args.script)
    let spec = String(args.spec ?? '').trim()
    if (!spec && args.spec_file) spec = await readTextInput(args.spec_file, 'spec_file')
    let data = args.data
    if (!data && args.data_file) data = await readJsonInput(args.data_file)
    const dataText = data ? JSON.stringify(data, null, 2) : ''

    if (!brief && !script && !spec && !args.html && !args.html_path) {
      throw new Error('make_video: 需要 brief、script、spec、html 或 html_path')
    }

    const seconds = Math.min(Math.max(Number(args.duration) || 12, 6), 90)
    const { w, h } = dimensionsFor(args.aspect)
    const style = args.style ? await styles.find(args.style) : null
    const styleLabel = style ? `${style.id} ${style.name}` : 'default'

    const givenCuts = Array.isArray(args.cuts) && args.cuts.length
      ? args.cuts.map(Number).filter((point) => Number.isFinite(point) && point > 0 && point < seconds).sort((a, b) => a - b)
      : null
    const cuts = givenCuts ?? evenlySpacedCuts(script || spec || brief, seconds)
    const audioMode = AUDIO_CHOICES.includes(args.audio) ? args.audio : (args.voice ? 'both' : 'bed')

    let musicPath = null
    if (args.music) {
      musicPath = await locateTrack(await createTrackList(cfg.bgmRoot), args.music)
      if (!musicPath) ctx.logger?.warn?.(`[qqbot-video-tool] 没找到 BGM: ${args.music}`)
    }

    const workDir = join(cfg.outDir, `${Date.now()}-${slugify(style?.id || spec || brief).slice(0, 20)}`)
    await mkdir(workDir, { recursive: true })
    const htmlPath = join(workDir, 'index.html')

    let html = String(args.html ?? '').trim()
    if (!html && args.html_path) html = await readTextInput(args.html_path, 'html_path')

    let fromModel = false
    let rawReply = ''
    if (!html) {
      const prompt = animationPrompt({
        content: spec || script || brief,
        data: dataText,
        seconds,
        style: await readStylePrompt(style),
        cuts,
        width: w,
        height: h,
      })
      rawReply = await generate(execution, prompt, cfg.maxTokens)
      fromModel = true
      await writeFile(join(workDir, 'raw.txt'), rawReply, 'utf8').catch(() => {})
      html = htmlFromReply(rawReply)
    }

    const runnable = CANVAS_TAG.test(html) && SCRIPT_TAG.test(html)
    const seekable = SEEK_HOOK.test(html)
    if (!runnable || (fromModel && !seekable)) {
      if (!fromModel) throw new Error('make_video: 传入的 html 里没有可运行的 <canvas> / <script>')
      ctx.logger?.warn?.(
        `[qqbot-video-tool] LLM HTML 不合格 (chars=${rawReply.length}, runnable=${runnable}, seek=${seekable})，使用内置模板`,
      )
      const basis = script || spec || brief || '小鲸视频'
      const firstLine = basis.split(/\n/).find(Boolean) || '小鲸视频'
      html = fallbackPage({
        title: flatten(firstLine).slice(0, 28),
        script: script || spec || brief,
        styleName: style ? styleLabel : '',
        duration: seconds,
        w,
        h,
      })
    }
    await writeFile(htmlPath, html, 'utf8')

    if (args.prepare_only === true) {
      return { path: htmlPath, html: htmlPath, style: styleLabel, duration: seconds, width: w, height: h }
    }

    const audio = await produceAudio({
      directory: workDir,
      seconds,
      cuts,
      mode: audioMode,
      musicPath,
      voiceWanted: Boolean(args.voice),
      narrationText: script || spec || brief,
      logger: ctx.logger,
    })

    const outFile = join(workDir, 'video.mp4')
    const renderArgs = [
      '--html', htmlPath, '--out', outFile,
      '--width', String(w), '--height', String(h), '--duration', String(seconds),
    ]
    if (audio) renderArgs.push('--audio', audio)
    const stdout = await nodeHelper(cfg.renderer, renderArgs, 600000)
    let info
    try {
      info = parseTrailingJson(stdout)
    } catch {
      throw new Error(`make_video: 渲染器返回异常：${stdout.slice(-FAILURE_TAIL)}`)
    }
    if (!info?.ok) throw new Error(`make_video: 渲染失败：${info?.error || 'unknown'}`)
    return {
      path: String(info.path),
      html: htmlPath,
      style: styleLabel,
      duration: seconds,
      width: Number(info.width) || w,
      height: Number(info.height) || h,
      qc: info.qc ?? null,
    }
  }

  /* ------------------------------------------------------------------ */
  /* video_agent                                                          */
  /* ------------------------------------------------------------------ */

  async function agentVideo(args, execution) {
    const brief = flatten(args.brief)
    if (!brief) throw new Error('video_agent: brief 不能为空')
    const seconds = Math.min(Math.max(Number(args.duration) || 30, 6), 90)

    let spec = String(args.spec ?? '').trim()
    if (!spec) spec = (await planVideo({ brief, duration: seconds, data: args.data }, execution)).text

    /** Draft: HTML only, then a contact sheet and its QC numbers. */
    const inspectDraft = async (draftSpec) => {
      const prepared = await makeVideo({
        brief, spec: draftSpec, duration: seconds, style: args.style, audio: 'none', prepare_only: true,
      }, execution)
      const preview = await previewVideo({ html: prepared.html, duration: seconds }, execution)
      return { prepared, preview, qc: await frameQuality(preview.framesDir, 30) }
    }

    let draftSpec = spec
    let draft = await inspectDraft(draftSpec)
    const notes = []
    const measured = draft.qc
    if (measured?.blackSec > 0.2) notes.push(`预览有黑屏段 ${measured.blackSec}s`)
    if (measured?.freezeSec > 1.5) notes.push(`预览有低变化/卡帧 ${measured.freezeSec}s`)

    try {
      const critique = await reviewSheet(draft.preview.path, execution.signal)
      const accepted = /^\s*PASS\s*$/i.test(critique) || /^PASS\b/i.test(critique)
      if (critique && !accepted) {
        critique.split(/\n+/).map((line) => line.trim()).filter(Boolean).slice(0, 3)
          .forEach((line) => notes.push(`视觉审查：${line}`))
      }
    } catch {
      // the vision opinion is advisory only
    }

    let qc = draft.qc
    if (notes.length) {
      draftSpec += `\n\n【上一版预览的问题，必须修掉】\n- ${notes.join('\n- ')}\n`
      draft = await inspectDraft(draftSpec)
      qc = draft.qc
    }

    const final = await makeVideo({
      brief,
      html_path: draft.prepared.html,
      duration: seconds,
      music: args.music,
      audio: args.audio ?? (args.voice ? 'both' : 'bed'),
      voice: args.voice,
    }, execution)
    return { path: final.path, html: final.html, duration: seconds, qc: final.qc ?? qc }
  }

  /* ------------------------------------------------------------------ */
  /* Wiring                                                               */
  /* ------------------------------------------------------------------ */

  const implementations = {
    video_styles: listStyles,
    bgm_list: listBgm,
    video_plan: planVideo,
    video_preview: previewVideo,
    make_video: makeVideo,
    video_agent: agentVideo,
  }

  for (const declaration of TOOL_DECLARATIONS) {
    tools.register({ ...declaration, execute: implementations[declaration.name] })
  }
  console.log(`[qqbot-video-tool] video_styles / bgm_list / video_plan / video_preview / make_video / video_agent 已注册 (${cfg.model})`)
  ctx.logger?.info('[qqbot-video-tool] video_styles / make_video 已注册')
}
