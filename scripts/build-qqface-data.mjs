/**
 * 构建 qqface 离线数据（开发时运行一次，产物已随仓库提交，运行插件不需要执行本脚本）。
 *
 * 数据来源：QFace（https://github.com/koishijs/QFace）QQNT 系统表情库离线档案
 * （QQ表情档案.zip：表情索引.csv + 表情资源/01_静态PNG）。
 *
 * 用法：
 *   node scripts/build-qqface-data.mjs <解压后的 QQ表情档案 目录>
 *
 * 产物：
 *   lib/extras/qqface/data/index.json  546 条表情元数据（名称、QQ代码、表情代码、类型、图片文件名、语义补充）
 *   lib/extras/qqface/data/img/*.png   404 张静态 PNG（每条表情的「首选预览图」，共约 9 MB）
 *
 * 只打包静态 PNG：动态 APNG 60MB、Lottie 109MB 体积太大不随插件分发；
 * 动画表情（Lottie 155 条）以静态预览图发送，聊天里同样是 QQ 原生画风的小黄脸/小动物。
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(HERE, '..', 'lib', 'extras', 'qqface', 'data');
const OUT_IMG = join(OUT_DIR, 'img');

const archiveRoot = resolve(process.argv[2] ?? '');
if (!existsSync(join(archiveRoot, '表情索引.csv'))) {
  console.error('用法: node scripts/build-qqface-data.mjs <解压后的 QQ表情档案 目录>');
  console.error(`当前参数无效: ${archiveRoot}`);
  process.exit(1);
}

/** 极简 CSV 解析（档案里字段不含带逗号的引号包裹值，按行/逗号切分即可） */
function parseCsv(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  const header = lines[0].split(',');
  return lines.slice(1).map(line => {
    const cells = line.split(',');
    const row = {};
    header.forEach((h, i) => { row[h] = cells[i] ?? ''; });
    return row;
  });
}

const KIND_BY_TYPE_ID = {
  0: 'classic',
  1: 'lottie',
  2: 'game',
  3: 'activity',
  4: 'unicode',
  5: 'interactive',
};
const KIND_LABEL = {
  classic: '经典表情',
  lottie: 'Lottie 动画表情',
  unicode: 'Unicode 符号表情',
  activity: '活动限定动画',
  game: '互动玩法',
  interactive: '互动表情',
};

/**
 * 旧版 qqface 手工整理的「表情名 → 近似 Unicode emoji + 含义/使用场景」。
 * 档案只有名称，没有语义说明；这里按名称合并进去，供检索匹配与图片缺失时兜底用 emoji。
 */
const OLD_HINTS = [
  ['微笑', '🙂', '礼貌性微笑，也可以表示「呵呵」式的冷淡敷衍'],
  ['呲牙', '😁', '露齿笑：开心、得意、调皮捣蛋'],
  ['调皮', '😜', '吐舌眨眼：开玩笑、卖萌、逗人'],
  ['可爱', '🥰', '卖萌示好、撒娇、觉得对方可爱'],
  ['得意', '😎', '得意洋洋、炫耀、显摆'],
  ['流泪', '😢', '委屈、感动、伤心落泪'],
  ['大哭', '😭', '崩溃大哭、夸张的难过或笑到流泪'],
  ['害羞', '😊', '被夸、不好意思、害羞'],
  ['尴尬', '😅', '尴尬又不失礼貌地笑'],
  ['发怒', '😡', '生气、不满、警告'],
  ['难过', '🙁', '失落、沮丧、不太开心'],
  ['酷', '😏', '耍酷、自信、意味深长'],
  ['抓狂', '😫', '抓狂、崩溃、受不了'],
  ['偷笑', '🤭', '捂嘴偷笑、看热闹、幸灾乐祸'],
  ['白眼', '🙄', '翻白眼：无语、嫌弃、不屑'],
  ['傲慢', '😤', '傲慢、不服气、哼'],
  ['困', '😴', '困了、想睡觉、晚安'],
  ['惊恐', '😱', '震惊、吓到了、不敢相信'],
  ['流汗', '😓', '冒汗：无语、无奈、紧张'],
  ['憨笑', '😄', '傻乐、憨厚地笑、开心'],
  ['奋斗', '💪', '加油、努力、打气'],
  ['疑问', '❓', '疑惑、不解、问号脸'],
  ['嘘', '🤫', '嘘——保密、安静、小声点'],
  ['晕', '😵', '晕了、转晕了、无语到头晕'],
  ['衰', '😞', '倒霉、丧气、垂头丧气'],
  ['敲打', '🔨', '敲打、提醒、教训一下'],
  ['再见', '👋', '挥手告别、拜拜、结束话题'],
  ['发抖', '🥶', '发抖、害怕、冷'],
  ['爱情', '😍', '心动、喜欢、花痴'],
  ['猪头', '🐷', '猪头：调侃、骂人可爱版'],
  ['拥抱', '🤗', '抱抱、安慰、欢迎'],
  ['蛋糕', '🎂', '生日蛋糕：生日祝福'],
  ['闪电', '⚡', '闪电：震惊、迅速、灵光一闪'],
  ['炸弹', '💣', '炸弹：暗示要爆炸、威胁、调侃'],
  ['咖啡', '☕', '喝咖啡：休息一下、提神、摸鱼'],
  ['玫瑰', '🌹', '送玫瑰：示好、感谢、浪漫'],
  ['爱心', '❤️', '爱心：喜欢、感谢、比心'],
  ['心碎', '💔', '心碎、伤心、失恋'],
  ['赞', '👍', '点赞、认可、加油'],
  ['踩', '👎', '踩、不认可、嫌弃'],
  ['礼物', '🎁', '礼物：送礼、惊喜'],
  ['太阳', '☀️', '太阳：早上好、晴天、元气满满'],
  ['月亮', '🌙', '月亮：晚上好、晚安'],
  ['飞吻', '😘', '飞吻、调戏、撩一下'],
  ['茶', '🍵', '喝茶：淡定、摸鱼、看戏'],
  ['握手', '🤝', '握手：合作愉快、达成一致'],
  ['鼓掌', '👏', '鼓掌：赞同、喝彩、恭喜'],
  ['抱拳', '🙏', '抱拳：感谢、拜托、求求了'],
  ['doge', '🐶', '狗头保命、反讽、调侃（doge）'],
  ['托腮', '🤔', '思考、托腮、若有所思'],
  ['吃瓜', '🍉', '吃瓜看戏、围观'],
  ['裂开', '💔', '裂开了：心态崩了、破防'],
  ['笑哭', '😂', '笑到流泪：太好笑、绷不住了'],
  ['捂脸', '🤦', '捂脸：无奈、没眼看、尴尬'],
  ['微笑', '🙂', '礼貌性微笑，也可以表示「呵呵」式的冷淡敷衍'],
  ['奋斗', '💪', '加油、努力、打气'],
  ['擦汗', '😅', '擦汗：尴尬、心虚、太热了'],
  ['委屈', '🥺', '委屈、可怜巴巴、求安慰'],
  ['快哭了', '🥹', '快哭了：感动、委屈、强忍泪水'],
  ['鄙视', '😒', '鄙视、嫌弃、看不起'],
  ['坏笑', '😏', '坏笑：打坏主意、调侃、你懂的'],
  ['可怜', '🥺', '可怜、求同情、装可怜'],
  ['吓', '😨', '吓到了、害怕、惊恐'],
  ['菜刀', '🔪', '菜刀：威胁式调侃、别惹我'],
  ['炸弹', '💣', '炸弹：暗示要爆炸、威胁、调侃'],
  ['胜利', '✌️', '胜利手势：耶、搞定、赢了'],
  ['OK', '👌', 'OK：好的、没问题'],
  ['NO', '🙅', 'NO：不行、拒绝'],
  ['弱', '👎', '弱、不行、鄙视'],
  ['强', '💪', '强、厉害、点赞'],
  ['感谢', '🙏', '感谢、谢谢'],
  ['凋谢', '🥀', '凋谢：心灰意冷、没戏了'],
  ['咒骂', '🤬', '咒骂：气到爆粗、极度不满'],
  ['糗大了', '😳', '糗大了：出糗、尴尬到极点'],
  ['哈欠', '🥱', '打哈欠：困、无聊、没精神'],
  ['饥饿', '🤤', '饿了、嘴馋、想吃东西'],
  ['折磨', '😖', '折磨：难受、煎熬、顶不住'],
  ['悠闲', '😌', '悠闲、舒服、躺平'],
  ['奋斗', '💪', '加油、努力、打气'],
  ['便便', '💩', '便便：屎、开玩笑、嫌弃'],
  ['猪头', '🐷', '猪头：调侃、骂人可爱版'],
  ['骷髅', '💀', '骷髅：笑死、寄了、完蛋'],
  ['幽灵', '👻', '幽灵：吓人、溜了、鬼鬼祟祟'],
  ['西瓜', '🍉', '西瓜：夏天、吃瓜、解暑'],
  ['啤酒', '🍺', '啤酒：干杯、喝酒、放松'],
  ['干杯', '🍻', '干杯：庆祝、走一个'],
  ['红包', '🧧', '红包：发红包、恭喜发财'],
  ['666', '👍', '666：厉害、牛逼、服气'],
  ['收到', '🫡', '收到：明白、收到指令'],
  ['摸鱼', '🐟', '摸鱼：上班偷懒、划水'],
  ['加油', '💪', '加油、打气、鼓励'],
];

const rows = parseCsv(readFileSync(join(archiveRoot, '表情索引.csv'), 'utf8'));
if (rows.length < 100) {
  console.error(`表情索引.csv 只有 ${rows.length} 行，疑似文件不完整`);
  process.exit(1);
}

mkdirSync(OUT_IMG, { recursive: true });

const hintByName = new Map();
for (const [name, emoji, meaning] of OLD_HINTS) {
  if (!hintByName.has(name)) hintByName.set(name, { emoji, meaning });
  else {
    // 同名多条：含义拼接去重，emoji 保留第一个
    const cur = hintByName.get(name);
    if (!cur.meaning.includes(meaning)) cur.meaning += `；${meaning}`;
  }
}

const faces = [];
const copied = new Set();
let bytes = 0;
for (const row of rows) {
  const name = row['名称'].trim();
  const kind = KIND_BY_TYPE_ID[row['类型编号']] ?? 'classic';
  const status = row['资源状态'].trim();
  const hint = hintByName.get(name);
  let file = null;
  if (row['首选预览图'] && status !== '资源暂缺') {
    const src = join(archiveRoot, ...row['首选预览图'].split('/'));
    if (existsSync(src)) {
      file = basename(src);
      if (!copied.has(file)) {
        const dest = join(OUT_IMG, file);
        copyFileSync(src, dest);
        copied.add(file);
        bytes += readFileSync(dest).length;
      }
    }
  }
  // Unicode 符号表情的「表情ID」本身就是这个 emoji 字符（如 ☀），可直接当兜底 emoji 用
  const emoji = kind === 'unicode' ? row['表情ID'].trim() : (hint?.emoji ?? '');
  const keywords = String(row['关联词'] ?? '').split(/\s+/).map(s => s.trim()).filter(Boolean);
  const face = {
    id: row['表情ID'].trim(),
    qq: Number(row['QQ代码']),
    name,
    code: row['表情代码'].trim(),
    kind,
    type: KIND_LABEL[kind] ?? row['类型说明'].trim(),
    status,
    file,
    emoji,
    meaning: hint?.meaning ?? '',
  };
  if (keywords.length) face.keywords = [...new Set(keywords)];
  faces.push(face);
}

const index = {
  source: 'QFace QQNT 系统表情库离线档案（https://github.com/koishijs/QFace），表情形象版权归腾讯所有，仅供个人离线使用',
  syncedAt: new Date().toISOString().slice(0, 10),
  count: faces.length,
  withImage: faces.filter(f => f.file).length,
  faces,
};
writeFileSync(join(OUT_DIR, 'index.json'), JSON.stringify(index), 'utf8');
console.log(`index.json: ${faces.length} 条（有图 ${index.withImage} 条）`);
console.log(`img/: ${copied.size} 个文件，${(bytes / 1024 / 1024).toFixed(2)} MB`);