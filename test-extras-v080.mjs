/**
 * v0.8.0 新增模块冒烟测试（不依赖 DSH 宿主，不联网）：
 *   node test-extras-v080.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PNG_1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const BASE = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
// 第二张不同的图：合法 2x2 棋盘格 PNG（与 1x1 纯色图感知哈希相似度约 61%，低于 80% 阈值；避免 Pillow 解码时把改字节的假图判成同图）
const PNG_DIFF = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFUlEQVR4nAXBAQEAAACAEP9PF1CpMCnkBftM2nerAAAAAElFTkSuQmCC', 'base64');

function mockCtx() {
  const tools = new Map();
  const ctx = {
    logger: { info() {}, warn() {}, debug() {} },
    get(name) { return name === 'tools' ? { register(t) { tools.set(t.name, t); } } : undefined; },
  };
  return { ctx, tools };
}

const tmp = mkdtempSync(join(tmpdir(), 'qqbot-v080-'));
let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

// ── 1. qqface ──
console.log('[1] qqface');
await test('模块可注册并列出/发送表情', async () => {
  const mod = await import('./lib/extras/qqface/index.js');
  const { ctx, tools } = mockCtx();
  mod.apply(ctx, { outDir: join(tmp, 'qqface') });
  assert.ok(tools.has('qqface_list') && tools.has('qqface_send'));
  const list = await tools.get('qqface_list').execute({ query: '无语' });
  assert.ok(list.count >= 1 && list.text.includes('白眼'));
  const all = await tools.get('qqface_list').execute({ query: '微笑', limit: 50 });
  assert.ok(all.text.includes('共 546 个'));
  const send = await tools.get('qqface_send').execute({ name: 'doge' });
  assert.equal(send.name, 'doge');
  assert.equal(send.qqCode, '249');
  assert.ok(send.emoji.length > 0);
  assert.ok(send.path && existsSync(send.path) && statSync(send.path).size > 1000, 'doge 图片应落盘');
  const byCode = await tools.get('qqface_send').execute({ name: '122' });
  assert.equal(byCode.name, '白眼');
  const noImg = await tools.get('qqface_send').execute({ name: '爱你' });
  assert.equal(noImg.status, '资源暂缺');
  assert.ok(!noImg.path && noImg.text.includes('暂缺'));
  await assert.rejects(() => tools.get('qqface_send').execute({ name: '不存在的表情xyz' }));
});

await test('546 条 QFace 表情全部审图/元数据打标签，可按心情场合检索', async () => {
  const mod = await import('./lib/extras/qqface/index.js');
  const { faces } = mod.__testing.loadFaces();
  assert.equal(faces.length, 546);
  // 每条都有情绪 / 场景 / 至少 6 个标签（含名字、情绪、场景）
  assert.equal(faces.filter(f => f.emotion && f.scene && Array.isArray(f.tags) && f.tags.length >= 6).length, 546);
  // 404 条有图 → 逐张看图审核（vision）；142 条无图 → 按名称/官方语义审核（meta）
  assert.equal(faces.filter(f => f.audit === 'vision').length, 404);
  assert.equal(faces.filter(f => f.audit === 'meta').length, 142);
  const names = (q) => mod.__testing.listFaces(q, 8).map(f => f.name);
  assert.ok(names('上班摸鱼').includes('摸鱼'));
  assert.ok(names('求安慰').some(n => ['抱抱', '可怜', '狗狗可怜'].includes(n)));
  assert.ok(names('被夸').some(n => ['害羞', '得意'].includes(n)));
  assert.ok(names('端午').some(n => /龙舟|粽/.test(n)));
  assert.ok(names('加油').some(n => /奋斗|打call|举牌牌|拳头/.test(n)));
  assert.equal(names('晚安')[0], '晚安');
  const txt = await (async () => {
    const { ctx, tools } = mockCtx();
    mod.apply(ctx, { outDir: join(tmp, 'qqface') });
    return (await tools.get('qqface_list').execute({ query: '吃瓜' })).text;
  })();
  assert.ok(txt.includes('情绪:') && txt.includes('场景:') && txt.includes('标签:'));
});

await test('qqface 原生模式：按官方 Emoji 列表发 <emoji:id> 纯文本消息', async () => {
  const mod = await import('./lib/extras/qqface/index.js');
  const t = mod.__testing;
  assert.equal(t.loadBotEmoji().length, 116);
  // 官方 ID 与档案 QQ 表情编号不是同一套：得意 官方 4 / 档案 104
  assert.equal(t.resolveNative('得意').token, '<emoji:4>');
  assert.equal(t.resolveNative('微笑').token, '<emoji:14>');
  assert.equal(t.resolveNative('流泪').token, '<emoji:5>');
  assert.equal(t.resolveNative('doge').token, '<emoji:179>');
  assert.equal(t.resolveNative('笑哭').token, '<emoji:182>');
  assert.equal(t.resolveNative('吃瓜').token, '<emoji:271>');
  assert.equal(t.resolveNative('加油').token, '<emoji:315>');          // 只在官方列表里有
  assert.equal(t.resolveNative('加油抱抱').token, '<emoji:246>');      // 官方同名精确优先
  assert.equal(t.resolveNative('笑').token, '<emoji:14>');             // 档案强匹配 → 微笑
  assert.equal(t.resolveNative('白眼').token, '🙄');                   // 官方列表没有 → 近似符号
  assert.equal(t.resolveNative('无语'), null);                        // 既无官方 ID 也无近似符号
  // 默认（未设 allowNative）：即使显式要 native 也不发字面 tag，自动回退图片模式
  const { ctx, tools } = mockCtx();
  const defaultSent = [];
  mod.apply(ctx, {
    outDir: join(tmp, 'qqface'),
    sendText: async (target, content) => { defaultSent.push({ target, content }); },
    resolveTarget: () => ({ scope: 'group', targetId: 'G', msgId: 'M' }),
  });
  const blocked = await tools.get('qqface_send').execute({ name: '得意', mode: 'native' }, { agent: { id: 'a' } });
  assert.equal(blocked.mode, 'image');                 // v0.9.3 实测群聊/单聊不解析 → 默认停用原生
  assert.equal(blocked.native, false);
  assert.ok(blocked.path && existsSync(blocked.path)); // 仍返回图片路径
  assert.ok(blocked.text.includes('不解析'));
  assert.equal(defaultSent.length, 0);                 // 绝不发出 <emoji:4> 字面文本
  // 显式 allowNative=true（仅频道调试用）：沿用 v0.9.2 原生发送行为
  const sent = [];
  mod.apply(ctx, {
    outDir: join(tmp, 'qqface'),
    allowNative: true,
    sendText: async (target, content) => { sent.push({ target, content }); },
    resolveTarget: (agent) => (agent?.id === 'agent-1' ? { scope: 'group', targetId: 'GROUP_OPENID', msgId: 'MSG_1' } : undefined),
  });
  const r1 = await tools.get('qqface_send').execute({ name: '得意', mode: 'native', text: '哈哈哈{face}' }, { agent: { id: 'agent-1' } });
  assert.equal(r1.sent, true);
  assert.equal(r1.mode, 'native');
  assert.equal(r1.botEmojiId, 4);
  assert.equal(r1.content, '哈哈哈<emoji:4>');
  assert.equal(sent.at(-1).content, '哈哈哈<emoji:4>');
  assert.equal(sent.at(-1).target.targetId, 'GROUP_OPENID');
  const r2 = await tools.get('qqface_send').execute({ name: 'doge', mode: 'native' }, { agent: { id: 'agent-1' } });
  assert.equal(r2.content, '<emoji:179>');
  const r3 = await tools.get('qqface_send').execute({ name: 'doge', mode: 'native', text: '冲' }, { agent: { id: 'agent-1' } });
  assert.equal(r3.content, '冲<emoji:179>');                            // 无占位符 → 表情附在末尾
  const r4 = await tools.get('qqface_send').execute({ name: '白眼', mode: 'native' }, { agent: { id: 'agent-1' } });
  assert.equal(r4.content, '🙄');                                       // 官方列表没有 → 近似符号
  assert.equal(sent.length, 4);
  // 不在 QQ 会话：不发消息
  const r5 = await tools.get('qqface_send').execute({ name: '得意', mode: 'native' }, { agent: { id: 'other' } });
  assert.equal(r5.sent, false);
  assert.equal(sent.length, 4);
  await assert.rejects(() => tools.get('qqface_send').execute({ name: '无语', mode: 'native' }, { agent: { id: 'agent-1' } }), /mode=image/);
  await assert.rejects(() => tools.get('qqface_send').execute({ name: '不存在的表情xyz', mode: 'native' }, { agent: { id: 'agent-1' } }));
  // 未传 mode 仍默认图片模式（preferNative 未开）
  const img = await tools.get('qqface_send').execute({ name: 'doge' }, { agent: { id: 'agent-1' } });
  assert.equal(img.mode, 'image');
  assert.ok(img.path && existsSync(img.path));
});

// ── 2. sticker ──
console.log('[2] sticker');
await test('入库→相似度询问→确认保留→检索→选图→更新→删除', async () => {
  const mod = await import('./lib/extras/sticker/index.js');
  const t = mod.__testing;
  // 工具函数：文件名片段清洗 / 相似度 / AI 标签 JSON 解析（不依赖 Pillow）
  assert.equal(t.sanitizeSlug('猫猫无语（被无语到、不想说话时用）'), '猫猫无语-被无语到-不想说话时用');
  assert.equal(t.sanitizeSlug('a/b\\c:d*e?f"g<h>i|j'), 'a-b-c-d-e-f-g-h-i-j');
  assert.equal(t.sanitizeSlug(''), '未命名表情包');
  assert.ok(t.sanitizeSlug('超长'.repeat(30)).length <= 32);
  assert.equal(t.hashSimilarity({ dhash: '0000000000000000', ahash: '0000000000000000' }, { dhash: '0000000000000000', ahash: '0000000000000000' }), 1);
  // 12/64 位不同 → 0.8125 > 0.8；13 位不同 → 0.796875 < 0.8
  assert.ok(t.hashSimilarity({ dhash: '0000000000000000', ahash: '0000000000000000' }, { dhash: '0000000000000fff', ahash: '0000000000000fff' }) > 0.8);
  assert.ok(t.hashSimilarity({ dhash: '0000000000000000', ahash: '0000000000000000' }, { dhash: '0000000000001fff', ahash: '0000000000001fff' }) < 0.8);
  const parsed = t.parseLabelJson('```json\n{"name":"猫猫无语（被怼到没话说、无语时用）","emotion":"无语","scene":"被怼","tags":["猫","翻白眼"]}\n```');
  assert.equal(parsed.name, '猫猫无语（被怼到没话说、无语时用）');
  assert.deepEqual(parsed.tags, ['猫', '翻白眼']);
  assert.equal(t.parseLabelJson('不是 JSON'), null);
  // v0.13.0：表情包管理模型更稳健的标签解析
  const trailing = t.parseLabelJson('说明文字 {"name":"修勾比心（夸人时用）","emotion":"开心","scene":"夸人","tags":["狗","比心",],} 结束');
  assert.equal(trailing.name, '修勾比心（夸人时用）');
  assert.deepEqual(trailing.tags, ['狗', '比心']);
  const plainName = t.parseLabelJson('{"name":"猫猫震惊","emotion":"震惊","scene":"吃瓜","tags":["猫"]}');
  assert.ok(plainName.name.includes('猫猫震惊（吃瓜 / 震惊时用）'), `只给画面主体时应按约定补齐场合/心情，实际 ${plainName.name}`);
  const curly = t.parseLabelJson('{“name”:“猫猫无语（无语时用）”,“emotion”:“无语”,“scene”:“被怼”,“tags”:[“猫”,“无语”]}');
  assert.equal(curly.emotion, '无语');
  const fuzzy = t.parseLabelJson('name: 猫猫叹气\nemotion: 无奈\nscene: 上班\ntags: [猫, 叹气]');
  assert.equal(fuzzy.name, '猫猫叹气（上班 / 无奈时用）');
  assert.deepEqual(fuzzy.tags, ['猫', '叹气']);
  // 表情包管理模型独立配置：labelProvider/labelModel 生效，不再读取旧 visionProvider/visionModel
  const s1 = t.resolveSettings({ labelProvider: 'pi-ai', labelModel: 'qwen-vl-max', visionProvider: 'x', visionModel: 'y' });
  assert.equal(s1.labelProvider, 'pi-ai');
  assert.equal(s1.labelModel, 'qwen-vl-max');
  assert.ok(!('visionProvider' in s1) && !('visionModel' in s1), 'resolveSettings 不应再保留 visionProvider/visionModel');
  const s2 = t.resolveSettings({ visionProvider: 'pi-ai', visionModel: 'qwen-vl-max' });
  assert.equal(s2.labelProvider, '');
  assert.equal(s2.labelModel, '', '旧视觉模型配置不得自动借给表情包使用');

  const { ctx, tools } = mockCtx();
  const dir = join(tmp, 'stickers');
  mod.apply(ctx, { dir });
  const src = join(tmp, 'cat.png');
  writeFileSync(src, PNG_1x1);
  const added = await tools.get('sticker_add').execute({ path: src, name: '猫猫无语（被无语到、不想说话时用）', emotion: '无语', scene: '被怼', tags: ['猫', '翻白眼'] });
  assert.ok(added.text.includes('已入库（自定义表情）：s'));
  // 语义名写进入库文件名：s<id>_<清洗后的名字>.png
  let idx = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
  assert.equal(idx.items.length, 1);
  assert.ok(idx.items[0].file.startsWith(`${idx.items[0].id}_猫猫无语-被无语到-不想说话时用`), `文件名应含语义名，实际${idx.items[0].file}`);
  assert.equal(idx.items[0].origin, 'custom');
  // 同一张图再传：相似度 100% → 不入库，返回「请询问用户是否保留」
  const dup = await tools.get('sticker_add').execute({ path: src, scene: '被怼到没话说' });
  assert.ok(dup.text.includes('相似表情包') && dup.text.includes('相似度 100%'));
  assert.ok(dup.text.includes('询问用户') && dup.text.includes('force: true'));
  idx = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
  assert.equal(idx.items.length, 1, '未确认前不得入库');
  // 用户确认保留 → force:true 才作为新表情包入库
  const kept = await tools.get('sticker_add').execute({ path: src, name: '猫猫无语2（坚持保留的重复图）', emotion: '无语', scene: '被怼', force: true });
  assert.ok(kept.text.includes('已入库（自定义表情）：s'));
  idx = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
  assert.equal(idx.items.length, 2);
  assert.notEqual(idx.items[0].id, idx.items[1].id);
  // 不同图正常入库
  const src2 = join(tmp, 'dog.png');
  writeFileSync(src2, PNG_DIFF);
  const dog = await tools.get('sticker_add').execute({ path: src2, name: '修勾开心（夸人、好消息时用）', emotion: '开心', scene: '夸人' });
  assert.ok(dog.text.includes('已入库（自定义表情）：s'));
  const list = await tools.get('sticker_list').execute({});
  assert.ok(list.text.includes('共 3 个表情包'));
  const found = await tools.get('sticker_search').execute({ query: '无语' });
  assert.ok(found.text.includes('猫猫无语'));
  const picked = await tools.get('sticker_pick').execute({ query: '被夸了很开心' });
  assert.ok(picked.text.includes('file_path:'));
  assert.ok(picked.text.includes('修勾开心'));
  idx = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
  assert.equal(idx.items.length, 3);
  const pickedItem = idx.items.find(it => it.uses === 1);
  assert.ok(pickedItem, 'sticker_pick 应累计 uses');
  // 更新名字 → 文件名里的语义名同步改掉
  const oldFile = pickedItem.file;
  const upd = await tools.get('sticker_update').execute({ id: pickedItem.id, name: '修勾超开心（被夸、好消息时用）', emotion: '超开心' });
  assert.ok(upd.text.includes('超开心'));
  idx = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
  const renamed = idx.items.find(it => it.id === pickedItem.id);
  assert.ok(renamed.file.includes('修勾超开心'), `改名后文件名应同步，实际 ${renamed.file}`);
  assert.notEqual(renamed.file, oldFile);
  assert.ok(!existsSync(join(dir, '开心', oldFile)) && existsSync(join(dir, renamed.folder || '', renamed.file)), `改名后应位于标签文件夹内：${renamed.folder}/${renamed.file}`);
  // v0.13.1：标签文件夹（文件树）+ sticker_tree 工具
  assert.equal(pickedItem.folder, '开心', '入库时按情绪归入同名标签文件夹');
  assert.equal(renamed.folder, '超开心', '改名+改情绪后文件应移动到新标签文件夹');
  const treeRoot = await tools.get('sticker_tree').execute({});
  assert.ok(treeRoot.text.includes('📁 超开心/') && treeRoot.text.includes('📁 无语/'), `无参 sticker_tree 应列出标签文件夹：${treeRoot.text}`);
  assert.ok(treeRoot.text.includes('先找标签文件夹') || treeRoot.text.includes('folder'), 'sticker_tree 应提示先找标签文件夹');
  const treeIn = await tools.get('sticker_tree').execute({ folder: '超开心' });
  assert.ok(treeIn.text.includes(renamed.file), '带 folder 的 sticker_tree 应列出该文件夹内图片');
  const foundIn = await tools.get('sticker_search').execute({ query: '无语', folder: '无语' });
  assert.ok(foundIn.text.includes('猫猫无语'));
  assert.ok(!foundIn.text.includes('修勾开心'), 'folder 应限定搜索候选池');
  const rm = await tools.get('sticker_remove').execute({ id: pickedItem.id });
  assert.ok(rm.text.includes('已删除'));
});

// ── 3. memory ──
console.log('[3] memory');
await test('写入→去重→搜索→画像→列表→忘记', async () => {
  const mod = await import('./lib/extras/memory/index.js');
  const { ctx, tools } = mockCtx();
  const dir = join(tmp, 'memory');
  mod.apply(ctx, { dir });
  await tools.get('memory_save').execute({ content: '小明喜欢喝美式咖啡，不加糖', subject: '小明', kind: 'preference', tags: ['咖啡'], importance: 4 });
  const again = await tools.get('memory_save').execute({ content: '小明喜欢喝美式咖啡，不加糖', importance: 5 });
  assert.ok(again.text.includes('已合并'));
  await tools.get('memory_save').execute({ content: '小明下周三要考科目二', subject: '小明', kind: 'event', importance: 3 });
  await tools.get('memory_save').execute({ content: '群里管摸鱼叫带薪拉屎', subject: '摸鱼群', kind: 'group', tags: ['群梗'] });
  const search = await tools.get('memory_search').execute({ query: '咖啡' });
  assert.ok(search.text.includes('美式咖啡'));
  const profile = await tools.get('memory_profile').execute({ subject: '小明' });
  assert.ok(profile.text.includes('科目二') && profile.text.includes('美式咖啡'));
  const listed = await tools.get('memory_list').execute({ kind: 'group' });
  assert.ok(listed.text.includes('带薪拉屎'));
  const store = JSON.parse(readFileSync(join(dir, 'memory.json'), 'utf8'));
  assert.equal(store.items.length, 3);
  const target = store.items.find(it => it.content.includes('带薪拉屎'));
  const forgot = await tools.get('memory_forget').execute({ id: target.id });
  assert.ok(forgot.text.includes('已忘记'));
  const store2 = JSON.parse(readFileSync(join(dir, 'memory.json'), 'utf8'));
  assert.equal(store2.items.length, 2);
});

// ── 4. imagegen（本地 mock OpenAI 接口） ──
console.log('[4] imagegen');
const recorded = { doubao: null, mimo: null, bailian: null, gpt: null, openai: null, openaiStrict: null };
const server = createServer((req, res) => {
  const chunks = [];
  req.on('data', c => chunks.push(c));
  req.on('end', () => {
    const url = req.url || '';
    const raw = Buffer.concat(chunks);
    const body = () => { try { return JSON.parse(raw.toString('utf8')); } catch { return null; } };
    if (url.endsWith('/images/generations')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ b64_json: BASE }] }));
    } else if (url.endsWith('/images/edits')) {
      // 只要能拿到 multipart 就返回一张图
      assert.ok(String(req.headers['content-type']).startsWith('multipart/form-data'));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ b64_json: BASE }] }));
    } else if (url.endsWith('/audio/transcriptions')) {
      assert.ok(String(req.headers['content-type']).startsWith('multipart/form-data'));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ text: '你好，这是一条测试语音' }));
    } else if (/^\/doubao\/api\/v3\/text-to-speech\/[^/]+\/streaming$/.test(url)) {
      // 豆包语音 3.0 HTTP 单向流式（JSONL）：跨块 base64 音频
      const voice = decodeURIComponent(url.split('/')[5]);
      recorded.doubao = { headers: req.headers, body: body(), voice };
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      if (voice === 'bad_voice') { res.end(JSON.stringify({ event: 'error', error: { message: 'invalid voice: bad_voice' } }) + '\n'); return; }
      res.end([
        JSON.stringify({ event: 'audio', audio: Buffer.from('ID3-doubao-audio-').toString('base64') }),
        JSON.stringify({ event: 'audio', audio: Buffer.from('part1-part2').toString('base64') }),
        JSON.stringify({ event: 'final' }),
      ].join('\n') + '\n');
    } else if (url === '/mimo/v1/chat/completions') {
      // 小米 MiMo-V2.5-TTS：OpenAI 兼容 chat/completions，音频 base64 在 message.audio.data
      recorded.mimo = { headers: req.headers, body: body() };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { audio: { data: Buffer.from('ID3-mimo-audio').toString('base64') } } }] }));
    } else if (url === '/bailian/api/v1/services/aigc/multimodal-generation/generation' || url === '/bailian/api/v1/services/audio/tts/SpeechSynthesizer') {
      // 阿里云百炼非实时语音合成：返回 output.audio.url
      recorded.bailian = { headers: req.headers, body: body(), path: url };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ output: { audio: { url: `http://127.0.0.1:${server.address().port}/bailian-audio.wav` } } }));
    } else if (url === '/bailian-audio.wav') {
      res.writeHead(200, { 'content-type': 'audio/wav' });
      res.end(Buffer.from('RIFF-bailian-wav-audio'));
    } else if (url === '/gptsovits/tts') {
      // 本地 GPT-SoVITS api_v2：直接返回音频字节
      recorded.gpt = { headers: req.headers, body: body() };
      res.writeHead(200, { 'content-type': 'audio/wav' });
      res.end(Buffer.from('RIFF-gptsovits-wav'));
    } else if (url === '/openai/v1/audio/speech') {
      recorded.openai = { headers: req.headers, body: body() };
      res.writeHead(200, { 'content-type': 'audio/mpeg' });
      res.end(Buffer.from('ID3-openai-mp3'));
    } else if (url === '/openai-strict/v1/audio/speech') {
      // 模拟不认 instructions 字段的本地 OpenAI 兼容服务：带了就 400，去掉才出声
      const b = body();
      recorded.openaiStrict = { headers: req.headers, body: b };
      if (b && 'instructions' in b) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Unrecognized request argument supplied: instructions' } }));
      } else {
        res.writeHead(200, { 'content-type': 'audio/mpeg' });
        res.end(Buffer.from('ID3-openai-strict-mp3'));
      }
    } else {
      res.writeHead(404); res.end('not found');
    }
  });
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

await test('image_gen 走 OpenAI 兼容接口并落盘', async () => {
  const mod = await import('./lib/extras/imagegen/index.js');
  const cfg = mod.__testing.resolveSettings({ provider: 'openai', baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: 'test-key', model: 'test-model', outDir: join(tmp, 'images') });
  const r = await mod.__testing.generateImage(cfg, { prompt: '一只在晒太阳的橘猫，水彩风格', save_as: 'cat' });
  assert.equal(r.provider, 'openai');
  assert.ok(existsSync(r.path));
  assert.ok(r.path.endsWith('cat.png'));
  assert.deepEqual(readFileSync(r.path), PNG_1x1);
});

await test('image_edit 走 multipart /images/edits', async () => {
  const mod = await import('./lib/extras/imagegen/index.js');
  const cfg = mod.__testing.resolveSettings({ provider: 'openai', baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: 'test-key', model: 'test-model', outDir: join(tmp, 'images') });
  const src = join(tmp, 'src.png');
  writeFileSync(src, PNG_1x1);
  const r = await mod.__testing.editImage(cfg, { image_path: src, prompt: '把背景换成海边日落' });
  assert.ok(existsSync(r.path));
});

await test('image_gen 无 Key 时默认 Pollinations 且能报错可读', async () => {
  const mod = await import('./lib/extras/imagegen/index.js');
  const cfg = mod.__testing.resolveSettings({ outDir: join(tmp, 'images'), timeoutMs: 5000, pollinationsBaseUrl: `http://127.0.0.1:${port}/prompt` });
  assert.equal(cfg.provider, 'pollinations');
  // mock server 对 /prompt 返回 404 → 应抛错
  await assert.rejects(() => mod.__testing.generateImage(cfg, { prompt: 'test' }), /HTTP 404/);
});

// ── 5. asr ──
console.log('[5] asr');
await test('voice_transcribe 上传 wav 并解析文本', async () => {
  const mod = await import('./lib/extras/asr/index.js');
  const cfg = mod.__testing.resolveSettings({ baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: 'k', outDir: join(tmp, 'voice') });
  const pcm = Buffer.alloc(3200); // 0.1s 静音
  const wav = mod.__testing.wavFromPcm(pcm, 16000);
  assert.equal(wav.subarray(0, 4).toString('latin1'), 'RIFF');
  const wavPath = join(tmp, 'hello.wav');
  writeFileSync(wavPath, wav);
  const r = await mod.__testing.transcribe(cfg, { file_path: wavPath });
  assert.equal(r.text, '你好，这是一条测试语音');
  assert.ok(existsSync(wavPath.replace(/\.wav$/, '.txt')));
});

// ── 6. tts ──
console.log('[6] tts');
await test('tts_voices 列出音色；tts_speak 仍按约定注册', async () => {
  const mod = await import('./lib/extras/tts/index.js');
  const { ctx, tools } = mockCtx();
  mod.apply(ctx, { outDir: join(tmp, 'tts') });
  assert.ok(tools.has('tts_speak') && tools.has('tts_voices'));
  const all = await tools.get('tts_voices').execute({});
  assert.ok(all.count >= 10);
  const q = await tools.get('tts_voices').execute({ query: '粤语' });
  assert.ok(q.count >= 2 && q.count <= 4, `粤语音色应命中 zh-HK 的 2~3 个，实际 ${q.count}`);
  assert.ok(q.text.includes('zh-HK-') && q.text.includes('粤语'));
  const list = await tools.get('tts_voices').execute({ provider: 'list' });
  assert.equal(list.count, 6);
  assert.ok(list.text.includes('doubao') && list.text.includes('gptsovits') && list.text.includes('未就绪'));
});

// ── 7. attachment 语音识别 ──
console.log('[7] attachment voice');
await test('voiceExtension / correctVoiceExt 按魔数识别 silk / amr / mp3', async () => {
  const mod = await import('./lib/transport/attachment.js');
  const silk = Buffer.from('#!SILK_V3xxxx', 'latin1');
  const amr = Buffer.from('#!AMR\nxxxx', 'latin1');
  const mp3 = Buffer.from([0x49, 0x44, 0x33, 0x04, 0, 0, 0, 0, 0, 0]);
  assert.equal(mod.voiceExtension(silk), '.silk');
  assert.equal(mod.voiceExtension(amr), '.amr');
  assert.equal(mod.voiceExtension(mp3), '.mp3');
  assert.equal(mod.voiceExtension(Buffer.from('xxxx')), undefined);
  assert.equal(mod.correctVoiceExt('/a/b/voice_111', silk), '/a/b/voice_111.silk');
  assert.equal(mod.correctVoiceExt('/a/b/voice.amr', silk), '/a/b/voice.silk');
  assert.equal(mod.correctVoiceExt('/a/b/voice.amr', amr), '/a/b/voice.amr');
});

// ── 9. 设置页表情包 RPC（v0.9.5） ──
console.log('[9] sticker RPC (settings upload / grid list)');
await test('sticker.list / sticker.add：上传入库→列表带预览→相似度询问→force 保留', async () => {
  const mod = await import('./lib/host/sticker-rpc.js');
  const dir = join(tmp, 'stickers-rpc');
  const handler = mod.createStickerRpcHandler({ extras: { sticker: { dir, convertToGif: false, autoLabel: true } }, vision: {} }, {});
  const empty = await handler('sticker.list', {});
  assert.equal(empty.ok, true);
  assert.equal(empty.value.items.length, 0);
  assert.equal(empty.value.count, 0);
  const b64 = PNG_1x1.toString('base64');
  const added = await handler('sticker.add', { fileName: 'cat.png', dataBase64: `data:image/png;base64,${b64}` });
  assert.equal(added.ok, true, JSON.stringify(added));
  assert.equal(added.value.status, 'added');
  assert.ok(added.value.item.name.length > 0);
  assert.ok(added.value.item.dataUrl.startsWith('data:image/png;base64,'), '列表/入库返回应带预览 dataUrl');
  assert.ok(Array.isArray(added.value.item.tags), '自定义表情详情带标签数组');
  assert.ok(added.value.labelError.includes('未配置表情包管理模型'), '未配置表情包管理模型时给出可读提示而不是崩溃');
  assert.equal(added.value.autoLabeled, false);
  // 无扩展名文件名按文件头识别
  const sniffed = await handler('sticker.add', { fileName: 'noext', dataBase64: b64, force: true });
  assert.equal(sniffed.value.status, 'added');
  assert.ok(sniffed.value.item.file.endsWith('.png'));
  // 列表：2 条，带预览与标签字段
  const list = await handler('sticker.list', {});
  assert.equal(list.value.count, 2);
  assert.equal(list.value.items.length, 2);
  assert.ok(list.value.items.every(it => it.dataUrl && Array.isArray(it.tags) && 'emotion' in it && 'scene' in it));
  // 相似度（同一张图 = 100%）→ 不入库，返回 similar 让设置页询问
  const dup = await handler('sticker.add', { fileName: 'cat-again.png', dataBase64: b64 });
  assert.equal(dup.value.status, 'similar');
  assert.equal(dup.value.similar[0].similarity, 100);
  assert.equal((await handler('sticker.list', {})).value.count, 2, '未确认前数量不变');
  // 用户点击「仍然保留新图」→ force:true 入库
  const keep = await handler('sticker.add', { fileName: 'cat-again.png', dataBase64: b64, force: true });
  assert.equal(keep.value.status, 'added');
  assert.equal((await handler('sticker.list', {})).value.count, 3);
  // 错误分支
  const bad = await handler('sticker.add', { fileName: 'x.exe', dataBase64: Buffer.from('not an image').toString('base64') });
  assert.equal(bad.ok, false);
  assert.equal((await handler('sticker.unknown', {})).ok, false);
  // v0.13.0：表情包管理模型独立于 vision；sticker.test 在未配置模型时返回可读错误
  const configured = JSON.parse(JSON.stringify(list));
  assert.equal(configured.ok, true);
  const testNoModel = await handler('sticker.test', { fileName: 'cat.png', dataBase64: b64 });
  assert.equal(testNoModel.ok, false);
  assert.ok(String(testNoModel.error?.message ?? testNoModel.message ?? JSON.stringify(testNoModel)).includes('未配置表情包管理模型'), '未配置表情包管理模型时 sticker.test 应给出可读提示');
  const withVisionOnly = mod.createStickerRpcHandler({ extras: { sticker: { dir, autoLabel: true } }, vision: { provider: 'pi-ai', model: 'qwen-vl-max' } }, {});
  const listVisionOnly = await withVisionOnly('sticker.list', {});
  assert.equal(listVisionOnly.value.labelReady, false, '只配了 vision 不应让表情包模型就绪');
  assert.equal(listVisionOnly.value.labelProvider, '');
  assert.equal(listVisionOnly.value.labelModel, '');
  const withLabel = mod.createStickerRpcHandler({ extras: { sticker: { dir, autoLabel: true, labelProvider: 'pi-ai', labelModel: 'qwen-vl-max' } }, vision: {} }, {});
  const listLabel = await withLabel('sticker.list', {});
  assert.equal(listLabel.value.labelProvider, 'pi-ai');
  assert.equal(listLabel.value.labelModel, 'qwen-vl-max');
  assert.equal(listLabel.value.labelReady, false, '无 llm/attachments 服务时 labelReady 为 false');
  // 接线检查：设置页有独立的表情包管理模型字段并保存到 extras.sticker.labelProvider/labelModel
  const cl = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  assert.ok(cl.includes('"表情包管理模型"') && cl.includes('imqq-sticker-label-model'), '设置页缺少表情包管理模型选择框');
  assert.ok(cl.includes('sticker.test') && cl.includes('测试识别'), '设置页缺少测试识别入口');
  // v0.13.1：标签文件夹 / 文件树 UI 与配置接线
  assert.ok(cl.includes('groupFolders: true'), 'DEFAULT_EXTRAS.sticker 缺少 groupFolders 默认值');
  assert.ok(cl.includes('按标签自动整理文件夹（文件树）'), '设置页缺少标签文件夹开关');
  assert.ok(cl.includes('imqb-stk-folders') && cl.includes('标签文件夹：'), '设置页缺少标签文件夹筛选 UI');
  assert.ok(cl.includes('标签：${') || cl.includes('标签：$'), '上传成功通知应直接带出识别标签');
  assert.ok(/groupFolders:\s*'boolean'/.test(readFileSync(new URL('./lib/runtime/config-routes.js', import.meta.url), 'utf8')), 'config-routes 未放行 sticker.groupFolders');
  const perms = readFileSync(new URL('./lib/security/permissions.js', import.meta.url), 'utf8');
  assert.ok(perms.includes("'sticker_tree'"), 'sticker_tree 未登记到权限目录');
  // 旧平铺库迁移到标签文件夹（幂等）
  const sdir = join(tmp, 'stickers-migrate');
  mkdirSync(sdir, { recursive: true });
  writeFileSync(join(sdir, 'legacy_1.png'), PNG_1x1);
  writeFileSync(join(sdir, 'index.json'), JSON.stringify({ items: [{ id: 'legacy_1', file: 'legacy_1.png', name: '旧图', emotion: '无奈', scene: '摊手', tags: ['摊手'], kind: 'png', origin: 'custom', uses: 0, addedAt: 1 }] }));
  const smod = await import('./lib/extras/sticker/index.js');
  const mv = smod.organizeStickerFolders({ dir: sdir });
  assert.equal(mv.moved, 1);
  assert.ok(existsSync(join(sdir, '无奈', 'legacy_1.png')) && !existsSync(join(sdir, 'legacy_1.png')));
  assert.equal(smod.organizeStickerFolders({ dir: sdir }).moved, 0, '再次整理应幂等');
  const migIdx = JSON.parse(readFileSync(join(sdir, 'index.json'), 'utf8'));
  assert.equal(migIdx.items[0].folder, '无奈');
  assert.equal(smod.folderLabelOf({ emotion: '', scene: '', tags: ['a'] }), 'a');
  assert.equal(smod.folderLabelOf({}), '未分类');
  const cr = readFileSync(new URL('./lib/runtime/config-routes.js', import.meta.url), 'utf8');
  assert.ok(/labelProvider:\s*'string'/.test(cr) && /labelModel:\s*'string'/.test(cr), 'config-routes 未放行 sticker.labelProvider/labelModel');
  const core = readFileSync(new URL('./lib/extras/core.js', import.meta.url), 'utf8');
  assert.ok(!/sticker[\s\S]{0,200}visionProvider/.test(core), 'core 不应再把 vision 配置注入 sticker');
});

// ── 8. 模块接线检查 ──
console.log('[8] core wiring');
await test('extras/core.js 与 config.js 已接入新模块', async () => {
  const core = readFileSync(new URL('./lib/extras/core.js', import.meta.url), 'utf8');
  for (const m of ['qqface', 'sticker', 'imagegen', 'asr', 'memory']) assert.ok(core.includes(`['${m}'`), `core plan 缺少 ${m}`);
  const cfg = readFileSync(new URL('./lib/config.js', import.meta.url), 'utf8');
  for (const m of ['qqface', 'sticker', 'imagegen', 'asr', 'memory']) assert.ok(cfg.includes(`${m}: Schema.any()`), `config extras 缺少 ${m}`);
  // v0.9.2：原生表情文本通道接线
  const rt = readFileSync(new URL('./lib/transport/reply-target.js', import.meta.url), 'utf8');
  assert.ok(rt.includes('sendResolvedText') && rt.includes('MsgType.TEXT'), 'reply-target 缺少纯文本发送');
  const bs = readFileSync(new URL('./lib/gateway/bootstrap.js', import.meta.url), 'utf8');
  assert.ok(bs.includes('sendText: (target, content) => sendResolvedText'), 'bootstrap sender 缺少 sendText');
  assert.ok(core.includes('sendText: deps.sender.sendText') && core.includes('resolveTarget'), 'core 未向 qqface 注入原生发送通道');
  // v0.9.5：设置页表情包上传 RPC + 宫格 UI 接线
  const idxjs = readFileSync(new URL('./lib/index.js', import.meta.url), 'utf8');
  assert.ok(idxjs.includes('createStickerRpcHandler') && idxjs.includes('STICKER_RPC_ENDPOINT'), 'index.js 未注册表情包设置页 RPC');
  const cl = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  assert.ok(cl.includes('STICKER_RPC_ENDPOINT') && cl.includes('STICKER_METHODS'), 'client.js 缺少表情包 RPC 常量');
  assert.ok(cl.includes('function StickerManager') && cl.includes('function StickerCard') && cl.includes('function StickerTagChips'), 'client.js 缺少表情包管理/宫格组件');
  assert.ok(cl.includes('imqb-stk-grid') && cl.includes('grid-template-columns: repeat(4') && cl.includes('@container (min-width: 660px)') && cl.includes('@container (min-width: 860px)'), '缺少 4/5/6 列自适应宫格样式');
  assert.ok(cl.includes('type: "button",\n\t\t\t\t\t\t\tonClick: () => inputRef') || cl.includes('onClick: () => inputRef.current?.click()'), '上传按钮存在');
});

// ── 10. TTS 多引擎（v0.10.0） ──
console.log('[10] tts multi-provider (v0.10.0)');
await test('音色列表：六引擎 / 内置与预设 / 输入归一化', async () => {
  const mod = await import('./lib/extras/tts/index.js');
  const t = mod.__testing;
  const s = t.resolveSettings({ provider: 'mimo', gptRefAudio: 'D:/ref/a.wav', gptVoices: '猫娘|D:/ref/cat.wav|今天也要开心哦|zh\n御姐|D:/ref/jie.wav', openaiVoices: 'nova, my-voice' });
  assert.equal(s.provider, 'mimo');
  assert.equal(s.voice, 'mimo_default');
  assert.equal(s.speed, 1);
  const mimo = await mod.listVoices('mimo', s);
  assert.equal(mimo.source, 'builtin');
  assert.equal(mimo.voices.length, 9);
  const bailian = await mod.listVoices('bailian', s);
  assert.ok(bailian.voices.length >= 40 && bailian.voices.some(v => v.id === 'Cherry'));
  const gpt = await mod.listVoices('gptsovits', s);
  assert.equal(gpt.source, 'config');
  assert.deepEqual(gpt.voices.map(v => v.id), ['默认', '猫娘', '御姐']);
  const oa = await mod.listVoices('openai', s);
  assert.equal(oa.source, 'config');
  assert.equal(oa.voices[0].id, 'nova');
  assert.ok(oa.voices.some(v => v.id === 'my-voice'));
  const d0 = await mod.listVoices('doubao', s);
  assert.equal(d0.source, 'builtin');
  assert.ok(d0.voices.some(v => v.id === 'multi_female_vv_v3_uranus_bigtts'));
  const edge = await mod.listVoices('edge', s);
  assert.ok(edge.voices.length >= 10);
  assert.ok(['server', 'builtin'].includes(edge.source));
  const list = await t.formatVoices('list', '', s);
  assert.ok(list.text.includes('gptsovits') && list.text.includes('mimo') && list.text.includes('doubao'));
  const q = await t.formatVoices('edge', '粤语', s);
  assert.ok(q.count >= 2, '粤语应至少命中 2 个 zh-HK 音色');
  const none = await t.formatVoices('mimo', '不存在zzz', s);
  assert.equal(none.count, 0);
  // 别名归一化 / speed 夹取 / 旧 rate 字符串
  assert.equal(mod.normalizeProvider('豆包'), 'doubao');
  assert.equal(mod.normalizeProvider('xiaomi', ''), 'mimo');
  assert.equal(mod.normalizeProvider('gpt-sovits'), 'gptsovits');
  assert.equal(mod.normalizeProvider('dashscope'), 'bailian');
  assert.equal(mod.normalizeProvider('不存在', 'edge'), 'edge');
  assert.equal(t.resolveSettings({ speed: 9 }).speed, 2);
  assert.equal(t.resolveSettings({ speed: 0.1 }).speed, 0.5);
  assert.equal(mod.rateStringToSpeed('+10%'), 1.1);
  assert.equal(mod.rateStringToSpeed('-5%'), 0.95);
  assert.equal(mod.rateStringToSpeed('??'), null);
});

await test('tts_speak 多引擎合成（mock HTTP）：豆包 / MiMo / 百炼 / GPT-SoVITS / OpenAI 兼容', async () => {
  const mod = await import('./lib/extras/tts/index.js');
  const dir = join(tmp, 'tts-multi');
  const { ctx, tools } = mockCtx();
  const base = {
    outDir: dir,
    doubaoKey: 'doubao-key', doubaoBaseUrl: `http://127.0.0.1:${port}/doubao`,
    mimoKey: 'mimo-key', mimoBaseUrl: `http://127.0.0.1:${port}/mimo/v1/chat/completions`,
    bailianKey: 'bailian-key', bailianBaseUrl: `http://127.0.0.1:${port}/bailian`,
    gptUrl: `http://127.0.0.1:${port}/gptsovits`, gptRefAudio: 'D:/ref/default.wav', gptPromptText: '参考文字',
    gptVoices: '猫娘|D:/ref/cat.wav|喵|zh',
    openaiUrl: `http://127.0.0.1:${port}/openai/v1`,
  };
  mod.apply(ctx, base);
  const speak = tools.get('tts_speak');

  // 豆包：JSONL 分块 base64 拼接 + X-Api-Key + voice_settings.speed
  const d = await speak.execute({ text: '你好呀', provider: 'doubao', voice: 'multi_female_vv_v3_uranus_bigtts', speed: 1.25 });
  assert.equal(d.provider, 'doubao');
  assert.equal(d.format, 'mp3');
  assert.equal(d.speed, 1.25);
  assert.ok(d.bytes > 0 && existsSync(d.path));
  assert.equal(recorded.doubao.headers['x-api-key'], 'doubao-key');
  assert.equal(recorded.doubao.body.model_id, 'doubao-seed-tts-3.0');
  assert.equal(recorded.doubao.body.voice_settings.speed, 1.25);
  assert.equal(readFileSync(d.path).toString(), 'ID3-doubao-audio-part1-part2');
  // 豆包 error 事件 → 可读报错
  await assert.rejects(() => speak.execute({ text: '你好', provider: 'doubao', voice: 'bad_voice' }), /invalid voice/);
  // 豆包未配 Key：可读报错
  const { ctx: ctxNoKey, tools: toolsNoKey } = mockCtx();
  mod.apply(ctxNoKey, { outDir: dir });
  await assert.rejects(() => toolsNoKey.get('tts_speak').execute({ text: '你好', provider: 'doubao' }), /未配置 API Key/);

  // MiMo：api-key 头 + messages + audio{format, voice}，语速走指令
  const m = await speak.execute({ text: '今天天气不错', provider: 'mimo', speed: 1.3 });
  assert.equal(m.provider, 'mimo');
  assert.equal(m.voice, 'mimo_default');
  assert.equal(recorded.mimo.headers['api-key'], 'mimo-key');
  assert.equal(recorded.mimo.body.model, 'mimo-v2.5-tts');
  assert.deepEqual(recorded.mimo.body.audio, { format: 'mp3', voice: 'mimo_default' });
  assert.ok(recorded.mimo.body.messages[0].content.includes('语速明显偏快'));
  assert.equal(recorded.mimo.body.messages[1].content, '今天天气不错');
  assert.ok(m.note.includes('近似'));
  assert.equal(readFileSync(m.path).toString(), 'ID3-mimo-audio');

  // 百炼 qwen3-tts-flash：multimodal-generation + 下载 output.audio.url
  const b = await speak.execute({ text: '百炼测试', provider: 'bailian', voice: 'Cherry' });
  assert.equal(b.provider, 'bailian');
  assert.equal(b.voice, 'Cherry');
  assert.equal(b.format, 'wav');
  assert.ok(existsSync(b.path) && readFileSync(b.path).toString().includes('bailian-wav-audio'));
  assert.equal(recorded.bailian.headers.authorization, 'Bearer bailian-key');
  assert.equal(recorded.bailian.path, '/bailian/api/v1/services/aigc/multimodal-generation/generation');
  assert.equal(recorded.bailian.body.model, 'qwen3-tts-flash');
  assert.deepEqual(recorded.bailian.body.input, { text: '百炼测试', voice: 'Cherry', language_type: 'Auto' });
  // 百炼 cosyvoice 模型 → SpeechSynthesizer 端点
  const { ctx: ctxCosy, tools: toolsCosy } = mockCtx();
  mod.apply(ctxCosy, { ...base, bailianModel: 'cosyvoice-v3-flash' });
  const b2 = await toolsCosy.get('tts_speak').execute({ text: '你好', provider: 'bailian', voice: 'longanyang' });
  assert.equal(b2.provider, 'bailian');
  assert.equal(recorded.bailian.path, '/bailian/api/v1/services/audio/tts/SpeechSynthesizer');
  assert.equal(recorded.bailian.body.model, 'cosyvoice-v3-flash');
  assert.equal(recorded.bailian.body.input.format, 'wav');

  // GPT-SoVITS：预设音色 / 默认参考音频 / 路径当音色
  const g = await speak.execute({ text: '喵喵喵', provider: 'gptsovits', voice: '猫娘', speed: 0.8 });
  assert.equal(g.provider, 'gptsovits');
  assert.equal(g.format, 'wav');
  assert.ok(g.note.includes('猫娘'));
  assert.equal(recorded.gpt.body.ref_audio_path, 'D:/ref/cat.wav');
  assert.equal(recorded.gpt.body.prompt_text, '喵');
  assert.equal(recorded.gpt.body.text_lang, 'zh');
  assert.equal(recorded.gpt.body.speed_factor, 0.8);
  const g2 = await speak.execute({ text: '你好', provider: 'gptsovits' });
  assert.equal(recorded.gpt.body.ref_audio_path, 'D:/ref/default.wav');
  assert.equal(recorded.gpt.body.prompt_text, '参考文字');
  const g3 = await speak.execute({ text: '你好', provider: 'gptsovits', voice: 'E:/other/ref2.wav' });
  assert.equal(recorded.gpt.body.ref_audio_path, 'E:/other/ref2.wav');
  await assert.rejects(() => speak.execute({ text: '你好', provider: 'gptsovits', voice: '不存在的名字' }), /没有名为/);

  // OpenAI 兼容 /v1/audio/speech
  const o = await speak.execute({ text: 'hello', provider: 'openai', voice: 'nova', speed: 1.5 });
  assert.equal(o.provider, 'openai');
  assert.equal(o.format, 'mp3');
  assert.equal(recorded.openai.headers.authorization, undefined, '未填 key 不应带 Authorization');
  assert.deepEqual(recorded.openai.body, { model: 'tts-1', input: 'hello', voice: 'nova', response_format: 'mp3', speed: 1.5 });

  // 请求校验
  await assert.rejects(() => speak.execute({ text: '   ', provider: 'openai' }), /must be non-empty/);
  await assert.rejects(() => speak.execute({ text: '你好', provider: 'nope-engine' }), /未知的语音引擎/);
  await assert.rejects(() => speak.execute({ text: '长'.repeat(600), provider: 'openai' }), /text too long/);

  // 火山引擎 OpenAPI 签名（ListSpeakers 查询豆包音色）
  const { buildVolcSignedRequest, parseGptPresets, buildDoubaoBody, buildMimoBody } = await import('./lib/extras/tts/providers.js');
  const signed = buildVolcSignedRequest({ accessKey: 'AKLTtest', secretKey: 'secret', action: 'ListSpeakers', version: '2025-05-20', body: { ResourceIDs: ['seed-tts-3.0'], Page: 1, Limit: 100 }, now: new Date('2026-12-25T00:00:00Z') });
  assert.ok(signed.url.startsWith('https://open.volcengineapi.com/?Action=ListSpeakers&Version=2025-05-20'));
  assert.equal(signed.headers['X-Date'], '20261225T000000Z');
  assert.ok(signed.headers.Authorization.startsWith('HMAC-SHA256 Credential=AKLTtest/20261225/cn-beijing/speech_saas_prod/request, SignedHeaders=content-type;host;x-content-sha256;x-date, Signature='));
  assert.equal(JSON.parse(signed.body).ResourceIDs[0], 'seed-tts-3.0');
  // GPT 预设：JSON 数组也支持
  assert.deepEqual(parseGptPresets('[{"name":"阿狸","refAudio":"D:/ref/a.wav","promptText":"hi"}]', {}).map(p => p.name), ['阿狸']);
  assert.equal(buildDoubaoBody({ text: 'hi', speed: 1 }, { doubao: { model: 'doubao-seed-tts-3.0' } }).voice_settings, undefined, 'speed=1 时不传 voice_settings');
  assert.deepEqual(buildMimoBody({ text: 'hi', voice: '冰糖', speed: 1 }, { mimo: { model: 'mimo-v2.5-tts' } }).audio, { format: 'mp3', voice: '冰糖' });
});

// ── 11. 设置页 TTS RPC（v0.10.0） ──
console.log('[11] tts RPC (settings voices / preview)');
await test('tts.providers / tts.voices / tts.preview：草稿凭据生效、试听返回 dataUrl、错误可读', async () => {
  const rpc = await import('./lib/host/tts-rpc.js');
  const handler = rpc.createTtsRpcHandler({ extras: { tts: { provider: 'openai', openaiUrl: `http://127.0.0.1:${port}/openai/v1`, voice: 'alloy' } } });
  const p = await handler('tts.providers', {});
  assert.equal(p.ok, true);
  assert.equal(p.value.providers.length, 6);
  assert.equal(p.value.current, 'openai');
  assert.equal(p.value.providers.find(x => x.id === 'openai').ready, true);
  assert.equal(p.value.providers.find(x => x.id === 'doubao').ready, false);
  assert.ok(p.value.providers.find(x => x.id === 'doubao').missing.includes('API Key'));
  // 未保存的草稿凭据直接生效（不联网：mimo 内置表 / gpt 预设）
  const v = await handler('tts.voices', { provider: 'mimo', creds: { mimoKey: 'draft-key' } });
  assert.equal(v.ok, true);
  assert.equal(v.value.provider, 'mimo');
  assert.ok(v.value.total >= 8);
  const g = await handler('tts.voices', { provider: 'gptsovits', creds: { gptVoices: '猫娘|D:/ref/cat.wav|喵' } });
  assert.equal(g.ok, true);
  assert.equal(g.value.voices[0].id, '猫娘');
  // 试听：草稿 creds 覆盖成 openai mock，返回 dataUrl
  const pv = await handler('tts.preview', { provider: 'openai', voice: 'nova', speed: 1.2, creds: { openaiUrl: `http://127.0.0.1:${port}/openai/v1` } });
  assert.equal(pv.ok, true, JSON.stringify(pv));
  assert.ok(pv.value.dataUrl.startsWith('data:audio/mpeg;base64,'));
  assert.ok(pv.value.bytes > 0);
  assert.equal(pv.value.voice, 'nova');
  assert.equal(Buffer.from(pv.value.dataUrl.split(',')[1], 'base64').toString(), 'ID3-openai-mp3');
  // 失败分支
  const bad = await handler('tts.preview', { provider: 'doubao', creds: { doubaoKey: '' } });
  assert.equal(bad.ok, false);
  assert.ok(bad.error.message.includes('未配置 API Key'));
  assert.equal((await handler('tts.nope', {})).ok, false);
  // 接线：index.js 注册 TTS 端点 + client.js 面板 + config-routes 白名单
  const idxjs = readFileSync(new URL('./lib/index.js', import.meta.url), 'utf8');
  assert.ok(idxjs.includes('createTtsRpcHandler') && idxjs.includes('TTS_RPC_ENDPOINT'), 'index.js 未注册 TTS 设置页 RPC');
  const cl = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  for (const s of ['TTS_RPC_ENDPOINT', 'TTS_METHODS', 'function TtsSettings', '查询音色', '试听当前音色', '语速倍率', 'imqb-tts-panel', 'patchExtrasMany']) assert.ok(cl.includes(s), `client.js 缺少 ${s}`);
  for (const id of ['edge', 'doubao', 'mimo', 'bailian', 'gptsovits', 'openai']) assert.ok(cl.includes(`id: "${id}"`), `client.js TTS_PROVIDERS 缺少 ${id}`);
  const cr = readFileSync(new URL('./lib/runtime/config-routes.js', import.meta.url), 'utf8');
  for (const k of ['provider:', 'speed:', 'doubaoKey:', 'mimoKey:', 'bailianKey:', 'gptVoices:', 'openaiVoices:', "'tts.speed'", 'sticker: {']) assert.ok(cr.includes(k), `config-routes 白名单缺少 ${k}`);
});

// ── 12. 语气 + 语速：tts_tone 工具与 tone 参数（v0.11.0） ──
console.log('[12] tts tone & speed (v0.11.0)');
await test('语气目录：18 种语气 / 中文别名 / Edge 音高音量换算', async () => {
  const mod = await import('./lib/extras/tts/index.js');
  const toneMod = await import('./lib/extras/tts/tone.js');
  assert.equal(toneMod.TTS_TONES.length, 18);
  assert.equal(toneMod.normalizeTone('开心'), 'happy');
  assert.equal(toneMod.normalizeTone('高兴'), 'happy');
  assert.equal(toneMod.normalizeTone('撒娇'), 'sweet');
  assert.equal(toneMod.normalizeTone('卖萌'), 'sweet');
  assert.equal(toneMod.normalizeTone('悄悄话'), 'whisper');
  assert.equal(toneMod.normalizeTone('委屈'), 'crying');
  assert.equal(toneMod.normalizeTone('默认'), 'neutral');
  assert.equal(toneMod.normalizeTone('不存在xyz'), 'neutral');
  assert.equal(toneMod.findTone('不存在xyz'), null);
  assert.equal(toneMod.normalizeTone('不存在xyz', 'calm'), 'calm');
  // 每种语气都有说明、适用场景、自然语言指令（neutral 除外）和合理参数
  for (const t of toneMod.TTS_TONES) {
    assert.ok(t.label && t.desc && t.usage, t.id + ' 缺说明');
    assert.ok(t.rateMul >= 0.8 && t.rateMul <= 1.2, t.id + ' rateMul 异常');
    assert.ok(t.volume >= 0.5 && t.volume <= 1.2, t.id + ' volume 异常');
    if (t.id !== 'neutral') assert.ok(t.instruction.length > 4, t.id + ' 缺自然语言指令');
  }
  // Edge：基础音调 +12Hz 叠加语气偏移；音量转百分比
  assert.equal(toneMod.edgeTonePitch('+12Hz', toneMod.toneMeta('happy')), '+20Hz');
  assert.equal(toneMod.edgeTonePitch('+12Hz', toneMod.toneMeta('sad')), '+4Hz');
  assert.equal(toneMod.edgeTonePitch('+48Hz', toneMod.toneMeta('surprised')), '+50Hz');
  assert.equal(toneMod.edgeToneVolume(toneMod.toneMeta('neutral')), '+0%');
  assert.equal(toneMod.edgeToneVolume(toneMod.toneMeta('whisper')), '-45%');
  assert.equal(toneMod.edgeToneVolume(toneMod.toneMeta('angry')), '+18%');
  const catalog = toneMod.toneCatalogText();
  assert.ok(catalog.includes('happy') && catalog.includes('撒娇') && catalog.includes('whisper'));
  assert.equal(mod.resolveSettings({ tone: '温柔' }).tone, 'gentle');
  assert.equal(mod.resolveSettings({}).tone, 'neutral');
});

await test('tts_tone：设置→后续 tts_speak 自动生效→单次覆盖不改全局→调语速→重置', async () => {
  const mod = await import('./lib/extras/tts/index.js');
  const dir = join(tmp, 'tts-tone');
  const { ctx, tools } = mockCtx();
  mod.apply(ctx, {
    outDir: dir, provider: 'openai', openaiUrl: `http://127.0.0.1:${port}/openai/v1`, speed: 1,
    doubaoKey: 'doubao-key', doubaoBaseUrl: `http://127.0.0.1:${port}/doubao`,
    mimoKey: 'mimo-key', mimoBaseUrl: `http://127.0.0.1:${port}/mimo/v1/chat/completions`,
  });
  const toneTool = tools.get('tts_tone');
  const speak = tools.get('tts_speak');
  assert.ok(toneTool && speak && tools.get('tts_voices'), 'tts_tone / tts_speak / tts_voices 都应注册');
  assert.ok(toneTool.description.includes('tone') && toneTool.description.includes('speed') && toneTool.description.includes('persists'), toneTool.description);
  assert.ok(toneTool.parameters.properties.tone && toneTool.parameters.properties.speed && toneTool.parameters.properties.reset);
  assert.ok(speak.parameters.properties.tone, 'tts_speak 应支持单次 tone 参数');
  // 未参数：只查看当前风格，不改
  const cur = await toneTool.execute({});
  assert.equal(cur.tone, 'neutral');
  assert.equal(cur.speed, 1);
  assert.ok(cur.text.includes('未改动'));
  // list：列出全部语气
  const list = await toneTool.execute({ tone: 'list' });
  assert.ok(list.text.includes('温柔') && list.text.includes('耳语') && list.text.includes('适合：'));
  // 设置语气 + 语速
  const set = await toneTool.execute({ tone: '温柔', speed: 0.9 });
  assert.equal(set.tone, 'gentle');
  assert.equal(set.toneLabel, '温柔');
  assert.equal(set.speed, 0.9);
  assert.ok(set.text.includes('已切换') && set.text.includes('温柔'));
  // 之后 tts_speak 不传 tone/speed → 自动用 温柔 + 0.9；语气自带 rateMul 0.94 叠加 → 0.846
  const r1 = await speak.execute({ text: '晚安，早点休息' });
  assert.equal(r1.tone, 'gentle');
  assert.equal(r1.toneLabel, '温柔');
  assert.ok(Math.abs(r1.speed - 0.846) < 0.002, `语速应为 0.9×0.94=0.846，实际 ${r1.speed}`);
  assert.equal(recorded.openai.body.instructions, '用温柔亲切、轻声细语的语气说');
  assert.ok(Math.abs(recorded.openai.body.speed - 0.85) < 0.01, 'OpenAI speed 应为叠加后的 0.85');
  assert.ok(r1.note.includes('语气「温柔」'), r1.note);
  assert.equal(readFileSync(r1.path).toString(), 'ID3-openai-mp3');
  // 单次覆盖：tts_speak 传 tone=开心, speed=1 → 不影响 tts_tone 的全局风格
  const r2 = await speak.execute({ text: '太好啦', tone: '开心', speed: 1 });
  assert.equal(r2.tone, 'happy');
  assert.ok(Math.abs(r2.speed - 1.06) < 0.002, '开心 rateMul 1.06 → 1.06');
  assert.equal(recorded.openai.body.instructions, '用开心愉悦、轻快上扬的语气说');
  const after = await toneTool.execute({});
  assert.equal(after.tone, 'gentle');
  assert.equal(after.speed, 0.9);
  // neutral 单次覆盖：全局是温柔时这一条强制中性（不带 instructions、语速不加成）
  const r3 = await speak.execute({ text: '普通地说', tone: 'neutral', speed: 1 });
  assert.equal(r3.tone, 'neutral');
  assert.equal(r3.speed, 1);
  assert.equal('instructions' in recorded.openai.body, false);
  // 只改语速不改语气
  const sp = await toneTool.execute({ speed: 1.2 });
  assert.equal(sp.tone, 'gentle');
  assert.equal(sp.speed, 1.2);
  assert.ok(sp.text.includes('1.13'), `含语气倾向后的实际语速约 1.13x：${sp.text}`);
  // 重置
  const rs = await toneTool.execute({ reset: true });
  assert.equal(rs.tone, 'neutral');
  assert.equal(rs.speed, 1);
  assert.ok(rs.text.includes('已切换'));
  const r4 = await speak.execute({ text: '恢复正常' });
  assert.equal(r4.tone, 'neutral');
  assert.equal(r4.speed, 1);
  assert.equal('instructions' in recorded.openai.body, false);
  // 未知语气 / 越界语速：可读报错
  await assert.rejects(() => toneTool.execute({ tone: '阴阳怪气xyz' }), /未知的语气/);
  await assert.rejects(() => toneTool.execute({ speed: 5 }), /超出范围/);
  await assert.rejects(() => speak.execute({ text: 'hi', tone: 'nope-tone' }), /未知的语气/);
});

await test('各引擎语气落地：豆包 instructions/pitch/volume、MiMo 指令、百炼 instruction、OpenAI 兼容回退', async () => {
  const mod = await import('./lib/extras/tts/index.js');
  const { buildDoubaoBody, buildMimoBody, buildBailianRequest, buildOpenaiRequest } = await import('./lib/extras/tts/providers.js');
  const dir = join(tmp, 'tts-tone-engines');
  const { ctx, tools } = mockCtx();
  mod.apply(ctx, {
    outDir: dir,
    doubaoKey: 'doubao-key', doubaoBaseUrl: `http://127.0.0.1:${port}/doubao`,
    mimoKey: 'mimo-key', mimoBaseUrl: `http://127.0.0.1:${port}/mimo/v1/chat/completions`,
    bailianKey: 'bailian-key', bailianBaseUrl: `http://127.0.0.1:${port}/bailian`,
    openaiUrl: `http://127.0.0.1:${port}/openai-strict/v1`,
  });
  const speak = tools.get('tts_speak');
  // 豆包：voice_settings 带 instructions 数组 + pitch(半音) + volume + speed
  const d = await speak.execute({ text: '我太开心啦', provider: 'doubao', voice: 'multi_female_vv_v3_uranus_bigtts', tone: 'excited', speed: 1 });
  assert.equal(d.tone, 'excited');
  assert.ok(Math.abs(d.speed - 1.12) < 0.002);
  assert.deepEqual(recorded.doubao.body.voice_settings, { speed: 1.12, instructions: ['用激动兴奋、充满热情的语气说'], pitch: 4, volume: 1.15 });
  assert.ok(d.note.includes('语气「激动」') && d.note.includes('豆包'));
  // 豆包 buildDoubaoBody 纯函数：neutral 不带语气字段；sad → pitch -3 / volume 0.88
  assert.equal(buildDoubaoBody({ text: 'hi', speed: 1, tone: 'neutral' }, { doubao: {} }).voice_settings, undefined);
  assert.deepEqual(buildDoubaoBody({ text: 'hi', speed: 1, tone: 'sad' }, { doubao: {} }).voice_settings, { instructions: ['用悲伤难过、低沉缓慢的语气说'], pitch: -3, volume: 0.88 });
  // MiMo：语气写进自然语言指令（system/user 指令），不带任何新字段
  const m = await speak.execute({ text: '悄悄告诉你', provider: 'mimo', tone: 'whisper', speed: 1 });
  const mimoInstr = recorded.mimo.body.messages[0].content;
  assert.ok(mimoInstr.includes('语气要求：用低声耳语、悄悄说话的语气说'), mimoInstr);
  assert.deepEqual(recorded.mimo.body.audio, { format: 'mp3', voice: 'mimo_default' });
  assert.ok(m.note.includes('语气「耳语」') && m.note.includes('MiMo'));
  assert.ok(buildMimoBody({ text: 'hi', voice: '冰糖', speed: 1 }, { mimo: { model: 'mimo-v2.5-tts' } }).messages[0].content.includes('口语化'));
  // 百炼：qwen3-tts-flash 不支持语气指令 → 请求体不变，note 如实说明；instruct 模型传 input.instructions
  const b1 = await speak.execute({ text: '百炼默认模型', provider: 'bailian', voice: 'Cherry', tone: 'happy', speed: 1 });
  assert.deepEqual(recorded.bailian.body.input, { text: '百炼默认模型', voice: 'Cherry', language_type: 'Auto' });
  assert.ok(b1.note.includes('未原生生效') && b1.note.includes('qwen3-tts-flash'), b1.note);
  const bInstr = buildBailianRequest({ model: 'qwen3-tts-instruct-flash' }, { text: 'hi', voice: 'Cherry', tone: 'happy' });
  assert.equal(bInstr.body.input.instructions, '用开心愉悦、轻快上扬的语气说');
  const bAudio = buildBailianRequest({ model: 'qwen-audio-3.1-tts-flash' }, { text: 'hi', voice: 'longanhuan_v3.1', tone: 'gentle' });
  assert.equal(bAudio.body.input.instruction, '用温柔亲切、轻声细语的语气说');
  // OpenAI 兼容：模型支持 instructions 时直接传
  const oaReq = buildOpenaiRequest({ text: 'hi', voice: 'alloy', speed: 1, tone: 'angry' }, { model: 'gpt-4o-mini-tts' });
  assert.equal(oaReq.instructions, '用生气愤怒、语气严厉的口气说');
  // OpenAI 兼容：接口不认 instructions（400）→ 自动去掉重试成功，note 如实说明
  const o = await speak.execute({ text: 'hello strict', provider: 'openai', voice: 'nova', tone: 'sad', speed: 1 });
  assert.ok(Math.abs(o.speed - 0.86) < 0.002, '悲伤 rateMul 0.86');
  assert.equal(o.format, 'mp3');
  assert.equal(readFileSync(o.path).toString(), 'ID3-openai-strict-mp3');
  assert.equal('instructions' in recorded.openaiStrict.body, false, '重试请求不应再带 instructions');
  assert.ok(Math.abs(recorded.openaiStrict.body.speed - 0.86) < 0.01);
  assert.ok(o.note.includes('未生效') && o.note.includes('HTTP 400') && o.note.includes('悲伤'), o.note);
  // 接线检查：config-routes 白名单含 tone、client.js 默认语气下拉
  const cr = readFileSync(new URL('./lib/runtime/config-routes.js', import.meta.url), 'utf8');
  assert.ok(cr.includes('tone: \'string\''), 'config-routes 白名单缺少 tts.tone');
  const cl = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  for (const s of ['TTS_TONES', '默认语气（情绪）', 'tts-tone', 'tts_tone']) assert.ok(cl.includes(s), `client.js 缺少 ${s}`);
});

// ── 13. 权限隔离（v0.12.0：三级预设 / 工具守卫 / 命令拦截 / 配置校验）──
console.log('[13] 权限隔离（三级预设 / 工具守卫 / 命令拦截 / 配置校验）');
await test('权限目录与三级预设：普通 ⊂ 信任 ⊂ 管理员（管理员=全部），工具/命令映射完整', async () => {
  const mod = await import('./lib/security/permissions.js');
  assert.deepEqual(mod.TIER_IDS, ['normal', 'trusted', 'admin']);
  assert.equal(mod.PERMISSION_TIERS.length, 3);
  assert.deepEqual(mod.PERMISSION_TIERS.map(t => t.label), ['访客', '白名单', '管理员']);
  const ids = mod.PERMISSIONS.map(p => p.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(mod.PERMISSION_IDS.length, 22);
  for (const p of mod.PERMISSIONS) assert.ok((p.tools?.length ?? 0) + (p.commands?.length ?? 0) > 0, `权限点 ${p.id} 未绑定任何工具/命令`);
  const D = mod.DEFAULT_TIER_PERMISSIONS;
  for (const id of D.normal) assert.ok(D.trusted.includes(id), `信任应继承普通权限 ${id}`);
  for (const id of D.trusted) assert.ok(D.admin.includes(id), `管理员应继承信任权限 ${id}`);
  for (const id of ids) assert.ok(D.admin.includes(id), `管理员默认应有 ${id}`);
  assert.ok(D.normal.includes('search') && D.normal.includes('send_file') && D.normal.includes('cmd_stop'));
  assert.ok(!D.normal.includes('imagegen') && !D.normal.includes('video') && !D.normal.includes('cmd_model'));
  assert.ok(D.trusted.includes('imagegen') && D.trusted.includes('video') && D.trusted.includes('cmd_session'));
  assert.ok(!D.trusted.includes('cmd_preset') && !D.trusted.includes('sticker_manage'));
  assert.ok(D.admin.includes('cmd_preset') && D.admin.includes('sticker_manage') && D.admin.includes('cmd_model'));
  // 工具映射：精确 + 多机器人后缀前缀；未收录工具不受插件权限隔离管
  assert.equal(mod.permissionForTool('bing_search').id, 'search');
  assert.equal(mod.permissionForTool('qqbot_send_file').id, 'send_file');
  assert.equal(mod.permissionForTool('qqbot_send_file_12345').id, 'send_file');
  assert.equal(mod.permissionForTool('make_video').id, 'video');
  assert.equal(mod.permissionForTool('tts_tone').id, 'tts');
  assert.equal(mod.permissionForTool('some_host_tool'), undefined);
  // 命令映射（主名 + 别名，带不带 / 都认）
  assert.equal(mod.permissionForCommand('model').id, 'cmd_model');
  assert.equal(mod.permissionForCommand('/preset').id, 'cmd_preset');
  assert.equal(mod.permissionForCommand('reset').id, 'cmd_session');
  assert.equal(mod.permissionForCommand('clear').id, 'cmd_session');
  assert.equal(mod.permissionForCommand('stop').id, 'cmd_stop');
  assert.equal(mod.permissionForCommand('bot-help'), undefined);
});

await test('PermissionService：等级判定（管理员/owner/信任/默认）与开关、拒绝文案、输入归一化', async () => {
  const mod = await import('./lib/security/permissions.js');
  const config = { permissions: { enabled: true, tiers: { normal: ['search'], trusted: ['search', 'imagegen'], admin: ['search', 'imagegen', 'cmd_preset'] }, trustedUsers: ['u-trust'], adminUsers: ['u-admin'] } };
  const svc = new mod.PermissionService({ getPermissions: () => config.permissions, getOwnerIds: () => ['u-owner'] });
  assert.equal(svc.tierOf('u-admin'), 'admin');
  assert.equal(svc.tierOf('u-owner'), 'admin');
  assert.equal(svc.tierOf('u-trust'), 'trusted');
  assert.equal(svc.tierOf('u-random'), 'normal');
  assert.equal(svc.tierOf(''), undefined);
  assert.equal(svc.checkTool('bing_search', 'u-random'), null);
  const denied = svc.checkTool('image_gen', 'u-random');
  assert.ok(denied && denied.denied === true, '普通用户不应能用 image_gen');
  assert.ok(denied.message.includes('权限不足') && denied.message.includes('访客') && denied.message.includes('白名单'), denied.message);
  assert.equal(svc.checkTool('image_gen', 'u-trust'), null);
  assert.equal(svc.checkTool('make_video', 'u-random').denied, true, '未开放的 video 权限应拒绝');
  // 非 QQ 来源（无 senderId）放行
  assert.equal(svc.checkTool('image_gen', undefined), null);
  assert.equal(svc.checkTool('image_gen', ''), null);
  // 命令校验
  const c = svc.checkCommand('preset', 'u-random');
  assert.ok(c && c.message.includes('权限不足') && c.message.includes('/preset'), c?.message);
  assert.equal(svc.checkCommand('reset', 'u-random') !== null, true);
  assert.equal(svc.checkCommand('bot-help', 'u-random'), null);
  // 关闭开关 → 全部放行
  config.permissions.enabled = false;
  assert.equal(svc.checkTool('image_gen', 'u-random'), null);
  assert.equal(svc.checkCommand('preset', 'u-random'), null);
  // 配置异常（非对象 / 未知 id / 重复 / 空行 / 旧版 defaultTier 残留）→ 归一化回落默认，且不再产出 defaultTier
  const n = mod.normalizePermissions({ enabled: 'x', defaultTier: 'root', tiers: { normal: ['search', 'unknown', 'search'], trusted: 'oops' }, trustedUsers: [' a ', 'a', '', 5], adminUsers: ['b'] });
  assert.equal(n.enabled, true);
  assert.ok(!('defaultTier' in n), 'defaultTier 应已彻底移除');
  assert.deepEqual(n.tiers.normal, ['search']);
  assert.equal(n.tiers.trusted.length, mod.DEFAULT_TIER_PERMISSIONS.trusted.length);
  assert.equal(n.tiers.admin.length, mod.PERMISSION_IDS.length);
  // 即便旧配置里写着 defaultTier: admin，名单外用户也固定按「普通」处理
  const legacySvc = new mod.PermissionService({ getPermissions: () => ({ enabled: true, defaultTier: 'admin', tiers: { normal: ['search'], trusted: ['search', 'imagegen'], admin: ['search', 'imagegen', 'cmd_preset'] }, trustedUsers: [], adminUsers: [] }) });
  assert.equal(legacySvc.tierOf('u-random'), 'normal');
  assert.equal(legacySvc.checkTool('image_gen', 'u-random').denied, true);
  assert.deepEqual(n.trustedUsers, ['a']);
  assert.deepEqual(n.adminUsers, ['b']);
  assert.equal(mod.normalizePermissions(undefined).enabled, true);
});

await test('工具守卫：createPermissionCtx 包装 ctx.get("tools").register 与 inject，按回合 senderId 判定', async () => {
  const { PermissionService } = await import('./lib/security/permissions.js');
  const { createToolGuard, createPermissionCtx, makeSenderResolver } = await import('./lib/security/tool-guard.js');
  const config = { permissions: { enabled: true, tiers: { normal: ['search'], trusted: ['search', 'imagegen'], admin: ['search', 'imagegen', 'cmd_preset'] }, trustedUsers: ['u-trust'], adminUsers: [] } };
  const perms = new PermissionService({ getPermissions: () => config.permissions });
  const records = new Map();
  const manager = { findByAgent: (agent) => records.get(agent) };
  const guard = createToolGuard(perms, makeSenderResolver(manager));
  // 模拟 Cordis ctx：get('tools') 拿真实 registry；inject 立即以 scopedCtx 回调
  const registered = new Map();
  const rawTools = { register(def) { registered.set(def.name, def); } };
  const rawScoped = { get: (name) => name === 'tools' ? rawTools : undefined, logger: console };
  const rawCtx = { get: rawScoped.get, inject: (_deps, cb) => cb(rawScoped), logger: console };
  const ctx = createPermissionCtx(rawCtx, guard);
  let received = 0;
  ctx.inject(['tools'], (scoped) => {
    const reg = scoped.get('tools');
    reg.register({ name: 'bing_search', description: '', parameters: {}, execute: async (args) => `ok:${args?.q ?? ''}` });
    reg.register({ name: 'image_gen', description: '', parameters: {}, output: { render: () => [] }, execute: async () => 'generated' });
    reg.register({ name: 'host_tool_not_in_catalog', description: '', parameters: {}, execute: async () => 'host' });
    received += 1;
  });
  assert.equal(received, 1);
  const allowedDef = registered.get('bing_search');
  const deniedDef = registered.get('image_gen');
  const hostDef = registered.get('host_tool_not_in_catalog');
  assert.equal(allowedDef.__permissionGuarded, true);
  assert.equal(typeof deniedDef.output?.render, 'function', '原定义其余字段应保留');
  const normalAgent = {};
  records.set(normalAgent, { turnMeta: { senderId: 'u-random', scope: 'group', peerId: 'g1' } });
  assert.equal(await allowedDef.execute({ q: 'hi' }, { agent: normalAgent }), 'ok:hi');
  await assert.rejects(() => deniedDef.execute({}, { agent: normalAgent }), /权限不足/);
  const trustedAgent = {};
  records.set(trustedAgent, { turnMeta: { senderId: 'u-trust', scope: 'c2c', peerId: 'u-trust' } });
  assert.equal(await deniedDef.execute({}, { agent: trustedAgent }), 'generated');
  // 桌面续聊 / 主动推送：没有 turnMeta → 放行
  const desktopAgent = {};
  records.set(desktopAgent, {});
  assert.equal(await deniedDef.execute({}, { agent: desktopAgent }), 'generated');
  assert.equal(await deniedDef.execute({}, {}), 'generated');
  // 未被目录收录的工具不受管
  assert.equal(await hostDef.execute({}, { agent: normalAgent }), 'host');
  // 关闭隔离开关 → 普通用户也放行
  config.permissions.enabled = false;
  assert.equal(await deniedDef.execute({}, { agent: normalAgent }), 'generated');
});

await test('斜杠命令按等级拦截（/model、/preset），普通用户仍可用 /stop，管理员可切模型', async () => {
  const { PermissionService } = await import('./lib/security/permissions.js');
  const { buildCommandList } = await import('./lib/commands/index.js');
  const config = { permissions: { enabled: true, tiers: { normal: ['search', 'cmd_stop'], trusted: ['search', 'cmd_stop', 'cmd_model'], admin: ['search', 'cmd_stop', 'cmd_model', 'cmd_preset'] }, trustedUsers: ['u-trust'], adminUsers: ['u-admin'] } };
  const perms = new PermissionService({ getPermissions: () => config.permissions, getOwnerIds: () => [] });
  const manager = { accountAccess: { commandAccessError: () => undefined }, permissions: perms, getSessionRecord: () => undefined };
  const commands = buildCommandList({ manager, config, logger: console });
  const find = (name) => commands.find((c) => (Array.isArray(c.name) ? c.name : [c.name]).includes(name));
  const cmdCtx = (senderId) => ({ message: { kind: 'group', groupOpenid: 'g1', senderId, content: '/model x' }, command: { raw: 'deepseek-official/deepseek-v4' } });
  const modelDenied = await find('model').handler(cmdCtx('u-random'));
  assert.ok(typeof modelDenied === 'string' && modelDenied.includes('权限不足') && modelDenied.includes('/model'), String(modelDenied));
  const modelAlias = await find('preset').handler(cmdCtx('u-random'));
  assert.ok(typeof modelAlias === 'string' && modelAlias.includes('权限不足') && modelAlias.includes('/preset'), String(modelAlias));
  // 普通用户的 /stop 仍可用（无进行中生成）
  assert.equal(await find('stop').handler(cmdCtx('u-random')), '当前没有进行中的生成');
  // 管理员可用 /model（无参数分支 → 输出模型配置卡片）
  manager.getEffectiveModel = () => undefined;
  manager.listAvailableModels = async () => [];
  const sent = [];
  const adminCtx = { message: { kind: 'c2c', senderId: 'u-admin' }, command: { raw: '' }, replyTarget: { scope: 'c2c', targetId: 'u-admin' }, bot: { sendMarkdown: async (_t, text) => { sent.push(text); } } };
  assert.deepEqual(await find('model').handler(adminCtx), { kind: 'noop' });
  assert.ok(sent.join('\n').includes('模型配置'));
  // 关闭隔离 → 普通用户也能用 /model
  config.permissions.enabled = false;
  const sent2 = [];
  const normalCtx = { ...adminCtx, message: { kind: 'c2c', senderId: 'u-random' }, bot: { sendMarkdown: async (_t, text) => { sent2.push(text); } } };
  assert.deepEqual(await find('model').handler(normalCtx), { kind: 'noop' });
  assert.ok(sent2.join('\n').includes('模型配置'));
});

await test('config.set 权限子 Schema：合法写入归一化名单；非法等级/未知权限/超长名单/多余字段拒绝', async () => {
  const { validateAndCleanPermissionsPatch: permissionsSchema } = await import('./lib/security/permissions.js');
  const valid = permissionsSchema({
    enabled: true,
    tiers: { normal: ['search', 'search'], trusted: ['search', 'imagegen'], admin: ['cmd_preset'] },
    trustedUsers: [' 123abc ', '123abc', '456def', ''], adminUsers: [],
  });
  assert.deepEqual(valid, {
    enabled: true,
    tiers: { normal: ['search'], trusted: ['search', 'imagegen'], admin: ['cmd_preset'] },
    trustedUsers: ['123abc', '456def'], adminUsers: [],
  });
  // 「默认等级」已彻底删除：提交 defaultTier 一律拒绝
  assert.throws(() => permissionsSchema({ defaultTier: 'trusted' }), /不支持修改字段: defaultTier/);
  assert.throws(() => permissionsSchema({ defaultTier: 'root' }), /不支持修改字段: defaultTier/);
  assert.throws(() => permissionsSchema({ tiers: { normal: [], trusted: [] } }), /admin/);
  assert.throws(() => permissionsSchema({ tiers: { normal: ['hack'], trusted: [], admin: [] } }), /未知权限/);
  assert.throws(() => permissionsSchema({ tiers: { normal: [], trusted: [], admin: [], root: [] } }), /不支持的等级/);
  assert.throws(() => permissionsSchema({ trustedUsers: 'abc' }), /必须是字符串数组/);
  assert.throws(() => permissionsSchema({ adminUsers: ['x'.repeat(200)] }), /过长/);
  assert.throws(() => permissionsSchema({ adminUsers: ['a\nb'] }), /控制字符/);
  assert.throws(() => permissionsSchema({ foo: 1 }), /不支持修改字段/);
  // 接线检查：config-routes 白名单、备份、Schema 默认值、client.js 设置页
  const cr = readFileSync(new URL('./lib/runtime/config-routes.js', import.meta.url), 'utf8');
  assert.ok(cr.includes("'permissions',") && cr.includes('permissions: (v) => permissionsSchema(v)'), 'config-routes 未接入 permissions');
  const { pickBackupConfig } = await import('./lib/gateway/backup.js');
  const picked = pickBackupConfig({ appId: 'x', appSecret: 's', permissions: { enabled: true, defaultTier: 'trusted', tiers: { normal: ['search'], trusted: [], admin: [] }, trustedUsers: [] } });
  assert.ok(picked.permissions && picked.permissions.tiers.normal[0] === 'search', '备份未包含 permissions');
  assert.ok(!('defaultTier' in picked.permissions), '备份不应带出已删除的 defaultTier');
  assert.ok(!('appSecret' in picked));
  const cfgSrc = readFileSync(new URL('./lib/config.js', import.meta.url), 'utf8');
  for (const s of ['PermissionsSchema', 'permissions: PermissionsSchema', 'DEFAULT_PERMISSION_CONFIG']) assert.ok(cfgSrc.includes(s), `config.js 缺少 ${s}`);
  assert.ok(!cfgSrc.includes('defaultTier'), 'config.js 应已彻底移除 defaultTier');
  assert.ok(cr.includes('validateAndCleanPermissionsPatch'), 'config-routes 未调用权限校验');
  const cl = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  assert.ok(!cl.includes('defaultTier'), 'client.js 应已彻底移除 defaultTier');
  assert.ok(!cl.includes('perm-default'), '设置页不应再有默认等级选项');
  const permSrc = readFileSync(new URL('./lib/security/permissions.js', import.meta.url), 'utf8');
  assert.ok(!/defaultTier\s*:/.test(permSrc.replace(/\/\/.*$/gm, '')), 'permissions.js 不应再定义 defaultTier 字段');
  for (const s of ['"权限与安全"', 'PERMISSION_CATALOG', 'DEFAULT_PERMISSION_TIERS', 'OpenIdListField', '恢复默认预设', '启用权限隔离', 'imqb-perm-table', '"permissions"']) {
    assert.ok(cl.includes(s), `client.js 缺少 ${s}`);
  }
  assert.ok(!cl.includes('theme("security", "访问控制与安全"'), '旧标题应已改为「安全与权限」');
  const cat = await import('./lib/security/permissions.js');
  for (const p of cat.PERMISSIONS) assert.ok(cl.includes(`id: "${p.id}"`), `client.js 权限目录缺少 ${p.id}`);
  for (const tier of cat.TIER_IDS) assert.ok(cl.includes(`"${tier}"`), `client.js 缺少等级 ${tier}`);
});

await test('机器人权限档位（v0.12.1）：聊天/工作/开发者/自定义 预设、mode 归一化与设置页胶囊', async () => {
  const mod = await import('./lib/security/permissions.js');
  assert.deepEqual(mod.MODE_IDS, ['chat', 'work', 'developer', 'custom']);
  assert.deepEqual(mod.PERMISSION_MODES.map(m => m.label), ['聊天', '工作', '开发者', '自定义']);
  assert.deepEqual(mod.PERMISSION_MODES.map(m => m.color), ['green', 'blue', 'orange', 'gray']);
  const P = mod.PERMISSION_PRESETS;
  assert.deepEqual(P.work, mod.DEFAULT_TIER_PERMISSIONS, '工作档应与默认三级预设一致');
  // 聊天 ⊆ 工作 ⊆ 开发者（逐等级）
  for (const tier of mod.TIER_IDS) {
    for (const id of P.chat[tier]) assert.ok(P.work[tier].includes(id), `聊天档 ${tier} 的 ${id} 应包含在工作档`);
    for (const id of P.work[tier]) assert.ok(P.developer[tier].includes(id), `工作档 ${tier} 的 ${id} 应包含在开发者档`);
    for (const id of ['imagegen', 'video', 'paper', 'cmd_model', 'cmd_preset'])
      assert.ok(!P.chat[tier].includes(id), `聊天档 ${tier} 不应包含 ${id}`);
    if (tier !== 'admin')
      assert.ok(!P.chat[tier].includes('sticker_manage'), `聊天档 ${tier} 不应包含 sticker_manage`);
    assert.equal(P.developer[tier].length, mod.PERMISSION_IDS.length, `开发者档 ${tier} 应全开`);
  }
  assert.ok(P.chat.admin.includes('sticker_manage') && P.chat.admin.includes('cmd_session'));
  // mode 归一化：缺省/非法值时按三档矩阵反推
  assert.equal(mod.normalizePermissions({ tiers: { normal: [], trusted: [], admin: [] } }).mode, 'custom');
  assert.equal(mod.normalizePermissions({ tiers: P.chat }).mode, 'chat');
  assert.equal(mod.normalizePermissions({ tiers: P.developer }).mode, 'developer');
  assert.equal(mod.normalizePermissions({ mode: 'root', tiers: P.work }).mode, 'work');
  assert.equal(mod.DEFAULT_PERMISSION_CONFIG.mode, 'work');
  assert.equal(mod.validateAndCleanPermissionsPatch({ mode: 'chat' }).mode, 'chat');
  assert.equal(mod.validateAndCleanPermissionsPatch({ mode: 'custom' }).mode, 'custom');
  assert.throws(() => mod.validateAndCleanPermissionsPatch({ mode: 'root' }), /permissions\.mode/);
  // 聊天档下普通用户用 /model 被拒
  const chatPerms = { enabled: true, mode: 'chat', tiers: P.chat, trustedUsers: [], adminUsers: [] };
  const svc = new mod.PermissionService({ getPermissions: () => chatPerms });
  assert.equal(svc.checkCommand('model', 'u-random').denied, true);
  assert.equal(svc.checkTool('bing_search', 'u-random'), null);
  // 接线：config.js Schema、backup.js 备份、client.js 胶囊首行
  const cfgSrc = readFileSync(new URL('./lib/config.js', import.meta.url), 'utf8');
  assert.ok(cfgSrc.includes("mode: Schema.union(['chat', 'work', 'developer', 'custom'])"), 'config.js PermissionsSchema 缺少 mode');
  const bkSrc = readFileSync(new URL('./lib/gateway/backup.js', import.meta.url), 'utf8');
  assert.ok(bkSrc.includes('MODE_IDS') && bkSrc.includes('${label}.mode'), 'backup.js 未校验 permissions.mode');
  const { pickBackupConfig } = await import('./lib/gateway/backup.js');
  const picked = pickBackupConfig({ permissions: { enabled: true, mode: 'chat', tiers: P.chat, trustedUsers: [], adminUsers: [] } });
  assert.equal(picked.permissions.mode, 'chat', '备份应保留 permissions.mode');
  const cl = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  for (const s of ['"机器人权限"', 'PERMISSION_MODES', 'PERMISSION_PRESETS', 'imqb-perm-capsule', 'imqb-perm-mode-btn', 'data-color', '"聊天"', '"工作"', '"开发者"', '"自定义"', '"green"', '"blue"', '"orange"', '"gray"']) {
    assert.ok(cl.includes(s), `client.js 缺少 ${s}`);
  }
  assert.ok(cl.indexOf('const permissionModeRow') < cl.indexOf('const securityTheme') && cl.indexOf('permissionModeRow,') > cl.indexOf('const securityTheme'), '胶囊应渲染在「安全与权限」主题第一行');
  assert.ok(cl.includes('mode: "custom"'), '手动勾选应自动切到自定义');
});

await test('多机器人独立配置（v0.12.2）：每台机器人独立保存整套设置（含 extras 与权限）', async () => {
  const cr = readFileSync(new URL('./lib/runtime/config-routes.js', import.meta.url), 'utf8');
  assert.ok(cr.includes('export const EDITABLE_CONFIG_KEYS'), 'config-routes 未导出 EDITABLE_CONFIG_KEYS');
  assert.ok(cr.includes('export function validateEditableConfigPatch'), 'config-routes 未导出 validateEditableConfigPatch');
  for (const key of ["requireMention", "'streaming'", 'access', 'permissions', 'extras', 'vision', 'sendFile', 'cwd'])
    assert.ok(cr.includes(key), `config-routes 白名单缺少 ${key}`);
  const bm = readFileSync(new URL('./lib/gateway/bot-manager.js', import.meta.url), 'utf8');
  assert.ok(bm.includes('validateEditableConfigPatch'), 'bots.configSet 未复用配置校验');
  assert.ok(bm.includes('EDITABLE_CONFIG_KEYS as ROUTE_EDITABLE_KEYS'), '额外机器人白名单未与设置页白名单对齐（extras 会被丢弃）');
  assert.ok(bm.includes('function editableSnapshot'), '缺少每机器人独立快照函数');
  assert.ok(bm.includes('function mergeInto'), '缺少嵌套合并函数');
  assert.ok(!bm.includes('runtime.isPrimary ? runtime.config : runtime.configPatch'), '额外机器人导出配置应使用自己的完整生效配置');
  assert.ok(bm.includes('configPatch: cloneValue(runtime.configPatch)'), '注册表保存应深拷贝，避免共享引用');
  const cl = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  assert.ok(cl.includes('各自独立保存'), '设置页缺少按机器人独立保存的提示');
});

await test('版本握手与旧宿主提示（v0.12.3）：宿主上报 pluginVersion，设置页检测不一致并提示重启', async () => {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  const ver = await import('./lib/shared/plugin-version.js');
  assert.equal(ver.PLUGIN_VERSION, pkg.version, 'plugin-version.js 与 package.json 版本应一致');
  const cr = readFileSync(new URL('./lib/runtime/config-routes.js', import.meta.url), 'utf8');
  assert.ok(cr.includes("from \"../shared/plugin-version.js\""), 'config-routes 应导入 PLUGIN_VERSION');
  assert.ok(cr.includes('pluginVersion: PLUGIN_VERSION'), 'config.get 应返回 pluginVersion');
  const bm = readFileSync(new URL('./lib/gateway/bot-manager.js', import.meta.url), 'utf8');
  assert.ok(bm.includes('pluginVersion: PLUGIN_VERSION'), 'bots.configGet 应返回 pluginVersion');
  const cl = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  assert.ok(cl.includes(`const PLUGIN_VERSION = "${pkg.version}"`), 'client.js 的 PLUGIN_VERSION 应与 package.json 一致');
  assert.ok(cl.includes('result?.pluginVersion'), '设置页应从 config.get / bots.configGet 读取宿主版本');
  assert.ok(cl.includes('设置页与宿主插件版本不一致'), '设置页缺少版本不一致提示');
  assert.ok(cl.includes('彻底退出 DeepSeek Harness'), '设置页缺少彻底退出重启指引');
  assert.ok(cl.includes('宿主仍在运行旧版插件，还没有「语音合成」接口'), '查询音色缺少 404 旧宿主专用提示');
  assert.ok(cl.includes('插件正在重载，请稍等几秒后再点「查询音色」'), '查询音色缺少重载中提示');
  assert.ok(!cl.includes('const message = code === RPC_ERROR_CODES.routeMissing') === false, 'loadVoices 应按错误码区分文案');
  assert.ok(!cl.includes('const PLUGIN_VERSION = "0.7.8"'), 'client.js 版本常量不应停留在旧值 0.7.8');
});

await test('权限胶囊圆角与移除默认等级行（v0.12.4）', async () => {
  const cl = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  assert.ok(cl.includes('.imqb-perm-capsule { display: inline-flex; align-items: center; gap: 2px; padding: 3px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md, 10px);'), '胶囊外框应改用 --dsw-radius-md 圆角');
  assert.ok(cl.includes('margin: 0; padding: 5px 14px; border: 0; border-radius: var(--dsw-radius-sm, 6px);'), '胶囊按钮应改用 --dsw-radius-sm 圆角');
  assert.ok(!cl.includes('key: "perm-default"'), '「默认等级」选项行应已删除');
  assert.ok(cl.includes('const permissionMatrix'), '权限矩阵应保留');
});

await test('逐条回复 / 引用 + @（v0.14.0）：最近消息登记、qqbot_reply 目标解析、正文防重复、设置与接线', async () => {
  const { MessageRegistry, ReplyLedger, normalizeReplyText } = await import('./lib/transport/message-registry.js');
  const { planReply } = await import('./lib/media/reply-tool.js');
  const reg = new MessageRegistry({ now: () => 1_000_000 });
  reg.record('group', 'G1', { messageId: 'msg-aaa-111', senderId: 'openid-zhang', senderName: '张三', text: '今晚吃啥', at: 999_000 });
  reg.record('group', 'G1', { messageId: 'msg-bbb-222', senderId: 'openid-li', senderName: '李四', text: '火锅吧', at: 999_500 });
  reg.record('group', 'G1', { messageId: 'msg-ccc-333', senderId: 'openid-wang', senderName: '王五', text: '附议火锅', at: 999_900 });
  // 重复登记同一条消息只留一份
  reg.record('group', 'G1', { messageId: 'msg-bbb-222', senderId: 'openid-li', senderName: '李四', text: '火锅吧', at: 999_600 });
  assert.equal(reg.list('group', 'G1').length, 3);
  assert.equal(reg.latest('group', 'G1').senderName, '李四', '重复登记同一条消息会刷新为最近');
  assert.equal(reg.findBySender('group', 'G1', '张三').messageId, 'msg-aaa-111');
  assert.equal(reg.findBySender('group', 'G1', 'openid-li').senderName, '李四');
  assert.equal(reg.findBySender('group', 'G1', '李').messageId, 'msg-bbb-222', '昵称前缀/包含应可定位');
  assert.equal(reg.findByMessageId('group', 'G1', 'msg-ccc').senderName, '王五', '消息 ID 前缀应可定位');
  assert.equal(reg.findBySender('group', 'G1', '不存在'), undefined);
  assert.deepEqual(reg.senders('group', 'G1').map(s => s.senderName), ['李四', '王五', '张三']);
  // 群历史批量登记（未 @ 机器人的群聊也可被引用）
  reg.recordHistory('group', 'G1', [{ messageId: 'msg-his-1', senderId: 'openid-zhao', senderName: '赵六', content: '我先撤了', timestamp: 998_000 }]);
  assert.equal(reg.findBySender('group', 'G1', '赵六').messageId, 'msg-his-1');

  const baseTarget = { scope: 'group', targetId: 'G1', msgId: 'msg-ccc-333' };
  const cfg = { reply: { quote: true, mention: true } };
  // 1) 指定 to=张三：@张三 + 引用张三那条消息，而不是当前触发消息
  const p1 = planReply({ baseTarget, args: { to: '张三', text: '吃烧烤吧' }, config: cfg, registry: reg });
  assert.equal(p1.entry.messageId, 'msg-aaa-111');
  assert.equal(p1.mentionOpenId, 'openid-zhang');
  assert.equal(p1.quoteMessageId, 'msg-aaa-111');
  assert.equal(p1.to, '张三');
  assert.equal(p1.target.msgId, 'msg-ccc-333', '被动锚点仍是当前触发消息');
  // 2) 指定 message_id 前缀：精确引用那条历史消息
  const p2 = planReply({ baseTarget, args: { message_id: 'msg-bbb', text: '那就火锅' }, config: cfg, registry: reg });
  assert.equal(p2.mentionOpenId, 'openid-li');
  assert.equal(p2.quoteMessageId, 'msg-bbb-222');
  // 3) 什么都不传：引用并 @ 当前触发者（王五）
  const p3 = planReply({ baseTarget, args: { text: '都行' }, config: cfg, registry: reg });
  assert.equal(p3.mentionOpenId, 'openid-wang');
  assert.equal(p3.quoteMessageId, 'msg-ccc-333');
  // 4) 单条覆盖关闭 mention/quote
  const p4 = planReply({ baseTarget, args: { text: '纯文本', mention: false, quote: false }, config: cfg, registry: reg });
  assert.equal(p4.mentionOpenId, undefined);
  assert.equal(p4.quoteMessageId, undefined);
  // 5) 配置关闭后默认不 @ / 不引用
  const p5 = planReply({ baseTarget, args: { text: 'hi' }, config: { reply: { quote: false, mention: false } }, registry: reg });
  assert.equal(p5.mentionOpenId, undefined);
  assert.equal(p5.quoteMessageId, undefined);
  // 6) 私聊不 @（只可引用）
  const c2c = planReply({ baseTarget: { scope: 'c2c', targetId: 'U1', msgId: 'msg-aaa-111' }, args: { text: '好' }, config: cfg, registry: reg });
  assert.equal(c2c.mentionOpenId, undefined);
  // 7) 找不到人 / 找不到消息时给出可读错误与候选人
  assert.throws(() => planReply({ baseTarget, args: { to: '路人甲', text: 'x' }, config: cfg, registry: reg }), /没找到「路人甲」.*张三/);
  assert.throws(() => planReply({ baseTarget, args: { message_id: 'nope', text: 'x' }, config: cfg, registry: reg }), /找不到消息 nope/);

  // 正文防重复：工具发过的内容，assistant 正文不再重发
  const ledger = new ReplyLedger();
  ledger.record('sess-1', '吃烧烤吧');
  assert.equal(normalizeReplyText('<@!openid-zhang> 吃烧烤吧'), '吃烧烤吧');
  assert.equal(ledger.isDuplicate('sess-1', '<@!openid-zhang> 吃烧烤吧'), true);
  assert.equal(ledger.isDuplicate('sess-1', '完全不同的话'), false);
  ledger.record('sess-1', '第一条');
  ledger.record('sess-1', '第二条');
  assert.equal(ledger.isDuplicate('sess-1', '第一条\n\n第二条'), true, '正文是多条已发回复拼接时也算重复');
  ledger.clear('sess-1');
  assert.equal(ledger.isDuplicate('sess-1', '吃烧烤吧'), false);

  // 提示词里给模型逐条回复指引
  const tm = await import('./lib/prompt/turn-meta.js');
  const gtext = tm.turnMetaText({ scope: 'group', peerId: 'G1', senderName: '王五', senderId: 'openid-wang', mentioned: true, at: 1000, now: 2000 });
  assert.ok(gtext.includes('qqbot_reply') && gtext.includes('逐条') && gtext.includes('@'), '群聊场景提示缺少 qqbot_reply 逐条回复指引');
  // 接线检查
  const bs = readFileSync(new URL('./lib/gateway/bootstrap.js', import.meta.url), 'utf8');
  for (const s of ['registerReplyTool', 'MessageRegistry', 'ReplyLedger', 'autoReplyDecor', 'qqInputs, messageRegistry'])
    assert.ok(bs.includes(s), `bootstrap.js 缺少接线 ${s}`);
  const rt = readFileSync(new URL('./lib/transport/reply-target.js', import.meta.url), 'utf8');
  assert.ok(rt.includes('message_reference') && rt.includes('ignore_get_message_error') && rt.includes('<@!${mention}>'), 'reply-target 缺少引用/@ 实现');
  assert.ok(rt.includes('去掉 message_reference') || rt.includes('withQuote'), 'reply-target 缺少引用失败兜底重试');
  const ob = readFileSync(new URL('./lib/transport/outbound.js', import.meta.url), 'utf8');
  assert.ok(ob.includes('replyLedger') && ob.includes('isDuplicate'), 'outbound 缺少正文防重复');
  const ib = readFileSync(new URL('./lib/transport/inbound.js', import.meta.url), 'utf8');
  assert.ok(ib.includes('recordHistory') && ib.includes('registry.record'), 'inbound 未登记最近消息');
  const cr = readFileSync(new URL('./lib/runtime/config-routes.js', import.meta.url), 'utf8');
  assert.ok(cr.includes("'reply'") && cr.includes('REPLY_WIRE_KEYS') && cr.includes('reply: replySchema'), 'config-routes 未接入 reply 配置');
  const bk = readFileSync(new URL('./lib/gateway/backup.js', import.meta.url), 'utf8');
  assert.ok(bk.includes("'reply'") && bk.includes('replyConfig'), 'backup.js 未支持 reply 配置');
  const { pickBackupConfig } = await import('./lib/gateway/backup.js');
  assert.deepEqual(pickBackupConfig({ reply: { quote: false, mention: true } }).reply, { quote: false, mention: true });
  const cfgSrc = readFileSync(new URL('./lib/config.js', import.meta.url), 'utf8');
  assert.ok(cfgSrc.includes('qqbot_reply({ to, text })') && cfgSrc.includes('reply: Schema.object('), 'config.js 缺少 reply Schema');
  const cl = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  for (const s of ['"reply"', '引用与 @（逐条回复）', '回复时引用原消息', '群聊回复时 @ 触发者', 'qqbot_reply', '"reply", "reminder", "cmd_stop"', '"reply"'])
    assert.ok(cl.includes(s), `client.js 缺少 ${s}`);
  const perm = await import('./lib/security/permissions.js');
  assert.ok(perm.PERMISSION_IDS.includes('reply'), '权限目录缺少 reply');
  assert.equal(perm.permissionForTool('qqbot_reply').id, 'reply');
  assert.equal(perm.permissionForTool('qqbot_reply_123').id, 'reply');
  assert.ok(perm.DEFAULT_TIER_PERMISSIONS.normal.includes('reply'), '默认普通等级应可用 qqbot_reply');
  assert.equal(perm.PERMISSION_PRESETS.developer.normal.length, perm.PERMISSION_IDS.length);
});

await test('v0.15.0 增强包：分条发送、TTS 回退/自动语音、定时提醒、记忆隔离与管理、表情包批量/导出、运行诊断', async () => {
  // 1) 分条发送 + 拟人节奏
  const { splitReplyParts, splitDelayMs } = await import('./lib/transport/reply-split.js');
  const longText = '今天晚上大家想吃什么呀？我这边有点想吃烧烤，但是外面好像要下雨了。要不我们还是点外卖吧，你们觉得怎么样？记得把想吃的发在群里。';
  const sp = splitReplyParts(longText, 3);
  assert.ok(sp.length >= 2 && sp.length <= 3, `长回复应拆成 2-3 条，实际 ${sp.length}`);
  assert.equal(sp.join(''), longText, '拆条后拼回应等于原文');
  assert.equal(splitReplyParts('```js\nconst a = 1;\n\nconst b = 2;\n```'.repeat(3), 3).length, 1, '含代码块不拆');
  assert.equal(splitReplyParts('好的', 3).length, 1, '短回复不拆');
  assert.equal(splitReplyParts('第一段\n\n第二段\n\n第三段\n\n第四段内容够长够长够长够长够长够长够长够长够长够长够长够长够长够长够长够长够长够长够长够长', 3).length, 3, '超过上限合并尾部');
  assert.ok(splitDelayMs(600) >= 420 && splitDelayMs(600) <= 780);
  assert.equal(splitDelayMs(0), 0);
  const cfgSrc = readFileSync(new URL('./lib/config.js', import.meta.url), 'utf8');
  assert.ok(cfgSrc.includes('splitMax: Schema.number().default(3)') && cfgSrc.includes('splitDelayMs: Schema.number().default(600)'), 'config.js 缺少分条发送配置');
  const bs = readFileSync(new URL('./lib/gateway/bootstrap.js', import.meta.url), 'utf8');
  assert.ok(bs.includes('splitReplyParts') && bs.includes('splitDelayMs') && bs.includes('tryAutoVoice'), 'bootstrap 缺少分条发送 / 自动语音接线');
  const ob = readFileSync(new URL('./lib/transport/outbound.js', import.meta.url), 'utf8');
  assert.ok(ob.includes('tryAutoVoice'), 'outbound 未接入自动语音');

  // 2) TTS：回退默认开 + 自动语音配置
  const tts = await import('./lib/extras/tts/index.js');
  const ttsDefault = tts.resolveSettings({});
  assert.equal(ttsDefault.fallback, true, 'TTS 默认开启失败自动回退');
  assert.equal(ttsDefault.autoVoice, 'off');
  assert.equal(tts.resolveSettings({ fallback: false }).fallback, false);
  assert.equal(tts.resolveSettings({ autoVoice: 'c2c' }).autoVoice, 'c2c');
  assert.equal(tts.resolveSettings({ autoVoice: 'all' }).autoVoice, 'all');
  assert.equal(tts.resolveSettings({ autoVoice: 'bogus' }).autoVoice, 'off');
  assert.equal(tts.resolveSettings({ autoVoiceMaxChars: 5 }).autoVoiceMaxChars, 10);
  assert.equal(tts.resolveSettings({ autoVoiceMaxChars: 999 }).autoVoiceMaxChars, 300);
  const ttsSrc = readFileSync(new URL('./lib/extras/tts/index.js', import.meta.url), 'utf8');
  assert.ok(ttsSrc.includes('已自动回退到') && ttsSrc.includes('providerNeedsConfig(id, effective).ready'), 'TTS 缺少失败自动回退逻辑');

  // 3) 定时提醒：解析 / 增删查 / 到期发送 / 每日重复 / 失败重试
  const { ReminderService, resolveReminderSettings, parseDueAt } = await import('./lib/extras/reminder/index.js');
  const now0 = Date.parse('2026-12-26T00:00:00+08:00');
  assert.equal(parseDueAt({ delay_seconds: 60 }, now0), now0 + 60_000);
  assert.equal(parseDueAt({ at: '2026-12-27T08:00:00+08:00' }, now0), Date.parse('2026-12-27T08:00:00+08:00'));
  assert.equal(parseDueAt({ at: 'abc' }, now0), null);
  assert.equal(parseDueAt({ at: now0 - 60_000 }, now0), null, '过去时间应拒绝');
  assert.ok(parseDueAt({ at: now0 - 5_000 }, now0) !== null, '10 秒内容差允许');
  const remDir = join(tmp, 'reminders');
  let clock = now0;
  const sentMsgs = [];
  let failText = "";
  const svc = new ReminderService({
    dir: remDir,
    now: () => clock,
    logger: { warn(){}, info(){} },
    send: async (target, text) => { if (failText === text) { failText = ""; throw new Error('network'); } sentMsgs.push({ target, text }); },
  });
  const targetG = { scope: 'group', targetId: 'G1' };
  const r1 = svc.add({ target: targetG, text: '开会', dueAt: now0 + 1000 });
  const r2 = svc.add({ target: { scope: 'c2c', targetId: 'U1' }, text: '喝水', dueAt: now0 + 2000, repeat: 'daily' });
  svc.add({ target: targetG, text: '失败一次', dueAt: now0 + 3000 });
  assert.equal(svc.list(targetG).length, 2);
  assert.equal(svc.list({ scope: 'c2c', targetId: 'U1' }).length, 1);
  assert.equal(await svc.tick(), 0, '未到点不发');
  clock = now0 + 1500;
  assert.equal(await svc.tick(), 1);
  assert.equal(sentMsgs[0].text, '开会');
  assert.equal(svc.list(targetG).length, 1, '一次性提醒发送后移除');
  failText = "失败一次";
  clock = now0 + 3500;
  assert.equal(await svc.tick(), 1, '同一轮里「喝水」成功，「失败一次」发送失败不计成功');
  assert.ok(sentMsgs.some(m => m.text === '喝水'), '每日提醒第一次到期应发送');
  const failedItem = svc.list(targetG).find(it => it.text === '失败一次');
  assert.ok(failedItem && failedItem.dueAt === clock + 60_000 && failedItem.failCount === 1, '失败后 1 分钟重试');
  clock = now0 + 2500;
  assert.equal(await svc.tick(), 0, '时钟回退后每日提醒尚未到点');
  clock = now0 + 2500 + 24 * 3600 * 1000;
  const before = sentMsgs.length;
  await svc.tick();
  assert.ok(sentMsgs.slice(before).some(m => m.text === '喝水'), '每日提醒第二天再次触发');
  const daily = svc.list({ scope: 'c2c', targetId: 'U1' })[0];
  assert.ok(daily && daily.dueAt > clock, '每日提醒应推进到下一次');
  const r3 = svc.add({ target: targetG, text: '稍后删掉', dueAt: clock + 3600_000 });
  assert.equal(svc.remove(r3.id, targetG), true);
  assert.equal(svc.remove(r3.id, targetG), false);
  // 持久化：新实例能读回
  const svc2 = new ReminderService({ dir: remDir, logger: { warn(){} }, send: async () => {} });
  assert.ok(svc2.items.length >= 1, '提醒应持久化到磁盘');
  assert.equal(resolveReminderSettings({}).enabled, true);
  const rt = readFileSync(new URL('./lib/media/reminder-tools.js', import.meta.url), 'utf8');
  for (const s of ['reminder_add', 'reminder_list', 'reminder_remove', 'delay_seconds']) assert.ok(rt.includes(s), `提醒工具缺少 ${s}`);
  const permMod = await import('./lib/security/permissions.js');
  assert.ok(permMod.PERMISSION_IDS.includes('reminder') && permMod.permissionForTool('reminder_add').id === 'reminder' && permMod.permissionForTool('reminder_add_2').id === 'reminder', 'reminder 权限未登记');

  // 4) 记忆隔离 + 记忆管理 RPC
  const mem = await import('./lib/extras/memory/index.js');
  assert.equal(mem.resolveSettings({}).isolation, true);
  assert.equal(mem.resolveSettings({ isolation: false }).isolation, false);
  const store = { version: 1, items: [] };
  const cfgMem = { maxItems: 100 };
  mem.saveMemory(store, { content: '群G1里张三下周三生日', kind: 'event', scope: 'group:G1' }, cfgMem);
  mem.saveMemory(store, { content: '用户U2喜欢猫', kind: 'preference', scope: 'c2c:U2' }, cfgMem);
  mem.saveMemory(store, { content: '旧版全局记忆一条', kind: 'fact' }, cfgMem);
  assert.equal(store.items[0].scope, 'group:G1');
  const gHits = mem.searchMemory(store, { query: '生日', scope: 'group:G1' });
  assert.ok(gHits.some(r => r.item.content.includes('生日')), '本群可搜到本群记忆');
  assert.ok(!gHits.some(r => r.item.content.includes('喜欢猫')), '群里不应搜到私聊记忆');
  const uHits = mem.searchMemory(store, { query: '生日', scope: 'c2c:U2' });
  assert.ok(!uHits.some(r => r.item.content.includes('张三')), '私聊不应搜到群里的记忆');
  const oldHits = mem.searchMemory(store, { query: '旧版', scope: 'c2c:U2' });
  assert.ok(oldHits.some(r => r.item.content.includes('旧版全局')), '未标范围的旧记忆仍可见');
  const allHits = mem.searchMemory(store, { query: '生日' });
  assert.ok(allHits.some(r => r.item.content.includes('生日')), '不带 scope 时全局搜（管理/测试）');
  const memDir = join(tmp, 'memory-rpc');
  mkdirSync(memDir, { recursive: true });
  const { saveStore } = mem;
  saveStore(memDir, store);
  const { createMemoryRpcHandler } = await import('./lib/host/memory-rpc.js');
  const mh = createMemoryRpcHandler({ extras: { memory: { dir: memDir } } });
  const listed = await mh('memory.list', {});
  assert.equal(listed.ok, true);
  assert.equal(listed.value.count, 3);
  const upd = await mh('memory.update', { id: store.items[0].id, content: '群G1里张三下周四生日' });
  assert.equal(upd.ok, true);
  const rm = await mh('memory.remove', { id: store.items[2].id });
  assert.equal(rm.ok, true);
  assert.equal(rm.value.count, 2);
  const after = mem.loadStore(memDir);
  assert.equal(after.items.find(it => it.id === store.items[0].id).content, '群G1里张三下周四生日', '编辑应落盘');
  const coreSrc = readFileSync(new URL('./lib/extras/core.js', import.meta.url), 'utf8');
  assert.ok(coreSrc.includes('isolation: extras.memory?.isolation !== false') && coreSrc.includes('mod.apply(scopedCtx, modConfig, resolvedDeps)'), 'core.js 未把隔离配置/依赖传给记忆模块');

  // 5) 表情包库：批量删除 / 重识别校验 / 导出 / 导入错误
  const sdir2 = join(tmp, 'stickers-batch');
  mkdirSync(join(sdir2, '开心'), { recursive: true });
  writeFileSync(join(sdir2, '开心', 's1_a.png'), PNG_1x1);
  writeFileSync(join(sdir2, '开心', 's2_b.png'), PNG_1x1);
  writeFileSync(join(sdir2, 'index.json'), JSON.stringify({ items: [
    { id: 's1', file: 's1_a.png', name: 'A', emotion: '开心', scene: '', tags: ['a'], kind: 'png', origin: 'custom', uses: 0, addedAt: 1, folder: '开心' },
    { id: 's2', file: 's2_b.png', name: 'B', emotion: '开心', scene: '', tags: ['b'], kind: 'png', origin: 'custom', uses: 0, addedAt: 2, folder: '开心' },
  ] }));
  const { createStickerRpcHandler } = await import('./lib/host/sticker-rpc.js');
  const sh = createStickerRpcHandler({ extras: { sticker: { dir: sdir2, convertToGif: false, autoLabel: false } }, vision: {} }, {});
  const relErr = await sh('sticker.relabel', { ids: ['s1'] });
  assert.equal(relErr.ok, false);
  assert.ok(String(relErr.error?.message || '').includes('未配置表情包管理模型'), '未配置模型时 relabel 应可读报错');
  const exp = await sh('sticker.export', { path: join(tmp, 'stk-export') });
  assert.equal(exp.ok, true, `导出应成功：${JSON.stringify(exp)}`);
  assert.ok(existsSync(exp.value.path), '导出产物应存在');
  const impBad = await sh('sticker.import', { path: join(tmp, 'no-such.zip') });
  assert.equal(impBad.ok, false);
  const rmMany = await sh('sticker.removeMany', { ids: ['s1', 'nope'] });
  assert.equal(rmMany.ok, true);
  assert.equal(rmMany.value.removed, 1);
  assert.deepEqual(rmMany.value.missing, ['nope']);
  assert.equal(existsSync(join(sdir2, '开心', 's1_a.png')), false, '批量删除应删掉本地图片');
  const stSrc = readFileSync(new URL('./lib/host/sticker-rpc.js', import.meta.url), 'utf8');
  for (const s of ['sticker.removeMany', 'sticker.relabel', 'sticker.export', 'sticker.import']) assert.ok(stSrc.includes(s), `sticker-rpc 缺少 ${s}`);

  // 6) 运行诊断
  const { runDiagnostics } = await import('./lib/host/diagnostics.js');
  const diag = runDiagnostics({ extras: { sticker: { dir: sdir2, labelProvider: 'pi-ai', labelModel: 'qwen-vl-max' }, tts: { provider: 'edge', autoVoice: 'c2c' }, reminder: { dir: join(tmp, 'reminders') } }, reply: { quote: true, mention: true, split: true }, permissions: { enabled: true, mode: 'work', adminUsers: [], trustedUsers: [] }, appId: 'app1' }, { skipProbe: true });
  assert.ok(Array.isArray(diag.items) && diag.items.length >= 10);
  const byId = Object.fromEntries(diag.items.map(i => [i.id, i]));
  assert.equal(byId.version.status, 'ok');
  assert.equal(byId.sticker.status, 'ok');
  assert.ok(byId.sticker.detail.includes('1 张') || byId.sticker.detail.includes('1张'), `诊断应统计表情包数量：${byId.sticker.detail}`);
  assert.equal(byId.stickerModel.status, 'ok');
  assert.ok(byId.reply.detail.includes('分条发送 开'), '诊断应展示分条发送状态');
  assert.equal(byId.ttsExtras.status, 'info');
  const diagFull = runDiagnostics({ extras: {} });
  assert.ok(diagFull.items.some(i => i.id === 'python'), '完整诊断应包含 python 检查');
  assert.ok(diagFull.items.some(i => i.id === 'ffmpeg'), '完整诊断应包含 ffmpeg 检查');

  // 7) 设置页 / 路由接线
  const cr = readFileSync(new URL('./lib/runtime/config-routes.js', import.meta.url), 'utf8');
  for (const s of ["'splitMax'", "'splitDelayMs'", 'autoVoiceMaxChars: \'number\'', 'reminder: { enabled:', 'memory: { enabled:', 'reply: replySchema']) assert.ok(cr.includes(s), `config-routes 缺少 ${s}`);
  const cl2 = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  for (const s of ['导出表情包库', '补审未识别标签', '重新识别选中', '搜索表情包', 'MemoryManager', 'DiagnosticsPanel', '运行诊断', '记忆管理', '主引擎失败自动回退', 'AutoVoiceSettings', '自动语音回复（短文字回复直接发成语音条）', '多少字以内发语音', '群聊也自动语音回复', 'tts-autoVoice-max', 'autoVoiceMaxChars', '分条发送 + 拟人节奏', 'DIAG_RPC_ENDPOINT', 'MEMORY_RPC_ENDPOINT', 'imqb-mem-list', 'sticker.removeMany', 'sticker.relabel', 'sticker.export', 'sticker.import']) assert.ok(cl2.includes(s), `client.js 缺少 ${s}`);
  const idxSrc = readFileSync(new URL('./lib/index.js', import.meta.url), 'utf8');
  assert.ok(idxSrc.includes('DIAG_RPC_ENDPOINT') && idxSrc.includes('MEMORY_RPC_ENDPOINT') && idxSrc.includes('runDiagnostics'), 'lib/index.js 未注册诊断/记忆端点');
});

server.close();
rmSync(tmp, { recursive: true, force: true });
console.log(`\n全部通过：${passed} 项`);