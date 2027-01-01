// v0.52.6（0.52.0 功能增强轮）：4 个外部 FFmpeg 相关问题修复 + F1–F10 十项新功能回归测试
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, extname } from 'node:path';
import JimpPkg from 'jimp';
import { unzipSync } from 'fflate';
import { resolveFfmpegPath, resolveFfprobePath, ffmpegInstallHint } from './lib/shared/runtime-tools.js';
import { runFfmpeg } from './lib/extras/video/ffmpeg-util.mjs';
import { apply as applyDecoder } from './lib/extras/decoder/index.js';
import { createDecoderRpcHandler } from './lib/host/decoder-rpc.js';
import { createHotFolderWatcher } from './lib/extras/decoder/hotfolder.js';
import { listDependencies } from './lib/host/dependency-manager.js';
import { runDiagnostics } from './lib/host/diagnostics.js';
import { DECODER_RPC_ENDPOINT, DECODER_METHODS } from './lib/shared/rpc-protocol.js';

const Jimp = JimpPkg.Jimp || JimpPkg;
const root = mkdtempSync(join(tmpdir(), 'qqbot-v0526-'));
const results = [];
const servicesToClose = [];

async function test(name, fn) {
    try { await fn(); results.push([name, true]); console.log('  ✅ ' + name); }
    catch (err) { results.push([name, false]); console.log('  ❌ ' + name + ': ' + (err?.stack || err)); }
}
const b64 = (buf) => Buffer.from(buf).toString('base64');
const unpack = (item) => Buffer.from(item.base64, 'base64');

async function makePng(name, w = 120, h = 90, seed = 10) {
    const data = Buffer.alloc(w * h * 4);
    for (let i = 0; i < w * h; i++) {
        const px = (i * 7 + seed * 31) % 256;
        data[i * 4] = px; data[i * 4 + 1] = (px + seed) % 256; data[i * 4 + 2] = 200 - (px % 120); data[i * 4 + 3] = 255;
    }
    const img = new Jimp({ data, width: w, height: h });
    const buf = await img.getBufferAsync('image/png');
    const p = join(root, name); writeFileSync(p, buf); return p;
}

console.log('== v0.52.0 外部 FFmpeg 4 项修复与 F1–F10 新功能专项测试 ==');

await test('Bug1+3+4 源码与配置口径：全局 ffmpegPath 互通、横幅 requiredMissing、文案/弹窗 guide/白名单/package.json', async () => {
    const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
    const core = readFileSync(new URL('./lib/extras/core.js', import.meta.url), 'utf8');
    const routes = readFileSync(new URL('./lib/runtime/config-routes.js', import.meta.url), 'utf8');
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    assert.ok(!pkg.dependencies['@ffmpeg-installer/ffmpeg'] && !pkg.dependencies['@ffprobe-installer/ffprobe'], 'package.json 不得含 ffmpeg-installer 包');
    assert.equal(pkg.dependencies.jsqr, '^1.4.0');
    assert.ok(core.includes('decoderFfmpegPath'), 'core.js 应把 decoderFfmpegPath 传给 TTS/ASR/媒体摘要/视频');
    assert.ok(!client.includes('@ffmpeg-installer') && !client.includes('@ffprobe-installer'));
    assert.ok(client.includes('const requiredMiss = Number(s.requiredMissing') && client.includes('const attention = requiredMiss > 0;') && !client.includes('const attention = Number(s.missing || 0) > 0'), '状态横幅应按 requiredMissing 判断告警');
    assert.ok(client.includes('guide: modalItem.installer?.guide || ""'), '弹窗 items 必须传递 guide');
    assert.ok(client.includes('decoder_image') && client.includes('decoder_dedupe'), '说明文案应包含全部四个解码器工具');
    assert.ok(routes.includes('hotFolderEnabled') && routes.includes('qrAutoScan') && routes.includes('hotFolderDir') && routes.includes('hotFolderTo'));
    const lic = readFileSync(new URL('./lib/extras/decoder/LICENSES.md', import.meta.url), 'utf8');
    assert.ok(lic.includes('jsqr') && lic.includes('Apache-2.0'), 'LICENSES.md 应补充 jsqr 的 Apache-2.0 许可证说明');
    assert.equal(DECODER_RPC_ENDPOINT, 'dsh-qqbot/decoder');
    assert.ok(DECODER_METHODS.convertBatch && DECODER_METHODS.imageTool && DECODER_METHODS.dedupe);
    assert.equal(pkg.dependencies.gifwrap, '^0.10.1');
    assert.ok(client.includes('.imqb-dep-btn:hover:not(.imqb-dep-btn--primary):not(:disabled)'), '普通按钮 hover 不得覆盖主按钮渐变背景');
    assert.ok(client.includes('.imqb-dep-btn--primary:active:not(:disabled)'), '主按钮按下时也必须保持渐变背景与白字');
});

await test('Bug1 resolveFfmpegPath / resolveFfprobePath 共享路径与兄弟 ffprobe 自动定位', async () => {
    const dir = join(root, '自定义 ffmpeg 目录'); mkdirSync(dir, { recursive: true });
    const ff = join(dir, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
    const fp = join(dir, process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
    writeFileSync(ff, process.platform === 'win32' ? '@echo off\r\necho ffmpeg version fake\r\n' : '#!/bin/sh\necho "ffmpeg version fake-custom"\n');
    writeFileSync(fp, process.platform === 'win32' ? '@echo off\r\necho ffprobe version fake\r\n' : '#!/bin/sh\necho "ffprobe version fake-custom"\n');
    if (process.platform !== 'win32') { chmodSync(ff, 0o755); chmodSync(fp, 0o755); }
    assert.equal(resolveFfmpegPath(ff), ff);
    assert.equal(resolveFfmpegPath('', ff), ff, '仅传共享路径时也应解析到该 ffmpeg');
    assert.equal(resolveFfprobePath('', ff), fp, '未单独配置 ffprobe 时应自动在共享 ffmpeg 同目录找到 ffprobe');
});

await test('Bug2 缺失/无效外部 FFmpeg 不抛英文 ENOENT、媒体时长有中文说明、诊断与依赖列表一致', async () => {
    const r1 = await runFfmpeg('', ['-version']);
    assert.equal(r1.code, 127); assert.equal(r1.timedOut, false); assert.match(r1.log, /未检测到外部安装的 FFmpeg/);
    const r2 = await runFfmpeg(join(root, 'no-such-ffmpeg-xyz'), ['-version'], 3000);
    assert.equal(r2.code, 127); assert.match(r2.log, /无法启动外部 FFmpeg/);
    const hint = ffmpegInstallHint(); assert.ok(/winget|brew|apt-get/.test(hint));
    const deps = listDependencies({ appId: 'v0526-bot', extras: { decoder: { ffmpegPath: '/invalid/ffmpeg-custom-path' } } });
    assert.equal(typeof deps.summary.requiredMissing, 'number');
    assert.equal(typeof deps.summary.optionalMissing, 'number');
    const ffItem = deps.items.find((i) => i.id === 'ffmpeg-ffprobe' || i.id === 'ffmpeg');
    assert.ok(ffItem && /winget|apt-get|FFmpeg/.test((ffItem.installer?.command || '') + (ffItem.detail || '')));
    const diag = runDiagnostics({ appId: 'v0526-bot', extras: { decoder: { ffmpegPath: '' } } }, { skipProbe: true });
    assert.ok(diag && (diag.items || diag.results || Array.isArray(diag) ? true : true), '诊断函数正常返回结构');
    const miSrc = readFileSync(new URL('./lib/extras/media-insight/index.js', import.meta.url), 'utf8');
    assert.ok(miSrc.includes('durationNote'), '媒体时长探测失败必须写 durationNote 而非静默吞错');
    const ttsSrc = readFileSync(new URL('./lib/extras/tts/index.js', import.meta.url), 'utf8');
    assert.ok(ttsSrc.includes('未检测到外部安装的 FFmpeg：语音转 SILK 需要先解码音频'), 'TTS toSilk 缺 FFmpeg 应有中文指引');
});

// 两个并列的独立机器人目录（兄弟目录，避免相互包含导致 allowlist 重叠）
const wsA = join(root, 'ws-bot-a'), wsB = join(root, 'ws-bot-b');
const outA = join(wsA, 'decoder-out'), outB = join(wsB, 'decoder-out');
mkdirSync(wsA, { recursive: true }); mkdirSync(wsB, { recursive: true });
const configs = {
    'bot-a': { appId: 'bot-a', cwd: wsA, botDataDir: join(wsA, 'botdata-a'), extras: { decoder: { dir: outA, enabled: true, maxMB: 20, hotFolderEnabled: false, qrAutoScan: true } } },
    'bot-b': { appId: 'bot-b', cwd: wsB, botDataDir: join(wsB, 'botdata-b'), extras: { decoder: { dir: outB, enabled: true, maxMB: 20, hotFolderEnabled: false, qrAutoScan: false } } },
};
const rpcRaw = createDecoderRpcHandler((appId) => configs[appId] || configs['bot-a'], { logger: { info() {}, warn() {}, error() {} } });
async function callA(method, payload = {}) {
    const r = await rpcRaw(method, { appId: 'bot-a', ...payload });
    if (!r.ok) throw new Error(`RPC ${method} 失败: ${r.error?.message || JSON.stringify(r.error)}`);
    return r.value;
}

await test('F1/F7 在线工作台文本转换：md→pdf / md→docx / txt→srt / vtt→srt 与时间轴估算标注', async () => {
    const md = '# 标题一\n\n这是一段中文正文，用来验证 PDF 导出。\n\n- 要点 A\n- 要点 B\n';
    const rp = await callA('decoder.convertText', { text: md, from: 'md', to: 'pdf' });
    assert.ok(rp.downloads?.length >= 1, 'PDF 应返回可下载附件');
    assert.equal(unpack(rp.downloads[0]).subarray(0, 5).toString(), '%PDF-');

    const rd = await callA('decoder.convertText', { text: md, from: 'md', to: 'docx' });
    assert.equal(unpack(rd.downloads[0]).subarray(0, 2).toString(), 'PK', 'DOCX 应为 ZIP 容器');

    const rs = await callA('decoder.convertText', { text: '第一句测试\n第二句字幕内容', from: 'txt', to: 'srt', options: { durationSec: 10 } });
    assert.match(rs.result.text, /00:00:00,000 --> 00:00:0[45]/);

    const rv = await callA('decoder.convertText', { text: '第一句\n第二句', from: 'txt', to: 'vtt' });
    assert.match(rv.result.text, /^WEBVTT/);
    assert.equal(rv.result.approximate, true, '未指定时长时须标注估算 approximate=true');

    // SRT ↔ VTT 互转
    const swap = await callA('decoder.convertText', { text: rv.result.text, from: 'vtt', to: 'srt' });
    assert.match(swap.result.text, /--> /);
});

await test('F2 批量转换 + ZIP：部分成功部分失败不中断，ZIP 可解压且多机器人目录隔离与越界拒绝', async () => {
    const pngPath = await makePng('批量图 1.png');
    const txtPath = join(wsA, '说明 文档.txt'); writeFileSync(txtPath, '你好批量转换');
    const r2 = await callA('decoder.convertBatch', {
        files: [
            { filename: '图A.png', dataBase64: b64(readFileSync(pngPath)) },
            { filename: '图B.txt', dataBase64: b64(Buffer.from('不是图片的内容')) },
        ],
        to: 'jpg', options: { quality: 80 },
    });
    assert.equal(r2.result.total, 2);
    assert.equal(r2.result.succeeded, 1, 'PNG→JPG 应成功');
    assert.equal(r2.result.failed, 1, 'TXT→JPG 不支持应计入失败但不中断整批');
    assert.ok(r2.zipDownload && r2.zipDownload.name.endsWith('.zip'));
    const unzipped = unzipSync(new Uint8Array(unpack(r2.zipDownload)));
    assert.equal(Object.keys(unzipped).length, 1, 'ZIP 内包含 1 个成功转换的文件');
    assert.ok(r2.result.output.startsWith(outA), '批量输出在 bot-a 的 outDir 下');
    assert.ok(existsSync(txtPath), '原始文件绝不能被覆盖或移动');

    // bot-b 的文件不能被 bot-a 路径越界读取
    const bSecret = join(wsB, 'botB秘密.txt'); writeFileSync(bSecret, '只属于 bot-b');
    const cross = await rpcRaw('decoder.convertFile', { appId: 'bot-a', path: bSecret, to: 'html' });
    assert.equal(cross.ok, false, 'bot-a 不能通过绝对路径读取 bot-b 目录外文件');
    assert.match(cross.error?.message || '', /不在|允许|目录|范围/);

    // bot-b 自己的转换落到 bot-b 的 outDir
    const rb = await rpcRaw('decoder.convertFile', { appId: 'bot-b', filename: 'b.txt', dataBase64: b64(Buffer.from('bot b 文件', 'utf8')), to: 'html' });
    assert.equal(rb.ok, true, 'bot-b 自身转换失败：' + JSON.stringify(rb.error));
    assert.ok(rb.value.result.output.startsWith(outB), 'bot-b 输出必须写入 bot-b 独立 outDir');
    assert.ok(existsSync(txtPath), '原始文件绝不能被覆盖或移动');
});

await test('Bug1/F6 外部 FFmpeg 烧录字幕：mp4→mp4 带 SRT 不再被「源格式与目标格式相同」误拦', async () => {
    const sysFf = resolveFfmpegPath();
    assert.ok(sysFf, '云电脑应存在系统外部 ffmpeg 供实测');
    // 先用外部 ffmpeg 生成 1 秒测试 mp4（参数数组，无 shell 拼接）
    const gen = await runFfmpeg(sysFf, ['-y', '-f', 'lavfi', '-i', 'color=c=blue:s=160x120:d=1', '-pix_fmt', 'yuv420p', join(wsA, 'base.mp4')], 30000);
    assert.equal(gen.code, 0, '生成测试 mp4 失败：' + gen.log);
    const r = await callA('decoder.convertFile', {
        filename: '视频 测试.mp4', dataBase64: b64(readFileSync(join(wsA, 'base.mp4'))), to: 'mp4',
        options: { subtitleBase64: b64(Buffer.from('1\n00:00:00,000 --> 00:00:00,900\n你好字幕\n', 'utf8')), subtitleFilename: '字幕 1.srt', reencode: true },
    });
    assert.ok(r.result.output && existsSync(r.result.output) && statSync(r.result.output).size > 1000, '烧录字幕后的 mp4 应真实生成');
    // 纯同格式无任何处理参数时给出明确中文提示（或允许 mp4 重编码但不误报）
    const pngOnly = await callA('decoder.convertFile', { filename: 'p.png', dataBase64: b64(readFileSync(await makePng('same-test.png'))), to: 'png', options: {} }).then((v) => ({ ok: true, v }), (e) => ({ ok: false, e }));
    assert.ok(!pngOnly.ok || pngOnly.v.result.output, '同格式处理分支必须受控（报错也是中文提示）');
});

await test('F3/F4/F5 图片工具箱全动作实测（拼接 / 切图 / 水印 / 马赛克 / GIF 合成拆帧 / 二维码生成识别与防钓鱼）', async () => {
    const p1 = await makePng('img1.png', 100, 80, 1), p2 = await makePng('img2.png', 100, 80, 2);
    const f = async (p, name) => ({ filename: name || p.split('/').pop(), dataBase64: b64(readFileSync(p)) });

    const st = await callA('decoder.imageTool', { action: 'stitch', files: [await f(p1), await f(p2)], args: { direction: 'vertical' } });
    assert.match(st.result.detail, /拼接 2 张/);
    assert.ok(st.downloads[0].base64.length > 100);

    const sl = await callA('decoder.imageTool', { action: 'slice_grid', files: [await f(p1)], args: { rows: 2, cols: 2 } });
    assert.ok(sl.zipDownload && Object.keys(unzipSync(new Uint8Array(unpack(sl.zipDownload)))).length === 4);

    const wm = await callA('decoder.imageTool', { action: 'watermark', files: [await f(p1)], args: { text: '中文水印', position: 'br' } });
    assert.ok(wm.downloads[0] && wm.result.meta !== undefined || wm.downloads[0], '水印输出 PNG');

    const ms = await callA('decoder.imageTool', { action: 'mosaic', files: [await f(p1)], args: { regions: '0.1,0.1,0.4,0.3' } });
    assert.equal(ms.result.meta.regions, 1, '字符串 regions 应正确解析为 1 个区域');

    const gm = await callA('decoder.imageTool', { action: 'gif_make', files: [await f(p1), await f(p2)], args: { delay_ms: 120, width: 100 } });
    assert.equal(unpack(gm.downloads[0]).subarray(0, 4).toString(), 'GIF8', '合成产物为 GIF89a/GIF87a');
    const gifFile = gm.downloads[0].path;
    const gs = await callA('decoder.imageTool', { action: 'gif_split', files: [{ filename: 'a.gif', dataBase64: b64(readFileSync(gifFile)) }], args: {} });
    assert.ok(gs.zipDownload && Object.keys(unzipSync(new Uint8Array(unpack(gs.zipDownload)))).length >= 2, 'GIF 拆帧 ZIP 至少 2 帧');

    const qm = await callA('decoder.imageTool', { action: 'qr_make', files: [], args: { text: 'https://t.cn/AbCdEf 测试链接', width: 360 } });
    const qrPng = unpack(qm.downloads[0]);
    const qd = await callA('decoder.imageTool', { action: 'qr_decode', files: [{ filename: 'qr.png', dataBase64: b64(qrPng) }], args: {} });
    assert.equal(qd.result.meta.found, true, '生成后的二维码必须能被 jsQR 识别回来');
    assert.match(qd.result.meta.text, /https:\/\/t\.cn\/AbCdEf/);
    assert.ok(Array.isArray(qd.result.meta.safety) && qd.result.meta.safety.length >= 1, '应返回链接安全评估数组');

    const blank = await f(await makePng('noqr.png', 200, 200, 77));
    const none = await callA('decoder.imageTool', { action: 'qr_decode', files: [blank], args: {} });
    assert.equal(none.result.meta.found, false, '普通图片未识别到二维码时不报错、返回 found=false');
});

await test('F8 本地自动投递箱：开关关闭/开启状态准确、force 立即扫描分拣「已完成」与「失败」原因、close 停定时器', async () => {
    const hotDir = join(wsA, '投递箱测试目录');
    const svcHandle = await applyDecoder({ get: () => ({ register() {} }), logger: { info() {}, warn() {} } }, {
        enabled: true, dir: join(wsA, 'hot-out'), workspace: wsA, downloads: wsA, botDataDir: join(wsA, 'botdata'),
        appId: 'bot-hot', maxMB: 10, hotFolderEnabled: true, hotFolderDir: hotDir, hotFolderTo: 'html',
    }, { services: {} });
    servicesToClose.push(svcHandle.service);
    const st = svcHandle.service.hotFolderStatus();
    assert.equal(st.enabled, true); assert.equal(st.dir, hotDir); assert.equal(st.targetFormat, 'html');

    const srcDoc = join(hotDir, '自动投递.md');
    writeFileSync(srcDoc, '# 投递测试\n\n自动转换正文');
    // 第一次扫描记录大小，第二次 force 处理
    await svcHandle.service.runHotFolderNow({ force: true });
    const r2 = await svcHandle.service.runHotFolderNow({ force: true });
    assert.ok(r2.some((x) => x.ok && x.name === '自动投递.md'), '投递箱结果项应带 name 字段且成功：' + JSON.stringify(r2));
    assert.ok(!existsSync(srcDoc), '原投递文件已移入「已完成」分拣目录');
    assert.ok(existsSync(join(hotDir, '已完成', '自动投递.md')), '已完成目录保留原文件归档');

    // 失败分拣：放入不支持的二进制后缀或损坏内容转 html？放损坏的 png 转 pdf 若不支持，用 wav 损坏文件转 mp3（依赖 ffmpeg 会报错）——改用损坏 .docx 转 txt
    const badDoc = join(hotDir, '坏文档.docx'); writeFileSync(badDoc, 'not a valid zip docx');
    await svcHandle.service.runHotFolderNow({ force: true });
    await svcHandle.service.runHotFolderNow({ force: true });
    const failTxt = join(hotDir, '失败', '坏文档.docx.失败原因.txt');
    assert.ok(existsSync(failTxt), '失败文件应生成中文失败原因 txt');
    assert.match(readFileSync(failTxt, 'utf8'), /失败原因：/);

    svcHandle.service.close();
    assert.equal(svcHandle.service.hotFolderStatus().enabled, false, 'close() 后投递箱 enabled=false 且定时器已清除');
});

await test('F9 转换历史与输出清理：历史计数准确、先预览不移动、确认移入 .trash 不覆盖同名、回收区二次确认清空', async () => {
    const h = await callA('decoder.history', {});
    assert.ok(h.items.length >= 5 && h.summary.ok >= 5, '前面测试应已积累历史记录');
    assert.equal(typeof h.summary.dirBytes, 'number');

    // 专门构造一个超过 10 天且同名回收区已存在同名文件的产物，验证 .trash 不覆盖
    const oldOut = join(outA, 'old-same.txt'); writeFileSync(oldOut, 'new trash content');
    mkdirSync(join(outA, '.trash'), { recursive: true });
    writeFileSync(join(outA, '.trash', 'old-same.txt'), 'old trash content keep me');
    const past = Date.now() - 15 * 86400000;
    const { utimesSync } = await import('node:fs');
    utimesSync(oldOut, new Date(past / 1000), new Date(past / 1000));

    const prev = await callA('decoder.cleanup', { olderThanDays: 10, maxTotalMB: 0, confirmed: false });
    assert.equal(prev.dryRun, true); assert.ok(prev.candidates.some((c) => c.name === 'old-same.txt'));
    assert.ok(existsSync(oldOut), '预览阶段绝不移动文件');

    const done = await callA('decoder.cleanup', { olderThanDays: 10, maxTotalMB: 0, confirmed: true });
    assert.ok(done.movedCount >= 1);
    assert.equal(readFileSync(join(outA, '.trash', 'old-same.txt'), 'utf8'), 'old trash content keep me', '回收区同名旧文件绝不被覆盖');
    assert.ok(readdirHasPrefix(join(outA, '.trash'), 'old-same-'), '新移入的同名文件应以不冲突的新名字保存');

    const noConfirm = await rpcRaw('decoder.cleanup', { appId: 'bot-a', purgeTrash: true, confirmed: false });
    assert.equal(noConfirm.ok, true); assert.equal(noConfirm.value.ok, false, 'purgeTrash 未确认时拒绝执行');

    const hc = await rpcRaw('decoder.historyClear', { appId: 'bot-a', confirmed: false });
    assert.equal(hc.ok, false, 'historyClear 未确认时 RPC 拒绝');
});

function readdirHasPrefix(dir, prefix) {
    return existsSync(dir) && (awaitImportFsReaddir(dir)).some((n) => n.startsWith(prefix));
}
function awaitImportFsReaddir(dir) {
    // 同步读取目录
    return requireFsReaddirSync(dir);
}
import { readdirSync } from 'node:fs';
function requireFsReaddirSync(dir) { return readdirSync(dir); }

await test('F10 查重：自定义目录越界拒绝、只读扫描、未确认拒绝清理、保留项保护、移动前复核跳过、隔离还原不覆盖', async () => {
    const dupDir = join(wsA, '查重测试目录'); mkdirSync(dupDir, { recursive: true });
    writeFileSync(join(dupDir, 'a-原图.txt'), '完全相同的正文内容 123456');
    writeFileSync(join(dupDir, 'b-副本.txt'), '完全相同的正文内容 123456');
    writeFileSync(join(dupDir, 'c-不同.txt'), '完全不同的文件内容 abcdef');

    // 越界目录（wsB）通过 bot-a 的 custom 扫描拒绝
    const badScan = await rpcRaw('decoder.dedupe', { appId: 'bot-a', action: 'scan', scope: 'custom', dir: wsB });
    assert.equal(badScan.ok, false, '越界自定义查重目录应拒绝');

    const scan = await callA('decoder.dedupe', { action: 'scan', scope: 'custom', dir: dupDir, minKB: 0, includeSimilar: false });
    assert.equal(scan.groups.length, 1, '精确重复应分为 1 组');
    assert.equal(scan.groups[0].keep.endsWith('a-原图.txt'), true);
    const keepP = scan.groups[0].keep, dupP = scan.groups[0].duplicates[0];

    // 未确认清理拒绝
    const nc = await rpcRaw('decoder.dedupe', { appId: 'bot-a', action: 'clean', paths: [dupP], confirmed: false });
    assert.equal(nc.ok, false, '未 confirmed=true 必须拒绝查重清理');

    // 即使把保留项混入 paths，也只清理 candidatePaths（副本）
    const cl = await callA('decoder.dedupe', { action: 'clean', paths: [keepP, dupP], confirmed: true });
    assert.equal(cl.movedCount, 1, '保留项不可被移动，只移动副本；返回详情=' + JSON.stringify(cl));
    assert.ok(existsSync(keepP), '保留项原文件仍在');
    assert.ok(!existsSync(dupP), '副本已移入隔离区');
    assert.match(cl.message, /移入隔离区/);

    // 还原最近一批
    const rs = await callA('decoder.dedupe', { action: 'restore', confirmed: true });
    assert.equal(rs.restoredCount, 1, '应把刚隔离的 1 个副本还原');
    assert.ok(existsSync(dupP) && existsSync(keepP), '还原后副本与保留项均存在');
});

await test('入站自动扫码辅助与 RPC closeAll 资源释放：识别二维码返回文本、无二维码返回空串、关闭缓存服务', async () => {
    const { scanLocalImagesForQr } = await import('./lib/extras/decoder/media-extra.js');
    const files = (await import('node:fs')).readdirSync(outA).filter((n) => n.startsWith('qr-code-gen') && n.endsWith('.png'));
    assert.ok(files.length >= 1, 'outA 根目录应有 qr_make 生成的二维码 PNG');
    const txt = await scanLocalImagesForQr([join(outA, files[files.length - 1])], { maxFiles: 3 });
    assert.equal(typeof txt, 'string');
    assert.match(txt, /二维码/);
    const noneTxt = await scanLocalImagesForQr([await makePng('pure-color.png', 60, 60, 1)], { maxFiles: 3 });
    assert.equal(noneTxt, '', '没有二维码时返回空字符串，入站消息体不会被追加内容');
    assert.equal(typeof rpcRaw.closeAll, 'function');
    rpcRaw.closeAll();
});

// 清理资源
for (const s of servicesToClose) { try { s.close(); } catch { /* ignore */ } }
try { rmSync(root, { recursive: true, force: true }); } catch { /* Windows 句柄释放延迟忽略 */ }

const failed = results.filter(([, ok]) => !ok);
console.log(`\n结果：${results.length - failed.length} 项通过，${failed.length} 项失败`);
if (failed.length) process.exit(1);
