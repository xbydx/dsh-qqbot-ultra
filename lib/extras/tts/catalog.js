/**
 * 语音合成音色目录与引擎元数据（v0.10.0 多引擎 TTS）
 *
 * - TTS_PROVIDERS：六个引擎（edge / doubao / mimo / bailian / gptsovits / openai）的静态元数据。
 * - 内置音色表：整理自各家官方公开文档，作为「服务器问询失败 / 官方不提供音色列表接口」时的兜底；
 *   edge 与 doubao（填了 AccessKey/SecretKey 时）会优先向服务器实时查询。
 *
 * 音色条目统一结构：{ id, name, gender: '女'|'男'|'', lang, langLabel, desc, tags? }
 */

const LOCALE_LABELS = {
  'zh-CN': '中文（普通话）',
  'zh-HK': '粤语（香港）',
  'zh-TW': '中文（台湾）',
  'zh-MO': '粤语（澳门）',
  'en-US': '英语（美国）',
  'en-GB': '英语（英国）',
  'en-AU': '英语（澳大利亚）',
  'en-CA': '英语（加拿大）',
  'en-IN': '英语（印度）',
  'ja-JP': '日语',
  'ko-KR': '韩语',
  'fr-FR': '法语',
  'de-DE': '德语',
  'es-ES': '西班牙语',
  'es-MX': '西班牙语（墨西哥）',
  'ru-RU': '俄语',
  'it-IT': '意大利语',
  'pt-BR': '葡萄牙语（巴西）',
  'pt-PT': '葡萄牙语（葡萄牙）',
  'ar-SA': '阿拉伯语',
  'th-TH': '泰语',
  'vi-VN': '越南语',
  'id-ID': '印尼语',
  'hi-IN': '印地语',
  'tr-TR': '土耳其语',
  'nl-NL': '荷兰语',
  'pl-PL': '波兰语',
  'uk-UA': '乌克兰语',
  'sv-SE': '瑞典语',
  'nb-NO': '挪威语',
  'da-DK': '丹麦语',
  'fi-FI': '芬兰语',
  'cs-CZ': '捷克语',
  'el-GR': '希腊语',
  'he-IL': '希伯来语',
  'hu-HU': '匈牙利语',
  'ro-RO': '罗马尼亚语',
  'sk-SK': '斯洛伐克语',
  'bg-BG': '保加利亚语',
  'hr-HR': '克罗地亚语',
  'ms-MY': '马来语',
  'fil-PH': '菲律宾语',
  'ta-IN': '泰米尔语',
  'te-IN': '泰卢固语',
  'bn-IN': '孟加拉语',
  'gu-IN': '古吉拉特语',
  'kn-IN': '卡纳达语',
  'ml-IN': '马拉雅拉姆语',
  'mr-IN': '马拉地语',
  'pa-IN': '旁遮普语',
  'ur-IN': '乌尔都语',
  'fa-IR': '波斯语',
  'sw-KE': '斯瓦希里语',
  'af-ZA': '南非荷兰语',
  'am-ET': '阿姆哈拉语',
  'az-AZ': '阿塞拜疆语',
  'bs-BA': '波斯尼亚语',
  'ca-ES': '加泰罗尼亚语',
  'cy-GB': '威尔士语',
  'et-EE': '爱沙尼亚语',
  'eu-ES': '巴斯克语',
  'ga-IE': '爱尔兰语',
  'gl-ES': '加利西亚语',
  'is-IS': '冰岛语',
  'jv-ID': '爪哇语',
  'kk-KZ': '哈萨克语',
  'km-KH': '高棉语',
  'lo-LA': '老挝语',
  'lt-LT': '立陶宛语',
  'lv-LV': '拉脱维亚语',
  'mk-MK': '马其顿语',
  'mn-MN': '蒙古语',
  'my-MM': '缅甸语',
  'ne-NP': '尼泊尔语',
  'nl-BE': '荷兰语（比利时）',
  'ps-AF': '普什图语',
  'si-LK': '僧伽罗语',
  'sl-SI': '斯洛文尼亚语',
  'so-SO': '索马里语',
  'sq-AL': '阿尔巴尼亚语',
  'sr-RS': '塞尔维亚语',
  'su-ID': '巽他语',
  'uz-UZ': '乌兹别克语',
  'yi-001': '意第绪语',
  'zu-ZA': '祖鲁语',
};

export function localeLabel(locale) {
  const key = String(locale || '');
  if (!key) return '';
  if (LOCALE_LABELS[key]) return LOCALE_LABELS[key];
  const lower = key.toLowerCase();
  for (const [k, v] of Object.entries(LOCALE_LABELS)) {
    if (k.toLowerCase() === lower) return v;
  }
  if (lower.startsWith('zh')) return '中文';
  if (lower.startsWith('en')) return '英语';
  return key;
}

/** 引擎元数据（顺序即设置页下拉顺序） */
export const TTS_PROVIDERS = [
  {
    id: 'edge',
    label: '微软 Edge（免费）',
    short: 'Edge',
    defaultVoice: 'zh-CN-XiaoyiNeural',
    speedMode: 'native',
    speedNote: '原生语速（--rate 百分比）+ 原生音调（--pitch）',
    voicesSource: 'server',
    hint: '微软 Edge 神经网络语音，免费、无需 API Key；插件已内置 msedge-tts 纯 JS 库（MIT），无需安装 edge-tts CLI / Python。音色列表实时向微软查询，也可回退内置常用中文音色。',
  },
  {
    id: 'doubao',
    label: '豆包语音（火山引擎）',
    short: '豆包',
    defaultVoice: 'multi_female_vv_v3_uranus_bigtts',
    speedMode: 'native',
    speedNote: '原生语速（voice_settings.speed 0.5–2.0）',
    voicesSource: 'server',
    hint: '豆包语音合成大模型 3.0（HTTP 单向流式，默认 doubao-seed-tts-3.0）。填 API Key 即可合成；再填火山引擎 AccessKey / SecretKey 可向服务器拉取账号可用音色列表（不填则用内置 3.0 音色表）。',
  },
  {
    id: 'mimo',
    label: '小米 MiMo',
    short: 'MiMo',
    defaultVoice: 'mimo_default',
    speedMode: 'instruction',
    speedNote: '自然语言指令控制语速（近似值）',
    voicesSource: 'builtin',
    hint: '小米 MiMo-V2.5-TTS（OpenAI 兼容 /v1/chat/completions，默认模型 mimo-v2.5-tts）。预置 8 个音色：mimo_default、冰糖、茉莉、苏打、白桦、Mia、Chloe、Milo、Dean；语速/语气通过自然语言指令控制。',
  },
  {
    id: 'bailian',
    label: '阿里云百炼 Qwen-TTS',
    short: '百炼',
    defaultVoice: 'Cherry',
    speedMode: 'ffmpeg',
    speedNote: '服务端无独立语速参数，用本机 ffmpeg atempo 变速',
    voicesSource: 'builtin',
    hint: '阿里云百炼（DashScope）非实时语音合成，默认模型 qwen3-tts-flash，默认音色 Cherry（芊悦）。也支持 cosyvoice-* / qwen-audio-* 模型（此时需把接口地址填为含 WorkspaceId 的工作空间地址）。',
  },
  {
    id: 'gptsovits',
    label: '本地 GPT-SoVITS',
    short: 'GPT-SoVITS',
    defaultVoice: '默认',
    speedMode: 'native',
    speedNote: '原生语速（speed_factor 0.5–2.0）',
    voicesSource: 'config',
    hint: '本地部署的 GPT-SoVITS（api_v2.py，默认 http://127.0.0.1:9880 ，POST /tts）。音色来自你在下面配置的参考音频预设（没有音色列表接口）。',
  },
  {
    id: 'openai',
    label: 'OpenAI 兼容（本地/自建）',
    short: 'OpenAI 兼容',
    defaultVoice: 'alloy',
    speedMode: 'native',
    speedNote: '原生语速（speed 参数）',
    voicesSource: 'builtin',
    hint: '任何兼容 OpenAI /v1/audio/speech 的服务：本地 GPT-SoVITS/Fish Speech/IndexTTS/Kokoro/openedai-speech 网关，或 OpenAI 官方接口。默认地址 http://127.0.0.1:8000/v1。',
  },
];

export const PROVIDER_IDS = TTS_PROVIDERS.map((p) => p.id);

export function providerMeta(id) {
  return TTS_PROVIDERS.find((p) => p.id === id) || null;
}

/** 别名归一化 */
export function normalizeProvider(raw, fallback = 'edge') {
  const value = String(raw ?? '').trim().toLowerCase();
  if (!value) return fallback;
  const compact = value.replace(/[\s_-]+/g, '');
  const table = {
    edge: 'edge', microsoft: 'edge', ms: 'edge', edgetts: 'edge', '微软': 'edge',
    doubao: 'doubao', bytedance: 'doubao', volc: 'doubao', volcengine: 'doubao', 火山: 'doubao', 豆包: 'doubao',
    mimo: 'mimo', xiaomi: 'mimo', xiaomimimo: 'mimo', 小米: 'mimo',
    bailian: 'bailian', aliyun: 'bailian', ali: 'bailian', dashscope: 'bailian', qwen: 'bailian', 百炼: 'bailian', 阿里: 'bailian',
    gptsovits: 'gptsovits', sovits: 'gptsovits', local: 'gptsovits', localgpt: 'gptsovits', '本地': 'gptsovits',
    openai: 'openai', openaicompatible: 'openai', openaiapi: 'openai', compatible: 'openai', localopenai: 'openai',
  };
  return table[compact] || table[value] || fallback;
}

export function defaultVoiceFor(id) {
  return providerMeta(id)?.defaultVoice || 'zh-CN-XiaoyiNeural';
}

export function speedModeFor(id) {
  return providerMeta(id)?.speedMode || 'native';
}

// ─────────────────────────── Edge 内置中文音色（兜底） ───────────────────────────
export const EDGE_BUILTIN_VOICES = [
  ['zh-CN-XiaoxiaoNeural', '晓晓 · 温柔女声', '女', '自然亲切，通用聊天、讲故事、晚安语音'],
  ['zh-CN-XiaoyiNeural', '晓伊 · 活泼女声', '女', '俏皮元气，日常斗嘴、撒娇、年轻人口吻（默认）'],
  ['zh-CN-YunxiNeural', '云希 · 少年男声', '男', '清朗少年感，聊天、解说'],
  ['zh-CN-YunjianNeural', '云健 · 激情男声', '男', '浑厚有力，喊话、打气、体育解说'],
  ['zh-CN-YunyangNeural', '云扬 · 沉稳男声', '男', '新闻播报感，正经回答、科普'],
  ['zh-CN-YunxiaNeural', '云夏 · 少年音', '男', '活泼少年，卖萌、吐槽'],
  ['zh-CN-liaoning-XiaobeiNeural', '晓北 · 东北女声', '女', '东北口音，搞笑、接地气'],
  ['zh-CN-shaanxi-XiaoniNeural', '晓妮 · 陕西女声', '女', '陕西口音，幽默、方言梗'],
  ['zh-HK-HiuMaanNeural', '晓曼 · 粤语女声', '女', '粤语，港风口吻'],
  ['zh-HK-WanLungNeural', '云龙 · 粤语男声', '男', '粤语男声'],
  ['zh-TW-HsiaoChenNeural', '晓臻 · 台湾女声', '女', '台湾腔，温柔'],
  ['zh-TW-YunJheNeural', '云哲 · 台湾男声', '男', '台湾腔男声'],
].map(([id, name, gender, desc]) => {
  const locale = id.split('-').slice(0, 2).join('-');
  return { id, name, gender, lang: locale, langLabel: localeLabel(locale), desc, tags: [localeLabel(locale)] };
});

/** edge 音色短名 → 中文名（服务器列表只有英文 id，常用中文音色补中文名） */
export const EDGE_FRIENDLY_NAMES = {
  XiaoxiaoNeural: '晓晓', XiaoyiNeural: '晓伊', YunxiNeural: '云希', YunjianNeural: '云健', YunyangNeural: '云扬',
  YunxiaNeural: '云夏', XiaobeiNeural: '晓北', XiaoniNeural: '晓妮', HiuMaanNeural: '晓曼', HiuGaaiNeural: '晓佳',
  WanLungNeural: '云龙', HsiaoChenNeural: '晓臻', HsiaoYuNeural: '晓雨', YunJheNeural: '云哲',
};

// ─────────────────────────── 豆包语音 3.0 内置音色 ───────────────────────────
export const DOUBAO_VOICES = [
  ['multi_female_vv_v3_uranus_bigtts', 'Vivi 3.0', '女', '中文', '豆包同款音色，活泼自然，日常聊天首选（默认）'],
  ['multi_female_tuanzi_v3_uranus_bigtts', '团子 3.0', '女', '中文', '元气少女感，可爱软萌'],
  ['multi_female_xiaohe_v3_uranus_bigtts', '小何 3.0', '女', '中文', '温柔知性女声'],
  ['multi_female_zhixingnv_v3_uranus_bigtts', '知性女声 3.0', '女', '中文', '知性温柔，适合讲解'],
  ['multi_female_xinlingjitang_v3_uranus_bigtts', '心灵鸡汤 3.0', '女', '中文', '温暖治愈'],
  ['multi_female_wenrouxiaoya_v3_uranus_bigtts', '温柔小雅 3.0', '女', '中文', '温柔细腻'],
  ['multi_male_youyoujunzi_v3_uranus_bigtts', '悠悠君子 3.0', '男', '中文', '豆包同款男声，沉稳儒雅'],
  ['multi_male_m191_v3_uranus_bigtts', '云舟 3.0', '男', '中文', '通用男声'],
  ['multi_male_taocheng_v3_uranus_bigtts', '小天 3.0', '男', '中文', '阳光少年感'],
  ['multi_female_vv_xi_v3_uranus_bigtts', 'Vivi_xi 3.0', '女', '中文', 'Vivi 方言版，适合方言/口语'],
  ['multi_female_peiqi_v3_uranus_bigtts', '佩奇猪 3.0', '女', '中文', '卡通童声'],
  ['multi_male_jamie_v3_uranus_bigtts', 'Jamie 3.0', '男', '英语（美式口音）', '英语男声'],
].map(([id, name, gender, lang, desc]) => ({ id, name, gender, lang, langLabel: lang, desc, tags: ['豆包', '3.0'] }));

// ─────────────────────────── 小米 MiMo 内置音色 ───────────────────────────
export const MIMO_VOICES = [
  ['mimo_default', 'MiMo-默认', '', '中文/英文', '中国集群默认=冰糖，其他集群默认=Mia'],
  ['冰糖', '冰糖', '女', '中文', '预置精品女声（默认中文音色）'],
  ['茉莉', '茉莉', '女', '中文', '预置精品女声'],
  ['苏打', '苏打', '男', '中文', '预置精品男声'],
  ['白桦', '白桦', '男', '中文', '预置精品男声'],
  ['Mia', 'Mia', '女', '英语', '预置英文女声'],
  ['Chloe', 'Chloe', '女', '英语', '预置英文女声'],
  ['Milo', 'Milo', '男', '英语', '预置英文男声'],
  ['Dean', 'Dean', '男', '英语', '预置英文男声'],
].map(([id, name, gender, lang, desc]) => ({ id, name, gender, lang, langLabel: lang, desc, tags: ['MiMo'] }));

// ─────────────────────────── 阿里云百炼 Qwen-TTS 系统音色（整理自官方音色表） ───────────────────────────
export const BAILIAN_VOICES = [
  ['Cherry', '芊悦', '女', '阳光积极、亲切自然小姐姐（默认）'],
  ['Serena', '苏瑶', '女', '温柔小姐姐'],
  ['Ethan', '晨煦', '男', '标准普通话带部分北方口音，阳光温暖有朝气'],
  ['Chelsie', '千雪', '女', '二次元虚拟女友'],
  ['Momo', '茉兔', '女', '撒娇搞怪，逗你开心'],
  ['Vivian', '十三', '女', '拽拽的、可爱的小暴躁'],
  ['Moon', '月白', '男', '率性帅气'],
  ['Maia', '四月', '女', '知性与温柔的碰撞'],
  ['Kai', '凯', '男', '耳朵的一场 SPA'],
  ['Nofish', '不吃鱼', '男', '不会翘舌音的设计师'],
  ['Bella', '萌宝', '女', '喝酒不打醉拳的小萝莉'],
  ['Jennifer', '詹妮弗', '女', '品牌级、电影质感般美语女声'],
  ['Ryan', '甜茶', '男', '节奏拉满，戏感炸裂'],
  ['Katerina', '卡捷琳娜', '女', '御姐音色，韵律回味十足'],
  ['Aiden', '艾登', '男', '精通厨艺的美语大男孩'],
  ['Eldric Sage', '沧明子', '男', '沉稳睿智的老者'],
  ['Mia', '乖小妹', '女', '温顺如春水，乖巧如初雪'],
  ['Mochi', '沙小弥', '男', '聪明伶俐的小大人'],
  ['Bellona', '燕铮莺', '女', '声音洪亮，吐字清晰，人物鲜活'],
  ['Vincent', '田叔', '男', '独特的沙哑烟嗓'],
  ['Bunny', '萌小姬', '女', '“萌属性”爆棚的小萝莉'],
  ['Neil', '阿闻', '男', '字正腔圆的专业新闻主持人'],
  ['Elias', '墨讲师', '女', '既严谨又擅长叙事的知识讲师'],
  ['Arthur', '徐大爷', '男', '质朴的村口大爷嗓音'],
  ['Nini', '邻家妹妹', '女', '软糯黏人的邻家妹妹'],
  ['Seren', '小婉', '女', '温和舒缓，助眠晚安'],
  ['Pip', '顽屁小孩', '男', '调皮捣蛋充满童真'],
  ['Stella', '少女阿月', '女', '甜到发腻的迷糊少女音'],
  ['Bodega', '博德加', '男', '热情的西班牙大叔'],
  ['Sonrisa', '索尼莎', '女', '热情开朗的拉美大姐'],
  ['Alek', '阿列克', '男', '战斗民族的冷与暖'],
  ['Dolce', '多尔切', '男', '慵懒的意大利大叔'],
  ['Sohee', '素熙', '女', '温柔开朗的韩国欧尼'],
  ['Ono Anna', '小野杏', '女', '鬼灵精怪的青梅竹马'],
  ['Lenn', '莱恩', '男', '理性叛逆的德国青年'],
  ['Emilien', '埃米尔安', '男', '浪漫的法国大哥哥'],
  ['Andre', '安德雷', '男', '声音磁性、沉稳舒服'],
  ['Radio Gol', '拉迪奥·戈尔', '男', '足球诗人解说'],
  ['Jada', '上海-阿珍', '女', '风风火火的沪上阿姐（上海话）'],
  ['Dylan', '北京-晓东', '男', '北京胡同里长大的少年（北京话）'],
  ['Li', '南京-老李', '男', '耐心的瑜伽老师（南京话）'],
  ['Marcus', '陕西-秦川', '男', '面宽话短的老陕（陕西话）'],
  ['Roy', '闽南-阿杰', '男', '诙谐直爽的闽南哥仔'],
  ['Peter', '天津-李彼得', '男', '天津相声专业捧哏'],
  ['Sunny', '四川-晴儿', '女', '甜到心里的川妹子（四川话）'],
  ['Eric', '四川-程川', '男', '跳脱市井的成都男子（四川话）'],
  ['Rocky', '粤语-阿强', '男', '幽默风趣的港粤陪聊（粤语）'],
  ['Kiki', '粤语-阿清', '女', '甜美的港妹闺蜜（粤语）'],
].map(([id, name, gender, desc]) => ({ id, name, gender, lang: '中文（多语种）', langLabel: '中文（多语种）', desc, tags: ['百炼'] }));

// ─────────────────────────── OpenAI 兼容接口通用音色名 ───────────────────────────
export const OPENAI_VOICES = [
  ['alloy', 'Alloy', '', '中性、百搭（默认）'],
  ['ash', 'Ash', '', '清爽男声'],
  ['coral', 'Coral', '', '温暖女声'],
  ['echo', 'Echo', '', '沉稳男声'],
  ['fable', 'Fable', '', '叙事感'],
  ['onyx', 'Onyx', '', '低沉男声'],
  ['nova', 'Nova', '', '元气女声'],
  ['sage', 'Sage', '', '知性女声'],
  ['shimmer', 'Shimmer', '', '温柔女声'],
  ['verse', 'Verse', '', '文艺青年'],
].map(([id, name, gender, desc]) => ({ id, name, gender, lang: '', langLabel: '通用', desc: 'OpenAI 通用音色名（本地服务需自行支持）', tags: ['OpenAI'] }));