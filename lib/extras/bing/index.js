/**
 * bing_search — 用 Bing 检索网页。
 *
 * 本文件按「查询词处理 → 通道抓取 → 结果整形 → 输出」分层实现：
 *   - 查询词用显式词表（前缀、疑问尾巴）构造正则，避免长问句被拆碎；
 *   - 相关性用词元命中率评估，不达标时按 加引号 → 最长核心词 的顺序回退；
 *   - 取数先走 RSS，再走 HTML，每个通道都记录失败原因；
 *   - 结果按规范化 URL 去重，并限制同一域名出现次数。
 * 对外保留 bingTool.run 钩子，apply 注册的 execute 始终通过它取结果。
 */

const LIMITS = Object.freeze({
  count: 8,
  maxCount: 20,
  timeoutMs: 12000,
  snippetChars: 180,
  perDomainMax: 3,
});
const MIN_RELEVANCE = 0.34;
const DEFAULT_MARKET = 'zh-CN';
const TOOL_NAME = 'bing_search';
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

// ---- 查询词词表 ----

const QUESTION_TAILS = [
  '是什么意思啊?', '是怎么个意思', '什么意思啊?', '是啥意思', '是什么样子的?', '是什么样的',
  '是什么', '是啥', '是哪个', '是哪种', '怎么使用呀?', '怎么使用', '如何使用', '该咋用',
  '怎么用', '用法', '怎么样', '如何', '为什么', '为啥', '原因是什么', '有哪些', '有什么',
  '的科普', '科普一下', '科普', '的解释', '的解释是', '的解释吗', '介绍一下', '介绍下',
  '介绍', '的定义', '解释',
];
const TAIL_PATTERN = new RegExp(`(?:${QUESTION_TAILS.join('|')})$`);

const REQUEST_PREFIXES = [
  '请问一下', '请问', '帮我查一下', '帮我查', '帮忙查一下', '帮忙查', '查一下', '查查',
  '搜一下', '搜搜', '搜索一下', '搜索', 'search',
];
const PREFIX_PATTERN = new RegExp(`^(?:${REQUEST_PREFIXES.join('|')})[\\s:：,，]*`, 'i');

const SITE_SCOPE = (site, query) => `site:${String(site).trim()} ${query}`;

// ---- 字符与标记处理 ----

const CDATA_MARK = /<!\[CDATA\[|\]\]>/g;
const MARKUP_TAG = /<[^>]*>/g;
const ANY_SPACE = /\s+/g;
const HTTP_LINK = /^https?:\/\//i;
const URL_EDGE_NOISE = /[#?].*$/;

const NAMED_ENTITIES = new Map([
  ['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"],
  ['nbsp', ' '], ['ensp', ' '], ['emsp', ' '], ['middot', '·'], ['hellip', '…'],
  ['mdash', '—'], ['ndash', '–'], ['ldquo', '“'], ['rdquo', '”'], ['lsquo', '‘'],
  ['rsquo', '’'], ['laquo', '«'], ['raquo', '»'], ['#39', "'"], ['#x27', "'"], ['#x2F', '/'],
]);

function decodeEntities(input) {
  const text = String(input ?? '');
  return text
    .replace(/&#x([0-9a-f]+);/gi, (whole, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (whole, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-zA-Z#0-9]+);/g, (whole, key) => NAMED_ENTITIES.get(key) ?? whole);
}

const BLOCK_LINK = /<a\b[^>]*\bhref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i;
const H2_OPEN = /<h2\b[^>]*>/i;

function visibleText(input) {
  const unwrapped = String(input ?? '').replace(CDATA_MARK, '');
  return decodeEntities(unwrapped.replace(MARKUP_TAG, ' ')).replace(ANY_SPACE, ' ').trim();
}

function clipText(input, length) {
  const text = String(input ?? '').trim();
  return text.length > length ? `${text.slice(0, length)}…` : text;
}

// ---- URL 工具 ----

function parseUrl(input) {
  try { return new URL(input); } catch { return null; }
}

function hostOf(url) {
  const parsed = parseUrl(url);
  return parsed ? parsed.hostname.replace(/^www\./i, '') : '';
}

function urlCacheKey(url) {
  return url.replace(URL_EDGE_NOISE, '').replace(/\/$/, '').toLowerCase();
}

const BING_HOST = /(^|\.)bing\.com$/i;

/** 解包 Bing 的 /ck/a 跳转：u 参数是带 a1 前缀的 base64url 目标地址 */
function unwrapResultLink(href) {
  const original = String(href ?? '').trim();
  const parsed = parseUrl(original);
  if (!parsed || !BING_HOST.test(parsed.hostname)) return original;
  const token = parsed.searchParams.get('u');
  if (!token || !token.startsWith('a1')) return original;
  const decoded = Buffer.from(token.slice(2), 'base64url').toString('utf8');
  return HTTP_LINK.test(decoded) ? decoded : original;
}

// ---- 查询词清洗与相关性 ----

function tidyQuery(input) {
  let query = String(input ?? '').trim().replace(PREFIX_PATTERN, '').replace(/[?？。！!]+$/g, '').trim();
  for (let pass = 0; pass < 8; pass += 1) {
    const shorter = query.replace(TAIL_PATTERN, '').trim();
    if (shorter === query || shorter.length < 2) break;
    query = shorter;
  }
  return query.replace(/[?？]+$/g, '').trim();
}

const TERM_BREAK = /[\s,，、+|｜/]+/;
const EDGE_QUOTES = /^["'“”]+|["'“”]+$/g;
const CJK_RUN = /[\u4e00-\u9fa5]{3,}/;

function splitTerms(query) {
  const terms = [];
  for (const chunk of String(query ?? '').toLowerCase().split(TERM_BREAK)) {
    const term = chunk.replace(EDGE_QUOTES, '').trim();
    if (term.length >= 2) terms.push(term);
  }
  return terms;
}

function countHits(needles, haystack) {
  let hits = 0;
  for (const needle of needles) if (haystack.includes(needle)) hits += 1;
  return hits;
}

function scoreRelevance(query, rows) {
  const terms = splitTerms(query);
  if (rows.length === 0) return 0;
  if (terms.length === 0) return 1;
  const strongTerms = terms.filter((term) => term.length >= 5 || CJK_RUN.test(term));
  const minHits = terms.length >= 3 ? 2 : 1;
  let matchedRows = 0;
  for (const row of rows) {
    const haystack = `${row.title} ${row.snippet}`.toLowerCase();
    if (countHits(terms, haystack) < minHits) continue;
    if (strongTerms.length > 0 && countHits(strongTerms, haystack) === 0) continue;
    matchedRows += 1;
  }
  return matchedRows / rows.length;
}

// ---- RSS / HTML 解析 ----

const RSS_ITEM = /<item\b[^>]*>[\s\S]*?<\/item>/gi;
const ALGO_RESULT = /<li class="b_algo"[\s\S]*?<\/li>/gi;
const CAPTION_TEXT = /<p[^>]*>([\s\S]*?)<\/p>/i;
const TITLE_BLOCK = /<title[^>]*>([\s\S]*?)<\/title>/i;
const LINK_BLOCK = /<link>([\s\S]*?)<\/link>/i;
const SUMMARY_BLOCK = /<description[^>]*>([\s\S]*?)<\/description>/i;

function firstCapture(block, pattern) {
  const hit = pattern.exec(block);
  return hit ? hit[1] : '';
}

function readRssFeed(xml) {
  const rows = [];
  for (const item of String(xml ?? '').match(RSS_ITEM) ?? []) {
    const title = visibleText(firstCapture(item, TITLE_BLOCK));
    const url = unwrapResultLink(decodeEntities(firstCapture(item, LINK_BLOCK).replace(CDATA_MARK, '').trim()));
    const snippet = visibleText(firstCapture(item, SUMMARY_BLOCK));
    if (title && HTTP_LINK.test(url)) rows.push({ title, url, snippet });
  }
  return rows;
}

function readHtmlPage(html) {
  const rows = [];
  for (const [block] of String(html ?? '').matchAll(ALGO_RESULT)) {
    const heading = H2_OPEN.exec(block);
    const link = heading ? BLOCK_LINK.exec(block.slice(heading.index + heading[0].length)) : null;
    if (!link) continue;
    const url = unwrapResultLink(decodeEntities(link[1]));
    const title = visibleText(link[2]);
    if (!title || !HTTP_LINK.test(url)) continue;
    const caption = CAPTION_TEXT.exec(block);
    rows.push({ title, url, snippet: visibleText(caption ? caption[1] : '') });
  }
  return rows;
}

// ---- 网络请求 ----

const PAGE_HEADERS = {
  'user-agent': BROWSER_UA,
  accept: ['text/html', 'application/xhtml+xml', 'application/xml;q=0.9', '*/*;q=0.8'].join(','),
  'accept-language': ['zh-CN,zh;q=0.9', 'en;q=0.8'].join(','),
};

async function withDeadline(ms, job) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return Promise.resolve().then(() => job(controller.signal)).finally(() => clearTimeout(timer));
}

function requestPage(url) {
  return withDeadline(LIMITS.timeoutMs, async (signal) => {
    const response = await fetch(url, { headers: PAGE_HEADERS, redirect: 'follow', signal });
    return { status: response.status, body: await response.text() };
  });
}

const CHANNELS = [
  { host: 'cn.bing.com', kind: 'rss', extra: '&format=rss' },
  { host: 'www.bing.com', kind: 'rss', extra: '&format=rss' },
  { host: 'cn.bing.com', kind: 'html', extra: '&setlang=zh-CN' },
  { host: 'www.bing.com', kind: 'html', extra: '' },
];

function channelUrl(channel, query, count, market) {
  const base = `https://${channel.host}/search?q=${encodeURIComponent(query)}`;
  return channel.kind === 'rss'
    ? `${base}&format=rss&count=${count}&mkt=${market}`
    : `${base}&count=${count}&mkt=${market}${channel.extra}`;
}

function failureReason(error) {
  return error?.name === 'AbortError' ? '超时' : (error?.message ?? String(error));
}

async function collectFromBing(query, count, market) {
  const attempts = [];
  for (const channel of CHANNELS) {
    let page;
    try { page = await requestPage(channelUrl(channel, query, count, market)); }
    catch (error) { attempts.push(`${channel.kind}:${failureReason(error)}`); continue; }
    if (page.status !== 200 || !page.body) {
      attempts.push(`${channel.kind}:${page.status}`);
      continue;
    }
    const rows = channel.kind === 'rss' ? readRssFeed(page.body) : readHtmlPage(page.body);
    if (rows.length > 0) return { rows, channel: channel.kind, attempts };
    attempts.push(`${channel.kind}:0 条`);
  }
  return { rows: [], channel: '', attempts };
}

// ---- 去重、回退与结果整理 ----

function selectUnique(rows) {
  const keptKeys = new Set();
  const domainLoad = new Map();
  const selected = [];
  for (const row of rows) {
    const key = urlCacheKey(row.url);
    if (keptKeys.has(key)) continue;
    const domain = hostOf(row.url);
    const load = domain ? (domainLoad.get(domain) ?? 0) : 0;
    if (domain && load >= LIMITS.perDomainMax) continue;
    keptKeys.add(key);
    if (domain) domainLoad.set(domain, load + 1);
    selected.push({ ...row, domain: domain || '(未知来源)' });
  }
  return selected;
}

async function attemptSearch(query, label, count, market) {
  const fetched = await collectFromBing(query, count, market);
  const list = selectUnique(fetched.rows).slice(0, count);
  return {
    label,
    query,
    list,
    endpoint: fetched.channel,
    errors: fetched.attempts,
    rel: scoreRelevance(query, list),
  };
}

function hasRows(round) {
  return round.list.length > 0;
}

function isUsable(round) {
  return hasRows(round) && round.rel >= MIN_RELEVANCE;
}

async function smartSearch(initialQuery, count, market) {
  const rounds = [];
  const run = async (query, label) => {
    const round = await attemptSearch(query, label, count, market);
    rounds.push(round);
    return round;
  };

  let best = await run(initialQuery, '主查询');
  if (isUsable(best)) return { best, rounds, fallback: false };

  const quoted = await run(`"${initialQuery}"`, '加引号');
  if (hasRows(quoted) && quoted.rel > best.rel) best = quoted;
  if (isUsable(best)) return { best, rounds, fallback: true };

  const rankedTerms = splitTerms(initialQuery).sort((left, right) => right.length - left.length);
  if (rankedTerms.length > 1) {
    const core = await run(rankedTerms[0], `核心词 ${rankedTerms[0]}`);
    if (hasRows(core) && core.rel >= best.rel) best = core;
  }
  return { best, rounds, fallback: true };
}

function failure(msg) {
  return { ok: false, msg };
}

function relevanceNote(best, fallback) {
  const percent = Math.round(best.rel * 100);
  return fallback
    ? `按核心词的相关性约 ${percent}%(有些结果没直接提到该词), 自行判断够不够用`
    : `相关性偏低(${percent}% 命中), 结果可能不沾边, 建议换更短的核心词`;
}

function headerNotes({ used, original, best, fallback }) {
  const reasons = [
    used !== original && `卫生处理: "${original}" → "${used}"`,
    fallback && `已自动回退, 实际用的是【${best.label}: ${best.query}】`,
    best.rel < MIN_RELEVANCE && relevanceNote(best, fallback),
  ].filter(Boolean);
  return reasons.join('；') || '主查询直出';
}

function formatResults(best, header) {
  const lines = [`Bing 搜到 ${best.list.length} 条(${header}；${(best.endpoint || 'rss').toUpperCase()} 通道):`];
  for (const [index, row] of best.list.entries()) {
    lines.push(`${index + 1}. [${row.domain}] ${row.title}`);
    lines.push(`   ${row.url}`);
    if (row.snippet) lines.push(`   ${clipText(row.snippet, LIMITS.snippetChars)}`);
  }
  return lines.join('\n');
}

async function searchAndFormat(rawArgs) {
  const args = rawArgs || {};
  const original = String(args.query ?? '').trim();
  if (!original) return failure('缺少 query(要搜什么?)');

  const cleaned = args.raw ? original : tidyQuery(original);
  let used = cleaned && cleaned.length >= 2 ? cleaned : original;
  if (args.site) used = SITE_SCOPE(args.site, used);
  if (args.quote && !used.startsWith('"')) used = `"${used}"`;

  const wanted = Math.round(Number(args.count) || LIMITS.count);
  const count = Math.min(LIMITS.maxCount, Math.max(1, wanted));
  const market = String(args.mkt || DEFAULT_MARKET).trim() || DEFAULT_MARKET;

  const { best, fallback } = await smartSearch(used, count, market);
  if (best.list.length === 0) {
    const tried = best.errors.join('; ') || '无';
    return failure(`Bing 没有可用的结果(查询词: "${used}")。尝试记录: ${tried}\n换个更短的核心词再试一次。`);
  }
  return { ok: true, msg: formatResults(best, headerNotes({ used, original, best, fallback })) };
}

// ---- 工具定义 ----

const field = (type, description, extra = {}) => ({ type, description, ...extra });
const TOOL_DESCRIPTION = '用 Bing 搜网页, 返回标题+链接+摘要+来源域名。查询词已做卫生处理(自动剥掉"是什么/是什么意思"这类长尾巴再搜, 长词形查询不再被切碎); 多词混排导致结果跑偏时会自动回退(加引号/只搜核心词)并注明。查事实/梗/人物/新闻/资料时用它, 比模型记忆可靠。';

const bingTool = {
  name: TOOL_NAME,
  expose: 'all',
  description: TOOL_DESCRIPTION,
  inputSchema: {
    query: field('string', '搜索词, 越短越准, 如 "性转马尔福"', { required: true }),
    count: field('integer', `返回条数, 默认 ${LIMITS.count}, 上限 ${LIMITS.maxCount}`),
    site: field('string', '限定站点, 如 zh.moegirl.org.cn(会拼成 site:xxx 前缀)'),
    quote: field('boolean', 'true=直接给查询词加英文双引号做完全匹配'),
    raw: field('boolean', 'true=不做查询词卫生, 原样搜(排查对比用)'),
    mkt: field('string', '市场/语言, 默认 zh-CN, 查英文资料可传 en-US'),
  },
  run: searchAndFormat,
};

// ---- 插件入口 ----

const PARAMETERS = {
  type: 'object',
  properties: {
    query: field('string', '搜索词，越短越准，如 "性转马尔福"'),
    count: field('integer', `返回条数，默认 ${LIMITS.count}，上限 ${LIMITS.maxCount}`),
    site: field('string', '限定站点，如 zh.moegirl.org.cn（会拼成 site:xxx 前缀）'),
    quote: field('boolean', 'true=直接给查询词加英文双引号做完全匹配'),
    raw: field('boolean', 'true=不做查询词卫生，原样搜（排查对比用）'),
    mkt: field('string', '市场/语言，默认 zh-CN，查英文资料可传 en-US'),
  },
  required: ['query'],
  additionalProperties: false,
};

const TEXT_OUTPUT = {
  schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
  render: (_args, value) => [{ type: 'text', text: String(value?.text ?? '') }],
};

export function apply(ctx, config = {}) {
  const registry = ctx?.get?.('tools');
  const logger = ctx?.logger ?? console;
  if (!registry?.register) {
    logger?.warn?.('im-qqbot: bing_search 未注册（tools 服务不可用）');
    return;
  }
  const configuredMarket = typeof config?.mkt === 'string' && config.mkt ? config.mkt : undefined;

  registry.register({
    name: TOOL_NAME,
    description: TOOL_DESCRIPTION,
    parameters: PARAMETERS,
    output: TEXT_OUTPUT,
    async execute(args) {
      const input = { ...(args && typeof args === 'object' ? args : {}) };
      if (configuredMarket && !input.mkt) input.mkt = configuredMarket;
      const outcome = await bingTool.run(input);
      if (!outcome.ok) throw new Error(String(outcome.msg ?? 'Bing 搜索失败'));
      return { text: String(outcome.msg ?? '') };
    },
  });
  logger?.info?.('im-qqbot: extras 工具 bing_search 已注册');
}

export default { name: 'qqbot-bing-tool', apply, bingTool };
