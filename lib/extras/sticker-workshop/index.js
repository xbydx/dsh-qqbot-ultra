/**
 * sticker-workshop — 表情包生成工坊：把文生图 / 图片加字 / 转 GIF / 打标签入库串成一键工作流。
 * 复用 imagegen 与 sticker 模块的导出函数，数据目录由 core 传入解析后的配置。
 */
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { expandHome, textOutput } from '../common.js';
import { resolveSettings as resolveImagegenSettings, generateImage, addText, toGif } from '../imagegen/index.js';
import { resolveSettings as resolveStickerSettings, addSticker } from '../sticker/index.js';

export const name = 'qqbot-sticker-workshop';
export const inject = ['tools'];

export function resolveSettings(config = {}) {
  const r = config && typeof config === 'object' ? config : {};
  return {
    imagegen: resolveImagegenSettings(r.imagegen ?? {}),
    sticker: resolveStickerSettings(r.sticker ?? {}),
    defaultToGif: r.defaultToGif === true,
    autoSave: r.autoSave === true,
    sendByDefault: r.sendByDefault === true,
  };
}

export async function makeSticker(cfg, args = {}) {
  let imagePath = '';
  let generated = false;
  if (args.source_image || args.image_path) {
    imagePath = resolve(expandHome(args.source_image || args.image_path));
    if (!existsSync(imagePath)) throw new Error(`找不到源图片：${imagePath}`);
  } else if (args.prompt) {
    const gen = await generateImage(cfg.imagegen, { prompt: args.prompt, size: args.size || '512x512', negative_prompt: args.negative_prompt, seed: args.seed, save_as: args.save_as });
    imagePath = gen.path;
    generated = true;
  } else {
    throw new Error('sticker_make 需要 prompt（AI 生成底图）或 source_image（已有图片）');
  }
  const steps = [generated ? `生成底图 ${imagePath}` : `使用原图 ${imagePath}`];
  if (args.text) {
    const added = await addText(cfg.imagegen, { image_path: imagePath, text: args.text, position: args.position || 'bottom', font_size: args.font_size, color: args.color, stroke: args.stroke, output_name: args.output_name });
    imagePath = added.path;
    steps.push(`加字完成 ${imagePath}`);
  }
  const shouldGif = args.to_gif === true || (args.to_gif === undefined && cfg.defaultToGif);
  if (shouldGif) {
    const g = await toGif(cfg.imagegen, { image_path: imagePath, output_name: args.output_name, max_side: args.max_side || 512 });
    imagePath = g.path;
    steps.push(`转为 GIF ${imagePath}`);
  }
  let saved = null;
  const shouldSave = args.save === true || (args.save === undefined && (cfg.autoSave || args.name || args.save_to_library === true));
  if (shouldSave) {
    const stickerCfg = { ...cfg.sticker, autoLabel: false };
    const before = new Set();
    const r = await addSticker(stickerCfg, {
      path: imagePath,
      name: args.name || args.emotion || undefined,
      emotion: args.emotion || args.name || undefined,
      scene: args.scene || undefined,
      tags: args.tags,
      note: args.note || '表情包生成工坊',
      convert_to_gif: false,
      force: args.force === true,
    });
    if (r?.status === 'similar' && r.similar?.length) {
      saved = { status: 'similar', similar: r.similar.map((s) => ({ id: s.item.id, name: s.item.name, similarity: s.similarity })) };
    } else if (r?.item) {
      saved = { status: r.updated ? 'updated' : 'added', item: r.item, autoLabeled: r.autoLabeled, labelError: r.labelError || '' };
      steps.push(`已入库表情包：${r.item.name || r.item.id}（${r.updated ? '更新' : '新增'}）`);
    }
  }
  return { imagePath, steps, saved };
}

export const apply = (ctx, config = {}, deps = {}) => {
  const cfg = resolveSettings(config);
  const registry = ctx.get('tools');
  registry.register({
    name: 'sticker_make',
    description: 'One-step sticker workshop: generate a meme/sticker image from a prompt (or use an existing image), optionally add caption text, convert to GIF, then label and save it into THIS bot\'s sticker library. Returns the sticker file path; use qqbot_send_file to send it, or set send=true to send directly to this chat.',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: {
        prompt: { type: 'string', description: 'Image description for AI generation (subject, expression, style)' },
        source_image: { type: 'string', description: 'Existing image path instead of generating' },
        text: { type: 'string', description: 'Caption text added on the image' },
        size: { type: 'string', description: 'Generation size e.g. 512x512' },
        position: { type: 'string', enum: ['top', 'center', 'bottom'], description: 'Caption position' },
        font_size: { type: 'number' },
        color: { type: 'string', description: 'Text color, e.g. white or #ffffff' },
        stroke: { type: 'string', description: 'Text stroke color, e.g. black' },
        to_gif: { type: 'boolean', description: 'Convert result to GIF' },
        max_side: { type: 'number', description: 'GIF max side, default 512' },
        save: { type: 'boolean', description: 'Save into sticker library (auto true when name/emotion/tags given)' },
        save_as: { type: 'string', description: 'Output filename stem' },
        name: { type: 'string', description: 'Sticker name / label' },
        emotion: { type: 'string', description: 'Emotion label, e.g. 开心/无语' },
        scene: { type: 'string', description: 'Usage scene, e.g. 聊天回复' },
        tags: { type: 'array', items: { type: 'string' } },
        note: { type: 'string' },
        force: { type: 'boolean', description: 'Keep even if similar sticker exists' },
        send: { type: 'boolean', description: 'Send the generated image to current QQ chat' },
      },
    },
    output: textOutput(),
    execute: async (args, exec) => {
      const r = await makeSticker(cfg, args ?? {});
      let sent = '';
      if (args?.send && deps.mediaSender?.sendFile) {
        const target = deps.resolveTarget?.(exec?.agent);
        if (target?.targetId) {
          try { await deps.mediaSender.sendFile(target, r.imagePath); sent = '\n已发送到当前会话。'; }
          catch (err) { sent = `\n发送失败：${err instanceof Error ? err.message : String(err)}（文件：${r.imagePath}）`; }
        }
      }
      let saveNote = '';
      if (r.saved?.status === 'similar') {
        saveNote = `\n发现相似表情包，暂未入库（如需保留请带 force=true 重试）：${r.saved.similar.map((s) => `${s.name || s.id}(${s.similarity}%)`).join('、')}`;
      } else if (r.saved?.item) {
        saveNote = `\n入库状态：${r.saved.status}，id=${r.saved.item.id}`;
      }
      return { text: `【表情包工坊】\n${r.steps.join('\n')}\n文件：${r.imagePath}${saveNote}${sent}` };
    },
  });
  ctx.logger?.info?.(`[qqbot-sticker-workshop] 已注册 sticker_make（sticker dir=${cfg.sticker.dir}）`);
};
export const __testing = { resolveSettings, makeSticker };
