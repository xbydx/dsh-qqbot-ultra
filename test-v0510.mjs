// v0.52.0：功能依赖环境治理 + 设置页悬停泛光 + 验收素材支撑测试
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const { listDependencies, dependencyDefinitions, installDependency, DEPENDENCY_GROUPS } = await import('./lib/host/dependency-manager.js');
const { createRepairContext, repairItem } = await import('./lib/repair/engine.js');
const { locateChrome } = await import('./lib/extras/video/browser-kit.mjs');

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log('  ✅ ' + name); }
    catch (err) { failures.push({ name, err }); console.log('  ❌ ' + name); }
}
console.log('\n== v0.52.0 依赖治理与悬停泛光测试 ==');

await test('1. 版本 0.52.0，内置依赖 puppeteer-core / silk-wasm 写入 package.json', async () => {
    assert.equal(pkg.version, '0.56.1');
    assert.equal(pkg.dependencies['puppeteer-core'], '^26.3.0');
    assert.equal(pkg.dependencies['silk-wasm'], '^3.7.1');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.56.1";'));
});

await test('2. 依赖目录覆盖内置组件 / 系统引擎 / Python 库 / 第三方服务，每项都有用途、影响功能与影响范围', async () => {
    const defs = dependencyDefinitions();
    assert.deepEqual(DEPENDENCY_GROUPS.map((g) => g.id), ['bundled', 'system', 'services']);
    assert.ok(defs.length >= 20, `依赖项应覆盖全部功能，实际 ${defs.length}`);
    for (const d of defs) {
        assert.ok(d.id && d.name && d.group && d.kind && d.why && d.impact, `依赖 ${d.id} 缺少说明字段`);
        assert.ok(Array.isArray(d.requiredBy) && d.requiredBy.length > 0, `依赖 ${d.id} 未标注影响功能`);
    }
    const ids = new Set(defs.map((d) => d.id));
    for (const id of ['core-sdk', 'silk-wasm', 'ffmpeg-ffprobe', 'edge-tts', 'tesseract-ocr', 'image-tools', 'document-tools', 'media-decoders', 'puppeteer-core', 'cloud-scripts', 'mail-builtin', 'python', 'chromium', 'rclone',
        'svc-qq', 'svc-llm', 'svc-vision', 'svc-tts', 'svc-asr', 'svc-imagegen', 'svc-web', 'svc-drives']) {
        assert.ok(ids.has(id), `缺少依赖项 ${id}`);
    }
    // 旧的外部 Python 库/系统 ffmpeg 依赖项已移除或改写为「已内置」
    for (const removed of ['py-pillow', 'py-numpy', 'py-docx', 'py-openpyxl', 'py-pptx', 'py-pypdf', 'py-pymupdf', 'py-pytesseract', 'py-cmcloud', 'ffmpeg', 'ffprobe', 'tesseract']) {
        assert.ok(!ids.has(removed), `旧的需手动安装依赖项 ${removed} 应已移除`);
    }
    const defsById = new Map(defs.map((d) => [d.id, d]));
    for (const builtinId of ['edge-tts', 'tesseract-ocr', 'image-tools', 'document-tools', 'media-decoders']) {
        assert.equal(defsById.get(builtinId).kind, 'bundled', `${builtinId} 应为已内置`);
        assert.equal(defsById.get(builtinId).installer, undefined, `${builtinId} 不应要求安装`);
    }
    const ffDef = defsById.get('ffmpeg-ffprobe');
    assert.equal(ffDef.kind, 'external', 'FFmpeg 已改为外部安装');
    assert.equal(ffDef.group, 'system');
    assert.equal(ffDef.installer.type, 'manual');
    assert.notEqual(ffDef.installer.canAutoExec, true);
    assert.match(ffDef.installer.command, /winget|brew|apt-get/);
});

await test('3. 依赖检测返回汇总和逐项状态（只读，不安装、不修改系统）', async () => {
    const out = listDependencies({ appId: '1001', appSecret: 'fake' });
    assert.ok(out.generatedAt);
    assert.equal(out.summary.total, out.items.length);
    assert.equal(out.summary.ready + out.summary.missing + out.summary.unconfigured, out.summary.total);
    for (const it of out.items) {
        assert.ok(['ready', 'missing', 'unconfigured'].includes(it.status), `非法状态 ${it.status}`);
        assert.ok(typeof it.detail === 'string' && it.detail.length > 0);
        if (it.status === 'missing' && it.kind === 'external') assert.ok(it.installer, `待安装依赖 ${it.id} 必须提供安装说明/动作`);
        if (it.installer) assert.ok(it.installer.type && it.installer.command, `依赖 ${it.id} 安装信息不完整`);
    }
    assert.ok(out.summary.bundled >= 10 && out.summary.service >= 7);
});

await test('4. 外部依赖未确认绝不安: 未 confirmed 直接拒绝，系统级依赖永不自动执行', async () => {
    const blocked = installDependency('chromium', { confirmed: false, config: {} });
    assert.equal(blocked.ok, false);
    assert.equal(blocked.code, 'deps/confirm-required');
    const missingFlag = installDependency('chromium', { confirmed: 'yes', config: {} });
    assert.equal(missingFlag.code, 'deps/confirm-required');
    // 已移除的旧 Python 库依赖 id 不应再存在
    const removed = installDependency('py-pymupdf', { confirmed: true, config: {} });
    assert.equal(removed.code, 'deps/unknown');
    const pyManual = installDependency('python', { confirmed: true, config: {} });
    assert.equal(pyManual.ok, false);
    assert.equal(pyManual.code, 'deps/manual');
    const chromeAsync = installDependency('chromium', { confirmed: true, config: {} });
    assert.equal(chromeAsync.code, 'deps/async-required');
    const rcloneAsync = installDependency('rclone', { confirmed: true, config: {} });
    assert.equal(rcloneAsync.code, 'deps/async-required');
    const ffManual = installDependency('ffmpeg-ffprobe', { confirmed: true, config: {} });
    assert.equal(ffManual.code, 'deps/manual');
    assert.match(ffManual.error, /无法由插件自动准备|安装/);
    const unknown = installDependency('not-exist', { confirmed: true, config: {} });
    assert.equal(unknown.code, 'deps/unknown');
});

await test('5. 修复引擎不再对内置图片库执行 pip 安装；任何外部 pip 仍需确认', async () => {
    let ran = false;
    const ctx = createRepairContext({
        config: { appId: '1001', extras: { tts: { provider: 'edge' } } }, appId: '1001', allowPipInstall: true,
        execProbe: async (cmd, args) => { if ((args ?? []).includes('install')) { ran = true; return { ok: true, output: 'Successfully installed' }; } return { ok: true, output: 'Python 3.11' }; },
    });
    const out = await repairItem('env.pillow', ctx);
    assert.equal(ran, false, '内置图片库修复绝不能执行 pip install');
    assert.equal(out.repair.ok, true);
    const rpc = readFileSync(new URL('./lib/host/repair-rpc.js', import.meta.url), 'utf8');
    assert.ok(rpc.includes('repair/confirm-required'));
    assert.ok(rpc.includes('payload?.confirmed === true'));
    assert.ok(!rpc.includes("'env.pillow': 'Pillow'"), '不应再把 Pillow 列为需要 pip 安装的外部项');
});

await test('6. 设置页所有可点击选项卡/按钮 hover 复用大框同款三层外圈柔光', async () => {
    assert.ok(client.includes('--imqb-hover-halo: 0 0 5px rgba(var(--imqb-halo-rgb, 11, 87, 208), 0.34), 0 0 14px 2px rgba(var(--imqb-halo-rgb, 11, 87, 208), 0.20), 0 0 24px 4px rgba(var(--imqb-halo-rgb, 11, 87, 208), 0.09);'));
    assert.ok(client.includes('.imqb-pluginPage.imqb-pluginPage.imqb-pluginPage button:not(:disabled):not([role="switch"]):hover,'));
    assert.ok(client.includes('.imqb-pluginPage [role="tab"]:not([aria-disabled="true"]):hover,'));
    assert.ok(client.includes('.imqb-pluginPage [role="button"]:not([aria-disabled="true"]):hover,'));
    assert.ok(client.includes('box-shadow: var(--imqb-hover-halo) !important;'));
    // 大框本身也用同一个变量，保证颜色/柔和度/扩散范围完全一致
    const frameStart = client.lastIndexOf('.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme:hover');
    const frameRule = client.slice(frameStart, frameStart + 700);
    assert.ok(frameRule.includes('box-shadow: var(--imqb-hover-halo);'));
    // 用 top 替代 hover transform，避免 .imqb-theme 成为 fixed 弹框的包含块导致弹框随滚动跑出视口
    assert.ok(frameRule.includes('top: -1px'));
    assert.ok(client.includes('position: relative; top: 0; isolation: isolate;'));
    // 经典主题也注入 halo 色
    assert.ok(client.includes('{ "--imqb-halo-rgb": findUiAccent(effectiveAccent).tokens.haloRgb }'));
});

await test('7. 设置页新增「运行环境与依赖」栏目、顶部状态条与安装确认框文案', async () => {
    assert.ok(client.includes('{ id: "deps", label: "运行环境与依赖" }'));
    assert.ok(client.includes('const depsTheme = theme("deps", "运行环境与依赖"'));
    assert.ok(client.includes('activeTheme === "deps" ? depsTheme'));
    assert.ok(client.includes('function DependenciesPanel({ appId })'));
    assert.ok(client.includes('function DependencyStatusBar({ appId, onOpen })'));
    assert.ok(client.includes('function ConfirmInstallDialog('));
    for (const s of ['准备什么', '为什么需要', '影响范围', '自动准备兜底', '外部安装', '纯 JS/WASM 能力已全部内置', 'deps.install', 'DEPS_METHODS', '已就绪', '未就绪', '待配置', '已内置', '第三方服务']) {
        assert.ok(client.includes(s), `设置页缺少依赖治理文案/标识：${s}`);
    }
    assert.ok(client.includes('theme: "deps", label: "运行环境与依赖'));
});

await test('8. 代码动画视频自动探测本机 Chromium/Chrome（不再写死 macOS 路径）', async () => {
    const bk = readFileSync(new URL('./lib/extras/video/browser-kit.mjs', import.meta.url), 'utf8');
    assert.ok(bk.includes('export function locateChrome()'));
    assert.ok(bk.includes('CHROME_PATH'));
    assert.ok(bk.includes('executablePath: locateChrome()'));
    const found = locateChrome();
    assert.ok(typeof found === 'string' && found.length > 0);
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
    for (const f of failures) console.error(`\n[FAIL] ${f.name}\n`, f.err);
    process.exit(1);
}
