// v0.52.0 测试：顶部栏目条重做 + 取消夸克网盘独立栏目，网盘接入统一归入存储并支持下载到本地
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
  catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.52.0 栏目条 + 网盘归入存储与下载测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const protocolSrc = readFileSync(new URL('./lib/shared/rpc-protocol.js', import.meta.url), 'utf8');
const rpcSrc = readFileSync(new URL('./lib/host/knowledge-rpc.js', import.meta.url), 'utf8');

await test('1. 版本三处一致为 0.52.0，顶部栏目移除夸克网盘独立项', async () => {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
  assert.equal(pkg.version, '0.52.0');
  assert.equal(PLUGIN_VERSION, '0.52.0');
  assert.ok(client.includes('const PLUGIN_VERSION = "0.52.0";'));
  const ids = [...client.match(/QQ_THEME_IDS = \[([^\]]+)\]/)[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  assert.equal(ids.length, 27);
  assert.equal(ids[ids.length - 1], 'backup');
  assert.ok(!ids.includes('quark'));
  const nav = client.slice(client.indexOf('const QQ_THEME_NAV = ['), client.indexOf('];', client.indexOf('const QQ_THEME_NAV = [')));
  assert.ok(!nav.includes('夸克网盘'));
  assert.ok(!client.includes('theme("quark"'));
  assert.ok(!client.includes('quarkTheme'));
  assert.ok(!client.includes('quarkOnly'));
});

await test('2. 顶部栏目条改为白底细线横条，取消高饱和渐变胶囊选中', async () => {
  const start = client.lastIndexOf('.imqb-pluginPage[data-ui-theme="glow"] .imqb-quicknav {');
  const nav = client.slice(start, start + 1600);
  assert.ok(nav.includes('border: 0; border-bottom: 1px solid var(--imqb-line); border-radius: 0;'));
  assert.ok(nav.includes('background: #FFFFFF;'));
  assert.ok(!nav.includes('border-radius: 999px'));
  const activeStart = client.lastIndexOf('.imqb-pluginPage[data-ui-theme="glow"] .imqb-quicknav-btn.is-active {');
  const active = client.slice(activeStart, activeStart + 700);
  assert.ok(active.includes('background: var(--imqb-accent-container);'));
  assert.ok(active.includes('color: var(--imqb-accent-on-container);'));
  assert.ok(active.includes('linear-gradient(90deg, var(--imqb-accent-1), var(--imqb-accent-2))'));
  assert.ok(!client.includes('linear-gradient(115deg, var(--imqb-accent-1) 0%, var(--imqb-accent-2) 62%, var(--imqb-accent-3) 100%);'), '旧高饱和选中渐变应移除');
  assert.ok(!client.includes('linear-gradient(110deg, var(--imqb-accent-1) 0%, var(--imqb-accent-2) 56%, var(--imqb-accent-3) 100%);'), '旧高饱和选中渐变应移除');
});

await test('3. 所有网盘接入归入「存储与缓存清理中心」，文件与知识库不再有网盘入口', async () => {
  const pro = client.slice(client.indexOf('const proTheme = theme("pro"'), client.indexOf('const lifeTheme = theme("life"'));
  assert.ok(pro.includes('subblock("存储与缓存清理中心"'));
  assert.ok(pro.includes('"网盘接入与下载"'));
  assert.ok(pro.includes('知识库目录的 drive-downloads 文件夹'));
  assert.ok(pro.includes('(0, react.createElement)(KnowledgePanel, { key: "drive-panel", appId: storageAppId, driveOnly: true })'));
  const files = client.slice(client.indexOf('const filesTheme = theme("files"'), client.indexOf('const videoTheme = theme("video"'));
  assert.ok(!files.includes('driveOnly: true'));
  assert.ok(!files.includes('subblock("网盘接入'));
  const idx = client.slice(client.indexOf('const SETTINGS_SEARCH_INDEX = ['), client.indexOf('function SettingsSearch('));
  assert.ok(idx.includes('{ theme: "pro", label: "存储与缓存清理中心（数据存储位置 / 网盘接入 / 缓存清理）"'));
  assert.ok(idx.includes('夸克网盘 quark'));
  assert.ok(!idx.includes('{ theme: "quark"'));
  assert.ok(!idx.includes('section: "网盘接入"'));
});

await test('4. 夸克网盘作为存储区网盘类型保留：官方授权 + 浏览 + 下载到本地', async () => {
  assert.ok(client.includes('allProviders'));
  assert.ok(client.includes('{ id: "quark", label: "夸克网盘（官方 Skill 授权 · 可浏览下载）"'));
  assert.ok(client.includes('const providers = allProviders;'));
  assert.ok(client.includes('const visibleDrives = drivesInfo?.drives ?? [];'));
  assert.ok(client.includes('driveForm.provider === "quark" ? quarkAuthBox() : null'));
  assert.ok(client.includes('const downloadFromDrive = async (entry) => {'));
  assert.ok(client.includes('KNOWLEDGE_METHODS.drivesDownload'));
  assert.ok(client.includes('下载到本地'));
});

await test('5. RPC drives.download：保存到知识库目录 drive-downloads，重名自动追加序号', async () => {
  assert.ok(protocolSrc.includes("drivesDownload: 'drives.download'"));
  assert.ok(rpcSrc.includes("method === 'drives.download'"));
  const { createKnowledgeRpcHandler } = await import('./lib/host/knowledge-rpc.js');
  const root = mkdtempSync(join(tmpdir(), 'qqbot-drive-download-'));
  try {
    const kbDir = join(root, 'kb');
    const src = join(root, 'src');
    mkdirSync(kbDir, { recursive: true });
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, '资料.txt'), '网盘下载到本地测试内容');
    const handler = createKnowledgeRpcHandler({ appId: 'bot-x', extras: { knowledge: { dir: kbDir } } }, {});
    const saved = await handler('drives.save', { appId: 'bot-x', provider: 'local', name: '本地盘', target: src });
    const id = saved.value.drive.id;
    const first = await handler('drives.download', { appId: 'bot-x', id, path: '资料.txt', filename: '资料.txt' });
    assert.equal(first.ok, true, JSON.stringify(first));
    assert.equal(first.value.filename, '资料.txt');
    assert.equal(first.value.path, join(kbDir, 'drive-downloads', '资料.txt'));
    assert.equal(readFileSync(first.value.path, 'utf8'), '网盘下载到本地测试内容');
    const second = await handler('drives.download', { appId: 'bot-x', id, path: '资料.txt', filename: '资料.txt' });
    assert.equal(second.ok, true, JSON.stringify(second));
    assert.equal(second.value.filename, '资料-1.txt');
    assert.ok(existsSync(second.value.path));
    const missing = await handler('drives.download', { appId: 'bot-x', id: 'nope', path: '资料.txt' });
    assert.equal(missing.ok, false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

await test('6. 诊断修复面板序号与流光进度条：超过 20 项不退化，进度条使用主题强调色', async () => {
  assert.ok(client.includes('0x3251 + n - 21'), '21–35 应继续使用带圈序号');
  assert.ok(client.includes('0x32B1 + n - 36'), '36–50 应继续使用带圈序号');
  const idx = client.indexOf('.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-bar-fill {');
  assert.ok(idx > 0, '应存在流光主题的进度条覆盖样式');
  const rule = client.slice(idx, idx + 420);
  assert.ok(rule.includes('linear-gradient(90deg, var(--imqb-accent-1)'));
  assert.ok(rule.includes('var(--imqb-accent-2)'));
  assert.ok(rule.includes('var(--imqb-accent-3)'));
  const stepIdx = client.indexOf('.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-step-no {');
  assert.ok(stepIdx > 0 && client.slice(stepIdx, stepIdx + 180).includes('min-width: 26px'));
});

await test('7. 主题与色彩卡片：流光选中描边改为柔和渐变淡入，预览柔化，圆点恢复正圆', async () => {
  const start = client.lastIndexOf('.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-theme,\n.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-color {');
  assert.ok(start > 0);
  const seg = client.slice(start, start + 6000);
  assert.ok(seg.includes('.imqb-appearance-theme::before {'), '应有渐变描边遮罩叠层');
  assert.ok(seg.includes('opacity: 0; transition: opacity 0.34s ease;'), '描边叠层应渐隐渐显');
  assert.ok(seg.includes('.imqb-appearance-theme:hover::before { opacity: 0.6; }'));
  assert.ok(seg.includes('.imqb-appearance-theme.is-active::before { opacity: 1; }'));
  assert.ok(seg.includes('radial-gradient(120% 115% at 100% 100%'), '预览底应为柔光而非整块底色');
  assert.ok(seg.includes('corner-shape: round;'), '圆点应覆盖宿主超椭圆角');
  assert.ok(!seg.includes('border-color: var(--imqb-accent-1); background: #FFFFFF;\n  box-shadow: 0 0 0 4px var(--imqb-accent-soft)'), '选中卡片不应再用高饱和实线描边');
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) { for (const f of failures) console.error(f.err?.stack || f.err); process.exit(1); }
