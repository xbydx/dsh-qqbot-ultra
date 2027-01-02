// v0.52.0 测试：流光溢彩 · 协调性与 12 套完整色系 token
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
  catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.52.0 流光溢彩 · 协调性与完整色系测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const css = client.slice(client.indexOf('/* ===== v0.48.0'), client.indexOf('\n`;\n\t\tconst PAIRING_CSS'));
const rgb = (hex) => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
const lum = (hex) => {
  const [r, g, b] = rgb(hex).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };

await test('1. 版本 0.52.0 三处一致，v0.48 样式块存在且规模完整', async () => {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
  assert.equal(pkg.version, '0.57.0');
  assert.equal(PLUGIN_VERSION, '0.57.0');
  assert.ok(client.includes('PLUGIN_VERSION = "0.57.0"'));
  assert.ok(css.length > 20000, 'v0.48 样式块不应过短');
});

await test('2. 原「流光」正式更名「流光溢彩」，经典主题保留', async () => {
  const themes = client.slice(client.indexOf('const UI_THEMES = ['), client.indexOf('const UI_CLASSIC_ACCENT_IDS'));
  assert.ok(themes.includes('{ id: "glow", label: "流光溢彩", badge: "新款"'));
  assert.ok(themes.includes('{ id: "classic", label: "经典", badge: "默认"'));
  assert.ok(!themes.includes('蓝绿流光'));
  assert.ok(client.includes('界面主题（经典默认 / 流光溢彩）'));
  assert.ok(client.includes('内置 12 套完整色系'));
  assert.ok(client.includes('const UI_CLASSIC_ACCENT_IDS = ["teal", "ocean", "mint", "ice"]'));
});

await test('3. 12 套色系每套 tokens 齐全、结构一致、主色互不重复', async () => {
  const start = client.indexOf('const UI_ACCENTS = [');
  const end = client.indexOf('];', start);
  const accents = client.slice(start, end);
  const ids = [...accents.matchAll(/\{ id: "([a-z]+)", label: "([^"]+)"/g)].map((m) => m[1]);
  assert.equal(ids.length, 12, '应扩充为 12 套色系');
  assert.equal(new Set(ids).size, 12, '色系 id 不得重复');
  for (const id of ['teal', 'ocean', 'mint', 'ice', 'violet', 'rose', 'amber', 'orange', 'lime', 'indigo', 'magenta', 'sunset']) assert.ok(ids.includes(id), `缺少色系 ${id}`);
  const entries = [...accents.matchAll(/tokens: \{([^}]+)\}/g)].map((m) => m[1]);
  assert.equal(entries.length, 12);
  const primaries = new Set();
  for (const entry of entries) {
    for (const field of ['primary', 'secondary', 'bright', 'container', 'onContainer', 'outline', 'hover']) {
      assert.match(entry, new RegExp(`\\b${field}: "#[0-9A-Fa-f]{6}"`), `缺少或非法字段 ${field}`);
    }
    assert.match(entry, /\bhaloRgb: "\d{1,3}, \d{1,3}, \d{1,3}"/, 'haloRgb 必须为 RGB 三元组');
    primaries.add(entry.match(/primary: "(#[0-9A-Fa-f]{6})"/)[1].toUpperCase());
  }
  assert.equal(primaries.size, 12, '每套色系应有独立主色，不是同一套蓝换色相');
});

await test('4. 每套色系主色 / 容器文字在白底与容器底上对比度 ≥ 4.5:1', async () => {
  const start = client.indexOf('const UI_ACCENTS = [');
  const end = client.indexOf('];', start);
  const accents = client.slice(start, end);
  const entries = [...accents.matchAll(/tokens: \{([^}]+)\}/g)].map((m) => m[1]);
  for (const entry of entries) {
    const get = (f) => entry.match(new RegExp(`\\b${f}: "(#[0-9A-Fa-f]{6})"`))[1];
    const primary = get('primary'), container = get('container'), onContainer = get('onContainer');
    assert.ok(contrast(primary, '#FFFFFF') >= 4.5, `主色 ${primary} 在白底对比度不足`);
    assert.ok(contrast(onContainer, container) >= 4.5, `容器文字 ${onContainer} 在 ${container} 上对比度不足`);
    assert.ok(contrast(onContainer, '#FFFFFF') >= 4.5, `容器文字 ${onContainer} 在白底对比度不足`);
  }
});

await test('5. 色系解析与 CSS 变量：经典主题扩展色回退蓝绿，流光溢彩应用完整 token', async () => {
  assert.ok(client.includes('if (theme === "classic") return UI_CLASSIC_ACCENT_IDS.includes(accent) ? accent : "teal";'));
  for (const v of ['--imqb-accent-1', '--imqb-accent-2', '--imqb-accent-3', '--imqb-accent-soft', '--imqb-accent-glow', '--imqb-accent-container', '--imqb-accent-on-container', '--imqb-accent-outline', '--imqb-accent-hover', '--imqb-halo-rgb']) {
    assert.ok(client.includes(`"${v}"`), `uiAccentCssVars 缺少 ${v}`);
  }
  const page = client.slice(client.indexOf('const effectiveAccent = resolveUiAccent'), client.indexOf('const effectiveAccent = resolveUiAccent') + 900);
  assert.ok(page.includes('uiTheme === "glow"') && page.includes('uiAccentCssVars(effectiveAccent)'));
  assert.ok(page.includes('data-ui-accent') && page.includes('effectiveAccent'));
});

await test('6. 主题与色彩面板：经典仅 4 套旧配色，流光溢彩展示 12 套与完整 token 提示', async () => {
  const panel = client.slice(client.indexOf('function AppearancePanel('), client.indexOf('function AppearancePanel(') + 6000);
  assert.ok(panel.includes('UI_CLASSIC_ACCENT_IDS') || panel.includes('classicAccents'));
  assert.ok(panel.includes('isClassic') || panel.includes('uiTheme === "classic"'));
  assert.ok(panel.includes('经典主题保留原有 4 套配色'));
  assert.ok(panel.includes('12 套完整色系') || panel.includes('UI_ACCENTS.length'));
});

await test('7. 光晕收敛为跟随色系的三层柔光（略宽于豆包输入框），无大块渐变与渐变标题', async () => {
  const haloStart = client.lastIndexOf('.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme:hover {');
  const halo = client.slice(haloStart, haloStart + 600);
  assert.ok(halo.includes('border-color: var(--imqb-accent-outline);'));
  assert.ok(halo.includes('box-shadow: var(--imqb-hover-halo);'));
  assert.ok(client.includes('--imqb-hover-halo: 0 0 5px rgba(var(--imqb-halo-rgb, 11, 87, 208), 0.34), 0 0 14px 2px rgba(var(--imqb-halo-rgb, 11, 87, 208), 0.20), 0 0 24px 4px rgba(var(--imqb-halo-rgb, 11, 87, 208), 0.09);'));
  
  
  assert.ok(!halo.includes('68px') && !halo.includes('mask-composite') && !halo.includes('filter: blur'));
  assert.ok(client.includes('.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme::before,\n.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme::after { display: none; }'), '旧扫光伪元素必须关闭');
  const navStart = client.lastIndexOf('.imqb-pluginPage[data-ui-theme="glow"] .imqb-quicknav-btn:hover {');
  const nav = client.slice(navStart, navStart + 420);
  assert.ok(nav.includes('background: var(--imqb-accent-hover);') && nav.includes('box-shadow: inset 0 0 0 1px var(--imqb-accent-outline);'));
  const hero = css.slice(css.indexOf('.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-hero {'), css.indexOf('.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-hero {') + 200);
  assert.ok(hero.includes('background: #FFFFFF'));
  assert.ok(!css.includes('background-clip: text'), '不做渐变文字标题');
});

await test('8. 控件全面 token 化：开关、分段选择、输入框、面板、按钮、权限胶囊与文件树', async () => {
  assert.ok(css.includes('linear-gradient(110deg, var(--imqb-accent-1) 0%, var(--imqb-accent-2) 52%, var(--imqb-accent-3) 100%) !important'));
  assert.ok(css.includes('border-radius: var(--imqb-r-card);') && css.includes('border-radius: var(--imqb-r-panel);') && css.includes('border-radius: var(--imqb-r-control);'));
  assert.ok(css.includes('[role="tablist"]') && css.includes('[class*="_indicator"]') && css.includes('background: var(--imqb-accent-container) !important'));
  assert.ok(css.includes('background: var(--imqb-control-bg); color: var(--imqb-ink); font-size: 12.5px; line-height: 1.4;'), '知识库/文件树输入框应使用统一控件浅底');
  assert.ok(css.includes('.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-mode-btn[data-active="true"]'));
  assert.ok(css.includes('.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-form') && css.includes('border: 1px solid var(--imqb-line) !important;'));
  assert.ok(css.includes('.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-preview.is-classic .imqb-appearance-preview-card i:first-child { background: #17324E;'));
});

await test('9. 经典主题保护：v0.48 新规则全部限定在 glow，经典旧变量块保持不变', async () => {
  const newRules = css.slice(css.indexOf('/* 顶部机器人栏'), css.indexOf('@media (max-width: 760px)')).replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [...newRules.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((s) => s && !s.startsWith('@'));
  assert.ok(selectors.length > 40);
  for (const sel of selectors) {
    for (const part of sel.split(',').map((p) => p.trim()).filter(Boolean)) {
      assert.ok(part.includes('data-ui-theme="glow"'), `存在未限定 glow 的规则：${part}`);
    }
  }
  assert.ok(client.includes('--imqb-accent-1: #0B57D0;') && client.includes('--imqb-accent-2: #0B8FB0;') && client.includes('--imqb-accent-3: #00A884;'));
  assert.ok(client.includes('.imqb-pluginPage[data-ui-accent="ocean"] {') && client.includes('.imqb-pluginPage[data-ui-accent="mint"] {') && client.includes('.imqb-pluginPage[data-ui-accent="ice"] {'));
});

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.log(f.err?.stack || f.err); process.exit(1); }
