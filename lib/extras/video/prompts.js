// Prompt copy for the three LLM-assisted steps. Each builder returns the
// plain string handed to the model as a plugin-sourced user message.

const PLAN_EXAMPLE = {
  title: '...',
  duration: 0,
  chapters: [
    { start: 0, end: 5.5, title: '...', content: '...', data: ['关键数字/短句'], visual: '画面/图表/排版' },
  ],
  cuts: [0, 5.5, 12],
  palette: ['#06080D', '#EDE7DA', '#5FD3C4', '#E8B44A'],
  audio: { bpm: 120, style: '...', impacts: [12, 19, 27] },
}

export function storyboardPrompt({ brief, data, seconds }) {
  const skeleton = JSON.stringify({ ...PLAN_EXAMPLE, duration: seconds }, null, 2)
  const facts = data === undefined || data === null
    ? ''
    : `\n以下是已核实的数据，必须逐项按原值使用，不得改写或补充数字：\n${JSON.stringify(data, null, 2)}\n`
  const rules = [
    `成片时长必须正好 ${seconds} 秒，画面规格 1920x1080、30fps。`,
    '所有章节合起来要覆盖需求中的每个方面；各章时间窗首尾相接，不重叠也不留空。',
    '切点只能落在 0.5 秒的整数倍上。',
    '每一章都要给出具体的数据或短句；只写“介绍”“概述”这类空话不合格。',
    '涉及图表的章节要写明图表类型以及对比基准。',
  ]
  return [
    `请为下面这条 ${seconds} 秒、1920x1080、30fps 的视频设计分镜。你的回复只能是一个严格的 JSON 对象：不要 markdown 代码块，不要解释性文字。`,
    '',
    '需求：',
    brief,
    facts,
    'JSON 结构（字段名保持原样）：',
    skeleton,
    '',
    '必须满足：',
    ...rules.map((rule, index) => `${index + 1}. ${rule}`),
  ].join('\n')
}

export function animationPrompt({ content, data, seconds, style, cuts, width, height }) {
  const dataPart = data
    ? `\n【必须原样采用的数据（禁止编造或改动）】\n${data}\n`
    : ''
  const requirements = [
    '如果内容本身是一份导演稿，就按其中的章节、数据、图表类型、配色和自检项逐项落实：不缩水、不漏章、不改动任何数字。',
    '回复里只放一个 ```html 代码块；不要额外解释，不要用省略号，也不要写“其余同上”。',
    `canvas 尺寸固定为 ${width}×${height}；用 CSS 等比缩放并居中，剩余区域留黑边。`,
    `动画总长严格等于 ${seconds} 秒；页面打开后自动播放并循环，不能等用户点击。`,
    '所有随机取值都必须来自固定种子，使同一时刻的画面可重复；绘制函数不要依赖上一帧留下的状态。',
    '画面应当是时间的纯函数，由 requestAnimationFrame 驱动刷新。',
    '文字要清晰可读；遇到标题或关键句，应把它们排版进画面，而不是只渲染抽象粒子。',
    '不要用 DOM 元素做逐帧动画，也不要引用任何外部资源。',
    '给出完整、打开即可运行的代码，其中必须有 <canvas> 与 <script>。',
    `页面必须提供 window.__seek(t)：暂停自动播放，画出第 t 秒对应的一帧并返回该值；同时设置 window.__duration = ${seconds}。渲染器会逐帧调用 __seek。`,
    '再次强调随机性：同一个 t 无论调用多少次，都必须得到完全相同的像素。',
  ]
  return [
    `你是一位资深前端动效工程师。请用原生 HTML 加 Canvas 2D，写一份可以直接运行的完整 index.html，制作一段 ${seconds} 秒的动画；不允许使用外部库、字体文件、图片、视频或任何网络请求。`,
    '',
    '【内容】',
    content,
    dataPart,
    '【视觉风格】',
    style || '风格要求：干净、现代、有电影质感，配色克制，排版清晰。',
    '',
    '【分镜切点】',
    `在 ${cuts.join(', ')} 秒处安排场景切换、转场或节奏冲击，不要让所有内容匀速平铺。`,
    '',
    '【必须做到】',
    ...requirements.map((rule, index) => `${index}. ${rule}`),
  ].join('\n')
}

export function critiquePrompt() {
  return [
    '这是一支横屏或竖屏视频的 9 帧拼图预览：3x3 排列，从左到右、从上到下按时间先后排列。请重点检查三件事：',
    '1. 文字之间有没有重叠，文字有没有超出画面或被裁切；',
    '2. 是否出现明显空白帧、版式错乱，或所有内容挤在一处；',
    '3. 这 9 帧看上去是否属于同一支片子的连续分镜。',
    '若整体可用，只回复 PASS。若不可用，只列出最严重的 1-3 个问题，每个问题独占一行，不要说客套话。',
  ].join('\n')
}
