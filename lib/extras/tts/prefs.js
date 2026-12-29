/** 按会话记住的语音偏好（v0.16.0，功能4）：voice / provider / speed，存 <dir>/voice-prefs.json。纯 Node。 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function prefsFile(dir) { return join(dir, 'voice-prefs.json'); }

export function loadVoicePrefs(dir) {
    try {
        if (!dir || !existsSync(prefsFile(dir))) return {};
        const parsed = JSON.parse(readFileSync(prefsFile(dir), 'utf8'));
        return parsed && typeof parsed.profiles === 'object' ? parsed.profiles : {};
    } catch { return {}; }
}

export function saveVoicePrefs(dir, profiles) {
    if (!dir) return false;
    try {
        mkdirSync(dir, { recursive: true });
        writeFileSync(prefsFile(dir), JSON.stringify({ version: 1, profiles }, null, 1), 'utf8');
        return true;
    } catch { return false; }
}

export function voicePrefKey(target) {
    if (!target || !target.targetId) return '';
    return `${target.scope || 'c2c'}:${target.targetId}`;
}

export function getVoicePref(dir, target) {
    const key = voicePrefKey(target);
    if (!key) return null;
    return loadVoicePrefs(dir)[key] ?? null;
}

export function setVoicePref(dir, target, patch = {}) {
    const key = voicePrefKey(target);
    if (!key) return null;
    const profiles = loadVoicePrefs(dir);
    if (patch.reset === true) { delete profiles[key]; saveVoicePrefs(dir, profiles); return null; }
    const next = { ...(profiles[key] || {}) };
    for (const k of ['voice', 'provider', 'tone']) {
        if (typeof patch[k] === 'string' && patch[k].trim()) next[k] = patch[k].trim();
    }
    if (patch.speed !== undefined && patch.speed !== null && Number.isFinite(Number(patch.speed))) {
        next.speed = Math.max(0.5, Math.min(2, Number(patch.speed)));
    }
    profiles[key] = next;
    saveVoicePrefs(dir, profiles);
    return next;
}

/** 把会话偏好叠加到全局设置上（返回新对象） */
export function applyVoicePref(settings, pref) {
    if (!pref || typeof pref !== 'object') return settings;
    const next = { ...settings };
    if (pref.provider) next.provider = pref.provider;
    if (pref.voice) next.voice = pref.voice;
    if (pref.speed !== undefined) next.speed = pref.speed;
    if (pref.tone) next.tone = pref.tone;
    return next;
}