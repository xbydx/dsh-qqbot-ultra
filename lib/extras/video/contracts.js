// Tool-facing contract: names, prose, JSON schemas and output serialisers.
// Handlers live in tools.js; keeping the declarations apart makes it easy to
// compare the advertised surface against what the host sees at registration.

const textObject = {
  type: 'object',
  properties: { text: { type: 'string' } },
  required: ['text'],
  additionalProperties: false,
}

/** Every listing/planning tool answers with a single text block. */
const plainTextOutput = {
  schema: textObject,
  render: (_call, result) => [{ type: 'text', text: result.text }],
}

export const TOOL_DECLARATIONS = [
  {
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
    output: plainTextOutput,
  },
  {
    name: 'bgm_list',
    description: 'List the local royalty-free BGM pack (cinematic/tech/ambient/funny). Use this before make_video when the user asks for music/BGM; then pass music name to make_video. Never use copyrighted trending songs.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Optional filter, e.g. 赛博/史诗/搞笑' } },
      additionalProperties: false,
    },
    output: plainTextOutput,
  },
  {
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
    output: plainTextOutput,
  },
  {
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
      render: (_call, result) => [{
        type: 'text',
        text: `预览拼图：${result.path}\n用 send_media({kind:"image", source:${JSON.stringify(result.path)}}) 发到群里确认。`,
      }],
    },
  },
  {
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
      render: (_call, result) => {
        const quality = result.qc
        const qcLine = quality?.ok
          ? `\n质检：${quality.frames} 帧，黑屏 ${quality.blackSec ?? 0}s，低变化 ${quality.freezeSec ?? 0}s`
          : ''
        const stylePart = result.style ? `，风格 ${result.style}` : ''
        return [{
          type: 'text',
          text: `视频已生成：${result.path}\n时长 ${result.duration}s，${result.width}×${result.height}${stylePart}${qcLine}\n用 send_media({kind:"video", source:${JSON.stringify(result.path)}}) 发到群里。`,
        }]
      },
    },
  },
  {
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
      render: (_call, result) => [{
        type: 'text',
        text: `成片：${result.path}\nQC：${JSON.stringify(result.qc ?? {})}\n用 send_media({kind:"video", source:${JSON.stringify(result.path)}}) 发到群里。`,
      }],
    },
  },
]

export const BGM_KEYWORDS = [
  { pattern: /赛博|科技|数码|电子|cyber|tech/, folder: 'tech' },
  { pattern: /史诗|电影|预告|大片|cinematic|epic/, folder: 'cinematic' },
  { pattern: /环境|情绪|空|ambient|sad/, folder: 'ambient' },
  { pattern: /搞笑|整活|meme|funny|欢快/, folder: 'funny' },
]
