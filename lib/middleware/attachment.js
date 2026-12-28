import { downloadMediaAttachments, isVoiceContentType } from "../transport/attachment.js";
import { resolveSettings as resolveAsrSettings, transcribe as transcribeAudio } from "../extras/asr/index.js";
import { resolveSettings as resolveVoiceDialogSettings } from "../extras/voice-dialog/index.js";
export function attachmentProcessor(config, logger) {
    return async (ctx, next) => {
        const msg = ctx.message;
        try {
            // 当前消息附件
            const downloaded = await downloadMediaAttachments(msg.attachments, config.media, logger);
            ctx.state.downloadedFiles = downloaded;
            // 引用消息附件：转成 RawAttachment 结构复用下载（voice 由 downloadMediaAttachments 自动跳过）
            const quoteAttachments = ctx.state.quote?.attachments;
            if (quoteAttachments && quoteAttachments.length > 0) {
                const rawQuote = quoteAttachments
                    .filter(a => a.url)
                    .map((a) => ({
                    content_type: a.contentType ?? '',
                    filename: a.filename ?? '',
                    size: 0,
                    url: a.url,
                }));
                const downloadedQuote = await downloadMediaAttachments(rawQuote, config.media, logger);
                ctx.state.downloadedQuoteFiles = downloadedQuote;
            }
            // v0.18.0 语音对话模式：入站 QQ 语音自动转写（供模型直接看到文字，随后可按配置自动语音回复）
            const vd = resolveVoiceDialogSettings(config.extras?.voiceDialog ?? {});
            const voices = (msg.attachments ?? []).filter((a) => isVoiceContentType(a.content_type));
            if (vd.enabled && voices.length > 0) {
                ctx.state.voiceMessagePresent = true;
                if (vd.autoTranscribe) {
                    const asrCfg = resolveAsrSettings(config.extras?.asr ?? {});
                    const byName = new Map((downloaded ?? []).map((d) => [d.filename, d]));
                    const processed = [];
                    for (const att of voices) {
                        if (att.asr_refer_text) {
                            ctx.state.voiceDialogTriggered = true;
                            continue;
                        }
                        if (!asrCfg.baseUrl || !asrCfg.apiKey) {
                            ctx.state.voiceDialogError = 'ASR 未配置（extras.asr.baseUrl / apiKey）';
                            continue;
                        }
                        const d = byName.get(att.filename);
                        const args = {};
                        if (d?.localPath) args.file_path = d.localPath;
                        else if (att.url) args.url = att.url;
                        else continue;
                        if (vd.language) args.language = vd.language;
                        try {
                            const r = await transcribeAudio(asrCfg, args);
                            if (r?.text) {
                                processed.push({
                                    type: 'voice',
                                    voiceText: r.text,
                                    duration: att.duration ?? att.duration_seconds ?? undefined,
                                    voiceSource: 'stt',
                                    filename: att.filename,
                                });
                            }
                        }
                        catch (err) {
                            ctx.state.voiceDialogError = err instanceof Error ? err.message : String(err);
                            logger.warn(`im-qqbot: 语音对话模式自动转写失败：${ctx.state.voiceDialogError}`);
                        }
                    }
                    if (processed.length > 0) {
                        ctx.state.processedAttachments = [...(ctx.state.processedAttachments ?? []), ...processed];
                        ctx.state.voiceDialogTriggered = true;
                        logger.info(`im-qqbot: 语音对话模式已自动转写 ${processed.length} 条语音`);
                    }
                }
            }
        }
        catch (err) {
            logger.warn(`im-qqbot: attachment download failed: ${err instanceof Error ? err.message : String(err)}`);
        }
        await next();
    };
}
//# sourceMappingURL=attachment.js.map