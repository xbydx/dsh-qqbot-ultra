/**
 * bing_search — 通过 Bing 检索网页，输出「标题 / 链接 / 摘要 / 来源域名」。
 *
 * 设计要点（与旧实现保持同一套行为契约）：
 *   1. 查询词清洗：去掉“请问/帮我查”等前缀、结尾标点，以及“是什么/怎么用/有哪些”等
 *      解释性尾巴，避免长问句被搜索引擎拆碎；清洗后不足 2 字则保留原词。
 *   2. 相关性自检与逐级回退：先搜主查询；命中率不达标时依次尝试“加双引号精确匹配”
 *      和“只保留最长的核心词”，并在结果首行注明实际使用的查询与原因。
 *   3. 结果去重：按规范化 URL 去重，同一域名最多保留 3 条；每条标注来源域名。
 *   4. 网络通道：先请求 Bing RSS（cn / www），拿不到结果再回退到 HTML 结果页解析。
 */

const DEFAULTS = { count: 8, maxCount: 20, timeoutMs: 12000, snippetChars: 180, perDomainMax: 3 };
const MIN_RELEVANCE = 0.34;
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

// 查询词末尾的解释性/疑问性后缀
const TRAILING_NOISE =
  /(是什么意思啊?|是怎么个意思|什么意思啊?|是啥意思|是什么样子的?|是什么样的|是什么|是啥|是哪个|是哪种|怎么使用呀?|怎么使用|如何使用|该咋用|怎么用|用法|怎么样|如何|为什么|为啥|原因是什么|有哪些|有什么|的科普|科普一下|科普|的解释|的解释是|的解释吗|介绍一下|介绍下|介绍|的定义|解释)$/;

// 查询词开头的客套/指令前缀
const LEADING_NOISE =
  /^(请问一下|请问|帮我查一下|帮我查|帮忙查一下|帮忙查|查一下|查查|搜一下|搜搜|搜索一下|搜索|search)[\s:：,，]*/i;

// 常见 HTML 实体映射表
const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ',
  middot: '·', hellip: '…', mdash: '—', ndash: '–', ldquo: '“', rdquo: '”',
  lsquo: '‘', rsquo: '’', laquo: '«', raquo: '»', '#39': "'", '#x27': "'", '#x2F': '/',
};

/** 反解数字实体与常见命名实体，未知命名实体原样保留 */
function unescapeHtml(raw) {
  const text = String(raw ?? '');
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-zA-Z#0-9]+);/g, (whole, key) => (key in NAMED_ENTITIES ? NAMED_ENTITIES[key] : whole));
}

/** 去掉 CDATA 包裹与标签，解实体并压缩空白 */
function stripMarkup(raw) {
  const noCdata = String(raw ?? '').replace(/<!\[CDATA\[|\]\]>/g, '');
  const noTags = noCdata.replace(/<[^>]*>/g, ' ');
  return unescapeHtml(noTags).replace(/\s+/g, ' ').trim();
}

function trimTo(text, max) {
  const s = String(text ?? '').trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

/** Bing 的 ck/a 跳转链接里，u 参数是带 a1 前缀的 base64url 目标地址 */
function resolveRedirect(href) {
  const original = String(href ?? '').trim();
  try {
    const u = new URL(original);
    if (!/(^|\.)bing\.com$/i.test(u.hostname)) return original;
    const encoded = u.searchParams.get('u');
    if (!encoded || !encoded.startsWith('a1')) return original;
    const b64 = encoded.slice(2).replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), '=');
    const target = Buffer.from(padded, 'base64').toString('utf8');
    return /^https?:\/\//i.test(target) ? target : original;
  } catch {
    return original;
  }
}

/** 清洗查询词：去前缀、去尾标点，循环剥离解释性后缀（每轮至少保留 2 字） */
function tidyQuery(input) {
  let q = String(input ?? '').trim();
  q = q.replace(LEADING_NOISE, '').replace(/[?？。！!]+$/g, '').trim();
  for (let round = 0; round < 8; round++) {
    const trimmed = q.replace(TRAILING_NOISE, '').trim();
    if (trimmed === q || trimmed.length < 2) break;
    q = trimmed;
  }
  return q.replace(/[?？]+$/g, '').trim();
}

/** 把查询切成小写词元：按空白/逗号/顿号/加号/竖线/斜杠分隔，只留 >= 2 字符的片段 */
function splitTerms(query) {
  return String(query ?? '')
    .toLowerCase()
    .split(/[\s,，、+|｜/]+/)
    .map((term) => term.replace(/^["'“”]+|["'“”]+$/g, '').trim())
    .filter((term) => term.length >= 2);
}

/**
 * 相关性评分：标题或摘要中命中查询词元的结果占比。
 * 词元 >= 3 个时要求单条结果至少命中 2 个词元，且命中至少一个“强词”
 * （长度 >= 5 或包含连续 3 个以上汉字）；词元很少时只要求命中一个。
 */
function scoreRelevance(query, rows) {
  const terms = splitTerms(query);
  if (terms.length === 0) return rows.length > 0 ? 1 : 0;
  if (rows.length === 0) return 0;
  const strongTerms = terms.filter((term) => term.length >= 5 || /[\u4e00-\u9fa5]{3,}/.test(term));
  const needed = terms.length >= 3 ? 2 : 1;
  let matchedRows = 0;
  for (const row of rows) {
    const haystack = `${row.title} ${row.snippet}`.toLowerCase();
    const hits = terms.filter((term) => haystack.includes(term));
    const strongHit = strongTerms.length === 0 || strongTerms.some((term) => haystack.includes(term));
    if (hits.length >= needed && strongHit) matchedRows += 1;
  }
  return matchedRows / rows.length;
}

/** 解析 Bing RSS：逐个 <item> 取标题、链接、描述 */
function readRssFeed(xml) {
  const rows = [];
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
  for (const item of items) {
    const rawTitle = (item.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
    const rawLink = ((item.match(/<link>([\s\S]*?)<\/link>/i) || [])[1] || '')
      .replace(/<!\[CDATA\[|\]\]>/g, '')
      .trim();
    const rawDesc = (item.match(/<description[^>]*>([\s\S]*?)<\/description>/i) || [])[1] || '';
    const title = stripMarkup(rawTitle);
    const url = resolveRedirect(unescapeHtml(rawLink));
    const snippet = stripMarkup(rawDesc);
    if (title && /^https?:\/\//i.test(url)) rows.push({ title, url, snippet });
  }
  return rows;
}

/** 解析 Bing HTML：每个 b_algo 条目里取 h2 > a 的链接与标题，以及摘要段落 */
function readHtmlPage(html) {
  const rows = [];
  const blocks = html.match(/<li class="b_algo"[\s\S]*?<\/li>/gi) || [];
  for (const block of blocks) {
    const anchor = block.match(/<h2[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!anchor) continue;
    const url = resolveRedirect(unescapeHtml(anchor[1]));
    const title = stripMarkup(anchor[2]);
    const para = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i)
      || block.match(/<div class="b_caption"[^>]*>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i);
    const snippet = stripMarkup(para ? para[1] : '');
    if (title && /^https?:\/\//i.test(url)) rows.push({ title, url, snippet });
  }
  return rows;
}

/** 带 AbortController 超时的 GET 请求 */
async function requestPage(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULTS.timeoutMs);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'user-agent': BROWSER_UA,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
    });
    const body = await res.text();
    return { status: res.status, body };
  } finally {
    clearTimeout(timer);
  }
}

/** 按 cn RSS → www RSS → cn HTML → www HTML 的顺序尝试，返回首个非空结果 */
async function queryBing(query, count, mkt) {
  const q = encodeURIComponent(query);
  const channels = [
    { url: `https://cn.bing.com/search?q=${q}&format=rss&count=${count}&mkt=${mkt}`, kind: 'rss' },
    { url: `https://www.bing.com/search?q=${q}&format=rss&count=${count}&mkt=${mkt}`, kind: 'rss' },
    { url: `https://cn.bing.com/search?q=${q}&count=${count}&mkt=${mkt}&setlang=zh-CN`, kind: 'html' },
    { url: `https://www.bing.com/search?q=${q}&count=${count}&mkt=${mkt}`, kind: 'html' },
  ];
  const errors = [];
  for (const channel of channels) {
    try {
      const { status, body } = await requestPage(channel.url);
      if (status !== 200 || !body) {
        errors.push(`${channel.kind}:${status}`);
        continue;
      }
      const rows = channel.kind === 'rss' ? readRssFeed(body) : readHtmlPage(body);
      if (rows.length > 0) return { results: rows, endpoint: channel.kind, errors };
      errors.push(`${channel.kind}:0 条`);
    } catch (err) {
      const reason = err?.name === 'AbortError' ? '超时' : (err?.message ?? String(err));
      errors.push(`${channel.kind}:${reason}`);
    }
  }
  return { results: [], endpoint: '', errors };
}

/** URL 归一去重 + 单域名限流；空的域名计数不参与限流 */
function selectUnique(rows) {
  const seen = new Set();
  const domainCount = new Map();
  const kept = [];
  for (const row of rows) {
    const key = row.url.replace(/[#?].*$/, '').replace(/\/$/, '').toLowerCase();
    if (seen.has(key)) continue;
    const domain = hostOf(row.url);
    const already = domainCount.get(domain) || 0;
    if (domain && already >= DEFAULTS.perDomainMax) continue;
    seen.add(key);
    domainCount.set(domain, already + 1);
    kept.push({ ...row, domain: domain || '(未知来源)' });
  }
  return kept;
}

/** 执行一轮搜索：请求、去重截断、计算相关性 */
async function runRound(query, label, count, mkt) {
  const { results, endpoint, errors } = await queryBing(query, count, mkt);
  const list = selectUnique(results).slice(0, count);
  return { label, query, list, endpoint, errors, rel: scoreRelevance(query, list) };
}

/**
 * 自检式搜索：
 *   主查询 → 若相关性低于门槛，尝试加引号精确匹配 → 仍不合格则仅用最长核心词；
 *   始终保留相关性最高的一轮，fallback 标记是否经过回退。
 */
async function smartSearch(initialQuery, count, mkt) {
  const rounds = [];
  let winner = await runRound(initialQuery, '主查询', count, mkt);
  rounds.push(winner);
  if (winner.list.length > 0 && winner.rel >= MIN_RELEVANCE) return { best: winner, rounds, fallback: false };

  const quoted = await runRound(`"${initialQuery}"`, '加引号', count, mkt);
  rounds.push(quoted);
  if (quoted.list.length > 0 && quoted.rel > winner.rel) winner = quoted;
  if (winner.list.length > 0 && winner.rel >= MIN_RELEVANCE) return { best: winner, rounds, fallback: true };

  const longestFirst = splitTerms(initialQuery).sort((a, b) => b.length - a.length);
  if (longestFirst.length > 1) {
    const core = await runRound(longestFirst[0], `核心词 ${longestFirst[0]}`, count, mkt);
    rounds.push(core);
    if (core.list.length > 0 && core.rel >= winner.rel) winner = core;
  }
  return { best: winner, rounds, fallback: true };
}

// 旧版 inputSchema 简写定义，保留给默认导出的 bingTool
const bingTool = {
  name: 'bing_search',
  // 暴露到全部会话（含 web / 终端等非 QQ 通道）
  expose: 'all',
  description:
    '用 Bing 搜网页, 返回标题+链接+摘要+来源域名。查询词已做卫生处理(自动剥掉"是什么/是什么意思"这类长尾巴再搜, 长词形查询不再被切碎); 多词混排导致结果跑偏时会自动回退(加引号/只搜核心词)并注明。查事实/梗/人物/新闻/资料时用它, 比模型记忆可靠。',
  inputSchema: {
    query: { type: 'string', required: true, description: '搜索词, 越短越准, 如 "性转马尔福"' },
    count: { type: 'integer', description: `返回条数, 默认 ${DEFAULTS.count}, 上限 ${DEFAULTS.maxCount}` },
    site: { type: 'string', description: '限定站点, 如 zh.moegirl.org.cn(会拼成 site:xxx 前缀)' },
    quote: { type: 'boolean', description: 'true=直接给查询词加英文双引号做完全匹配' },
    raw: { type: 'boolean', description: 'true=不做查询词卫生, 原样搜(排查对比用)' },
    mkt: { type: 'string', description: '市场/语言, 默认 zh-CN, 查英文资料可传 en-US' },
  },
  run: async (args) => {
    const a = args || {};
    const original = String(a.query ?? '').trim();
    if (!original) return { ok: false, msg: '缺少 query(要搜什么?)' };

    let used = a.raw ? original : tidyQuery(original);
    if (!used || used.length < 2) used = original;
    if (a.site) used = `site:${String(a.site).trim()} ${used}`;
    if (a.quote && !used.startsWith('"')) used = `"${used}"`;

    const count = Math.max(1, Math.min(DEFAULTS.maxCount, Math.round(Number(a.count) || DEFAULTS.count)));
    const mkt = String(a.mkt || 'zh-CN').trim() || 'zh-CN';

    const { best, fallback } = await smartSearch(used, count, mkt);

    if (best.list.length === 0) {
      return {
        ok: false,
        msg: `Bing 没有可用的结果(查询词: "${used}")。尝试记录: ${best.errors.join('; ') || '无'}\n换个更短的核心词再试一次。`,
      };
    }

    const notes = [];
    if (used !== original) notes.push(`卫生处理: "${original}" → "${used}"`);
    if (fallback) notes.push(`已自动回退, 实际用的是【${best.label}: ${best.query}】`);
    if (best.rel < MIN_RELEVANCE) {
      notes.push(
        fallback
          ? `按核心词的相关性约 ${Math.round(best.rel * 100)}%(有些结果没直接提到该词), 自行判断够不够用`
          : `相关性偏低(${Math.round(best.rel * 100)}% 命中), 结果可能不沾边, 建议换更短的核心词`
      );
    }

    const header = notes.length ? notes.join('；') : '主查询直出';
    const lines = [
      `Bing 搜到 ${best.list.length} 条(${header}；${(best.endpoint || 'rss').toUpperCase()} 通道):`,
    ];
    best.list.forEach((row, index) => {
      lines.push(`${index + 1}. [${row.domain}] ${row.title}`);
      lines.push(`   ${row.url}`);
      if (row.snippet) lines.push(`   ${trimTo(row.snippet, DEFAULTS.snippetChars)}`);
    });
    return { ok: true, msg: lines.join('\n') };
  },
};

/**
 * 插件入口：把 bingTool 适配到 ultra 的 tools.register 契约。
 * 参数使用标准 JSON Schema，输出统一为 { text }；失败时抛出错误。
 */
export function apply(ctx, config = {}) {
  const tools = ctx?.get?.('tools');
  if (!tools?.register) {
    (ctx?.logger ?? console)?.warn?.('im-qqbot: bing_search 未注册（tools 服务不可用）');
    return;
  }
  const defaultMarket = typeof config?.mkt === 'string' && config.mkt ? config.mkt : undefined;
  const parameters = {
    type: 'object',
    properties: {
      query: { type: 'string', description: '搜索词，越短越准，如 "性转马尔福"' },
      count: { type: 'integer', description: `返回条数，默认 ${DEFAULTS.count}，上限 ${DEFAULTS.maxCount}` },
      site: { type: 'string', description: '限定站点，如 zh.moegirl.org.cn（会拼成 site:xxx 前缀）' },
      quote: { type: 'boolean', description: 'true=直接给查询词加英文双引号做完全匹配' },
      raw: { type: 'boolean', description: 'true=不做查询词卫生，原样搜（排查对比用）' },
      mkt: { type: 'string', description: '市场/语言，默认 zh-CN，查英文资料可传 en-US' },
    },
    required: ['query'],
    additionalProperties: false,
  };
  tools.register({
    name: 'bing_search',
    description: String(bingTool.description),
    parameters,
    output: {
      schema: {
        type: 'object',
        properties: { text: { type: 'string' } },
        required: ['text'],
        additionalProperties: false,
      },
      render: (_args, value) => [{ type: 'text', text: String(value?.text ?? '') }],
    },
    async execute(args) {
      const input = { ...(args && typeof args === 'object' ? args : {}) };
      if (defaultMarket && !input.mkt) input.mkt = defaultMarket;
      const outcome = await bingTool.run(input);
      if (!outcome.ok) throw new Error(String(outcome.msg ?? 'Bing 搜索失败'));
      return { text: String(outcome.msg ?? '') };
    },
  });
  (ctx?.logger ?? console)?.info?.('im-qqbot: extras 工具 bing_search 已注册');
}

export default { name: 'qqbot-bing-tool', apply, bingTool };
