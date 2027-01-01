/**
 * 顶部「机器人选择」画廊 UI 静态契约测试（不启动浏览器、零网络）
 * 锁定：三种排布与图标矩形数一一对应、滚轮首末组边界交还页面、切换排布不丢选中、
 * 翻页选中同步、窄屏不溢出约束、不引外部资源、只改 client.js。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
let pass = 0, fail = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ✅ ${name}`); pass++; }
  catch (e) { console.error(`  ❌ ${name}\n     ${e.message}`); fail++; }
};

test('1. 排布图标与当前排布一致：一宫格 1 矩形、两宫格 2 矩形、四宫格 2×2 四矩形', () => {
  const iconStart = client.indexOf('function BotGalleryLayoutIcon({ layout');
  const iconEnd = client.indexOf('function BotGalleryChevron(', iconStart);
  const src = client.slice(iconStart, iconEnd);
  const b1 = src.slice(src.indexOf('layout === "1"'), src.indexOf('layout === "2"'));
  const b2 = src.slice(src.indexOf('layout === "2"'), src.indexOf('? [rect(2.8', src.indexOf('layout === "2"')) + 0);
  assert.equal((b1.match(/rect\(/g) || []).length, 1, '一宫格应只有 1 个 rect');
  const twoStart = src.indexOf('? [rect(2.8, 4.5');
  const twoEnd = src.indexOf(': [rect(3.4', twoStart);
  assert.equal((src.slice(twoStart, twoEnd).match(/rect\(/g) || []).length, 2, '两宫格应左右 2 个 rect');
  const fourStart = src.indexOf(': [rect(3.4');
  const fourEnd = src.indexOf('];', fourStart);
  assert.equal((src.slice(fourStart, fourEnd).match(/rect\(/g) || []).length, 4, '四宫格应 2×2 四个 rect');
  assert.ok(client.includes('(0, react.createElement)(BotGalleryLayoutIcon, { layout, size: 19 })'), '右上角图标必须绑定实时 layout');
});

test('2. 三种宫格网格尺寸 1 / 2 / 2×2 与窄屏 minmax(0,1fr) 防溢出', () => {
  assert.ok(client.includes('.imqb-botGalleryGrid[data-layout="1"] { grid-template-columns: minmax(0, 1fr); }'));
  assert.ok(client.includes('.imqb-botGalleryGrid[data-layout="2"] { grid-template-columns: repeat(2, minmax(0, 1fr)); }'));
  assert.ok(client.includes('.imqb-botGalleryGrid[data-layout="4"] { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: 1fr; }'));
  assert.ok(client.includes('@media (max-width: 640px)'), '必须有窄屏适配 media query');
  const gridSlice = client.slice(client.indexOf('.imqb-botGalleryGrid[data-layout="1"]'), client.indexOf('/* 流光溢彩主题：白底细边'));
  assert.equal(/https?:\/\//.test(gridSlice), false, '画廊样式不得引外部资源或 CDN');
});

test('3. 滚轮切换：非 passive 监听；首/末组边界分支无 preventDefault，自然交还页面滚动', () => {
  const wStart = client.indexOf('const onWheel = (event) => {');
  const wEnd = client.indexOf('el.addEventListener("wheel", onWheel, { passive: false });', wStart);
  assert.ok(wStart > 0 && wEnd > wStart, '必须注册 { passive: false } 的原生 wheel 监听');
  const body = client.slice(wStart, wEnd);
  const boundary = body.slice(body.indexOf('if (!canMove)'), body.indexOf('if (now - st.lastSwitchAt'));
  assert.ok(boundary.includes('return;') && !boundary.includes('preventDefault'), '首/末组边界绝不能 preventDefault');
  const consume = body.slice(body.indexOf('if (Math.abs(st.accum) < 18)'));
  assert.ok(consume.includes('event.preventDefault()') && consume.includes('flipRef.current(dir)'), '可翻页达阈值时才消费滚轮并切组');
});

test('4. 切换排布不丢选中；箭头/滚轮翻页切到新组并同步选中首台机器人', () => {
  const clStart = client.indexOf('const changeLayout = (nextLayout) => {');
  const clEnd = client.indexOf('const statusOf = (bot) =>', clStart);
  const clBody = client.slice(clStart, clEnd);
  assert.equal(clBody.includes('selectBot('), false, '切换排布不得改变当前选中机器人');
  assert.ok(clBody.includes('Math.floor(idx / nextPs)') && clBody.includes('writeUiStoredValue'), '切换排布须把页码对齐到当前选中所在组并持久化偏好');

  const fpStart = client.indexOf('const flipPage = (0, react.useCallback)((dir) => {');
  const fpEnd = client.indexOf('flipRef.current = flipPage;', fpStart);
  const fpBody = client.slice(fpStart, fpEnd);
  assert.ok(fpBody.includes('if (nextPage === cur) return false;'), '到边界不翻页');
  assert.ok(fpBody.includes('const firstBot = list[nextPage * ps]') && fpBody.includes('selectBot(firstBot.appId)'), '翻页后选中新组首台机器人以同步下方设置');
});

test('5. 保留原管理弹窗入口、共享 store 同步与旧测试兼容类名', () => {
  assert.ok(client.includes('(0, react.createElement)(BotSwitcher)'), '主面板仍在 QQBotView 上方渲染 BotSwitcher');
  assert.ok(client.includes('className: "imqb-botSwitcherLabel"') && client.includes('"当前机器人"'));
  assert.ok(client.includes('(0, react.createElement)(BotManagerModal, { onClose: () => setOpen(false) })'), '保留切换机器人管理弹窗');
  assert.ok(client.includes('await refreshActiveBot()'), '选择机器人后刷新共享 activeBot store');
});

console.log(`\n结果：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
