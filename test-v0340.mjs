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
    assert.equal(pkg.version, '0.51.0');
    assert.equal(PLUGIN_VERSION, '0.51.0');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.51.0"'));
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

await test('3. 后端自动查找 Python：配置缺失时回退到 python3 / python', async () => {
    const calls = [];
    const cfgs = [];
    const argv = [];
    const out = await officeMod.runPy({ pythonBin: 'missing-python-bin', timeoutMs: 1000 }, ['create'], async (bin, args) => {
        calls.push(bin);
        cfgs.push(args[0]);
        argv.push(args);
        if (bin === 'missing-python-bin') {
            const err = new Error('spawn missing-python-bin ENOENT');
            err.code = 'ENOENT';
            throw err;
        }
        return { stdout: 'log line\n{"ok":true,"format":"docx"}\n' };
    });
    assert.deepEqual(out, { ok: true, format: 'docx' });
    assert.equal(calls[0], 'missing-python-bin', '仍优先尝试配置的 pythonBin');
    assert.ok(calls.includes(process.platform === 'win32' ? 'python' : 'python3'), '应自动尝试平台默认 Python');
    assert.ok(cfgs.every((p) => p.endsWith('officetool.py')));
    assert.deepEqual(argv[0].slice(1), ['create']);
});

await test('4. 所有 Python 都找不到时返回可读中文提示', async () => {
    await assert.rejects(
        () => officeMod.runPy({ pythonBin: 'missing-a', timeoutMs: 1000 }, ['create'], async () => {
            const err = new Error('spawn ENOENT');
            err.code = 'ENOENT';
            throw err;
        }),
        /未找到可用的 Python（尝试过：missing-a.*）。请安装 Python 3/
    );
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) {
    for (const f of failures) console.error(`\n[${f.name}]\n`, f.err);
    process.exitCode = 1;
}
