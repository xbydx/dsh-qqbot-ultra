// v0.17.1 测试：设置页字段级行内校验（替代浏览器原生校验气泡）
// 覆盖：数字错误文案、原生 validity 文案、红框/红字样式、勾选类整行标红、
// 提交前整表校验拦截、不再残留 type=number 原生输入、版本三处一致。
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { PLUGIN_VERSION } from './lib/shared/plugin-version.js';

let passed = 0;
const failures = [];
async function test(name, fn) {
    try { await fn(); passed += 1; console.log(`  ✅ ${name}`); }
    catch (err) { failures.push({ name, err }); console.log(`  ❌ ${name}: ${err?.message ?? err}`); }
}

const client = readFileSync(new URL('./lib/client.js', import.meta.url), 'utf8');
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// 从 client.js 中截取 v0.17.1 的纯校验函数（不依赖 React / 宿主）放进函数作用域里实测。
const startMarker = '/** v0.17.1：数字字段的行内校验文案';
const endMarker = '/** v0.17.1：外部重置草稿时递增的 nonce 上下文';
const start = client.indexOf(startMarker);
const end = client.indexOf(endMarker, start + 1);
assert.ok(start > 0 && end > start, '应能在 client.js 中找到 v0.17.1 校验函数区');
const validationSource = client.slice(start, end);
const api = new Function(`${validationSource}\nreturn { describeNumberError, nativeControlErrorMessage, refreshNativeFieldError, validateSettingsFormInline, clearNativeFieldErrors };`)();

// ---------- 轻量 DOM 替身（只实现校验函数用到的方法） ----------
function matchesSingle(el, selector) {
    const s = selector.trim();
    if (!s) return false;
    if (s.startsWith('.')) {
        const m = /^\.([\w-]+)(?:\[([\w-]+)="([^"]*)"\])?$/.exec(s);
        if (!m) return false;
        if (!el.classList.contains(m[1])) return false;
        return m[2] ? el.getAttribute(m[2]) === m[3] : true;
    }
    if (s.startsWith('[')) {
        const m = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(s);
        if (!m) return false;
        return m[2] === undefined ? el.hasAttribute(m[1]) : el.getAttribute(m[1]) === m[2];
    }
    if (s === '[role="switch"]') return el.getAttribute('role') === 'switch';
    if (s === 'input' || s === 'select' || s === 'textarea') return el.tagName === s.toUpperCase();
    const m = /^input\[type="([^"]+)"\]$/.exec(s);
    if (m) return el.tagName === 'INPUT' && el.type === m[1];
    return false;
}
function matches(el, selector) {
    return selector.split(',').some((part) => matchesSingle(el, part));
}
class FakeList {
    constructor(owner) { this.owner = owner; this.set = new Set(); }
    add(...names) { for (const n of names) this.set.add(n); }
    remove(...names) { for (const n of names) this.set.delete(n); }
    contains(n) { return this.set.has(n); }
    toggle(n, force) {
        if (force === undefined) { if (this.set.has(n)) { this.set.delete(n); return false; } this.set.add(n); return true; }
        if (force) { this.set.add(n); return true; }
        this.set.delete(n); return false;
    }
}
class FakeEl {
    constructor(tag, { type = '', attrs = {}, classes = [], validity = { valid: true }, id = '', value = '', min = '', max = '', minLength = 0, maxLength = 0, step = '', willValidate = true, disabled = false, readOnly = false } = {}) {
        this.tagName = tag.toUpperCase();
        this.type = type;
        this.attrs = { ...attrs };
        this.classList = new FakeList(this);
        for (const c of classes) this.classList.add(c);
        this.validity = validity;
        this.id = id;
        this.value = value;
        this.min = min;
        this.max = max;
        this.minLength = minLength;
        this.maxLength = maxLength;
        this.step = step;
        this.willValidate = willValidate;
        this.disabled = disabled;
        this.readOnly = readOnly;
        this.children = [];
        this.parentElement = null;
    }
    append(child) { child.parentElement = this; this.children.push(child); return child; }
    getAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n) ? this.attrs[n] : null; }
    setAttribute(n, v) { this.attrs[n] = String(v); }
    removeAttribute(n) { delete this.attrs[n]; }
    hasAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n); }
    matches(sel) { return matches(this, sel); }
    closest(sel) {
        let cur = this;
        while (cur) { if (cur.matches && cur.matches(sel)) return cur; cur = cur.parentElement; }
        return null;
    }
    querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
            for (const c of node.children) {
                if (c.tagName && matches(c, sel)) out.push(c);
                if (c.children) walk(c);
            }
        };
        walk(this);
        return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
}

console.log('\n== v0.17.1 设置页行内校验测试 ==');

await test('1. 数字校验文案：0.3 在 0~1 之间应合法（修复截图中 0.3 被原生气泡拦截的问题）', () => {
    assert.equal(api.describeNumberError('0.3', { min: 0, max: 1 }), '');
    assert.equal(api.describeNumberError('0', { min: 0, max: 1 }), '');
    assert.equal(api.describeNumberError('1', { min: 0, max: 1 }), '');
    assert.equal(api.describeNumberError('0.05', { min: 0, max: 1 }), '');
    assert.equal(api.describeNumberError('1.5', { min: 0.5, max: 2 }), '');
    assert.equal(api.describeNumberError('60', { min: 10, max: 300, integer: true }), '');
});

await test('2. 数字校验文案：超范围/空/非数字/要求整数 都给出明确中文原因', () => {
    const over = api.describeNumberError('1.5', { min: 0, max: 1 });
    assert.ok(over.includes('超出范围') && over.includes('0 ~ 1') && over.includes('1.5'), over);
    const under = api.describeNumberError('4', { min: 10, max: 300 });
    assert.ok(under.includes('超出范围') && under.includes('10 ~ 300'), under);
    const empty = api.describeNumberError('  ', { min: 10, max: 300 });
    assert.ok(empty.includes('不能为空') && empty.includes('10 ~ 300'), empty);
    assert.ok(api.describeNumberError('abc', { min: 0, max: 1 }).includes('有效数字'));
    const dec = api.describeNumberError('10.5', { min: 10, max: 300, integer: true });
    assert.ok(dec.includes('整数') && dec.includes('10.5'), dec);
    assert.ok(api.describeNumberError('2.5', { min: 0.5, max: 2 }).includes('超出范围'));
    assert.ok(api.describeNumberError('-3', { min: 0 }).includes('不能小于 0'));
    assert.ok(api.describeNumberError('9', { max: 5 }).includes('不能大于 5'));
});

await test('3. 原生 validity 中文文案：必填/范围/数字格式/长度/勾选必选', () => {
    const mk = (validity, extra = {}) => new FakeEl('input', { validity, ...extra });
    assert.ok(api.nativeControlErrorMessage(mk({ valid: false, valueMissing: true })).includes('必填'));
    assert.ok(api.nativeControlErrorMessage(mk({ valid: false, rangeOverflow: true }, { max: '5', value: '9' })).includes('不能大于 5'));
    assert.ok(api.nativeControlErrorMessage(mk({ valid: false, rangeUnderflow: true }, { min: '10', value: '2' })).includes('不能小于 10'));
    assert.ok(api.nativeControlErrorMessage(mk({ valid: false, badInput: true })).includes('有效数字'));
    assert.ok(api.nativeControlErrorMessage(mk({ valid: false, tooShort: true }, { minLength: 4 })).includes('至少需要 4 个字符'));
    assert.ok(api.nativeControlErrorMessage(mk({ valid: false, typeMismatch: true }, { type: 'email' })).includes('邮箱'));
    assert.equal(api.nativeControlErrorMessage(mk({ valid: true })), '');
});

await test('4. 文本框填错：字段 data-field-error + input 红框类/aria-invalid；修正后全部清除', () => {
    const form = new FakeEl('form');
    const field = form.append(new FakeEl('div', { classes: ['imqb-cfg-field'] }));
    const input = field.append(new FakeEl('input', { type: 'text', id: 'x1', validity: { valid: false, valueMissing: true } }));
    api.refreshNativeFieldError(field);
    assert.equal(field.getAttribute('data-field-error'), '此项为必填项，不能留空');
    assert.ok(field.classList.contains('imqb-field-invalid'));
    assert.ok(!field.classList.contains('imqb-field-invalid--check'));
    assert.ok(input.classList.contains('imqb-input-invalid'));
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    // 用户填上内容后恢复合法
    input.validity = { valid: true };
    input.value = 'ok';
    api.refreshNativeFieldError(field);
    assert.equal(field.getAttribute('data-field-error'), null);
    assert.ok(!field.classList.contains('imqb-field-invalid'));
    assert.ok(!input.classList.contains('imqb-input-invalid'));
    assert.equal(input.getAttribute('aria-invalid'), null);
});

await test('5. 勾选类填错（required 未勾）：整个勾选行 imqb-field-invalid--check + 控件红框', () => {
    const form = new FakeEl('form');
    const field = form.append(new FakeEl('div', { classes: ['imqb-cfg-field'] }));
    const cb = field.append(new FakeEl('input', { type: 'checkbox', validity: { valid: false, valueMissing: true } }));
    api.refreshNativeFieldError(field);
    assert.ok(field.classList.contains('imqb-field-invalid'));
    assert.ok(field.classList.contains('imqb-field-invalid--check'), '勾选类应额外标出整行');
    assert.ok(cb.classList.contains('imqb-input-invalid'));
    assert.equal(field.getAttribute('data-field-error'), '此项为必填项，不能留空');
    cb.validity = { valid: true };
    api.refreshNativeFieldError(field);
    assert.ok(!field.classList.contains('imqb-field-invalid--check'));
    assert.equal(field.getAttribute('data-field-error'), null);
});

await test('6. 整表校验：自定义数字字段 + 原生必填字段同时出错能全部收集，合法字段不误报', () => {
    const form = new FakeEl('form');
    // 自定义数字字段（ExtrasNumberField 渲染出的出错态）
    const customField = form.append(new FakeEl('div', { classes: ['imqb-cfg-field', 'imqb-cfg-number', 'imqb-field-invalid'], attrs: { 'data-custom-field-error': 'true', 'data-field-error': '超出范围：请输入 0 ~ 1 之间的数字（当前填的是 2）' } }));
    const customInput = customField.append(new FakeEl('input', { type: 'text', classes: ['imqb-cfg-input', 'imqb-cfg-num-input'], validity: { valid: true } }));
    // 原生 required 文本字段
    const reqField = form.append(new FakeEl('div', { classes: ['imqb-cfg-field'] }));
    const reqInput = reqField.append(new FakeEl('input', { type: 'text', validity: { valid: false, valueMissing: true } }));
    // 合法字段
    const okField = form.append(new FakeEl('div', { classes: ['imqb-cfg-field'] }));
    const okInput = okField.append(new FakeEl('input', { type: 'text', value: 'hello', validity: { valid: true } }));
    // 自定义数字字段内部的 input 不应再被原生校验重复处理
    const bad = api.validateSettingsFormInline(form);
    assert.equal(bad.length, 2, `应收集到 2 个出错控件，实际 ${bad.length}`);
    assert.ok(bad.includes(customInput));
    assert.ok(bad.includes(reqInput));
    assert.ok(!bad.includes(okInput));
    assert.equal(reqField.getAttribute('data-field-error'), '此项为必填项，不能留空');
    assert.ok(reqInput.classList.contains('imqb-input-invalid'));
    assert.ok(!customInput.classList.contains('imqb-input-invalid'), 'v0.17.2：自定义数字字段的内层 input 不再被手动加红框类（否则 React 清不掉）');
    assert.equal(customInput.getAttribute('aria-invalid'), null);
    assert.ok(!okField.hasAttribute('data-field-error'));
});

await test('7. 自定义数字字段由 React 管理：refreshNativeFieldError 不会覆盖/清除它的错误态', () => {
    const field = new FakeEl('div', { classes: ['imqb-cfg-field', 'imqb-cfg-number'], attrs: { 'data-custom-field-error': 'true', 'data-field-error': '此项不能为空，请输入数字' } });
    const input = field.append(new FakeEl('input', { type: 'text', validity: { valid: true } }));
    api.refreshNativeFieldError(field);
    assert.equal(field.getAttribute('data-field-error'), '此项不能为空，请输入数字');
    assert.equal(input.getAttribute('aria-invalid'), null);
});

await test('8. 表单骨架：form 加 ref / noValidate / 捕获 input+change+blur 做实时校验', () => {
    assert.ok(client.includes('ref: formRef,\n\t\t\t\tclassName: "imqb-cfg-form",\n\t\t\t\tnoValidate: true,'));
    assert.ok(client.includes('onInputCapture: handleSettingsFormFieldEvent'));
    assert.ok(client.includes('onChangeCapture: handleSettingsFormFieldEvent'));
    assert.ok(client.includes('onBlurCapture: handleSettingsFormFieldEvent'));
});

await test('9. 提交前拦截：validateSettingsFormInline 在 normalizeConfig/RPC 之前，出错时 return 且显示错误文案', () => {
    const submitStart = client.indexOf('const submit = (0, react.useCallback)((event) => {', client.indexOf('function ConfigPanel'));
    const submitEnd = client.indexOf('}, [busy, replaceDraft, managerAppId]);', submitStart);
    const submitSrc = client.slice(submitStart, submitEnd);
    const iValidate = submitSrc.indexOf('validateSettingsFormInline(formEl)');
    const iNormalize = submitSrc.indexOf('normalizeConfig(current.form)');
    const iRpc = submitSrc.indexOf('CONFIG_METHODS.configSet');
    assert.ok(iValidate > 0 && iNormalize > iValidate && iRpc > iNormalize, '校验应在归一化与保存 RPC 之前');
    assert.ok(submitSrc.includes('kind: "invalid"'));
    assert.ok(submitSrc.includes('invalidControls.length > 0'));
    assert.ok(submitSrc.includes('return;'));
    assert.ok(submitSrc.includes('scrollIntoView'));
    // 底部状态区把 invalid 也当错误态显示
    assert.ok(client.includes('result.kind === "failed" || result.kind === "invalid"'));
    assert.ok(client.includes('result?.kind === "failed" || result?.kind === "invalid" ? "alert" : "status"'));
});

await test('10. 红框 + 红字样式：控件边框红、勾选行整体外框红、原浅灰注释保留且红字排在其后', () => {
    // 红框
    assert.ok(client.includes('.imqb-cfg-form .imqb-cfg-field[data-field-error] .imqb-cfg-input,'));
    assert.ok(client.includes('.imqb-cfg-form .imqb-cfg-field[data-field-error] input:not([type="checkbox"]):not([type="radio"]),'));
    assert.ok(client.includes('.imqb-cfg-form .imqb-cfg-field[data-field-error] select,'));
    assert.ok(client.includes('.imqb-cfg-form .imqb-cfg-field[data-field-error] textarea,'));
    assert.ok(client.includes('border-color: var(--dsw-alias-state-error-primary, #e03131) !important;'));
    assert.ok(client.includes('box-shadow: 0 0 0 1px var(--dsw-alias-state-error-primary, #e03131) !important;'));
    // 勾选类整行 + 控件红
    assert.ok(client.includes('.imqb-cfg-form .imqb-cfg-field.imqb-field-invalid--check,'));
    assert.ok(client.includes('outline: 1.5px solid var(--dsw-alias-state-error-primary, #e03131);'));
    assert.ok(client.includes('input[type="checkbox"]') && client.includes('accent-color: var(--dsw-alias-state-error-primary, #e03131) !important;'));
    // 原有浅灰注释样式未被改动
    assert.ok(client.includes('.imqb-cfg-hint { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); }'));
    // 红色原因文字样式（React 渲染的 p.imqb-cfg-error + 原生字段的 ::after）
    assert.ok(client.includes('.imqb-cfg-error {') && client.includes('color: var(--dsw-alias-state-error-primary, #e03131); overflow-wrap: anywhere;'));
    assert.ok(client.includes('.imqb-cfg-form .imqb-cfg-field[data-field-error]:not([data-custom-field-error="true"])::after {') && client.includes('content: attr(data-field-error);'));
    // 组件内：hint 在前，error 在其后
    const fieldStart = client.indexOf('function ExtrasNumberField(');
    const fieldEnd = client.indexOf('/** 设置页：语音合成多引擎面板', fieldStart);
    const fieldSrc = client.slice(fieldStart, fieldEnd);
    const iHint = fieldSrc.indexOf('className: "imqb-cfg-hint"');
    const iErr = fieldSrc.indexOf('className: "imqb-cfg-error"');
    assert.ok(iHint > 0 && iErr > iHint, '红色错误文字应排在原有浅灰注释之后');
    assert.ok(fieldSrc.includes('role: "alert"'));
    assert.ok(fieldSrc.includes('"data-custom-field-error": error ? "true" : void 0'));
    assert.ok(fieldSrc.includes('"data-field-error": error || void 0'));
    assert.ok(fieldSrc.includes('aria-invalid": error ? "true" : void 0'));
});

await test('11. 数字输入不再用原生 type=number（不会弹出浏览器原生气泡），统一走 ExtrasNumberField', () => {
    assert.ok(!client.includes('type: "number"'), 'client.js 不应残留 type:"number" 的输入框');
    assert.ok(!client.includes('"type": "number"'));
    const extrasNumStart = client.indexOf('const extrasNumber = (name, key, label, help, min, max) =>');
    assert.ok(extrasNumStart > 0);
    assert.ok(client.slice(extrasNumStart, extrasNumStart + 420).includes('ExtrasNumberField'));
    assert.ok(client.includes('id: "imqq-ex-" + name + "-" + key'));
    // 自动语音字数上限也改用 ExtrasNumberField（整数 10~300）
    const autoStart = client.indexOf('function AutoVoiceSettings(');
    const autoEnd = client.indexOf('function TtsSettings(', autoStart);
    const autoSrc = client.slice(autoStart, autoEnd);
    assert.ok(autoSrc.includes('ExtrasNumberField'));
    assert.ok(autoSrc.includes('id: "imqq-extras-tts-autoVoiceMaxChars"'));
    assert.ok(autoSrc.includes('min: 10') && autoSrc.includes('max: 300') && autoSrc.includes('integer: true'));
    assert.ok(!autoSrc.includes('onKeyDown'));
    // 截图中报错的「抢答概率（0~1）」仍使用 0~1 范围
    assert.ok(client.includes('extrasNumber("groupPolicy", "chance", "抢答概率（0~1）", "仅在「概率抢答」模式生效，如 0.3 表示 30% 概率接话。", 0, 1)'));
});

await test('12. 外部重置（撤销修改/刷新配置）机制：fieldResetNonce + NumberFieldResetContext 联动，且清掉原生字段残留错误态', () => {
    assert.ok(client.includes('function NumberFieldResetContext') || client.includes('NumberFieldResetContext = (0, react.createContext)'));
    assert.ok(client.includes('function clearNativeFieldErrors(formEl)'));
    assert.ok(client.includes('fieldResetNonce') && client.includes('setFieldResetNonce'));
    assert.ok(client.includes('if (options?.resetFields === true) setFieldResetNonce((n) => n + 1);'));
    assert.match(client, /replaceDraft\(\{\s*baseline,\s*form: baseline\s*\},\s*\{ resetFields: true \}\)/, '撤销修改应带 resetFields');
    assert.ok(client.includes('const resetNonce = (0, react.useContext)(NumberFieldResetContext);'), '数字字段应订阅重置计数器');
    // 外部重置时：原生字段的手动校验痕迹清掉；自定义数字字段（React 管理）保持不动
    const form = new FakeEl('form');
    const reqField = form.append(new FakeEl('div', { classes: ['imqb-cfg-field', 'imqb-field-invalid'] }));
    const reqInput = reqField.append(new FakeEl('input', { type: 'text', classes: ['imqb-input-invalid'], attrs: { 'aria-invalid': 'true' } }));
    reqField.setAttribute('data-field-error', '此项为必填项，不能留空');
    const customField = form.append(new FakeEl('div', { classes: ['imqb-cfg-field', 'imqb-cfg-number', 'imqb-field-invalid'], attrs: { 'data-custom-field-error': 'true', 'data-field-error': '超出范围：请输入 0 ~ 1 之间的数字' } }));
    const customInput = customField.append(new FakeEl('input', { type: 'text', classes: ['imqb-cfg-input', 'imqb-cfg-num-input'], attrs: { 'aria-invalid': 'true' } }));
    api.clearNativeFieldErrors(form);
    assert.equal(reqField.getAttribute('data-field-error'), null);
    assert.ok(!reqField.classList.contains('imqb-field-invalid'));
    assert.ok(!reqInput.classList.contains('imqb-input-invalid'));
    assert.equal(reqInput.getAttribute('aria-invalid'), null);
    // 自定义字段由 React 渲染状态管理，不应被这里删除
    assert.equal(customField.getAttribute('data-field-error'), '超出范围：请输入 0 ~ 1 之间的数字');
    assert.equal(customInput.getAttribute('aria-invalid'), 'true');
});

await test('13. 版本三处一致为 0.17.3', () => {
    assert.equal(pkg.version, '0.17.3');
    assert.equal(PLUGIN_VERSION, '0.17.3');
    assert.ok(client.includes('const PLUGIN_VERSION = "0.17.3"'));
});

console.log(`\n结果：${passed} 项通过，${failures.length} 项失败`);
if (failures.length > 0) {
    for (const f of failures) console.error(` - ${f.name}: ${f.err?.stack ?? f.err}`);
    process.exit(1);
}