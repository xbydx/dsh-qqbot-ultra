// Lower-level building blocks shared by the tool handlers: text helpers,
// external-process execution, style/BGM catalogs and LLM stream collection.
import { execFile } from '../../process/child-processes.js'
import { readFile, readdir, stat } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { BlockAssembler, createUserMessage } from '@deepseek-ai/dsh-llm'

export const PLUGIN_ID = 'qqbot-video-tool'

/** Strip newlines and surrounding blanks from any user- or model-supplied text. */
export function flatten(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

/** Clamp a numeric-ish value into [lo, hi], using `fallback` for missing/zero input. */
export function clampNumber(raw, fallback, lo, hi) {
  return Math.min(hi, Math.max(lo, Number(raw) || fallback))
}

/** Lowercase, filename-safe fragment (Latin + CJK kept) used in work-dir names. */
export function slugify(value) {
  const cleaned = flatten(value)
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  return cleaned === '' ? 'video' : cleaned
}

/**
 * Run an executable and buffer its stdout. On non-zero exit or spawn error the
 * rejected Error includes the last 500 characters of stderr for diagnosis.
 */
export function run(command, argv, timeoutMs, extraEnv) {
  return new Promise((resolve, reject) => {
    const options = { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, windowsHide: true, env: { ...process.env, ...(extraEnv || {}) } }
    execFile(command, argv, options, (failure, stdout, stderr) => {
      if (!failure) {
        resolve(String(stdout))
        return
      }
      const tail = stderr ? ` | ${String(stderr).slice(-500)}` : ''
      reject(new Error(`${failure.message}${tail}`.includes('ENOENT') ? '外部工具未找到（请确认 Node 脚本或外部 FFmpeg 路径已安装并在 PATH 中；可在「格式转换与解码 → 自定义 ffmpeg 路径（全局统一）」指定 FFmpeg 路径）' : `${failure.message}${tail}`))
    })
  })
}

/** Parse the JSON object printed on the final stdout line of a helper script. */
export function parseTrailingJson(stdout) {
  const lines = String(stdout).trim().split('\n')
  return JSON.parse(lines.at(-1))
}

/* ------------------------------- LLM bridge ------------------------------ */

function describeFailure(finish) {
  if (!finish) return null
  if (finish.kind === 'error') return finish.error ?? finish
  if (finish.kind === 'aborted') return new Error('aborted')
  return null
}

/** Concatenate the text blocks produced by one streaming completion. */
export async function completeText(llm, request) {
  const assembler = new BlockAssembler()
  for await (const chunk of llm.stream(request)) assembler.push(chunk)
  const failed = describeFailure(assembler.finish)
  if (failed) throw failed
  return assembler.blocks()
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n')
}

/** A user-role message attributed to this plugin rather than to the human. */
export function pluginMessage(parts) {
  const content = typeof parts === 'string' ? [{ type: 'text', text: parts }] : parts
  return createUserMessage({ content, source: { kind: 'plugin', plugin: PLUGIN_ID } })
}

/** Combine the caller's cancellation signal with our own timeout. */
export function withTimeout(signal, timeoutMs) {
  return AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
}

/* ------------------------------ Style packs ------------------------------ */

async function collectMarkdown(dir) {
  const files = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const located = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...await collectMarkdown(located))
    else if (entry.isFile() && extname(entry.name).toLowerCase() === '.md') files.push(located)
  }
  return files
}

/**
 * Build an index over `<styleRoot>/**\/*.md`. File stems such as
 * "B3_Cyberpunk" or "Z2 水墨" split into an id and a display name; the
 * immediate parent folder is kept as the category.
 */
export function createStyleIndex(styleRoot) {
  let pending
  async function load() {
    if (!styleRoot) return []
    const files = await collectMarkdown(styleRoot)
    return files.map((file) => {
      const stem = basename(file, '.md')
      const parts = stem.match(/^([A-Za-z]\d+)[_\s-]*(.*)$/)
      return {
        id: parts?.[1] || stem,
        name: parts?.[2] || stem,
        dir: basename(dirname(file)),
        file,
      }
    })
  }
  const index = () => (pending ??= load())
  return {
    index,
    async find(query) {
      const needle = flatten(query).toLowerCase()
      if (!needle) return null
      const entries = await index()
      return entries.find((entry) => entry.id.toLowerCase() === needle)
        ?? entries.find((entry) => [entry.id, entry.name, entry.dir]
          .some((field) => field.toLowerCase().includes(needle)))
        ?? null
    },
  }
}

/** Prompt section of a style file ("## 风格提示词" heading onwards), max 5000 chars. */
export async function readStylePrompt(style) {
  if (!style) return ''
  let text = await readFile(style.file, 'utf8')
  const heading = text.indexOf('## 风格提示词')
  if (heading !== -1) text = text.slice(heading + '## 风格提示词'.length)
  return flatten(text).slice(0, 5000)
}

/* -------------------------------- BGM pack ------------------------------- */

/** Scan `<bgmRoot>/<folder>/*.mp3`. A missing or unreadable pack is simply empty. */
export async function createTrackList(bgmRoot) {
  if (!bgmRoot) return []
  const tracks = []
  try {
    for (const folder of await readdir(bgmRoot, { withFileTypes: true })) {
      if (!folder.isDirectory()) continue
      const folderPath = join(bgmRoot, folder.name)
      for (const entry of await readdir(folderPath, { withFileTypes: true })) {
        if (entry.isFile() && /\.mp3$/i.test(entry.name)) {
          tracks.push({
            name: basename(entry.name, '.mp3'),
            dir: folder.name,
            file: join(folderPath, entry.name),
          })
        }
      }
    }
  } catch {
    // no BGM pack installed
  }
  return tracks
}

/** A literal file path wins; then exact track name; then a loose name/folder hit. */
export async function locateTrack(tracks, query) {
  const needle = flatten(query).toLowerCase()
  if (!needle) return null
  try {
    if ((await stat(needle)).isFile()) return needle
  } catch {
    // not a path on disk
  }
  const exact = tracks.find((track) => track.name.toLowerCase() === needle)
  if (exact) return exact.file
  return tracks.find((track) => track.name.toLowerCase().includes(needle)
    || track.dir.toLowerCase().includes(needle))?.file ?? null
}

/* ------------------------------ Media helpers ---------------------------- */

/** Extract the HTML document from a model reply: first code fence, then doctype bounds. */
export function htmlFromReply(reply) {
  let text = String(reply ?? '')
  const fenced = text.match(/```(?:html)?\s*([\s\S]*?)```/i)
  if (fenced) text = fenced[1]
  const start = text.search(/<!doctype html|<html[\s>]/i)
  if (start > 0) text = text.slice(start)
  const end = text.lastIndexOf('</html>')
  if (end >= 0) text = text.slice(0, end + 7)
  return text.trim()
}

/** Pixel dimensions for the aspect labels accepted by make_video. */
export function dimensionsFor(aspect) {
  const portrait = aspect === '9:16' || aspect === 'vertical' || aspect === '竖屏'
  const square = aspect === '1:1' || aspect === 'square' || aspect === '方形'
  if (portrait) return { w: 1080, h: 1920 }
  if (square) return { w: 1080, h: 1080 }
  return { w: 1920, h: 1080 }
}

/** Even cut points for the 3..8 scenes implied by paragraph count. */
export function evenlySpacedCuts(source, duration) {
  const paragraphs = String(source || '').split(/\n+/).filter(Boolean).length
  const sceneCount = Math.min(Math.max(paragraphs, 3), 8)
  const cuts = []
  for (let scene = 1; scene < sceneCount; scene += 1) {
    cuts.push(Number(((scene * duration) / sceneCount).toFixed(2)))
  }
  return cuts
}
