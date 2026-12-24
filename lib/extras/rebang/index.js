/**
 * qqbot-rebang-tool — 今日热榜聚合。
 *
 * 实现分四层：
 *   1. 目录：平台键 → 显示名 + 聚合接口参数（元组定义），B 站标记为直连官方接口；
 *   2. 取数：每个来源一个 loader，统一走带 TTL 的 responseCache，B 站固定返回对应的榜单标签；
 *   3. 整形：从接口负载中抽出条目，标题/链接/热度分别归一；
 *   4. 输出：按目录顺序分节排版，并注明实际数据源。
 */
export const name = 'qqbot-rebang-tool';
export const inject = ['tools'];

const TOOL = 'rebang_hot';
const AGGREGATOR = 'https://rebang.today/api/latest-list';
const MOBILE_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';
const REQUEST_TIMEOUT_MS = 12_000;
const CACHE_TTL_MS = 300_000;
const MIN_ITEMS = 3;
const MAX_LIMIT = 10;
const WAN = 10_000;

const BILI_POPULAR_URL = 'https://api.bilibili.com/x/web-interface/popular';
const BILI_RANKING_URL = 'https://api.bilibili.com/x/web-interface/ranking';
const BILI_RANKING_V2_URL = 'https://api.bilibili.com/x/web-interface/ranking/v2';

const FEED_LABELS = {
  popular: 'B站官方热门',
  ranking: 'B站官方排行榜',
};

// [平台键, 显示名, 聚合 tab, 聚合 sub_tab]；聚合 tab 为 null 表示该平台直连官方接口
const CATALOG = [
  ['weibo', '微博', 'weibo', 'search'],
  ['zhihu', '知乎', 'zhihu', null],
  ['douyin', '抖音', 'douyin', null],
  ['bilibili', 'B站', null, null],
  ['baidu', '百度', 'baidu', 'realtime'],
  ['toutiao', '今日头条', 'toutiao', null],
  ['tencent-news', '腾讯新闻', 'tencent-news', 'hot'],
  ['douban-community', '豆瓣', 'douban-community', 'discussion'],
  ['ithome', 'IT之家', 'ithome', 'today'],
  ['36kr', '36氪', '36kr', 'hotlist'],
  ['sspai', '少数派', 'sspai', 'hottest'],
  ['thepaper', '澎湃新闻', 'thepaper', 'hot'],
];

const SOURCE_KEYS = CATALOG.map(([key]) => key);
const BILIBILI = 'bilibili';
const isDirect = (key) => key === BILIBILI;

const responseCache = new Map();

function aggParams(key) {
  const entry = CATALOG.find(([id]) => id === key);
  return entry[2] ? { tab: entry[2], ...(entry[3] ? { sub_tab: entry[3] } : {}) } : {};
}

function squash(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

function hasValue(value) {
  return value !== undefined && value !== null && value !== '';
}

// ---- 缓存 ----

function readCache(key) {
  const entry = responseCache.get(key);
  if (!entry) return null;
  return Date.now() - entry.at < CACHE_TTL_MS ? entry : null;
}

function writeCache(key, items, label) {
  const entry = { at: Date.now(), items, label };
  responseCache.set(key, entry);
  return entry;
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// ---- 条目整形 ----

function heatLabel(raw) {
  const item = raw || {};
  const text = squash(item.heat_str) || squash(item.label);
  if (text) return text;
  const heatNumber = Number(item.heat_num);
  if (Number.isFinite(heatNumber)) {
    return heatNumber >= WAN ? `${(heatNumber / WAN).toFixed(1)}万` : String(heatNumber);
  }
  if (hasValue(item.hot_num)) return `${item.hot_num}`;
  const views = Number(item.view);
  if (item.view !== undefined && item.view !== null && Number.isFinite(views)) {
    return views >= WAN ? `${(views / WAN).toFixed(1)}万播放` : `${views} 播放`;
  }
  if (item.danmaku !== undefined && item.danmaku !== null && Number.isFinite(Number(item.danmaku))) {
    return `${Number(item.danmaku)} 弹幕`;
  }
  return '';
}

function bvidLink(bvid) {
  return bvid ? `https://www.bilibili.com/video/${bvid}` : '';
}

function normalizeEntry(source) {
  const title = squash(source.title || source.word || source.name);
  const link = source.www_url || source.url || source.link || bvidLink(source.bvid);
  return { title, url: squash(link), heat: heatLabel(source) };
}

function parseListField(payload) {
  const list = payload?.list;
  if (Array.isArray(list)) return list;
  if (typeof list !== 'string') return [];
  try { return JSON.parse(list); } catch { return []; }
}

function keepItems(rows, limit) {
  return rows.slice(0, Math.max(limit, MIN_ITEMS)).map(normalizeEntry).filter((item) => item.title);
}

// ---- 聚合接口（rebang.today）----

function aggregatorUrl(key) {
  const query = new URLSearchParams({
    ...aggParams(key),
    list_mode: '2',
    page: '1',
    page_size: '20',
  });
  return `${AGGREGATOR}?${query}`;
}

const jsonGet = (url, headers = {}) => fetch(url, {
  headers: { accept: 'application/json', 'user-agent': MOBILE_UA, ...headers },
  redirect: 'follow',
  signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
});

const fetchAggregatorPage = (url) => jsonGet(url);

function checkAggregatorPayload(json) {
  if (json?.code !== 200) throw new Error(`code ${json?.code ?? '?'} ${json?.msg ?? ''}`);
  return json;
}

async function loadAggregator(key, limit) {
  const url = aggregatorUrl(key);
  const response = await fetchAggregatorPage(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const payload = checkAggregatorPayload(await response.json());
  let items = keepItems(parseListField(payload.data), limit);

  if (items.length < MIN_ITEMS) {
    // 聚合接口偶尔返回残缺列表：稍等后重试一次，仍不足则不写入缓存
    await sleep(800);
    try {
      const retry = await fetchAggregatorPage(url);
      if (retry.ok) {
        const again = checkAggregatorPayload(await retry.json());
        const refreshed = keepItems(parseListField(again.data), limit);
        if (refreshed.length >= items.length) items = refreshed;
      }
    } catch { /* 保留首次结果 */ }
  }
  return items.length >= MIN_ITEMS ? writeCache(key, items) : { items, label: '' };
}

// ---- B 站官方接口 ----

const BILI_HEADERS = { accept: 'application/json', 'user-agent': MOBILE_UA, referer: 'https://www.bilibili.com/' };

async function bilibiliCall(url) {
  const response = await jsonGet(url, BILI_HEADERS);
  if (!response.ok) throw new Error(`bilibili HTTP ${response.status}`);
  const payload = await response.json();
  if (payload?.code !== 0) throw new Error(`bilibili code ${payload?.code ?? '?'}`);
  return payload?.data?.list ?? [];
}

function mapBilibiliRows(rows, limit) {
  return rows.slice(0, Math.max(limit, MIN_ITEMS)).map((video) => {
    const views = Number(video.stat?.view ?? video.play);
    return {
      title: squash(video.title),
      url: bvidLink(video.bvid),
      heat: views ? `${(views / WAN).toFixed(1)}万播放` : '',
    };
  }).filter((item) => item.title);
}

async function bilibiliRanking(limit) {
  const candidates = [
    `${BILI_RANKING_URL}?rid=0&day=3`,
    `${BILI_RANKING_V2_URL}?rid=0&type=all`,
  ];
  for (const url of candidates) {
    try {
      const items = mapBilibiliRows(await bilibiliCall(url), limit);
      if (items.length >= MIN_ITEMS) return items;
    } catch { /* 尝试下一个排榜接口 */ }
  }
  return [];
}

async function bilibiliPopular(limit) {
  const items = mapBilibiliRows(await bilibiliCall(`${BILI_POPULAR_URL}?ps=20&pn=1`), limit);
  return items.length >= MIN_ITEMS ? items : [];
}

const BILI_LOADERS = {
  popular: { label: FEED_LABELS.popular, first: bilibiliPopular, second: bilibiliRanking },
  ranking: { label: FEED_LABELS.ranking, first: bilibiliRanking, second: bilibiliPopular },
};

async function loadBilibili(limit, mode) {
  const cacheKey = `${BILIBILI}:${mode}`;
  const cached = readCache(cacheKey);
  if (cached) return cached;
  const loader = BILI_LOADERS[mode];
  let items = [];
  let label = loader.label;
  try { items = await loader.first(limit); } catch { items = []; }
  if (items.length < MIN_ITEMS) {
    // 首选接口无数据或失败时用另一个兜底，并按实际命中的榜单标注
    try {
      const backup = await loader.second(limit);
      if (backup.length >= MIN_ITEMS) {
        items = backup;
        label = backupLabel(mode);
      }
    } catch { /* 保持首选结果 */ }
  }
  return items.length >= MIN_ITEMS ? writeCache(cacheKey, items, label) : { items, label };
}

function backupLabel(mode) {
  return mode === 'ranking' ? FEED_LABELS.popular : FEED_LABELS.ranking;
}

// ---- 输出 ----

function biliApiHint(isRanking) {
  return isRanking
    ? `${BILI_RANKING_URL}?rid=0&day=3`
    : `${BILI_POPULAR_URL}`;
}

function sourceFooter(keys, usedFeed) {
  const onlyBili = keys.length === 1 && keys[0] === BILIBILI;
  const hasBili = keys.includes(BILIBILI);
  const api = biliApiHint(usedFeed.includes('排行榜'));
  if (onlyBili) return `数据源：${usedFeed}\n接口：${api}`;
  if (hasBili) return `数据源：B站=${usedFeed}（${api}）；其它平台=rebang.today`;
  return '数据源：rebang.today';
}

function renderReport(collected, limit, keys, usedFeed) {
  const sections = [`【今日热榜】${new Date().toLocaleDateString('zh-CN')}`];
  let count = 0;
  for (const [key, label] of CATALOG.map(([id, display]) => [id, display])) {
    const items = collected[key];
    if (!items || items.length === 0) continue;
    sections.push('', `## ${label}`);
    items.slice(0, limit).forEach((item, position) => {
      count += 1;
      const heat = item.heat ? `（${item.heat}）` : '';
      sections.push(`${position + 1}. ${item.title}${heat}`);
      if (item.url) sections.push(`   ${item.url}`);
    });
  }
  if (count === 0) sections.push('', '没有拉到热榜数据，可能是接口临时不可用。');
  sections.push('', sourceFooter(keys, usedFeed));
  return sections.join('\n');
}

// ---- 工具注册 ----

const TOOL_DESCRIPTION = 'Read today\'s aggregated hot lists from rebang.today (Weibo, Zhihu, Douyin, Bilibili (official popular feed by default; optional ranking), Baidu, Toutiao, Tencent News, Douban, ITHome, 36Kr, SSPAI, ThePaper). Use this when the user asks for 今日热榜/全网热搜/热点榜单. Optionally pass source (weibo/zhihu/douyin/bilibili/baidu/toutiao/...) to read one platform. Returns titles, heat and links. For Bilibili, popular is the official hot feed (closest to the app); ranking uses the official 3-day ranking when the newer ranking endpoint is risk-controlled.';

const PARAMETERS = {
  type: 'object',
  properties: {
    source: { type: 'string', description: `Optional platform key: ${SOURCE_KEYS.join(', ')}. Default=all.` },
    limit: {
      type: 'integer',
      description: 'Items per platform (minimum 3, default 3 for all, 5 for one platform; max 10).',
    },
    bili_mode: {
      type: 'string',
      enum: ['popular', 'ranking'],
      description: 'Bilibili mode: popular=official hot feed (default, closer to the app), ranking=official ranking (3-day when v2 is risk-controlled).',
    },
  },
  additionalProperties: false,
};

const OUTPUT = {
  schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
  render: (_args, value) => [{ type: 'text', text: value?.text }],
};

export function apply(ctx) {
  const registry = ctx.get('tools');
  if (!registry?.register) {
    ctx.logger?.warn('[qqbot-rebang-tool] tools 服务不可用，工具未注册');
    return;
  }

  async function collectSource(key, limit, biliMode) {
    if (isDirect(key)) return loadBilibili(limit, biliMode);
    const cached = readCache(key);
    return cached ?? loadAggregator(key, limit);
  }

  registry.register({
    name: TOOL,
    description: TOOL_DESCRIPTION,
    parameters: PARAMETERS,
    output: OUTPUT,
    async execute(args = {}) {
      const source = squash(args.source).toLowerCase();
      const biliMode = args.bili_mode === 'ranking' ? 'ranking' : 'popular';
      const single = Boolean(source) && source !== 'all';
      const keys = single ? [source] : SOURCE_KEYS.slice();
      const fallbackLimit = single ? 5 : 3;
      const requested = Number(args.limit) || fallbackLimit;
      const limit = Math.min(MAX_LIMIT, Math.max(MIN_ITEMS, requested));
      const unknown = keys.find((key) => !SOURCE_KEYS.includes(key));
      if (unknown !== undefined) throw new Error(`未知来源：${unknown}。可用：${SOURCE_KEYS.join(', ')}`);

      const collected = {};
      let usedFeed = FEED_LABELS.popular;
      await Promise.all(keys.map(async (key) => {
        try {
          const result = await collectSource(key, limit, biliMode);
          collected[key] = result.items;
          if (isDirect(key) && result.label) usedFeed = result.label;
        } catch {
          collected[key] = [];
        }
      }));
      return { text: renderReport(collected, limit, keys, usedFeed) };
    },
  });
  console.log(`[qqbot-rebang-tool] ${TOOL} 已注册`);
  ctx.logger?.info(`[qqbot-rebang-tool] ${TOOL} 已注册`);
}
