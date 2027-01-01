// v0.52.0 测试：顶部栏目切换布局 + 单栏目大标题卡片 + 主题与色彩（经典 / 流光溢彩）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
  catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.52.0 顶部栏目布局 + 主题与色彩测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const css = client.slice(client.indexOf('/* ===== v0.47.0'), client.indexOf('\n`;\n\t\tconst PAIRING_CSS'));

await test('1. 版本三处一致为 0.54.0', async () => {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
  assert.equal(pkg.version, '0.54.0');
  assert.equal(PLUGIN_VERSION, '0.54.0');
  assert.ok(client.includes('const PLUGIN_VERSION = "0.54.0"'));
});

await test('2. 顶部栏目顺序：接入与绑定 → 主题与色彩 → 用户管理 → 原有栏目顺序不变', async () => {
  const ids = [...client.match(/QQ_THEME_IDS = \[([^\]]+)\]/)[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  assert.deepEqual(ids, ['access', 'appearance', 'users', 'chat', 'model', 'media', 'interact', 'voice', 'sticker', 'enhance', 'assistant', 'email', 'search', 'files', 'video', 'productivity', 'usage', 'pluginhub', 'decoder', 'security', 'memory', 'ops', 'diag', 'deps', 'pro', 'life', 'mods', 'backup']);
  const navBlock = client.slice(client.indexOf('const QQ_THEME_NAV = ['), client.indexOf('];', client.indexOf('const QQ_THEME_NAV = [')));
  assert.ok(navBlock.includes('{ id: "appearance", label: "主题与色彩" }'));
  assert.ok(navBlock.includes('{ id: "access", label: "接入与绑定" }'));
  const navIds = [...navBlock.matchAll(/id: "([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(navIds, ids, '导航栏与主题 ID 顺序应一致');
  // v0.52.5：独立模块（含「格式转换与解码」）恢复可折叠，并接入全部折叠/全部展开
  assert.ok(client.includes('className: "imqb-theme-toggle"') && client.includes('"aria-expanded": collapsed ? "false" : "true"'), '主题卡片应可折叠');
  assert.ok(client.includes('"data-theme-collapse": "all"') && client.includes('"data-theme-collapse": "none"'), '应提供全部折叠/全部展开');
});

await test('3. 顶部栏目条渲染：纯文字大标题按钮，无打勾、选中常亮并带 aria-current', async () => {
  const start = client.indexOf('"imqb-quicknav imqb-section-tabs"');
  const block = client.slice(start, start + 1600);
  assert.ok(block.includes('...QQ_THEME_NAV.map((item) =>'));
  assert.ok(block.includes('className: "imqb-quicknav-btn" + (activeTheme === item.id ? " is-active" : "")'));
  assert.ok(block.includes('"aria-current": activeTheme === item.id ? "page" : void 0'));
  assert.ok(block.includes('"data-tab-theme": item.id'));
  assert.ok(block.includes('}, item.label)), (0, react.createElement)("span", { className: "imqb-theme-collapse-tools"'), '栏目按钮只渲染文字标签，其后接全部折叠/展开工具');
  assert.ok(block.includes('"data-theme-collapse": "all"') && block.includes('"data-theme-collapse": "none"'));
  assert.ok(!block.includes('✓') && !block.includes('svg') && !block.includes('createElement)("i"'), '栏目按钮不得出现打勾图标');
  assert.ok(css.includes('.imqb-pluginPage .imqb-quicknav-btn.is-active') && css.includes('background: var(--imqb-accent-1)'));
  assert.ok(css.includes('.imqb-pluginPage[data-ui-theme="glow"] .imqb-quicknav') && css.includes('border-radius: 0;'));
  assert.ok(css.includes('.imqb-pluginPage[data-ui-theme="glow"] .imqb-quicknav-btn.is-active') && css.includes('background: var(--imqb-accent-container);'));
  assert.ok(css.includes('.imqb-pluginPage[data-ui-theme="glow"] .imqb-quicknav-btn.is-active::after') && css.includes('background: linear-gradient(90deg, var(--imqb-accent-1), var(--imqb-accent-2));'));
});

await test('4. 每次只显示当前栏目：ConfigPanel 仅渲染 activeThemePanel，接入/外观不渲染配置表单', async () => {
  assert.ok(client.includes('function ConfigPanel({ bindPhase, appId, activeTheme = "access", onOpenTheme } = {})'));
  assert.ok(client.includes('if (activeTheme === "access" || activeTheme === "appearance") return null;'));
  assert.ok(client.includes('"imqb-cfg-themes" }, activeThemePanel)'));
  const panel = client.slice(client.indexOf('const activeThemePanel ='), client.indexOf('return (0, react.createElement)("form"', client.indexOf('const activeThemePanel =')));
  for (const name of ['userManagementPanel', 'chatTheme', 'modelTheme', 'mediaTheme', 'interactTheme', 'voiceTheme', 'stickerTheme', 'enhanceTheme', 'searchTheme', 'filesTheme', 'videoTheme', 'productivityTheme', 'usageTheme', 'securityTheme', 'memoryTheme', 'opsTheme', 'diagTheme', 'proTheme', 'lifeTheme']) {
    assert.ok(panel.includes(name), `activeThemePanel 缺少 ${name}`);
  }
  assert.ok(client.includes('activeTheme === "access" ? (0, react.createElement)(ThemeSection'));
  assert.ok(client.includes('activeTheme === "appearance" ? (0, react.createElement)(ThemeSection'));
  assert.ok(!client.includes('function SettingsSearch({ formRef'));
});

await test('5. 单栏目大标题卡片：独立可折叠（aria-expanded / data-collapsed），含大标题/副标题/正文与全部折叠工具', async () => {
  const hero = client.slice(client.indexOf('function ThemeHero({'), client.indexOf('function ThemeSection({'));
  const fn = client.slice(client.indexOf('function ThemeSection({'), client.indexOf('function CfgSwitch({') > 0 ? client.indexOf('/** 开关行') : client.indexOf('/** 开关行'));
  assert.ok(hero.includes('className: "imqb-theme-hero"'));
  assert.ok(hero.includes('className: "imqb-theme-hero-copy"'));
  assert.ok(hero.includes('className: "imqb-theme-eyebrow"'));
  assert.ok(hero.includes('className: "imqb-theme-hero-art"'));
  assert.ok(fn.includes('className: "imqb-theme"'), 'ThemeSection 应输出 imqb-theme 卡片');
  assert.ok(fn.includes('"data-theme-id": id'));
  assert.ok(fn.includes('createElement)(ThemeHero'));
  assert.ok(fn.includes('className: "imqb-theme-body"'));
  assert.ok(fn.includes('const [collapsed, setCollapsed]') && fn.includes('imqb-theme-collapse'), 'ThemeSection 应管理折叠状态并列监听全局折叠事件');
  assert.ok(hero.includes('"aria-expanded": collapsed ? "false" : "true"'), '折叠按钮应带 aria-expanded');
  assert.ok(fn.includes('"data-collapsed": collapsed ? "true" : "false"') && fn.includes('collapsed ? null :'), '折叠时隐藏正文');
  assert.ok(client.includes('className: "imqb-users imqb-theme"') && client.includes('"data-theme-id": "users"'));
});

await test('6. 主题与色彩：经典默认 / 蓝绿流光可选，4 种色彩，切换即时生效并写入 localStorage', async () => {
  assert.ok(client.includes('const UI_THEME_STORAGE_KEY = "imqb-ui-theme-v1"'));
  assert.ok(client.includes('const UI_ACCENT_STORAGE_KEY = "imqb-ui-accent-v1"'));
  assert.ok(client.includes('{ id: "classic", label: "经典", badge: "默认"'));
  assert.ok(client.includes('{ id: "glow", label: "流光溢彩", badge: "新款"'));
  for (const id of ['teal', 'ocean', 'mint', 'ice']) assert.ok(client.includes(`id: "${id}"`), `缺少色彩 ${id}`);
  assert.ok(client.includes('readUiStoredValue(UI_THEME_STORAGE_KEY, UI_THEMES.map((item) => item.id), "classic")'));
  assert.ok(client.includes('readUiStoredValue(UI_ACCENT_STORAGE_KEY, UI_ACCENTS.map((item) => item.id), "teal")'));
  assert.ok(client.includes('writeUiStoredValue(UI_THEME_STORAGE_KEY, uiTheme)'));
  assert.ok(client.includes('writeUiStoredValue(UI_ACCENT_STORAGE_KEY, uiAccent)'));
  assert.ok(client.includes('"data-ui-theme": uiTheme') && client.includes('"data-ui-accent": uiAccent'));
  assert.ok(client.includes('function AppearancePanel({ uiTheme = "classic", uiAccent = "teal"'));
  assert.ok(client.includes('role: "radiogroup", "aria-label": "界面主题"'));
  assert.ok(client.includes('role: "radiogroup", "aria-label": "主题色彩"'));
  assert.ok(client.includes('"data-ui-theme-option": item.id') && client.includes('"data-ui-accent-option": item.id'));
  assert.ok(client.includes('"aria-checked": uiTheme === item.id') && client.includes('"aria-checked": uiAccent === item.id'));
  assert.ok(!client.includes('✓ 已选') && !client.includes('imqb-appearance-check'));
});

await test('7. 全局搜索：在新布局中先切栏目再定位并高亮，索引包含主题与色彩', async () => {
  assert.ok(client.includes('function SettingsSearch({ rootRef, onJumpTheme })'));
  assert.ok(client.includes('appearance: "主题与色彩"'));
  assert.ok(client.includes('{ theme: "appearance", label: "界面主题（经典默认 / 流光溢彩）"'));
  assert.ok(client.includes('{ theme: "appearance", label: "主题色彩（12 套完整色系）"'));
  const jump = client.slice(client.indexOf('const jump = (hit) => {'), client.indexOf('const jump = (hit) => {') + 1800);
  assert.ok(jump.includes('onJumpTheme(hit.theme, hit.section)'));
  assert.ok(jump.includes('scrollIntoView') && jump.includes('imqb-search-flash'));
  assert.ok(client.includes('querySelector(`[data-theme-id="imqb-theme-${hit.theme}"], [data-theme-id="${hit.theme}"]`)'));
});

await test('8. 流光溢彩样式：纯白底板、细描边卡片、跟随色系的朦胧柔光、无裁切硬边', async () => {
  assert.ok(css.includes('.imqb-pluginPage[data-ui-theme="glow"] { background: #ffffff; }'));
  assert.ok(css.includes('.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme::before,\n.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme::after { display: none; }'), '不再使用裁切环带伪元素');
  assert.ok(client.includes('--imqb-hover-halo: 0 0 5px rgba(var(--imqb-halo-rgb, 11, 87, 208), 0.34), 0 0 14px 2px rgba(var(--imqb-halo-rgb, 11, 87, 208), 0.20), 0 0 24px 4px rgba(var(--imqb-halo-rgb, 11, 87, 208), 0.09);'));
  
  
  assert.ok(css.includes('border: 1px solid #E7F0F8; border-radius: 32px; background: #ffffff;'));
  assert.ok(css.includes('.imqb-pluginPage[data-ui-theme="glow"] .imqb-quicknav-btn::before { display: none; }'));
  assert.ok(css.includes('box-shadow: inset 0 0 0 1px var(--imqb-accent-outline);'));
  assert.ok(!css.includes('radial-gradient(260px circle at var(--mx) var(--my), var(--imqb-accent-1)'), '旧蓝绿描边渐变已移除');
  assert.ok(client.includes('悬停时浮起与当前色系一致的朦胧柔光'));
  for (const hex of ['#0B57D0', '#0B8FB0', '#00A884', '#174EA6', '#1A73E8', '#34A9D6', '#00695C', '#00897B', '#2BB6A3', '#0369A1', '#0891B2', '#22B8CF']) assert.ok(client.includes(hex), `缺少经典主题色值 ${hex}`);
  for (const hex of ['#0A8FA6', '#00B8A9', '#5B21B6', '#BE123C', '#B45309', '#C2410C', '#3F7A16', '#4F46E5', '#A21CAF', '#C2185B']) assert.ok(client.includes(hex), `缺少流光溢彩色系 ${hex}`);
  const pointer = client.slice(client.indexOf('const handleMove = (event) => {'), client.indexOf('const handleMove = (event) => {') + 900);
  assert.ok(pointer.includes('style.setProperty("--mx"') && pointer.includes('style.setProperty("--my"'));
  assert.ok(client.includes('root.addEventListener("pointermove", handleMove)'));
  assert.ok(client.includes('root.removeEventListener("pointermove", handleMove)'));
});

await test('9. 外观面板卡片与样式齐全：预览、色卡、无勾圆点选中', async () => {
  for (const cls of ['imqb-appearance', 'imqb-appearance-themes', 'imqb-appearance-theme', 'imqb-appearance-theme-top', 'imqb-appearance-radio', 'imqb-appearance-preview', 'imqb-appearance-preview-tabs', 'imqb-appearance-preview-card', 'imqb-appearance-colors', 'imqb-appearance-color', 'imqb-appearance-swatch', 'imqb-appearance-color-copy']) {
    assert.ok(client.includes(cls), `缺少外观面板类 ${cls}`);
  }
  assert.ok(client.includes('className: "imqb-appearance-preview-title"') && client.includes('className: "imqb-appearance-preview-chips"'));
  assert.ok(css.includes('.imqb-pluginPage .imqb-appearance-theme.is-active') && css.includes('.imqb-pluginPage .imqb-appearance-color.is-active'));
  assert.ok(css.includes('.imqb-pluginPage .imqb-appearance-colors { gap: 12px; margin: 14px 0 4px; }'));
  assert.ok(css.includes('.imqb-pluginPage .imqb-appearance-swatch') && css.includes('width: 44px; height: 44px; border-radius: 50%;'));
  assert.ok(css.includes('@media (max-width: 760px)'));
  assert.ok(css.includes('.imqb-pluginPage .imqb-appearance-colors { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }'));
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
  for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
  process.exitCode = 1;
}
