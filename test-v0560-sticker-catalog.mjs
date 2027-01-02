// v0.56.0 测试：设置页「表情包」分栏（QQ 原生表情包 / emoji / 颜文字）目录数据、RPC 与客户端静态标记
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
  catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.stack ?? err}`); }
}

const catalog = await import('./lib/extras/sticker-catalog/index.js');
const { createStickerRpcHandler } = await import('./lib/host/sticker-rpc.js');

console.log('\n== v0.56.0 表情包分栏（QQ 原生表情包 / emoji / 颜文字）测试 ==');

await test('1. 版本 0.56.1 三处一致 + 新增目录与客户端/宿主标记齐全', async () => {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, '0.56.1');
  const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
  assert.equal(PLUGIN_VERSION, '0.56.1');
  const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  assert.ok(client.includes('const PLUGIN_VERSION = "0.56.1";'));
  for (const marker of [
    'function StickerPanel', 'function QQFaceCatalog', 'function EmojiCatalog', 'function KaomojiCatalog',
    'QQ 原生表情包', '颜文字', 'data-sticker-tab', '"data-catalog": "qqface"', '"data-catalog": "emoji"', '"data-catalog": "kaomoji"',
    'sticker.qqface', 'sticker.qqfaceImages', 'sticker.emoji', 'sticker.kaomoji', 'imqb-cat-kao-grid', 'imqb-cat-grid--emoji',
  ]) assert.ok(client.includes(marker), `client.js 缺少 ${marker}`);
  assert.ok(client.includes('(0, react.createElement)(StickerPanel, {'), '设置页未挂载 StickerPanel');
  const rpc = readFileSync(new URL('./lib/host/sticker-rpc.js', import.meta.url), 'utf8');
  for (const m of ["method === 'sticker.qqface'", "method === 'sticker.qqfaceImages'", "method === 'sticker.emoji'", "method === 'sticker.kaomoji'"]) {
    assert.ok(rpc.includes(m), `sticker-rpc.js 缺少 ${m}`);
  }
});

await test('2. QQ 原生表情包目录：546 条 / 404 张有图 / 中文名与 QFace 文件对应', async () => {
  const cat = catalog.loadQQFaceCatalog();
  assert.equal(cat.count, 546);
  assert.equal(cat.withImage, 404);
  assert.ok(cat.types.includes('经典表情'));
  assert.ok(cat.types.includes('Lottie 动画表情'));
  const face = cat.items.find((it) => it.id === '0');
  assert.ok(face);
  assert.equal(face.name, '惊讶');
  assert.equal(face.code, '/惊讶');
  assert.equal(face.qq, 114);
  assert.equal(face.file, '000_惊讶.png');
  assert.equal(face.hasImage, true);
  assert.ok(cat.items.every((it) => typeof it.name === 'string' && it.name.length > 0));
  assert.ok(cat.items.every((it) => !('dataUrl' in it) && !('imageDir' in it)), '元数据不应内联图片');
});

await test('3. QQ 表情图片批量读取 + 路径穿越拦截', async () => {
  const handler = createStickerRpcHandler({ extras: {} }, {});
  const meta = await handler('sticker.qqface', {});
  assert.equal(meta.ok, true);
  assert.equal(meta.value.count, 546);
  assert.equal(meta.value.withImage, 404);
  assert.equal(meta.value.imageDir, undefined, '不应把磁盘目录暴露给客户端');
  const res = await handler('sticker.qqfaceImages', { files: ['000_惊讶.png', '001_撇嘴.png', '../index.json', 'not-exist.png'] });
  assert.equal(res.ok, true);
  assert.ok(res.value.images['000_惊讶.png'].startsWith('data:image/png;base64,'));
  assert.ok(res.value.images['001_撇嘴.png'].startsWith('data:image/png;base64,'));
  assert.equal(res.value.images['../index.json'], undefined);
  assert.equal(res.value.images['not-exist.png'], undefined);
  const tooMany = await handler('sticker.qqfaceImages', { files: Array.from({ length: 121 }, () => '000_惊讶.png') });
  assert.equal(tooMany.ok, false);
});

await test('4. emoji 目录：1468 条 / 8 大类 / 中文名非空且无重复字符', async () => {
  const cat = catalog.loadEmojiCatalog();
  assert.equal(cat.count, 1468);
  assert.equal(cat.items.length, 1468);
  assert.equal(cat.categories.length, 8);
  const ids = new Set(cat.categories.map((c) => c.id));
  for (const item of cat.items) {
    assert.ok(item.char && item.name, 'emoji 缺字符或中文名');
    assert.ok(ids.has(item.category), `未知分类 ${item.category}`);
  }
  assert.equal(new Set(cat.items.map((it) => it.char)).size, cat.items.length, 'emoji 存在重复');
  const smile = cat.items.find((it) => it.char === '😂');
  assert.ok(smile && smile.name === '笑哭了', '应包含 😂 笑哭了');
  const handler = createStickerRpcHandler({ extras: {} }, {});
  const res = await handler('sticker.emoji', {});
  assert.equal(res.ok, true);
  assert.equal(res.value.count, 1468);
});

await test('5. 颜文字目录：490 条 / 18 个分类 / 分类完整且按情绪覆盖', async () => {
  const cat = catalog.loadKaomojiCatalog();
  assert.equal(cat.count, 490);
  assert.equal(cat.categories.length, 18);
  const labels = cat.categories.map((c) => c.label);
  for (const expected of ['开心', '无语', '生气', '委屈难过', '震惊', '庆祝撒花', '干饭吃货', '猫猫动物']) {
    assert.ok(labels.includes(expected), `缺少分类 ${expected}`);
  }
  const ids = new Set(cat.categories.map((c) => c.id));
  for (const c of cat.categories) {
    const n = cat.items.filter((it) => it.category === c.id).length;
    assert.ok(n >= 10, `分类 ${c.label} 少于 10 条（${n}）`);
  }
  assert.equal(new Set(cat.items.map((it) => it.text)).size, cat.items.length, '颜文字存在重复');
  for (const item of cat.items) {
    assert.ok(item.text.trim() && ids.has(item.category));
    assert.ok(item.label && item.label.length > 0);
  }
  const handler = createStickerRpcHandler({ extras: {} }, {});
  const res = await handler('sticker.kaomoji', {});
  assert.equal(res.ok, true);
  assert.equal(res.value.count, 490);
});

await test('6. 设置页原有自定义表情包功能未被破坏（StickerManager 仍保留）', async () => {
  const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
  assert.ok(client.includes('function StickerManager'));
  assert.ok(client.includes('自定义表情包'));
  assert.ok(client.includes('上传表情包'));
  assert.ok(client.includes('sticker.add'));
  assert.ok(!client.includes('dangerouslySetInnerHTML'), '不应使用 dangerouslySetInnerHTML');
});

console.log(`\n结果：${passed} 通过，${failures.length} 失败`);
if (failures.length > 0) {
  for (const f of failures) console.error(`FAIL: ${f.name}\n${f.err?.stack ?? f.err}`);
  process.exit(1);
}
