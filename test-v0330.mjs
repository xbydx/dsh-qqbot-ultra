// v0.35.0 测试：办公文件工具箱不显示启用开关（固定默认开启），说明文字移到工具箱标题下方
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.35.0 办公文件工具箱隐藏开关 + 说明移到标题下测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const core = readFileSync(new URL('./lib/extras/core.js', import.meta.url), 'utf8');
const office = readFileSync(new URL('./lib/extras/office-tools/index.js', import.meta.url), 'utf8');

await test('1. 版本三处一致为 0.35.0', async () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.51.0');
    assert.equal(PLUGIN_VERSION, '0.51.0');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.51.0"'));
});

await test('2. 「图片与文件」不再显示「启用办公文件工具箱」开关', async () => {
    const mediaTheme = client.slice(client.indexOf('const mediaTheme = theme("media"'), client.indexOf('const ttsOn = extrasValue("tts", "enabled");'));
    assert.ok(mediaTheme.includes('subblock("办公文件工具箱"'));
    assert.ok(!client.includes('启用办公文件工具箱'), '不应再出现启用办公文件工具箱文案');
    assert.ok(!client.includes('extrasSwitch("officeTools", "enabled"'), '不应再渲染办公工具箱启用开关');
    assert.ok(!client.includes('key: "ex-officeTools-enabled"'), '不应残留旧开关');
});

await test('3. 说明文字直接放在「办公文件工具箱」标题下方、其他配置项上方', async () => {
    const start = client.indexOf('subblock("办公文件工具箱"');
    const end = client.indexOf('features("怎么用"', start);
    assert.ok(start > 0 && end > start);
    const block = client.slice(start, end);
    const descAt = block.indexOf('key: "office-tools-desc"');
    const textAt = block.indexOf('office_create 生成 Word/Excel/PPT/Markdown/CSV/HTML/TXT；pdf_tool 合并/拆分/提取/压缩/OCR；image_convert 批量压缩与格式转换。输出存到机器人独立 exports 目录，可 send:true 发回 QQ。');
    const maxFilesAt = block.indexOf('extrasNumber("officeTools", "maxFiles"');
    assert.ok(descAt > 0 && textAt > 0 && maxFilesAt > 0);
    assert.ok(descAt < maxFilesAt && textAt < maxFilesAt, '说明应在 MaxFiles 等配置项之前');
    assert.ok(!block.includes('extrasText("officeTools", "pythonBin"'), 'v0.35.0 起 Python 路径字段不再显示');
    assert.ok(block.includes('className: "imqb-cfg-hint", key: "office-tools-desc"'));
});

await test('4. 默认配置保持开启，且旧配置 enabled=false 也不会再关闭办公工具箱', async () => {
    assert.ok(client.includes('officeTools: { enabled: true, pythonBin: "", maxFiles: 10, imageQuality: 82 },'));
    assert.ok(core.includes("const alwaysRegistered = new Set(['translate', 'voiceDialog', 'usage', 'officeTools', 'ops']);"));
    assert.ok(!office.includes('if (!config.enabled)'), '办公工具箱模块不应再按 enabled=false 跳过注册');
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
    for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
    process.exitCode = 1;
}
