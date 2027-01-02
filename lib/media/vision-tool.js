/**
 * 内置 qqbot_describe_image 视觉工具。
 *
 * 复用 dsh 生态的 llm + attachments 服务：
 *   1. 加载图片（本地绝对路径 / http URL）→ magic bytes 嗅探 mediaType
 *   2. attachments.saveImage → ImageAttachmentRef（字节不进 session log）
 *   3. createUserMessage(ImageBlock + text) → llm.stream → BlockAssembler 收集文本
 *
 * 手写 ToolDefinition（标准 JSON Schema），避免引入 dsh-tools 的 8 个 peer 依赖。
 */
import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { BlockAssembler, createUserMessage } from '@deepseek-ai/dsh-llm';
/** 工具名（qqbot 前缀避免与外部 describe-image 包的同名工具冲突） */
export const DESCRIBE_IMAGE_TOOL_NAME = 'qqbot_describe_image';
const DESCRIPTION = 'Inspect one image and return the text the user needs. The image is a local absolute path '
    + '(downloaded by the QQ bot) or an http(s) URL. Use this when the user references an image, '
    + 'or when a task needs OCR, chart/diagram reading, screenshot or UI analysis, translation of '
    + 'image text, or photo understanding. Always pass an explicit `prompt` with a precise '
    + 'instruction (e.g. "transcribe all text", "extract the table as CSV", "translate the text '
    + 'into Chinese") instead of relying on the generic default.';
/** 图片 magic bytes 嗅探 → 标准 MIME（不信声明，安全底线） */
function sniffImageMediaType(bytes) {
    if (bytes.length < 12)
        return null;
    // PNG: 89 50 4E 47
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
        return 'image/png';
    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
        return 'image/jpeg';
    // GIF: 47 49 46 38
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38)
        return 'image/gif';
    // WEBP: 52 49 46 46 .. 57 45 42 50
    if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
        && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50)
        return 'image/webp';
    return null;
}
/** 加载图片字节（本地路径 / http URL），校验大小 + 嗅探 MIME */
export async function loadImageBytes(image, maxBytes, signal) {
    let data;
    if (/^https?:\/\//i.test(image)) {
        const resp = await fetch(image, { signal, redirect: 'error' });
        if (!resp.ok)
            throw new Error(`qqbot_describe_image: download failed (HTTP ${resp.status})`);
        const buf = Buffer.from(await resp.arrayBuffer());
        if (buf.length > maxBytes)
            throw new Error(`qqbot_describe_image: image too large (${buf.length} bytes)`);
        data = new Uint8Array(buf);
    }
    else {
        const info = await stat(image).catch(() => null);
        if (!info?.isFile())
            throw new Error(`qqbot_describe_image: image file not found: ${image}`);
        if (info.size > maxBytes)
            throw new Error(`qqbot_describe_image: image too large (${info.size} bytes)`);
        data = new Uint8Array(await readFile(image));
    }
    const mediaType = sniffImageMediaType(data);
    if (mediaType === null)
        throw new Error('qqbot_describe_image: unrecognized image format (png/jpeg/gif/webp only)');
    return { data, mediaType };
}
/** 将终端 finish reason 转成辅助调用失败 */
function finishError(finish) {
    switch (finish.kind) {
        case 'error':
        case 'aborted':
            return new Error(finish.failure.message);
        default:
            return undefined;
    }
}
/** 调视觉模型描述图片，返回纯文本 */
export async function callVision(llm, vision, prompt, imageRef, signal) {
    const message = createUserMessage({
        content: [
            { type: 'image', attachment: imageRef },
            { type: 'text', text: prompt },
        ],
        source: { kind: 'plugin:dsh-im-qqbot' },
    });
    const options = {
        provider: vision.provider,
        model: vision.model,
        messages: [message],
        maxTokens: vision.maxTokens,
        signal,
    };
    const assembler = new BlockAssembler();
    for await (const chunk of llm.stream(options)) {
        assembler.push(chunk);
    }
    const terminalError = finishError(assembler.finish);
    if (terminalError !== undefined)
        throw terminalError;
    const text = assembler.blocks()
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join(' ')
        .trim();
    if (text.length === 0)
        throw new Error('qqbot_describe_image: vision model returned no text');
    return text;
}
/**
 * 视觉/表情包标注模型输入模态检查（只读占位，不写宿主配置）。
 *
 * 历史版本会在启动时直接改写 ~/.dsh/settings.yaml 中 pi-ai 供应商的 models[].input，
 * 试图为视觉模型补 `image` 模态。
 * 这会侵入宿主的模型/提供商配置，且 DSH 0.4+ 已不再使用 settings.yaml，
 * 用户也明确要求插件回答只调用其已有提供商、不要新建或改动宿主提供商。
 * 因此这里保留导出签名作为兼容 no-op：视图片输入能力由用户在 DSH 模型设置中声明，
 * 若未声明，真正调用时由适配器返回可读错误，不再替用户改任何宿主文件。
 */
export function ensureVisionInputModal(_vision, logger) {
    if (logger?.debug)
        logger.debug('im-qqbot: 视觉输入模态由 DSH 模型设置管理，插件不改写宿主 settings.yaml');
}

/** 注册 qqbot_describe_image 工具（服务缺失时优雅降级，不阻断插件启动） */
export function registerDescribeImageTool(ctx, vision, logger) {
    if (!vision.enabled)
        return;
    if (!vision.provider || !vision.model) {
        logger.warn('im-qqbot: vision.provider/model 未配置，qqbot_describe_image 工具未注册');
        return;
    }
    // DSH 0.4：tools/llm/attachments 的 fiber 激活晚于插件 apply，直接 ctx.get() 会拿到
    // undefined。改用 ctx.inject 声明显式依赖，三个服务都就绪后再注册；子 fiber 随插件卸载。
    try {
        ctx.inject(['tools', 'llm', 'attachments'], (scopedCtx) => {
            try {
                registerDescribeImageToolWhenReady(scopedCtx, vision, logger);
            }
            catch (err) {
                logger.warn(`im-qqbot: qqbot_describe_image 工具注册失败: ${err instanceof Error ? err.message : String(err)}`);
            }
        });
    }
    catch (err) {
        logger.warn(`im-qqbot: tools/llm/attachments 服务不可用，qqbot_describe_image 工具未注册: ${err instanceof Error ? err.message : String(err)}`);
    }
}
function registerDescribeImageToolWhenReady(ctx, vision, logger) {
    const tools = ctx.get('tools');
    const llm = ctx.get('llm');
    const attachments = ctx.get('attachments');
    if (!tools?.register || !llm?.stream || !attachments?.saveImage) {
        logger.warn('im-qqbot: tools/llm/attachments 服务不可用，qqbot_describe_image 工具未注册');
        return;
    }
    const definition = {
        name: DESCRIBE_IMAGE_TOOL_NAME,
        description: DESCRIPTION,
        parameters: {
            type: 'object',
            properties: {
                image: {
                    type: 'string',
                    description: 'Absolute path to a local image file, or an http(s) URL of the image.',
                },
                prompt: {
                    type: 'string',
                    description: 'Your precise instruction for the vision model about this image.',
                },
            },
            required: ['image'],
            additionalProperties: false,
        },
        output: {
            schema: {
                type: 'object',
                properties: {
                    text: { type: 'string' },
                    model: { type: 'string' },
                    image: { type: 'string' },
                    mimeType: { type: 'string', enum: ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] },
                    bytes: { type: 'integer' },
                },
                required: ['text', 'model', 'image', 'mimeType', 'bytes'],
                additionalProperties: false,
            },
            render: (_args, value) => [
                { type: 'text', text: value.text },
            ],
        },
        async execute(args, exec) {
            const { image, prompt } = args;
            if (typeof image !== 'string' || image.length === 0) {
                throw new Error('qqbot_describe_image: `image` must be a non-empty string');
            }
            const loaded = await loadImageBytes(image, vision.maxBytes, exec.signal);
            const ref = await attachments.saveImage({
                data: loaded.data,
                mediaType: loaded.mediaType,
                name: /^https?:\/\//i.test(image) ? undefined : basename(image),
            });
            const text = await callVision(llm, vision, prompt ?? vision.defaultPrompt, ref, exec.signal);
            return { text, model: vision.model, image, mimeType: loaded.mediaType, bytes: loaded.data.length };
        },
    };
    tools.register(definition);
    logger.info(`im-qqbot: qqbot_describe_image 工具已注册 (provider=${vision.provider} model=${vision.model})`);
}
//# sourceMappingURL=vision-tool.js.map