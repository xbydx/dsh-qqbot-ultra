// v0.35.0 测试：办公文件工具箱不再显示 Python 路径字段，后端自动查找可用 python3 / python
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}
console.log('\n== v0.35.0 办公文件工具箱隐藏 Python 路径 + 自动查找 Python 测试 ==');

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const officeMod = await import('./lib/extras/office-tools/index.js');

await test('1. 版本三处一致为 0.35.0', async () => {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    const { PLUGIN_VERSION } = await import('./lib/shared/plugin-version.js');
    assert.equal(pkg.version, '0.56.1');
    assert.equal(PLUGIN_VERSION, '0.56.1');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.56.1"'));
});

await test('2. 「办公文件工具箱」不再显示 Python 路径字段及其提示', async () => {
    const start = client.indexOf('subblock("办公文件工具箱"');
    const end = client.indexOf('features("怎么用"', start);
    const block = client.slice(start, end);
    assert.ok(!block.includes('Python 路径（留空用全局 pythonBin）'), '不应再出现 Python 路径标签');
    assert.ok(!block.includes('extrasText("officeTools", "pythonBin"'), '不应再渲染办公工具箱 Python 路径字段');
    assert.ok(!client.includes('id: "imqq-ex-officeTools-pythonBin"'), '不应残留 Python 路径输入框');
    assert.ok(!client.includes('需要本机 Python 装有 python-docx / openpyxl / python-pptx / pypdf / Pillow；缺库时会返回可读提示。'), '旧字段说明不应显示');
    // 说明文字仍在标题下，并且后面直接是图片上限/压缩质量配置
    assert.ok(block.indexOf('office-tools-desc') > 0 && block.indexOf('office-tools-desc') < block.indexOf('extrasNumber("officeTools", "maxFiles"'));
    assert.ok(block.includes('extrasNumber("officeTools", "maxFiles"') && block.includes('extrasNumber("officeTools", "imageQuality"'));
});

await test('3. 后端办公转换已完全内置 JS：不再导出 runPy / 不调用 Python', async () => {
    assert.equal(officeMod.runPy, undefined, '旧 runPy Python 入口应已移除');
    const src = readFileSync(new URL('./lib/extras/office-tools/index.js', import.meta.url), 'utf8');
    assert.ok(!src.includes('pythonBin'), '办公工具箱不应再读取 pythonBin');
    assert.ok(!src.includes('execFile'), '办公工具箱不应再启动 Python 子进程');
    assert.ok(src.includes("import('docx')") && src.includes("import('exceljs')") && src.includes("import('pptxgenjs')"));
});

await test('4. 内置图片转换（jimp + webp-wasm）：PNG→JPG 输出到独立目录且不覆盖原文件', async () => {
    const { mkdtempSync, writeFileSync, existsSync, rmSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const dir = mkdtempSync(join(tmpdir(), 'qqbot-office-img-'));
    try {
        const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082', 'hex');
        const srcPath = join(dir, 'in.png');
        writeFileSync(srcPath, png);
        const outDir = join(dir, 'out');
        const results = await officeMod.imageConvert({ outDir, imageQuality: 82 }, { file_path: srcPath, format: 'jpg' });
        assert.equal(results.length, 1);
        assert.ok(results[0].path && existsSync(results[0].path) && results[0].path.endsWith('.jpg'));
        assert.notEqual(results[0].path, srcPath, '不能覆盖原文件');
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
    for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
    process.exitCode = 1;
}
