// v0.52.5：全面内置化（图片/文档/OCR/TTS 等）+ FFmpeg 改为外部安装 + 三平台适配 + 自动准备兜底 + 解码器栏目
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, statSync, rmSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

let passed = 0; const failures = [];
async function test(name, fn) {
  try { await fn(); passed += 1; console.log('  ✅ ' + name); }
  catch (err) { failures.push({ name, err }); console.log('  ❌ ' + name + ': ' + (err?.message ?? err)); }
}
import { platformDataDir, resolveFfmpegPath, resolveFfprobePath, probeTool, managedToolsDir, platformTag } from './lib/shared/runtime-tools.js';
import { listDependencies, dependencyDefinitions, installDependency, installDependencyAsync, DEPENDENCY_GROUPS } from './lib/host/dependency-manager.js';
import { DECODER_GROUPS, DECODER_LIBRARIES } from './lib/extras/decoder/index.js';
import { ocrImageBuffer } from './lib/shared/ocr.js';
import { extractTextFromFile, extractPdfText } from './lib/shared/doc-text.js';

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
console.log('\n== v0.52.5 全面内置化 + 三端适配测试 ==');

await test('1. 三平台数据目录与外部 FFmpeg 探测：QQBOT_HOME 覆盖、系统 ffmpeg/ffprobe 可用且可执行', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qqbot-rt-'));
  try {
    const old = process.env.QQBOT_HOME;
    process.env.QQBOT_HOME = dir;
    assert.equal(platformDataDir('x'), dir);
    if (old === undefined) delete process.env.QQBOT_HOME; else process.env.QQBOT_HOME = old;
    assert.ok(existsSync(managedToolsDir()));
    assert.match(platformTag(), /^(win32|darwin|linux)-(x64|arm64|ia32|arm)$/);
    const ff = resolveFfmpegPath(); const fp = resolveFfprobePath();
    assert.ok(ff && existsSync(ff), '外部安装的 ffmpeg 应可解析');
    assert.ok(fp && existsSync(fp), '外部安装的 ffprobe 应可解析');
    if (process.platform !== 'win32') assert.ok((statSync(ff).mode & 0o111) !== 0, 'POSIX 下 ffmpeg 应可执行');
    const v = probeTool(ff, ['-version']);
    assert.equal(v.ok, true); assert.match(v.out, /ffmpeg version/i);
    const vp = probeTool(fp, ['-version']);
    assert.equal(vp.ok, true); assert.match(vp.out, /ffprobe version/i);
    // 内置依赖写在 package.json；FFmpeg / FFprobe 已按要求改为外部安装，不再出现在依赖中
    for (const dep of ['msedge-tts', 'tesseract.js', 'pdfjs-dist', 'jimp', 'gifenc', '@napi-rs/canvas', '@puppeteer/browsers', 'docx', 'exceljs', 'pptxgenjs', 'pdf-lib', 'tar']) {
      assert.ok(pkg.dependencies[dep], `package.json 缺少内置依赖 ${dep}`);
    }
    for (const removed of ['@ffmpeg-installer/ffmpeg', '@ffprobe-installer/ffprobe']) {
      assert.equal(pkg.dependencies[removed], undefined, `FFmpeg 已改为外部安装，package.json 不应再包含 ${removed}`);
    }
    const rtSrc = readFileSync(new URL('./lib/shared/runtime-tools.js', import.meta.url), 'utf8');
    assert.ok(!rtSrc.includes('@ffmpeg-installer') && !rtSrc.includes('@ffprobe-installer'), 'runtime-tools 不应再回退 npm 内置 FFmpeg 包');
    const decSrc = readFileSync(new URL('./lib/extras/decoder/index.js', import.meta.url), 'utf8');
    const rtHintSrc = readFileSync(new URL('./lib/shared/runtime-tools.js', import.meta.url), 'utf8');
    assert.ok(decSrc.includes('未检测到外部安装的 FFmpeg') && (decSrc.includes('ffmpegInstallHint') || decSrc.includes('winget')) && rtHintSrc.includes('winget') && rtHintSrc.includes('brew') && rtHintSrc.includes('apt-get'), '缺席 ffmpeg 时应给三平台中文安装指引');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

await test('2. 环境依赖：分组为 已内置/自动准备兜底/第三方服务，内置项全就绪且无死按钮', async () => {
  assert.deepEqual(DEPENDENCY_GROUPS.map((g) => g.id), ['bundled', 'system', 'services']);
  const list = listDependencies({ appId: '10086', appSecret: 'fake' });
  const byId = Object.fromEntries(list.items.map((i) => [i.id, i]));
  for (const id of ['core-sdk', 'silk-wasm', 'edge-tts', 'tesseract-ocr', 'image-tools', 'document-tools', 'media-decoders', 'puppeteer-core', 'cloud-scripts', 'mail-builtin']) {
    const it = byId[id];
    assert.ok(it, `缺少内置项 ${id}`);
    assert.equal(it.kind, 'bundled');
    assert.equal(it.status, 'ready', `${id} 应已内置就绪：${it.detail}`);
    assert.equal(it.installer, null, `${id} 不应出现安装按钮`);
  }
  // FFmpeg 已按要求改为外部安装项：manual 指引、不自动下载
  const ffItem = byId['ffmpeg-ffprobe'];
  assert.ok(ffItem, '缺少 FFmpeg 外部依赖项');
  assert.equal(ffItem.kind, 'external'); assert.equal(ffItem.group, 'system');
  assert.equal(ffItem.status, 'ready', `外部 FFmpeg 应探测就绪：${ffItem.detail}`);
  assert.ok(ffItem.detail.includes('外部安装可用'));
  assert.equal(ffItem.installer.type, 'manual'); assert.notEqual(ffItem.installer.canAutoExec, true);
  assert.match(ffItem.installer.command, /winget|brew|apt-get/);
  assert.ok(byId['edge-tts'].detail.includes('msedge-tts'));
  assert.ok(!dependencyDefinitions().some((d) => /^py-/.test(d.id)), '不应再保留需手动安装的 Python 库项');
  const chromeDef = dependencyDefinitions().find((d) => d.id === 'chromium');
  const rcloneDef = dependencyDefinitions().find((d) => d.id === 'rclone');
  assert.equal(chromeDef.installer.canAutoExec, true); assert.equal(chromeDef.installer.type, 'chrome');
  assert.equal(rcloneDef.installer.canAutoExec, true); assert.equal(rcloneDef.installer.type, 'rclone');
  const pyDef = dependencyDefinitions().find((d) => d.id === 'python');
  assert.equal(pyDef.kind, 'external'); assert.equal(pyDef.installer.type, 'manual'); assert.notEqual(pyDef.installer.canAutoExec, true);
  assert.match(pyDef.why, /仅中国移动云盘/);
  const manual = await installDependencyAsync('python', { confirmed: true });
  assert.equal(manual.ok, false); assert.equal(manual.code, 'deps/manual'); assert.match(manual.error, /仅中国移动云盘|无法由插件自动准备/);
  const ffManual = await installDependencyAsync('ffmpeg-ffprobe', { confirmed: true });
  assert.equal(ffManual.ok, false); assert.equal(ffManual.code, 'deps/manual');
  assert.match(ffManual.error, /无法由插件自动准备|安装/);
  const unconfirmed = await installDependencyAsync('rclone', { confirmed: false });
  assert.equal(unconfirmed.ok, false); assert.equal(unconfirmed.code, 'deps/confirm-required');
  assert.equal(installDependency('chromium', { confirmed: true }).code, 'deps/async-required');
});

await test('3. 解码器模块：纯 JS/WASM 条目标注已内置，FFmpeg 音频/视频条目标注外部安装；许可证含说明；客户端无 pip 文案', async () => {
  const flat = DECODER_GROUPS.flatMap((g) => g.items || []);
  assert.ok(flat.length >= 10);
  for (const it of flat) {
    if (it.external) {
      assert.equal(it.builtin, false, `${it.id} 应标记为非内置（FFmpeg 外部依赖）`);
      assert.match(it.fallback, /FFmpeg/);
    } else {
      assert.equal(it.builtin, true, `${it.id} 应为内置`);
    }
  }
  assert.deepEqual(flat.filter((it) => it.external).map((it) => it.id).sort(), ['audio-other', 'video-transcode']);
  const decStart = client.indexOf('const DECODER_GROUPS_UI = [');
  const decEnd = client.indexOf('const decoderUiItem =', decStart);
  const decUi = client.slice(decStart, decEnd);
  assert.match(decUi, /已内置/);
  assert.match(decUi, /外部安装 · 需本机安装 FFmpeg/);
  assert.ok(!decUi.includes('@ffmpeg-installer'), '解码器 UI 不应再宣传内置 @ffmpeg-installer');
  assert.match(decUi, /pdfjs-dist/);
  assert.match(decUi, /tesseract\.js/);
  const libs = DECODER_LIBRARIES.map((l) => JSON.stringify(l)).join('\n');
  assert.match(libs, /GPL-3\.0/);
  assert.match(libs, /ffmpeg\.org/);
  assert.match(libs, /pdfjs-dist/);
  assert.match(libs, /tesseract\.js/);
  assert.ok(!client.includes('pip install --user pillow') && !client.includes('pip install --user edge-tts'), '设置页不应再引导 pip 安装');
  assert.ok(client.includes('已内置') && client.includes('自动准备兜底') && client.includes('未就绪'));
  assert.ok(client.includes('格式转换、OCR、语音合成、文档处理等纯 JS/WASM 能力已全部内置'));
  assert.ok(client.includes('FFmpeg / FFprobe 已按要求改为外部安装'));
  assert.ok(!client.includes('@ffmpeg-installer') && !client.includes('@ffprobe-installer'), '设置页不应再引用内置 FFmpeg npm 包');
});

await test('4. 内置 OCR（tesseract.js + 本地语言包）识别图片文字', async () => {
  const { createCanvas } = await import('@napi-rs/canvas');
  const canvas = createCanvas(420, 140);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 420, 140);
  ctx.fillStyle = '#000000'; ctx.font = 'bold 64px sans-serif'; ctx.fillText('HELLO 123', 24, 95);
  const res = await ocrImageBuffer(canvas.toBuffer('image/png'), { lang: 'eng' });
  assert.equal(typeof res, 'string');
  assert.match(res.replace(/\s+/g, ' '), /HELLO\s*123/i);
});

await test('5. 内置文档解析：PDF（pdf-lib 生成 → pdfjs-dist 提取）与 DOCX（docx 生成 → mammoth 提取）', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qqbot-doc-'));
  try {
    const { PDFDocument, StandardFonts } = await import('pdf-lib');
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([400, 200]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    page.drawText('HELLO PDF 456', { x: 40, y: 100, size: 20, font });
    const pdfBuf = Buffer.from(await pdf.save());
    const r = await extractPdfText(pdfBuf, {});
    assert.match(r.text, /HELLO PDF 456/);
    const { Document, Packer, Paragraph, TextRun } = await import('docx');
    const doc = new Document({ sections: [{ children: [new Paragraph({ children: [new TextRun('你好 DOCX 789')] })] }] });
    const docxBuf = Buffer.from(await Packer.toBuffer(doc));
    const docxPath = join(dir, 'a.docx'); writeFileSync(docxPath, docxBuf);
    const t = await extractTextFromFile(docxPath, {});
    assert.match(t, /你好 DOCX 789/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

await test('6. 内置图片/视频辅助：GIF 编码、QC 帧检查、环境音床 WAV 合成不依赖 Python', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qqbot-media-'));
  try {
    const Jimp = (await import('jimp')).default;
    const img = new Jimp(64, 64, 0xffffffff);
    const frame0 = join(dir, '00000.jpg'); await img.clone().getBufferAsync('image/jpeg').then((b) => writeFileSync(frame0, b));
    await new Promise((r) => setTimeout(r, 30));
    const frame1 = join(dir, '00001.jpg'); await new Jimp(64, 64, 0x000000ff).getBufferAsync('image/jpeg').then((b) => writeFileSync(frame1, b));
    const { qcFrames, synthAudioBed } = await import('./lib/extras/video/video-helpers.mjs');
    const qc = await qcFrames(dir, 30);
    assert.equal(qc.ok, true); assert.equal(qc.frames, 2); assert.equal(typeof qc.blackSec, 'number');
    const wav = join(dir, 'bed.wav');
    const bed = synthAudioBed(1, [], wav);
    assert.ok(existsSync(wav)); assert.equal(readFileSync(wav).slice(0, 4).toString(), 'RIFF'); assert.equal(bed.peakDb, -1.5);
    const { convertToGif, imageHashes } = await import('./lib/extras/sticker/index.js');
    const gif = join(dir, 'x.gif');
    await convertToGif(frame0, gif, {});
    assert.equal(readFileSync(gif).slice(0, 6).toString(), 'GIF89a');
    const h = await imageHashes({}, frame0);
    assert.match(h.dhash, /^[0-9a-f]{16}$/); assert.match(h.ahash, /^[0-9a-f]{16}$/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

await test('7. 诊断脚本：内置项状态为 ok、外部 FFmpeg 可用，且不再检查 Pillow/edge-tts 命令', async () => {
  const { runDiagnostics } = await import('./lib/host/diagnostics.js');
  const r = runDiagnostics({ appId: 'diag-v0525', extras: {} });
  const map = Object.fromEntries(r.items.map((i) => [i.id, i]));
  assert.equal(map.pillow.status, 'ok'); assert.match(map.pillow.detail, /已内置/);
  assert.equal(map.ffmpeg.status, 'ok'); assert.match(map.ffmpeg.detail, /外部安装可用/);
  assert.ok(['ok', 'info'].includes(map.python.status), 'Python 为可选兜底，状态不应为 fail');
  const src = readFileSync(new URL('./lib/host/diagnostics.js', import.meta.url), 'utf8');
  assert.ok(!src.includes('import PIL') && !src.includes('edge-tts'), '诊断不应再探测 Pillow / edge-tts 外部命令');
});

await test('8. 设置页折叠接线：主题卡片可折叠（aria-expanded / data-collapsed），接入全部折叠/展开与全局搜索自动展开', async () => {
  for (const token of [
    'className: "imqb-theme-toggle"',
    '"aria-expanded": collapsed ? "false" : "true"',
    '"data-collapsed": collapsed ? "true" : "false"',
    '"data-theme-collapse": "all"',
    '"data-theme-collapse": "none"',
    '全部折叠', '全部展开',
    'window.localStorage.setItem("imqb-theme-collapsed:" + hit.theme, "0")',
    'window.dispatchEvent(new CustomEvent("imqb-theme-collapse"',
    'const decoderTheme = theme("decoder", "格式转换与解码"',
    'activeTheme === "decoder" ? decoderTheme',
  ]) assert.ok(client.includes(token), `缺少折叠/搜索接线：${token}`);
  // 解码器主题使用 ThemeSection（独立可折叠主题卡片）
  const start = client.indexOf('const decoderTheme = theme("decoder"');
  assert.ok(start > 0);
  const seg = client.slice(start, start + 800);
  assert.match(seg, /theme\("decoder", "格式转换与解码"/);
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length) { for (const f of failures) console.error(`\n[FAIL] ${f.name}\n`, f.err); process.exitCode = 1; }
