/**
 * SettingsReader — settings.yaml 只读解析
 *
 * 从 ~/.dsh/settings.yaml 中读取模型配置信息。
 * 只读，不修改 settings.yaml。
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { homedir } from 'node:os';
import yaml from 'js-yaml';
export class SettingsReader {
    /** settings.yaml 缓存 */
    settingsCache;
    /**
     * 从 settings.yaml 的 agent-default-model 字段读取默认模型路由
     */
    readDefaultRoute() {
        const settings = this.loadSettings();
        if (!settings)
            return undefined;
        const defaultModel = settings['agent-default-model'];
        if (defaultModel?.provider && defaultModel?.model) {
            const route = { provider: defaultModel.provider, model: defaultModel.model };
            // DSH 的默认模型选择包含 reasoningEffort（推理等级）；旧版 settings.yaml 里也可能有该字段，
            // 透传给 agent 才能让用户改过的推理等级真正生效。
            const effort = defaultModel.reasoningEffort;
            if (typeof effort === 'string' && effort.trim())
                route.reasoningEffort = effort.trim();
            return route;
        }
        return undefined;
    }
    /**
     * 列出 settings.yaml 中配置的所有模型
     */
    readModels() {
        const settings = this.loadSettings();
        if (!settings)
            return [];
        const models = [];
        const llmPiAi = settings['llm-pi-ai'];
        if (llmPiAi?.providers) {
            for (const [providerName, providerConfig] of Object.entries(llmPiAi.providers)) {
                if (Array.isArray(providerConfig?.models)) {
                    for (const m of providerConfig.models) {
                        if (m.id) {
                            models.push({ provider: providerName, id: m.id, name: m.name || undefined });
                        }
                    }
                }
            }
        }
        return models;
    }
    /**
     * 列出 settings.yaml 中配置的 provider 名称
     */
    readProviders() {
        const settings = this.loadSettings();
        const llmPiAi = settings?.['llm-pi-ai'];
        return llmPiAi?.providers ? Object.keys(llmPiAi.providers) : [];
    }
    loadSettings() {
        if (this.settingsCache !== undefined)
            return this.settingsCache;
        try {
            const settingsPath = resolve(homedir(), '.dsh', 'settings.yaml');
            if (!existsSync(settingsPath)) {
                this.settingsCache = null;
                return null;
            }
            const content = readFileSync(settingsPath, 'utf8');
            this.settingsCache = yaml.load(content);
            return this.settingsCache;
        }
        catch {
            this.settingsCache = null;
            return null;
        }
    }
}
//# sourceMappingURL=settings-reader.js.map