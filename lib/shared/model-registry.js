/**
 * v0.22.0：统一模型库（每台机器人独立保存）。
 *
 * 设置页「模型与提示词」里按分类维护模型列表，其他功能的所有模型选择器都从
 * 这里取候选项；运行时仍沿用各功能已有的 provider/model 字段，因此不需要迁移旧配置。
 */
export const MODEL_REGISTRY_CATEGORIES = [
    { id: 'llm', label: '大语言模型', hint: '对话、翻译、修复、定时 AI 任务' },
    { id: 'video', label: '视频模型', hint: '视频理解与分析' },
    { id: 'vision', label: '图片模型', hint: '视觉理解、表情包管理' },
    { id: 'moderation', label: '审核模型', hint: '内容审核与敏感内容判断' },
    { id: 'voice', label: '语音模型', hint: '语音识别与语音合成' },
    { id: 'videoGen', label: '视频生成模型', hint: '视频生成与动画制作' },
];
export const MODEL_REGISTRY_CATEGORY_IDS = MODEL_REGISTRY_CATEGORIES.map((item) => item.id);
const MAX_MODELS_PER_CATEGORY = 100;

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cleanText(value, max) {
    if (typeof value !== 'string') return '';
    return value.trim().slice(0, max);
}

/** 宽松归一化：丢弃非法条目、按分类内 provider/model 去重，供旧配置/回显兜底。 */
export function normalizeModelRegistry(value) {
    if (!isPlainObject(value)) return {};
    const out = { hidden: [] };
    if (Array.isArray(value.hidden)) {
        for (const key of value.hidden) {
            if (typeof key !== 'string') continue;
            const clean = key.trim().slice(0, 400);
            if (clean && !out.hidden.includes(clean) && out.hidden.length < 200) out.hidden.push(clean);
        }
    }
    for (const category of MODEL_REGISTRY_CATEGORY_IDS) {
        if (value[category] === undefined) continue;
        const list = Array.isArray(value[category]) ? value[category] : [];
        const seen = new Set();
        const items = [];
        for (let i = 0; i < list.length && items.length < MAX_MODELS_PER_CATEGORY; i++) {
            const entry = list[i];
            if (!isPlainObject(entry)) continue;
            const provider = cleanText(entry.provider, 120);
            const model = cleanText(entry.model, 240);
            if (!provider || !model) continue;
            const ref = `${provider}/${model}`;
            if (seen.has(ref)) continue;
            seen.add(ref);
            const name = cleanText(entry.name, 120) || ref;
            let id = cleanText(entry.id, 120);
            if (!id || items.some((item) => item.id === id)) id = `model_${category}_${i + 1}`;
            items.push({ id, name, provider, model });
        }
        out[category] = items;
    }
    return out;
}

/** 严格校验（设置页保存路径）：未知分类、非法字段、重复模型都拒绝。 */
export function validateModelRegistry(value) {
    if (value === undefined) return {};
    if (!isPlainObject(value)) throw new TypeError('modelRegistry 必须是对象');
    for (const key of Object.keys(value)) {
        if (key === 'hidden') continue;
        if (!MODEL_REGISTRY_CATEGORY_IDS.includes(key)) throw new TypeError(`不支持的模型分类: ${key}`);
    }
    const out = { hidden: [] };
    if (value.hidden !== undefined) {
        if (!Array.isArray(value.hidden)) throw new TypeError('modelRegistry.hidden 必须是数组');
        if (value.hidden.length > 200) throw new TypeError('modelRegistry.hidden 最多保存 200 条');
        for (let i = 0; i < value.hidden.length; i++) {
            const key = value.hidden[i];
            if (typeof key !== 'string' || key.length > 400) throw new TypeError(`modelRegistry.hidden[${i}] 非法`);
        }
        out.hidden = [...new Set(value.hidden.map((k) => k.trim()).filter(Boolean))];
    }
    for (const category of MODEL_REGISTRY_CATEGORY_IDS) {
        const raw = value[category];
        if (raw === undefined) {
            out[category] = [];
            continue;
        }
        if (!Array.isArray(raw)) throw new TypeError(`modelRegistry.${category} 必须是数组`);
        if (raw.length > MAX_MODELS_PER_CATEGORY) throw new TypeError(`modelRegistry.${category} 最多保存 ${MAX_MODELS_PER_CATEGORY} 个模型`);
        const seen = new Set();
        const items = [];
        const ids = new Set();
        for (let i = 0; i < raw.length; i++) {
            const entry = raw[i];
            const where = `modelRegistry.${category}[${i}]`;
            if (!isPlainObject(entry)) throw new TypeError(`${where} 必须是对象`);
            const provider = typeof entry.provider === 'string' ? entry.provider.trim() : '';
            const model = typeof entry.model === 'string' ? entry.model.trim() : '';
            if (!provider || !model) throw new TypeError(`${where} 必须填写 provider 与 model`);
            if (provider.length > 120 || model.length > 240) throw new TypeError(`${where} 的 provider/model 过长`);
            if (/[\/\u0000-\u001f\u007f]/.test(provider) || /[\u0000-\u001f\u007f]/.test(model)) throw new TypeError(`${where} 含有非法字符`);
            const ref = `${provider}/${model}`;
            if (seen.has(ref)) throw new TypeError(`${where} 与前面重复：${ref}`);
            seen.add(ref);
            const name = typeof entry.name === 'string' ? entry.name.trim() : '';
            if (name.length > 120) throw new TypeError(`${where} 的显示名称过长`);
            let id = typeof entry.id === 'string' ? entry.id.trim() : '';
            if (id.length > 120) throw new TypeError(`${where} 的 id 过长`);
            if (!id || ids.has(id)) id = `model_${category}_${i + 1}`;
            while (ids.has(id)) id = `${id}_${i + 1}`;
            ids.add(id);
            items.push({ id, name: name || ref, provider, model });
        }
        out[category] = items;
    }
    return out;
}

/** 取某分类下所有模型的 `provider/model` 引用列表。 */
export function modelRegistryRefs(registry, category) {
    const normalized = normalizeModelRegistry(registry);
    const list = category === undefined
        ? MODEL_REGISTRY_CATEGORY_IDS.flatMap((id) => normalized[id] ?? [])
        : (normalized[category] ?? []);
    return list.map((item) => `${item.provider}/${item.model}`);
}
