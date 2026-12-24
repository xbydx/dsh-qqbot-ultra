/**
 * qqbot-video-tool — coerce a brief or script and an optional style prompt
 * into a rendered MP4.
 *
 * Flow: pick a style pack → an LLM authors a self-contained canvas HTML page
 * → headless Chrome captures it frame by frame → ffmpeg muxes H.264 + AAC.
 * Narration (Edge TTS) and an ambient/SFX bed are optional.
 *
 * Tools registered: video_styles, bgm_list, video_plan, video_preview,
 * make_video, video_agent.
 */
import { execFile } from 'node:child_process'
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { BlockAssembler, createUserMessage } from '@deepseek-ai/dsh-llm'

export const name = 'qqbot-video-tool'
export const inject = ['tools', 'llm']

/** Helpers live next to this module, so no external scripts/ layout is needed. */
const MODULE_DIR = dirname(fileURLToPath(import.meta.url))

/** Runtime paths; env vars provide defaults, config in apply() can override. */
const paths = {
  styleRoot: process.env.QQBOT_VIDEO_STYLE_ROOT || '',
  renderer: process.env.QQBOT_VIDEO_RENDERER || join(MODULE_DIR, 'video-render.mjs'),
  edgeTts: process.env.EDGE_TTS || 'edge-tts',
  python: process.env.QQBOT_PYTHON || 'python3',
  audioBed: process.env.QQBOT_VIDEO_AUDIO || join(MODULE_DIR, 'video-audio.py'),
  audioMix: process.env.QQBOT_VIDEO_MIX || join(MODULE_DIR, 'mix-audio.mjs'),
  bgmRoot: process.env.QQBOT_BGM_ROOT || '',
  preview: process.env.QQBOT_VIDEO_PREVIEW || join(MODULE_DIR, 'video-preview.mjs'),
  qc: process.env.QQBOT_VIDEO_QC || join(MODULE_DIR, 'video-qc.py'),
}

/* ------------------------------------------------------------------ */
/* Small utilities                                                     */
/* ------------------------------------------------------------------ */

/** Collapse any run of whitespace to one space and trim. */
function oneLine(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

/** Filesystem/URL friendly token derived from free text. */
function makeSlug(text) {
  const token = oneLine(text)
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  return token || 'video'
}

/** Translate a stream terminal finish state into a thrown error, if any. */
function terminalFailure(finish) {
  if (!finish) return undefined
  if (finish.kind === 'error') return finish.error ?? finish
  if (finish.kind === 'aborted') return new Error('aborted')
  return undefined
}

/** All Markdown files beneath `root`, depth-first. */
async function markdownFiles(root) {
  const found = []
  const entries = await readdir(root, { withFileTypes: true })
  for (const entry of entries) {
    const full = join(root, entry.name)
    if (entry.isDirectory()) {
      found.push(...await markdownFiles(full))
    } else if (entry.isFile() && extname(entry.name).toLowerCase() === '.md') {
      found.push(full)
    }
  }
  return found
}

/** One-line HTML entity escaping. */
function escapeHtml(text) {
  const table = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
  return String(text ?? '').replace(/[&<>"']/g, (ch) => table[ch])
}

/* ------------------------------------------------------------------ */
/* Style pack and BGM catalog                                          */
/* ------------------------------------------------------------------ */

let catalogCache

/** Index every style Markdown file once; entries look like "B3 Cyberpunk.md". */
async function styleCatalog() {
  if (catalogCache) return catalogCache
  if (!paths.styleRoot) {
    catalogCache = []
    return catalogCache
  }
  const files = await markdownFiles(paths.styleRoot)
  catalogCache = files.map((file) => {
    const stem = basename(file, '.md')
    const parsed = stem.match(/^([A-Za-z]\d+)[_\s-]*(.*)$/)
    return {
      id: parsed?.[1] || stem,
      name: parsed?.[2] || stem,
      file,
      dir: basename(dirname(file)),
    }
  })
  return catalogCache
}

/** Exact ID wins; otherwise first entry whose id, name or folder contains the query. */
async function resolveStyle(query) {
  const needle = oneLine(query).toLowerCase()
  if (!needle) return null
  const entries = await styleCatalog()
  const byId = entries.find((entry) => entry.id.toLowerCase() === needle)
  if (byId) return byId
  return entries.find((entry) =>
    entry.id.toLowerCase().includes(needle)
    || entry.name.toLowerCase().includes(needle)
    || entry.dir.toLowerCase().includes(needle)) ?? null
}

/** Read the prompt section of a style entry, capped at 5000 characters. */
async function stylePromptOf(style) {
  if (!style) return ''
  let body = await readFile(style.file, 'utf8')
  const marker = '## 风格提示词'
  const at = body.indexOf(marker)
  if (at >= 0) body = body.slice(at + marker.length)
  return oneLine(body).slice(0, 5000)
}

/** List `<bgmRoot>/<category>/*.mp3`; a missing/unreadable root yields []. */
async function bgmCatalog() {
  const tracks = []
  if (!paths.bgmRoot) return tracks
  try {
    const categories = await readdir(paths.bgmRoot, { withFileTypes: true })
    for (const category of categories) {
      if (!category.isDirectory()) continue
      const categoryDir = join(paths.bgmRoot, category.name)
      for (const file of await readdir(categoryDir, { withFileTypes: true })) {
        if (file.isFile() && /\.mp3$/i.test(file.name)) {
          tracks.push({
            name: basename(file.name, '.mp3'),
            dir: category.name,
            file: join(categoryDir, file.name),
          })
        }
      }
    }
  } catch {
    // absent BGM pack is a normal, silent condition
  }
  return tracks
}

/** Accept an existing file path, an exact track name, or a loose name/category match. */
async function resolveMusic(query) {
  const needle = oneLine(query).toLowerCase()
  if (!needle) return null
  try {
    const info = await stat(needle)
    if (info.isFile()) return needle
  } catch {
    // not a literal path
  }
  const tracks = await bgmCatalog()
  const exact = tracks.find((track) => track.name.toLowerCase() === needle)
  if (exact) return exact.file
  const partial = tracks.find((track) =>
    track.name.toLowerCase().includes(needle) || track.dir.toLowerCase().includes(needle))
  return partial?.file ?? null
}

/* ------------------------------------------------------------------ */
/* HTML and media helpers                                              */
/* ------------------------------------------------------------------ */

/** Pull the first fenced HTML block (or the raw text) out of an LLM reply. */
function htmlFromReply(reply) {
  let text = String(reply ?? '')
  const fenced = text.match(/```(?:html)?\s*([\s\S]*?)```/i)
  if (fenced) text = fenced[1]
  const opening = text.search(/<!doctype html|<html[\s>]/i)
  if (opening > 0) text = text.slice(opening)
  const closing = text.lastIndexOf('</html>')
  if (closing >= 0) text = text.slice(0, closing + 7)
  return text.trim()
}

/** Output pixel dimensions for the three supported aspect labels. */
function frameSize(aspect) {
  if (aspect === '9:16' || aspect === 'vertical' || aspect === '竖屏') return { w: 1080, h: 1920 }
  if (aspect === '1:1' || aspect === 'square' || aspect === '方形') return { w: 1080, h: 1080 }
  return { w: 1920, h: 1080 }
}

/** Evenly spaced cut points, one per script paragraph, clamped to 3..8 scenes. */
function defaultCuts(script, duration) {
  const paragraphs = String(script || '').split(/\n+/).filter(Boolean).length
  const scenes = Math.min(Math.max(paragraphs, 3), 8)
  const points = []
  for (let index = 1; index < scenes; index += 1) {
    points.push(Number(((index * duration) / scenes).toFixed(2)))
  }
  return points
}

/** Run a command to completion; errors carry the tail of stderr. */
function callTool(command, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(`${error.message}${stderr ? ` | ${String(stderr).slice(-500)}` : ''}`))
        return
      }
      resolve(String(stdout))
    })
  })
}

/** Synthesize narration for up to 600 characters into `outMp3`. */
async function synthesizeVoice(text, outMp3, timeoutMs) {
  const spoken = oneLine(text).slice(0, 600)
  if (!spoken) return null
  await callTool(
    paths.edgeTts,
    ['--voice', 'zh-CN-XiaoyiNeural', '--rate', '+5%', '--text', spoken, '--write-media', outMp3],
    timeoutMs,
  )
  return outMp3
}

/** Parse the trailing JSON line emitted by a renderer/preview helper. */
function lastJsonLine(stdout) {
  const lines = String(stdout).trim().split('\n')
  return JSON.parse(lines[lines.length - 1])
}

/**
 * Collect all assistant text from one streaming LLM call.
 * Throws if the stream terminates with an error or abort.
 */
async function collectCompletion(llm, request) {
  const assembler = new BlockAssembler()
  for await (const chunk of llm.stream(request)) assembler.push(chunk)
  const failure = terminalFailure(assembler.finish)
  if (failure) throw failure
  return assembler.blocks().filter((block) => block.type === 'text').map((block) => block.text).join('\n')
}

/** Wrap a text prompt as a plugin-sourced user message. */
function pluginUserMessage(text) {
  return createUserMessage({
    content: [{ type: 'text', text }],
    source: { kind: 'plugin', plugin: 'qqbot-video-tool' },
  })
}

/* ------------------------------------------------------------------ */
/* Built-in fallback animation                                         */
/* ------------------------------------------------------------------ */

/**
 * Deterministic canvas animation used when the model does not deliver
 * runnable HTML. All content is embedded as JSON literals; the script
 * exposes window.__seek(t) / window.__duration so the frame renderer works.
 */
function fallbackAnimation({ title, script, styleName, duration, w, h }) {
  const rawLines = String(script || title || '')
    .split(/\n+/).map((line) => line.trim()).filter(Boolean)
  const cards = (rawLines.length ? rawLines : [String(title || '小鲸视频')]).slice(0, 8)
  const subtitle = styleName || 'CODE ANIMATION'
  const heading = title || '小鲸视频'
  const literal = (value) => JSON.stringify(String(value ?? ''))
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#05060a;overflow:hidden}body{display:flex;align-items:center;justify-content:center}canvas{display:block;max-width:100vw;max-height:100vh}</style>
</head><body><canvas id="c" width="${w}" height="${h}"></canvas>
<script>
'use strict';
const W=${w},H=${h},CX=W/2,CY=H/2,DURATION=${duration};
const canvas=document.getElementById('c'),ctx=canvas.getContext('2d');
const epoch=performance.now();
const headline=${literal(heading)};
const cards=${literal(cards)};
const kicker=${literal(subtitle)};
// Seeded PRNG (mulberry32) keeps particle positions reproducible.
function mulberry32(seed){let state=seed;return function(){state|=0;state=state+0x6D2B79F5|0;let v=Math.imul(state^state>>>15,1|state);v=v+Math.imul(v^v>>>7,61|v)^v;return((v^v>>>14)>>>0)/4294967296}}
const random=mulberry32(7);
const dust=Array.from({length:120},function(){return{x:random()*W,y:random()*H,r:0.5+random()*2,p:random()*6.28,s:0.2+random()*0.8}});
function clamp(value,lo,hi){return value<lo?lo:value>hi?hi:value}
function ease(a,b,x){const k=clamp((x-a)/(b-a),0,1);return k*k*(3-2*k)}
const SANS='800 %spx "PingFang SC","Microsoft YaHei",sans-serif';
const BOLD='700 %spx "PingFang SC","Microsoft YaHei",sans-serif';
const LABEL='600 %spx "PingFang SC",sans-serif';
function fontOf(pattern,size){return pattern.replace('%s',size)}
function fit(text,size,maxW,weight){
  size=Math.max(18,size);
  while(size>18){ctx.font=fontOf(weight,size);if(ctx.measureText(text).width<=maxW)break;size-=2}
  return size;
}
function wrap(text,maxW){
  const lines=[];let line='';
  for(const ch of String(text)){
    const candidate=line+ch;
    if(ctx.measureText(candidate).width>maxW&&line){lines.push(line);line=ch}else line=candidate;
    if(lines.length>4)break;
  }
  if(line)lines.push(line);
  return lines;
}
function paint(t){
  ctx.clearRect(0,0,W,H);
  const backdrop=ctx.createLinearGradient(0,0,W,H);
  backdrop.addColorStop(0,'#05060a');backdrop.addColorStop(0.55,'#07141c');backdrop.addColorStop(1,'#120719');
  ctx.fillStyle=backdrop;ctx.fillRect(0,0,W,H);
  // Drifting grid lines
  ctx.save();ctx.strokeStyle='rgba(0,240,255,0.055)';ctx.lineWidth=1;
  const drift=(t*35)%70;
  for(let x=-70;x<W+70;x+=70){ctx.beginPath();ctx.moveTo(x+drift,0);ctx.lineTo(x+drift,H);ctx.stroke()}
  for(let y=0;y<H;y+=70){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke()}
  ctx.restore();
  // Floating dust specks
  for(const mote of dust){const yy=(mote.y+t*22*mote.s)%H;ctx.beginPath();ctx.arc(mote.x,yy,mote.r,0,6.283);ctx.fillStyle='rgba(0,240,255,'+(0.08+0.18*mote.s)+')';ctx.fill()}
  // Vignette
  const shade=ctx.createRadialGradient(CX,CY,Math.min(W,H)*0.2,CX,CY,Math.max(W,H)*0.75);
  shade.addColorStop(0,'rgba(0,0,0,0)');shade.addColorStop(1,'rgba(0,0,0,0.55)');ctx.fillStyle=shade;ctx.fillRect(0,0,W,H);
  ctx.textAlign='center';ctx.textBaseline='middle';
  // Kicker label
  ctx.save();ctx.globalAlpha=0.65*ease(0,0.8,t);ctx.fillStyle='#00f0ff';ctx.font=fontOf(LABEL,Math.round(H*0.026));ctx.fillText(kicker,CX,H*0.105);ctx.restore();
  // Headline with glow
  const titleAlpha=ease(0.2,1.0,t)*(1-ease(DURATION-1.0,DURATION,t));
  ctx.save();ctx.globalAlpha=titleAlpha;ctx.shadowColor='#00f0ff';ctx.shadowBlur=28;
  let titleSize=fit(headline,Math.round(H*0.1),W*0.82,SANS);ctx.font=fontOf(SANS,titleSize);ctx.fillStyle='#e9feff';ctx.fillText(headline,CX,H*0.24);
  ctx.restore();
  // Timed story cards
  const firstAt=1.3,lastBy=DURATION-1.0;
  for(let i=0;i<cards.length;i++){
    const begin=firstAt+(lastBy-firstAt)*(i/cards.length);
    const finish=firstAt+(lastBy-firstAt)*((i+1)/cards.length);
    const phase=(t-begin)/(finish-begin);
    if(phase<0||phase>1)continue;
    const alpha=Math.min(1,phase*6)*Math.min(1,(1-phase)*6);
    const rise=(1-ease(0,0.35,phase))*40;
    ctx.save();ctx.globalAlpha=alpha;
    const baseline=H*(0.40+0.075*i)+rise;
    ctx.font=fontOf(LABEL,Math.round(H*0.020));ctx.fillStyle='#00f0ff';ctx.textAlign='left';ctx.fillText(String(i+1).padStart(2,'0'),W*0.10,baseline);
    ctx.textAlign='center';
    const bodySize=Math.round(H*0.043);
    const fitted=fit(cards[i],bodySize,W*0.76,BOLD);ctx.font=fontOf(BOLD,fitted);ctx.fillStyle='#f2fbff';
    const rows=wrap(cards[i],W*0.76);
    rows.forEach(function(row,k){ctx.fillText(row,CX,baseline+k*fitted*1.25)});
    ctx.restore();
  }
  // Progress bar and clock
  const progress=clamp(t/DURATION,0,1);
  ctx.fillStyle='rgba(255,255,255,0.12)';ctx.fillRect(W*0.10,H*0.905,W*0.80,4);
  ctx.fillStyle='#00f0ff';ctx.fillRect(W*0.10,H*0.905,W*0.80*progress,4);
  ctx.save();ctx.globalAlpha=0.55;ctx.fillStyle='#8ff';ctx.textAlign='left';ctx.font='500 '+Math.round(H*0.018)+'px monospace';ctx.fillText('CODE ANIMATION / '+String(Math.floor(t)).padStart(2,'0')+'s',W*0.10,H*0.945);ctx.restore();
  // Closing fade
  const fade=Math.max(1-ease(0,0.5,t),ease(DURATION-0.8,DURATION,t));
  if(fade>0){ctx.fillStyle='rgba(0,0,0,'+fade+')';ctx.fillRect(0,0,W,H)}
}
window.__duration=DURATION;
window.__fixedT=null;
window.__seek=function(t){const wrapped=((t%DURATION)+DURATION)%DURATION;window.__fixedT=wrapped;paint(wrapped);return wrapped};
function tick(){const t=window.__fixedT!==null?window.__fixedT:((performance.now()-epoch)/1000)%DURATION;paint(t);requestAnimationFrame(tick)}
requestAnimationFrame(tick);
</script></body></html>`
}

/** Ask the vision model to review a 3x3 preview contact sheet. */
async function reviewContactSheet(llm, attachments, vision, imagePath, signal) {
  if (!attachments?.saveImage) return ''
  const bytes = await readFile(imagePath)
  if (bytes.length > 12 * 1024 * 1024) return ''
  const attachment = await attachments.saveImage({
    data: new Uint8Array(bytes),
    mediaType: 'image/jpeg',
    name: 'video-preview.jpg',
  })
  const question = [
    '这是一个竖屏/横屏视频的 9 帧拼图预览，按 3x3 从左到右、从上到下是时间顺序。请检查：',
    '1. 是否有文字互相重叠、越界、被裁切；',
    '2. 是否有明显空白帧、布局崩坏、内容全挤在一起；',
    '3. 9 帧是否像同一支片子的连续分镜。',
    '如果整体可用，只输出 PASS。否则只列 1-3 条最严重的问题，每条一行，不要客套。',
  ].join('\n')
  const review = createUserMessage({
    content: [{ type: 'image', attachment }, { type: 'text', text: question }],
    source: { kind: 'plugin', plugin: 'qqbot-video-tool' },
  })
  return collectCompletion(llm, {
    provider: vision.provider,
    model: vision.model,
    messages: [review],
    maxTokens: 300,
    signal,
  })
}

/* ------------------------------------------------------------------ */
/* Plugin entry                                                        */
/* ------------------------------------------------------------------ */

export function apply(ctx, config = {}) {
  const tools = ctx.get('tools')
  const llm = ctx.get('llm')
  if (!tools?.register || !llm) {
    ctx.logger?.warn('[qqbot-video-tool] tools/llm 不可用，工具未注册')
    return
  }

  const cfg = {
    provider: String(config.provider ?? 'zhipu'),
    model: String(config.model ?? 'aliyun/deepseek-v4.1-flash-1017'),
    maxTokens: Number(config.maxTokens ?? 16000),
    timeoutMs: Number(config.timeoutMs ?? 240000),
    outDir: String(config.outDir ?? join(homedir(), '.dsh', 'qqbot-settings', 'videos')),
    visionProvider: String(config.visionProvider ?? 'zhipu'),
    visionModel: String(config.visionModel ?? 'aliyun/qwen3-vl-plus'),
    styleRoot: config.styleRoot === undefined ? paths.styleRoot : String(config.styleRoot),
    bgmRoot: config.bgmRoot === undefined ? paths.bgmRoot : String(config.bgmRoot),
    renderer: String(config.renderer ?? paths.renderer),
    preview: String(config.preview ?? paths.preview),
    python: String(config.python ?? paths.python),
    edgeTts: String(config.edgeTts ?? paths.edgeTts),
    audioBed: String(config.audioBed ?? paths.audioBed),
    audioMix: String(config.audioMix ?? paths.audioMix),
    qc: String(config.qc ?? paths.qc),
  }
  Object.assign(paths, cfg)
  const attachments = ctx.get('attachments')

  const TEXT_OUTPUT = {
    schema: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
      additionalProperties: false,
    },
    render: (_args, value) => [{ type: 'text', text: value.text }],
  }

  /** Run video-qc.py against a frame directory; null on any failure. */
  async function runFrameQc(framesDir, fps = 30) {
    if (!framesDir) return null
    try {
      const stdout = await callTool(paths.python, [paths.qc, framesDir, String(fps)], 60000)
      return JSON.parse(String(stdout).trim())
    } catch {
      return null
    }
  }

  /* ---------------------------------------------------------------- */
  /* video_styles                                                      */
  /* ---------------------------------------------------------------- */

  const styleTool = {
    name: 'video_styles',
    description: 'Search the local 341-style code-animation prompt pack by ID/name/category. Use before make_video when the user names a visual style. Returns style IDs and names; pass the chosen ID to make_video.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'e.g. 赛博朋克, 水墨, 粒子, 漫画, B3, Z2, M1; empty = list categories.' },
        limit: { type: 'integer', description: 'Max results (default 10).' },
      },
      additionalProperties: false,
    },
    output: TEXT_OUTPUT,
    async execute(args) {
      const needle = oneLine(args.query).toLowerCase()
      const entries = await styleCatalog()
      if (!needle) {
        const counts = new Map()
        for (const entry of entries) counts.set(entry.dir, (counts.get(entry.dir) || 0) + 1)
        const listing = [...counts].map(([folder, count]) => `- ${folder}: ${count}`).join('\n')
        return {
          text: `【代码动画风格】共 ${entries.length} 种\n${listing}\n\n想看某类就传 query，例如 赛博朋克 / 水墨 / 粒子 / 漫画。`,
        }
      }
      const limit = Math.min(Math.max(Number(args.limit) || 10, 1), 30)
      const hits = entries
        .filter((entry) => [entry.id, entry.name, entry.dir].join(' ').toLowerCase().includes(needle))
        .slice(0, limit)
      if (!hits.length) return { text: `没有找到匹配「${args.query}」的风格。` }
      const rows = hits.map((entry) => `- ${entry.id} ｜ ${entry.name} ｜ ${entry.dir}`).join('\n')
      return {
        text: `【代码动画风格】匹配「${args.query}」\n${rows}\n\n把 ID 传给 make_video(style=...)。`,
      }
    },
  }

  /* ---------------------------------------------------------------- */
  /* bgm_list                                                          */
  /* ---------------------------------------------------------------- */

  const BGM_ALIASES = [
    [/赛博|科技|数码|电子|cyber|tech/, 'tech'],
    [/史诗|电影|预告|大片|cinematic|epic/, 'cinematic'],
    [/环境|情绪|空|ambient|sad/, 'ambient'],
    [/搞笑|整活|meme|funny|欢快/, 'funny'],
  ]

  const bgmTool = {
    name: 'bgm_list',
    description: 'List the local royalty-free BGM pack (cinematic/tech/ambient/funny). Use this before make_video when the user asks for music/BGM; then pass music name to make_video. Never use copyrighted trending songs.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Optional filter, e.g. 赛博/史诗/搞笑' } },
      additionalProperties: false,
    },
    output: TEXT_OUTPUT,
    async execute(args) {
      const needle = oneLine(args.query).toLowerCase()
      const tracks = await bgmCatalog()
      const matchedAlias = BGM_ALIASES.find(([pattern]) => pattern.test(needle))?.[1] || ''
      const hits = matchedAlias
        ? tracks.filter((track) => track.dir === matchedAlias)
        : needle
          ? tracks.filter((track) => [track.name, track.dir].join(' ').toLowerCase().includes(needle))
          : tracks
      if (!hits.length) return { text: needle ? `没有匹配「${args.query}」的 BGM。` : 'BGM 目录为空。' }
      const grouped = new Map()
      for (const track of hits) {
        if (!grouped.has(track.dir)) grouped.set(track.dir, [])
        grouped.get(track.dir).push(track.name)
      }
      const sections = [...grouped].map(([folder, names]) =>
        `## ${folder}\n` + names.map((title) => `- ${title}`).join('\n'))
      return {
        text: `【本地 BGM】\n${sections.join('\n')}\n\n把名字传给 make_video(music="...")。`,
      }
    },
  }

  /* ---------------------------------------------------------------- */
  /* video_plan                                                        */
  /* ---------------------------------------------------------------- */

  const planTool = {
    name: 'video_plan',
    description: 'Plan a data/story video before writing code: turns a brief + optional data into a strict chapter-by-chapter storyboard JSON (time windows, data, visuals, cuts, palette, audio). Use this for complex videos (30-90s) before make_video; then pass the returned JSON as make_video(spec=...).',
    parameters: {
      type: 'object',
      properties: {
        brief: { type: 'string', description: 'What the video should cover.' },
        duration: { type: 'integer', description: 'Seconds, 6-90 (default 30).' },
        data: { type: 'object', description: 'Optional structured data. Do not invent numbers.' },
        data_file: { type: 'string', description: 'Optional JSON data file.' },
      },
      required: ['brief'],
      additionalProperties: false,
    },
    output: TEXT_OUTPUT,
    async execute(args, execution) {
      const brief = oneLine(args.brief)
      if (!brief) throw new Error('video_plan: brief 不能为空')
      const duration = Math.min(Math.max(Number(args.duration) || 30, 6), 90)
      let data = args.data
      if (!data && args.data_file) data = JSON.parse(await readFile(String(args.data_file), 'utf8'))

      const dataSection = data
        ? `\n数据（必须原样使用，不许编造）：\n${JSON.stringify(data, null, 2)}\n`
        : ''
      const prompt = `你是数据视频导演。为下面需求设计一条 ${duration} 秒、1920x1080、30fps 的视频。只输出严格 JSON，不要 markdown，不要解释。

需求：
${brief}
${dataSection}
JSON 结构：
{
  "title": "...",
  "duration": ${duration},
  "chapters": [
    {"start": 0, "end": 5.5, "title": "...", "content": "...", "data": ["关键数字/短句"], "visual": "画面/图表/排版"}
  ],
  "cuts": [0, 5.5, 12],
  "palette": ["#06080D", "#EDE7DA", "#5FD3C4", "#E8B44A"],
  "audio": {"bpm": 120, "style": "...", "impacts": [12, 19, 27]}
}

要求：
- 章节覆盖需求里的所有方面，时间窗连续，切点是 0.5 秒整数倍；
- 每章必须有具体数据/短句，不能只写“介绍”；
- 图表章要写清楚图表类型和基准；
- 总时长严格 ${duration} 秒。`

      const signal = AbortSignal.any([execution.signal, AbortSignal.timeout(cfg.timeoutMs)])
      const answer = await collectCompletion(llm, {
        provider: cfg.provider,
        model: cfg.model,
        messages: [pluginUserMessage(prompt)],
        maxTokens: 6000,
        signal,
      })
      const braced = answer.match(/\{[\s\S]*\}/)
      if (!braced) throw new Error('video_plan: 模型没有返回 JSON')
      let plan
      try {
        plan = JSON.parse(braced[0])
      } catch (error) {
        throw new Error(`video_plan: JSON 解析失败: ${error.message}`)
      }
      if (!Array.isArray(plan.chapters) || !plan.chapters.length) throw new Error('video_plan: chapters 为空')
      return { text: JSON.stringify(plan, null, 2) }
    },
  }

  /* ---------------------------------------------------------------- */
  /* video_preview                                                     */
  /* ---------------------------------------------------------------- */

  const previewTool = {
    name: 'video_preview',
    description: 'Render 9 evenly-spaced frames from a generated HTML animation into a 3x3 contact sheet. Use after make_video/video_plan and before sending a long video; send the returned JPG to the group for approval, then send the MP4.',
    parameters: {
      type: 'object',
      properties: {
        html: { type: 'string', description: 'Absolute path to the generated index.html (make_video returns it).' },
        duration: { type: 'integer', description: 'Video duration in seconds (default 12).' },
      },
      required: ['html'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: { path: { type: 'string' }, frames: { type: 'integer' }, framesDir: { type: 'string' } },
        required: ['path'],
        additionalProperties: false,
      },
      render: (_args, value) => [{
        type: 'text',
        text: `预览拼图：${value.path}\n用 send_media({kind:"image", source:${JSON.stringify(value.path)}}) 发到群里确认。`,
      }],
    },
    async execute(args) {
      const htmlPath = String(args.html || '').trim()
      if (!htmlPath) throw new Error('video_preview: html 不能为空')
      const duration = Math.min(Math.max(Number(args.duration) || 12, 2), 90)
      const out = join(cfg.outDir, `${Date.now()}-preview.jpg`)
      const stdout = await callTool(
        'node',
        [paths.preview, '--html', htmlPath, '--out', out, '--duration', String(duration)],
        120000,
      )
      const report = lastJsonLine(stdout)
      if (!report?.ok) throw new Error(`video_preview: ${report?.error || 'failed'}`)
      return { path: String(report.path), frames: 9, framesDir: String(report.framesDir || '') }
    },
  }

  /* ---------------------------------------------------------------- */
  /* make_video                                                        */
  /* ---------------------------------------------------------------- */

  const makeTool = {
    name: 'make_video',
    description: 'Generate a short code-animation video from a brief or script, optionally using one of the local 341 style prompts, render it to MP4, and return the absolute path. Then send it with send_media({kind:"video", source:<path>}). For factual topics, research and write the script BEFORE calling this; for a specific look, call video_styles first and pass style id. The renderer captures a real browser canvas for `duration` seconds; keep 6-90s; pass spec for a detailed director brief.',
    parameters: {
      type: 'object',
      properties: {
        brief: { type: 'string', description: 'What the video should say/show. Required unless spec/script/html is provided.' },
        script: { type: 'string', description: 'Optional finalized narration/copy. If provided, it is used as the content and optional voiceover.' },
        spec: { type: 'string', description: 'Optional full director brief (structure, data, palette, chart rules, self-check). Passed verbatim; use this when the user provides a detailed plan.' },
        data: { type: 'object', description: 'Optional structured data (JSON) to include in the director prompt; do not invent numbers.' },
        spec_file: { type: 'string', description: 'Optional local path to a full director brief (UTF-8). Use this for long specs that are awkward to paste into QQ.' },
        data_file: { type: 'string', description: 'Optional local path to a JSON data file.' },
        style: { type: 'string', description: 'Style ID from video_styles (e.g. B3, Z2, M1) or a style name. Optional.' },
        duration: { type: 'integer', description: 'Seconds, 6-90 (default 12); 60s is supported.' },
        aspect: { type: 'string', enum: ['16:9', '9:16', '1:1'], description: 'Default 16:9.' },
        voice: { type: 'boolean', description: 'Add Edge TTS narration from script/brief. Default false.' },
        audio: { type: 'string', enum: ['bed', 'voice', 'both', 'none'], description: 'Audio: bed=synthetic ambient bed (default), voice=TTS only, both=bed+TTS, none=silent.' },
        cuts: { type: 'array', items: { type: 'number' }, description: 'Optional cut points in seconds for scene impacts/audio. Defaults to evenly spaced script paragraphs.' },
        music: { type: 'string', description: 'Optional local BGM name/path from bgm_list, e.g. Silent_Descent / Digital_Clouds / Monkeys_Spinning_Monkeys. Replaces the synthetic bed.' },
        html: { type: 'string', description: 'Optional complete HTML animation to render directly, skipping LLM generation.' },
        html_path: { type: 'string', description: 'Optional path to a generated index.html; skip LLM and render this file.' },
        prepare_only: { type: 'boolean', description: 'Only generate/write the HTML and return its path; do not render audio/MP4. Use with video_preview for self-review.' },
      },
      required: [],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          html: { type: 'string' },
          style: { type: 'string' },
          duration: { type: 'integer' },
          width: { type: 'integer' },
          height: { type: 'integer' },
          qc: { type: 'object', additionalProperties: true },
        },
        required: ['path', 'html'],
        additionalProperties: false,
      },
      render: (_args, value) => {
        const qc = value.qc
        const qcNote = qc?.ok
          ? `\n质检：${qc.frames} 帧，黑屏 ${qc.blackSec ?? 0}s，低变化 ${qc.freezeSec ?? 0}s`
          : ''
        const styleNote = value.style ? `，风格 ${value.style}` : ''
        return [{
          type: 'text',
          text: `视频已生成：${value.path}\n时长 ${value.duration}s，${value.width}×${value.height}${styleNote}${qcNote}\n用 send_media({kind:"video", source:${JSON.stringify(value.path)}}) 发到群里。`,
        }]
      },
    },

    async execute(args, execution) {
      const brief = oneLine(args.brief)
      const script = oneLine(args.script)
      let spec = String(args.spec ?? '').trim()
      if (!spec && args.spec_file) {
        try {
          spec = (await readFile(String(args.spec_file), 'utf8')).trim()
        } catch (error) {
          throw new Error(`读取 spec_file 失败: ${error.message}`)
        }
      }
      let data = args.data
      if (!data && args.data_file) {
        try {
          data = JSON.parse(await readFile(String(args.data_file), 'utf8'))
        } catch (error) {
          throw new Error(`读取 data_file 失败: ${error.message}`)
        }
      }
      const dataText = data ? JSON.stringify(data, null, 2) : ''
      if (!brief && !script && !spec && !args.html && !args.html_path) {
        throw new Error('make_video: 需要 brief、script、spec、html 或 html_path')
      }

      const duration = Math.min(Math.max(Number(args.duration) || 12, 6), 90)
      const { w, h } = frameSize(args.aspect)
      const style = args.style ? await resolveStyle(args.style) : null
      const styleLabel = style ? `${style.id} ${style.name}` : 'default'
      const cuts = Array.isArray(args.cuts) && args.cuts.length
        ? args.cuts
          .map(Number)
          .filter((point) => Number.isFinite(point) && point > 0 && point < duration)
          .sort((a, b) => a - b)
        : defaultCuts(script || spec || brief, duration)
      const audioMode = ['bed', 'voice', 'both', 'none'].includes(args.audio)
        ? args.audio
        : (args.voice ? 'both' : 'bed')
      const musicPath = args.music ? await resolveMusic(args.music) : null
      if (args.music && !musicPath) ctx.logger?.warn?.(`[qqbot-video-tool] 没找到 BGM: ${args.music}`)

      const stylePrompt = await stylePromptOf(style)
      const workDir = join(cfg.outDir, `${Date.now()}-${makeSlug(style?.id || spec || brief).slice(0, 20)}`)
      await mkdir(workDir, { recursive: true })
      const htmlPath = join(workDir, 'index.html')

      let html = String(args.html ?? '').trim()
      if (!html && args.html_path) {
        try {
          html = (await readFile(String(args.html_path), 'utf8')).trim()
        } catch (error) {
          throw new Error(`读取 html_path 失败: ${error.message}`)
        }
      }

      let modelGenerated = false
      let rawReply = ''
      if (!html) {
        const content = spec || script || brief
        const dataBlock = dataText ? `\n【数据（必须原样使用，不许编造）】\n${dataText}\n` : ''
        const durationLiteral = duration
        const prompt = `你是一位顶级前端动效工程师。请写一个完整的、可直接运行的 index.html，用原生 HTML + Canvas 2D（不要外部库、字体文件、图片、视频或网络请求），做一段 ${durationLiteral} 秒的动画。

【内容】
${content}
${dataBlock}
【风格】
${stylePrompt || '干净、现代、有电影感；用克制的配色和清晰的排版。'}

【分镜切点】
${cuts.join(', ')} 秒。请用这些时间点做场景切换/转场/冲击，不要所有内容平均铺开。

【硬性要求】
0. 如果上面的内容是一份详细的导演稿，请严格按它的章节/数据/图表/配色/自检执行，不要简化、不要漏章节、不要改数字。
1. 只输出一个 \`\`\`html 代码块，不要解释，不要省略号，不要写“其余同上”。
2. canvas 固定 ${w}×${h}；CSS 等比缩放居中，空白处黑边。
3. 动画时长严格 ${durationLiteral} 秒，页面加载后自动播放并循环；不要依赖点击。
4. 所有随机数必须用固定种子，同一秒的画面可复现；不要在 draw 里保存上一帧状态。
5. 画面以时间为纯函数；用 requestAnimationFrame 驱动。
6. 文字必须清晰可读；如果内容有标题/关键句，用它们做排版，不要只放抽象粒子。
7. 不要用 DOM 做逐帧动画；不要引入外部资源。
8. 输出完整可运行代码，确保有 <canvas> 和 <script>。
9. 必须暴露 window.__seek(t)：停止自动播放，按 t 秒画一帧并返回；必须暴露 window.__duration = ${durationLiteral}。渲染器会逐帧调用 __seek。
10. 所有随机数必须固定种子；同一个 t 必须永远画出同一帧。`

        const signal = AbortSignal.any([execution.signal, AbortSignal.timeout(cfg.timeoutMs)])
        rawReply = await collectCompletion(llm, {
          provider: cfg.provider,
          model: cfg.model,
          messages: [pluginUserMessage(prompt)],
          maxTokens: cfg.maxTokens,
          signal,
        })
        modelGenerated = true
        await writeFile(join(workDir, 'raw.txt'), rawReply, 'utf8').catch(() => {})
        html = htmlFromReply(rawReply)
      }

      const hasCanvasAndScript = /<canvas[\s>]/i.test(html) && /<script[\s>]/i.test(html)
      const exposesSeek = /window\.__seek\s*=|function\s+__seek\s*\(/.test(html)
      if (!hasCanvasAndScript || (modelGenerated && !exposesSeek)) {
        if (!modelGenerated) throw new Error('make_video: 传入的 html 里没有可运行的 <canvas> / <script>')
        const headingSource = script || spec || brief || '小鲸视频'
        const firstLine = headingSource.split(/\n/).find(Boolean) || '小鲸视频'
        ctx.logger?.warn?.(
          `[qqbot-video-tool] LLM HTML 不合格 (chars=${rawReply.length}, runnable=${hasCanvasAndScript}, seek=${exposesSeek})，使用内置模板`,
        )
        html = fallbackAnimation({
          title: oneLine(firstLine).slice(0, 28),
          script: script || spec || brief,
          styleName: style ? styleLabel : '',
          duration,
          w,
          h,
        })
      }
      await writeFile(htmlPath, html, 'utf8')

      if (args.prepare_only === true) {
        return { path: htmlPath, html: htmlPath, style: styleLabel, duration, width: w, height: h }
      }

      /* ---- audio: bed, narration, or a single mixed track ---- */
      let audio = ''
      try {
        let bed = ''
        let voice = ''
        if (musicPath) {
          bed = musicPath
        } else if (audioMode === 'bed' || audioMode === 'both') {
          bed = join(workDir, 'bed.wav')
          await callTool(paths.python, [paths.audioBed, String(duration), JSON.stringify(cuts), bed], 60000)
        }
        if (audioMode === 'voice' || audioMode === 'both' || args.voice) {
          voice = join(workDir, 'voice.mp3')
          await synthesizeVoice(script || spec || brief, voice, 60000)
        }
        if (bed && voice) {
          audio = join(workDir, 'audio.m4a')
          await callTool(
            'node',
            [paths.audioMix, '--bed', bed, '--voice', voice, '--out', audio, '--bed-volume', musicPath ? '0.32' : '0.55'],
            60000,
          )
        } else {
          audio = bed || voice || ''
        }
      } catch (error) {
        ctx.logger?.warn?.(
          `[qqbot-video-tool] 音频生成失败，视频静音: ${error instanceof Error ? error.message : String(error)}`,
        )
        audio = ''
      }

      /* ---- render ---- */
      const outFile = join(workDir, 'video.mp4')
      const renderArgs = [
        paths.renderer,
        '--html', htmlPath,
        '--out', outFile,
        '--width', String(w),
        '--height', String(h),
        '--duration', String(duration),
      ]
      if (audio) renderArgs.push('--audio', audio)
      const stdout = await callTool('node', renderArgs, 600000)
      let info
      try {
        info = lastJsonLine(stdout)
      } catch {
        throw new Error(`make_video: 渲染器返回异常：${stdout.slice(-500)}`)
      }
      if (!info?.ok) throw new Error(`make_video: 渲染失败：${info?.error || 'unknown'}`)

      return {
        path: String(info.path),
        html: htmlPath,
        style: styleLabel,
        duration,
        width: Number(info.width) || w,
        height: Number(info.height) || h,
        qc: info.qc ?? null,
      }
    },
  }

  /* ---------------------------------------------------------------- */
  /* video_agent                                                       */
  /* ---------------------------------------------------------------- */

  const agentTool = {
    name: 'video_agent',
    description: 'One-shot agentic video pipeline for complex 30-90s videos: video_plan → prepare HTML → 9-frame preview → self-review (QC + vision) → repair once → final render. No human preview/approval. Use this instead of calling make_video directly for multi-chapter/data videos.',
    parameters: {
      type: 'object',
      properties: {
        brief: { type: 'string', description: 'What the video should cover.' },
        spec: { type: 'string', description: 'Optional full director brief.' },
        data: { type: 'object', description: 'Optional structured data; never invent numbers.' },
        duration: { type: 'integer', description: 'Seconds 6-90 (default 30).' },
        style: { type: 'string', description: 'Optional style ID.' },
        music: { type: 'string', description: 'Optional BGM name/path from bgm_list.' },
        audio: { type: 'string', enum: ['bed', 'voice', 'both', 'none'], description: 'Audio mode.' },
        voice: { type: 'boolean', description: 'Add TTS narration.' },
      },
      required: ['brief'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          html: { type: 'string' },
          duration: { type: 'integer' },
          qc: { type: 'object', additionalProperties: true },
        },
        required: ['path', 'html'],
        additionalProperties: false,
      },
      render: (_args, value) => [{
        type: 'text',
        text: `成片：${value.path}\nQC：${JSON.stringify(value.qc ?? {})}\n用 send_media({kind:"video", source:${JSON.stringify(value.path)}}) 发到群里。`,
      }],
    },

    async execute(args, execution) {
      const brief = oneLine(args.brief)
      if (!brief) throw new Error('video_agent: brief 不能为空')
      const duration = Math.min(Math.max(Number(args.duration) || 30, 6), 90)

      let spec = String(args.spec ?? '').trim()
      if (!spec) {
        const planned = await planTool.execute({ brief, duration, data: args.data }, execution)
        spec = planned.text
      }

      /** Prepare HTML for the current spec, then produce a preview and its QC. */
      const inspectDraft = async (draftSpec) => {
        const prepared = await makeTool.execute({
          brief, spec: draftSpec, duration, style: args.style, audio: 'none', prepare_only: true,
        }, execution)
        const preview = await previewTool.execute({ html: prepared.html, duration }, execution)
        const qc = await runFrameQc(preview.framesDir, 30)
        return { prepared, preview, qc }
      }

      let draftSpec = spec
      let draft = await inspectDraft(draftSpec)
      const problems = []
      if (draft.qc?.blackSec > 0.2) problems.push(`预览有黑屏段 ${draft.qc.blackSec}s`)
      if (draft.qc?.freezeSec > 1.5) problems.push(`预览有低变化/卡帧 ${draft.qc.freezeSec}s`)

      try {
        const critique = await reviewContactSheet(
          llm, attachments, { provider: cfg.visionProvider, model: cfg.visionModel },
          draft.preview.path, execution.signal,
        )
        if (critique && !/^\s*PASS\s*$/i.test(critique) && !/^PASS\b/i.test(critique)) {
          for (const line of critique.split(/\n+/).map((item) => item.trim()).filter(Boolean).slice(0, 3)) {
            problems.push(`视觉审查：${line}`)
          }
        }
      } catch {
        // vision review is optional
      }

      let qc = draft.qc
      if (problems.length) {
        draftSpec += `\n\n【上一版预览的问题，必须修掉】\n- ${problems.join('\n- ')}\n`
        draft = await inspectDraft(draftSpec)
        qc = draft.qc
      }

      const final = await makeTool.execute({
        brief,
        html_path: draft.prepared.html,
        duration,
        music: args.music,
        audio: args.audio ?? (args.voice ? 'both' : 'bed'),
        voice: args.voice,
      }, execution)
      return { path: final.path, html: final.html, duration, qc: final.qc ?? qc }
    },
  }

  /* ---------------------------------------------------------------- */
  /* Registration                                                      */
  /* ---------------------------------------------------------------- */

  for (const tool of [styleTool, bgmTool, planTool, previewTool, makeTool, agentTool]) {
    tools.register(tool)
  }
  console.log(`[qqbot-video-tool] video_styles / bgm_list / video_plan / video_preview / make_video / video_agent 已注册 (${cfg.model})`)
  ctx.logger?.info('[qqbot-video-tool] video_styles / make_video 已注册')
}
