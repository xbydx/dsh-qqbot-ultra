// v0.52.3 回归：环境依赖修复 + 「格式转换与解码」解码器模块
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import * as decoder from './lib/extras/decoder/index.js';
import { listDependencies, installDependencyAsync, classifyNpmFailure, isNpmNetworkError, dependencyDefinitions } from './lib/host/dependency-manager.js';
import { validateEditableConfigPatch } from './lib/runtime/config-routes.js';

let pass = 0; let fail = 0;
async function test(name, fn) {
    try { await fn(); pass += 1; console.log(`  ✅ ${name}`); }
    catch (err) { fail += 1; console.error(`  ❌ ${name}:`, err?.stack || err); }
}

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');

function makePdf(text) {
    const objs = [];
    objs.push('<< /Type /Catalog /Pages 2 0 R >>');
    objs.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>');
    const stream = `BT /F1 18 Tf 30 120 Td (${text.replace(/[()\\]/g, '\\$&')}) Tj ET`;
    objs.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
    objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
    let out = '%PDF-1.4\n'; const offsets = [0];
    objs.forEach((body, i) => { offsets.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
    const xref = Buffer.byteLength(out);
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objs.length; i += 1) out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(out, 'latin1');
}

function makeDocx(text) {
    return Buffer.from(zipSync({
        '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
        '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
        'word/document.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`),
    }));
}

const root = mkdtempSync(join(tmpdir(), 'qqbot-v0523-'));
const wsA = join(root, 'botA'); const wsB = join(root, 'botB');
const outA = join(root, 'outA'); const outB = join(root, 'outB');
mkdirSync(wsA, { recursive: true }); mkdirSync(wsB, { recursive: true });
const toolsA = []; const toolsB = [];
const ctxOf = (list) => ({ get: (k) => k === 'tools' ? { register: (d) => list.push(d) } : null, logger: { info() {}, warn() {} } });
const servicesA = {}; const servicesB = {};
const hA = await decoder.apply(ctxOf(toolsA), { dir: outA, workspace: wsA, downloads: wsA, botDataDir: wsA, knowledgeDir: wsA, maxMB: 5, imageQuality: 80 }, { toolSuffix: '', services: servicesA });
const hB = await decoder.apply(ctxOf(toolsB), { dir: outB, workspace: wsB, downloads: wsB, botDataDir: wsB, knowledgeDir: wsB, maxMB: 5, imageQuality: 80 }, { toolSuffix: '', services: servicesB });

console.log('== v0.52.3 环境依赖修复与解码器测试 ==');

await test('1. 工具注册：decoder_formats / decoder_convert / decoder_image / decoder_dedupe，服务注入', async () => {
    assert.deepEqual(toolsA.map((t) => t.name), ['decoder_formats', 'decoder_convert', 'decoder_image', 'decoder_dedupe']);
    assert.ok(servicesA.decoder && servicesA.decoder.outDir === outA);
    const r = await toolsA[0].execute({});
    assert.match(r.text, /【音频】/); assert.match(r.text, /【视频】/); assert.match(r.text, /【图片】/); assert.match(r.text, /【文档】/); assert.match(r.text, /【其他编码解码】/);
    assert.match(r.text, /webp-wasm/); assert.match(r.text, /silk-wasm\(MIT\)/); assert.match(r.text, /不耗 Token/);
});

await test('2. 环境依赖：silk-wasm 已内置且无安装按钮；puppeteer-core 安装为异步入口', async () => {
    const list = listDependencies({ appId: 'bot-test' });
    const silk = list.items.find((i) => i.id === 'silk-wasm');
    assert.equal(silk.status, 'ready'); assert.match(silk.detail, /已内置/); assert.equal(silk.installer, null);
    const defs = dependencyDefinitions();
    assert.equal(defs.find((d) => d.id === 'silk-wasm').installer, undefined);
    assert.equal(typeof installDependencyAsync, 'function');
    assert.match(classifyNpmFailure('npm error code E404'), /版本或包不存在/);
    assert.match(classifyNpmFailure('', { code: 'ETIMEDOUT' }), /网络超时/);
    assert.match(classifyNpmFailure('npm error code ERESOLVE'), /依赖冲突/);
    assert.equal(isNpmNetworkError('getaddrinfo ENOTFOUND registry.npmjs.org'), true);
    const noConfirm = await installDependencyAsync('rclone', { confirmed: false });
    assert.equal(noConfirm.ok, false); assert.equal(noConfirm.code, 'deps/confirm-required');
    const manual = await installDependencyAsync('python', { confirmed: true });
    assert.equal(manual.ok, false); assert.equal(manual.code, 'deps/manual');
    assert.match(manual.error, /无法由插件自动准备|仅中国移动云盘/);
    const ff = list.items.find((i) => i.id === 'ffmpeg-ffprobe');
    assert.equal(ff.status, 'ready'); assert.match(ff.detail, /外部安装可用/);
    assert.equal(ff.kind, 'external'); assert.equal(ff.installer.type, 'manual'); assert.notEqual(ff.installer.canAutoExec, true);
    const edge = list.items.find((i) => i.id === 'edge-tts');
    assert.equal(edge.status, 'ready'); assert.match(edge.detail, /已内置 msedge-tts/);
});

await test('3. 文本编码：Base64 / Hex / URL / JSON↔YAML / CSV↔JSON / MD↔HTML 且失败给中文', async () => {
    let r = await hA.service.convertText('你好 world', 'txt', 'base64');
    r = await hA.service.convertText(r.text, 'base64', 'txt'); assert.equal(r.text, '你好 world');
    r = await hA.service.convertText('abc', 'txt', 'hex'); assert.equal(r.text, '616263');
    r = await hA.service.convertText('616263', 'hex', 'txt'); assert.equal(r.text, 'abc');
    r = await hA.service.convertText('a b&c', 'txt', 'url'); r = await hA.service.convertText(r.text, 'url', 'txt'); assert.equal(r.text, 'a b&c');
    r = await hA.service.convertText('{"a":1}', 'json', 'yaml'); assert.match(r.text, /a: 1/);
    r = await hA.service.convertText(r.text, 'yaml', 'json'); assert.match(r.text, /"a": 1/);
    r = await hA.service.convertText('name,score\n小明,90\n小红,95', 'csv', 'json'); assert.equal(JSON.parse(r.text)[1].name, '小红');
    r = await hA.service.convertText('a,b\n1,2', 'csv', 'tsv'); assert.equal(r.text, 'a\tb\r\n1\t2');
    r = await hA.service.convertText(r.text, 'tsv', 'csv'); assert.equal(r.text, 'a,b\r\n1,2');
    r = await hA.service.convertText('# 标题\n\n正文', 'md', 'html'); assert.match(r.text, /<h1>标题<\/h1>/);
    r = await hA.service.convertText(r.text, 'html', 'md'); assert.match(r.text, /# 标题/);
    await assert.rejects(() => hA.service.convertText('{bad', 'json', 'yaml'), /JSON 解析失败/);
    await assert.rejects(() => hA.service.convertText('zz', 'hex', 'txt'), /Hex 内容无效/);
    await assert.rejects(() => hA.service.convertText('x', 'txt', 'totally-unknown'), /不支持的内置文本转换/);
});

await test('4. 图片转换：PNG→JPG 缩放 + WebP 编解码，输出独立目录且不覆盖原文件', async () => {
    const Jimp = (await import('jimp')).default;
    const src = join(wsA, 'pic.png'); await new Jimp(80, 40, 0x3366ccff).writeAsync(src);
    const r1 = await hA.service.convertFile(src, 'jpg', { max_side: 40, quality: 75 });
    assert.ok(existsSync(r1.output)); assert.match(r1.detail, /40x20/); assert.equal(r1.output.startsWith(outA), true);
    const r2 = await hA.service.convertFile(src, 'jpg', { max_side: 40 });
    assert.notEqual(r1.output, r2.output, '同名输出不得覆盖'); assert.equal(existsSync(src), true);
    const rw = await hA.service.convertFile(src, 'webp', { quality: 70 }); assert.ok(existsSync(rw.output));
    const rb = await hA.service.convertFile(rw.output, 'png'); assert.ok(existsSync(rb.output));
    assert.match(rb.output, /\.png$/);
});

await test('5. 音频：WAV↔SILK↔WAV、WAV→PCM、PCM→WAV 内置完成，不依赖 ffmpeg', async () => {
    const pcm = Buffer.alloc(24000 * 2);
    for (let i = 0; i < 24000; i += 1) pcm.writeInt16LE(Math.round(Math.sin(i / 8) * 4000), i * 2);
    const wav = join(wsA, 'tone.wav'); writeFileSync(wav, decoder.pcm16ToWav(pcm, 24000, 1));
    const silk = await hA.service.convertFile(wav, 'silk'); assert.ok(existsSync(silk.output)); assert.match(silk.output, /\.silk$/);
    const back = await hA.service.convertFile(silk.output, 'wav'); assert.ok(existsSync(back.output)); assert.ok(statSync(back.output).size > 1000);
    const p = await hA.service.convertFile(wav, 'pcm'); assert.equal(statSync(p.output).size, 48000);
    const w2 = await hA.service.convertFile(p.output, 'wav', { sample_rate: 16000 }); assert.ok(existsSync(w2.output));
    assert.match(readFileSync(w2.output).subarray(0, 4).toString('ascii'), /RIFF/);
});

await test('6. 文档：MD/HTML、DOCX→MD、PDF→TXT 内置完成；损坏文件中文报错', async () => {
    const pdfPath = join(wsA, 'demo.pdf'); writeFileSync(pdfPath, makePdf('Hello Decoder PDF'));
    const pr = await hA.service.convertFile(pdfPath, 'txt'); assert.match(readFileSync(pr.output, 'utf8'), /Hello Decoder PDF/);
    const docxPath = join(wsA, 'demo.docx'); writeFileSync(docxPath, makeDocx('Hello DOCX Decoder'));
    const dr = await hA.service.convertFile(docxPath, 'md'); assert.match(readFileSync(dr.output, 'utf8'), /Hello DOCX Decoder/);
    const badPdf = join(wsA, 'bad.pdf'); writeFileSync(badPdf, 'not a pdf');
    await assert.rejects(() => hA.service.convertFile(badPdf, 'txt'), /PDF 文本提取失败/);
    const badPng = join(wsA, 'bad.png'); writeFileSync(badPng, 'not an image');
    await assert.rejects(() => hA.service.convertFile(badPng, 'jpg'), /图片解码失败/);
});

await test('7. 安全隔离：跨机器人目录拒绝读取、外部目录拒绝、超限拒绝、不支持格式中文提示', async () => {
    const fileA = join(wsA, 'secret.txt'); writeFileSync(fileA, 'botA only');
    await assert.rejects(() => hB.service.convertFile(fileA, 'json'), /不在当前机器人允许的目录内/);
    await assert.rejects(() => hA.service.convertFile('/etc/hosts', 'txt'), /不在当前机器人允许的目录内/);
    const big = join(wsA, 'big.txt'); writeFileSync(big, 'x'.repeat(6 * 1024 * 1024));
    await assert.rejects(() => hA.service.convertFile(big, 'json'), /文件过大/);
    const weird = join(wsA, 'x.unknown'); writeFileSync(weird, 'x');
    await assert.rejects(() => hA.service.convertFile(weird, 'txt'), /不支持/);
});

await test('8. 配置白名单与设置页主题：decoder 字段通过校验并拒绝越界', async () => {
    const out = validateEditableConfigPatch({ extras: { decoder: { enabled: true, maxMB: 80, imageQuality: 90, ffmpegPath: '' } } });
    assert.equal(out.extras.decoder.maxMB, 80);
    assert.equal(out.extras.decoder.imageQuality, 90);
    assert.throws(() => validateEditableConfigPatch({ extras: { decoder: { maxMB: 999 } } }), /必须在/);
    assert.throws(() => validateEditableConfigPatch({ extras: { decoder: { imageQuality: 0 } } }), /必须在/);
    assert.ok(client.includes('{ id: "decoder", label: "格式转换与解码" }'));
    assert.ok(client.includes('const decoderTheme = theme("decoder", "格式转换与解码"'));
    assert.ok(client.includes('activeTheme === "decoder" ? decoderTheme'));
    assert.ok(client.includes('decoder: "格式转换与解码"'));
    assert.ok(client.includes('{ theme: "decoder"'));
    assert.ok(client.includes('DECODER_LIBS_UI'));
    assert.ok(client.includes('不额外耗 Token（本地转换）'));
    assert.ok(client.includes('已内置 · silk-wasm'));
    assert.ok(client.includes('const DEFAULT_EXTRAS') && client.includes('decoder: { enabled: true, maxMB: 50, imageQuality: 85, ffmpegPath: "", hotFolderEnabled: false, hotFolderDir: "", hotFolderTo: "txt", qrAutoScan: true }'));
});

await test('9. 旧入口收编：office image_convert 走内置 jimp 支持 webp，TTS/ASR 使用内置 silk 加载器', async () => {
    const { imageConvert } = await import('./lib/extras/office-tools/index.js');
    const Jimp = (await import('jimp')).default;
    const src = join(wsA, 'legacy.png'); await new Jimp(30, 30, 0x00ff00ff).writeAsync(src);
    const res = await imageConvert({ outDir: outA, pythonBin: 'no-such-python', maxFiles: 5, imageQuality: 80, timeoutMs: 20000 }, { file_path: src, format: 'webp', max_side: 20, quality: 70 });
    assert.equal(res.length, 1); assert.ok(!res[0].error, res[0].error); assert.ok(existsSync(res[0].path)); assert.match(res[0].path, /\.webp$/);
    const tts = readFileSync(new URL('./lib/extras/tts/index.js', import.meta.url), 'utf8');
    const asr = readFileSync(new URL('./lib/extras/asr/index.js', import.meta.url), 'utf8');
    assert.ok(tts.includes("import('../decoder/silk.js')") && !tts.includes("import('silk-wasm')"));
    assert.ok(asr.includes("import('../decoder/silk.js')") && !asr.includes("import('silk-wasm')"));
});

console.log(`结果：${pass} 项通过，${fail} 项失败`);
if (fail) process.exit(1);
