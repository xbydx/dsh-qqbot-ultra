// v0.52.0 测试：Material 3 Expressive 视觉升级（高级质感、单行吸顶栏目、统一控件、复杂面板融合）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
  catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.52.0 Material 3 Expressive 视觉升级测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const css = client.slice(client.indexOf('/* ===== v0.47.0'), client.indexOf('\n`;\n\t\tconst PAIRING_CSS'));

await test('1. 版本为 0.52.0 且 v0.47 样式块完整', async () => {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
  assert.equal(pkg.version, '0.52.0');
  assert.equal(PLUGIN_VERSION, '0.52.0');
  assert.ok(css.length > 20000, 'v0.47 样式块不应为空');
  assert.ok(css.includes('--imqb-font: "Google Sans Text", "Google Sans", "Roboto Flex", "Roboto", "Noto Sans SC"'));
});

await test('2. 页面骨架：1040 宽纯白内容列、机器人栏在栏目条上方、搜索框位于栏目条之后', async () => {
  assert.ok(css.includes('.imqb-pluginPage .imqb-pluginPageContent { max-width: 1040px; }'));
  assert.ok(css.includes('background: #ffffff;'));
  const page = client.slice(client.indexOf('className: "imqb-pluginPageContent"'), client.indexOf('className: "imqb-pluginPageContent"') + 300);
  assert.ok(page.indexOf('BotSwitcher') < page.indexOf('QQBotView'), '机器人选择必须在栏目视图上方');
  const view = client.slice(client.indexOf('className: "imqb-themes"'), client.indexOf('className: "imqb-themes"') + 2400);
  assert.ok(view.indexOf('imqb-quicknav imqb-section-tabs') < view.indexOf('SettingsSearch'), '栏目条必须在搜索框上方');
  assert.ok(client.includes('className: "imqb-botSwitcherLabel"') && client.includes('"当前机器人"'));
  assert.ok(css.includes('.imqb-botSwitcherCopy'));
});

await test('3. 单行吸顶玻璃胶囊栏目条：不换行、可横向滚动、top 0 不露底、右侧渐隐、无打勾', async () => {
  const nav = client.slice(client.indexOf('className: "imqb-quicknav imqb-section-tabs"'), client.indexOf('className: "imqb-quicknav imqb-section-tabs"') + 1200);
  assert.ok(nav.includes('...QQ_THEME_NAV.map((item) =>'));
  assert.ok(nav.includes('}, item.label)),'), '栏目按钮只渲染文字');
  assert.ok(nav.includes('imqb-theme-collapse-tools'), '栏目条末尾接入全部折叠/全部展开工具');
  assert.ok(!nav.includes('✓') && !nav.includes('svg'), '栏目按钮不得有勾或图标');
  assert.ok(css.includes('position: sticky; top: 0; z-index: 40;'));
  assert.ok(css.includes('flex-wrap: nowrap; align-items: center; gap: 2px;'));
  assert.ok(css.includes('overflow-x: auto; overflow-y: hidden;'));
  assert.ok(css.includes('mask-image: linear-gradient(90deg, #000 0, #000 calc(100% - 18px), transparent 100%);'));
  assert.ok(css.includes('border-radius: 999px;') && css.includes('backdrop-filter: blur(20px) saturate(1.4);'));
  assert.ok(css.includes('.imqb-pluginPage .imqb-quicknav-btn.is-active') && css.includes('background: var(--imqb-accent-1);'));
  assert.ok(css.includes('.imqb-pluginPage[data-ui-theme="glow"] .imqb-quicknav-btn.is-active') && css.includes('background: var(--imqb-accent-container);'));
  assert.ok(css.includes('.imqb-pluginPage[data-ui-theme="glow"] .imqb-quicknav-btn.is-active::after') && css.includes('linear-gradient(90deg, var(--imqb-accent-1), var(--imqb-accent-2));'));
});

await test('4. 切换栏目时把选中项平滑滚动到导航中间', async () => {
  const block = client.slice(client.indexOf('切换栏目后把当前栏目滚到横向导航中间'), client.indexOf('切换栏目后把当前栏目滚到横向导航中间') + 700);
  assert.ok(block.includes('nav.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" })'));
  assert.ok(block.includes('activeBtn.offsetLeft - (nav.clientWidth - activeBtn.clientWidth) / 2'));
  assert.ok(block.includes('}, [activeTheme]);'));
});

await test('5. Material 3 Expressive 栏目头部：编号眉题 + 深墨大标题 + 摘要 + 有机形状装饰', async () => {
  const hero = client.slice(client.indexOf('function ThemeHero({'), client.indexOf('function ThemeSection({'));
  assert.ok(hero.includes('String(navIndex + 1).padStart(2, "0")'));
  assert.ok(hero.includes('"QQBOT ULTRA · "'));
  assert.ok(hero.includes('className: "imqb-theme-hero-art"'));
  assert.ok(hero.includes('imqb-art-blob--a') && hero.includes('imqb-art-blob--b') && hero.includes('imqb-art-blob--c'));
  const titleCss = css.slice(css.indexOf('.imqb-pluginPage .imqb-theme-title,'), css.indexOf('.imqb-pluginPage .imqb-theme-title,') + 500);
  assert.ok(titleCss.includes('color: var(--imqb-ink);') && titleCss.includes('letter-spacing: -0.035em;') && titleCss.includes('font-weight: 750;'));
  assert.ok(!css.includes('background-clip: text'), '不使用廉价的渐变文字标题');
  assert.ok(css.includes('.imqb-theme-hero-art { position: relative; flex: none; width: 128px; height: 86px;'));
  assert.ok(css.includes('.imqb-art-blob--c') && css.includes('border-radius: 50%;'));
});

await test('6. 朦胧围边：跟随当前色系的三层高斯柔光、光晕收敛略宽于豆包输入框、无裁切边界', async () => {
  const haloStart = css.lastIndexOf('.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme:hover {');
  const halo = css.slice(haloStart, haloStart + 650);
  assert.ok(halo.includes('border-color: var(--imqb-accent-outline);'));
  assert.ok(halo.includes('box-shadow: var(--imqb-hover-halo);'));
  assert.ok(client.includes('--imqb-hover-halo: 0 0 5px rgba(var(--imqb-halo-rgb, 11, 87, 208), 0.34), 0 0 14px 2px rgba(var(--imqb-halo-rgb, 11, 87, 208), 0.20), 0 0 24px 4px rgba(var(--imqb-halo-rgb, 11, 87, 208), 0.09);'));
  
  
  assert.ok(!halo.includes('68px'), '光晕收敛，仅比豆包输入框略宽');
  assert.ok(client.includes('0 0 24px 4px rgba(var(--imqb-halo-rgb, 11, 87, 208), 0.09)') && !halo.split('}')[0].includes('mask-composite'), '不再用 mask 裁切出可见硬边');
  assert.ok(!halo.includes('filter: blur'), '柔光改由 box-shadow 自带高斯扩散，不再叠加 mask+blur 环带');
  const navStart = css.lastIndexOf('.imqb-pluginPage[data-ui-theme="glow"] .imqb-quicknav-btn:hover {');
  const nav = css.slice(navStart, navStart + 420);
  assert.ok(nav.includes('box-shadow: inset 0 0 0 1px var(--imqb-accent-outline);'));
  assert.ok(nav.includes('background: var(--imqb-accent-hover); color: var(--imqb-accent-on-container);'));
  assert.ok(css.includes('border: 1px solid #E7F0F8; border-radius: 32px; background: #ffffff;'));
  assert.ok(css.includes('.imqb-pluginPage[data-ui-theme="classic"] .imqb-theme { border-radius: 24px;') || css.includes('.imqb-pluginPage[data-ui-theme="classic"] .imqb-theme,\n.imqb-pluginPage[data-ui-theme="classic"] .imqb-users.imqb-theme { border-radius: 24px;'));
  const pointer = client.slice(client.indexOf('const handleMove = (event) => {'), client.indexOf('const handleMove = (event) => {') + 700);
  assert.ok(pointer.includes('closest(".imqb-theme, .imqb-quicknav-btn")'));
});

await test('7. 统一表单控件：宿主输入框外壳描边、内部透明，杜绝双层边框', async () => {
  assert.ok(css.includes('.imqb-pluginPage .imqb-theme-body span.imqb-cfg-input,'));
  assert.ok(css.includes('.imqb-pluginPage .imqb-theme-body span.imqb-combo-input {'));
  assert.ok(css.includes('.imqb-pluginPage .imqb-theme-body span.imqb-listInput {'));
  assert.ok(css.includes('border: 0 !important; border-radius: 0 !important; background: transparent !important; box-shadow: none !important;'));
  assert.ok(css.includes(':focus-within'));
  assert.ok(css.includes('box-shadow: 0 0 0 4px var(--imqb-accent-soft);'));
  assert.ok(css.includes('button[role="switch"][aria-checked="true"]') && css.includes('linear-gradient(110deg, var(--imqb-accent-1) 0%, var(--imqb-accent-2) 68%, var(--imqb-accent-3) 100%) !important'));
  assert.ok(css.includes('button[class*="_button"]') && css.includes('border-radius: 999px !important;'));
});

await test('8. 用户管理角色卡与外观面板升级：中性细描边、统一角色色、真实迷你预览、44px 色球', async () => {
  assert.ok(css.includes('.imqb-pluginPage .imqb-users.imqb-theme .imqb-users-role,'));
  assert.ok(css.includes('border-left: 1px solid var(--imqb-line) !important;'));
  assert.ok(css.includes('.imqb-pluginPage .imqb-users-role[data-role="trusted"] { --role-tone: var(--imqb-accent-3) !important; }'));
  assert.ok(css.includes('.imqb-pluginPage .imqb-appearance-preview') && css.includes('min-height: 136px;'));
  assert.ok(client.includes('className: "imqb-appearance-preview-title"') && client.includes('className: "imqb-appearance-preview-chips"'));
  assert.ok(css.includes('.imqb-pluginPage .imqb-appearance-swatch') && css.includes('width: 44px; height: 44px; border-radius: 50%;'));
  assert.ok(css.includes('.imqb-pluginPage .imqb-appearance-theme.is-active') && css.includes('box-shadow: 0 0 0 4px var(--imqb-accent-soft), 0 18px 38px -30px var(--imqb-accent-glow);'));
});

await test('9. 悬浮胶囊保存栏：93% 白底毛玻璃、22px 圆角、40px 胶囊按钮、蓝绿渐变主按钮', async () => {
  assert.ok(css.includes('bottom: 16px; padding: 10px 12px 10px 22px; gap: 12px;'));
  assert.ok(css.includes('border: 1px solid #E1EAF3; border-radius: 22px;'));
  assert.ok(css.includes('background: rgba(255, 255, 255, 0.93);'));
  assert.ok(css.includes('backdrop-filter: blur(20px) saturate(1.4);'));
  assert.ok(css.includes('.imqb-pluginPage .imqb-cfg-footer-actions button {') && css.includes('height: 40px; padding: 0 18px; border-radius: 999px;'));
  assert.ok(css.includes('.imqb-pluginPage .imqb-cfg-footer-actions button[type="submit"]') && css.includes('background: linear-gradient(110deg, var(--imqb-accent-1) 0%, var(--imqb-accent-2) 58%, var(--imqb-accent-3) 100%) !important;'));
});

await test('10. 复杂面板融入同一视觉：文件树、网盘、语音、诊断与外层按钮', async () => {
  assert.ok(css.includes('.imqb-pluginPage .imqb-fm { gap: 12px; padding: 16px; border: 1px solid var(--imqb-line); border-radius: 20px; background: #FBFCFE;'));
  assert.ok(css.includes('.imqb-pluginPage .imqb-fm-topbar button[class*="_primary"],'));
  assert.ok(css.includes('.imqb-pluginPage .imqb-fm-shell { border: 1px solid var(--imqb-line); border-radius: 16px;'));
  assert.ok(css.includes('.imqb-pluginPage .imqb-kb:not(.imqb-fm) { gap: 10px; padding: 14px 16px; border: 1px solid var(--imqb-line); border-radius: 18px; background: #FBFCFE; }'));
  assert.ok(css.includes('.imqb-pluginPage .imqb-tts-panel {') && css.includes('border-radius: 18px; background: #FBFCFE;'));
  assert.ok(css.includes('.imqb-pluginPage .imqb-stk .imqb-mem-item {') && css.includes('border-radius: 16px; background: #FBFCFE;'));
  assert.ok(css.includes('.imqb-pluginPage .imqb-stk .imqb-mem-tag {') && css.includes('color-mix(in srgb, currentColor 9%, #ffffff)'));
});

await test('11. 响应式：760px 以下单列布局、隐藏多余装饰、2 列色卡、底部栏收窄', async () => {
  assert.ok(css.includes('@media (max-width: 760px) {'));
  assert.ok(css.includes('.imqb-theme-hero-art { width: 78px; height: 62px; opacity: 0.72; }'));
  assert.ok(css.includes('grid-template-columns: minmax(0, 1fr) !important;'));
  assert.ok(css.includes('grid-template-columns: repeat(2, minmax(0, 1fr)) !important;'));
  assert.ok(css.includes('padding: 4px 20px 22px;'));
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
  for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
  process.exitCode = 1;
}
