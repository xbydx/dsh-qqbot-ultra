window.__ModuleLoader__.load({
	id: "dsh-qqbot-ultra",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let _deepseek_ai_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
		//#region src/client/host.ts
		/** layout 读取出口：仅限 ctx.inject(['layout'], cb) 子 fiber 内调用。 */
		function hostLayout(ctx) {
			return ctx.layout;
		}
		/**
		* 席位注册的防御包装：旧宿主上席位名未知时注册抛错，仅损失该席位。
		*/
		function trySeat(register) {
			try {
				return register();
			} catch {
				return;
			}
		}
		function chain() {
			const disposers = [];
			let done = false;
			return {
				add(dispose) {
					if (dispose !== void 0) disposers.push(dispose);
				},
				run() {
					if (done) return;
					done = true;
					for (const dispose of disposers.reverse()) dispose();
				}
			};
		}
		//#endregion
		//#region src/client/styles.ts
		/**
		* 插件全部注入样式的唯一出口 —— 单一 imqb- 根命名空间 + 单一引用计数策略。
		*
		* 子命名空间按视图域划分（避免类名冲突，如 bind 的 .imqb-form 与配置表单
		* 的 .imqb-cfg-form 样式语义不同）：
		* - imqb-       绑定面板与页面容器
		* - imqb-cfg-   设置表单
		* - imqb-pair-  配对码面板
		* - imqb-cmd-   斜杠命令清单（设置表单的后代类）
		*
		* 安装策略统一为引用计数 <style> 节点：多个展示位共享同一节点，最后一个
		* 使用者移除；installBindPanelStyles 供 apply() 在面板外（插件详情按钮）
		* 渲染前安装。交互态（hover/active/focus）无法用 inline style 表达，统一
		* 收敛到类；颜色取 DSW 主题变量（--dsw-alias-*），缺省值兜底。
		*/
		/** 安装（或复用）一个引用计数的 <style> 节点；Node 测试环境为 no-op。 */
		function installStyles(id, css) {
			if (typeof document === "undefined") return () => void 0;
			const existing = document.getElementById(id);
			const style = existing ?? document.createElement("style");
			if (existing === null) {
				style.id = id;
				style.textContent = css;
				document.head.appendChild(style);
			}
			style.dataset.users = String(Number(style.dataset.users ?? 0) + 1);
			return () => {
				const remaining = Number(style.dataset.users ?? 1) - 1;
				if (remaining <= 0) style.remove();
				else style.dataset.users = String(remaining);
			};
		}
		const BIND_PANEL_CSS = `
.imqb-panel {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 12px; padding: 24px 16px; text-align: center; font-size: 13px;
  color: var(--dsw-alias-label-primary); font-family: var(--dsw-font-family);
}
.imqb-title { margin: 0; font-size: 16px; font-weight: 600; }
.imqb-hint { margin: 0; color: var(--dsw-alias-label-secondary); line-height: 1.6; }
.imqb-mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; }
.imqb-link { font-size: 12px; color: var(--dsw-alias-label-secondary); text-decoration: underline; text-underline-offset: 3px; }
.imqb-link:hover { text-decoration: underline; }
.imqb-icon { font-size: 32px; line-height: 1; }
.imqb-qr { box-sizing: content-box; border-radius: var(--dsw-radius-md); padding: 8px; max-width: calc(100% - 16px); height: auto; }
.imqb-row { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }
/* 主面板页面容器（layout.selectPanel 目标）：滚动 + 留白 */
.imqb-pluginPage {
  height: 100%; min-height: 0; overflow: auto; box-sizing: border-box;
  padding: 24px clamp(16px, 4vw, 48px) 32px;
  color: var(--dsw-alias-label-primary); font-family: var(--dsw-font-family);
}
.imqb-pluginPageContent { max-width: 760px; margin: 0 auto; }
.imqb-pageTitle { margin: 0 0 12px; font-size: 20px; line-height: 1.5; font-weight: 600; }
.imqb-pageDescription { margin: 0 0 16px; font-size: 13px; color: var(--dsw-alias-label-secondary); }
.imqb-form { display: flex; flex-direction: column; gap: 12px; width: min(320px, 100%); box-sizing: border-box; }
.imqb-credentialsModal { width: min(440px, 100%); max-height: 100%; overflow-y: auto; }
.imqb-form--credentials { width: 100%; gap: 16px; }
.imqb-form--credentials .imqb-field { gap: 6px; line-height: 1.5; }
.imqb-form--credentials .imqb-field > span { box-sizing: border-box; }
.imqb-field { display: flex; flex-direction: column; gap: 5px; text-align: left; font-size: 13px; }
// [v0.52-bugfix] 错误色加兜底色值，避免主题变量缺失时红字退化为正文黑字
.imqb-error { margin: 0; font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; color: var(--dsw-alias-state-error-primary, #d93025); }
.imqb-field [aria-invalid="true"] { border-color: var(--dsw-alias-state-error-primary, #d93025); box-shadow: 0 0 0 1px var(--dsw-alias-state-error-primary, #d93025) inset; }
/* 紧凑状态视图（已绑定 / 过渡态）：设置行风格，无居中大卡留白 */
.imqb-status { display: flex; flex-direction: column; text-align: left; font-size: 13px; color: var(--dsw-alias-label-primary); }
.imqb-status-row { display: flex; align-items: center; gap: 12px; padding: 12px 0; }
.imqb-status-icon { font-size: 24px; line-height: 1; flex: none; }
.imqb-qqicon {
  flex: none; display: block; border-radius: 8px; /* 透明底，QQ 蓝徽标在明暗主题下均清晰 */
}
.imqb-status-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.imqb-status-title { margin: 0; font-size: 14px; font-weight: 600; line-height: 1.5; }
.imqb-status-heading { display: flex; align-items: center; gap: 8px; min-width: 0; }
/* 网关连接状态：小圆点 + 状态词（在线时带延迟）；异常时下一行给次数/原因 */
.imqb-conn {
  flex: none; display: inline-flex; align-items: center; gap: 5px; min-width: 0;
  font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary);
  font-variant-numeric: tabular-nums;
}
.imqb-conn-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-label-tertiary); }
.imqb-conn--connected .imqb-conn-dot { background: var(--dsw-alias-state-success-primary); }
.imqb-conn--connecting .imqb-conn-dot { background: var(--dsw-alias-state-warn-primary); }
.imqb-conn--disconnected .imqb-conn-dot { background: var(--dsw-alias-state-error-primary); }
.imqb-conn--connecting .imqb-conn-word { color: var(--dsw-alias-state-warn-primary); }
.imqb-conn--disconnected .imqb-conn-word { color: var(--dsw-alias-state-error-primary); }
.imqb-conn-detail { color: var(--dsw-alias-label-tertiary); }
.imqb-conn-reason { color: var(--dsw-alias-state-warn-primary); overflow-wrap: anywhere; }
.imqb-conn-reason--disconnected { color: var(--dsw-alias-state-error-primary); }
/* 连接中 / 重连中让圆点呼吸，提示后台还在努力；离线与在线保持静止。遵循系统的减少动态设置 */
@media (prefers-reduced-motion: no-preference) {
  .imqb-conn--connecting .imqb-conn-dot { animation: imqb-conn-pulse 1.2s ease-in-out infinite; }
}
@keyframes imqb-conn-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: .3; transform: scale(.75); }
}
/* 版本：卡片第一行靠右的独立元信息行（不与标题/操作区同排） */
.imqb-version-row {
  flex: 1 1 100%; margin: 0; padding-top: 8px; text-align: right;
  font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-tertiary);
  font-variant-numeric: tabular-nums;
}
.imqb-status-sub { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.imqb-status-actions { display: flex; align-items: center; gap: 8px; padding: 4px 0 12px; }
.imqb-account {
  display: flex; align-items: center; flex-wrap: wrap; column-gap: 24px;
  border-bottom: .5px solid var(--dsw-alias-border-l2); padding-bottom: 12px;
}
.imqb-account > .imqb-status-row { flex: 1 1 240px; min-width: 0; }
.imqb-account > .imqb-status-actions { padding: 12px 0; flex-wrap: wrap; }
/* 扫码成功后的连接过渡：二维码模糊变暗 + 覆盖层 */
.imqb-scanned { position: relative; display: inline-block; }
.imqb-scanned-qr {
  display: block; border-radius: var(--dsw-radius-md); padding: 8px;
  filter: blur(6px) saturate(0.6); opacity: 0.55;
}
.imqb-scanned-veil {
  position: absolute; inset: 0; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: 6px; text-align: center;
}
.imqb-scanned-title { margin: 0; font-size: 15px; font-weight: 600; }
.imqb-scanned-sub { margin: 0; font-size: 12px; color: var(--dsw-alias-label-secondary); line-height: 1.6; }
.imqb-danger { color: var(--dsw-alias-state-error-primary); }
.imqb-field > span { width: 100%; }
.imqb-cards { display: flex; flex-direction: column; gap: 20px; }
.imqb-card { border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg); padding: 4px 16px 16px; background: var(--dsw-alias-bg-layer-1); }
.imqb-cardTitle { margin: 14px 0 4px; font-size: 15px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.imqb-cardHint { margin: 0 0 8px; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-tertiary); }
`;
		const CONFIG_PANEL_CSS = `
.imqb-cfg-form { display: flex; flex-direction: column; width: 100%; min-width: 0; color: var(--dsw-alias-label-primary); }
.imqb-cfg-fields { border: 0; padding: 0; margin: 0; min-width: 0; }
.imqb-cfg-group-title {
  padding: 14px 0 2px; font-size: 12px; font-weight: 600; line-height: 18px;
  color: var(--dsw-alias-label-secondary);
}
.imqb-cfg-field { display: flex; flex-direction: column; gap: 6px; padding: 12px 0; }
.imqb-cfg-field + .imqb-cfg-field { border-top: 0.5px solid var(--dsw-alias-border-l2); }
.imqb-cfg-head { display: flex; align-items: center; gap: 8px; min-height: 28px; }
.imqb-cfg-label {
  flex: 1; min-width: 0; font-size: 13px; font-weight: 500; line-height: 1.5;
  color: var(--dsw-alias-label-primary);
}
.imqb-cfg-help { margin: 0; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.imqb-info-callout { margin: 2px 0 4px; padding: 9px 11px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2); line-height: 1.65; color: var(--dsw-alias-label-secondary); }
.imqb-cfg-hint { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); }
.imqb-cfg-textarea { box-sizing: border-box; width: 100%; min-height: 68px; padding: 8px 12px; resize: vertical; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-3); font: inherit; color: var(--dsw-alias-label-primary); line-height: 1.5; }
.imqb-cfg-textarea:focus-visible { outline: 2px solid var(--dsw-alias-label-secondary); outline-offset: 2px; }
/* v0.45.0：保存栏固定在视口底部，始终可见、随时可保存；页面底部预留等高留白，避免遮挡最后一项设置。 */
.imqb-cfg-form { padding-bottom: 92px; }
.imqb-cfg-footer {
  position: fixed; bottom: 0; left: 0; width: 100%; box-sizing: border-box;
  z-index: 50; display: flex; align-items: center; flex-wrap: wrap; gap: 8px;
  padding: 10px 16px; border: 1px solid var(--dsw-alias-border-l2); border-bottom: 0;
  border-radius: 12px 12px 0 0;
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  box-shadow: 0 -8px 24px rgba(15, 23, 42, 0.12);
  backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
}
@media (max-width: 640px) {
  .imqb-cfg-form { padding-bottom: 108px; }
  .imqb-cfg-footer { padding: 10px 12px; }
}
.imqb-cfg-footer-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; }
.imqb-cfg-feedback { display: flex; align-items: center; gap: 12px; padding: 12px 0; }
.imqb-cfg-feedback p { flex: 1; min-width: 0; }
.imqb-cfg-form .imqb-cmd-inline { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.imqb-cfg-form .imqb-cmd-hint { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.imqb-cfg-form .imqb-cmd-error { color: var(--dsw-alias-state-error-primary); }
.imqb-cfg-form .imqb-cmd-cmdList { margin: 12px 0; }
.imqb-cfg-form .imqb-cmd-cmdContent { padding: 4px 0 4px 22px; font-size: 13px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.imqb-cfg-form .imqb-cmd-cmdGroup + .imqb-cmd-cmdGroup { margin-top: 16px; }
.imqb-cfg-form .imqb-cmd-cmdGroup > strong { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.imqb-cfg-form .imqb-cmd-cmdRow { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 8px; margin-top: 8px; overflow-wrap: anywhere; }
.imqb-cfg-form .imqb-cmd-cmdRow code { padding: 1px 6px; border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-size: 12px; }
.imqb-cfg-details { margin-top: 12px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.imqb-cfg-summary { padding: 16px 0; font-size: 13px; font-weight: 500; cursor: pointer; }
.imqb-cfg-summary::marker { color: var(--dsw-alias-label-tertiary); }
.imqb-cfg-summary:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color); outline-offset: 2px; border-radius: var(--dsw-radius-sm); }
.imqb-cfg-directory-feedback { display: flex; align-items: flex-start; gap: 8px; }
.imqb-cfg-directory-feedback p { flex: 1; min-width: 0; overflow-wrap: anywhere; }
@media (max-width: 480px) {
  .imqb-cfg-head:has([role=tablist]) { align-items: stretch; flex-direction: column; }
  .imqb-cfg-selector-head { align-items: stretch; flex-direction: column; }
  .imqb-cfg-note { flex-basis: 100%; }
}
.imqb-cfg-note { flex: 1; min-width: 0; margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); }
.imqb-cfg-note--error { color: var(--dsw-alias-state-error-primary); }
.imqb-cfg-note--ok { color: var(--dsw-alias-label-secondary); }
/* cwd 输入框：路径用等宽字体。
   box-sizing: border-box 必须写：宽度 100% 时把内边距和边框算进宽度，输入框左右两侧留白相等、正好落在内容区里，不会向右溢出贴到卡片边线 */
.imqb-cfg-input { box-sizing: border-box; display: block; width: 100%; max-width: 100%; margin: 0 auto; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
.imqb-cfg-field .imqb-cfg-input input, .imqb-cfg-field input.imqb-cfg-input { box-sizing: border-box; width: 100%; max-width: 100%; }
.imqb-cfg-form select.imqb-cfg-input { box-sizing: border-box; width: 100%; height: 36px; min-height: 36px; padding: 0 10px; font-family: inherit; font-size: 13px; line-height: 1.4; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm, 8px); cursor: pointer; }
.imqb-cfg-form select.imqb-cfg-input:disabled { opacity: 0.6; cursor: default; }
/* 数字输入：沿用宿主的 Input 组件保证圆角/高度/边框一致，仅把字体改回正文并做等宽数字对齐 */
.imqb-cfg-number .imqb-cfg-num-input { font-family: inherit; font-size: 13px; font-variant-numeric: tabular-nums; }
/* v0.17.1 字段级行内校验：填错时控件边缘标红 + 在原有浅灰注释下方追加一行红字说明（替代浏览器原生校验气泡） */
.imqb-cfg-form .imqb-cfg-field[data-field-error] .imqb-cfg-input,
.imqb-cfg-form .imqb-cfg-field[data-field-error] input.imqb-cfg-input,
.imqb-cfg-form .imqb-cfg-field[data-field-error] .imqb-cfg-input input,
.imqb-cfg-form .imqb-cfg-field[data-field-error] input:not([type="checkbox"]):not([type="radio"]),
.imqb-cfg-form .imqb-cfg-field[data-field-error] select,
.imqb-cfg-form .imqb-cfg-field[data-field-error] textarea,
.imqb-cfg-form .imqb-input-invalid,
.imqb-cfg-form input.imqb-input-invalid,
.imqb-cfg-form select.imqb-input-invalid,
.imqb-cfg-form textarea.imqb-input-invalid {
  border-color: var(--dsw-alias-state-error-primary, #e03131) !important;
  box-shadow: 0 0 0 1px var(--dsw-alias-state-error-primary, #e03131) !important;
  outline-color: var(--dsw-alias-state-error-primary, #e03131) !important;
}
/* 勾选/开关类：整个勾选行外框标红，同时控件本身红色高亮 */
.imqb-cfg-form .imqb-cfg-field.imqb-field-invalid--check,
.imqb-cfg-form .imqb-cfg-field[data-field-error]:has(input[type="checkbox"]),
.imqb-cfg-form .imqb-cfg-field[data-field-error]:has(input[type="radio"]) {
  outline: 1.5px solid var(--dsw-alias-state-error-primary, #e03131);
  outline-offset: 4px; border-radius: 8px;
}
.imqb-cfg-form .imqb-cfg-field[data-field-error] input[type="checkbox"],
.imqb-cfg-form .imqb-cfg-field[data-field-error] input[type="radio"],
.imqb-cfg-form input.imqb-input-invalid[type="checkbox"],
.imqb-cfg-form input.imqb-input-invalid[type="radio"] {
  accent-color: var(--dsw-alias-state-error-primary, #e03131) !important;
  box-shadow: 0 0 0 2px var(--dsw-alias-state-error-primary, #e03131) !important;
  outline: 1px solid var(--dsw-alias-state-error-primary, #e03131) !important;
}
.imqb-cfg-form .imqb-cfg-field.imqb-field-invalid--check [role="switch"],
.imqb-cfg-form .imqb-cfg-field[data-field-error]:has([role="switch"]) [role="switch"],
.imqb-cfg-form [role="switch"].imqb-input-invalid {
  box-shadow: 0 0 0 2px var(--dsw-alias-state-error-primary, #e03131) !important;
  outline: 1px solid var(--dsw-alias-state-error-primary, #e03131) !important;
  border-radius: 999px;
}
.imqb-cfg-error {
  margin: 0; font-size: 12px; line-height: 1.5;
  color: var(--dsw-alias-state-error-primary, #e03131); overflow-wrap: anywhere;
}
/* 原生约束字段的红色原因文字：伪元素天然排在原有 .imqb-cfg-hint 之后 */
.imqb-cfg-form .imqb-cfg-field[data-field-error]:not([data-custom-field-error="true"])::after {
  content: attr(data-field-error);
  display: block; margin: 0; font-size: 12px; line-height: 1.5;
  color: var(--dsw-alias-state-error-primary, #e03131); overflow-wrap: anywhere;
}
/* 冷场主动冒泡的数字参数：两列网格排布，比一长串单行更紧凑协调；窄屏自动回落单列 */
.imqb-cfg-grid {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 18px;
  padding: 14px 0 10px; border-top: 0.5px solid var(--dsw-alias-border-l2);
}
.imqb-cfg-grid > .imqb-cfg-field { padding: 0; }
.imqb-cfg-grid > .imqb-cfg-field + .imqb-cfg-field { border-top: 0; }
.imqb-cfg-grid + .imqb-cfg-field { border-top: 0.5px solid var(--dsw-alias-border-l2); }
@media (max-width: 560px) {
  .imqb-cfg-grid { grid-template-columns: 1fr; }
}
/* 目录清单：已添加项逐条展示，底部单行输入追加 */
.imqb-list { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none; }
.imqb-listItem {
  display: flex; align-items: center; gap: 8px; min-width: 0; padding: 2px 4px 2px 10px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-3);
}
.imqb-listItemPath { flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-primary); }
.imqb-listRemove { flex: none; }
.imqb-listAdd { display: flex; align-items: center; gap: 8px; }
.imqb-listInput { flex: 1; min-width: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
.imqb-listError { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-state-error-primary); }
.imqb-cfg-form .imqb-listWarning { color: var(--dsw-alias-state-error-primary); }
/* 组合框：输入框 + 候选面板（模型 / 预设） */
.imqb-combo { position: relative; min-width: 0; max-width: 100%; }
.imqb-combo-input { width: 100%; box-sizing: border-box; max-width: 100%; }
.imqb-combo input, .imqb-combo > * { box-sizing: border-box; max-width: 100%; }
.imqb-combo-panel {
  position: absolute; top: calc(100% + 4px); left: 0; right: 0; z-index: 20;
  box-sizing: border-box; max-height: 320px; overflow-y: auto; padding: 4px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-2);
  box-shadow: 0 8px 24px rgba(0, 0, 0, .16);
}
.imqb-combo-option {
  display: flex; align-items: center; gap: 8px; padding: 6px 8px;
  border-radius: var(--dsw-radius-sm); cursor: pointer; font-size: 13px;
  color: var(--dsw-alias-label-primary);
}
.imqb-combo-option--active { background: var(--dsw-alias-bg-layer-3); }
.imqb-combo-group {
  position: sticky; top: -4px; z-index: 1;
  margin: 4px 0 2px; padding: 4px 8px;
  font-size: 12px; line-height: 1.4; color: var(--dsw-alias-label-tertiary);
  background: var(--dsw-alias-bg-layer-2);
  border-bottom: 0.5px solid var(--dsw-alias-border-l2);
}
.imqb-combo-notice {
  padding: 6px 8px; font-size: 12px; line-height: 1.5;
  color: var(--dsw-alias-state-error-primary);
}
.imqb-combo-group:first-child { margin-top: 0; }
.imqb-combo-option--disabled { opacity: .5; cursor: not-allowed; }
.imqb-combo-option-main { display: flex; align-items: baseline; gap: 8px; min-width: 0; flex: 1; }
.imqb-combo-option-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.imqb-combo-option-hint {
  flex: none; max-width: 50%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px;
  color: var(--dsw-alias-label-tertiary);
}
.imqb-combo-option-check { flex: none; color: var(--dsw-alias-label-secondary); }
.imqb-combo-option-badge { flex: none; font-size: 11px; color: var(--dsw-alias-state-error-primary); }
.imqb-combo-empty { padding: 8px; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
/* 设置页主题卡片：按功能主题分组，标题可折叠 / 展开（默认全部展开） */
.imqb-themes { display: flex; flex-direction: column; gap: 12px; }
.imqb-themes-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 8px 12px; flex-wrap: wrap; margin: 2px 0; }
.imqb-themes-hint { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); }
.imqb-cfg-themes { display: flex; flex-direction: column; gap: 12px; }
.imqb-cfg-textarea { width: 100%; box-sizing: border-box; resize: vertical; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.5; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--imqb-border, #d0d7de); background: var(--imqb-bg-input, #fff); color: inherit; }
.imqb-cfg-searchbox { position: relative; margin: 0 0 12px; }
.imqb-cfg-searchbox input { width: 100%; box-sizing: border-box; padding: 9px 12px; border-radius: 8px; border: 1px solid var(--imqb-border, #d0d7de); font-size: 13px; background: var(--imqb-bg-input, #fff); color: inherit; }
.imqb-cfg-search-results { position: absolute; left: 0; right: 0; top: calc(100% + 4px); z-index: 40; max-height: 320px; overflow: auto; border: 1px solid var(--imqb-border, #d0d7de); border-radius: 10px; background: var(--imqb-bg-card, #fff); box-shadow: 0 8px 24px rgba(0,0,0,.14); padding: 4px; }
.imqb-cfg-search-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; border: 0; background: transparent; padding: 8px 10px; border-radius: 6px; cursor: pointer; text-align: left; font-size: 13px; color: inherit; }
.imqb-cfg-search-item:hover, .imqb-cfg-search-item:focus { background: rgba(64, 132, 255, .12); }
.imqb-cfg-search-item small { opacity: .65; white-space: nowrap; }
.imqb-cfg-search-empty { padding: 8px 10px; font-size: 12px; opacity: .65; }
.imqb-search-flash { animation: imqbSearchFlash 1.8s ease; border-radius: 10px; }
@keyframes imqbSearchFlash { 0%, 60% { box-shadow: 0 0 0 3px rgba(64, 132, 255, .55); background: rgba(64, 132, 255, .08); } 100% { box-shadow: 0 0 0 0 rgba(64, 132, 255, 0); background: transparent; } }
.imqb-theme, .imqb-users { scroll-margin-top: 14px; }
.imqb-quicknav { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0 0 12px; padding: 9px 10px 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg, 10px); background: var(--dsw-alias-bg-layer-1); }
.imqb-quicknav-label { flex: 0 0 100%; margin-bottom: 1px; font-size: 11px; font-weight: 600; line-height: 16px; color: var(--dsw-alias-label-tertiary); letter-spacing: .04em; }
.imqb-quicknav-btn { appearance: none; padding: 3px 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; line-height: 18px; cursor: pointer; transition: background .12s ease, border-color .12s ease, color .12s ease; }
.imqb-quicknav-btn:hover { border-color: var(--dsw-alias-border-l3, var(--dsw-alias-label-tertiary)); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.imqb-quicknav-btn:focus-visible { outline: 2px solid var(--dsw-alias-label-secondary); outline-offset: 1px; }
.imqb-jump-flash { animation: imqbJumpFlash 1.25s ease; }
@keyframes imqbJumpFlash { 0%, 45% { box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary, #2563eb) 52%, transparent); } 100% { box-shadow: 0 0 0 0 transparent; } }
.imqb-theme { box-sizing: border-box; min-width: 0; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-bg-layer-1); overflow: hidden; }
.imqb-theme-head { display: flex; align-items: flex-start; gap: 10px; width: 100%; box-sizing: border-box; margin: 0; padding: 13px 16px; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.imqb-theme-head:hover { background: var(--dsw-alias-bg-layer-2); }
.imqb-theme-head:focus-visible { outline: 2px solid var(--dsw-alias-label-secondary); outline-offset: -2px; border-radius: var(--dsw-radius-lg); }
.imqb-theme-chevron { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 20px; color: var(--dsw-alias-label-tertiary); transform: rotate(-90deg); transition: transform .15s ease; }
.imqb-theme[data-open] .imqb-theme-chevron { transform: rotate(0deg); }
.imqb-theme-heading { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.imqb-theme-title { font-size: 14px; font-weight: 600; line-height: 20px; color: var(--dsw-alias-label-primary); }
.imqb-theme-summary { font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); }
.imqb-theme-body { display: flex; flex-direction: column; padding: 2px 16px 12px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.imqb-theme-body > .imqb-cfg-hint { padding-top: 8px; }
.imqb-subblock { display: flex; flex-direction: column; margin-top: 14px; padding-top: 6px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.imqb-subblock-title { padding: 9px 0 4px; font-size: 13px; font-weight: 600; line-height: 20px; color: var(--dsw-alias-label-primary); letter-spacing: .01em; }
.imqb-feature-list { display: flex; flex-direction: column; gap: 6px; margin: 8px 0 6px; padding-left: 18px; font-size: 12px; line-height: 1.65; color: var(--dsw-alias-label-secondary); }
.imqb-feature-list li::marker { color: var(--dsw-alias-label-tertiary); }
.imqb-theme-warn { margin: 8px 0 2px; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-state-warn-primary); }
/* v0.22.0：统一模型库（分类行左标题右加号 + 下方模型列表） */
.imqb-modelreg { display: flex; flex-direction: column; gap: 10px; margin-top: 6px; }
.imqb-modelcat { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md, 10px); background: var(--dsw-alias-bg-layer-1); }
.imqb-modelcat-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.imqb-modelcat-heading { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; min-width: 0; }
.imqb-modelcat-title { font-size: 13px; font-weight: 600; line-height: 20px; color: var(--dsw-alias-label-primary); }
.imqb-modelcat-count { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.imqb-modelcat-hint { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.imqb-modelcat-add { flex: none; min-width: 32px; padding-left: 8px; padding-right: 8px; font-size: 15px; line-height: 1; }
.imqb-modelcat-list { display: flex; flex-direction: column; gap: 6px; }
.imqb-modelcat-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 8px; border-radius: var(--dsw-radius-sm, 6px); background: var(--dsw-alias-bg-layer-2); }
.imqb-modelcat-item-main { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.imqb-modelcat-item-name { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.imqb-modelcat-item-ref { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.imqb-modelcat-remove { flex: none; }
.imqb-modelcat-empty { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); }
.imqb-modelcat-vision { padding-top: 8px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.imqb-modelcat-vision .imqb-cfg-field { padding: 9px 0 3px; }
.imqb-modelcat-form { display: flex; flex-direction: column; gap: 6px; padding: 8px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm, 6px); background: var(--dsw-alias-bg-layer-2); }
.imqb-modelcat-formrow { display: flex; flex-direction: column; gap: 6px; }
.imqb-modelcat-input { box-sizing: border-box; width: 100%; height: 32px; padding: 0 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm, 6px); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; }
.imqb-modelcat-input:focus { outline: none; border-color: var(--dsw-alias-label-secondary); }
.imqb-modelref { position: relative; }
.imqb-modelref-input { cursor: text; }
.imqb-modelref-menu {
  position: absolute; top: calc(100% + 4px); left: 0; right: 0; z-index: 30;
  box-sizing: border-box; max-height: 320px; overflow-y: auto; padding: 6px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm, 6px);
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 8px 24px rgba(0, 0, 0, .14);
  display: flex; flex-direction: column; gap: 1px;
}
.imqb-modelref-search {
  position: sticky; top: -6px; z-index: 2; box-sizing: border-box; width: 100%; height: 30px;
  margin: 0 0 4px; padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm, 6px);
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
  font: inherit; font-size: 12px;
}
.imqb-modelref-search:focus { outline: none; border-color: var(--dsw-alias-label-secondary); }
.imqb-modelref-group { margin: 4px 0 2px; padding: 4px 8px 2px; font-size: 11px; line-height: 1.4; color: var(--dsw-alias-label-tertiary); }
.imqb-modelref-option {
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  width: 100%; box-sizing: border-box; padding: 7px 10px;
  border: 0; border-radius: var(--dsw-radius-sm, 6px); background: transparent;
  color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 1.45;
  text-align: left; cursor: pointer;
}
.imqb-modelref-option:hover, .imqb-modelref-option[data-active="true"] { background: var(--dsw-alias-bg-layer-3); }
.imqb-modelref-option[aria-selected="true"] { background: var(--dsw-alias-bg-layer-3); }
.imqb-modelref-option-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.imqb-modelref-option-sub { flex: none; max-width: 48%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.imqb-modelref-check { flex: none; display: inline-flex; align-items: center; color: var(--dsw-alias-label-secondary); }
.imqb-modelref-empty { padding: 10px 8px; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); }
.imqb-modelcat-formactions { display: flex; align-items: center; gap: 8px; }
.imqb-modelcat-error { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-state-error-primary); }
.imqb-promptpreview { display: flex; flex-direction: column; gap: 10px; }
.imqb-promptpreview-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.imqb-promptpreview-badge { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-secondary); border: 1px solid var(--dsw-alias-border-tertiary); }
.imqb-promptitem { border: 1px solid var(--dsw-alias-border-tertiary); border-radius: 8px; padding: 10px 12px; background: var(--dsw-alias-bg-secondary); }
.imqb-promptitem-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 6px; }
.imqb-promptitem-title { font-size: 13px; color: var(--dsw-alias-label-primary); }
.imqb-promptitem-kind { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.imqb-prompttext { margin: 0; padding: 8px 10px; max-height: 280px; overflow: auto; border-radius: 6px; background: var(--dsw-alias-bg-primary); border: 1px solid var(--dsw-alias-border-tertiary); color: var(--dsw-alias-label-secondary); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.55; white-space: pre-wrap; word-break: break-word; }
.imqb-promptitem-note { margin: 6px 0 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); }
/* v0.12.0：安全与权限（三级等级预设矩阵 + 等级名单） */
.imqb-perm-table { display: flex; flex-direction: column; margin: 6px 0 2px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); overflow: hidden; }
.imqb-perm-row { display: grid; grid-template-columns: minmax(0, 1fr) repeat(3, 56px); align-items: center; gap: 8px; padding: 7px 10px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.imqb-perm-row:first-child { border-top: 0; }
.imqb-perm-row--head { padding: 6px 10px; font-size: 12px; font-weight: 600; line-height: 18px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); }
.imqb-perm-row--group { padding: 4px 10px; font-size: 11px; font-weight: 600; line-height: 16px; color: var(--dsw-alias-label-tertiary); background: var(--dsw-alias-bg-layer-2); }
.imqb-perm-name { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.imqb-perm-label { font-size: 13px; line-height: 1.45; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.imqb-perm-desc { font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.imqb-perm-cell { display: flex; align-items: center; justify-content: center; }
.imqb-perm-check { width: 16px; height: 16px; margin: 0; cursor: pointer; accent-color: var(--dsw-alias-label-primary, #2b6cff); }
.imqb-perm-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 4px 0 2px; }
.imqb-perm-dependent { display: flex; flex-direction: column; min-width: 0; transition: opacity .18s ease, filter .18s ease; }
.imqb-perm-dependent[data-disabled="true"] { opacity: 0.42; filter: grayscale(1); }
.imqb-perm-dependent[data-disabled="true"] .imqb-perm-check,
.imqb-perm-dependent[data-disabled="true"] button { cursor: not-allowed; }
.imqb-perm-dependent[data-disabled="true"] .imqb-perm-table { border-color: var(--dsw-alias-border-l2); }
/* v0.12.1：机器人权限档位胶囊（聊天-绿 / 工作-蓝 / 开发者-橙 / 自定义-灰白） */
.imqb-perm-mode { display: flex; flex-direction: column; gap: 4px; margin: 8px 0 2px; }
.imqb-perm-mode-head { display: flex; align-items: center; justify-content: space-between; gap: 8px 12px; flex-wrap: wrap; }
.imqb-perm-mode-title { font-size: 13px; font-weight: 600; line-height: 20px; color: var(--dsw-alias-label-primary); white-space: nowrap; }
.imqb-perm-capsule { display: inline-flex; align-items: center; gap: 2px; padding: 3px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md, 10px); background: var(--dsw-alias-bg-layer-2); }
.imqb-perm-mode-btn { display: inline-flex; align-items: center; gap: 6px; margin: 0; padding: 5px 14px; border: 0; border-radius: var(--dsw-radius-sm, 6px); background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 13px; font-weight: 500; line-height: 20px; white-space: nowrap; cursor: pointer; transition: background .15s ease, color .15s ease, box-shadow .15s ease; }
.imqb-perm-mode-btn:hover:not(:disabled):not([data-active="true"]) { background: var(--dsw-alias-bg-layer-3); }
.imqb-perm-mode-btn:focus-visible { outline: 2px solid var(--dsw-alias-label-secondary); outline-offset: 1px; }
.imqb-perm-mode-btn:disabled { opacity: .55; cursor: not-allowed; }
.imqb-perm-mode-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: #9ca3af; }
.imqb-perm-mode-btn[data-color="green"] .imqb-perm-mode-dot { background: #22c55e; }
.imqb-perm-mode-btn[data-color="blue"] .imqb-perm-mode-dot { background: #3b82f6; }
.imqb-perm-mode-btn[data-color="orange"] .imqb-perm-mode-dot { background: #f97316; }
.imqb-perm-mode-btn[data-color="gray"] .imqb-perm-mode-dot { background: #cbd5e1; }
.imqb-perm-mode-btn[data-color="green"][data-active="true"] { background: #16a34a; color: #fff; box-shadow: 0 1px 2px rgba(22, 163, 74, .35); }
.imqb-perm-mode-btn[data-color="blue"][data-active="true"] { background: #2563eb; color: #fff; box-shadow: 0 1px 2px rgba(37, 99, 235, .35); }
.imqb-perm-mode-btn[data-color="orange"][data-active="true"] { background: #ea580c; color: #fff; box-shadow: 0 1px 2px rgba(234, 88, 12, .35); }
.imqb-perm-mode-btn[data-color="gray"][data-active="true"] { background: #e5e7eb; color: #374151; box-shadow: inset 0 0 0 1px #d1d5db; }
.imqb-perm-mode-btn[data-active="true"] .imqb-perm-mode-dot { background: rgba(255, 255, 255, .95); }
.imqb-perm-mode-btn[data-color="gray"][data-active="true"] .imqb-perm-mode-dot { background: #9ca3af; }
/* v0.9.5：设置页自定义表情包管理（上传 + 宫格 + 图片下方标签） */
.imqb-stk { display: flex; flex-direction: column; gap: 10px; margin: 10px 0 2px; padding: 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
.imqb-stk-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 8px 12px; flex-wrap: wrap; }
.imqb-stk-heading { display: flex; align-items: baseline; gap: 8px; min-width: 0; flex-wrap: wrap; }
.imqb-stk-title { font-size: 13px; font-weight: 600; }
.imqb-stk-count { font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.imqb-stk-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.imqb-stk-drop { display: flex; align-items: center; justify-content: center; min-height: 44px; padding: 8px 12px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-tertiary); text-align: center; background: var(--dsw-alias-bg-layer-2); transition: border-color .15s ease, background .15s ease; }
.imqb-stk-drop[data-over="true"] { border-color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-1); }
.imqb-stk-notice { margin: 0; padding: 8px 10px; border-radius: var(--dsw-radius-sm, 6px); font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); overflow-wrap: anywhere; }
.imqb-stk-notice-err { color: var(--dsw-alias-state-error-primary); }
.imqb-stk-similar { display: flex; flex-direction: column; gap: 8px; padding: 10px; border: 1px solid var(--dsw-alias-state-warn-primary, var(--dsw-alias-border-l2)); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-2); }
.imqb-stk-similar-title { margin: 0; font-size: 12px; font-weight: 600; line-height: 1.6; color: var(--dsw-alias-label-primary); }
.imqb-stk-similar-list { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }
.imqb-stk-similar-item { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.imqb-stk-similar-thumb { flex: none; width: 34px; height: 34px; object-fit: contain; border-radius: 6px; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l2); }
.imqb-stk-similar-text { min-width: 0; overflow-wrap: anywhere; }
.imqb-stk-similar-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.imqb-stk-empty { margin: 4px 0; padding: 18px 8px; text-align: center; font-size: 12px; color: var(--dsw-alias-label-tertiary); border: 1px dashed var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); }
.imqb-stk-gridWrap { container-type: inline-size; }
.imqb-stk-folders { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 4px; align-items: center; }
.imqb-stk-folder-btn { display: inline-flex; align-items: center; gap: 4px; padding: 3px 10px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; cursor: pointer; }
.imqb-stk-folder-btn.is-active { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); background: var(--dsw-alias-bg-layer-2); font-weight: 600; }
.imqb-stk-folder-path { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.imqb-stk-manage { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
.imqb-stk-batchbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.imqb-stk-search { flex: 1 1 240px; min-width: 180px; height: 30px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-size: 12px; box-sizing: border-box; }
.imqb-mem-toolbar { display: grid; grid-template-columns: minmax(0, 1.35fr) 118px minmax(0, 1fr) auto; gap: 6px; align-items: center; }
.imqb-mem-toolbar .imqb-stk-search { flex: none; min-width: 0; width: 100%; }
@media (max-width: 600px) { .imqb-mem-toolbar { grid-template-columns: minmax(0, 1fr) 112px; } .imqb-mem-toolbar .imqb-stk-search:nth-of-type(2) { grid-column: 1 / -1; } .imqb-mem-toolbar > button { grid-column: 1 / -1; justify-self: start; } }
.imqb-stk-card.is-selectable { cursor: pointer; position: relative; outline: 1px dashed var(--dsw-alias-border-l2); }
.imqb-stk-card.is-selected { outline: 2px solid var(--dsw-alias-brand-primary, #4c6ef5); }
.imqb-stk-check { position: absolute; top: 6px; left: 6px; z-index: 2; width: 18px; height: 18px; border-radius: 50%; border: 1px solid var(--dsw-alias-border-l3, #999); background: var(--dsw-alias-bg-layer-1); color: #fff; font-size: 12px; line-height: 16px; text-align: center; }
.imqb-stk-card.is-selected .imqb-stk-check { background: var(--dsw-alias-brand-primary, #4c6ef5); border-color: var(--dsw-alias-brand-primary, #4c6ef5); }
.imqb-mem-list { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.imqb-mem-item { padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
.imqb-mem-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12px; margin-bottom: 4px; }
.imqb-mem-tag { padding: 1px 8px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2); font-size: 11px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.imqb-mem-id { margin-left: auto; font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.imqb-mem-content { font-size: 13px; line-height: 1.6; color: var(--dsw-alias-label-primary); white-space: pre-wrap; word-break: break-word; margin-bottom: 6px; }
.imqb-stk-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
@container (min-width: 660px) { .imqb-stk-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); } }
@container (min-width: 860px) { .imqb-stk-grid { grid-template-columns: repeat(6, minmax(0, 1fr)); } }
.imqb-stk-card { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-2); }
.imqb-stk-thumbBox { position: relative; display: flex; align-items: center; justify-content: center; aspect-ratio: 1 / 1; width: 100%; border-radius: calc(var(--dsw-radius-sm, 6px)); overflow: hidden; background: var(--dsw-alias-bg-layer-1); }
.imqb-stk-thumb { display: block; max-width: 100%; max-height: 100%; width: 100%; height: 100%; object-fit: contain; }
.imqb-stk-noimg { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.imqb-stk-badge { position: absolute; top: 4px; right: 4px; padding: 1px 5px; border-radius: 999px; font-size: 10px; line-height: 15px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l2); }
.imqb-stk-badge-ai { right: auto; left: 4px; }
.imqb-stk-name { font-size: 12px; font-weight: 500; line-height: 1.45; color: var(--dsw-alias-label-primary); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.imqb-stk-tags { display: flex; flex-wrap: wrap; gap: 4px; align-items: flex-start; }
.imqb-stk-tag { display: inline-block; max-width: 100%; padding: 1px 6px; border-radius: 999px; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.imqb-stk-tag-emo { color: var(--dsw-alias-label-primary); font-weight: 500; }
.imqb-stk-tag-more { color: var(--dsw-alias-label-tertiary); }
/* v0.56.0：表情包设置页分栏（自定义表情包 / QQ 原生表情包 / emoji / 颜文字） */
.imqb-stk-panel { display: flex; flex-direction: column; }
.imqb-stk-tabs { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; align-self: flex-start; max-width: 100%; margin: 12px 0 2px; padding: 4px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 16px; background: var(--dsw-alias-bg-layer-1); box-sizing: border-box; }
.imqb-stk-tab { display: inline-flex; align-items: center; gap: 5px; padding: 5px 14px; border: 1px solid transparent; border-radius: 12px; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 20px; font-weight: 500; cursor: pointer; white-space: nowrap; transition: background .15s ease, color .15s ease, border-color .15s ease; }
.imqb-stk-tab:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); }
.imqb-stk-tab.is-active { color: var(--dsw-alias-label-primary); font-weight: 600; background: var(--dsw-alias-bg-layer-2); border-color: var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); box-shadow: 0 1px 2px rgba(13, 50, 90, .06); }
.imqb-stk-catalog { display: flex; flex-direction: column; gap: 10px; margin: 10px 0 2px; padding: 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
.imqb-stk-catalog .imqb-stk-search, .imqb-stk-manage .imqb-stk-search { flex: 0 0 auto; width: 100%; height: 30px; }
.imqb-cat-chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.imqb-cat-gridWrap { container-type: inline-size; }
.imqb-cat-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
@container (min-width: 560px) { .imqb-cat-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } .imqb-cat-grid.imqb-cat-grid--emoji { grid-template-columns: repeat(6, minmax(0, 1fr)); } }
@container (min-width: 780px) { .imqb-cat-grid { grid-template-columns: repeat(6, minmax(0, 1fr)); } .imqb-cat-grid.imqb-cat-grid--emoji { grid-template-columns: repeat(8, minmax(0, 1fr)); } }
.imqb-cat-card { display: flex; flex-direction: column; gap: 5px; min-width: 0; padding: 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-2); }
.imqb-cat-thumbBox { position: relative; display: flex; align-items: center; justify-content: center; aspect-ratio: 1 / 1; width: 100%; border-radius: calc(var(--dsw-radius-sm, 6px)); overflow: hidden; background: var(--dsw-alias-bg-layer-1); }
.imqb-cat-thumb { display: block; width: 100%; height: 100%; object-fit: contain; }
.imqb-cat-fallback { font-size: 22px; color: var(--dsw-alias-label-tertiary); line-height: 1; }
.imqb-cat-name { font-size: 12px; font-weight: 500; line-height: 1.35; color: var(--dsw-alias-label-primary); text-align: center; overflow-wrap: anywhere; }
.imqb-cat-sub { font-size: 10px; line-height: 1.35; color: var(--dsw-alias-label-tertiary); text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.imqb-cat-types { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.imqb-cat-emoji-card { align-items: center; padding: 8px 4px 7px; }
.imqb-cat-emoji { font-family: "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "EmojiOne Color", sans-serif; font-size: 28px; line-height: 1.25; display: block; }
.imqb-cat-kao-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
@container (min-width: 520px) { .imqb-cat-kao-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container (min-width: 860px) { .imqb-cat-kao-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
.imqb-cat-kao-card { align-items: flex-start; gap: 4px; padding: 10px 12px; cursor: text; }
.imqb-cat-kao-text { font-size: 17px; line-height: 1.55; font-weight: 500; color: var(--dsw-alias-label-primary); white-space: pre-wrap; overflow-wrap: anywhere; text-align: left; }
.imqb-cat-kao-label { font-size: 11px; line-height: 1.4; color: var(--dsw-alias-label-tertiary); }
.imqb-cat-more { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 4px 0 2px; }
.imqb-cat-loading { padding: 22px 8px; text-align: center; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-tertiary); }
@media (prefers-reduced-motion: reduce) { .imqb-stk-tab { transition: none; } }
.imqb-tts-panel { display: grid; gap: 10px; margin: 2px 0 4px; padding: 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-2); }
.imqb-tts-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px 14px; align-items: start; }
.imqb-tts-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.imqb-tts-grow { flex: 1 1 200px; min-width: 0; }
.imqb-tts-voices { display: flex; flex-direction: column; gap: 6px; }
.imqb-tts-panel select.imqb-cfg-input, .imqb-tts-row select.imqb-cfg-input { font-family: inherit; font-size: 12px; line-height: 1.4; padding: 5px 8px; height: auto; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm, 6px); cursor: pointer; }
.imqb-tts-panel select.imqb-cfg-input:disabled, .imqb-tts-row select.imqb-cfg-input:disabled { opacity: 0.6; cursor: default; }
.imqb-tts-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.imqb-tts-hint { margin: 0; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.imqb-tts-note { margin: 0; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.imqb-tts-error { margin: 0; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-state-error-primary); overflow-wrap: anywhere; }
.imqb-tts-section { margin: 0; font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.imqb-tts-panel textarea { box-sizing: border-box; display: block; width: 100%; min-height: 62px; padding: 6px 8px; resize: vertical; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm, 6px); }
@media (prefers-reduced-motion: reduce) { .imqb-theme-chevron { transition: none; } .imqb-stk-drop { transition: none; } }
/* v0.17.0：设置页最下方「诊断与修复」 */
.imqb-repair { display: flex; flex-direction: column; gap: 10px; margin: 10px 0 2px; padding: 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
.imqb-repair-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.imqb-repair-count { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.imqb-repair-cats { display: flex; flex-direction: column; gap: 8px; }
.imqb-repair-cat { border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; }
.imqb-repair-cat-head { display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; cursor: pointer; user-select: none; }
.imqb-repair-cat-head:hover { background: var(--dsw-alias-bg-layer-1); }
.imqb-repair-cat-check { margin-top: 2px; width: 16px; height: 16px; flex: none; cursor: pointer; accent-color: var(--dsw-alias-brand-primary, #4c6ef5); }
.imqb-repair-cat-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.imqb-repair-cat-title { font-size: 13px; font-weight: 600; line-height: 1.5; }
.imqb-repair-cat-sub { font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.imqb-repair-cat-meta { flex: none; display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.imqb-repair-chevron { transition: transform .15s ease; display: inline-block; }
.imqb-repair-cat[data-open="true"] .imqb-repair-chevron { transform: rotate(90deg); }
.imqb-repair-items { display: flex; flex-direction: column; gap: 6px; padding: 6px 12px 10px 36px; border-top: 1px dashed var(--dsw-alias-border-l2); }
.imqb-repair-item { display: flex; align-items: flex-start; gap: 8px; font-size: 12px; line-height: 1.55; }
.imqb-repair-item input { margin-top: 3px; width: 15px; height: 15px; flex: none; accent-color: var(--dsw-alias-brand-primary, #4c6ef5); cursor: pointer; }
.imqb-repair-item-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.imqb-repair-item-label { font-weight: 500; color: var(--dsw-alias-label-primary); }
.imqb-repair-item-desc { font-size: 11px; color: var(--dsw-alias-label-tertiary); line-height: 1.5; }
.imqb-repair-item-result { margin: 2px 0 0; padding: 5px 8px; border-radius: 6px; background: var(--dsw-alias-bg-layer-1); font-size: 12px; line-height: 1.55; overflow-wrap: anywhere; white-space: pre-wrap; }
.imqb-repair-item-repair { margin: 2px 0 0; font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.imqb-repair-progress { display: flex; flex-direction: column; gap: 6px; padding-top: 10px; border-top: 1px solid var(--dsw-alias-border-l2); }
.imqb-repair-progress-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; font-size: 12px; }
.imqb-repair-progress-head strong { font-size: 13px; }
.imqb-repair-progress-label { color: var(--dsw-alias-label-secondary); flex: 1; min-width: 120px; overflow-wrap: anywhere; }
.imqb-repair-progress-num { color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.imqb-repair-bar { height: 6px; border-radius: 999px; background: var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-2)); overflow: hidden; }
.imqb-repair-bar-fill { height: 100%; border-radius: 999px; background: var(--dsw-alias-brand-primary, #4c6ef5); transition: width .2s ease; }
.imqb-repair-steps { list-style: none; margin: 0; padding: 0; max-height: 230px; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.imqb-repair-step { display: flex; gap: 6px; align-items: flex-start; padding: 4px 6px; border-radius: 6px; background: var(--dsw-alias-bg-layer-2); line-height: 1.5; }
.imqb-repair-step-no { flex: none; min-width: 24px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.imqb-repair-step-main { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.imqb-repair-step-kind { flex: none; padding: 0 6px; border-radius: 999px; font-size: 10px; line-height: 17px; border: 1px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); }
.imqb-repair-notes { margin: 4px 0 0; padding-left: 18px; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.imqb-repair-model-box { display: flex; flex-direction: column; gap: 6px; }
@media (prefers-reduced-motion: reduce) { .imqb-repair-chevron, .imqb-repair-bar-fill { transition: none; } }
/* v0.19.0：AI 知识库文件管理面板 + 网盘接入 */
.imqb-kb { display: flex; flex-direction: column; gap: 10px; margin: 8px 0 2px; padding: 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
.imqb-kb-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 8px 12px; flex-wrap: wrap; }
.imqb-kb-title { font-size: 13px; font-weight: 600; }
.imqb-kb-sub { font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.imqb-kb-btn-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.imqb-kb-pathbar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); font-size: 12px; line-height: 1.6; }
.imqb-kb-abs { font-family: var(--dsw-font-mono, ui-monospace, monospace); font-size: 11px; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; user-select: text; }
.imqb-kb-crumb { border: 0; background: transparent; padding: 0 2px; color: var(--dsw-alias-brand-primary, #2563eb); font: inherit; cursor: pointer; }
.imqb-kb-crumb:hover { text-decoration: underline; }
.imqb-kb-sep { color: var(--dsw-alias-label-tertiary); }
.imqb-kb-prefs { display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: center; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.imqb-kb-check { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; user-select: none; }
.imqb-kb-check input { width: 15px; height: 15px; margin: 0; cursor: pointer; accent-color: var(--dsw-alias-brand-primary, #2563eb); }
.imqb-kb-input { box-sizing: border-box; flex: 1 1 160px; min-width: 0; height: 30px; padding: 0 9px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; }
.imqb-kb-input:disabled { opacity: .6; }
.imqb-kb-list { display: flex; flex-direction: column; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; overflow: hidden; }
.imqb-kb-row { display: grid; grid-template-columns: minmax(150px, 1.6fr) 76px 64px minmax(110px, 1fr) auto; gap: 8px; align-items: center; padding: 7px 10px; border-top: 1px solid var(--dsw-alias-border-l2); font-size: 12px; line-height: 1.5; }
.imqb-kb-row:first-child { border-top: 0; }
.imqb-kb-row.is-head { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-tertiary); font-size: 11px; padding: 5px 10px; }
.imqb-kb-row.is-folder { background: var(--dsw-alias-bg-layer-2); }
.imqb-kb-name { display: flex; flex-direction: column; gap: 1px; min-width: 0; overflow-wrap: anywhere; }
.imqb-kb-name-main { font-weight: 500; color: var(--dsw-alias-label-primary); }
.imqb-kb-name-sub { font-size: 11px; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.imqb-kb-status { display: inline-block; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2); font-size: 11px; line-height: 17px; white-space: nowrap; }
.imqb-kb-status.is-ok { color: #1a7f37; border-color: rgba(26, 127, 55, .45); background: rgba(26, 127, 55, .08); }
.imqb-kb-status.is-err { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, transparent); }
.imqb-kb-status.is-wait { color: var(--dsw-alias-label-secondary); }
.imqb-kb-actions { display: flex; align-items: center; justify-content: flex-end; gap: 5px; flex-wrap: wrap; }
.imqb-kb-tags { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 2px; }
.imqb-kb-tag { padding: 0 5px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2); font-size: 10px; line-height: 15px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-1); }
.imqb-kb-notice { margin: 0; padding: 8px 10px; border-radius: 6px; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); white-space: pre-line; overflow-wrap: anywhere; }
.imqb-kb-notice.is-err { color: var(--dsw-alias-state-error-primary); }
.imqb-kb-drive { display: flex; flex-direction: column; gap: 8px; margin-top: 4px; padding: 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); }
.imqb-kb-drive-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.imqb-kb-drive-title { font-size: 13px; font-weight: 600; }
.imqb-kb-drive-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 7px 9px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 7px; background: var(--dsw-alias-bg-layer-1); font-size: 12px; }
.imqb-kb-drive-meta { display: flex; flex-direction: column; gap: 1px; min-width: 0; overflow-wrap: anywhere; }
.imqb-kb-quark-steps { display: flex; flex-direction: column; gap: 5px; margin: 2px 0 0; padding: 0; list-style: none; }
.imqb-kb-quark-steps li { display: flex; align-items: flex-start; gap: 7px; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.imqb-kb-quark-steps .imqb-step-no { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 17px; height: 17px; margin-top: 1px; border-radius: 50%; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l2); font-size: 10px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.imqb-kb-form { display: flex; flex-direction: column; gap: 7px; padding: 9px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); }
.imqb-kb-form-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.imqb-kb-form label { font-size: 11px; color: var(--dsw-alias-label-tertiary); min-width: 84px; }
.imqb-kb-select { height: 30px; padding: 0 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; }

/* v0.37.0：Windows 风格文件树文件管理器（本地知识库） */
.imqb-fm { gap: 9px; padding: 12px; background: linear-gradient(180deg, color-mix(in srgb, var(--dsw-alias-bg-layer-2) 42%, var(--dsw-alias-bg-layer-1)) 0%, var(--dsw-alias-bg-layer-1) 110px); }
.imqb-fm-topbar { align-items: flex-start; }
.imqb-fm-newrow { padding: 2px 0; }
.imqb-fm-shell { display: grid; grid-template-columns: 224px minmax(0, 1fr); min-height: 340px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; overflow: hidden; background: var(--dsw-alias-bg-layer-1); box-shadow: 0 1px 2px rgba(15, 23, 42, .04); }
.imqb-fm-side { display: flex; flex-direction: column; min-width: 0; max-height: 580px; border-right: 1px solid var(--dsw-alias-border-l2); background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 82%, var(--dsw-alias-bg-layer-1)); }
.imqb-fm-side-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 8px 10px 6px; border-bottom: 1px solid color-mix(in srgb, var(--dsw-alias-border-l2) 65%, transparent); }
.imqb-fm-side-title { font-size: 11px; font-weight: 700; letter-spacing: .06em; color: var(--dsw-alias-label-tertiary); text-transform: uppercase; }
.imqb-fm-side-btn { border: 0; background: transparent; color: var(--dsw-alias-label-tertiary); font: inherit; font-size: 11px; cursor: pointer; padding: 1px 5px; border-radius: 5px; }
.imqb-fm-side-btn:hover { color: var(--dsw-alias-label-primary); background: color-mix(in srgb, var(--dsw-alias-border-l2) 45%, transparent); }
.imqb-fm-quick { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 7px 8px; border-bottom: 1px solid color-mix(in srgb, var(--dsw-alias-border-l2) 65%, transparent); }
.imqb-fm-quick-title { width: 100%; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); margin-bottom: 1px; }
.imqb-fm-quick-btn { border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11px; line-height: 20px; padding: 0 8px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
.imqb-fm-quick-btn:hover { border-color: var(--dsw-alias-brand-primary, #2563eb); color: var(--dsw-alias-brand-primary, #2563eb); }
.imqb-fm-quick-btn.is-active { color: var(--dsw-alias-brand-primary, #2563eb); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary, #2563eb) 45%, transparent); background: color-mix(in srgb, var(--dsw-alias-brand-primary, #2563eb) 9%, transparent); }
.imqb-fm-tree { flex: 1; min-height: 0; overflow: auto; padding: 6px 5px 8px; scrollbar-width: thin; }
.imqb-fm-node { display: flex; align-items: center; gap: 1px; min-height: 27px; padding-right: 6px; border-radius: 6px; color: var(--dsw-alias-label-primary); transition: background .12s ease; }
.imqb-fm-node:hover { background: color-mix(in srgb, var(--dsw-alias-border-l2) 34%, transparent); }
.imqb-fm-node.is-active { background: color-mix(in srgb, var(--dsw-alias-brand-primary, #2563eb) 13%, transparent); color: var(--dsw-alias-brand-primary, #2563eb); font-weight: 600; }
.imqb-fm-root { padding-left: 4px; }
.imqb-fm-chev { flex: 0 0 20px; width: 20px; height: 22px; display: inline-flex; align-items: center; justify-content: center; padding: 0; border: 0; border-radius: 5px; background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer; }
.imqb-fm-chev:hover:not(:disabled) { color: var(--dsw-alias-label-primary); background: color-mix(in srgb, var(--dsw-alias-border-l2) 48%, transparent); }
.imqb-fm-chev:disabled { opacity: .55; cursor: default; }
.imqb-fm-chev svg { transition: transform .13s ease; }
.imqb-fm-chev[aria-expanded="true"] svg { transform: rotate(90deg); }
.imqb-fm-chev-dot { width: 3px; height: 3px; border-radius: 50%; background: currentColor; opacity: .35; }
.imqb-fm-folder-ic { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; color: #d79a22; margin-right: 1px; }
.imqb-fm-node.is-active .imqb-fm-folder-ic { color: #c98612; }
.imqb-fm-node-label { flex: 1; min-width: 0; padding: 2px 3px; border: 0; background: transparent; color: inherit; font: inherit; font-size: 12.5px; line-height: 1.45; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
.imqb-fm-tree-state { padding: 4px 8px 4px 28px; font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.imqb-fm-main { display: flex; flex-direction: column; min-width: 0; min-height: 0; background: var(--dsw-alias-bg-layer-1); }
.imqb-fm-pathbar { display: flex; align-items: center; gap: 4px 5px; flex-wrap: wrap; padding: 7px 10px; border-bottom: 1px solid var(--dsw-alias-border-l2); background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 56%, var(--dsw-alias-bg-layer-1)); font-size: 12px; line-height: 1.55; }
.imqb-fm-path-label { color: var(--dsw-alias-label-tertiary); font-size: 11px; margin-right: 2px; }
.imqb-fm-up { margin-left: auto; color: var(--dsw-alias-label-secondary); }
.imqb-fm-abs { flex-basis: 100%; font-family: var(--dsw-font-mono, ui-monospace, monospace); font-size: 11px; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; user-select: text; }
.imqb-fm-filterbar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 7px 10px; border-bottom: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); }
.imqb-fm-search { flex: 1 1 200px; height: 28px; }
.imqb-fm-select { height: 28px; }
.imqb-fm-drop { padding: 5px 10px; border-bottom: 1px dashed var(--dsw-alias-border-l2); background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 54%, var(--dsw-alias-bg-layer-1)); color: var(--dsw-alias-label-tertiary); font-size: 11.5px; line-height: 1.5; transition: background .12s ease, color .12s ease; }
.imqb-fm-drop[data-over="true"] { background: color-mix(in srgb, var(--dsw-alias-brand-primary, #2563eb) 10%, var(--dsw-alias-bg-layer-1)); color: var(--dsw-alias-brand-primary, #2563eb); }
.imqb-fm-list { display: flex; flex-direction: column; flex: 1; min-height: 0; max-height: 480px; overflow: auto; scrollbar-width: thin; }
.imqb-fm-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; align-items: center; padding: 6px 10px; border-top: 1px solid color-mix(in srgb, var(--dsw-alias-border-l2) 72%, transparent); font-size: 12px; line-height: 1.5; }
.imqb-fm-row.is-head { position: sticky; top: 0; z-index: 1; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-tertiary); font-size: 11px; font-weight: 600; padding: 5px 10px; border-top: 0; }
.imqb-fm-row:not(.is-head):hover { background: color-mix(in srgb, var(--dsw-alias-brand-primary, #2563eb) 5%, var(--dsw-alias-bg-layer-2)); }
.imqb-fm-row.is-folder { background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 48%, transparent); }
.imqb-fm-row.is-folder:hover { background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 80%, transparent); }
.imqb-fm-namecell { display: flex; align-items: flex-start; gap: 8px; min-width: 0; }
.imqb-fm-namecol { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.imqb-fm-name-btn { min-width: 0; padding: 1px 0; border: 0; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 12.5px; font-weight: 500; text-align: left; overflow-wrap: anywhere; cursor: pointer; }
.imqb-fm-name-btn:hover { color: var(--dsw-alias-brand-primary, #2563eb); text-decoration: underline; }
.imqb-fm-name-main { color: var(--dsw-alias-label-primary); font-size: 12.5px; font-weight: 500; overflow-wrap: anywhere; }
.imqb-fm-name-meta { font-size: 11px; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.imqb-fm-metachips { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 2px; }
.imqb-fm-cat { display: inline-block; padding: 0 5px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary, #2563eb) 22%, var(--dsw-alias-border-l2)); background: color-mix(in srgb, var(--dsw-alias-brand-primary, #2563eb) 7%, transparent); color: var(--dsw-alias-label-secondary); font-size: 10px; line-height: 15px; }
.imqb-fm-badge { flex: 0 0 27px; width: 27px; height: 27px; display: inline-flex; align-items: center; justify-content: center; border-radius: 7px; color: #fff; background: #64748b; font-size: 8px; font-weight: 700; letter-spacing: .02em; box-shadow: inset 0 -1px 0 rgba(0, 0, 0, .14); user-select: none; }
.imqb-fm-badge[data-kind="doc"] { background: #2b6cb0; }
.imqb-fm-badge[data-kind="sheet"] { background: #1f7a4d; }
.imqb-fm-badge[data-kind="slide"] { background: #c05621; }
.imqb-fm-badge[data-kind="pdf"] { background: #c53030; }
.imqb-fm-badge[data-kind="web"] { background: #6b46c1; }
.imqb-fm-badge[data-kind="data"] { background: #0f766e; }
.imqb-fm-badge[data-kind="image"] { background: #b7791f; }
.imqb-fm-muted { color: var(--dsw-alias-label-tertiary); font-size: 11px; overflow-wrap: anywhere; }
.imqb-fm-actions { display: flex; align-items: center; justify-content: flex-end; gap: 4px; flex-wrap: wrap; }
.imqb-fm-actions { flex-wrap: nowrap; gap: 3px; }
.imqb-fm-actions button { height: 26px; padding: 0 7px; font-size: 11px; white-space: nowrap; }
.imqb-fm-inline-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 6px; }
.imqb-fm-inline-meta .imqb-kb-status { font-size: 10px; line-height: 15px; padding: 0 5px; }
.imqb-fm-empty { flex: 1; display: flex; align-items: center; justify-content: center; padding: 28px 14px; text-align: center; font-size: 12.5px; line-height: 1.65; color: var(--dsw-alias-label-tertiary); }
@media (max-width: 920px) { .imqb-fm-shell { grid-template-columns: 190px minmax(0, 1fr); } .imqb-fm-hide-md { display: none !important; } }
@media (max-width: 720px) { .imqb-fm-shell { grid-template-columns: minmax(0, 1fr); } .imqb-fm-side { max-height: 200px; border-right: 0; border-bottom: 1px solid var(--dsw-alias-border-l2); } .imqb-fm-list { max-height: 420px; } }
@media (max-width: 560px) { .imqb-fm-hide-sm { display: none !important; } .imqb-fm-actions { flex-wrap: wrap; justify-content: flex-end; } }
@media (prefers-reduced-motion: reduce) { .imqb-fm-node, .imqb-fm-chev svg, .imqb-fm-drop { transition: none; } }
@media (max-width: 640px) { .imqb-kb-row { grid-template-columns: minmax(0, 1fr) auto; } .imqb-kb-row > .imqb-kb-col-opt { display: none; } }
/* v0.20.0：设置页顶部「用户管理」（五角色互斥名单） */
.imqb-users { display: flex; flex-direction: column; gap: 10px; margin: 0 0 12px; padding: 12px 16px 14px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg, 10px); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
.imqb-users-head { display: flex; flex-direction: column; gap: 2px; }
.imqb-users-title { margin: 0; font-size: 14px; font-weight: 600; line-height: 20px; }
.imqb-users-sub { margin: 0; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-tertiary); }
.imqb-users-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 14px; }
.imqb-users-role[data-role="blocked"] { grid-column: 1 / -1; }
@media (max-width: 560px) { .imqb-users-role[data-role="blocked"] { grid-column: auto; } }
.imqb-users-role { display: flex; flex-direction: column; gap: 4px; min-width: 0; padding: 9px 10px 8px; border: 1px solid var(--dsw-alias-border-l2); border-left: 3px solid var(--role-tone, #9ca3af); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); }
.imqb-users-role-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.imqb-users-role-title { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; line-height: 20px; }
.imqb-users-role-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--role-tone, #9ca3af); flex: none; }
.imqb-users-role-count { font-size: 12px; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-tertiary); }
.imqb-users-role .imqb-cfg-label { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.imqb-users-role .imqb-cfg-hint { margin-top: 2px; }
.imqb-cmdperm { display: flex; flex-direction: column; gap: 10px; margin: 8px 0 2px; padding: 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); transition: opacity .18s ease, filter .18s ease; }
.imqb-cmdperm[data-disabled="true"] { opacity: 0.42; filter: grayscale(1); }
.imqb-cmdperm[data-disabled="true"] .imqb-cmdperm-tile,
.imqb-cmdperm[data-disabled="true"] .imqb-cmdperm-role,
.imqb-cmdperm[data-disabled="true"] button { cursor: not-allowed; }
.imqb-cmdperm-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px 12px; flex-wrap: wrap; }
.imqb-cmdperm-heading { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.imqb-cmdperm-title { font-size: 13px; font-weight: 600; line-height: 20px; }
.imqb-cmdperm-sub { font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-tertiary); }
.imqb-cmdperm-tools { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.imqb-cmdperm-count { font-size: 12px; color: var(--dsw-alias-label-secondary); margin-right: 2px; }
.imqb-cmdperm-grid { position: relative; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; padding: 2px; user-select: none; -webkit-user-select: none; touch-action: none; }
.imqb-cmdperm-tile { position: relative; display: flex; flex-direction: column; gap: 3px; min-width: 0; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); cursor: grab; transition: border-color .12s ease, box-shadow .12s ease, background .12s ease, opacity .12s ease; }
.imqb-cmdperm-tile:hover { border-color: var(--dsw-alias-label-tertiary); }
.imqb-cmdperm-tile:focus-visible { outline: 2px solid var(--dsw-alias-label-secondary); outline-offset: 1px; }
.imqb-cmdperm-tile[data-selected="true"] { border-color: var(--dsw-alias-brand-primary, #2563eb); background: color-mix(in srgb, var(--dsw-alias-brand-primary, #2563eb) 8%, var(--dsw-alias-bg-layer-1)); box-shadow: 0 0 0 1px var(--dsw-alias-brand-primary, #2563eb); }
.imqb-cmdperm-tile[data-dragging="true"] { opacity: .5; }
.imqb-cmdperm-tile-top { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; min-width: 0; }
.imqb-cmdperm-tile code { padding: 1px 6px; border-radius: var(--dsw-radius-sm, 6px); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 600; }
.imqb-cmdperm-alias { font-size: 10px; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.imqb-cmdperm-tile-desc { font-size: 12px; line-height: 1.45; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.imqb-cmdperm-badges { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 1px; }
.imqb-cmdperm-badge { padding: 0 6px; border-radius: 999px; border: 1px solid currentColor; font-size: 10px; line-height: 16px; white-space: nowrap; opacity: .9; }
.imqb-cmdperm-marquee { position: absolute; z-index: 6; pointer-events: none; border: 1px solid var(--dsw-alias-brand-primary, #2563eb); border-radius: 4px; background: rgba(37, 99, 235, .12); }
.imqb-cmdperm-ghost { position: fixed; z-index: 10000; pointer-events: none; padding: 4px 10px; border-radius: 8px; background: #111827; color: #fff; font-size: 12px; line-height: 18px; box-shadow: 0 4px 14px rgba(0, 0, 0, .25); }
.imqb-cmdperm-roles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.imqb-cmdperm-role { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 0; padding: 9px 10px 8px; border: 1.5px solid var(--role-color, #9ca3af); border-radius: 14px; background: color-mix(in srgb, var(--role-color, #9ca3af) 6%, var(--dsw-alias-bg-layer-1)); color: var(--dsw-alias-label-primary); font: inherit; text-align: left; cursor: pointer; transition: background .14s ease, box-shadow .14s ease, transform .14s ease; }
.imqb-cmdperm-role:hover { background: color-mix(in srgb, var(--role-color, #9ca3af) 12%, var(--dsw-alias-bg-layer-1)); }
.imqb-cmdperm-role[data-active="true"] { background: color-mix(in srgb, var(--role-color, #9ca3af) 14%, var(--dsw-alias-bg-layer-1)); box-shadow: 0 0 0 2px var(--role-color, #9ca3af); }
.imqb-cmdperm-role[data-over="true"] { background: color-mix(in srgb, var(--role-color, #9ca3af) 24%, var(--dsw-alias-bg-layer-1)); box-shadow: 0 0 0 2px var(--role-color, #9ca3af); transform: translateY(-2px); }
.imqb-cmdperm-role-name { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; font-size: 12px; font-weight: 600; line-height: 18px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.imqb-cmdperm-role-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--role-color, #9ca3af); }
.imqb-cmdperm-role-count { font-size: 20px; font-weight: 700; line-height: 1.2; color: var(--role-color, #9ca3af); font-variant-numeric: tabular-nums; }
.imqb-cmdperm-role-sub { font-size: 10px; line-height: 1.4; color: var(--dsw-alias-label-tertiary); }
.imqb-cmdperm-detail { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); }
.imqb-cmdperm-detail-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.imqb-cmdperm-detail-title { font-size: 12px; font-weight: 600; line-height: 18px; color: var(--dsw-alias-label-primary); }
.imqb-cmdperm-detail-hint { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.imqb-cmdperm-detail-list { display: flex; flex-direction: column; gap: 4px; max-height: 220px; overflow: auto; }
.imqb-cmdperm-detail-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 7px; background: var(--dsw-alias-bg-layer-1); font-size: 12px; line-height: 1.5; }
.imqb-cmdperm-detail-name { min-width: 0; overflow-wrap: anywhere; }
.imqb-cmdperm-detail-name code { margin-right: 6px; font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.imqb-cmdperm-detail-desc { color: var(--dsw-alias-label-secondary); font-size: 11px; }
.imqb-cmdperm-empty { margin: 2px 0; padding: 10px 6px; text-align: center; font-size: 12px; color: var(--dsw-alias-label-tertiary); border: 1px dashed var(--dsw-alias-border-l2); border-radius: 8px; }
.imqb-cmdperm-notice { margin: 0; padding: 6px 9px; border-radius: 6px; background: var(--dsw-alias-bg-layer-2); font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
@media (max-width: 720px) {
  .imqb-users-grid { grid-template-columns: minmax(0, 1fr); }
  .imqb-cmdperm-grid { grid-template-columns: minmax(0, 1fr); }
  .imqb-cmdperm-roles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
/* ===== v0.46.0 顶部栏目切换 + 单栏目大标题卡片 + 主题色彩 ===== */
.imqb-pluginPage { background: #ffffff; }
.imqb-pluginPage[data-ui-theme="glow"] { background: #ffffff; }
.imqb-pluginPage {
  --imqb-accent-1: #0B63F6;
  --imqb-accent-2: #0D9DF0;
  --imqb-accent-3: #10C9AE;
  --imqb-accent-soft: rgba(11, 132, 240, 0.10);
  --imqb-accent-glow: rgba(11, 132, 240, 0.32);
}
.imqb-pluginPage[data-ui-accent="ocean"] {
  --imqb-accent-1: #1D4ED8;
  --imqb-accent-2: #2563EB;
  --imqb-accent-3: #38BDF8;
  --imqb-accent-soft: rgba(37, 99, 235, 0.10);
  --imqb-accent-glow: rgba(37, 99, 235, 0.32);
}
.imqb-pluginPage[data-ui-accent="mint"] {
  --imqb-accent-1: #0D9488;
  --imqb-accent-2: #14B8A6;
  --imqb-accent-3: #5EEAD4;
  --imqb-accent-soft: rgba(20, 184, 166, 0.10);
  --imqb-accent-glow: rgba(20, 184, 166, 0.32);
}
.imqb-pluginPage[data-ui-accent="ice"] {
  --imqb-accent-1: #0284C7;
  --imqb-accent-2: #06B6D4;
  --imqb-accent-3: #67E8F9;
  --imqb-accent-soft: rgba(6, 182, 212, 0.10);
  --imqb-accent-glow: rgba(6, 182, 212, 0.32);
}
.imqb-themes { display: flex; flex-direction: column; gap: 0; }
.imqb-quicknav {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
  margin: 0 0 16px; padding: 10px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 18px;
  background: var(--dsw-alias-bg-layer-1);
}
.imqb-quicknav-label { display: none; }
.imqb-quicknav-btn {
  appearance: none; padding: 9px 15px; border: 1.5px solid transparent; border-radius: 13px;
  background: var(--dsw-alias-bg-layer-2, #f5f7fa); color: var(--dsw-alias-label-secondary);
  font: inherit; font-size: 14px; font-weight: 700; line-height: 20px; cursor: pointer;
  transition: background .18s ease, border-color .18s ease, color .18s ease, box-shadow .18s ease, transform .18s ease;
}
.imqb-quicknav-btn:hover { color: var(--dsw-alias-label-primary); transform: translateY(-1px); }
.imqb-quicknav-btn.is-active {
  color: #fff; border-color: transparent;
  background: linear-gradient(110deg, var(--imqb-accent-1), var(--imqb-accent-2) 48%, var(--imqb-accent-3));
  box-shadow: 0 8px 18px -9px var(--imqb-accent-glow);
}
.imqb-quicknav-btn.is-active:hover { color: #fff; }
.imqb-quicknav-btn:focus-visible { outline: 2px solid var(--imqb-accent-2); outline-offset: 2px; }
.imqb-theme, .imqb-users.imqb-theme {
  position: relative; box-sizing: border-box; margin: 0;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 18px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
  overflow: visible;
}
.imqb-users.imqb-theme { display: block; padding: 0; gap: 0; }
.imqb-theme-hero { position: relative; }
.imqb-theme-toggle { position: absolute; top: 14px; right: 14px; z-index: 3; display: inline-flex; align-items: center; gap: 4px; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2, #d9e2ec); background: rgba(255,255,255,.78); color: var(--dsw-alias-label-secondary, #5b6b7f); font-size: 12px; line-height: 18px; cursor: pointer; backdrop-filter: blur(6px); }
.imqb-theme-toggle:hover { color: var(--imqb-accent, #2563eb); border-color: var(--imqb-accent, #2563eb); background: #fff; }
.imqb-theme.is-collapsed .imqb-theme-hero { border-bottom-left-radius: 22px; border-bottom-right-radius: 22px; }
.imqb-theme-collapse-tools { display: inline-flex; align-items: center; gap: 6px; margin-left: 4px; flex: none; }
.imqb-theme-collapse-all { flex: none; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2, #d9e2ec); background: transparent; color: var(--dsw-alias-label-secondary, #5b6b7f); font-size: 12px; line-height: 18px; cursor: pointer; white-space: nowrap; }
.imqb-theme-collapse-all:hover { color: var(--imqb-accent, #2563eb); border-color: var(--imqb-accent, #2563eb); background: #fff; }
.imqb-theme-hero { display: flex; flex-direction: column; gap: 6px; padding: 20px 22px 16px; }
.imqb-theme-title, .imqb-users.imqb-theme .imqb-users-title {
  margin: 0; font-size: 22px; line-height: 1.25; font-weight: 800; letter-spacing: -0.01em;
  color: var(--dsw-alias-label-primary);
}
.imqb-theme-summary, .imqb-users.imqb-theme .imqb-users-sub {
  margin: 0; font-size: 13px; line-height: 1.65; color: var(--dsw-alias-label-tertiary);
}
.imqb-theme-body { display: flex; flex-direction: column; padding: 4px 22px 20px; border-top: 1px solid var(--dsw-alias-border-l2); }
.imqb-theme-body > .imqb-cfg-hint { padding-top: 12px; }
.imqb-users.imqb-theme .imqb-users-grid { padding: 12px 0 2px; }

/* 主题与色彩面板 */
.imqb-appearance { display: flex; flex-direction: column; gap: 2px; }
.imqb-appearance-themes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin: 10px 0 4px; }
.imqb-appearance-theme {
  appearance: none; position: relative; display: flex; flex-direction: column; align-items: stretch; gap: 7px;
  min-width: 0; padding: 14px 14px 12px; border: 1.5px solid var(--dsw-alias-border-l2); border-radius: 16px;
  background: var(--dsw-alias-bg-layer-1); color: inherit; font: inherit; text-align: left; cursor: pointer;
  transition: border-color .18s ease, box-shadow .18s ease, transform .18s ease;
}
.imqb-appearance-theme:hover { transform: translateY(-1px); border-color: var(--imqb-accent-2); box-shadow: 0 12px 26px -20px var(--imqb-accent-glow); }
.imqb-appearance-theme.is-active {
  border-color: transparent;
  background: linear-gradient(var(--dsw-alias-bg-layer-1), var(--dsw-alias-bg-layer-1)) padding-box,
    linear-gradient(110deg, var(--imqb-accent-1), var(--imqb-accent-2) 50%, var(--imqb-accent-3)) border-box;
  box-shadow: 0 14px 30px -24px var(--imqb-accent-glow);
}
.imqb-appearance-theme-top { display: flex; align-items: center; gap: 7px; min-width: 0; }
.imqb-appearance-theme-name { font-size: 14px; font-weight: 800; line-height: 20px; color: var(--dsw-alias-label-primary); }
.imqb-appearance-theme-badge {
  padding: 2px 7px; border-radius: 999px; font-size: 10px; font-weight: 700; line-height: 15px;
  color: var(--imqb-accent-1); background: var(--imqb-accent-soft);
}
.imqb-appearance-radio {
  margin-left: auto; flex: none; width: 18px; height: 18px; border-radius: 50%; box-sizing: border-box;
  border: 2px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2));
  display: inline-flex; align-items: center; justify-content: center;
}
.is-active > .imqb-appearance-theme-top .imqb-appearance-radio,
.is-active > .imqb-appearance-radio { border-color: var(--imqb-accent-2); }
.is-active > .imqb-appearance-theme-top .imqb-appearance-radio::after,
.is-active > .imqb-appearance-radio::after {
  content: ""; width: 8px; height: 8px; border-radius: 50%;
  background: linear-gradient(135deg, var(--imqb-accent-1), var(--imqb-accent-3));
  box-shadow: 0 0 8px var(--imqb-accent-glow);
}
.imqb-appearance-theme-desc { font-size: 12px; line-height: 1.65; color: var(--dsw-alias-label-tertiary); }
.imqb-appearance-preview {
  display: flex; align-items: center; gap: 6px; margin-top: 2px; padding: 7px 8px; min-height: 42px;
  border-radius: 12px; background: var(--dsw-alias-bg-layer-2, #f5f7fa); box-sizing: border-box;
}
.imqb-appearance-preview-tabs { display: inline-flex; gap: 3px; flex: none; }
.imqb-appearance-preview-tabs i { display: block; width: 15px; height: 6px; border-radius: 999px; background: #d7e3ec; }
.imqb-appearance-preview-tabs i:first-child { width: 21px; background: var(--imqb-accent-2); }
.imqb-appearance-preview-card {
  flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; padding: 6px 8px;
  border-radius: 9px; background: #fff; border: 1px solid #e7eff5; box-sizing: border-box;
}
.imqb-appearance-preview-card i { display: block; height: 4px; border-radius: 999px; background: #dfeaf2; }
.imqb-appearance-preview-card i:first-child { width: 62%; background: var(--imqb-accent-1); opacity: .65; }
.imqb-appearance-preview.is-glow { background: #fff; border: 1px solid #edf4fa; }
.imqb-appearance-preview.is-glow .imqb-appearance-preview-card {
  border: 1.5px solid transparent;
  background: linear-gradient(#fff, #fff) padding-box,
    linear-gradient(110deg, var(--imqb-accent-1), var(--imqb-accent-2) 50%, var(--imqb-accent-3)) border-box;
  box-shadow: 0 6px 14px -8px var(--imqb-accent-glow);
}
.imqb-appearance-colors { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin: 10px 0 4px; }
.imqb-appearance-color {
  appearance: none; display: flex; align-items: center; gap: 9px; min-width: 0; padding: 10px;
  border: 1.5px solid var(--dsw-alias-border-l2); border-radius: 14px;
  background: var(--dsw-alias-bg-layer-1); color: inherit; font: inherit; text-align: left; cursor: pointer;
  transition: border-color .18s ease, box-shadow .18s ease, transform .18s ease;
}
.imqb-appearance-color:hover { transform: translateY(-1px); border-color: var(--imqb-accent-2); }
.imqb-appearance-color.is-active { border-color: var(--imqb-accent-2); box-shadow: 0 0 0 3px var(--imqb-accent-soft); }
.imqb-appearance-swatch {
  width: 30px; height: 30px; border-radius: 10px; flex: none;
  box-shadow: inset 0 1px 1px rgba(255, 255, 255, .55), 0 4px 10px -4px var(--imqb-accent-glow);
}
.imqb-appearance-color-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1; }
.imqb-appearance-color-name { font-size: 12.5px; font-weight: 800; line-height: 18px; color: var(--dsw-alias-label-primary); }
.imqb-appearance-color-desc { font-size: 10.5px; line-height: 15px; color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.imqb-appearance-color .imqb-appearance-radio { width: 16px; height: 16px; }
.imqb-appearance-color.is-active .imqb-appearance-radio::after { width: 7px; height: 7px; }
@media (max-width: 640px) {
  .imqb-appearance-themes { grid-template-columns: minmax(0, 1fr); }
  .imqb-appearance-colors { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

/* ===== 旧版流光主题样式（由 v0.47 / v0.48 覆盖，仅保留兼容） ===== */
.imqb-pluginPage[data-ui-theme="glow"] {
  --dsw-alias-bg-layer-1: #ffffff;
  --dsw-alias-bg-layer-2: #F5FAFE;
  --dsw-alias-bg-layer-3: #EDF6FC;
  --dsw-alias-border-l2: #E3EEF7;
  --dsw-alias-border-l3: #C4DBEB;
  --dsw-alias-label-primary: #10243E;
  --dsw-alias-label-secondary: #425C76;
  --dsw-alias-label-tertiary: #6E849A;
  --dsw-alias-brand-primary: var(--imqb-accent-1);
  --dsw-alias-state-success-primary: #10A88F;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-searchbox input {
  border: 1.5px solid #E3EEF7; border-radius: 16px; padding: 11px 14px; font-size: 13.5px;
  background: #fff; color: #10243E; box-shadow: 0 10px 24px -22px rgba(20, 90, 150, .35);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-searchbox input:focus {
  outline: none; border-color: var(--imqb-accent-2); box-shadow: 0 0 0 4px var(--imqb-accent-soft);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-searchbox input::placeholder { color: #8DA1B5; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users.imqb-theme {
  --mx: 50%; --my: 50%;
  position: relative; top: 0; isolation: isolate;
  border: 1.5px solid #ffffff; border-radius: 30px; background: #ffffff;
  box-shadow: 0 0 0 1px rgba(20, 90, 150, .07), 0 2px 4px rgba(20, 60, 110, .02), 0 24px 52px -34px rgba(30, 90, 160, .30);
  transition: top .28s cubic-bezier(.2, 0, 0, 1), box-shadow .28s ease;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme:hover {
  top: -2px;
  box-shadow: 0 0 0 1px rgba(20, 90, 150, .07), 0 30px 64px -34px rgba(10, 120, 210, .32);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme::before {
  content: ""; position: absolute; inset: -1.5px; border-radius: inherit; padding: 2.5px; pointer-events: none; z-index: 3;
  background:
    radial-gradient(120px circle at var(--mx) var(--my), rgba(222, 255, 252, .95) 0%, rgba(222, 255, 252, 0) 42%),
    radial-gradient(300px circle at var(--mx) var(--my), var(--imqb-accent-1) 0%, var(--imqb-accent-2) 26%, var(--imqb-accent-3) 48%, rgba(255, 255, 255, 0) 70%);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor; mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); mask-composite: exclude;
  opacity: 0; transition: opacity .22s ease;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme:hover::before { opacity: 1; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-hero { gap: 8px; padding: 28px 28px 18px; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-title,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users.imqb-theme .imqb-users-title {
  width: fit-content; font-size: 30px; line-height: 1.2; font-weight: 900; letter-spacing: -0.02em;
  background: linear-gradient(100deg, var(--imqb-accent-1) 0%, var(--imqb-accent-2) 52%, var(--imqb-accent-3) 100%);
  -webkit-background-clip: text; background-clip: text; color: transparent;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-summary,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users.imqb-theme .imqb-users-sub { font-size: 13.5px; color: #5D7088; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body { padding: 6px 28px 24px; border-top-color: #EAF3FA; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users.imqb-theme .imqb-users-grid { padding: 16px 0 4px; gap: 12px 14px; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-subblock { margin-top: 18px; padding-top: 8px; border-top-color: #EDF5FB; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-subblock-title {
  position: relative; padding-left: 13px; font-size: 14px; font-weight: 800; color: #0B5EA8; letter-spacing: .01em;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-subblock-title::before {
  content: ""; position: absolute; left: 0; top: 12px; width: 4px; height: 14px; border-radius: 999px;
  background: linear-gradient(180deg, var(--imqb-accent-1), var(--imqb-accent-3));
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-label { font-size: 13.5px; font-weight: 650; color: #183A5C; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-hint { color: #6E849A; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-field + .imqb-cfg-field { border-top-color: #EEF5FB; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-feature-list { color: #425C76; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users-role {
  border: 1px solid #EAF2FA; border-left: 3px solid var(--role-tone, #9ca3af); border-radius: 16px;
  background: #F8FBFE; transition: border-color .18s ease, box-shadow .18s ease, background .18s ease;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users-role:hover {
  background: #fff; border-color: #D9E9F6; box-shadow: 0 12px 26px -22px rgba(20, 100, 170, .35);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-theme,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-color {
  border-color: #E7F0F8; border-radius: 18px; background: #fff;
  box-shadow: 0 10px 26px -24px rgba(20, 90, 150, .35);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-theme.is-active {
  border-color: transparent;
  background: linear-gradient(#fff, #fff) padding-box,
    linear-gradient(110deg, var(--imqb-accent-1), var(--imqb-accent-2) 50%, var(--imqb-accent-3)) border-box;
  box-shadow: 0 16px 34px -24px var(--imqb-accent-glow);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-color.is-active { border-color: var(--imqb-accent-2); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-footer {
  border: 1px solid #E3EEF7; border-bottom: 0; border-radius: 20px 20px 0 0;
  background: rgba(255, 255, 255, .96);
  box-shadow: 0 -12px 30px -18px rgba(20, 90, 150, .28);
}
@media (max-width: 640px) {
  .imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-hero { padding: 22px 20px 14px; }
  .imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-title { font-size: 26px; }
  .imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body { padding: 4px 20px 20px; }
}
@media (prefers-reduced-motion: reduce) {
  .imqb-quicknav-btn, .imqb-theme, .imqb-quicknav-btn::before, .imqb-theme::before { transition: none; }
}

/* ===== v0.47.0：Material 3 Expressive 视觉升级（Google 式排版 / 大圆角 / 克制的蓝绿体系） ===== */
.imqb-pluginPage {
  --imqb-font: "Google Sans Text", "Google Sans", "Roboto Flex", "Roboto", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
  --imqb-ink: #0E2138;
  --imqb-ink-2: #445B73;
  --imqb-ink-3: #6D8298;
  --imqb-line: #E5EDF5;
  --imqb-line-soft: #EEF4FA;
  --imqb-surface: #F7FAFD;
  --imqb-accent-1: #0B57D0;
  --imqb-accent-2: #0B8FB0;
  --imqb-accent-3: #00A884;
  --imqb-accent-soft: rgba(11, 87, 208, 0.10);
  --imqb-accent-glow: rgba(11, 87, 208, 0.28);
  padding: 28px clamp(18px, 4vw, 48px) 48px;
  background: #ffffff;
  font-family: var(--imqb-font);
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}
.imqb-pluginPage[data-ui-accent="ocean"] {
  --imqb-accent-1: #174EA6;
  --imqb-accent-2: #1A73E8;
  --imqb-accent-3: #34A9D6;
  --imqb-accent-soft: rgba(26, 115, 232, 0.10);
  --imqb-accent-glow: rgba(26, 115, 232, 0.28);
}
.imqb-pluginPage[data-ui-accent="mint"] {
  --imqb-accent-1: #00695C;
  --imqb-accent-2: #00897B;
  --imqb-accent-3: #2BB6A3;
  --imqb-accent-soft: rgba(0, 137, 123, 0.10);
  --imqb-accent-glow: rgba(0, 137, 123, 0.28);
}
.imqb-pluginPage[data-ui-accent="ice"] {
  --imqb-accent-1: #0369A1;
  --imqb-accent-2: #0891B2;
  --imqb-accent-3: #22B8CF;
  --imqb-accent-soft: rgba(8, 145, 178, 0.10);
  --imqb-accent-glow: rgba(8, 145, 178, 0.28);
}
.imqb-pluginPage button, .imqb-pluginPage input, .imqb-pluginPage textarea, .imqb-pluginPage select { font-family: var(--imqb-font); }
.imqb-pluginPage .imqb-pluginPageContent { max-width: 1040px; }

/* 顶部机器人选择栏：更轻的层次与大圆角 */
.imqb-pluginPage .imqb-botSwitcher {
  gap: 14px; margin: 0 0 16px; padding: 11px 12px 11px 14px;
  border: 1px solid var(--imqb-line); border-radius: 24px; background: #ffffff;
  box-shadow: 0 1px 2px rgba(14, 42, 74, 0.03), 0 14px 36px -32px rgba(14, 42, 74, 0.24);
}
.imqb-pluginPage .imqb-botSwitcherIcon {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 42px; height: 42px; padding: 0; border-radius: 14px;
  background: linear-gradient(135deg, #EAF2FF 0%, #E8F8F3 100%);
  color: var(--imqb-accent-1);
}
.imqb-botSwitcherCopy { display: flex; flex-direction: column; gap: 1px; flex: 1; min-width: 0; }
.imqb-botSwitcherLabel { font-size: 11px; line-height: 15px; font-weight: 600; letter-spacing: 0.06em; color: var(--imqb-ink-3); }
.imqb-pluginPage .imqb-botSwitcherName { font-size: 15px; line-height: 21px; font-weight: 700; letter-spacing: -0.01em; color: var(--imqb-ink); }
.imqb-pluginPage .imqb-botSwitcher button {
  flex: none; min-height: 38px; height: 38px; padding: 0 16px; border-radius: 999px;
  border: 1px solid #DCE7F2; background: #ffffff; color: var(--imqb-accent-1);
  font-size: 13px; font-weight: 600; box-shadow: none;
  transition: background 0.18s ease, border-color 0.18s ease, transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.imqb-pluginPage .imqb-botSwitcher button:hover { background: #F3F8FF; border-color: #C9DBEE; transform: translateY(-1px); }

/* 顶部栏目：单行可横向滚动、吸顶玻璃胶囊导航 */
.imqb-pluginPage .imqb-quicknav {
  position: sticky; top: 0; z-index: 40;
  display: flex; flex-wrap: nowrap; align-items: center; gap: 2px;
  margin: 0 0 14px; padding: 6px;
  overflow-x: auto; overflow-y: hidden;
  scrollbar-width: none; -ms-overflow-style: none; scroll-behavior: smooth;
  padding-right: 22px;
  -webkit-mask-image: linear-gradient(90deg, #000 0, #000 calc(100% - 18px), transparent 100%);
  mask-image: linear-gradient(90deg, #000 0, #000 calc(100% - 18px), transparent 100%);
  border: 1px solid var(--imqb-line); border-radius: 999px;
  background: rgba(255, 255, 255, 0.88);
  -webkit-backdrop-filter: blur(20px) saturate(1.4); backdrop-filter: blur(20px) saturate(1.4);
  box-shadow: 0 1px 2px rgba(14, 42, 74, 0.04), 0 16px 38px -28px rgba(14, 42, 74, 0.30);
}
.imqb-pluginPage .imqb-quicknav::-webkit-scrollbar { display: none; }
.imqb-pluginPage .imqb-quicknav-btn {
  flex: 0 0 auto; white-space: nowrap;
  padding: 9px 15px; border: 0; border-radius: 999px;
  background: transparent; color: #52677D;
  font-size: 13.5px; line-height: 20px; font-weight: 600; letter-spacing: -0.005em;
  box-shadow: none;
  transition: background 0.18s ease, color 0.18s ease, box-shadow 0.24s ease, transform 0.24s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.imqb-pluginPage .imqb-quicknav-btn:hover { background: #F1F6FB; color: #153350; transform: none; }
.imqb-pluginPage .imqb-quicknav-btn:active { transform: scale(0.97); }
.imqb-pluginPage .imqb-quicknav-btn.is-active,
.imqb-pluginPage[data-ui-theme="classic"] .imqb-quicknav-btn.is-active {
  color: #ffffff; background: var(--imqb-accent-1);
  box-shadow: 0 3px 10px -4px var(--imqb-accent-glow), inset 0 1px 0 rgba(255, 255, 255, 0.18);
}
/* 搜索框：M3 大圆角搜索栏 + 线性放大镜图标 */
.imqb-pluginPage .imqb-cfg-searchbox { margin: 0 0 16px; }
.imqb-cfg-search-icon {
  position: absolute; left: 17px; top: 50%; transform: translateY(-50%);
  width: 18px; height: 18px; color: #70849A; pointer-events: none;
  display: inline-flex; align-items: center; justify-content: center; z-index: 1;
}
.imqb-cfg-search-icon svg { display: block; width: 18px; height: 18px; }
.imqb-pluginPage .imqb-cfg-searchbox input,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-searchbox input {
  box-sizing: border-box; width: 100%; height: 48px; padding: 0 18px 0 46px;
  border: 1px solid var(--imqb-line); border-radius: 16px;
  background: var(--imqb-surface); color: var(--imqb-ink);
  font-size: 14px; line-height: 20px; font-weight: 450; box-shadow: none;
  transition: background 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
}
.imqb-pluginPage .imqb-cfg-searchbox input::placeholder,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-searchbox input::placeholder { color: #899BB0; font-weight: 400; }
.imqb-pluginPage .imqb-cfg-searchbox input:hover { background: #F4F8FC; border-color: #D7E3EF; }
.imqb-pluginPage .imqb-cfg-searchbox input:focus,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-searchbox input:focus {
  outline: none; background: #ffffff; border-color: var(--imqb-accent-2);
  box-shadow: 0 0 0 4px var(--imqb-accent-soft);
}
.imqb-pluginPage .imqb-cfg-search-results {
  top: calc(100% + 8px); padding: 8px; border: 1px solid var(--imqb-line); border-radius: 18px;
  background: #ffffff; box-shadow: 0 26px 64px -28px rgba(13, 43, 80, 0.34), 0 2px 6px rgba(13, 43, 80, 0.05);
}
.imqb-pluginPage .imqb-cfg-search-item { padding: 11px 12px; border-radius: 12px; gap: 12px; font-size: 13.5px; }
.imqb-pluginPage .imqb-cfg-search-item:hover, .imqb-pluginPage .imqb-cfg-search-item:focus { background: #F2F7FD; }
.imqb-pluginPage .imqb-cfg-search-item small {
  padding: 3px 9px; border-radius: 999px; background: #F1F6FB; color: #5D7288;
  font-size: 11.5px; font-weight: 600; opacity: 1;
}
.imqb-pluginPage .imqb-cfg-search-empty { padding: 10px 12px; font-size: 12.5px; }

/* 主题卡片：M3 Expressive 大圆角 + 柔和轮廓 + 编辑感头部 */
.imqb-pluginPage .imqb-theme,
.imqb-pluginPage .imqb-users.imqb-theme {
  position: relative; border: 1px solid var(--imqb-line); border-radius: 28px; background: #ffffff;
  box-shadow: 0 1px 2px rgba(14, 42, 74, 0.03), 0 24px 56px -44px rgba(14, 42, 74, 0.28);
  transition: border-color 0.24s ease, box-shadow 0.28s ease, transform 0.32s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.imqb-pluginPage .imqb-theme-hero {
  position: relative; display: flex; flex-direction: row; align-items: center; justify-content: space-between; gap: 20px;
  padding: 26px 30px 24px; border-radius: 27px 27px 0 0; overflow: hidden;
  border-bottom: 1px solid var(--imqb-line-soft);
  background: linear-gradient(135deg, #F7FAFF 0%, #F8FCFB 58%, #FFFFFF 100%);
}
.imqb-theme-hero-copy { position: relative; z-index: 1; flex: 1 1 auto; display: flex; flex-direction: column; gap: 8px; min-width: 0; max-width: none; }
.imqb-theme-eyebrow {
  font-size: 11px; line-height: 16px; font-weight: 700; letter-spacing: 0.13em;
  color: var(--imqb-accent-1);
}
.imqb-pluginPage .imqb-theme-title,
.imqb-pluginPage .imqb-users.imqb-theme .imqb-users-title,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-title,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users.imqb-theme .imqb-users-title {
  width: auto; margin: 0; padding: 0; font-size: 31px; line-height: 1.24; font-weight: 750;
  letter-spacing: -0.035em; color: var(--imqb-ink);
  background: none; -webkit-background-clip: border-box; background-clip: border-box;
  -webkit-text-fill-color: currentColor;
}
.imqb-pluginPage .imqb-theme-summary,
.imqb-pluginPage .imqb-users.imqb-theme .imqb-users-sub,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-summary,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users.imqb-theme .imqb-users-sub {
  max-width: 680px; margin: 0; font-size: 14px; line-height: 1.7; font-weight: 400; color: #5B6E83;
}
.imqb-theme-hero-art { position: relative; flex: none; width: 128px; height: 86px; margin: -2px 0 -2px 0; }
.imqb-art-blob { position: absolute; display: block; }
.imqb-art-blob--a {
  right: 2px; top: 4px; width: 78px; height: 78px; transform: rotate(-12deg);
  border-radius: 38% 62% 55% 45% / 46% 42% 58% 54%;
  background: linear-gradient(135deg, var(--imqb-accent-1), var(--imqb-accent-2));
  opacity: 0.14;
}
.imqb-art-blob--b {
  right: 53px; top: 33px; width: 48px; height: 48px; transform: rotate(8deg);
  border-radius: 50% 50% 44% 56% / 55% 46% 54% 45%;
  background: linear-gradient(135deg, var(--imqb-accent-2), var(--imqb-accent-3));
  opacity: 0.22;
}
.imqb-art-blob--c {
  right: 30px; top: 27px; width: 26px; height: 26px; border-radius: 50%;
  background: #ffffff; box-shadow: inset 0 0 0 5px rgba(11, 87, 208, 0.14), 0 10px 22px -12px var(--imqb-accent-glow);
}
.imqb-pluginPage .imqb-theme-body { padding: 4px 30px 26px; border-top: 0; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body { padding: 4px 30px 26px; border-top: 0; }
.imqb-pluginPage .imqb-subblock,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-subblock {
  margin-top: 24px; padding-top: 20px; border-top: 1px solid var(--imqb-line-soft);
}
.imqb-pluginPage .imqb-subblock:first-child,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-subblock:first-child { margin-top: 0; padding-top: 8px; border-top: 0; }
.imqb-pluginPage .imqb-subblock-title,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-subblock-title {
  display: flex; align-items: center; gap: 9px; padding: 0 0 8px;
  font-size: 15.5px; line-height: 22px; font-weight: 700; letter-spacing: -0.01em; color: #142C44;
}
.imqb-pluginPage .imqb-subblock-title::before,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-subblock-title::before {
  content: ""; position: static; flex: none; width: 7px; height: 7px; border-radius: 2.5px;
  background: linear-gradient(135deg, var(--imqb-accent-1), var(--imqb-accent-3));
}
.imqb-pluginPage .imqb-cfg-field { padding: 16px 0; gap: 8px; }
.imqb-pluginPage .imqb-cfg-field + .imqb-cfg-field,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-field + .imqb-cfg-field { border-top: 1px solid var(--imqb-line-soft); }
.imqb-pluginPage .imqb-cfg-label,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-label {
  font-size: 14px; line-height: 1.5; font-weight: 600; letter-spacing: -0.005em; color: #152C45;
}
.imqb-pluginPage .imqb-cfg-hint,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-hint { font-size: 12.5px; line-height: 1.68; color: var(--imqb-ink-3); }
.imqb-pluginPage .imqb-cfg-help { font-size: 12.5px; line-height: 1.65; color: #5C7086; }
.imqb-pluginPage .imqb-feature-list,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-feature-list {
  gap: 6px; margin: 10px 0; padding: 14px 18px 14px 34px;
  border: 1px solid var(--imqb-line-soft); border-radius: 16px; background: #F8FBFD;
  color: #52687F; font-size: 12.5px; line-height: 1.7;
}
.imqb-pluginPage .imqb-feature-list li::marker { color: var(--imqb-accent-2); }
.imqb-pluginPage .imqb-theme-body input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="hidden"]),
.imqb-pluginPage .imqb-theme-body select,
.imqb-pluginPage .imqb-theme-body textarea {
  box-sizing: border-box; border: 1px solid #DCE6F1; border-radius: 13px;
  background: #F8FAFD; color: #152C45; font-size: 13.5px; line-height: 1.5; padding: 10px 13px;
  transition: background 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
}
.imqb-pluginPage .imqb-theme-body input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="hidden"]):hover,
.imqb-pluginPage .imqb-theme-body select:hover,
.imqb-pluginPage .imqb-theme-body textarea:hover { background: #ffffff; border-color: #C6D7E8; }
.imqb-pluginPage .imqb-theme-body input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="hidden"]):focus,
.imqb-pluginPage .imqb-theme-body select:focus,
.imqb-pluginPage .imqb-theme-body textarea:focus {
  outline: none; background: #ffffff; border-color: var(--imqb-accent-2);
  box-shadow: 0 0 0 4px var(--imqb-accent-soft);
}
/* 宿主输入框由 span 外壳负责描边，内部 input 必须透明，避免双层边框 */
.imqb-pluginPage .imqb-theme-body span.imqb-cfg-input,
.imqb-pluginPage .imqb-theme-body span.imqb-combo-input {
  display: flex; align-items: center; box-sizing: border-box; width: 100%; min-height: 42px;
  padding: 0 12px; border: 1px solid #DCE6F1; border-radius: 13px; background: #F8FAFD;
  font-family: inherit; font-size: 13.5px; line-height: 1.5; color: #152C45;
  transition: background 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
}
.imqb-pluginPage .imqb-theme-body span.imqb-cfg-input:hover,
.imqb-pluginPage .imqb-theme-body span.imqb-combo-input:hover { background: #ffffff; border-color: #C6D7E8; }
.imqb-pluginPage .imqb-theme-body span.imqb-cfg-input:focus-within,
.imqb-pluginPage .imqb-theme-body span.imqb-combo-input:focus-within {
  background: #ffffff; border-color: var(--imqb-accent-2); box-shadow: 0 0 0 4px var(--imqb-accent-soft);
}
.imqb-pluginPage .imqb-theme-body span.imqb-cfg-input input,
.imqb-pluginPage .imqb-theme-body span.imqb-combo-input input {
  flex: 1 1 auto; width: 100%; min-width: 0; height: 40px; margin: 0; padding: 0;
  border: 0 !important; border-radius: 0 !important; background: transparent !important; box-shadow: none !important;
  font: inherit; color: #152C45; outline: none;
}
.imqb-pluginPage .imqb-theme-body span.imqb-cfg-input input::placeholder,
.imqb-pluginPage .imqb-theme-body span.imqb-combo-input input::placeholder { color: #8DA1B5; }
.imqb-pluginPage .imqb-theme-body input[type="checkbox"] { accent-color: var(--imqb-accent-1); }
.imqb-pluginPage .imqb-theme-body button[role="switch"] { background: #D6E2EE !important; box-shadow: inset 0 0 0 1px rgba(13, 50, 90, 0.04); transition: background 0.2s ease; }
.imqb-pluginPage .imqb-theme-body button[role="switch"][aria-checked="true"] { background: linear-gradient(110deg, var(--imqb-accent-1) 0%, var(--imqb-accent-2) 68%, var(--imqb-accent-3) 100%) !important; }

/* 用户管理角色卡：统一蓝绿灰体系、去掉突兀的彩色粗边 */
.imqb-pluginPage .imqb-users.imqb-theme .imqb-users-grid { padding: 20px 0 4px; gap: 14px; }
.imqb-pluginPage .imqb-users.imqb-theme .imqb-users-role,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users-role {
  gap: 6px; padding: 16px 16px 14px;
  border: 1px solid var(--imqb-line) !important; border-left: 1px solid var(--imqb-line) !important;
  border-radius: 20px !important; background: #FBFCFE;
  box-shadow: none;
  transition: background 0.2s ease, border-color 0.2s ease, box-shadow 0.24s ease;
}
.imqb-pluginPage .imqb-users.imqb-theme .imqb-users-role:hover,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users-role:hover { background: #ffffff; border-color: #D2E1EF !important; box-shadow: 0 16px 36px -30px rgba(13, 50, 90, 0.32); }
.imqb-pluginPage .imqb-users-role[data-role="superadmin"] { --role-tone: var(--imqb-accent-1) !important; }
.imqb-pluginPage .imqb-users-role[data-role="admin"] { --role-tone: var(--imqb-accent-2) !important; }
.imqb-pluginPage .imqb-users-role[data-role="whitelist"],
.imqb-pluginPage .imqb-users-role[data-role="trusted"] { --role-tone: var(--imqb-accent-3) !important; }
.imqb-pluginPage .imqb-users-role[data-role="guest"] { --role-tone: #8296AB !important; }
.imqb-pluginPage .imqb-users-role[data-role="blocked"] { --role-tone: #5E6F82 !important; }
.imqb-pluginPage .imqb-users-role-head { margin-bottom: 4px; }
.imqb-pluginPage .imqb-users-role-title { gap: 8px; font-size: 14px; font-weight: 700; color: #142C44; }
.imqb-pluginPage .imqb-users-role-dot { width: 8px; height: 8px; }
.imqb-pluginPage .imqb-users-role-count {
  padding: 3px 9px; border-radius: 999px; background: #F1F6FB; color: #5F748A;
  font-size: 11.5px; font-weight: 600;
}
.imqb-pluginPage .imqb-users-role .imqb-cfg-label { font-size: 12.5px; font-weight: 600; color: #425C76; }

/* 主题与色彩：更大的真实预览与 M3 色彩圆片 */
.imqb-pluginPage .imqb-appearance-themes { gap: 16px; margin: 14px 0 4px; }
.imqb-pluginPage .imqb-appearance-theme {
  gap: 9px; padding: 16px; border: 1px solid var(--imqb-line); border-radius: 24px;
  background: #ffffff; box-shadow: 0 1px 2px rgba(14, 42, 74, 0.03);
  transition: transform 0.28s cubic-bezier(0.2, 0.8, 0.2, 1), border-color 0.2s ease, box-shadow 0.24s ease;
}
.imqb-pluginPage .imqb-appearance-theme:hover {
  transform: translateY(-2px); border-color: #CFDFF0;
  box-shadow: 0 20px 40px -30px rgba(13, 50, 90, 0.34);
}
.imqb-pluginPage .imqb-appearance-theme.is-active,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-theme.is-active {
  border-color: var(--imqb-accent-1); background: #ffffff;
  box-shadow: 0 0 0 4px var(--imqb-accent-soft), 0 18px 38px -30px var(--imqb-accent-glow);
}
.imqb-pluginPage .imqb-appearance-theme-name { font-size: 15px; font-weight: 700; letter-spacing: -0.015em; color: #142C44; }
.imqb-pluginPage .imqb-appearance-theme-badge { padding: 2px 8px; background: var(--imqb-accent-soft); color: var(--imqb-accent-1); font-size: 10.5px; }
.imqb-pluginPage .imqb-appearance-theme-desc { font-size: 12.5px; line-height: 1.65; color: var(--imqb-ink-3); }
.imqb-pluginPage .imqb-appearance-radio { width: 20px; height: 20px; border: 1.5px solid #C6D4E2; }
.imqb-pluginPage .imqb-appearance-preview {
  display: flex; flex-direction: column; align-items: stretch; gap: 8px;
  min-height: 136px; margin-top: 4px; padding: 12px;
  border: 1px solid #E8EFF7; border-radius: 16px; background: #F2F6FA;
}
.imqb-pluginPage .imqb-appearance-preview-tabs { display: flex; align-items: center; gap: 5px; }
.imqb-pluginPage .imqb-appearance-preview-tabs i { width: 24px; height: 6px; border-radius: 999px; background: #D3DFEB; }
.imqb-pluginPage .imqb-appearance-preview-tabs i:first-child { width: 42px; background: var(--imqb-accent-1); }
.imqb-pluginPage .imqb-appearance-preview-card {
  flex: 1; display: flex; flex-direction: column; gap: 7px; padding: 12px;
  border: 1px solid #E7EEF6; border-radius: 12px; background: #ffffff;
  box-shadow: 0 10px 24px -18px rgba(14, 50, 90, 0.26);
}
.imqb-appearance-preview-title { display: block; width: 46%; height: 8px; border-radius: 999px; background: #17324E; opacity: 0.85; }
.imqb-appearance-preview-line { display: block; width: 82%; height: 5px; border-radius: 999px; background: #DCE6F0; }
.imqb-appearance-preview-line.is-short { width: 56%; }
.imqb-appearance-preview-chips { display: flex; gap: 5px; margin-top: 2px; }
.imqb-appearance-preview-chips i { display: block; width: 28px; height: 10px; border-radius: 999px; background: #EDF3F8; }
.imqb-appearance-preview-chips i:first-child { background: color-mix(in srgb, var(--imqb-accent-1) 16%, #ffffff); }
.imqb-pluginPage .imqb-appearance-preview.is-glow {
  border-color: #DDEBF7; background: linear-gradient(135deg, #F0F7FF 0%, #F2FBF8 100%);
}
.imqb-pluginPage .imqb-appearance-preview.is-glow .imqb-appearance-preview-card {
  border: 1.5px solid transparent;
  background: linear-gradient(#ffffff, #ffffff) padding-box,
    linear-gradient(120deg, var(--imqb-accent-1), var(--imqb-accent-2) 55%, var(--imqb-accent-3)) border-box;
  box-shadow: 0 12px 28px -16px var(--imqb-accent-glow);
}
.imqb-pluginPage .imqb-appearance-preview.is-glow .imqb-appearance-preview-tabs i:first-child {
  background: linear-gradient(90deg, var(--imqb-accent-1), var(--imqb-accent-3));
}
.imqb-pluginPage .imqb-appearance-colors { gap: 12px; margin: 14px 0 4px; }
.imqb-pluginPage .imqb-appearance-color {
  position: relative; flex-direction: column; align-items: flex-start; gap: 12px;
  padding: 16px; border: 1px solid var(--imqb-line); border-radius: 20px; background: #ffffff;
  transition: transform 0.28s cubic-bezier(0.2, 0.8, 0.2, 1), border-color 0.2s ease, box-shadow 0.24s ease;
}
.imqb-pluginPage .imqb-appearance-color:hover {
  transform: translateY(-2px); border-color: #CFDFF0;
  box-shadow: 0 18px 34px -28px rgba(13, 50, 90, 0.30);
}
.imqb-pluginPage .imqb-appearance-color.is-active,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-color.is-active {
  border-color: var(--imqb-accent-1);
  background: linear-gradient(180deg, #F8FBFF 0%, #FFFFFF 100%);
  box-shadow: 0 0 0 4px var(--imqb-accent-soft);
}
.imqb-pluginPage .imqb-appearance-swatch {
  width: 44px; height: 44px; border-radius: 50%;
  box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.45), 0 10px 20px -10px var(--imqb-accent-glow);
}
.imqb-pluginPage .imqb-appearance-color.is-active .imqb-appearance-swatch {
  box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.5), 0 0 0 3px #ffffff, 0 0 0 5px var(--imqb-accent-2), 0 12px 24px -10px var(--imqb-accent-glow);
}
.imqb-pluginPage .imqb-appearance-color .imqb-appearance-radio { position: absolute; top: 14px; right: 14px; width: 18px; height: 18px; margin: 0; }
.imqb-pluginPage .imqb-appearance-color-copy { gap: 2px; }
.imqb-pluginPage .imqb-appearance-color-name { font-size: 13.5px; font-weight: 700; color: #142C44; }
.imqb-pluginPage .imqb-appearance-color-desc { font-size: 11.5px; white-space: normal; color: var(--imqb-ink-3); }

/* 固定底部保存栏：悬浮胶囊操作栏 */
.imqb-pluginPage .imqb-cfg-form { padding-bottom: 112px; }
.imqb-pluginPage .imqb-cfg-footer,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-footer {
  bottom: 16px; padding: 10px 12px 10px 22px; gap: 12px;
  border: 1px solid #E1EAF3; border-radius: 22px;
  background: rgba(255, 255, 255, 0.93);
  -webkit-backdrop-filter: blur(20px) saturate(1.4); backdrop-filter: blur(20px) saturate(1.4);
  box-shadow: 0 20px 48px -24px rgba(13, 43, 80, 0.34), 0 2px 6px rgba(13, 43, 80, 0.05);
}
.imqb-pluginPage .imqb-cfg-note { font-size: 12.5px; color: #687D93; }
.imqb-pluginPage .imqb-cfg-footer-actions { gap: 8px; }
.imqb-pluginPage .imqb-cfg-footer-actions button {
  height: 40px; padding: 0 18px; border-radius: 999px;
  font-size: 13px; font-weight: 600; letter-spacing: 0.01em;
  transition: transform 0.20s cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 0.20s ease, background 0.18s ease;
}
.imqb-pluginPage .imqb-cfg-footer-actions button:not([type="submit"]) {
  border: 1px solid #DCE6F1; background: #ffffff; color: #3E566F;
}
.imqb-pluginPage .imqb-cfg-footer-actions button:not([type="submit"]):hover:not(:disabled) { background: #F4F8FD; border-color: #C7D9EC; }
.imqb-pluginPage .imqb-cfg-footer-actions button[type="submit"] {
  border: 0; color: #ffffff !important;
  background: #0B57D0 !important; background-image: none !important;
  box-shadow: 0 8px 18px -8px var(--imqb-accent-glow);
}
.imqb-pluginPage .imqb-cfg-footer-actions button[type="submit"]:hover:not(:disabled) { background: #0A4CB8 !important; color: #ffffff !important; transform: translateY(-1px); box-shadow: 0 12px 24px -10px var(--imqb-accent-glow); }
.imqb-pluginPage .imqb-cfg-footer-actions button[type="submit"]:active:not(:disabled) { background: #083E96 !important; color: #ffffff !important; }
.imqb-pluginPage .imqb-cfg-footer-actions button[type="submit"]:disabled { background: #E7EDF4 !important; color: #93A4B6 !important; box-shadow: none; cursor: not-allowed; }
.imqb-pluginPage .imqb-cfg-footer-actions button:disabled:not([type="submit"]) { opacity: 0.55; }

/* 经典主题：更克制的平面感，去掉流光但保留同一套高级排版 */
.imqb-pluginPage[data-ui-theme="classic"] .imqb-theme,
.imqb-pluginPage[data-ui-theme="classic"] .imqb-users.imqb-theme { border-radius: 24px; box-shadow: 0 1px 2px rgba(14, 42, 74, 0.03), 0 16px 38px -36px rgba(14, 42, 74, 0.22); }
.imqb-pluginPage[data-ui-theme="classic"] .imqb-theme:hover { border-color: #D8E3EE; box-shadow: 0 1px 2px rgba(14, 42, 74, 0.03), 0 22px 44px -36px rgba(14, 42, 74, 0.26); }
.imqb-pluginPage[data-ui-theme="classic"] .imqb-theme-hero { border-radius: 23px 23px 0 0; background: linear-gradient(135deg, #FAFBFD 0%, #F7F9FC 100%); }
.imqb-pluginPage[data-ui-theme="classic"] .imqb-theme-hero-art { opacity: 0.55; }
.imqb-pluginPage[data-ui-theme="classic"] .imqb-theme-title { font-size: 29px; }

/* 流光溢彩主题基础：白底白描边大圆角卡片；v0.48 起悬停柔光跟随当前色系 */
.imqb-pluginPage[data-ui-theme="glow"] { background: #ffffff; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users.imqb-theme {
  --mx: 50%; --my: 50%; position: relative; top: 0; isolation: isolate;
  border: 1px solid #E7F0F8; border-radius: 32px; background: #ffffff;
  box-shadow: 0 1px 2px rgba(13, 55, 95, 0.04), 0 30px 68px -46px rgba(11, 87, 160, 0.32);
  transition: top 0.36s cubic-bezier(0.2, 1.05, 0.3, 1), box-shadow 0.30s ease, border-color 0.24s ease;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme:hover {
  top: -1px; border-color: var(--imqb-accent-outline);
  /* v0.48.0：参考豆包客户端输入框的细描边 + 柔和光晕；三层高斯柔光比其略宽，无裁切边界 */
  box-shadow: var(--imqb-hover-halo);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme::before,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme::after { display: none; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-hero {
  border-radius: 31px 31px 0 0; border-bottom-color: var(--imqb-line-soft);
  background: #FFFFFF;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-title { font-size: 32px; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-subblock-title { padding: 0 0 8px; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-subblock-title::before {
  position: static; width: 7px; height: 7px; border-radius: 2.5px; top: auto;
  background: linear-gradient(135deg, var(--imqb-accent-1), var(--imqb-accent-3));
}

/* 搜索高亮：跟随当前主题色 */
.imqb-pluginPage .imqb-search-flash { animation: imqbSearchFlashV047 1.8s ease; border-radius: 18px; }
@keyframes imqbSearchFlashV047 {
  0%, 55% { box-shadow: 0 0 0 3px var(--imqb-accent-soft), 0 0 0 1px var(--imqb-accent-2); background-color: color-mix(in srgb, var(--imqb-accent-2) 6%, #ffffff); }
  100% { box-shadow: 0 0 0 0 rgba(0, 0, 0, 0); background-color: transparent; }
}

@media (max-width: 760px) {
  .imqb-pluginPage { padding: 18px 14px 36px; }
  .imqb-pluginPage .imqb-theme-hero { flex-direction: row; align-items: center; gap: 12px; padding: 22px 20px 18px; }
  .imqb-theme-hero-art { width: 78px; height: 62px; opacity: 0.72; }
  .imqb-art-blob--a { width: 54px; height: 54px; right: 0; top: 4px; }
  .imqb-art-blob--b { width: 34px; height: 34px; right: 32px; top: 24px; }
  .imqb-art-blob--c { width: 18px; height: 18px; right: 18px; top: 20px; box-shadow: inset 0 0 0 3px rgba(11, 87, 208, 0.14), 0 8px 16px -10px var(--imqb-accent-glow); }
  .imqb-pluginPage .imqb-theme-title,
  .imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-title,
  .imqb-pluginPage[data-ui-theme="classic"] .imqb-theme-title { font-size: 25px; }
  .imqb-pluginPage .imqb-theme-summary { font-size: 13px; }
  .imqb-pluginPage .imqb-theme-body,
  .imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body { padding: 4px 20px 22px; }
  .imqb-pluginPage .imqb-users-grid { grid-template-columns: minmax(0, 1fr) !important; }
  .imqb-pluginPage .imqb-cfg-footer,
  .imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-footer { bottom: 10px; padding: 10px 10px 10px 16px; border-radius: 18px; }
  .imqb-pluginPage .imqb-cfg-form { padding-bottom: 108px; }
  .imqb-pluginPage .imqb-appearance-themes { grid-template-columns: minmax(0, 1fr) !important; }
  .imqb-pluginPage .imqb-appearance-colors { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
  .imqb-pluginPage .imqb-botSwitcher { margin-bottom: 12px; }
}
/* v0.47.0：文件树、诊断与维护等复杂面板融入同一套 M3 视觉 */
.imqb-pluginPage .imqb-fm { gap: 12px; padding: 16px; border: 1px solid var(--imqb-line); border-radius: 20px; background: #FBFCFE; box-shadow: none; }
.imqb-pluginPage .imqb-fm .imqb-kb-title { font-size: 14px; font-weight: 700; letter-spacing: -0.01em; color: #142C44; }
.imqb-pluginPage .imqb-fm .imqb-kb-sub { margin-top: 3px; font-size: 12px; line-height: 1.6; color: var(--imqb-ink-3); }
.imqb-pluginPage .imqb-fm .imqb-kb-prefs { gap: 8px 18px; font-size: 12.5px; color: #4E647B; }
.imqb-pluginPage .imqb-fm .imqb-kb-check input { accent-color: var(--imqb-accent-1); }
.imqb-pluginPage .imqb-fm-topbar button,
.imqb-pluginPage .imqb-fm-newrow button,
.imqb-pluginPage .imqb-stk-batchbar button {
  height: 36px; padding: 0 15px; border-radius: 999px; font-size: 12.5px; font-weight: 600;
  transition: transform 0.2s ease, border-color 0.2s ease, background 0.2s ease, box-shadow 0.2s ease;
}
.imqb-pluginPage .imqb-fm-topbar button[class*="_primary"],
.imqb-pluginPage .imqb-fm-newrow button[class*="_primary"] {
  border: 0 !important; color: #ffffff !important;
  background: #0B57D0 !important; background-image: none !important;
  box-shadow: 0 14px 26px -18px var(--imqb-accent-glow);
}
.imqb-pluginPage .imqb-fm-topbar button:not([class*="_primary"]),
.imqb-pluginPage .imqb-fm-newrow button:not([class*="_primary"]),
.imqb-pluginPage .imqb-stk-batchbar button {
  border: 1px solid var(--imqb-line) !important; background: #ffffff !important; color: #33506D !important;
}
.imqb-pluginPage .imqb-fm-topbar button:hover:not(:disabled),
.imqb-pluginPage .imqb-fm-newrow button:hover:not(:disabled),
.imqb-pluginPage .imqb-stk-batchbar button:hover:not(:disabled) { transform: translateY(-1px); border-color: #C8DAEC !important; box-shadow: 0 14px 26px -22px rgba(13, 50, 90, 0.34); }
.imqb-pluginPage .imqb-fm-topbar button:disabled,
.imqb-pluginPage .imqb-fm-newrow button:disabled,
.imqb-pluginPage .imqb-stk-batchbar button:disabled { opacity: 0.55; box-shadow: none; }
.imqb-pluginPage .imqb-kb-input,
.imqb-pluginPage .imqb-kb-select {
  height: 36px; min-height: 36px; padding: 0 12px; border: 1px solid #DCE6F1; border-radius: 11px;
  background: #ffffff; color: #152C45; font: inherit; font-size: 12.5px; line-height: 1.4;
}
.imqb-pluginPage .imqb-fm-filterbar { gap: 8px; padding: 9px 12px; border-bottom-color: var(--imqb-line-soft); background: #ffffff; }
.imqb-pluginPage .imqb-fm-filterbar .imqb-fm-search,
.imqb-pluginPage .imqb-fm-filterbar .imqb-fm-select { height: 34px; min-height: 34px; border-radius: 10px; }
.imqb-pluginPage .imqb-fm-filterbar .imqb-kb-sub { margin-left: auto; white-space: nowrap; }
.imqb-pluginPage .imqb-fm-shell { border: 1px solid var(--imqb-line); border-radius: 16px; background: #ffffff; box-shadow: 0 14px 32px -30px rgba(13, 50, 90, 0.34); }
.imqb-pluginPage .imqb-fm-side { border-right-color: var(--imqb-line-soft); background: #F8FAFD; }
.imqb-pluginPage .imqb-fm-side-head, .imqb-pluginPage .imqb-fm-pathbar { border-bottom-color: var(--imqb-line-soft); }
.imqb-pluginPage .imqb-fm-pathbar { background: #FBFCFE; }
.imqb-pluginPage .imqb-fm-row { border-top-color: var(--imqb-line-soft); }
.imqb-pluginPage .imqb-fm-row.is-head { background: #F6F9FC; color: #667C92; }
.imqb-pluginPage .imqb-fm-quick-btn { border-color: var(--imqb-line); background: #ffffff; color: #4E647B; }
.imqb-pluginPage .imqb-fm-node.is-active { background: var(--imqb-accent-soft); color: var(--imqb-accent-1); }
.imqb-pluginPage .imqb-kb-crumb { color: var(--imqb-accent-1); }
.imqb-pluginPage .imqb-fm-side-btn { border-radius: 999px; padding: 2px 8px; }
.imqb-pluginPage .imqb-fm-side-btn:hover { background: #EDF3F9; }

.imqb-pluginPage .imqb-stk .imqb-mem-list { gap: 10px; padding: 0; list-style: none; }
.imqb-pluginPage .imqb-stk .imqb-mem-item {
  padding: 14px 16px; border: 1px solid var(--imqb-line-soft); border-radius: 16px; background: #FBFCFE;
  transition: background 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
}
.imqb-pluginPage .imqb-stk .imqb-mem-item:hover { background: #ffffff; border-color: #D4E2EF; box-shadow: 0 14px 30px -28px rgba(13, 50, 90, 0.32); }
.imqb-pluginPage .imqb-stk .imqb-mem-tag {
  display: inline-flex; align-items: center; height: 22px; padding: 0 9px; border-width: 1px; border-style: solid;
  border-radius: 999px; background: color-mix(in srgb, currentColor 9%, #ffffff);
  font-size: 11.5px; font-weight: 600; line-height: 1;
}
.imqb-pluginPage .imqb-stk .imqb-mem-meta { align-items: center; gap: 8px; }
.imqb-pluginPage .imqb-stk .imqb-mem-meta strong { font-size: 13.5px; font-weight: 700; color: #142C44; }
.imqb-pluginPage .imqb-stk .imqb-mem-content { margin-top: 5px; font-size: 12.5px; line-height: 1.65; color: #4E647B; }
.imqb-pluginPage .imqb-stk-batchbar { gap: 8px; margin-bottom: 12px; }

/* 列表输入（用户管理、模型库等）外壳统一 */
.imqb-pluginPage .imqb-theme-body span.imqb-listInput {
  display: flex; align-items: center; box-sizing: border-box; flex: 1; min-width: 0; min-height: 38px;
  padding: 0 12px; border: 1px solid #DCE6F1; border-radius: 12px; background: #F8FAFD;
  font-family: inherit; font-size: 13px; transition: background 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
}
.imqb-pluginPage .imqb-theme-body span.imqb-listInput:hover { background: #ffffff; border-color: #C6D7E8; }
.imqb-pluginPage .imqb-theme-body span.imqb-listInput:focus-within { background: #ffffff; border-color: var(--imqb-accent-2); box-shadow: 0 0 0 4px var(--imqb-accent-soft); }
.imqb-pluginPage .imqb-theme-body span.imqb-listInput input {
  flex: 1 1 auto; width: 100%; min-width: 0; height: 36px; margin: 0; padding: 0;
  border: 0 !important; border-radius: 0 !important; background: transparent !important; box-shadow: none !important;
  font: inherit; color: #152C45; outline: none;
}
.imqb-pluginPage .imqb-listAdd { gap: 8px; align-items: center; }
.imqb-pluginPage .imqb-listAdd button {
  height: 36px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--imqb-line) !important;
  background: #ffffff !important; color: #33506D !important; font-size: 12.5px; font-weight: 600; white-space: nowrap;
  transition: border-color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease;
}
.imqb-pluginPage .imqb-listAdd button:hover:not(:disabled) { transform: translateY(-1px); border-color: #C8DAEC !important; box-shadow: 0 12px 22px -20px rgba(13, 50, 90, 0.34); }
.imqb-pluginPage .imqb-listAdd button:disabled { opacity: 0.5; }

/* 其他知识库 / 网盘面板延续同一圆角与留白 */
.imqb-pluginPage .imqb-kb:not(.imqb-fm) { gap: 10px; padding: 14px 16px; border: 1px solid var(--imqb-line); border-radius: 18px; background: #FBFCFE; }
.imqb-pluginPage .imqb-kb:not(.imqb-fm) .imqb-kb-toolbar button,
.imqb-pluginPage .imqb-kb:not(.imqb-fm) .imqb-kb-btn-row > button {
  height: 34px; padding: 0 13px; border-radius: 999px; font-size: 12.5px; font-weight: 600;
  border: 1px solid var(--imqb-line) !important; background: #ffffff !important; color: #33506D !important;
}
.imqb-pluginPage .imqb-kb:not(.imqb-fm) .imqb-kb-toolbar button[class*="_primary"],
.imqb-pluginPage .imqb-kb:not(.imqb-fm) .imqb-kb-btn-row > button[class*="_primary"] {
  border: 0 !important; color: #ffffff !important;
  background: #0B57D0 !important; background-image: none !important;
}
.imqb-pluginPage .imqb-kb:not(.imqb-fm) .imqb-kb-btn-row { gap: 8px; }

/* 宿主按钮统一为 M3 胶囊语言 */
.imqb-pluginPage .imqb-theme-body button[class*="_button"] {
  border-radius: 999px !important; font-weight: 600; font-size: 12.5px; letter-spacing: 0;
  transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease, background 0.2s ease;
}
.imqb-pluginPage .imqb-theme-body button[class*="_button"][class*="_primary"] {
  border: 0 !important; color: #ffffff !important;
  background: #0B57D0 !important; background-image: none !important;
  box-shadow: 0 12px 24px -18px var(--imqb-accent-glow);
}
.imqb-pluginPage .imqb-theme-body button[class*="_button"][class*="_ghost"],
.imqb-pluginPage .imqb-theme-body button[class*="_button"][class*="_outline"] {
  border: 1px solid var(--imqb-line) !important; background: #ffffff !important; color: #33506D !important;
}
.imqb-pluginPage .imqb-theme-body button[class*="_primary"]:hover:not(:disabled), .imqb-pluginPage .imqb-fm-topbar button[class*="_primary"]:hover:not(:disabled), .imqb-pluginPage .imqb-kb button[class*="_primary"]:hover:not(:disabled) { background: #0A4CB8 !important; color: #ffffff !important; }
.imqb-pluginPage .imqb-theme-body button[class*="_button"]:hover:not(:disabled) { transform: translateY(-1px); border-color: #C8DAEC !important; }
.imqb-pluginPage .imqb-theme-body button[class*="_button"]:disabled { opacity: 0.5; box-shadow: none; transform: none; }

/* 语音合成面板 */
.imqb-pluginPage .imqb-tts-panel {
  margin-top: 12px; padding: 16px; border: 1px solid var(--imqb-line-soft); border-radius: 18px; background: #FBFCFE;
}
.imqb-pluginPage .imqb-tts-actions { gap: 8px; }
.imqb-pluginPage .imqb-tts-panel .imqb-tts-voices { gap: 8px; }

@media (prefers-reduced-motion: reduce) {
  .imqb-pluginPage *, .imqb-pluginPage *::before, .imqb-pluginPage *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; }
}

/* ===== v0.48.0：流光溢彩 · 协调性与完整色系 token ===== */
.imqb-pluginPage[data-ui-theme="glow"] {
  --imqb-r-card: 32px;
  --imqb-r-panel: 20px;
  --imqb-r-inner: 16px;
  --imqb-r-control: 14px;
  --imqb-r-control-sm: 12px;
  --imqb-r-pill: 999px;
  --imqb-shadow-card: 0 1px 2px rgba(14, 42, 74, 0.03), 0 22px 52px -42px var(--imqb-accent-glow);
  --imqb-shadow-panel: 0 12px 28px -26px rgba(14, 42, 74, 0.28);
  --imqb-shadow-hover: 0 14px 30px -26px rgba(14, 42, 74, 0.34);
  --imqb-ease-spring: cubic-bezier(0.2, 1.05, 0.3, 1);
  --imqb-ease-out: cubic-bezier(0.2, 0.8, 0.2, 1);
  --imqb-control-bg: #F8FAFD;
  --imqb-panel-bg: #FBFCFE;
}
.imqb-pluginPage[data-ui-theme="glow"] :where(button, a, input, select, textarea, [role="button"]):focus-visible {
  outline: 2px solid var(--imqb-accent-2); outline-offset: 2px;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body :where(input, select, textarea):focus-visible { outline: none; }

/* 顶部机器人栏：容器色图标块与描边胶囊按钮，跟随当前色系 */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-botSwitcher {
  border-color: var(--imqb-line); border-radius: 24px; background: #FFFFFF; box-shadow: var(--imqb-shadow-card);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-botSwitcherIcon {
  border-radius: var(--imqb-r-control); background: var(--imqb-accent-container); color: var(--imqb-accent-on-container);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--imqb-accent-outline) 60%, transparent);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-botSwitcher button {
  border-color: var(--imqb-accent-outline); background: #FFFFFF; color: var(--imqb-accent-on-container);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-botSwitcher button:hover {
  background: var(--imqb-accent-hover); border-color: var(--imqb-accent-outline);
  box-shadow: 0 0 0 3px var(--imqb-accent-soft);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-botSwitcher button:active { transform: scale(0.97); }

/* v0.50.0 栏目导航：白底细线横条（不再是胶囊套胶囊）；选中为浅容器 + 底部细渐变指示，悬停为浅色容器与内描边 */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-quicknav {
  position: sticky; top: 0; z-index: 40;
  margin: 0 0 16px; padding: 4px 22px 0 2px;
  border: 0; border-bottom: 1px solid var(--imqb-line); border-radius: 0;
  background: #FFFFFF;
  box-shadow: none;
  -webkit-backdrop-filter: none; backdrop-filter: none;
  gap: 4px;
  -webkit-mask-image: linear-gradient(90deg, #000 0, #000 calc(100% - 18px), transparent 100%);
  mask-image: linear-gradient(90deg, #000 0, #000 calc(100% - 18px), transparent 100%);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-quicknav-btn {
  position: relative; top: 0; isolation: isolate;
  padding: 10px 14px 12px; border: 0; border-radius: 12px;
  background: transparent; color: var(--imqb-ink-2);
  font-size: 13.5px; line-height: 20px; font-weight: 600;
  box-shadow: none; transform: none;
  transition: background 0.18s ease, color 0.18s ease, box-shadow 0.18s ease;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-quicknav-btn::before { display: none; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-quicknav-btn:hover {
  background: var(--imqb-accent-hover); color: var(--imqb-accent-on-container);
  box-shadow: inset 0 0 0 1px var(--imqb-accent-outline);
  transform: none;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-quicknav-btn.is-active {
  color: var(--imqb-accent-on-container);
  background: var(--imqb-accent-container);
  box-shadow: inset 0 0 0 1px var(--imqb-accent-outline);
  font-weight: 700;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-quicknav-btn.is-active::after {
  content: ""; position: absolute; left: 14px; right: 14px; bottom: 0;
  height: 2px; border-radius: 2px 2px 0 0;
  background: linear-gradient(90deg, var(--imqb-accent-1), var(--imqb-accent-2));
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-quicknav-btn.is-active:hover {
  color: var(--imqb-accent-on-container);
  background: var(--imqb-accent-container);
  box-shadow: inset 0 0 0 1px var(--imqb-accent-outline);
}

/* 搜索框 */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-search-icon { color: var(--imqb-ink-3); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-searchbox input {
  border-color: var(--imqb-line); background: var(--imqb-control-bg); color: var(--imqb-ink);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-searchbox input:hover { background: #FFFFFF; border-color: var(--imqb-accent-outline); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-searchbox input:focus {
  background: #FFFFFF; border-color: var(--imqb-accent-2);
  box-shadow: 0 0 0 4px var(--imqb-accent-soft), 0 0 12px -2px var(--imqb-accent-glow);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-search-item:hover,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-search-item:focus { background: var(--imqb-accent-hover); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-search-item small { background: var(--imqb-accent-container); color: var(--imqb-accent-on-container); }

/* 主卡片与 Hero：纯白底、细描边、无大块渐变 */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users.imqb-theme {
  border: 1px solid var(--imqb-line); border-radius: var(--imqb-r-card); background: #FFFFFF;
  box-shadow: var(--imqb-shadow-card);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-hero {
  border-radius: 31px 31px 0 0; border-bottom: 1px solid var(--imqb-line-soft); background: #FFFFFF;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-eyebrow { color: var(--imqb-accent-1); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-summary,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users.imqb-theme .imqb-users-sub { color: var(--imqb-ink-3); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-art-blob--a { background: var(--imqb-accent-2); opacity: 0.10; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-art-blob--b { background: var(--imqb-accent-3); opacity: 0.20; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-art-blob--c {
  background: #FFFFFF;
  box-shadow: inset 0 0 0 5px var(--imqb-accent-outline), 0 10px 22px -12px var(--imqb-accent-glow);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-subblock-title { color: var(--imqb-ink); font-weight: 700; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-subblock-title::before { background: var(--imqb-accent-2); border-radius: 999px; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-label { color: var(--imqb-ink); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-hint,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-help,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-note { color: var(--imqb-ink-3); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-feature-list {
  border-color: var(--imqb-line-soft); border-radius: var(--imqb-r-inner); background: var(--imqb-control-bg); color: var(--imqb-ink-2);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-feature-list li::marker { color: var(--imqb-accent-2); }

/* 输入框 / 下拉 / 文本域：统一 14px 圆角、浅底、聚焦细边 + 柔光 */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="hidden"]),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body select,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body textarea {
  box-sizing: border-box; border: 1px solid var(--imqb-line); border-radius: var(--imqb-r-control);
  background: var(--imqb-control-bg); color: var(--imqb-ink); font-size: 13.5px; line-height: 1.5; padding: 10px 13px;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="hidden"]):hover,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body select:hover,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body textarea:hover { background: #FFFFFF; border-color: var(--imqb-accent-outline); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="hidden"]):focus,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body select:focus,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body textarea:focus {
  outline: none; background: #FFFFFF; border-color: var(--imqb-accent-2);
  box-shadow: 0 0 0 4px var(--imqb-accent-soft), 0 0 12px -2px var(--imqb-accent-glow);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body span.imqb-cfg-input,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body span.imqb-combo-input,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body span.imqb-listInput {
  box-sizing: border-box; min-height: 42px; padding: 0 12px; border: 1px solid var(--imqb-line);
  border-radius: var(--imqb-r-control); background: var(--imqb-control-bg); color: var(--imqb-ink); font-size: 13.5px;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body span.imqb-cfg-input:hover,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body span.imqb-combo-input:hover,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body span.imqb-listInput:hover { background: #FFFFFF; border-color: var(--imqb-accent-outline); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body span.imqb-cfg-input:focus-within,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body span.imqb-combo-input:focus-within,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body span.imqb-listInput:focus-within {
  background: #FFFFFF; border-color: var(--imqb-accent-2);
  box-shadow: 0 0 0 4px var(--imqb-accent-soft), 0 0 12px -2px var(--imqb-accent-glow);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body span.imqb-cfg-input input,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body span.imqb-combo-input input,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body span.imqb-listInput input { height: 40px; color: var(--imqb-ink); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body input::placeholder,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body textarea::placeholder { color: #8396AB; }

/* 开关：统一中性关闭 / 主题色开启 / 柔光环，禁用降低对比 */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body button[role="switch"] {
  background: #DCE5EF !important; box-shadow: inset 0 0 0 1px rgba(14, 42, 74, 0.05) !important;
  transition: background 0.2s ease, box-shadow 0.2s ease, transform 0.2s var(--imqb-ease-out) !important;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body button[role="switch"]:hover:not(:disabled) {
  box-shadow: inset 0 0 0 1px rgba(14, 42, 74, 0.05), 0 0 0 4px var(--imqb-accent-soft) !important;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body button[role="switch"][aria-checked="true"] {
  background: linear-gradient(110deg, var(--imqb-accent-1) 0%, var(--imqb-accent-2) 52%, var(--imqb-accent-3) 100%) !important;
  box-shadow: 0 3px 10px -4px var(--imqb-accent-glow), inset 0 0 0 1px rgba(255, 255, 255, 0.14) !important;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body button[role="switch"][aria-checked="true"]:hover:not(:disabled) {
  box-shadow: 0 0 0 4px var(--imqb-accent-soft), 0 4px 12px -4px var(--imqb-accent-glow) !important;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body button[role="switch"]:active:not(:disabled) { transform: scale(0.97); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body button[role="switch"]:disabled { opacity: 0.45; cursor: not-allowed; }

/* 用户管理：角色卡与主面板共用一套圆角、描边与悬停阴影 */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users.imqb-theme .imqb-users-role,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users-role {
  border: 1px solid var(--imqb-line) !important; border-radius: var(--imqb-r-panel) !important; background: var(--imqb-panel-bg);
  box-shadow: none;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users.imqb-theme .imqb-users-role:hover,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users-role:hover {
  background: #FFFFFF; border-color: var(--imqb-accent-outline) !important; box-shadow: var(--imqb-shadow-hover);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users-role-title { color: var(--imqb-ink); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users-role-count {
  background: var(--imqb-accent-container); color: var(--imqb-accent-on-container); font-weight: 600;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-users-role .imqb-cfg-label { color: var(--imqb-ink-2); }

/* 主题与色彩：预览与色卡使用当前色系 token */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-theme,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-color {
  border: 1px solid var(--imqb-line); border-radius: var(--imqb-r-panel); background: #FFFFFF;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-theme {
  isolation: isolate;
  transition: transform 0.36s var(--imqb-ease-out), border-color 0.28s ease, box-shadow 0.36s var(--imqb-ease-out);
}
/* 选中/悬停描边用渐变遮罩叠层淡入，避免整圈高饱和描边突然出现显得生硬 */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-theme::before {
  content: ""; position: absolute; inset: -1px; padding: 1px; border-radius: inherit; pointer-events: none;
  background: linear-gradient(135deg,
    color-mix(in srgb, var(--imqb-accent-1) 20%, #FFFFFF) 0%,
    color-mix(in srgb, var(--imqb-accent-2) 42%, #FFFFFF) 46%,
    color-mix(in srgb, var(--imqb-accent-3) 72%, #FFFFFF) 100%);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor; mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); mask-composite: exclude;
  opacity: 0; transition: opacity 0.34s ease;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-theme:hover::before { opacity: 0.6; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-theme.is-active::before { opacity: 1; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-theme:hover {
  border-color: transparent;
  box-shadow:
    0 0 0 4px color-mix(in srgb, var(--imqb-accent-soft) 42%, transparent),
    0 0 22px -6px color-mix(in srgb, var(--imqb-accent-glow) 32%, transparent),
    0 18px 36px -28px rgba(14, 50, 90, 0.28);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-color:hover {
  border-color: var(--imqb-accent-outline); box-shadow: var(--imqb-shadow-hover);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-theme.is-active {
  border-color: transparent; background: #FFFFFF;
  box-shadow:
    0 0 0 4px color-mix(in srgb, var(--imqb-accent-soft) 56%, transparent),
    0 0 26px -6px color-mix(in srgb, var(--imqb-accent-glow) 42%, transparent),
    0 22px 42px -34px rgba(14, 50, 90, 0.30);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-color.is-active {
  border-color: color-mix(in srgb, var(--imqb-accent-2) 58%, #FFFFFF); background: #FFFFFF;
  box-shadow:
    0 0 0 4px color-mix(in srgb, var(--imqb-accent-soft) 58%, transparent),
    0 14px 28px -24px color-mix(in srgb, var(--imqb-accent-glow) 40%, transparent);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-theme-name,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-color-name { color: var(--imqb-ink); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-theme-badge {
  background: var(--imqb-accent-container); color: var(--imqb-accent-on-container); border-radius: var(--imqb-r-pill);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-theme[data-ui-theme-option="classic"] .imqb-appearance-theme-badge {
  background: #F1F5F9; color: var(--imqb-ink-2);
}
/* 经典主题的迷你预览固定展示经典蓝绿，不随当前色系变化 */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-preview.is-classic { border-color: var(--imqb-line-soft); background: var(--imqb-control-bg); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-preview.is-classic .imqb-appearance-preview-tabs i:first-child { background: #0B57D0; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-preview.is-classic .imqb-appearance-preview-card {
  border-color: var(--imqb-line-soft); background: #FFFFFF; box-shadow: 0 10px 24px -18px rgba(14, 50, 90, 0.22);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-preview.is-classic .imqb-appearance-preview-card i:first-child { background: #17324E; opacity: 0.85; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-preview.is-classic .imqb-appearance-preview-chips i:first-child { background: #EAF2FF; box-shadow: none; }
/* 单选圆点：覆盖宿主的超椭圆角，保持正圆；选中时用柔和光圈过渡 */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-radio {
  border-color: color-mix(in srgb, var(--imqb-accent-outline) 72%, #C6D4E2);
  background: #FFFFFF; corner-shape: round;
  transition: border-color 0.24s ease, box-shadow 0.3s var(--imqb-ease-out);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-radio::after { corner-shape: round; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-theme.is-active .imqb-appearance-radio,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-color.is-active .imqb-appearance-radio {
  border-color: var(--imqb-accent-2);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--imqb-accent-soft) 62%, transparent);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-preview {
  border-color: var(--imqb-line-soft); border-radius: var(--imqb-r-inner); background: var(--imqb-control-bg);
  transition: border-color 0.3s ease, background 0.3s ease;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-preview-tabs i { background: #D9E3EE; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-preview-tabs i:first-child {
  background: linear-gradient(90deg, var(--imqb-accent-2), var(--imqb-accent-3));
  box-shadow: 0 0 8px -2px color-mix(in srgb, var(--imqb-accent-glow) 45%, transparent);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-preview-card {
  border-color: var(--imqb-line-soft); border-radius: var(--imqb-r-control); background: #FFFFFF;
  box-shadow: 0 10px 24px -20px color-mix(in srgb, var(--imqb-accent-glow) 45%, transparent);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-preview.is-glow {
  border-color: color-mix(in srgb, var(--imqb-accent-outline) 30%, #FFFFFF);
  background:
    radial-gradient(120% 115% at 100% 100%, color-mix(in srgb, var(--imqb-accent-3) 16%, transparent) 0%, transparent 64%),
    radial-gradient(110% 120% at 0% 0%, color-mix(in srgb, var(--imqb-accent-1) 9%, transparent) 0%, transparent 58%),
    #FFFFFF;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-preview.is-glow .imqb-appearance-preview-card {
  border: 1px solid transparent;
  background: linear-gradient(#FFFFFF, #FFFFFF) padding-box,
    linear-gradient(135deg,
      color-mix(in srgb, var(--imqb-accent-1) 12%, #FFFFFF) 0%,
      color-mix(in srgb, var(--imqb-accent-2) 34%, #FFFFFF) 46%,
      color-mix(in srgb, var(--imqb-accent-3) 66%, #FFFFFF) 100%) border-box;
  box-shadow:
    0 12px 26px -20px color-mix(in srgb, var(--imqb-accent-glow) 55%, transparent),
    0 1px 2px rgba(14, 50, 90, 0.04);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-preview-chips i:first-child {
  background: color-mix(in srgb, var(--imqb-accent-container) 70%, #FFFFFF);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--imqb-accent-outline) 32%, transparent);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-swatch {
  box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.5), 0 10px 20px -12px var(--imqb-accent-glow);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-appearance-color.is-active .imqb-appearance-swatch {
  box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.55), 0 0 0 3px #FFFFFF, 0 0 0 5px var(--imqb-accent-2), 0 12px 24px -12px var(--imqb-accent-glow);
}

/* 底部保存栏：统一描边、胶囊按钮与状态反馈 */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-footer {
  border: 1px solid var(--imqb-line); border-radius: 22px; background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 20px 48px -26px rgba(13, 43, 80, 0.30), 0 2px 6px rgba(13, 43, 80, 0.05);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-footer-actions button {
  border-radius: var(--imqb-r-pill); height: 40px; font-weight: 600;
  transition: transform 0.2s var(--imqb-ease-out), box-shadow 0.2s ease, background 0.18s ease, border-color 0.18s ease, color 0.18s ease;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-footer-actions button:not([type="submit"]) {
  border: 1px solid var(--imqb-line); background: #FFFFFF; color: var(--imqb-ink-2);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-footer-actions button:not([type="submit"]):hover:not(:disabled) {
  background: var(--imqb-accent-hover); border-color: var(--imqb-accent-outline); color: var(--imqb-accent-on-container);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-footer-actions button:active:not(:disabled) { transform: scale(0.97); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-footer-actions button[type="submit"] {
  border: 0; color: #FFFFFF !important;
  background: #0B57D0 !important; background-image: none !important;
  box-shadow: 0 8px 18px -8px var(--imqb-accent-glow);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-footer-actions button[type="submit"]:hover:not(:disabled) {
  transform: translateY(-1px); box-shadow: 0 12px 24px -10px var(--imqb-accent-glow);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-footer-actions button[type="submit"]:disabled {
  background: #E7EDF4 !important; color: #93A4B6 !important; box-shadow: none; transform: none; cursor: not-allowed;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-footer-actions button:disabled:not([type="submit"]) { opacity: 0.55; transform: none; }

/* 文件树 / 知识库 / 夸克 / 语音 / 诊断：统一面板圆角、按钮状态与输入控件 */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb:not(.imqb-fm),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-tts-panel {
  border: 1px solid var(--imqb-line); border-radius: var(--imqb-r-panel); background: var(--imqb-panel-bg);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm .imqb-kb-title { color: var(--imqb-ink); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm .imqb-kb-sub,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb:not(.imqb-fm) .imqb-kb-sub { color: var(--imqb-ink-3); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-shell {
  border: 1px solid var(--imqb-line); border-radius: var(--imqb-r-inner); background: #FFFFFF; box-shadow: none;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-side { border-right-color: var(--imqb-line-soft); background: var(--imqb-control-bg); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-pathbar { background: var(--imqb-panel-bg); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-row.is-head { background: #F6F9FC; color: var(--imqb-ink-3); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-node.is-active {
  background: var(--imqb-accent-container); color: var(--imqb-accent-on-container); font-weight: 600;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-side-btn:hover { background: var(--imqb-accent-hover); color: var(--imqb-accent-on-container); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-quick-btn { border-color: var(--imqb-line); color: var(--imqb-ink-2); background: #FFFFFF; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-quick-btn:hover { border-color: var(--imqb-accent-outline); background: var(--imqb-accent-hover); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-crumb { color: var(--imqb-accent-1); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-crumb:hover { color: var(--imqb-accent-on-container); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-input,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-select,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-filterbar .imqb-fm-search,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-filterbar .imqb-fm-select {
  height: 36px; min-height: 36px; padding: 0 12px; border: 1px solid var(--imqb-line);
  border-radius: var(--imqb-r-control-sm); background: var(--imqb-control-bg); color: var(--imqb-ink); font-size: 12.5px; line-height: 1.4;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-input:hover,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-select:hover,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-filterbar .imqb-fm-search:hover,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-filterbar .imqb-fm-select:hover { background: #FFFFFF; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-filterbar .imqb-fm-search,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-filterbar .imqb-fm-select { height: 34px; min-height: 34px; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-input:hover,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-select:hover { border-color: var(--imqb-accent-outline); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-input:focus,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-select:focus {
  outline: none; border-color: var(--imqb-accent-2);
  box-shadow: 0 0 0 3px var(--imqb-accent-soft), 0 0 10px -2px var(--imqb-accent-glow);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-topbar button,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-newrow button,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-stk-batchbar button,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb:not(.imqb-fm) .imqb-kb-toolbar button,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb:not(.imqb-fm) .imqb-kb-btn-row > button,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-listAdd button {
  height: 36px; padding: 0 15px; border-radius: var(--imqb-r-pill); font-size: 12.5px; font-weight: 600;
  transition: transform 0.2s var(--imqb-ease-out), background 0.18s ease, border-color 0.18s ease, box-shadow 0.2s ease, color 0.18s ease;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-topbar button[class*="_primary"],
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-newrow button[class*="_primary"],
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb:not(.imqb-fm) .imqb-kb-toolbar button[class*="_primary"],
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb:not(.imqb-fm) .imqb-kb-btn-row > button[class*="_primary"],
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body button[class*="_button"][class*="_primary"] {
  border: 0 !important; color: #FFFFFF !important;
  background: linear-gradient(115deg, var(--imqb-accent-1) 0%, var(--imqb-accent-2) 62%, var(--imqb-accent-3) 100%) !important;
  box-shadow: 0 10px 22px -16px var(--imqb-accent-glow);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-topbar button:not([class*="_primary"]),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-newrow button:not([class*="_primary"]),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-stk-batchbar button,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb:not(.imqb-fm) .imqb-kb-toolbar button:not([class*="_primary"]),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb:not(.imqb-fm) .imqb-kb-btn-row > button:not([class*="_primary"]),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-listAdd button,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body button[class*="_button"][class*="_ghost"],
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body button[class*="_button"][class*="_outline"] {
  border: 1px solid var(--imqb-line) !important; background: #FFFFFF !important; color: var(--imqb-ink-2) !important;
  box-shadow: none;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-topbar button:hover:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-newrow button:hover:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-stk-batchbar button:hover:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb:not(.imqb-fm) .imqb-kb-toolbar button:hover:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb:not(.imqb-fm) .imqb-kb-btn-row > button:hover:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-listAdd button:hover:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body button[class*="_button"]:hover:not(:disabled) {
  transform: translateY(-1px);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-topbar button:not([class*="_primary"]):hover:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-newrow button:not([class*="_primary"]):hover:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-stk-batchbar button:hover:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb:not(.imqb-fm) .imqb-kb-toolbar button:not([class*="_primary"]):hover:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb:not(.imqb-fm) .imqb-kb-btn-row > button:not([class*="_primary"]):hover:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-listAdd button:hover:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body button[class*="_button"][class*="_ghost"]:hover:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body button[class*="_button"][class*="_outline"]:hover:not(:disabled) {
  background: var(--imqb-accent-hover) !important; border-color: var(--imqb-accent-outline) !important; color: var(--imqb-accent-on-container) !important;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-topbar button[class*="_primary"]:hover:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-newrow button[class*="_primary"]:hover:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb:not(.imqb-fm) .imqb-kb-btn-row > button[class*="_primary"]:hover:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body button[class*="_button"][class*="_primary"]:hover:not(:disabled) {
  box-shadow: 0 12px 24px -14px var(--imqb-accent-glow);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-topbar button:active:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-newrow button:active:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-stk-batchbar button:active:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb:not(.imqb-fm) .imqb-kb-toolbar button:active:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-listAdd button:active:not(:disabled),
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body button[class*="_button"]:active:not(:disabled) { transform: scale(0.97); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-topbar button:disabled,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-newrow button:disabled,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-stk-batchbar button:disabled,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-listAdd button:disabled,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body button[class*="_button"]:disabled {
  opacity: 0.5; box-shadow: none; transform: none; cursor: not-allowed;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-stk .imqb-mem-item {
  border: 1px solid var(--imqb-line-soft); border-radius: var(--imqb-r-inner); background: var(--imqb-panel-bg);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-stk .imqb-mem-item:hover { background: #FFFFFF; border-color: var(--imqb-accent-outline); box-shadow: var(--imqb-shadow-hover); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-stk .imqb-mem-meta strong { color: var(--imqb-ink); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-stk .imqb-mem-content { color: var(--imqb-ink-2); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-notice { border-radius: var(--imqb-r-inner); }

/* 语义提示保留绿 / 琥珀 / 红，仅统一圆角与间距 */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-note--ok { border-radius: var(--imqb-r-inner); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-note--warn,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cfg-note--error { border-radius: var(--imqb-r-inner); }

/* 机器人权限胶囊与权限矩阵：改用当前色系，不再残留固定蓝绿橙灰胶囊 */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-mode { margin: 10px 0 4px; gap: 6px; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-mode-head { align-items: center; gap: 10px 14px; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-mode-title { font-size: 14px; font-weight: 600; color: var(--imqb-ink); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-capsule {
  gap: 2px; padding: 4px; border: 1px solid var(--imqb-line); border-radius: var(--imqb-r-pill);
  background: var(--imqb-control-bg);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-mode-btn {
  gap: 6px; padding: 7px 14px; border: 0; border-radius: var(--imqb-r-pill); background: transparent;
  color: var(--imqb-ink-2); font-size: 13px; font-weight: 600; line-height: 20px;
  transition: background 0.18s ease, color 0.18s ease, box-shadow 0.2s ease, transform 0.2s var(--imqb-ease-out);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-mode-btn:hover:not(:disabled):not([data-active="true"]) {
  background: var(--imqb-accent-hover); color: var(--imqb-accent-on-container);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-mode-btn:active:not(:disabled) { transform: scale(0.97); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-mode-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-mode-btn .imqb-perm-mode-dot {
  width: 7px; height: 7px; background: var(--imqb-accent-outline) !important;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-mode-btn[data-active="true"],
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-mode-btn[data-color="green"][data-active="true"],
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-mode-btn[data-color="blue"][data-active="true"],
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-mode-btn[data-color="orange"][data-active="true"],
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-mode-btn[data-color="gray"][data-active="true"] {
  color: #FFFFFF !important;
  background: linear-gradient(115deg, var(--imqb-accent-1) 0%, var(--imqb-accent-2) 62%, var(--imqb-accent-3) 100%) !important;
  box-shadow: 0 4px 10px -5px var(--imqb-accent-glow) !important;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-mode-btn[data-active="true"] .imqb-perm-mode-dot,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-mode-btn[data-color="gray"][data-active="true"] .imqb-perm-mode-dot {
  background: rgba(255, 255, 255, 0.95) !important;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-table {
  border: 1px solid var(--imqb-line); border-radius: var(--imqb-r-inner); background: #FFFFFF; overflow: hidden;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-row { border-top: 1px solid var(--imqb-line-soft); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-row--head { background: var(--imqb-control-bg); color: var(--imqb-ink-2); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-row--group { background: #F8FAFD; color: var(--imqb-ink-3); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-label { color: var(--imqb-ink); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-desc { color: var(--imqb-ink-3); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-check { accent-color: var(--imqb-accent-1) !important; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-perm-dependent[data-disabled="true"] { opacity: 0.45; }

/* 夸克网盘 / 知识库旧面板：去掉虚线边框与宿主变量，接入统一面板 token */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-form {
  gap: 10px; padding: 14px; border: 1px solid var(--imqb-line) !important; border-radius: var(--imqb-r-inner) !important;
  background: #FFFFFF !important;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-drive {
  gap: 10px; padding: 14px; border: 1px solid var(--imqb-line) !important; border-radius: var(--imqb-r-inner) !important;
  background: var(--imqb-control-bg) !important;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-drive-title { font-size: 13.5px; font-weight: 700; color: var(--imqb-ink); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-drive-item {
  border: 1px solid var(--imqb-line-soft) !important; border-radius: var(--imqb-r-control) !important; background: #FFFFFF !important; color: var(--imqb-ink-2);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-row {
  border-top: 1px solid var(--imqb-line-soft); color: var(--imqb-ink-2); font-size: 12.5px;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-row.is-head { background: var(--imqb-control-bg); color: var(--imqb-ink-3); font-size: 11.5px; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-row.is-folder { background: #F8FAFD; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-tag {
  padding: 1px 8px; border: 1px solid var(--imqb-line); border-radius: var(--imqb-r-pill);
  background: var(--imqb-control-bg); color: var(--imqb-ink-2); font-size: 10.5px; line-height: 16px;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-notice {
  padding: 10px 12px; border: 1px solid var(--imqb-line-soft); border-radius: var(--imqb-r-inner);
  background: var(--imqb-control-bg); color: var(--imqb-ink-2);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-quark-steps li { gap: 9px; color: var(--imqb-ink-2); font-size: 12.5px; line-height: 1.65; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-kb-quark-steps .imqb-step-no {
  width: 20px; height: 20px; margin-top: 0; border: 0; border-radius: 50%;
  background: var(--imqb-accent-container); color: var(--imqb-accent-on-container); font-weight: 700; font-size: 11px;
}

/* 其他仍使用宿主旧变量的内部卡片与虚线占位：统一为实线细描边 + 16px 圆角 */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-modelcat {
  gap: 10px; padding: 14px; border: 1px solid var(--imqb-line); border-radius: var(--imqb-r-inner);
  background: var(--imqb-panel-bg);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-modelcat-title { color: var(--imqb-ink); font-weight: 600; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-modelcat-count,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-modelcat-hint,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-modelcat-empty { color: var(--imqb-ink-3); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-modelcat-item {
  padding: 10px 12px; border: 1px solid var(--imqb-line-soft); border-radius: var(--imqb-r-control); background: #FFFFFF;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-modelcat-item-name { color: var(--imqb-ink); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-modelcat-item-ref { color: var(--imqb-ink-3); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-modelcat-form {
  padding: 12px; border: 1px solid var(--imqb-line) !important; border-radius: var(--imqb-r-inner) !important; background: var(--imqb-control-bg) !important;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-modelcat-input {
  height: 38px; padding: 0 12px; border: 1px solid var(--imqb-line); border-radius: var(--imqb-r-control);
  background: #FFFFFF; color: var(--imqb-ink); font-size: 13px;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-modelcat-input:focus { border-color: var(--imqb-accent-2); box-shadow: 0 0 0 3px var(--imqb-accent-soft); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-stk-drop,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-stk-empty,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-cmdperm-empty {
  border: 1px solid var(--imqb-line) !important; border-radius: var(--imqb-r-control) !important;
  background: var(--imqb-control-bg); color: var(--imqb-ink-3);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-items { border-top: 1px solid var(--imqb-line-soft) !important; }
/* 诊断与修复面板：去掉宿主灰蓝底与固定品牌色，统一为白底细描边 + 当前色系进度条 */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair {
  border: 1px solid var(--imqb-line); border-radius: var(--imqb-r-inner); background: #FFFFFF; color: var(--imqb-ink);
  box-shadow: 0 12px 26px -24px var(--imqb-accent-glow);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-count,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-cat-sub,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-cat-meta,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-item-desc,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-item-repair,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-progress-label,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-progress-num,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-notes { color: var(--imqb-ink-3); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-cat {
  border: 1px solid var(--imqb-line-soft); border-radius: var(--imqb-r-inner); background: #FFFFFF;
  transition: border-color 0.2s ease, box-shadow 0.22s var(--imqb-ease-out), background 0.2s ease;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-cat:hover {
  border-color: var(--imqb-accent-outline); box-shadow: var(--imqb-shadow-hover);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-cat-head:hover { background: var(--imqb-control-bg); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-cat-title,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-item-label,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-progress-head strong { color: var(--imqb-ink); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-cat-check,
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-item input { accent-color: var(--imqb-accent-1) !important; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-items { background: var(--imqb-control-bg); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-item-result {
  border: 1px solid var(--imqb-line-soft); border-radius: var(--imqb-r-control); background: #FFFFFF; color: var(--imqb-ink-2);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-progress { border-top: 1px solid var(--imqb-line-soft); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-bar {
  height: 6px; background: var(--imqb-accent-soft); box-shadow: inset 0 0 0 1px var(--imqb-line-soft);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-bar-fill {
  background: linear-gradient(90deg, var(--imqb-accent-1) 0%, var(--imqb-accent-2) 62%, var(--imqb-accent-3) 100%);
  box-shadow: 0 0 10px -2px var(--imqb-accent-glow);
  transition: width 0.28s var(--imqb-ease-out);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-step {
  padding: 5px 8px; border-radius: var(--imqb-r-control); background: var(--imqb-control-bg); color: var(--imqb-ink-2);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-step-no { min-width: 26px; color: var(--imqb-ink-3); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-repair-step-kind {
  border: 1px solid var(--imqb-line); background: #FFFFFF; color: var(--imqb-ink-3);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-fm-drop { border-bottom: 1px solid var(--imqb-line-soft) !important; background: #F8FAFD !important; color: var(--imqb-ink-3); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-stk-card.is-selectable { outline: 1px solid var(--imqb-line) !important; border-radius: var(--imqb-r-inner); }

/* 分段选择控件（宿主 SegmentedControl）：浅底轨道 + 主题容器选中块，替代旧灰底白块阴影 */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body [role="tablist"] {
  padding: 3px !important; border: 1px solid var(--imqb-line); border-radius: var(--imqb-r-control) !important;
  background: var(--imqb-control-bg) !important;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body [role="tablist"] [role="tab"] {
  border-radius: 11px !important; color: var(--imqb-ink-2); font-weight: 500;
  transition: color 0.18s ease, background 0.18s ease;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body [role="tablist"] [role="tab"]:hover:not(:disabled) { color: var(--imqb-accent-on-container); }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body [role="tablist"] [role="tab"][aria-selected="true"] { color: var(--imqb-accent-on-container); font-weight: 600; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body [role="tablist"] [class*="_indicator"] {
  border-radius: 11px !important; background: var(--imqb-accent-container) !important;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--imqb-accent-outline) 58%, transparent), 0 3px 10px -7px var(--imqb-accent-glow) !important;
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body [role="tablist"][data-disabled="true"],
.imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-body [role="tablist"]:has([role="tab"]:disabled) { opacity: 0.55; }

@media (max-width: 760px) {
  .imqb-pluginPage[data-ui-theme="glow"] .imqb-art-blob--c { box-shadow: inset 0 0 0 3px var(--imqb-accent-outline), 0 8px 16px -10px var(--imqb-accent-glow); }
  .imqb-pluginPage[data-ui-theme="glow"] .imqb-theme { border-radius: 26px; }
  .imqb-pluginPage[data-ui-theme="glow"] .imqb-theme-hero { border-radius: 25px 25px 0 0; }
}

`;
		const PAIRING_CSS = `
.imqb-pair { min-width: 0; container-type: inline-size; display: grid; gap: 10px; margin: 4px 0 16px; padding: 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); color: var(--dsw-alias-label-primary); }
.imqb-pairHeader, .imqb-pairToolbar, .imqb-pairMemberActions, .imqb-pairMemberEdit { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.imqb-pairHeader { gap: 12px; }
.imqb-pairTitle { display: flex; align-items: baseline; gap: 6px; min-width: 0; font-size: 13px; }
.imqb-pairCount, .imqb-pairHint, .imqb-pairMemberMeta { font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.imqb-pairToolbar { margin-left: auto; }
.imqb-pairHint { margin: 0; overflow-wrap: anywhere; }
.imqb-pairHint[role="status"] { white-space: pre-line; }
.imqb-pairError { margin: 0; color: var(--dsw-alias-state-error-primary); }
.imqb-pairMembers { list-style: none; padding: 0; margin: 0; }
.imqb-pairMember { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 12px; padding: 12px 0 2px; border-top: 1px solid var(--dsw-alias-border-l2); }
.imqb-pairMember + .imqb-pairMember { margin-top: 10px; }
.imqb-pairMemberMain { min-width: 0; display: grid; gap: 4px; }
.imqb-pairMemberName { font-size: 13px; font-weight: 500; overflow-wrap: anywhere; }
.imqb-pairIdentity { display: flex; align-items: center; gap: 6px; min-width: 0; }
.imqb-pairMemberOpenId { min-width: 0; font-family: var(--dsw-font-mono, ui-monospace, monospace); font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; user-select: text; }
.imqb-pairCopy { flex: none; }
.imqb-pairMemberEdit { justify-content: flex-end; max-width: 280px; }
.imqb-pairMemberEdit > :first-child { flex: 1 1 120px; min-width: 0; }
.imqb-pairDialog { display: grid; gap: 12px; color: var(--dsw-alias-label-primary); }
.imqb-pairSectionTitle { margin: 0; font-size: 13px; font-weight: 600; }
.imqb-pairSteps { margin: 0; padding-left: 18px; font-size: 12px; line-height: 1.8; color: var(--dsw-alias-label-secondary); }
.imqb-pairExample { margin: 0; padding: 8px 10px; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-2); white-space: pre-wrap; font-size: 12px; }
.imqb-pairTextarea { box-sizing: border-box; width: 100%; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-3); font: inherit; color: var(--dsw-alias-label-primary); line-height: 1.5; resize: vertical; }
.imqb-pairTextarea:focus-visible { outline: 2px solid var(--dsw-focus-ring-color); outline-offset: 2px; }
.imqb-pairModal { width: min(560px, calc(100vw - 32px)); max-height: 100%; overflow: auto; }
.imqb-pairManual { display: grid; gap: 10px; padding: 8px 0; }
.imqb-pairResults { display: grid; gap: 10px; padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l2); }
.imqb-pairResultList { list-style: none; margin: 0; padding: 0; max-height: 240px; overflow-y: auto; }
.imqb-pairResult { display: grid; gap: 4px; padding: 10px 0; }
.imqb-pairResult + .imqb-pairResult { border-top: 1px solid var(--dsw-alias-border-l2); }
.imqb-pairResultTitle, .imqb-pairFooter { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.imqb-pairResultState { display: inline-flex; flex: none; align-items: center; gap: 4px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.imqb-pairFooter { flex-wrap: wrap; }
.imqb-pairCodeCard { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; padding: 12px; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-2); }
.imqb-pairCodeMain, .imqb-pairCodeActions { display: flex; align-items: center; gap: 8px; }
.imqb-pairCodeValue { font-size: 24px; letter-spacing: 4px; font-weight: 600; }
.imqb-pairCodeMeta { font-size: 12px; color: var(--dsw-alias-label-secondary); }
@container (max-width: 480px) {
  .imqb-pairHeader { flex-direction: column; align-items: stretch; gap: 8px; }
  .imqb-pairToolbar { margin-left: 0; }
  .imqb-pairMember { grid-template-columns: minmax(0, 1fr); gap: 8px; }
  .imqb-pairMemberActions, .imqb-pairMemberEdit { justify-content: flex-end; margin-left: auto; }
}
`;
		const BOT_MANAGER_CSS = `
.imqb-botSwitcher {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  margin: 0 0 20px; padding: 12px 14px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg);
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
}
.imqb-botSwitcherIcon { flex: none; display: block; color: var(--dsw-alias-label-secondary); }
.imqb-botSwitcherName {
  flex: 1; min-width: 0; font-size: 14px; font-weight: 600; line-height: 1.5;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.imqb-botModal { width: min(560px, calc(100vw - 32px)); max-height: 100%; overflow: auto; }
.imqb-botModalBody { display: flex; flex-direction: column; gap: 14px; color: var(--dsw-alias-label-primary); }
.imqb-botModalSectionTitle { margin: 0; font-size: 13px; font-weight: 600; }
.imqb-botModalHint { margin: 0; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.imqb-botModalError { margin: 0; font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; color: var(--dsw-alias-state-error-primary); }
.imqb-botList { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
.imqb-botRow {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  padding: 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-2);
}
.imqb-botRow--active { border-color: var(--dsw-alias-label-secondary); }
.imqb-botRowIcon { flex: none; display: block; color: var(--dsw-alias-label-secondary); }
.imqb-botRowMeta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.imqb-botRowName { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 500; overflow-wrap: anywhere; }
.imqb-botRowBadge { flex: none; padding: 0 6px; border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-bg-layer-3); font-size: 11px; color: var(--dsw-alias-label-secondary); }
.imqb-botRowAppId { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.imqb-botRowActions { display: flex; align-items: center; gap: 6px; flex: none; }
.imqb-botRename { display: flex; align-items: center; gap: 6px; flex: none; flex-wrap: wrap; }
.imqb-botRenameInput { width: 160px; }
.imqb-botStatus { flex: none; display: inline-flex; align-items: center; gap: 4px; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.imqb-botStatusDot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-label-tertiary); }
.imqb-botStatus--connected .imqb-botStatusDot { background: var(--dsw-alias-state-success-primary); }
.imqb-botStatus--connecting .imqb-botStatusDot { background: var(--dsw-alias-state-warn-primary); }
.imqb-botStatus--disconnected .imqb-botStatusDot { background: var(--dsw-alias-state-error-primary); }
.imqb-botAddForm { display: flex; flex-direction: column; gap: 8px; padding-top: 12px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.imqb-botAddRow { display: flex; flex-direction: column; gap: 12px; max-width: 480px; }
.imqb-botAddRow > * { flex: none; width: 100%; min-width: 0; }
.imqb-botAddForm .imqb-field { gap: 4px; width: 100%; }
.imqb-botAddForm input { width: 100%; box-sizing: border-box; }
.imqb-botBackup { display: flex; flex-direction: column; gap: 8px; padding-top: 12px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.imqb-botBackupActions { display: flex; flex-wrap: wrap; gap: 8px; }
/* ===== v0.51.0：所有可点击选项卡/按钮 hover 外圈柔光（与大框悬停光晕同色系、同柔和度、同扩散范围） ===== */
.imqb-pluginPage {
  --imqb-hover-halo: 0 0 5px rgba(var(--imqb-halo-rgb, 11, 87, 208), 0.34), 0 0 14px 2px rgba(var(--imqb-halo-rgb, 11, 87, 208), 0.20), 0 0 24px 4px rgba(var(--imqb-halo-rgb, 11, 87, 208), 0.09);
}
.imqb-pluginPage.imqb-pluginPage.imqb-pluginPage button:not(:disabled):not([role="switch"]):hover,
.imqb-pluginPage.imqb-pluginPage.imqb-pluginPage [role="tab"]:not([aria-disabled="true"]):hover,
.imqb-pluginPage.imqb-pluginPage.imqb-pluginPage [role="button"]:not([aria-disabled="true"]):hover,
.imqb-pluginPage.imqb-pluginPage.imqb-pluginPage .imqb-quicknav-btn:hover,
.imqb-pluginPage.imqb-pluginPage.imqb-pluginPage .imqb-appearance-theme:hover,
.imqb-pluginPage.imqb-pluginPage.imqb-pluginPage .imqb-appearance-color:hover,
.imqb-pluginPage.imqb-pluginPage.imqb-pluginPage .imqb-users-role:hover,
.imqb-pluginPage.imqb-pluginPage.imqb-pluginPage .imqb-cmdperm-role:hover {
  box-shadow: var(--imqb-hover-halo) !important;
}
/* ===== v0.51.0：设置页「运行环境与依赖」面板 ===== */
.imqb-deps { display: flex; flex-direction: column; gap: 14px; }
.imqb-deps-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.imqb-deps-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.imqb-deps-stat { display: flex; flex-direction: column; gap: 2px; padding: 12px 14px; border: 1px solid var(--imqb-line, var(--dsw-alias-border-l2)); border-radius: 16px; background: var(--dsw-alias-bg-layer-1); }
.imqb-deps-stat-num { font-size: 24px; line-height: 1.15; font-weight: 800; color: var(--imqb-ink, var(--dsw-alias-label-primary)); font-variant-numeric: tabular-nums; }
.imqb-deps-stat-label { font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.imqb-deps-stat.is-ready .imqb-deps-stat-num { color: #0E9F6E; }
.imqb-deps-stat.is-missing .imqb-deps-stat-num { color: #D9480F; }
.imqb-deps-stat.is-unconfigured .imqb-deps-stat-num { color: #64748B; }
.imqb-deps-group { display: flex; flex-direction: column; gap: 8px; margin-top: 4px; }
.imqb-deps-group-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.imqb-deps-group-title { margin: 0; font-size: 14px; font-weight: 800; color: var(--dsw-alias-label-primary); }
.imqb-deps-group-sub { font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.imqb-deps-list { display: flex; flex-direction: column; gap: 8px; }
.imqb-dep-card { display: flex; gap: 10px; align-items: flex-start; padding: 12px 14px; border: 1px solid var(--imqb-line, var(--dsw-alias-border-l2)); border-radius: 16px; background: var(--dsw-alias-bg-layer-1); }
.imqb-dep-dot { flex: none; width: 9px; height: 9px; margin-top: 6px; border-radius: 50%; background: #94A3B8; }
.imqb-dep-card[data-dep-status="ready"] .imqb-dep-dot { background: #12B76A; }
.imqb-dep-card[data-dep-status="missing"] .imqb-dep-dot { background: #F04438; box-shadow: 0 0 0 3px rgba(240, 68, 56, .12); }
.imqb-dep-card[data-dep-status="unconfigured"] .imqb-dep-dot { background: #F59E0B; }
.imqb-dep-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.imqb-dep-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.imqb-dep-name { font-size: 13.5px; font-weight: 700; color: var(--dsw-alias-label-primary); }
.imqb-dep-badge { display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 999px; font-size: 10.5px; line-height: 16px; font-weight: 600; background: var(--dsw-alias-bg-layer-2, #F1F5F9); color: var(--dsw-alias-label-secondary); }
.imqb-dep-badge.is-bundled { background: #EAF7F1; color: #0B7A54; }
.imqb-dep-badge.is-external { background: #FFF3E8; color: #B54708; }
.imqb-dep-badge.is-service { background: #EEF4FF; color: #1D4ED8; }
.imqb-dep-badge.is-optional { background: #F4F4F5; color: #71717A; }
.imqb-dep-status { display: inline-flex; align-items: center; padding: 1px 8px; border-radius: 999px; font-size: 10.5px; line-height: 16px; font-weight: 700; }
.imqb-dep-status.is-ready { background: #E9F9F0; color: #067647; }
.imqb-dep-status.is-missing { background: #FDECEC; color: #B42318; }
.imqb-dep-status.is-unconfigured { background: #FFF4E5; color: #B54708; }
.imqb-dep-detail { font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.imqb-dep-meta { font-size: 11.5px; line-height: 1.55; color: var(--dsw-alias-label-tertiary); }
.imqb-dep-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 2px; }
.imqb-dep-btn { appearance: none; border: 1px solid #D6E2EE; border-radius: 999px; background: #fff; color: var(--imqb-accent-1, #0B57D0); padding: 5px 12px; font: inherit; font-size: 12px; line-height: 18px; font-weight: 600; cursor: pointer; transition: background-color .16s ease, border-color .16s ease, filter .16s ease, transform .12s ease; }
.imqb-dep-btn:hover:not(.imqb-dep-btn--primary):not(:disabled) { background-color: #F5F9FF; border-color: #BFD3EA; }
.imqb-dep-btn:active:not(.imqb-dep-btn--primary):not(:disabled) { background-color: #EDF4FD; transform: scale(0.97); }
.imqb-dep-btn:disabled { opacity: .58; cursor: not-allowed; }
.imqb-dep-btn--primary { border: 0; color: #fff; background: #0B57D0 !important; background-image: none !important; box-shadow: 0 8px 18px -10px var(--imqb-accent-glow, rgba(11,87,208,0.38)); }
.imqb-dep-btn--primary:hover:not(:disabled), .imqb-dep-btn--primary:focus-visible { border: 0; color: #fff !important; background: #0A4CB8 !important; background-image: none !important; box-shadow: 0 10px 22px -10px var(--imqb-accent-glow, rgba(11,87,208,0.46)); }
.imqb-dep-btn--primary:active:not(:disabled) { border: 0; color: #fff !important; background: #083E96 !important; background-image: none !important; transform: scale(0.97); }
.imqb-deps-banner { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 0 0 14px; padding: 10px 14px; border: 1px solid var(--imqb-line, var(--dsw-alias-border-l2)); border-radius: 16px; background: var(--dsw-alias-bg-layer-2, #F8FAFC); font-size: 12.5px; color: var(--dsw-alias-label-secondary); }
.imqb-deps-banner strong { color: var(--dsw-alias-label-primary); }
.imqb-deps-banner--attention { border-color: #F6D7B8; background: #FFF9F2; }
.imqb-dep-modal-backdrop { position: fixed; inset: 0; z-index: 10050; display: flex; align-items: center; justify-content: center; padding: 20px; background: rgba(15, 32, 52, .38); }
.imqb-dep-modal { width: min(600px, 100%); max-height: 86vh; overflow: auto; box-sizing: border-box; padding: 20px 22px; border: 1px solid #E3ECF6; border-radius: 22px; background: #fff; color: #10243E; box-shadow: 0 28px 80px -30px rgba(8, 28, 54, .45); }
.imqb-dep-modal h3 { margin: 0 0 4px; font-size: 17px; font-weight: 800; color: #10243E; }
.imqb-dep-modal-sub { margin: 0 0 12px; font-size: 12.5px; color: #64748B; }
.imqb-dep-modal-section { margin-top: 12px; padding: 10px 12px; border: 1px solid #E7EFF7; border-radius: 14px; background: #F8FBFE; }
.imqb-dep-modal-label { margin-bottom: 3px; font-size: 11.5px; font-weight: 800; color: #0B57D0; }
.imqb-dep-modal-text { font-size: 12.5px; line-height: 1.65; color: #334155; overflow-wrap: anywhere; }
.imqb-dep-modal-code { display: block; margin-top: 6px; padding: 8px 10px; border-radius: 9px; background: #0F2138; color: #E6F2FF; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.imqb-dep-modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.imqb-dep-modal-error { margin-top: 10px; padding: 8px 10px; border-radius: 10px; background: #FDECEC; color: #B42318; font-size: 12px; line-height: 1.5; }
@media (max-width: 640px) {
  .imqb-deps-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .imqb-deps-toolbar { align-items: stretch; }
}
`;
		/**
		* 面板样式全局安装（apply 时调用一次）：插件详情按钮等面板外渲染的元素
		* 也需要可见；引用计数，插件卸载时随 effect 清理。
		*/
		function installBindPanelStyles() {
			return installStyles("im-qqbot-bind-panel-styles", BIND_PANEL_CSS);
		}
		function useBindPanelStyles() {
			(0, react.useEffect)(() => installBindPanelStyles(), []);
		}
		function useConfigPanelStyles() {
			(0, react.useEffect)(() => installStyles("im-qqbot-config-panel-styles", CONFIG_PANEL_CSS), []);
		}
		function usePairingStyles() {
			(0, react.useEffect)(() => installStyles("im-qqbot-pairing-styles", PAIRING_CSS), []);
		}
		function useBotManagerStyles() {
			(0, react.useEffect)(() => installStyles("im-qqbot-bot-manager-styles", BOT_MANAGER_CSS), []);
		}
		//#endregion
		//#region src/client/connection-view.ts
		const KNOWN_STATES = /* @__PURE__ */ new Set([
			"connecting",
			"resuming",
			"connected",
			"disconnected"
		]);
		/**
		* 把连接详情转成展示文案。没有详情、形态不符（热重载窗口里的旧协议 / 未知状态）时不展示。
		*
		* @param networkOffline 浏览器报告本机断网。SDK 要等心跳超时才会离开「在线」，这段时间
		*   直接按断网展示；终态（离线）有更具体的原因，不被覆盖。
		*/
		function connectionDisplay(info, networkOffline = false) {
			if (info === void 0 || info === null || typeof info !== "object" || !KNOWN_STATES.has(info.state)) return void 0;
			if (networkOffline && info.state !== "disconnected") return {
				word: "网络已断开",
				detail: "",
				tone: "connecting",
				label: "网络已断开，恢复后自动重连",
				rebind: false
			};
			const attempts = Number.isInteger(info.attempts) && info.attempts > 0 ? info.attempts : 0;
			const ping = Number.isFinite(info.ping) ? info.ping : void 0;
			const reason = typeof info.reason === "string" && info.reason !== "" ? info.reason : void 0;
			let word;
			let tone;
			let parts;
			switch (info.state) {
				case "connected":
					word = "在线";
					tone = "connected";
					parts = [ping === void 0 ? void 0 : `${ping}ms`];
					break;
				case "connecting":
				case "resuming": {
					const reconnecting = info.state === "resuming" || attempts > 0;
					word = reconnecting ? "重连中" : "连接中";
					tone = "connecting";
					parts = reconnecting ? [`第 ${Math.max(1, attempts)} 次重连`, reason] : [reason];
					break;
				}
				default:
					word = "离线";
					tone = "disconnected";
					parts = [attempts > 0 ? `重连 ${attempts} 次未成功` : void 0, reason];
			}
			const detail = parts.filter((part) => part !== void 0 && part !== "").join("，");
			return {
				word,
				detail,
				tone,
				label: detail === "" ? word : `${word}（${detail}）`,
				rebind: info.action === "rebind"
			};
		}
		//#endregion
		//#region src/shared/rpc-protocol.ts
		/**
		* 端内 RPC 协议 —— 宿主 Connection 通道上的共享契约。
		*
		* 浏览器可写面不再注册裸 webServer 路由，而是挂宿主 `/api` 共享通道
		* （ctx.connection.fetch）：来源围栏（Host/Origin trust）与浏览器认证由
		* 宿主在 handler 之前施加，插件只做授权后的业务校验。
		*
		* 通道模型：一个端点 = 一条 connection fetch 路由（POST + 信封协议），
		* 端点内以 method 字段分发。本模块必须保持纯常量（零 node 依赖）：
		* 客户端 bundle 会内联。
		*/
		/** 共享 Fetch 通道（宿主 connection 固定值） */
		const RPC_CHANNEL = "/api";
		/** 凭证生命周期端点（fetch 路由 path = `/api/dsh-qqbot/bind`） */
		const BIND_RPC_ENDPOINT = "dsh-qqbot/bind";
		/** 配置页数据端点（fetch 路由 path = `/api/dsh-qqbot/config`） */
		const CONFIG_RPC_ENDPOINT = "dsh-qqbot/config";
		/** 访问控制端点（fetch 路由 path = `/api/dsh-qqbot/account`） */
		const ACCOUNT_RPC_ENDPOINT = "dsh-qqbot/account";
		/** 绑定端点的方法名（仅凭证生命周期） */
		const BIND_METHODS = {
			state: "bind.state",
			refresh: "bind.refresh",
			manual: "bind.manual",
			unbind: "bind.unbind"
		};
		/** 配置端点的方法名（配置读写 + 配置页候选数据） */
		const CONFIG_METHODS = {
			configGet: "config.get",
			configSet: "config.set",
			commands: "commands.list",
			modelOptions: "model.options",
			modelCatalog: "model.catalog"
		};
		/** 账号端点的方法名（仅访问控制：配对码与名单） */
		const ACCOUNT_METHODS = {
			pairStatus: "pair.status",
			pairIssue: "pair.issue",
			pairEnd: "pair.end",
			pairManual: "pair.manual",
			pairRename: "pair.rename",
			pairRevoke: "pair.revoke"
		};
		/** 多机器人管理端点（fetch 路由 path = `/api/dsh-qqbot/manager`） */
		const MANAGER_RPC_ENDPOINT = "dsh-qqbot/manager";
		/** 自定义表情包设置页端点（fetch 路由 path = `/api/dsh-qqbot/sticker`） */
		const STICKER_RPC_ENDPOINT = "dsh-qqbot/sticker";
		/** 自定义表情包端点方法名（设置页上传 / 列表） */
		const STICKER_METHODS = {
			list: "sticker.list",
			add: "sticker.add",
			test: "sticker.test",
			removeMany: "sticker.removeMany",
			relabel: "sticker.relabel",
			export: "sticker.export",
			import: "sticker.import",
			audit: "sticker.audit",
			dedupe: "sticker.dedupe",
			qqface: "sticker.qqface",
			qqfaceImages: "sticker.qqfaceImages",
			emoji: "sticker.emoji",
			kaomoji: "sticker.kaomoji"
		};
		/** v0.15.0：运行诊断 / 记忆管理端点 */
		const DIAG_RPC_ENDPOINT = "dsh-qqbot/diag";
		/** v0.51.0：运行环境与依赖端点（方法名挂在 diag 路由下） */
		const DEPS_METHODS = {
			list: "deps.list",
			install: "deps.install"
		};
		const MEMORY_RPC_ENDPOINT = "dsh-qqbot/memory";
		const JOBS_RPC_ENDPOINT = "dsh-qqbot/jobs";
		const JOBS_METHODS = {
			list: "jobs.list",
			pause: "jobs.pause",
			remove: "jobs.remove",
			runNow: "jobs.runNow"
		};
		/** v0.18.0：用量费用面板端点 */
		const USAGE_RPC_ENDPOINT = "dsh-qqbot/usage";
		const USAGE_METHODS = { summary: "usage.summary", turns: "usage.turns", clear: "usage.clear" };
		/** v0.52.0：「什么与什么」插件模块端点 */
		const PLUGIN_HUB_RPC_ENDPOINT = "dsh-qqbot/plugin-hub";
		const PLUGIN_HUB_METHODS = { list: "pluginhub.list", install: "pluginhub.install", uninstall: "pluginhub.uninstall", toggle: "pluginhub.toggle", logs: "pluginhub.logs", clearLogs: "pluginhub.clearLogs", update: "pluginhub.update" };
		/** v0.19.0：知识库文件管理与网盘接入端点 */
		const KNOWLEDGE_RPC_ENDPOINT = "dsh-qqbot/knowledge";
		const KNOWLEDGE_METHODS = {
			list: "knowledge.list",
			tree: "knowledge.tree",
			prefs: "knowledge.prefs",
			mkdir: "knowledge.mkdir",
			upload: "knowledge.upload",
			delete: "knowledge.delete",
			parse: "knowledge.parse",
			organize: "knowledge.organize",
			drivesList: "drives.list",
			drivesSave: "drives.save",
			drivesRemove: "drives.remove",
			drivesTest: "drives.test",
			drivesBrowse: "drives.browse",
			drivesImport: "drives.import",
			drivesCmcloudAuth: "drives.cmcloudAuth",
			drivesQuarkAuth: "drives.quarkAuth",
			drivesSearch: "drives.search",
			drivesSend: "drives.send",
			drivesDownload: "drives.download",
			drivesUpload: "drives.upload",
			storageDriveStatus: "drives.storageSkillStatus",
			storageDriveSelectLocal: "drives.storageSkillSelectLocal",
			storageDriveStartJob: "drives.storageSkillStartJob",
			storageDriveJob: "drives.storageSkillJob",
			storageDriveCancelJob: "drives.storageSkillCancelJob"
		};
		/** v0.17.0：诊断与修复端点（目录 / 诊断 / 修复 / 修复模型 / 导出详细报告） */
		const REPAIR_RPC_ENDPOINT = "dsh-qqbot/repair";
		const REPAIR_METHODS = {
			catalog: "repair.catalog",
			diagnose: "repair.diagnose",
			fixOne: "repair.fixOne",
			fix: "repair.fix",
			model: "repair.model",
			export: "repair.export"
		};
		const MEMORY_METHODS = {
			list: "memory.list",
			update: "memory.update",
			remove: "memory.remove",
			export: "memory.export",
			import: "memory.import"
		};
		/** 语音合成设置页端点（fetch 路由 path = `/api/dsh-qqbot/tts`，v0.10.0） */
		const TTS_RPC_ENDPOINT = "dsh-qqbot/tts";
		/** 语音合成端点方法名（引擎列表 / 音色查询 / 试听） */
		const TTS_METHODS = {
			providers: "tts.providers",
			voices: "tts.voices",
			preview: "tts.preview"
		};
		/** 语音合成引擎元数据（与 lib/extras/tts/catalog.js 保持一致） */
		const TTS_PROVIDERS = [
			{ id: "edge", label: "微软 Edge（免费）", defaultVoice: "zh-CN-XiaoyiNeural", speedNote: "原生语速（--rate 百分比）+ 原生音调（--pitch）", hint: "微软 Edge 神经网络语音，免费、无需 API Key；已内置 msedge-tts 纯 JS 库（随插件自带，无需安装 edge-tts 命令或 Python）。音色列表实时向微软查询，连不上时回退内置常用中文音色。" },
			{ id: "doubao", label: "豆包语音（火山引擎）", defaultVoice: "multi_female_vv_v3_uranus_bigtts", speedNote: "原生语速（voice_settings.speed 0.5–2.0）", hint: "豆包语音合成大模型 3.0（HTTP 单向流式，默认 doubao-seed-tts-3.0）。填 API Key 即可合成；再填火山引擎 AccessKey / SecretKey 可向服务器拉取账号可用音色列表（不填则用内置 3.0 音色表）。" },
			{ id: "mimo", label: "小米 MiMo", defaultVoice: "mimo_default", speedNote: "自然语言指令控制语速（近似值）", hint: "小米 MiMo-V2.5-TTS（OpenAI 兼容 /v1/chat/completions，默认模型 mimo-v2.5-tts）。预置音色：mimo_default、冰糖、茉莉、苏打、白桦、Mia、Chloe、Milo、Dean；语速/语气通过自然语言指令控制。" },
			{ id: "bailian", label: "阿里云百炼 Qwen-TTS", defaultVoice: "Cherry", speedNote: "服务端无独立语速参数，用本机 ffmpeg atempo 变速", hint: "阿里云百炼（DashScope）非实时语音合成，默认模型 qwen3-tts-flash、默认音色 Cherry（芊悦）。也支持 cosyvoice-* / qwen-audio-* 模型（此时需把接口地址填为含 WorkspaceId 的工作空间地址）。" },
			{ id: "gptsovits", label: "本地 GPT-SoVITS", defaultVoice: "默认", speedNote: "原生语速（speed_factor 0.5–2.0）", hint: "本地部署的 GPT-SoVITS（api_v2.py，默认 http://127.0.0.1:9880 ，POST /tts）。音色来自你在下面配置的参考音频预设（GPT-SoVITS 没有音色列表接口）。" },
			{ id: "openai", label: "OpenAI 兼容（本地/自建）", defaultVoice: "alloy", speedNote: "原生语速（speed 参数）", hint: "任何兼容 OpenAI /v1/audio/speech 的服务：本地 GPT-SoVITS/Fish Speech/IndexTTS/Kokoro/openedai-speech 网关或 OpenAI 官方接口。默认地址 http://127.0.0.1:8000/v1。" }
		];
		/** 语气/情绪目录（与 lib/extras/tts/tone.js 保持一致；智能体可用 tts_tone 工具随时切换） */
		const TTS_TONES = [
			{ id: "neutral", label: "中性（默认）" },
			{ id: "happy", label: "开心" },
			{ id: "excited", label: "激动" },
			{ id: "gentle", label: "温柔" },
			{ id: "sweet", label: "撒娇" },
			{ id: "angry", label: "生气" },
			{ id: "sad", label: "悲伤" },
			{ id: "serious", label: "严肃" },
			{ id: "calm", label: "平静" },
			{ id: "whisper", label: "耳语" },
			{ id: "shy", label: "害羞" },
			{ id: "surprised", label: "惊讶" },
			{ id: "playful", label: "活泼" },
			{ id: "comforting", label: "安慰" },
			{ id: "cold", label: "冷漠" },
			{ id: "tired", label: "疲惫" },
			{ id: "crying", label: "哭腔" },
			{ id: "bored", label: "无聊" }
		];
		/** 管理端点的方法名（列表 / 增 / 删 / 选 / 配置读写） */
		const MANAGER_METHODS = {
			list: "bots.list",
			add: "bots.add",
			remove: "bots.remove",
			select: "bots.select",
			configGet: "bots.configGet",
			configSet: "bots.configSet",
			rename: "bots.rename",
			backupExport: "backup.export",
			backupImport: "backup.import"
		};
		/** 错误码（客户端按 code 区分冲突/重载/传输失败等语义） */
		const RPC_ERROR_CODES = {
			/** 配置保存与他人写入冲突（旧 HTTP 409） */
			configConflict: "config/conflict",
			/** 配置草稿所属账号已变化，禁止跨账号写入。 */
			accountChanged: "config/account-changed",
			/** 插件正在重载，动作未生效（旧 HTTP 503） */
			pluginReloading: "plugin/reloading",
			/** 传输层 404：端点未注册（插件未启用/已卸载） */
			routeMissing: "transport/404",
			/** 未知方法名（客户端 bug，非用户可见状态） */
			unknownMethod: "qqbot/unknown-method"
		};
		//#endregion
		//#region src/client/rpc.ts
		/**
		* 客户端 RPC 层 —— 经宿主浏览器 Connection 服务调用插件端点。
		*
		* 所有端内数据/动作走宿主 `/api` 共享通道（来源围栏与认证由宿主施加，
		* Desktop 下由壳的 IPC 桥透明转发）：connection.rpc.call 组装
		* client-request 信封 POST 到 `/api/<endpoint>`，本模块负责结果解包、
		* 错误归类（RpcError.code）与传输 404 的 gone 语义（插件未启用）。
		* 超时/取消语义沿用旧 fetchJson：默认 10s，调用方 signal 传播。
		*/
		/** RPC 调用错误：code 区分语义（冲突/重载/传输失败），gone 表示端点未注册 */
		var RpcError = class extends Error {
			code;
			gone;
			constructor(code, message, gone = false) {
				super(message);
				this.code = code;
				this.gone = gone;
			}
		};
		let connection;
		/** apply 时注入宿主连接服务（HMR 重载会以新 handle 重设） */
		function setClientConnection(handle) {
			connection = handle;
		}
		/**
		* 调用一个插件 RPC 方法。
		*
		* @param endpoint - 端点 id（shared/rpc-protocol.ts）
		* @param method - 方法名
		* @param payload - 调用参数
		* @param timeoutMs - 超时（默认 10s）
		* @param signal - 调用方取消信号
		* @throws RpcError code = 结果错误码 / 'transport/404'（端点未注册，gone）/
		*         'transport/timeout' / 'transport/network' / 'client/no-connection'
		*/
		async function rpcCall(endpoint, method, payload = {}, timeoutMs = 1e4, signal) {
			const client = connection;
			if (client === void 0) throw new RpcError("client/no-connection", "宿主连接服务不可用，请刷新页面。");
			const controller = new AbortController();
			let timedOut = false;
			const onCancel = () => {
				controller.abort(signal?.reason);
			};
			if (signal?.aborted) onCancel();
			else signal?.addEventListener("abort", onCancel, { once: true });
			const timer = setTimeout(() => {
				if (controller.signal.aborted) return;
				timedOut = true;
				controller.abort();
			}, timeoutMs);
			try {
				if (controller.signal.aborted) throw new DOMException("请求已取消", "AbortError");
				const result = await client.rpc.call(RPC_CHANNEL, endpoint, {
					method,
					payload
				}, controller.signal);
				if (!result.ok) throw new RpcError(result.error?.code ?? "qqbot/internal", result.error?.message ?? "请求失败");
				return result.value;
			} catch (cause) {
				if (cause instanceof RpcError) throw cause;
				if (controller.signal.aborted) {
					if (timedOut) throw new RpcError("transport/timeout", "请求超时，请重试");
					throw new DOMException("请求已取消", "AbortError");
				}
				const message = cause instanceof Error ? cause.message : String(cause);
				if (message.includes("HTTP 404")) throw new RpcError(RPC_ERROR_CODES.routeMissing, "宿主上运行的插件版本较旧（缺少该功能接口）。请彻底退出并重启 DeepSeek Harness 后再试。", true);
				throw new RpcError("transport/network", message || "网络不可用");
			} finally {
				clearTimeout(timer);
				signal?.removeEventListener("abort", onCancel);
			}
		}
		//#endregion
		//#region src/client/plugin-version.ts
		const PLUGIN_VERSION = "0.57.0";
		//#endregion
		//#region src/client/store.ts
		/**
		* 绑定状态存储 —— 全插件唯一的绑定轮询器（引用计数）。
		*
		* 旧行为：useBindState 以 hook 形态被复制到每个展示位（设置栏目 / 主面板 /
		* 侧栏），最坏同时跑 2-3 份轮询器，且 HMR 窗口期各表面相位可能互相矛盾。
		* 现在：轮询器是模块级单例，首个订阅者启动、最后一个退订停止并清空缓存；
		* 全部表面经同一快照渲染，重挂载从加载态重新读取，不复用旧账号或二维码。
		*
		* 状态机语义自 useBindState 原样平移（404 双语义 / sawRoute / recheck
		* 快速收敛窗口 / 相位节拍），修改须对照 store.test.ts 的行为锚点。
		* 本模块不依赖 react：组件经 useSyncExternalStore 订阅（见 bind-page.ts）。
		*/
		/** 活跃轮询间隔（毫秒） / 失败退避 / saving 快轮询 / bound 稳定态降频 */
		const ACTIVE_POLL_MS = 2e3;
		const RETRY_POLL_MS = 3e3;
		const SAVING_POLL_MS = 500;
		/**
		* bound 且网关在线时的降频间隔。状态点是否可信取决于它能多快反映掉线：
		* SDK 的僵尸检测本身要等心跳无应答，这里再叠一个轮询间隔；这是个本地 RPC，
		* 取 10 秒既比原来的 30 秒及时，又比 2 秒节拍省得多。
		*/
		const BOUND_POLL_MS = 1e4;
		/** 网关连接中 / 重连中 / 离线时的节拍：尽快反映恢复 */
		const CONNECTION_POLL_MS = 2e3;
		/** recheck 后的快速收敛窗口：解绑等动作改变的是服务端状态（经 HMR
		* 异步生效），窗口期内强制快轮询直到相位真正变化 */
		const URGENT_WINDOW_MS = 15e3;
		const listeners = /* @__PURE__ */ new Set();
		/** 浏览器是否报告本机断网；没有 navigator（测试 / 非浏览器环境）时视为在线 */
		function browserOffline() {
			return typeof navigator !== "undefined" && navigator.onLine === false;
		}
		let offline = browserOffline();
		let snapshot = {
			state: null,
			gone: false,
			error: null,
			offline
		};
		let running = false;
		let restartAfterFlight = false;
		let sawRoute = false;
		let urgentUntil = 0;
		let generation = 0;
		let timer;
		/** 在途请求的取消器：最后退订 / recheck 废弃请求时 abort，请求落地后清空 */
		let controller;
		/** 语义相等（wire 各相位字段少，直接逐字段；相等时保留旧引用以稳定快照） */
		function sameWire(a, b) {
			if (a === b) return true;
			if (a === null || b === null) return false;
			if (a.phase !== b.phase) return false;
			switch (a.phase) {
				case "waiting": {
					const other = b;
					return a.url === other.url && a.qrSvg === other.qrSvg && a.issuedAt === other.issuedAt;
				}
				case "failed": {
					const other = b;
					return a.reason === other.reason;
				}
				case "bound": {
					const other = b;
					return a.appId === other.appId && JSON.stringify(a.connection) === JSON.stringify(other.connection);
				}
				default: return true;
			}
		}
		function publish(next, gone, error) {
			const state = sameWire(snapshot.state, next) ? snapshot.state : next;
			if (state === snapshot.state && gone === snapshot.gone && error === snapshot.error && offline === snapshot.offline) return;
			snapshot = {
				state,
				gone,
				error,
				offline
			};
			for (const listener of listeners) listener();
		}
		function intervalFor(state) {
			const connection = state?.phase === "bound" ? state.connection?.state : void 0;
			const base = state?.phase === "saving" ? SAVING_POLL_MS : state?.phase === "bound" ? connection === void 0 || connection === "connected" ? BOUND_POLL_MS : CONNECTION_POLL_MS : ACTIVE_POLL_MS;
			return Date.now() < urgentUntil ? Math.min(base, ACTIVE_POLL_MS) : base;
		}
		function schedule(ms) {
			if (timer !== void 0) clearTimeout(timer);
			timer = setTimeout(() => {
				tick();
			}, ms);
		}
		function pageVisible() {
			return typeof document === "undefined" || !document.hidden;
		}
		/** 页面重新可见时立即拉一次：隐藏期间不请求，快照可能已落后一个节拍 */
		function onVisibilityChange() {
			if (!pageVisible() || listeners.size === 0 || running) return;
			if (timer !== void 0) {
				clearTimeout(timer);
				timer = void 0;
			}
			tick();
		}
		let visibilityWatched = false;
		function watchVisibility() {
			if (visibilityWatched || typeof document === "undefined") return;
			visibilityWatched = true;
			document.addEventListener("visibilitychange", onVisibilityChange);
		}
		let networkWatched = false;
		/** 断网立即发布；恢复则重置节拍并立即拉一次 */
		function onNetworkChange() {
			const next = browserOffline();
			if (next === offline) return;
			offline = next;
			if (!next) {
				recheckBindState();
				return;
			}
			publish(snapshot.state, snapshot.gone, snapshot.error);
		}
		/** 与轮询器同生命周期：首个订阅者挂监听，最后一个退订摘掉 */
		function watchNetwork() {
			if (networkWatched || typeof globalThis.addEventListener !== "function") return;
			networkWatched = true;
			globalThis.addEventListener("online", onNetworkChange);
			globalThis.addEventListener("offline", onNetworkChange);
		}
		function unwatchNetwork() {
			if (!networkWatched || typeof globalThis.removeEventListener !== "function") return;
			networkWatched = false;
			globalThis.removeEventListener("online", onNetworkChange);
			globalThis.removeEventListener("offline", onNetworkChange);
		}
		async function tick() {
			if (running || listeners.size === 0) return;
			running = true;
			offline = browserOffline();
			const myGeneration = generation;
			const alive = () => myGeneration === generation && listeners.size > 0;
			try {
				if (!pageVisible()) {
					schedule(Math.max(intervalFor(snapshot.state), ACTIVE_POLL_MS));
					return;
				}
				const request = new AbortController();
				controller = request;
				const body = await rpcCall(BIND_RPC_ENDPOINT, BIND_METHODS.state, {}, 1e4, request.signal);
				if (!alive()) return;
				sawRoute = true;
				publish(body, false, null);
				schedule(intervalFor(body));
				return;
			} catch (cause) {
				if (alive()) {
					const message = cause instanceof Error ? cause.message : "无法获取绑定状态";
					const routeMissing = cause instanceof RpcError && cause.gone;
					publish(snapshot.state, snapshot.gone || !sawRoute && routeMissing, message);
				}
			} finally {
				controller = void 0;
				running = false;
				if (restartAfterFlight && listeners.size > 0) {
					restartAfterFlight = false;
					tick();
					return;
				}
			}
			if (alive()) schedule(RETRY_POLL_MS);
		}
		function startPoller() {
			sawRoute = false;
			urgentUntil = 0;
			restartAfterFlight = false;
			if (running) {
				restartAfterFlight = true;
				return;
			}
			tick();
		}
		function stopPoller() {
			generation += 1;
			if (timer !== void 0) {
				clearTimeout(timer);
				timer = void 0;
			}
			controller?.abort();
			restartAfterFlight = false;
			sawRoute = false;
			urgentUntil = 0;
			unwatchNetwork();
			publish(null, false, null);
		}
		/** 订阅绑定状态：首个订阅启动轮询器，最后一个退订停止。 */
		function subscribeBindStore(listener) {
			listeners.add(listener);
			if (listeners.size === 1) {
				watchVisibility();
				watchNetwork();
				startPoller();
			}
			return () => {
				listeners.delete(listener);
				if (listeners.size === 0) stopPoller();
			};
		}
		/** 当前快照（引用稳定，直到下一次 publish）。 */
		function getBindSnapshot() {
			return snapshot;
		}
		/**
		* 立即重置轮询节拍：废弃当前计时器，在飞请求作废，进入快速收敛窗口。
		* 解绑/保存凭据等动作后调用，让新相位尽快可见（bound 在线降频下尤其关键）。
		*/
		function recheckBindState() {
			if (listeners.size === 0) return;
			generation += 1;
			urgentUntil = Date.now() + URGENT_WINDOW_MS;
			publish(snapshot.state, false, null);
			if (running) {
				controller?.abort();
				restartAfterFlight = true;
				return;
			}
			if (timer !== void 0) {
				clearTimeout(timer);
				timer = void 0;
			}
			tick();
		}
		//#endregion
		//#region src/client/bot-manager-store.ts
		/**
		* 多机器人活动态存储 —— 模块级单例，零依赖（纯对象 + listeners，不依赖 react）。
		*
		* 首个订阅者触发一次 bots.list 拉取；add/remove/select 动作后由动作本身
		* refreshActiveBot() 再拉一次。available=false 表示管理端点不可用（旧服务端 /
		* HMR 窗口），此时所有配置读写回落到主机器人 CONFIG_RPC_ENDPOINT，保持向后兼容。
		* 组件经 useActiveBot()（useSyncExternalStore）订阅。
		*/
		const activeBotListeners = /* @__PURE__ */ new Set();
		let activeBotGeneration = 0;
		let activeBotSnapshot = {
			activeAppId: null,
			bots: [],
			available: false,
			loading: false,
			error: null
		};
		function publishActiveBot(next) {
			activeBotSnapshot = { ...activeBotSnapshot, ...next };
			for (const listener of activeBotListeners) listener();
		}
		function getActiveBotSnapshot() {
			return activeBotSnapshot;
		}
		function getActiveAppId() {
			return activeBotSnapshot.activeAppId;
		}
		/** 当前活动机器人是否需要走 manager 配置端点（存在且非主机器人）。 */
		function managerAppIdOf(snapshot) {
			if (!snapshot.available || snapshot.activeAppId === null) return null;
			const active = snapshot.bots.find((bot) => bot.appId === snapshot.activeAppId);
			return active && active.isPrimary !== true ? snapshot.activeAppId : null;
		}
		async function refreshActiveBot() {
			const generation = ++activeBotGeneration;
			publishActiveBot({ loading: true, error: null });
			try {
				const body = await rpcCall(MANAGER_RPC_ENDPOINT, MANAGER_METHODS.list, {});
				if (generation !== activeBotGeneration) return;
				publishActiveBot({
					activeAppId: body?.activeAppId ?? null,
					bots: Array.isArray(body?.bots) ? body.bots : [],
					available: true,
					loading: false,
					error: null
				});
			} catch (cause) {
				if (generation !== activeBotGeneration) return;
				publishActiveBot({
					activeAppId: null,
					bots: [],
					available: false,
					loading: false,
					error: cause instanceof Error ? cause.message : String(cause)
				});
			}
		}
		function subscribeActiveBot(listener) {
			activeBotListeners.add(listener);
			if (activeBotListeners.size === 1) refreshActiveBot();
			return () => {
				activeBotListeners.delete(listener);
			};
		}
		function useActiveBot() {
			return (0, react.useSyncExternalStore)(subscribeActiveBot, getActiveBotSnapshot);
		}
		//#endregion
		//#region src/client/bind-page.ts
		/**
		* 端内绑定面板 — 扫码 / 手动填写 / 已绑定编辑
		*
		* 宿主插件注册 /qqbot/im-qqbot/bind 路由（待绑定与已绑定 fiber 均常驻）：
		* - 未绑定：waiting（二维码）/ starting / saving / failed 相位 + manual 提交
		* - 已绑定：bound 相位（回显脱敏 appId，secret 不回传）+ manual 更换 + 解绑
		* 扫码成功或手动保存均写入 profile patch 并经 HMR 重载生效。
		*
		* 状态来自共享 store（store.ts，全插件单一轮询器）；样式为引用计数注入的
		* imqb-* 类（styles.ts）。同一组件复用于全部展示位（侧栏绑定页 / 设置页 /
		* 主面板）。运行时仅依赖 react（dsh 客户端平台种子表提供）；宿主通信走
		* 同源 fetch，Desktop 下由壳的 IPC 桥自动附加 Host 认证转发。
		*/
		/**
		* 绑定状态订阅：全部展示位共享 store 的单一轮询器（引用计数，首个订阅
		* 启动、最后一个退订停止）。404 双语义 / recheck 快速收敛窗口等行为契约
		* 见 store.ts 与 store.test.ts。
		*/
		function useBindState() {
			return (0, react.useSyncExternalStore)(subscribeBindStore, getBindSnapshot);
		}
		/** 手动提交凭据（填写 / 更换共用） */
		async function submitManualCredentials(appId, appSecret) {
			try {
				const body = await rpcCall(BIND_RPC_ENDPOINT, BIND_METHODS.manual, {
					appId,
					appSecret
				});
				return body.ok ? {
					ok: true,
					message: body.message
				} : {
					ok: false,
					error: body.error ?? "保存失败，请重试"
				};
			} catch (err) {
				return {
					ok: false,
					error: err instanceof Error ? err.message : String(err)
				};
			}
		}
		/**
		* 读取当前私聊访问模式（经配置端点回显，未绑定与已绑定 fiber 均提供该端点）。
		* 手动填写不改动访问配置，所以当前模式就是保存后生效的模式。
		*/
		async function fetchPrivateChatMode() {
			try {
				const mode = (await rpcCall(CONFIG_RPC_ENDPOINT, CONFIG_METHODS.configGet, {})).config?.access?.c2cMode;
				return mode === "open" || mode === "allowlist" || mode === "disabled" ? mode : "unknown";
			} catch {
				return "unknown";
			}
		}
		/**
		* 手动凭据表单（填写 / 更换共用）。
		*
		* appSecret 永不回显（占位符提示），提交成功后展示保存结果；
		* 宿主写入 profile patch 并经 HMR 重载，状态轮询随后收敛为 bound。
		*/
		function ManualForm({ initialAppId, recheck, onCancel }) {
			const formId = (0, react.useId)();
			const [appId, setAppId] = (0, react.useState)(initialAppId ?? "");
			const [appSecret, setAppSecret] = (0, react.useState)("");
			const [busy, setBusy] = (0, react.useState)(false);
			const [result, setResult] = (0, react.useState)(null);
			const [confirmOpenPrivateChat, setConfirmOpenPrivateChat] = (0, react.useState)(false);
			const save = (0, react.useCallback)(() => {
				const trimmedId = appId.trim();
				const trimmedSecret = appSecret.trim();
				if (trimmedId.length === 0 || trimmedSecret.length === 0) {
					setResult({
						ok: false,
						error: "请填写 AppID 和 AppSecret。"
					});
					return;
				}
				setBusy(true);
				setResult(null);
				submitManualCredentials(trimmedId, trimmedSecret).then((outcome) => {
					setResult(outcome);
					if (outcome.ok) {
						setAppSecret("");
						recheck();
					}
					setBusy(false);
				});
			}, [
				appId,
				appSecret,
				recheck
			]);
			const submit = (0, react.useCallback)((event) => {
				event.preventDefault();
				if (busy || confirmOpenPrivateChat) return;
				if (appId.trim().length === 0 || appSecret.trim().length === 0) {
					setResult({
						ok: false,
						error: "请填写 AppID 和 AppSecret。"
					});
					return;
				}
				setBusy(true);
				setResult(null);
				fetchPrivateChatMode().then((mode) => {
					if (mode === "open" || mode === "unknown") {
						setConfirmOpenPrivateChat(true);
						setBusy(false);
						return;
					}
					save();
				});
			}, [
				appId,
				appSecret,
				busy,
				confirmOpenPrivateChat,
				save
			]);
			const saveButton = (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				key: "save",
				variant: "primary",
				size: "sm",
				type: "submit",
				form: formId,
				// [v0.52-bugfix-U2] 不再因空值禁用保存按钮：允许点击提交后显示行内红框/红字（原先按钮禁用导致行内提示无法触发）
				disabled: busy
			}, busy ? "正在保存…" : onCancel ? "保存凭据" : "保存");
			const content = result !== null && result.ok ? (0, react.createElement)("div", {
				className: "imqb-status",
				role: "status"
			}, (0, react.createElement)("div", { className: "imqb-status-row" }, (0, react.createElement)("div", { className: "imqb-status-icon" }, "✅"), (0, react.createElement)("div", { className: "imqb-status-meta" }, (0, react.createElement)("p", { className: "imqb-status-title" }, result.message ?? "凭据已保存"), (0, react.createElement)("p", { className: "imqb-status-sub" }, "插件将自动重载，连接结果可在左侧 QQ 导航底部查看")), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				type: "button",
				variant: "ghost",
				size: "sm",
				onClick: recheck
			}, "刷新状态"))) : (0, react.createElement)("form", {
				id: formId,
				className: `imqb-form${onCancel ? " imqb-form--credentials" : ""}`,
				onSubmit: submit,
				// [v0.52-bugfix] 禁用浏览器原生 required 气泡，统一走页面内行内红字提示
				noValidate: true,
				"aria-busy": busy
			}, (0, react.createElement)("label", { className: "imqb-field" }, "AppID", (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
				value: appId,
				placeholder: "QQ 机器人 AppID",
				disabled: busy,
				onChange: (event) => {
					setAppId(event.currentTarget.value);
				},
				autoComplete: "off",
				spellCheck: false,
				"aria-invalid": result !== null && result.ok === false && !appId.trim()
			}), result !== null && result.ok === false && !appId.trim() ? (0, react.createElement)("span", { className: "imqb-error", style: { fontSize: "12px" } }, "请填写 AppID") : null), (0, react.createElement)("label", { className: "imqb-field" }, "AppSecret", (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
				type: "password",
				value: appSecret,
				disabled: busy,
				placeholder: initialAppId === void 0 ? "QQ 机器人 AppSecret" : "输入新的 AppSecret",
				onChange: (event) => {
					setAppSecret(event.currentTarget.value);
				},
				autoComplete: "new-password",
				"aria-invalid": result !== null && result.ok === false && !appSecret.trim(),
				...onCancel ? { "data-modal-autofocus": true } : {}
			}), result !== null && result.ok === false && !appSecret.trim() ? (0, react.createElement)("span", { className: "imqb-error", style: { fontSize: "12px" } }, "请填写 AppSecret") : null), result !== null && !result.ok ? (0, react.createElement)("p", {
				className: "imqb-error",
				role: "alert"
			}, result.error) : null, onCancel ? null : saveButton);
			const openPrivateChatModal = confirmOpenPrivateChat ? (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
				open: true,
				title: "私聊将对所有人开放",
				closeLabel: "关闭",
				description: "保存后，任何 QQ 用户都可以直接私聊这台机器人并使用 Agent。如果只想让自己或指定的人使用，建议改用扫码绑定（会自动将扫码者加入私聊白名单），或在保存后前往设置页，将「私聊」切换为「白名单」。",
				onClose: () => {
					if (!busy) setConfirmOpenPrivateChat(false);
				},
				footer: (0, react.createElement)("div", { className: "imqb-row" }, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "ghost",
					size: "sm",
					disabled: busy,
					onClick: () => {
						setConfirmOpenPrivateChat(false);
					}
				}, "取消"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "primary",
					size: "sm",
					disabled: busy,
					onClick: () => {
						setConfirmOpenPrivateChat(false);
						save();
					}
				}, "继续保存"))
			}) : null;
			if (!onCancel) return (0, react.createElement)(react.Fragment, null, content, openPrivateChatModal);
			return (0, react.createElement)(react.Fragment, null, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
				open: true,
				title: "更换凭据",
				closeLabel: "关闭更换凭据",
				className: "imqb-credentialsModal",
				description: "填写 QQ 机器人凭据，保存后将重新连接。已有 AppSecret 不会回显。",
				onClose: () => {
					if (!busy) onCancel();
				},
				children: content,
				footer: result?.ok ? (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					type: "button",
					variant: "primary",
					size: "sm",
					onClick: onCancel
				}, "完成") : [(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					key: "cancel",
					type: "button",
					variant: "outline",
					size: "sm",
					disabled: busy,
					onClick: onCancel
				}, "取消"), saveButton]
			}), openPrivateChatModal);
		}
		/** QQ 机器人 logo 路径（assets/icons/qqbot_logo.svg，内嵌以保持 bundle 自包含） */
		const QQ_BOT_LOGO_PATH = "M19.3862 15.5001C19.3861 11.4203 16.0789 8.11296 11.999 8.11292C7.91915 8.11292 4.61203 11.4203 4.61182 15.5001V17.0001C4.61182 18.5949 5.90429 19.8873 7.49902 19.8873H16.499C18.0937 19.8873 19.3862 18.5949 19.3862 17.0001V15.5001ZM10.6118 14.0001C10.6118 14.6145 10.1129 15.1134 9.49853 15.1134C8.8843 15.1132 8.38672 14.6144 8.38672 14.0001V12.0006C8.38672 11.3863 8.8843 10.8875 9.49853 10.8873C10.1129 10.8873 10.6118 11.3862 10.6118 12.0006V14.0001ZM15.6113 14.0001C15.6113 14.6143 15.1136 15.1131 14.4995 15.1134C13.8851 15.1134 13.3862 14.6145 13.3862 14.0001V12.0006C13.3862 11.3862 13.8851 10.8873 14.4995 10.8873C15.1136 10.8876 15.6113 11.3864 15.6113 12.0006V14.0001ZM14.2607 3.04895C14.2607 3.89351 13.7957 4.62474 13.1108 5.0133V5.95374C17.8958 6.50514 21.6112 10.5676 21.6113 15.5001V17.0001C21.6113 19.8237 19.3225 22.1124 16.499 22.1124H7.49902C4.67546 22.1124 2.38672 19.8237 2.38672 17.0001V15.5001C2.38691 10.568 6.10139 6.50571 10.8857 5.95374V5.01185C10.2017 4.62305 9.73583 3.89286 9.73583 3.04895C9.73609 1.79961 10.7496 0.787231 11.999 0.787231C13.2484 0.787297 14.2605 1.79966 14.2607 3.04895Z";
		/** QQ 机器人图标（logo 矢量渲染，透明底，随 size 缩放） */
		function QqBotIcon({ size = 28 }) {
			return (0, react.createElement)("svg", {
				width: size,
				height: size,
				viewBox: "0 0 24 24",
				fill: "none",
				"aria-hidden": true,
				className: "imqb-qqicon"
			}, (0, react.createElement)("path", {
				d: QQ_BOT_LOGO_PATH,
				fill: "currentColor"
			}));
		}
		/** 已绑定视图：回显 appId 与网关连接状态 + 更换凭据 / 解绑入口 */
		function BoundView({ appId, connection, offline, recheck }) {
			const conn = connectionDisplay(connection, offline);
			const [editing, setEditing] = (0, react.useState)(false);
			const [confirmUnbind, setConfirmUnbind] = (0, react.useState)(false);
			const [unbindResult, setUnbindResult] = (0, react.useState)(null);
			const [busy, setBusy] = (0, react.useState)(false);
			const unbind = (0, react.useCallback)(() => {
				if (busy) return;
				setConfirmUnbind(false);
				setBusy(true);
				setUnbindResult(null);
				// [v0.52-bugfix] 解绑携带当前展示的 appId，后端与 profile 绑定不一致时拒绝，防误删其他/主号凭据
				rpcCall(BIND_RPC_ENDPOINT, BIND_METHODS.unbind, { appId }).then((body) => {
					if (body.ok === true) {
						setUnbindResult({
							ok: true,
							message: body.message ?? "已解绑，插件将重载并重新进入绑定流程"
						});
						recheck();
						return;
					}
					setUnbindResult({
						ok: false,
						message: body.error ?? "解绑失败，请重试"
					});
				}).catch((err) => {
					setUnbindResult({
						ok: false,
						message: err instanceof Error ? err.message : String(err)
					});
				}).finally(() => {
					setBusy(false);
				});
			}, [recheck, busy]);
			if (unbindResult?.ok === true) return (0, react.createElement)("div", { className: "imqb-status" }, (0, react.createElement)("div", { className: "imqb-status-row" }, (0, react.createElement)("div", { className: "imqb-status-icon" }, "👋"), (0, react.createElement)("div", { className: "imqb-status-meta" }, (0, react.createElement)("p", { className: "imqb-status-title" }, unbindResult.message)), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				type: "button",
				variant: "ghost",
				size: "sm",
				onClick: recheck
			}, "刷新状态")));
			return (0, react.createElement)("div", { className: "imqb-status" }, (0, react.createElement)("div", { className: "imqb-account" }, (0, react.createElement)("p", {
				className: "imqb-version-row",
				title: `插件版本 ${PLUGIN_VERSION}`,
				"aria-label": `插件版本 ${PLUGIN_VERSION}`
			}, `v${PLUGIN_VERSION}`), (0, react.createElement)("div", { className: "imqb-status-row" }, (0, react.createElement)(QqBotIcon, { size: 28 }), (0, react.createElement)("div", { className: "imqb-status-meta" }, (0, react.createElement)("div", { className: "imqb-status-heading" }, (0, react.createElement)("p", { className: "imqb-status-title" }, "已绑定"), conn === void 0 ? null : (0, react.createElement)("span", {
				className: `imqb-conn imqb-conn--${conn.tone}`,
				title: conn.label
			}, (0, react.createElement)("span", {
				className: "imqb-conn-dot",
				"aria-hidden": "true"
			}), (0, react.createElement)("span", {
				className: "imqb-conn-word",
				role: "status"
			}, conn.word), conn.tone === "connected" && conn.detail !== "" ? (0, react.createElement)("span", { className: "imqb-conn-detail" }, conn.detail) : null)), (0, react.createElement)("p", { className: "imqb-status-sub imqb-mono" }, `AppID ${appId}`), conn !== void 0 && conn.tone !== "connected" && conn.detail !== "" ? (0, react.createElement)("p", {
				className: `imqb-status-sub imqb-conn-reason imqb-conn-reason--${conn.tone}`,
				title: conn.label
			}, conn.detail) : null)), (0, react.createElement)("div", { className: "imqb-status-actions" }, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				type: "button",
				variant: "outline",
				size: "sm",
				disabled: busy,
				onClick: () => {
					setEditing(true);
				}
			}, "更换凭据"), conn?.rebind ? (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				type: "button",
				// [v0.52-bugfix] 凭据失效态原先用 primary 主按钮直接解绑且无确认；改为一律走下方二次确认弹窗
				variant: "outline",
				size: "sm",
				disabled: busy,
				onClick: () => setConfirmUnbind(true)
			}, busy ? "正在解绑…" : "解绑并重新扫码") : (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				type: "button",
				variant: "outline",
				size: "sm",
				className: "imqb-danger",
				disabled: busy,
				onClick: () => setConfirmUnbind(true)
			}, busy ? "正在解绑…" : "解绑"))), unbindResult !== null && !unbindResult.ok ? (0, react.createElement)("p", {
				className: "imqb-error",
				role: "alert"
			}, unbindResult.message) : null, editing ? (0, react.createElement)(ManualForm, {
				initialAppId: appId,
				recheck,
				onCancel: () => setEditing(false)
			}) : null, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
				open: confirmUnbind,
				onClose: () => setConfirmUnbind(false),
				title: "解绑 QQ 机器人",
				closeLabel: "关闭",
				description: "清除本机保存的 QQ 凭据并重载连接，随后进入扫码绑定。会话历史保留；此操作不会移出 QQ 群或删除平台侧关系。",
				footer: (0, react.createElement)("div", { className: "imqb-row" }, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "ghost",
					size: "sm",
					onClick: () => setConfirmUnbind(false)
				}, "取消"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "primary",
					size: "sm",
					disabled: busy,
					onClick: unbind
				}, "确认解绑"))
			}));
		}
		/** 未绑定视图：扫码 / 手动填写切换 */
		function UnboundView({ state, recheck }) {
			const [mode, setMode] = (0, react.useState)("qr");
			const [busy, setBusy] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)(null);
			const refresh = (0, react.useCallback)(() => {
				if (busy) return;
				setBusy(true);
				setError(null);
				rpcCall(BIND_RPC_ENDPOINT, BIND_METHODS.refresh).then(() => {
					recheck();
				}).catch((cause) => {
					setError(cause instanceof Error ? cause.message : "刷新失败，请重试");
				}).finally(() => {
					setBusy(false);
				});
			}, [busy, recheck]);
			if (mode === "manual") return (0, react.createElement)("div", { className: "imqb-panel" }, (0, react.createElement)("p", { className: "imqb-title" }, "手动填写凭据"), (0, react.createElement)(ManualForm, { recheck }), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "ghost",
				size: "sm",
				onClick: () => {
					setMode("qr");
				}
			}, "改用扫码绑定"));
			return (0, react.createElement)("div", { className: "imqb-panel" }, state.qrSvg === void 0 ? null : (0, react.createElement)("img", {
				src: state.qrSvg,
				alt: "QQ 扫码二维码",
				width: 220,
				height: 220,
				className: "imqb-qr"
			}), (0, react.createElement)("p", { className: "imqb-title" }, "扫码绑定 QQ 机器人"), (0, react.createElement)("p", { className: "imqb-hint" }, "使用手机 QQ 扫描二维码完成绑定"), (0, react.createElement)("a", {
				href: state.url,
				target: "_blank",
				rel: "noreferrer noopener",
				className: "imqb-link"
			}, "二维码显示异常？在浏览器中打开"), (0, react.createElement)("div", { className: "imqb-row" }, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "outline",
				size: "sm",
				disabled: busy,
				onClick: refresh
			}, busy ? "正在刷新…" : "刷新二维码"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "outline",
				size: "sm",
				onClick: () => {
					setMode("manual");
				}
			}, "手动填写")), error ? (0, react.createElement)("p", {
				className: "imqb-error",
				role: "alert"
			}, error) : null);
		}
		function FailedView({ reason, recheck }) {
			const [busy, setBusy] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)(null);
			const retry = () => {
				if (busy) return;
				setBusy(true);
				setError(null);
				rpcCall(BIND_RPC_ENDPOINT, BIND_METHODS.refresh).then(() => {
					recheck();
				}).catch((cause) => {
					setError(cause instanceof Error ? cause.message : "刷新失败，请重试");
				}).finally(() => {
					setBusy(false);
				});
			};
			return (0, react.createElement)("div", { className: "imqb-panel" }, (0, react.createElement)("p", { className: "imqb-title" }, "绑定失败"), (0, react.createElement)("p", { className: "imqb-hint" }, reason), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				type: "button",
				variant: "primary",
				size: "sm",
				disabled: busy,
				onClick: retry
			}, busy ? "正在刷新…" : "重新获取二维码"), error ? (0, react.createElement)("p", {
				className: "imqb-error",
				role: "alert"
			}, error) : null);
		}
		/** 依据宿主相位渲染面板主体（状态来自共享 store，全插件单一轮询器） */
		function BindPanelBody() {
			useBindPanelStyles();
			const { state, gone, error, offline } = useBindState();
			const recheck = recheckBindState;
			const [lastQr, setLastQr] = (0, react.useState)(null);
			(0, react.useEffect)(() => {
				if (state === null) return;
				if (state.phase === "waiting") {
					if (state.qrSvg !== void 0) setLastQr(state.qrSvg);
				} else if (state.phase === "bound") setLastQr(null);
			}, [state]);
			if (gone) return (0, react.createElement)("div", { className: "imqb-panel" }, (0, react.createElement)("div", { className: "imqb-icon" }, "❔"), (0, react.createElement)("p", { className: "imqb-hint" }, "插件未启用，或当前版本不支持端内配置"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "outline",
				size: "sm",
				onClick: recheck
			}, "重新读取绑定状态"));
			if (state === null || state.phase === "starting") return (0, react.createElement)("div", { className: "imqb-panel" }, (0, react.createElement)("p", {
				className: error ? "imqb-error" : "imqb-hint",
				role: "status"
			}, error ?? "正在获取绑定状态…"), error ? (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "outline",
				size: "sm",
				onClick: recheck
			}, "重试读取绑定状态") : null);
			if (state.phase === "saving") {
				if (lastQr !== null) return (0, react.createElement)("div", { className: "imqb-panel" }, (0, react.createElement)("div", { className: "imqb-scanned" }, (0, react.createElement)("img", {
					src: lastQr,
					alt: "QQ 扫码二维码",
					width: 220,
					height: 220,
					className: "imqb-scanned-qr"
				}), (0, react.createElement)("div", { className: "imqb-scanned-veil" }, (0, react.createElement)("p", { className: "imqb-scanned-title" }, "✅ 扫码成功"), (0, react.createElement)("p", { className: "imqb-scanned-sub" }, "正在保存凭据…"))));
				return (0, react.createElement)("div", { className: "imqb-status" }, (0, react.createElement)("div", { className: "imqb-status-row" }, (0, react.createElement)("div", { className: "imqb-status-icon" }, "🎉"), (0, react.createElement)("div", { className: "imqb-status-meta" }, (0, react.createElement)("p", { className: "imqb-status-title" }, "扫码成功"), (0, react.createElement)("p", { className: "imqb-status-sub" }, "凭据已保存，正在重新加载连接"))));
			}
			if (state.phase === "failed") return (0, react.createElement)(FailedView, {
				reason: state.reason,
				recheck
			});
			if (state.phase === "bound") return (0, react.createElement)(BoundView, {
				key: state.appId,
				appId: state.appId,
				connection: state.connection,
				offline,
				recheck
			});
			return (0, react.createElement)(UnboundView, {
				state,
				recheck
			});
		}
		//#endregion
		//#region src/shared/message-handling-mode.ts
		/**
		* 枚举值单一来源：config schema、服务端 configSet 校验、client 草稿校验
		* 共用这一份，新增取值时三处同步生效。
		*/
		const MESSAGE_HANDLING_MODES = ["queue", "interrupt"];
		//#endregion
		//#region src/client/config-form-state.ts
		const EDITABLE_KEYS = [
			"access",
			"permissions",
			"requireMention",
			"streaming",
			"showToolResults",
			"debug",
			"reply",
			"preset",
			"groupPrompt",
			"directPrompt",
			"messageHandlingMode",
			"askTimeoutMs",
			"cwd",
			"vision",
			"sendFile",
			"modelRegistry",
			"extras"
		];
		/** v0.22.0：统一模型库分类（设置页「模型与提示词」里统一维护，所有模型选择器从这些分类取候选） */
		const MODEL_REGISTRY_CATEGORIES = [
			{ id: "llm", label: "大语言模型", hint: "对话、翻译、修复、定时 AI 任务" },
			{ id: "video", label: "视频模型", hint: "视频理解与分析" },
			{ id: "vision", label: "图片模型", hint: "视觉理解、表情包管理" },
			{ id: "moderation", label: "审核模型", hint: "内容审核与敏感内容判断" },
			{ id: "voice", label: "语音模型", hint: "语音识别与语音合成" },
			{ id: "videoGen", label: "视频生成模型", hint: "视频生成与动画制作" }
		];
		function normalizeModelRegistryDraft(value) {
			if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
			const out = { hidden: [] };
			const rawHidden = Array.isArray(value.hidden) ? value.hidden : [];
			for (const key of rawHidden) {
				if (typeof key !== "string") continue;
				const clean = key.trim();
				if (clean !== "" && !out.hidden.includes(clean) && out.hidden.length < 200) out.hidden.push(clean);
			}
			for (const category of MODEL_REGISTRY_CATEGORIES) {
				const raw = value[category.id];
				if (!Array.isArray(raw)) continue;
				const seen = new Set();
				const items = [];
				for (const entry of raw) {
					if (entry === null || typeof entry !== "object" || Array.isArray(entry)) continue;
					const provider = typeof entry.provider === "string" ? entry.provider.trim() : "";
					const model = typeof entry.model === "string" ? entry.model.trim() : "";
					if (provider === "" || model === "") continue;
					const ref = `${provider}/${model}`;
					if (seen.has(ref)) continue;
					seen.add(ref);
					const name = typeof entry.name === "string" && entry.name.trim() !== "" ? entry.name.trim() : ref;
					let id = typeof entry.id === "string" ? entry.id.trim() : "";
					if (id === "" || items.some((item) => item.id === id)) id = `model_${category.id}_${items.length + 1}`;
					items.push({ id, name, provider, model });
				}
				out[category.id] = items;
			}
			return out;
		}
		/**
		* v0.24.0：把当前配置里已经在用的模型自动补进统一模型库展示（只在界面展示/选择用，不主动把旧配置标成已修改）。
		* 修复「统一模型库 0 个，但下方主对话模型已有值」的割裂感；用户添加/删除模型时会连同这些已有模型一起写回。
		*/
		function seedModelRegistry(config) {
			const base = normalizeModelRegistryDraft((config && config.modelRegistry) || {});
			const seeded = {};
			for (const category of MODEL_REGISTRY_CATEGORIES) seeded[category.id] = Array.isArray(base[category.id]) ? base[category.id].slice() : [];
			const hidden = Array.isArray(base.hidden) ? base.hidden : [];
			seeded.hidden = hidden.slice();
			const extras = config && config.extras && typeof config.extras === "object" ? config.extras : {};
			const add = (categoryId, providerRaw, modelRaw, name) => {
				const provider = typeof providerRaw === "string" ? providerRaw.trim() : "";
				const model = typeof modelRaw === "string" ? modelRaw.trim() : "";
				if (provider === "" || model === "") return;
				if (seeded[categoryId].some((item) => item.provider === provider && item.model === model)) return;
				const ref = provider + "/" + model;
				// v0.29.0：用户删除过「当前使用中」的自动模型后不再自动补回（只隐藏展示，不改动正在使用的配置）
				if (hidden.includes(`${categoryId}|${ref}`)) return;
				let id = "model_" + categoryId + "_existing_" + (seeded[categoryId].length + 1);
				while (seeded[categoryId].some((item) => item.id === id)) id += "_x";
				seeded[categoryId].push({ id, name: name || ref, provider, model });
			};
			add("vision", config?.vision?.provider, config?.vision?.model, "当前视觉模型");
			add("vision", extras.sticker?.labelProvider, extras.sticker?.labelModel, "当前表情包管理模型");
			add("llm", extras.repair?.provider, extras.repair?.model, "当前修复模型");
			add("llm", extras.aiJobs?.provider, extras.aiJobs?.model, "当前定时 AI 任务模型");
			add("llm", extras.translate?.provider, extras.translate?.model, "当前翻译模型");
			return seeded;
		}
		function modelRegistryChoices(registry, categoryId) {
			const list = registry && Array.isArray(registry[categoryId]) ? registry[categoryId] : [];
			const meta = MODEL_REGISTRY_CATEGORIES.find((item) => item.id === categoryId);
			return list.map((item) => {
				const ref = `${item.provider}/${item.model}`;
				return {
					value: ref,
					label: item.name || ref,
					hint: ref,
					group: meta ? meta.label : "统一模型库"
				};
			});
		}
		const ACCESS_KEYS = [
			"c2cMode",
			"c2cAllow",
			"groupMode",
			"groupAllow",
			"commandMode"
		];
		const DEFAULT_ACCESS = {
			c2cMode: "open",
			c2cAllow: [],
			groupMode: "open",
			groupAllow: [],
			commandMode: "open"
		};
		/**
		* 权限隔离（v0.12.0）：三档等级 + 权限点目录 + 默认预设。
		* 与服务端 lib/security/permissions.js 保持一致（客户端是独立 bundle，无法直接 import）。
		*/
		const PERMISSION_TIERS = [{
			id: "normal",
			label: "访客",
			desc: "默认等级（访客）：日常聊天与查询：搜索、B站、音乐、语音、识图、表情、记忆、发送文件"
		}, {
			id: "trusted",
			label: "白名单",
			desc: "白名单（信任）：访客 + 生成类能力：画图、视频制作、论文检索、会话管理命令"
		}, {
			id: "admin",
			label: "管理员",
			desc: "全部权限：再加表情库管理、切换模型 / Agent 预设（超级管理员同样适用）"
		}];
		const PERMISSION_CATALOG = [
			{ id: "search", label: "联网搜索", group: "查询", desc: "bing_search 搜索网页" },
			{ id: "rebang", label: "全网热榜", group: "查询", desc: "rebang_hot 今日热榜 / B 站热榜" },
			{ id: "bilibili", label: "B 站视频", group: "查询", desc: "bili_search / bili_hot / bili_read / bili_frames" },
			{ id: "music", label: "QQ 音乐卡片", group: "查询", desc: "qqmusic_read 解析歌曲 / 歌词" },
			{ id: "tts", label: "语音合成与语气", group: "语音", desc: "tts_speak / tts_voices / tts_tone 发语音、查音色、改语气语速" },
			{ id: "asr", label: "语音转写", group: "语音", desc: "voice_transcribe 把语音转成文字" },
			{ id: "vision", label: "图片识别", group: "视觉", desc: "qqbot_describe_image 看图理解" },
			{ id: "imagegen", label: "图片生成/编辑", group: "生成", desc: "image_gen / image_edit / image_add_text / image_to_gif" },
			{ id: "video", label: "视频制作", group: "生成", desc: "video_styles / bgm_list / video_plan / video_preview / make_video / video_agent（耗时、占本机资源）" },
			{ id: "qqface", label: "QQ 系统表情", group: "表情", desc: "qqface_list / qqface_send" },
			{ id: "sticker_use", label: "使用表情包", group: "表情", desc: "sticker_tree / sticker_search / sticker_pick / sticker_list" },
			{ id: "sticker_manage", label: "管理表情包", group: "表情", desc: "sticker_add / sticker_update / sticker_remove（新增、改标签、删除）" },
			{ id: "memory", label: "长期记忆", group: "数据", desc: "memory_save / memory_search / memory_profile / memory_list / memory_forget" },
			{ id: "paper", label: "论文检索", group: "查询", desc: "paper_search / paper_read" },
			{ id: "token", label: "Token 用量", group: "查询", desc: "token_usage 查询会话与本轮用量" },
			{ id: "send_file", label: "发送文件到 QQ", group: "输出", desc: "qqbot_send_file（受路径白名单限制）：发图片、语音、文件" },
			{ id: "reply", label: "回复消息（引用/@）", group: "输出", desc: "qqbot_reply 逐条回复指定消息并自动 @/引用对应的人" },
			{ id: "reminder", label: "定时提醒", group: "输出", desc: "reminder_add / reminder_list / reminder_remove 到点主动提醒" },
			{ id: "cmd_stop", label: "命令 /stop", group: "命令", desc: "中止当前生成" },
			{ id: "cmd_session", label: "会话管理命令", group: "命令", desc: "/new（新会话）/ compact / unarchive" },
			{ id: "cmd_model", label: "切换模型命令", group: "命令", desc: "/model 查看或切换当前会话模型" },
			{ id: "cmd_preset", label: "切换 Agent 预设命令", group: "命令", desc: "/preset 切换 Agent 预设" }
		];
		const PERMISSION_GROUPS = ["查询", "语音", "视觉", "生成", "表情", "数据", "输出", "命令"];
		/** 默认预设：普通 ⊂ 信任 ⊂ 管理员（管理员 = 全部权限），与服务端 DEFAULT_TIER_PERMISSIONS 一致 */
		const DEFAULT_PERMISSION_TIERS = {
			normal: ["search", "rebang", "bilibili", "music", "tts", "asr", "vision", "qqface", "sticker_use", "memory", "token", "send_file", "reply", "reminder", "cmd_stop"],
			trusted: ["search", "rebang", "bilibili", "music", "tts", "asr", "vision", "qqface", "sticker_use", "memory", "token", "send_file", "reply", "reminder", "cmd_stop", "imagegen", "video", "paper", "cmd_session"],
			admin: PERMISSION_CATALOG.map((item) => item.id)
		};
		/** 机器人权限档位（v0.12.1）：设置页「安全与权限」第一行右侧胶囊的 4 个选项，与服务端 PERMISSION_MODES 一致 */
		const PERMISSION_MODES = [{
			id: "chat",
			label: "聊天",
			color: "green",
			desc: "只保留聊天向能力：搜索、热榜、B站、音乐、语音、识图、表情、记忆、发文件；不开放画图/视频/论文与模型切换"
		}, {
			id: "work",
			label: "工作",
			color: "blue",
			desc: "日常办公：访客＝聊天基础；白名单＝再加画图、视频、论文、会话命令；管理员＝全部权限"
		}, {
			id: "developer",
			label: "开发者",
			color: "orange",
			desc: "三档全部开放 22 项权限（含表情库管理、逐条回复、定时提醒、切换模型 / Agent 预设）"
		}, {
			id: "custom",
			label: "自定义",
			color: "gray",
			desc: "由你在下方矩阵里逐项勾选；手动改任何一项都会自动切到自定义"
		}];
		const PERMISSION_MODE_IDS = ["chat", "work", "developer", "custom"];
		const ALL_PERMISSION_IDS = PERMISSION_CATALOG.map((item) => item.id);
		const orderPermIds = (ids) => ALL_PERMISSION_IDS.filter((id) => ids.includes(id));
		/** 三档内置预设（聊天 ⊂ 工作 ⊂ 开发者），与服务端 PERMISSION_PRESETS 一致 */
		const PERMISSION_PRESETS = {
			chat: {
				normal: orderPermIds(DEFAULT_PERMISSION_TIERS.normal),
				trusted: orderPermIds(DEFAULT_PERMISSION_TIERS.normal),
				admin: orderPermIds([...DEFAULT_PERMISSION_TIERS.normal, "sticker_manage", "cmd_session"])
			},
			work: {
				normal: orderPermIds(DEFAULT_PERMISSION_TIERS.normal),
				trusted: orderPermIds(DEFAULT_PERMISSION_TIERS.trusted),
				admin: [...ALL_PERMISSION_IDS]
			},
			developer: {
				normal: [...ALL_PERMISSION_IDS],
				trusted: [...ALL_PERMISSION_IDS],
				admin: [...ALL_PERMISSION_IDS]
			}
		};
		const samePermSet = (a, b) => {
			if (!Array.isArray(a) || !Array.isArray(b)) return false;
			const left = new Set(a);
			const right = new Set(b);
			if (left.size !== right.size) return false;
			for (const id of left) if (!right.has(id)) return false;
			return true;
		};
		const inferPermissionMode = (tiers) => {
			for (const mode of ["chat", "work", "developer"]) {
				const preset = PERMISSION_PRESETS[mode];
				if (["normal", "trusted", "admin"].every((tier) => samePermSet(tiers?.[tier], preset[tier]))) return mode;
			}
			return "custom";
		};
		/** v0.20.0：斜杠命令拖拽权限面板的四个权限块（黑名单不能使用命令，不设块） */
		const COMMAND_ROLE_META = [{
			id: "superadmin",
			label: "超级管理员",
			short: "超管",
			color: "#dc2626",
			desc: "拥有全部工具与命令"
		}, {
			id: "admin",
			label: "管理员",
			short: "管理",
			color: "#2563eb",
			desc: "默认拥有全部命令，可按需收回"
		}, {
			id: "trusted",
			label: "白名单",
			short: "白名单",
			color: "#16a34a",
			desc: "信任用户：访客能力 + 生成类与会话命令"
		}, {
			id: "guest",
			label: "访客",
			short: "访客",
			color: "#6b7280",
			desc: "默认身份：只能使用基础命令"
		}];
		const COMMAND_ROLE_IDS = COMMAND_ROLE_META.map((item) => item.id);
		/** 用户管理五个名单（互斥，优先级从高到低）：字段名 ↔ 显示名 */
		const USER_ROLE_FIELDS = [{
			role: "superadmin",
			key: "superAdminUsers",
			label: "超级管理员",
			placeholder: "粘贴 QQ OpenID 后回车",
			help: "拥有全部工具与全部斜杠命令；配对认领的斜杠命令白名单（owner）自动视为超级管理员，无需重复填写。",
			tone: "#dc2626"
		}, {
			role: "admin",
			key: "adminUsers",
			label: "管理员",
			placeholder: "粘贴 QQ OpenID 后回车",
			help: "拥有全部工具；斜杠命令默认全部可用，可在「权限与安全」里的斜杠指令拖拽面板中按条收回。",
			tone: "#2563eb"
		}, {
			role: "trusted",
			key: "trustedUsers",
			label: "白名单",
			placeholder: "粘贴 QQ OpenID 后回车",
			help: "白名单（信任等级）：访客基础能力 + 图片生成、视频、论文、会话管理命令等。",
			tone: "#16a34a"
		}, {
			role: "guest",
			key: "guestUsers",
			label: "访客",
			placeholder: "粘贴 QQ OpenID 后回车",
			help: "显式设为访客的用户；未列入任何名单的人默认也按访客处理。",
			tone: "#6b7280"
		}, {
			role: "blocked",
			key: "blockedUsers",
			label: "黑名单",
			placeholder: "粘贴 QQ OpenID 后回车",
			help: "被拉黑的用户无法使用机器人：消息、工具与斜杠命令一律拒绝（即使关闭权限隔离）；超级管理员不受黑名单影响。",
			tone: "#b91c1c"
		}];
		/** 命令名 → 旧三级矩阵里的命令权限点（commandGrants 未设置时用于推导默认授权） */
		const COMMAND_PERMISSION_POINT = {
			stop: "cmd_stop",
			new: "cmd_session", reset: "cmd_session", clear: "cmd_session", compact: "cmd_session", unarchive: "cmd_session", restore: "cmd_session",
			model: "cmd_model",
			preset: "cmd_preset"
		};
		const commandNamesOf = (command) => [command?.name, ...(command?.aliases ?? [])].filter((name) => typeof name === "string" && name !== "");
		const commandPrimaryName = (name) => {
			for (const item of [{
				name: "new",
				aliases: ["reset", "clear"]
			}, {
				name: "unarchive",
				aliases: ["restore"]
			}, {
				name: "find",
				aliases: ["search"]
			}]) {
				if (item.name === name || item.aliases.includes(name)) return item.name;
			}
			return name;
		};
		/** 由命令清单 + 三级矩阵的 cmd_* 权限点推导四权限块的默认授权（与旧权限保持一致） */
		function deriveCommandGrants(commands, tiers) {
			const out = {
				superadmin: [],
				admin: [],
				trusted: [],
				guest: []
			};
			const visible = (Array.isArray(commands) ? commands : []).filter((command) => command && command.name && command.hidden !== true);
			for (const meta of COMMAND_ROLE_META) {
				const tierId = meta.id === "trusted" ? "trusted" : meta.id === "guest" ? "normal" : "admin";
				for (const command of visible) {
					const names = commandNamesOf(command);
					const point = names.map((name) => COMMAND_PERMISSION_POINT[name]).find(Boolean);
					const allowed = meta.id === "superadmin" || !point || (tiers?.[tierId] ?? []).includes(point);
					if (!allowed) continue;
					for (const name of names) if (!out[meta.id].includes(name)) out[meta.id].push(name);
				}
			}
			return out;
		}
		function exclusiveUserRoles(lists) {
			const seen = new Set();
			const out = {};
			for (const role of ["superadmin", "blocked", "admin", "trusted", "guest"]) {
				const list = [];
				for (const id of Array.isArray(lists?.[role]) ? lists[role] : []) {
					if (typeof id !== "string" || id === "" || seen.has(id)) continue;
					seen.add(id);
					list.push(id);
				}
				out[role] = list;
			}
			return out;
		}
		function normalizeCommandGrants(value) {
			if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
			const out = {};
			for (const role of COMMAND_ROLE_IDS) out[role] = lines((Array.isArray(value[role]) ? value[role] : []).filter((name) => typeof name === "string").map((name) => name.trim().replace(/^\//, "").toLowerCase()));
			return out;
		}
		const DEFAULT_PERMISSIONS = {
			enabled: true,
			mode: "work",
			tiers: {
				normal: [...DEFAULT_PERMISSION_TIERS.normal],
				trusted: [...DEFAULT_PERMISSION_TIERS.trusted],
				admin: [...DEFAULT_PERMISSION_TIERS.admin]
			},
			trustedUsers: [],
			adminUsers: [],
			superAdminUsers: [],
			guestUsers: [],
			blockedUsers: [],
			commandGrants: null
		};
		/** 给表单里的 permissions 补齐缺省字段（老配置没有 permissions / 新角色字段时用默认值展示） */
		function withPermissionDefaults(value) {
			const input = value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
			const tiers = input.tiers !== null && typeof input.tiers === "object" && !Array.isArray(input.tiers) ? input.tiers : {};
			const tierOf = (tier) => Array.isArray(tiers[tier]) ? tiers[tier] : [...DEFAULT_PERMISSION_TIERS[tier]];
			const resolvedTiers = {
				normal: tierOf("normal"),
				trusted: tierOf("trusted"),
				admin: tierOf("admin")
			};
			const strList = (list) => Array.isArray(list) ? list.filter((entry) => typeof entry === "string") : [];
			const roles = exclusiveUserRoles({
				superadmin: strList(input.superAdminUsers),
				blocked: strList(input.blockedUsers),
				admin: strList(input.adminUsers),
				trusted: strList(input.trustedUsers),
				guest: strList(input.guestUsers)
			});
			return {
				enabled: input.enabled !== false,
				mode: PERMISSION_MODE_IDS.includes(input.mode) ? input.mode : inferPermissionMode(resolvedTiers),
				tiers: resolvedTiers,
				trustedUsers: roles.trusted,
				adminUsers: roles.admin,
				superAdminUsers: roles.superadmin,
				guestUsers: roles.guest,
				blockedUsers: roles.blocked,
				commandGrants: normalizeCommandGrants(input.commandGrants)
			};
		}
		function normalizePermissions(value) {
			const p = withPermissionDefaults(value);
			return {
				enabled: p.enabled,
				mode: p.mode,
				tiers: {
					normal: lines(p.tiers.normal),
					trusted: lines(p.tiers.trusted),
					admin: lines(p.tiers.admin)
				},
				trustedUsers: lines(p.trustedUsers),
				adminUsers: lines(p.adminUsers),
				superAdminUsers: lines(p.superAdminUsers),
				guestUsers: lines(p.guestUsers),
				blockedUsers: lines(p.blockedUsers),
				commandGrants: normalizeCommandGrants(p.commandGrants)
			};
		}
		/** 与 ConfigSchema 的 vision 默认值一致（未启用、未选模型） */
		const DEFAULT_VISION = {
			enabled: false,
			provider: "",
			model: ""
		};
		/** 与 ConfigSchema.extras 及各 extras 模块的默认值一致，仅用于表单展示。 */
		const DEFAULT_EXTRAS = {
			tts: {
				enabled: true,
				provider: "edge",
				voice: "zh-CN-XiaoyiNeural",
				speed: 1,
				tone: "neutral",
				rate: "",
				pitch: "+12Hz",
				maxChars: 500,
				format: "mp3",
				doubaoKey: "",
				doubaoModel: "doubao-seed-tts-3.0",
				doubaoAccessKey: "",
				doubaoSecretKey: "",
				doubaoBaseUrl: "",
				mimoKey: "",
				mimoModel: "mimo-v2.5-tts",
				mimoBaseUrl: "",
				bailianKey: "",
				bailianModel: "qwen3-tts-flash",
				bailianBaseUrl: "",
				gptUrl: "http://127.0.0.1:9880",
				gptRefAudio: "",
				gptPromptText: "",
				gptPromptLang: "zh",
				gptTextLang: "zh",
				gptVoices: "",
				openaiUrl: "http://127.0.0.1:8000/v1",
				openaiKey: "",
				openaiModel: "tts-1",
				openaiVoices: ""
			},
			bilibili: { enabled: true },
			token: { enabled: true },
			paper: { enabled: true },
			qqmusic: { enabled: true },
			rebang: { enabled: true },
			video: { enabled: true },
			bing: { enabled: true, mkt: "" },
			heartbeat: {
				enabled: false,
				groupId: "",
				quietMinutes: 20,
				maxQuietMinutes: 180,
				cooldownMinutes: 45,
				silentCooldownMinutes: 60,
				requireHumanReply: true,
				maxPerDay: 2,
				activeStart: 8,
				activeEnd: 24,
				chance: 0.35
			},
			sticker: { enabled: true, convertToGif: false, autoLabel: true, groupFolders: true, labelProvider: "", labelModel: "", dir: "", pythonBin: "", maxMB: 20, autoOptimize: true },
			groupPolicy: { enabled: false, mode: "normal", chance: 0.3, cooldownSeconds: 30, mutedGroups: "" },
			groupSummary: { enabled: false, maxMessages: 120, inject: true },
			subscriptions: { enabled: true, tickMs: 60000 },
			security: { enabled: true, maxPerMinute: 0, strangerCooldownSec: 0, blacklist: "", blockedWords: "", blockedReply: true, highRiskConfirm: false, approvalPrivateToSuperAdmin: false, confirmTools: "", auditLog: true },
			persona: { enabled: false, defaultName: "", defaultTone: "", groups: "", users: "" },
			autoCompact: { enabled: false, messageCount: 80 },
			retry: { enabled: true },
			repair: { enabled: true, provider: "", model: "" },
			// v0.18.0 新功能配置默认值（与各模块 resolveSettings 保持一致）
			knowledge: { enabled: true, chunkSize: 600, topK: 4, maxChars: 300000 },
			webread: { enabled: true, maxChars: 20000, timeoutMs: 20000, autoSave: false },
			aiJobs: { enabled: true, tickMs: 30000, provider: "", model: "", maxHistory: 10 },
			todo: { enabled: true },
			briefing: { enabled: true, time: "08:00", city: "", newsKeywords: "", includeWeather: true, includeTodos: true, includeReminders: true, includeNews: true, useLlm: true, tickMs: 30000 },
			groupReport: { enabled: true, maxMessagesPerDay: 4000, defaultPeriod: "today" },
			stickerWorkshop: { enabled: true, defaultToGif: false, autoSave: false, sendByDefault: false },
			voiceDialog: { enabled: false, autoTranscribe: true, autoReply: true, maxChars: 120, language: "", replyTimeoutMs: 120000 },
			mediaInsight: { enabled: true, maxMB: 500, maxTranscriptChars: 60000 },
			officeTools: { enabled: true, pythonBin: "", maxFiles: 10, imageQuality: 82 },
			translate: { enabled: false, mode: "translate", targetLang: "zh-CN", autoInbound: true, autoOutbound: false, glossary: "", provider: "", model: "" },
			usage: { enabled: true, footerEnabled: true, footerStyle: "compact", inputPricePerM: 2, outputPricePerM: 8, cacheReadPricePerM: 0.5, cacheWritePricePerM: 2, dailyBudget: 0, monthlyBudget: 0, currency: "CNY", alertTarget: "", model: "" },
			// v0.52.0：「什么与什么」插件模块（每个机器人独立插件沙箱，配置仅控制开关/镜像源/超时）
			pluginhub: { enabled: true, registries: "", mirror: "https://registry.npmmirror.com", timeoutMs: 120000 },
			// v0.52.0：「格式转换与解码」解码器默认配置（本地开源库内置，不额外耗 Token）
			decoder: { enabled: true, maxMB: 50, imageQuality: 85, ffmpegPath: "", hotFolderEnabled: false, hotFolderDir: "", hotFolderTo: "txt", qrAutoScan: true },
			// v0.24.0 新增增强功能默认值
			autoMemory: { enabled: true, everyMessages: 20, maxItemsPerDay: 30, maxPerRun: 5 },
			webMonitor: { enabled: true, tickMs: 300000, urls: "", target: "" },
			groupBoard: { enabled: true },
			chatReport: { enabled: true, auto: false, period: "week", weekday: 1, day: 1, time: "09:00", target: "" },
			automation: { enabled: true, rules: "", coldMinutes: 120 },
			knowledgeSync: { enabled: false, tickMs: 300000, dirs: "" },
			voicePresets: { enabled: true, items: "" },
			toolbox: { enabled: true },
			stickerFinder: { enabled: true },
			// v0.36.0 运维与群洞察
			ops: {
				enabled: true,
				security: { enabled: true, floodEnabled: true, floodCount: 8, floodWindowSeconds: 10, adEnabled: true, adWords: "加微信,加V,加v,兼职刷单,刷单返利,日结兼职,免费领取,点击领取,贷款秒批,无抵押贷款,代开发票,内部渠道,稳赚不赔", cooldownSeconds: 600, notify: true, target: "" },
				todoExtract: { enabled: true },
				stickerCollect: { enabled: true, keywords: "存表情,收藏表情,收表情,存一下,表情包+1,攒表情" },
				version: { enabled: true, intervalHours: 12, target: "" },
				health: { enabled: true, weekday: 1, time: "09:00", target: "" }
			},
			// v0.38.0 实用增强与安卓远程控制
			pro: {
				enabled: true,
				tickSeconds: 30,
				calendar: { enabled: true, items: "", briefTime: "07:00", remindMinutes: 10, target: "", timetables: [], activeSchemeId: "" },
				study: { enabled: true, reviewTime: "20:00", remind: true, target: "", words: "", poems: "" },
				quiet: { enabled: false, start: "23:00", end: "07:00", blockInbound: true, allowAdmin: true, groups: "", morningDigest: true },
				storage: { enabled: true, autoClean: false, retainDays: 30, intervalHours: 24, locationMode: "local", localDir: "", cloudDir: "", syncIntervalMinutes: 5, driveTarget: "local" },
				bookmarks: { enabled: true },
				collect: { enabled: true, members: "", remindHours: 24, target: "" },
				modelGuard: { enabled: true, primary: "", fallbacks: "", cooldownMinutes: 5, timeoutMs: 45000 },
				budget: { enabled: true, dailyLimit: 0, monthlyLimit: 0, pauseOnExceed: true, alertTarget: "", degrade: true, degradeRatio: 0.8, cheapModel: "", disableVideo: true },
				habit: { enabled: true, keywords: "打卡", remindTime: "21:00", target: "" },
				remote: { enabled: true, host: "127.0.0.1", port: 18790, allowShell: false, allowWrite: false, token: "" }
			},
			// v0.39.0 效率与记忆（番茄专注/闪卡/倒数日/备份恢复/重复文件/临时文件分享）
			life: {
				enabled: true,
				tickSeconds: 20,
				focus: { enabled: true, defaultMinutes: 25, breakMinutes: 5 },
				flashcards: { enabled: true, reviewTime: "19:00", remind: true, target: "" },
				countdown: { enabled: true, briefTime: "08:00", remindDays: 3, target: "" },
				backup: { enabled: true, auto: true, intervalHours: 24, keep: 7, includeMedia: false, maxMB: 200, target: "" },
				dedupe: { enabled: true, minSizeKB: 100 },
				share: { enabled: true, host: "127.0.0.1", port: 18791, maxExpireHours: 24, maxDownloads: 5 }
			},
			// v0.52.0 邮箱接入与智能增强
			email: {
				enabled: true,
				accounts: "",
				defaultAccount: "",
				maxMessages: 20,
				timeoutMs: 20000
			},
			hub: {
				enabled: true,
				guard: { enabled: true, redactPii: true },
				collab: { enabled: true },
				inbox: { enabled: true, maxFileMB: 30 },
				broadcast: { enabled: true },
				style: { enabled: true, maxMessages: 200 },
				games: { enabled: true },
				updater: { enabled: true },
				imageExtract: { enabled: true }
			}
		};
		const EXTRAS_STRING_KEYS = {
			repair: ["provider", "model"],
			tts: ["voice", "rate", "pitch", "provider", "format", "tone", "doubaoKey", "doubaoModel", "doubaoAccessKey", "doubaoSecretKey", "doubaoBaseUrl", "mimoKey", "mimoModel", "mimoBaseUrl", "bailianKey", "bailianModel", "bailianBaseUrl", "gptUrl", "gptRefAudio", "gptPromptText", "gptPromptLang", "gptTextLang", "gptVoices", "openaiUrl", "openaiKey", "openaiModel", "openaiVoices"],
			bing: ["mkt"],
			heartbeat: ["groupId"],
			sticker: ["labelProvider", "labelModel", "dir", "pythonBin"],
			groupPolicy: ["mutedGroups"],
			security: ["blacklist", "blockedWords", "confirmTools"],
			persona: ["defaultName", "defaultTone", "groups", "users"],
			aiJobs: ["provider", "model"],
			briefing: ["time", "city", "newsKeywords"],
			groupReport: ["defaultPeriod"],
			voiceDialog: ["language"],
			officeTools: ["pythonBin"],
			translate: ["mode", "targetLang", "glossary", "provider", "model"],
			usage: ["currency", "alertTarget", "model"],
			email: ["accounts", "defaultAccount"],
			hub: []
		};
		/** 表单纯化：已知字符串字段去首尾空白，未列出的键原样保留。 */
		function normalizeExtras(extras) {
			if (extras === null || typeof extras !== "object" || Array.isArray(extras)) return extras;
			const out = { ...extras };
			for (const [group, keys] of Object.entries(EXTRAS_STRING_KEYS)) {
				const value = out[group];
				if (value === null || typeof value !== "object" || Array.isArray(value)) continue;
				const next = { ...value };
				for (const key of keys) if (typeof next[key] === "string") next[key] = next[key].trim();
				out[group] = next;
			}
			return out;
		}
		function equal(a, b) {
			return JSON.stringify(a) === JSON.stringify(b);
		}
		/** Preserve raw textarea lines while editing; normalize only the submitted snapshot. */
		function normalizeConfig(form) {
			const normalized = form.cwd === void 0 ? { ...form } : {
				...form,
				cwd: form.cwd.trim()
			};
			if (form.vision !== void 0) normalized.vision = {
				enabled: form.vision.enabled,
				provider: form.vision.provider.trim(),
				model: form.vision.model.trim()
			};
			if (form.sendFile !== void 0) normalized.sendFile = {
				extraRoots: lines(form.sendFile.extraRoots),
				sendPresentedFiles: form.sendFile.sendPresentedFiles !== false,
				maxFiles: Number.isFinite(Number(form.sendFile.maxFiles)) && String(form.sendFile.maxFiles).trim() !== "" ? Math.round(Number(form.sendFile.maxFiles)) : 4
			};
			if (form.modelRegistry !== void 0) normalized.modelRegistry = normalizeModelRegistryDraft(form.modelRegistry);
			if (form.extras !== void 0) normalized.extras = normalizeExtras(form.extras);
			if (form.permissions !== void 0) normalized.permissions = normalizePermissions(form.permissions);
			if (form.access === void 0) return normalized;
			return {
				...normalized,
				access: {
					...form.access,
					c2cAllow: lines(form.access.c2cAllow),
					groupAllow: lines(form.access.groupAllow)
				}
			};
		}
		function lines(values) {
			return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
		}
		/**
		* 单个目录的前端校验，规则与服务端一致：绝对路径，或以 `~` / `~/` 开头。
		* 返回错误文案；合法返回 null。这里只为输入体验，服务端仍会独立校验。
		*/
		function extraRootError(value) {
			const path = value.trim();
			if (/[\u0000-\u001f\u007f]/.test(path)) return "目录不能包含控制字符";
			if (path.length > 4096) return "目录过长";
			if (path === "~" || path.startsWith("~/")) return null;
			if (path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path) || path.startsWith("\\\\")) return null;
			return "请输入绝对路径，或以 ~ 开头（如 ~/projects）";
		}
		/** 追加一条目录：合法且未重复才加入，否则原样返回并给出错误文案 */
		function addExtraRoot(list, value) {
			const error = extraRootError(value);
			if (error !== null) return {
				roots: [...list],
				error
			};
			const path = value.trim();
			if (list.includes(path)) return {
				roots: [...list],
				error: "该目录已在列表中"
			};
			if (list.length >= 32) return {
				roots: [...list],
				error: `最多添加 32 个目录`
			};
			return {
				roots: [...list, path],
				error: null
			};
		}
		/** 覆盖面过大的目录：整个家目录或根目录，其下所有文件都能被机器人读取并发送 */
		function isBroadRoot(path) {
			return path === "~" || path === "/";
		}
		/** Build the writable difference; account and unrecognized response fields are never submitted. */
		function configPatch(baseline, form) {
			const changed = {};
			for (const key of EDITABLE_KEYS) if (!equal(form[key], baseline[key])) Object.assign(changed, { [key]: form[key] });
			return changed;
		}
		function isConfigDirty(baseline, form) {
			return Object.keys(configPatch(baseline, form)).length > 0;
		}
		/**
		* 设置页把「提供方」「模型」合并成一个输入项，值为 `provider/model`。
		* 只有提供方时保留尾部斜杠（`provider/`），便于继续输入模型名。
		*/
		function modelRefOf(form) {
			const provider = form.provider ?? "";
			return provider === "" ? form.model ?? "" : `${provider}/${form.model ?? ""}`;
		}
		/**
		* 拆回宿主配置的两个键。不含斜杠时视为模型 id（提供方继承 DSH 默认），
		* 空值则两者都继承；模型 id 自身可含斜杠（如 openrouter 的 `deepseek/deepseek-chat`）。
		*/
		function parseModelRef(ref) {
			const trimmed = ref.trim();
			const slash = trimmed.indexOf("/");
			return slash > 0 ? {
				provider: trimmed.slice(0, slash),
				model: trimmed.slice(slash + 1)
			} : {
				provider: "",
				model: trimmed
			};
		}
		/** Refresh untouched fields while preserving local edits, including individual access fields. */
		function rebaseConfig(baseline, form, incoming) {
			const rebased = { ...incoming };
			for (const key of EDITABLE_KEYS) if (key !== "access" && !equal(form[key], baseline[key])) Object.assign(rebased, { [key]: form[key] });
			if (form.access !== void 0 && !equal(form.access, baseline.access)) {
				const access = { ...incoming.access ?? DEFAULT_ACCESS };
				for (const key of ACCESS_KEYS) if (!equal(form.access[key], baseline.access?.[key])) Object.assign(access, { [key]: form.access[key] });
				rebased.access = access;
			}
			return rebased;
		}
		/** Pick the supported fields so stored browser drafts cannot retain a future secret response field. */
		function configDraft(baseline, form) {
			const pick = (source) => {
				const value = {};
				if (source.appId !== void 0) value.appId = source.appId;
				if (source.accessRevision !== void 0) value.accessRevision = source.accessRevision;
				for (const key of EDITABLE_KEYS) if (source[key] !== void 0) Object.assign(value, { [key]: source[key] });
				return value;
			};
			return {
				baseline: pick(baseline),
				form: pick(form)
			};
		}
		/** Ignore malformed tab storage instead of rendering unchecked field values. */
		function parseConfigDraft(value) {
			const validConfig = (candidate) => {
				if (candidate === null || typeof candidate !== "object") return false;
				const fields = candidate;
				for (const key of [
					"appId",
					"accessRevision",
					"preset",
					"groupPrompt",
					"directPrompt",
					"cwd"
				]) if (fields[key] !== void 0 && typeof fields[key] !== "string") return false;
				for (const key of [
					"requireMention",
					"streaming",
					"showToolResults",
					"debug",
					"reply"
				]) if (fields[key] !== void 0 && typeof fields[key] !== "boolean") return false;
				if (fields.messageHandlingMode !== void 0 && !MESSAGE_HANDLING_MODES.includes(String(fields.messageHandlingMode))) return false;
				if (fields.askTimeoutMs !== void 0 && (typeof fields.askTimeoutMs !== "number" || !Number.isFinite(fields.askTimeoutMs) || !Number.isInteger(fields.askTimeoutMs) || fields.askTimeoutMs < 10000 || fields.askTimeoutMs > 3600000)) return false;
				const vision = fields.vision;
				if (vision !== void 0) {
					if (vision === null || typeof vision !== "object" || Array.isArray(vision)) return false;
					const { enabled, provider, model } = vision;
					if (typeof enabled !== "boolean" || typeof provider !== "string" || typeof model !== "string") return false;
				}
				const sendFile = fields.sendFile;
				if (sendFile !== void 0) {
					if (sendFile === null || typeof sendFile !== "object" || Array.isArray(sendFile)) return false;
					const { extraRoots, sendPresentedFiles, maxFiles } = sendFile;
					if (!Array.isArray(extraRoots) || !extraRoots.every((entry) => typeof entry === "string")) return false;
					if (sendPresentedFiles !== void 0 && typeof sendPresentedFiles !== "boolean") return false;
					if (maxFiles !== void 0 && (typeof maxFiles !== "number" || !Number.isFinite(maxFiles) || maxFiles < 1 || maxFiles > 20)) return false;
				}
				const replyCfg = fields.reply;
				if (replyCfg !== void 0) {
					if (replyCfg === null || typeof replyCfg !== "object" || Array.isArray(replyCfg)) return false;
					if (replyCfg.quote !== void 0 && typeof replyCfg.quote !== "boolean") return false;
					if (replyCfg.mention !== void 0 && typeof replyCfg.mention !== "boolean") return false;
					if (replyCfg.split !== void 0 && typeof replyCfg.split !== "boolean") return false;
					if (replyCfg.splitMax !== void 0 && (typeof replyCfg.splitMax !== "number" || !Number.isFinite(replyCfg.splitMax) || replyCfg.splitMax < 1 || replyCfg.splitMax > 5)) return false;
					if (replyCfg.splitDelayMs !== void 0 && (typeof replyCfg.splitDelayMs !== "number" || !Number.isFinite(replyCfg.splitDelayMs) || replyCfg.splitDelayMs < 0 || replyCfg.splitDelayMs > 10000)) return false;
				}
				const modelRegistry = fields.modelRegistry;
				if (modelRegistry !== void 0) {
					if (modelRegistry === null || typeof modelRegistry !== "object" || Array.isArray(modelRegistry)) return false;
					for (const key of Object.keys(modelRegistry)) {
						if (key === "hidden") {
							if (!Array.isArray(modelRegistry.hidden) || modelRegistry.hidden.some((h) => typeof h !== "string")) return false;
							continue;
						}
						if (!MODEL_REGISTRY_CATEGORIES.some((item) => item.id === key)) return false;
						if (!Array.isArray(modelRegistry[key])) return false;
						for (const entry of modelRegistry[key]) {
							if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return false;
							if (typeof entry.id !== "string" || typeof entry.name !== "string" || typeof entry.provider !== "string" || typeof entry.model !== "string") return false;
						}
					}
				}
				const extras = fields.extras;
				if (extras !== void 0 && !isValidExtrasDraft(extras)) return false;
				if (fields.access !== void 0) {
					if (fields.access === null || typeof fields.access !== "object") return false;
					const access = fields.access;
					for (const key of ["c2cMode", "groupMode"]) if (![
						"open",
						"allowlist",
						"disabled"
					].includes(String(access[key]))) return false;
					if (access.commandMode !== void 0 && (typeof access.commandMode !== "string" || ![
						"open",
						"allowlist",
						"disabled"
					].includes(access.commandMode))) return false;
					for (const key of ["c2cAllow", "groupAllow"]) if (!Array.isArray(access[key]) || !access[key].every((entry) => typeof entry === "string")) return false;
				}
				if (fields.permissions !== void 0) {
					const permissions = fields.permissions;
					if (permissions === null || typeof permissions !== "object" || Array.isArray(permissions)) return false;
					if (typeof permissions.enabled !== "boolean") return false;
					if (!["chat", "work", "developer", "custom"].includes(String(permissions.mode))) return false;
					if (permissions.tiers === null || typeof permissions.tiers !== "object" || Array.isArray(permissions.tiers)) return false;
					for (const tier of ["normal", "trusted", "admin"]) {
						const list = permissions.tiers[tier];
						if (!Array.isArray(list) || !list.every((id) => typeof id === "string" && PERMISSION_CATALOG.some((item) => item.id === id))) return false;
					}
					for (const key of ["superAdminUsers", "adminUsers", "trustedUsers", "guestUsers", "blockedUsers"]) {
						if (!Array.isArray(permissions[key]) || !permissions[key].every((entry) => typeof entry === "string")) return false;
					}
					if (permissions.commandGrants !== null && permissions.commandGrants !== void 0) {
						const grants = permissions.commandGrants;
						if (grants === null || typeof grants !== "object" || Array.isArray(grants)) return false;
						if (Object.keys(grants).some((key) => !["superadmin", "admin", "trusted", "guest"].includes(key))) return false;
						for (const role of ["superadmin", "admin", "trusted", "guest"]) {
							if (!Array.isArray(grants[role]) || !grants[role].every((entry) => typeof entry === "string")) return false;
						}
					}
				}
				return true;
			};
			if (value === null || typeof value !== "object") return void 0;
			const stored = value;
			return validConfig(stored.baseline) && validConfig(stored.form) ? configDraft(stored.baseline, stored.form) : void 0;
		}
		/** 草稿校验：extras 只允许已知分组/键，叶子类型必须与设置页控件一致。 */
		function isValidExtrasDraft(extras) {
			if (extras === null || typeof extras !== "object" || Array.isArray(extras)) return false;
			const booleanKeys = ["enabled"];
			for (const key of Object.keys(extras)) if (!(key in DEFAULT_EXTRAS)) return false;
			for (const key of booleanKeys) if (extras[key] !== void 0 && typeof extras[key] !== "boolean") return false;
			for (const group of ["tts", "bilibili", "token", "paper", "qqmusic", "rebang", "video", "bing", "heartbeat", "sticker", "knowledge", "webread", "aiJobs", "todo", "briefing", "groupReport", "stickerWorkshop", "voiceDialog", "mediaInsight", "officeTools", "translate", "usage", "ops"]) {
				const value = extras[group];
				if (value === void 0) continue;
				if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
				for (const key of Object.keys(value)) {
					if (!(key in DEFAULT_EXTRAS[group])) return false;
					const expected = typeof DEFAULT_EXTRAS[group][key];
					if (typeof value[key] !== expected) return false;
					if (expected === "number" && !Number.isFinite(value[key])) return false;
				}
			}
			return true;
		}
		//#endregion
		//#region src/client/slash-command-list.ts
		/** 命令访问面板中的命令清单，内容来自服务端注册表。 */
		function SlashCommandList({ commands }) {
			const [open, setOpen] = (0, react.useState)(true);
			const toggle = (0, react.useCallback)(() => setOpen((value) => !value), []);
			const visible = commands.filter((command) => command.hidden !== true);
			return (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.DisclosureRow, {
				className: "imqb-cmd-cmdList",
				icon: (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.IconChevronDownOutlineRegular),
				title: `支持的斜杠命令（${visible.length} 个）`,
				open,
				expandable: true,
				expandOnRowClick: true,
				previewChevron: false,
				onToggle: toggle
			}, (0, react.createElement)("div", { className: "imqb-cmd-cmdContent" }, visible.length === 0 ? (0, react.createElement)("p", { className: "imqb-cmd-hint" }, "暂无可用命令。") : null, ...["agent", "qqbot"].map((category) => {
				const items = visible.filter((command) => command.category === category);
				if (items.length === 0) return null;
				return (0, react.createElement)("div", {
					className: "imqb-cmd-cmdGroup",
					key: category
				}, (0, react.createElement)("strong", null, category === "agent" ? "通用能力" : "QQ 内置"), ...items.map((command) => (0, react.createElement)("div", {
					className: "imqb-cmd-cmdRow",
					key: command.name
				}, (0, react.createElement)("code", null, `/${command.name}`), command.aliases.length ? (0, react.createElement)("span", { className: "imqb-cmd-hint" }, `（别名 /${command.aliases.join("、/")}）`) : null, command.scope === "owner" ? (0, react.createElement)("span", { className: "imqb-cmd-hint" }, "仅命令白名单") : null, command.scope === "disabled" ? (0, react.createElement)("span", { className: "imqb-cmd-hint" }, "已关闭") : null, (0, react.createElement)("span", { className: "imqb-cmd-hint" }, command.description))));
			})));
		}
		//#endregion
		//#region src/client/slash-command-permission-board.ts
		/**
		* v0.20.0：斜杠命令权限拖拽面板。
		* - 命令双排宫格排列；鼠标在空白处按住拖动可框选多条，Ctrl/⌘ 点击可多选；
		* - 按住任意命令卡片拖到下方四个圆角权限块（超级管理员 / 管理员 / 白名单 / 访客）即可授权；
		* - 点击任意权限块，在下方查看该权限当前可用的命令列表，并可逐条移除或清空。
		*/
		function SlashCommandPermissionBoard({ commands, grants, disabled = false, onChange }) {
			const visible = (Array.isArray(commands) ? commands : []).filter((command) => command && command.name && command.hidden !== true);
			const safeGrants = normalizeCommandGrants(grants) ?? {
				superadmin: [],
				admin: [],
				trusted: [],
				guest: []
			};
			const [selected, setSelected] = (0, react.useState)([]);
			const [activeRole, setActiveRole] = (0, react.useState)("admin");
			const [marquee, setMarquee] = (0, react.useState)(null);
			const [ghost, setGhost] = (0, react.useState)(null);
			const [overRole, setOverRole] = (0, react.useState)(null);
			const [draggingNames, setDraggingNames] = (0, react.useState)([]);
			const [notice, setNotice] = (0, react.useState)("");
			const gridRef = (0, react.useRef)(null);
			const roleMetaOf = (id) => COMMAND_ROLE_META.find((item) => item.id === id) ?? COMMAND_ROLE_META[3];
			const hasName = (role, name) => (safeGrants[role] ?? []).includes(name);
			const assignToRole = (role, primaryNames) => {
				if (disabled || !role || !COMMAND_ROLE_IDS.includes(role) || primaryNames.length === 0) return;
				const expand = [];
				for (const name of primaryNames) {
					const cmd = visible.find((item) => item.name === name || commandNamesOf(item).includes(name));
					if (cmd) expand.push(...commandNamesOf(cmd));
					else expand.push(String(name).replace(/^\//, "").toLowerCase());
				}
				const added = [...new Set(expand)].filter((name) => !hasName(role, name));
				const label = roleMetaOf(role).label;
				if (added.length === 0) {
					setActiveRole(role);
					setNotice(`「${label}」已经拥有所选命令，无需重复添加。`);
					return;
				}
				onChange({
					...safeGrants,
					[role]: [...safeGrants[role], ...added]
				});
				setActiveRole(role);
				setNotice(`✅ 已把 ${primaryNames.length} 条命令分配给「${label}」权限，点击该权限块可查看已授权命令。`);
			};
			const removeFromRole = (role, names, label) => {
				if (disabled) return;
				const next = (safeGrants[role] ?? []).filter((name) => !names.includes(name));
				onChange({
					...safeGrants,
					[role]: next
				});
				setNotice(`已从「${roleMetaOf(role).label}」移除 ${label}。`);
			};
			const clearRole = (role) => {
				if (disabled) return;
				onChange({
					...safeGrants,
					[role]: []
				});
				setNotice(`已清空「${roleMetaOf(role).label}」的全部斜杠命令授权。`);
			};
			const toggleSelected = (name, additive) => {
				setSelected((current) => additive ? current.includes(name) ? current.filter((item) => item !== name) : [...current, name] : [name]);
			};
			const handlePointerDown = (event, command) => {
				if (disabled || event.button !== 0) return;
				const grid = gridRef.current;
				if (!grid) return;
				event.preventDefault();
				const additive = event.ctrlKey === true || event.metaKey === true || event.shiftKey === true;
				const startX = event.clientX;
				const startY = event.clientY;
				const gridRect = grid.getBoundingClientRect();
				const mode = command ? "tile" : "marquee";
				const selectedAtStart = selected.includes(command?.name) ? selected.slice() : additive && command ? [...selected, command.name] : command ? [command.name] : additive ? selected.slice() : [];
				const dragNames = command ? selectedAtStart : [];
				let moved = false;
				const onMove = (moveEvent) => {
					const dx = moveEvent.clientX - startX;
					const dy = moveEvent.clientY - startY;
					if (!moved && Math.sqrt(dx * dx + dy * dy) < 5) return;
					moved = true;
					if (mode === "tile") {
						setGhost({
							x: moveEvent.clientX + 14,
							y: moveEvent.clientY + 14,
							count: dragNames.length
						});
						setDraggingNames(dragNames);
						const hit = typeof document.elementFromPoint === "function" ? document.elementFromPoint(moveEvent.clientX, moveEvent.clientY) : null;
						const roleEl = hit && typeof hit.closest === "function" ? hit.closest(".imqb-cmdperm-role") : null;
						setOverRole(roleEl ? roleEl.getAttribute("data-role") : null);
					} else {
						const left = Math.min(startX, moveEvent.clientX) - gridRect.left;
						const top = Math.min(startY, moveEvent.clientY) - gridRect.top;
						const width = Math.abs(moveEvent.clientX - startX);
						const height = Math.abs(moveEvent.clientY - startY);
						setMarquee({
							left,
							top,
							width,
							height
						});
						const box = {
							left: Math.min(startX, moveEvent.clientX),
							right: Math.max(startX, moveEvent.clientX),
							top: Math.min(startY, moveEvent.clientY),
							bottom: Math.max(startY, moveEvent.clientY)
						};
						const hits = [];
						for (const node of grid.querySelectorAll(".imqb-cmdperm-tile")) {
							const rect = node.getBoundingClientRect();
							if (rect.left < box.right && rect.right > box.left && rect.top < box.bottom && rect.bottom > box.top) {
								const name = node.getAttribute("data-cmd-name");
								if (name) hits.push(name);
							}
						}
						setSelected([...new Set([...additive ? selected : [], ...hits])]);
					}
				};
				const finish = (upEvent) => {
					window.removeEventListener("pointermove", onMove);
					window.removeEventListener("pointerup", finish);
					window.removeEventListener("pointercancel", finish);
					if (mode === "tile") {
						if (moved) {
							const hit = typeof document.elementFromPoint === "function" ? document.elementFromPoint(upEvent.clientX, upEvent.clientY) : null;
							const roleEl = hit && typeof hit.closest === "function" ? hit.closest(".imqb-cmdperm-role") : null;
							const role = roleEl ? roleEl.getAttribute("data-role") : null;
							if (role) assignToRole(role, dragNames);
						} else if (command) {
							if (additive) toggleSelected(command.name, true);
							else setSelected([command.name]);
						}
						setGhost(null);
						setDraggingNames([]);
						setOverRole(null);
					} else {
						if (!moved && !additive) setSelected([]);
						setMarquee(null);
					}
				};
				window.addEventListener("pointermove", onMove);
				window.addEventListener("pointerup", finish);
				window.addEventListener("pointercancel", finish);
			};
			const activeMeta = roleMetaOf(activeRole);
			const activeCommands = visible.filter((command) => commandNamesOf(command).some((name) => hasName(activeRole, name)));
			const activeExtraNames = [...new Set((safeGrants[activeRole] ?? []).map(commandPrimaryName))].filter((name) => !visible.some((command) => commandNamesOf(command).map(commandPrimaryName).includes(name)));
			const countOfRole = (role) => new Set((safeGrants[role] ?? []).map(commandPrimaryName)).size;
			const noticeText = notice;
			return (0, react.createElement)("div", {
				className: "imqb-cmdperm",
				"data-disabled": disabled ? "true" : "false",
				"aria-disabled": disabled ? "true" : "false",
				"aria-label": "斜杠命令权限拖拽面板"
			}, (0, react.createElement)("div", {
				className: "imqb-cmdperm-head"
			}, (0, react.createElement)("div", {
				className: "imqb-cmdperm-heading"
			}, (0, react.createElement)("span", { className: "imqb-cmdperm-title" }, "斜杠命令权限（拖拽分配）"), (0, react.createElement)("span", { className: "imqb-cmdperm-sub" }, "双排宫格展示全部斜杠命令：在空白处按住鼠标拖动可框选多条，按住任意卡片拖到下方四个权限块即可授权；点击权限块查看该权限可用的命令。")), (0, react.createElement)("div", {
				className: "imqb-cmdperm-tools"
			}, (0, react.createElement)("span", { className: "imqb-cmdperm-count" }, `已选 ${selected.length} / ${visible.length}`), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "ghost",
				size: "sm",
				type: "button",
				disabled: disabled || visible.length === 0,
				onClick: () => {
					setSelected(visible.map((command) => command.name));
					setNotice(`已全选 ${visible.length} 条命令，拖动其中任意一张卡片即可批量分配给权限。`);
				}
			}, "全选"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "ghost",
				size: "sm",
				type: "button",
				disabled: disabled || selected.length === 0,
				onClick: () => setSelected([])
			}, "取消选择"))), visible.length === 0 ? (0, react.createElement)("p", { className: "imqb-cmdperm-empty" }, "暂无可用命令（命令清单加载中或加载失败）。") : (0, react.createElement)("div", {
				className: "imqb-cmdperm-grid",
				ref: gridRef,
				role: "listbox",
				"aria-multiselectable": "true",
				"aria-label": "斜杠命令列表（可框选与拖拽）",
				onPointerDown: (event) => {
					if (event.target === event.currentTarget) handlePointerDown(event, null);
				}
			}, marquee === null ? null : (0, react.createElement)("div", {
				className: "imqb-cmdperm-marquee",
				"aria-hidden": "true",
				style: {
					left: marquee.left + "px",
					top: marquee.top + "px",
					width: marquee.width + "px",
					height: marquee.height + "px"
				}
			}), ...visible.map((command) => {
				const names = commandNamesOf(command);
				const roleBadges = COMMAND_ROLE_META.filter((meta) => names.some((name) => hasName(meta.id, name)));
				const isSelected = selected.includes(command.name);
				const isDragging = draggingNames.includes(command.name);
				return (0, react.createElement)("div", {
					key: command.name,
					className: "imqb-cmdperm-tile",
					role: "option",
					tabIndex: disabled ? -1 : 0,
					"aria-selected": isSelected ? "true" : "false",
					"data-cmd-name": command.name,
					"data-selected": isSelected ? "true" : "false",
					"data-dragging": isDragging ? "true" : "false",
					title: "点击选中（Ctrl/⌘ 可多选）；按住拖到下方权限块授权",
					onPointerDown: (event) => {
						event.stopPropagation();
						handlePointerDown(event, command);
					},
					onKeyDown: (event) => {
						if (event.key === "Enter" || event.key === " ") {
							event.preventDefault();
							toggleSelected(command.name, event.ctrlKey || event.metaKey || event.shiftKey);
						}
					}
				}, (0, react.createElement)("div", {
					className: "imqb-cmdperm-tile-top"
				}, (0, react.createElement)("code", null, `/${command.name}`), (command.aliases ?? []).length > 0 ? (0, react.createElement)("span", {
					className: "imqb-cmdperm-alias"
				}, `别名 /${command.aliases.join("、/")}`) : null), (0, react.createElement)("span", {
					className: "imqb-cmdperm-tile-desc"
				}, command.description || "（无说明）"), roleBadges.length === 0 ? (0, react.createElement)("div", {
					className: "imqb-cmdperm-badges"
				}, (0, react.createElement)("span", {
					className: "imqb-cmdperm-badge",
					style: { color: "#b91c1c" }
				}, "未授权")) : (0, react.createElement)("div", {
					className: "imqb-cmdperm-badges"
				}, ...roleBadges.map((meta) => (0, react.createElement)("span", {
					key: meta.id,
					className: "imqb-cmdperm-badge",
					style: { color: meta.color }
				}, meta.short))), command.scope === "owner" ? (0, react.createElement)("span", { className: "imqb-cmd-hint" }, "仅命令白名单") : null, command.scope === "disabled" ? (0, react.createElement)("span", { className: "imqb-cmd-hint" }, "已关闭") : null);
			})), (0, react.createElement)("div", {
				className: "imqb-cmdperm-roles",
				role: "group",
				"aria-label": "四个权限块（把命令拖到这里）"
			}, ...COMMAND_ROLE_META.map((meta) => (0, react.createElement)("button", {
				key: meta.id,
				type: "button",
				className: "imqb-cmdperm-role",
				"data-role": meta.id,
				"data-active": activeRole === meta.id ? "true" : "false",
				"data-over": overRole === meta.id ? "true" : "false",
				style: { "--role-color": meta.color },
				title: `${meta.label}：${meta.desc}。把选中的命令拖到这里授权；点击查看已授权命令。`,
				disabled,
				onClick: () => {
					setActiveRole(meta.id);
					setNotice(`正在查看「${meta.label}」权限可用的斜杠命令。`);
				}
			}, (0, react.createElement)("span", {
				className: "imqb-cmdperm-role-name"
			}, (0, react.createElement)("span", { className: "imqb-cmdperm-role-dot", "aria-hidden": "true" }), meta.label), (0, react.createElement)("span", {
				className: "imqb-cmdperm-role-count"
			}, String(countOfRole(meta.id))), (0, react.createElement)("span", {
				className: "imqb-cmdperm-role-sub"
			}, meta.desc)))), (0, react.createElement)("div", {
				className: "imqb-cmdperm-detail",
				"aria-live": "polite"
			}, (0, react.createElement)("div", {
				className: "imqb-cmdperm-detail-head"
			}, (0, react.createElement)("span", {
				className: "imqb-cmdperm-detail-title"
			}, `「${activeMeta.label}」可用的斜杠命令（${countOfRole(activeRole)} 个）`), (0, react.createElement)("div", {
				className: "imqb-cmdperm-tools"
			}, (0, react.createElement)("span", { className: "imqb-cmdperm-detail-hint" }, "点击上方权限块切换查看"), countOfRole(activeRole) > 0 ? (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "ghost",
				size: "sm",
				type: "button",
				disabled,
				onClick: () => clearRole(activeRole)
			}, "清空此权限") : null)), noticeText === "" ? null : (0, react.createElement)("p", {
				className: "imqb-cmdperm-notice",
				role: "status"
			}, noticeText), activeCommands.length === 0 && activeExtraNames.length === 0 ? (0, react.createElement)("p", {
				className: "imqb-cmdperm-empty"
			}, `「${activeMeta.label}」暂未分配任何斜杠命令；可把上方命令卡片拖到这个权限块上。`) : (0, react.createElement)("div", {
				className: "imqb-cmdperm-detail-list"
			}, ...activeCommands.map((command) => (0, react.createElement)("div", {
				className: "imqb-cmdperm-detail-item",
				key: "granted-" + command.name
			}, (0, react.createElement)("span", {
				className: "imqb-cmdperm-detail-name"
			}, (0, react.createElement)("code", null, `/${command.name}`), (0, react.createElement)("span", {
				className: "imqb-cmdperm-detail-desc"
			}, command.description || "")), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "ghost",
				size: "sm",
				type: "button",
				disabled,
				title: `从「${activeMeta.label}」移除 /${command.name}`,
				onClick: () => removeFromRole(activeRole, commandNamesOf(command), `/${command.name}`)
			}, "移除"))), ...activeExtraNames.map((name) => (0, react.createElement)("div", {
				className: "imqb-cmdperm-detail-item",
				key: "granted-extra-" + name
			}, (0, react.createElement)("span", {
				className: "imqb-cmdperm-detail-name"
			}, (0, react.createElement)("code", null, `/${name}`), (0, react.createElement)("span", {
				className: "imqb-cmdperm-detail-desc"
			}, "（命令清单未列出）")), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "ghost",
				size: "sm",
				type: "button",
				disabled,
				onClick: () => removeFromRole(activeRole, [name], `/${name}`)
			}, "移除"))))), ghost === null ? null : (0, react.createElement)("div", {
				className: "imqb-cmdperm-ghost",
				"aria-hidden": "true",
				style: {
					left: ghost.x + "px",
					top: ghost.y + "px"
				}
			}, `拖动 ${ghost.count} 条命令 → 放到下方权限块`));
		}
		//#endregion
		//#region src/client/combobox-logic.ts
		/**
		* 按宿主声明的输入模态判定模型的图片输入能力。
		* `inputModalities` 缺省表示宿主未声明；显式给出但不含 image 表示明确不支持。
		*/
		function visionCapabilityOf(inputModalities) {
			if (inputModalities === void 0) return "unknown";
			return inputModalities.includes("image") ? "image" : "text";
		}
		/**
		* 模型目录 → 下拉候选：值为「提供方/模型」，id 作次展示，按提供方分组、保持目录原序。
		* 对话模型与视觉模型共用这一套，两个选择器的分组与顺序因此始终一致。
		*
		* @param markVisionCapability 在次展示末尾标注图片输入能力（视觉模型用）
		*/
		function buildCatalogOptions(providers, markVisionCapability) {
			return providers.flatMap((provider) => provider.models.map((model) => {
				const ref = `${provider.id}/${model.id}`;
				let hint = ref;
				if (markVisionCapability) {
					const capability = visionCapabilityOf(model.inputModalities);
					if (capability === "image") hint = `${ref} · 支持图片`;
					else if (capability === "text") hint = `${ref} · 不支持图片`;
				}
				return {
					value: ref,
					label: model.name,
					hint,
					group: provider.name
				};
			}));
		}
		/** 对话模型的下拉候选 */
		function chatModelOptions(providers) {
			return buildCatalogOptions(providers, false);
		}
		/**
		* 视觉模型的下拉候选：与对话模型同样的分组与顺序，只在次展示里标注图片输入能力。
		*
		* 明确不支持的只标注、不禁用：宿主模型配置界面不暴露 `input` 字段，经界面添加的视觉模型
		* 可能仍声明为纯文本，插件启动时会把 `input` 补成 `[text, image]`。
		*/
		function visionModelOptions(providers) {
			return buildCatalogOptions(providers, true);
		}
		/** 按输入过滤选项：label / value / hint 大小写不敏感包含匹配 */
		function filterComboboxOptions(options, query) {
			const q = query.trim().toLowerCase();
			if (q === "") return [...options];
			return options.filter((option) => `${option.label} ${option.value} ${option.hint ?? ""}`.toLowerCase().includes(q));
		}
		/** 高亮位移（循环、跳过禁用项）；无可选项返回 -1 */
		function moveHighlight(options, current, delta) {
			const enabled = options.flatMap((option, index) => option.disabled === true ? [] : [index]);
			if (enabled.length === 0) return -1;
			if (current < 0) return delta === 1 ? enabled[0] : enabled[enabled.length - 1];
			const position = enabled.indexOf(current);
			return enabled[position < 0 ? 0 : (position + delta + enabled.length) % enabled.length];
		}
		/**
		* 展开时的可见行。
		*
		* `query === null` 表示本次展开用户尚未输入——显示全部选项（含「继承」空项），
		* 高亮定位当前值；只有主动输入后才按输入过滤。避免"选完值再次展开只剩该项"。
		*/
		function comboboxRows(options, inheritLabel, query) {
			const all = inheritLabel === void 0 ? [...options] : [{
				value: "",
				label: inheritLabel
			}, ...options];
			return query === null ? all : filterComboboxOptions(all, query);
		}
		//#endregion
		//#region src/client/combobox-field.ts
		/**
		* 可输入 + 下拉建议的组合框（设置页的模型 / Agent 预设）。
		*
		* 与纯 select 的区别：宿主目录只是建议（catalog membership is advisory），
		* 任意 id 手输合法，因此输入值不受选项限制，下拉只负责快速选择。
		*
		* 交互：点击或输入展开；↑↓ 移动高亮（跳过禁用项、循环）；Enter / Tab 选中
		* 高亮项；Esc 或点击外部关闭；高亮行自动滚入视区。
		*/
		/** 点击面板外部关闭（与宿主浮层一致的指针语义；不依赖宿主内部 hook 的版本） */
		function useDismissOnOutsidePointer(root, open, setOpen) {
			(0, react.useEffect)(() => {
				if (!open) return;
				const onPointerDown = (event) => {
					if (event.target instanceof Node && root.current?.contains(event.target) !== true) setOpen(false);
				};
				document.addEventListener("pointerdown", onPointerDown);
				return () => document.removeEventListener("pointerdown", onPointerDown);
			}, [
				root,
				open,
				setOpen
			]);
		}
		function ComboboxField({ id, label, value, options, placeholder, inheritLabel, loading = false, disabled = false, help, panelNotice, onChange }) {
			const [open, setOpen] = (0, react.useState)(false);
			const [active, setActive] = (0, react.useState)(-1);
			/** 用户主动移动过高亮：Tab 才在本字段内结算，否则保持原生焦点前进 */
			const [moved, setMoved] = (0, react.useState)(false);
			/** 本次展开的过滤词；null = 尚未输入，显示全部选项（不按已填值过滤） */
			const [query, setQuery] = (0, react.useState)(null);
			const rootRef = (0, react.useRef)(null);
			const listRef = (0, react.useRef)(null);
			useDismissOnOutsidePointer(rootRef, open, setOpen);
			const rows = (0, react.useMemo)(() => comboboxRows(options, inheritLabel, query), [
				inheritLabel,
				options,
				query
			]);
			(0, react.useEffect)(() => {
				if (!open) {
					setActive(-1);
					setMoved(false);
					setQuery(null);
					return;
				}
				const current = rows.findIndex((row) => row.value === value && row.disabled !== true);
				setActive(current >= 0 ? current : moveHighlight(rows, -1, 1));
			}, [
				open,
				rows,
				value
			]);
			(0, react.useEffect)(() => {
				if (!open || active < 0) return;
				listRef.current?.querySelector("[data-active=\"true\"]")?.scrollIntoView({ block: "nearest" });
			}, [open, active]);
			const select = (0, react.useCallback)((row) => {
				if (row.disabled === true) return;
				onChange(row.value);
				setQuery(null);
				setOpen(false);
			}, [onChange]);
			const onKeyDown = (0, react.useCallback)((event) => {
				switch (event.key) {
					case "ArrowDown":
						event.preventDefault();
						setOpen(true);
						setMoved(true);
						setActive((current) => moveHighlight(rows, current, 1));
						return;
					case "ArrowUp":
						event.preventDefault();
						setOpen(true);
						setMoved(true);
						setActive((current) => moveHighlight(rows, current, -1));
						return;
					case "Enter": {
						const row = rows[active];
						if (open && row !== void 0 && row.disabled !== true) {
							event.preventDefault();
							select(row);
							return;
						}
						setOpen(false);
						return;
					}
					case "Tab": {
						const row = rows[active];
						if (open && moved && row !== void 0 && row.disabled !== true) {
							event.preventDefault();
							select(row);
						} else if (open) setOpen(false);
						return;
					}
					case "Escape":
						if (open) {
							event.preventDefault();
							setOpen(false);
						}
						return;
				}
			}, [
				active,
				moved,
				open,
				rows,
				select
			]);
			return (0, react.createElement)("div", { className: "imqb-cfg-field" }, (0, react.createElement)("label", {
				className: "imqb-cfg-label",
				htmlFor: id
			}, label), (0, react.createElement)("div", {
				className: "imqb-combo",
				ref: rootRef
			}, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
				id,
				value,
				placeholder,
				disabled,
				className: "imqb-combo-input",
				autoComplete: "off",
				role: "combobox",
				"aria-expanded": open,
				"aria-controls": `${id}-listbox`,
				"aria-autocomplete": "list",
				"aria-activedescendant": open && active >= 0 ? `${id}-opt-${active}` : void 0,
				onClick: () => setOpen(true),
				onChange: (event) => {
					onChange(event.target.value);
					setQuery(event.target.value);
					setOpen(true);
				},
				onKeyDown
			}), open ? (0, react.createElement)("div", {
				className: "imqb-combo-panel",
				id: `${id}-listbox`,
				role: "listbox",
				ref: listRef
			}, panelNotice === void 0 ? null : (0, react.createElement)("div", {
				className: "imqb-combo-notice",
				role: "status"
			}, panelNotice), loading ? (0, react.createElement)("div", { className: "imqb-combo-empty" }, "加载中…") : rows.length === 0 ? (0, react.createElement)("div", { className: "imqb-combo-empty" }, "无可选项，可直接输入") : rows.map((row, index) => (0, react.createElement)(react.Fragment, { key: row.value === "" ? "\0inherit" : row.value }, row.group !== void 0 && row.group !== "" && row.group !== rows[index - 1]?.group ? (0, react.createElement)("div", {
				className: "imqb-combo-group",
				role: "presentation"
			}, row.group) : null, (0, react.createElement)("div", {
				id: `${id}-opt-${index}`,
				role: "option",
				"aria-selected": index === active,
				"data-active": index === active ? "true" : void 0,
				className: [
					"imqb-combo-option",
					index === active ? "imqb-combo-option--active" : "",
					row.disabled === true ? "imqb-combo-option--disabled" : ""
				].filter(Boolean).join(" "),
				onMouseEnter: () => {
					setMoved(true);
					setActive(index);
				},
				onMouseDown: (event) => event.preventDefault(),
				onClick: () => select(row)
			}, (0, react.createElement)("span", { className: "imqb-combo-option-main" }, (0, react.createElement)("span", { className: "imqb-combo-option-label" }, row.label), row.hint !== void 0 && row.hint !== "" && row.hint !== row.label ? (0, react.createElement)("span", { className: "imqb-combo-option-hint" }, row.hint) : null), row.disabled === true ? (0, react.createElement)("span", { className: "imqb-combo-option-badge" }, row.disabledReason ?? "不可用") : row.value === value ? (0, react.createElement)("span", {
				className: "imqb-combo-option-check",
				"aria-hidden": "true"
			}, "✓") : null)))) : null), help === void 0 ? null : (0, react.createElement)("p", { className: "imqb-cfg-hint" }, help));
		}
		//#endregion
		//#region src/client/path-list-field.ts
		/**
		* 目录清单字段 — 已添加的目录逐条展示，底部单行输入追加。
		*
		* 相比多行文本框：一条目录一行、可单独移除，不必在长文本里定位；
		* 格式错误在输入处就地提示，不用等到保存才被服务端拒绝。
		*
		* 交互：输入后回车或点「添加」追加；输入框内的回车只做追加，不会触发表单保存。
		* 校验规则与服务端一致（见 config-form-state.ts 的 extraRootError）。
		*/
		function PathListField({ id, label, values, placeholder = "", disabled = false, help, broadWarning, onChange }) {
			const [draft, setDraft] = (0, react.useState)("");
			const [error, setError] = (0, react.useState)(null);
			const inputRef = (0, react.useRef)(null);
			const errorId = (0, react.useId)();
			const add = () => {
				const value = draft.trim();
				if (value === "") return;
				const next = addExtraRoot(values, value);
				if (next.error !== null) {
					setError(next.error);
					return;
				}
				onChange(next.roots);
				setDraft("");
				setError(null);
				inputRef.current?.focus();
			};
			const onKeyDown = (event) => {
				if (event.key !== "Enter") return;
				event.preventDefault();
				add();
			};
			const hasBroad = values.some(isBroadRoot);
			return (0, react.createElement)("div", { className: "imqb-cfg-field" }, (0, react.createElement)("label", {
				className: "imqb-cfg-label",
				htmlFor: id
			}, label), values.length === 0 ? null : (0, react.createElement)("ul", {
				className: "imqb-list",
				"aria-label": label
			}, values.map((path) => (0, react.createElement)("li", {
				className: "imqb-listItem",
				key: path
			}, (0, react.createElement)("code", {
				className: "imqb-listItemPath",
				title: path
			}, path), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "ghost",
				size: "sm",
				type: "button",
				disabled,
				className: "imqb-listRemove",
				"aria-label": `移除目录 ${path}`,
				title: "移除",
				onClick: () => {
					onChange(values.filter((entry) => entry !== path));
					setError(null);
				}
			}, "移除")))), (0, react.createElement)("div", { className: "imqb-listAdd" }, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
				ref: inputRef,
				id,
				value: draft,
				placeholder,
				disabled,
				className: "imqb-listInput",
				autoComplete: "off",
				spellCheck: false,
				"aria-invalid": error === null ? void 0 : true,
				"aria-describedby": error === null ? void 0 : errorId,
				onChange: (event) => {
					setDraft(event.target.value);
					if (error !== null) setError(null);
				},
				onKeyDown
			}), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "outline",
				size: "sm",
				type: "button",
				disabled: disabled || draft.trim() === "",
				onClick: add
			}, "添加")), error === null ? null : (0, react.createElement)("p", {
				className: "imqb-listError",
				id: errorId,
				role: "alert"
			}, error), hasBroad && broadWarning !== void 0 ? (0, react.createElement)("p", {
				className: "imqb-cfg-hint imqb-listWarning",
				role: "alert"
			}, broadWarning) : help === void 0 ? null : (0, react.createElement)("p", { className: "imqb-cfg-hint" }, help));
		}
		/**
		* v0.12.0：权限等级名单（QQ OpenID 列表）。
		* 输入后回车或点「添加」追加；每条做轻量校验（非空、不含空白/控制字符、不重复）。
		*/
		function OpenIdListField({ id, label, values, placeholder = "", disabled = false, help, onChange }) {
			const [draft, setDraft] = (0, react.useState)("");
			const [error, setError] = (0, react.useState)(null);
			const inputRef = (0, react.useRef)(null);
			const errorId = (0, react.useId)();
			const add = () => {
				const value = draft.trim();
				if (value === "") return;
				if (/\s/.test(value) || /[\u0000-\u001f\u007f]/.test(value)) {
					setError("OpenID 不能包含空白或控制字符");
					return;
				}
				if (value.length > 128) {
					setError("OpenID 过长（最多 128 个字符）");
					return;
				}
				if (values.includes(value)) {
					setError("该 OpenID 已在名单中");
					return;
				}
				onChange([...values, value]);
				setDraft("");
				setError(null);
				inputRef.current?.focus();
			};
			const onKeyDown = (event) => {
				if (event.key !== "Enter") return;
				event.preventDefault();
				add();
			};
			return (0, react.createElement)("div", { className: "imqb-cfg-field" }, (0, react.createElement)("label", {
				className: "imqb-cfg-label",
				htmlFor: id
			}, label), values.length === 0 ? null : (0, react.createElement)("ul", {
				className: "imqb-list",
				"aria-label": label
			}, values.map((openid) => (0, react.createElement)("li", {
				className: "imqb-listItem",
				key: openid
			}, (0, react.createElement)("code", {
				className: "imqb-listItemPath",
				title: openid
			}, openid), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "ghost",
				size: "sm",
				type: "button",
				disabled,
				className: "imqb-listRemove",
				"aria-label": `移除 ${openid}`,
				title: "移除",
				onClick: () => {
					onChange(values.filter((entry) => entry !== openid));
					setError(null);
				}
			}, "移除")))), (0, react.createElement)("div", { className: "imqb-listAdd" }, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
				ref: inputRef,
				id,
				value: draft,
				placeholder,
				disabled,
				className: "imqb-listInput",
				autoComplete: "off",
				spellCheck: false,
				"aria-invalid": error === null ? void 0 : true,
				"aria-describedby": error === null ? void 0 : errorId,
				onChange: (event) => {
					setDraft(event.target.value);
					if (error !== null) setError(null);
				},
				onKeyDown
			}), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "outline",
				size: "sm",
				type: "button",
				disabled: disabled || draft.trim() === "",
				onClick: add
			}, "添加")), error === null ? null : (0, react.createElement)("p", {
				className: "imqb-listError",
				id: errorId,
				role: "alert"
			}, error), help === void 0 ? null : (0, react.createElement)("p", { className: "imqb-cfg-hint" }, help));
		}
		//#endregion
		//#region src/shared/pairing-protocol.ts
		const PAIR_PURPOSE_LABEL = {
			owner: "斜杠命令白名单",
			"allow-c2c": "私聊白名单",
			"allow-group": "群白名单"
		};
		function formatWhitelistEntry(openid, nickname) {
			const name = nickname.trim();
			if (!name) return openid;
			return openid + ":" + (/[,，;；"\r\n]/.test(name) ? JSON.stringify(name) : name);
		}
		//#endregion
		//#region src/client/whitelist-export.ts
		function whitelistEntries(members) {
			const entries = /* @__PURE__ */ new Map();
			for (const { openid, nickname } of members) {
				if (entries.has(openid)) continue;
				entries.set(openid, formatWhitelistEntry(openid, nickname));
			}
			return [...entries.values()].join("\n");
		}
		/** Quote CSV fields and neutralize spreadsheet formulas in editable display names. */
		function whitelistCsv(members, purpose) {
			const field = (value) => {
				return `"${(/^[\s]*[=+@-]|^[\t\r\n]/.test(value) ? `'${value}` : value).replace(/"/g, "\"\"")}"`;
			};
			return "﻿" + [[
				"昵称",
				"OpenID",
				"名单类型"
			], ...members.map((member) => [
				member.nickname,
				member.openid,
				PAIR_PURPOSE_LABEL[purpose]
			])].map((row) => row.map(field).join(",")).join("\r\n") + "\r\n";
		}
		function downloadWhitelist(members, purpose) {
			const url = URL.createObjectURL(new Blob([whitelistCsv(members, purpose)], { type: "text/csv;charset=utf-8" }));
			const anchor = document.createElement("a");
			anchor.href = url;
			anchor.download = `qq-${purpose}-whitelist.csv`;
			document.body.appendChild(anchor);
			anchor.click();
			anchor.remove();
			setTimeout(() => URL.revokeObjectURL(url), 1e3);
		}
		//#endregion
		//#region src/client/pairing-results.ts
		/** Keep the window's order and avoid counting repeated claims as new additions. */
		function mergePairResults(previous, incoming) {
			const results = new Map(previous.map((result) => [result.openid, result]));
			for (const result of incoming) {
				const key = result.openid;
				const prior = results.get(key);
				results.set(key, {
					...result,
					state: prior?.state === "added" && result.state === "existing" ? "added" : result.state
				});
			}
			return [...results.values()];
		}
		//#endregion
		//#region src/client/qq-pairing.ts
		/**
		* 配对码认领 UI —— 有效期内连续添加，在窗口内展示本次结果。
		*
		* 流程：Web 生成码 → 用户在 QQ 直接发送该码 → 机器人识别并写名单。
		* 本组件只负责 Web 端的码展示与已认领列表；真正的 openid 绑定在服务端完成。
		*/
		/** 配对状态轮询间隔：进行中的配对码需要实时反映「已认领」。 */
		const POLL_MS = 2e3;
		function usePairStatus(active, live, appId) {
			const [status, setStatus] = (0, react.useState)(null);
			const [error, setError] = (0, react.useState)(null);
			const [tick, setTick] = (0, react.useState)(0);
			const reload = (0, react.useCallback)(() => setTick((n) => n + 1), []);
			(0, react.useEffect)(() => {
				if (!active) return;
				let stopped = false;
				const load = () => {
					rpcCall(ACCOUNT_RPC_ENDPOINT, ACCOUNT_METHODS.pairStatus, appId ? { appId } : {}).then((s) => {
						if (!stopped) {
							setStatus(s);
							setError(null);
						}
					}).catch((c) => {
						if (stopped) return;
						const msg = c instanceof Error ? c.message : "";
						setError(msg || "读取认领状态失败");
					});
				};
				load();
				if (!live) return () => {
					stopped = true;
				};
				const timer = setInterval(() => {
					if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
					load();
				}, POLL_MS);
				return () => {
					stopped = true;
					clearInterval(timer);
				};
			}, [
				active,
				live,
				tick,
				appId
			]);
			return {
				status,
				error,
				reload
			};
		}
		/** 单个用途的认领面板：生成码 / 展示进行中的码 / 已认领成员列表（可撤销）。 */
		function PairClaimPanel({ purpose, title, description, hint, enabled = true, onChange, appId }) {
			usePairingStyles();
			const [code, setCode] = (0, react.useState)(null);
			const [addOpen, setAddOpen] = (0, react.useState)(false);
			const { status, error, reload } = usePairStatus(enabled, addOpen && code !== null, appId);
			const members = status === null ? [] : purpose === "owner" ? status.owners : purpose === "allow-group" ? status.allowGroup : status.allowC2c;
			const [busy, setBusy] = (0, react.useState)(false);
			const [msg, setMsg] = (0, react.useState)(null);
			const [manualOpenid, setManualOpenid] = (0, react.useState)("");
			const [manualOpen, setManualOpen] = (0, react.useState)(false);
			const [results, setResults] = (0, react.useState)([]);
			const [windowCodes, setWindowCodes] = (0, react.useState)([]);
			const [codeEnded, setCodeEnded] = (0, react.useState)(false);
			const [editing, setEditing] = (0, react.useState)(null);
			const [copied, setCopied] = (0, react.useState)(false);
			const copyPairCode = (0, react.useCallback)(async (value) => {
				try {
					await (globalThis.navigator?.clipboard?.writeText?.(value) ?? Promise.reject(/* @__PURE__ */ new Error("no clipboard")));
					setCopied(true);
					setTimeout(() => setCopied(false), 1500);
				} catch {}
			}, []);
			const copyOpenIds = async (value, message = "OpenID 已复制。") => {
				try {
					if (!globalThis.navigator?.clipboard?.writeText) throw new Error("剪贴板不可用，请选择 OpenID 手动复制。");
					await globalThis.navigator.clipboard.writeText(value);
					setMsg(message);
				} catch (error) {
					setMsg(error instanceof Error ? error.message : "复制失败，请选择 OpenID 手动复制。");
				}
			};
			const codeSeen = (0, react.useRef)(false);
			(0, react.useEffect)(() => {
				if (code === null || status === null) {
					codeSeen.current = false;
					return;
				}
				const incoming = status.challenges.filter((challenge) => windowCodes.includes(challenge.code)).flatMap((challenge) => challenge.claims);
				if (incoming.length) setResults((previous) => mergePairResults(previous, incoming));
				if (status.challenges.some((c) => c.code === code.code)) {
					codeSeen.current = true;
					return;
				}
				if (codeSeen.current) {
					codeSeen.current = false;
					const expired = Date.now() > code.expiresAt;
					setCodeEnded(true);
					if (expired) setMsg("配对码已过期，请重新生成");
					else {
						setMsg("配对码已结束，请核对名单；未加入时请重新生成。");
						onChange?.();
					}
				}
			}, [
				status,
				code,
				windowCodes,
				onChange
			]);
			if (!enabled) return (0, react.createElement)("div", { className: "imqb-pair" }, (0, react.createElement)("div", { className: "imqb-pairHeader" }, (0, react.createElement)("div", { className: "imqb-pairTitle" }, (0, react.createElement)("strong", null, title))), (0, react.createElement)("p", { className: "imqb-pairHint" }, "先完成 QQ 机器人绑定，才能配置认领。"));
			const issue = () => {
				if (busy) return;
				setBusy(true);
				setMsg(null);
					rpcCall(ACCOUNT_RPC_ENDPOINT, ACCOUNT_METHODS.pairIssue, {
						purpose,
						previousCode: code?.code,
						...(appId ? { appId } : {})
					}).then((r) => {
					setResults((previous) => mergePairResults(previous, r.previousClaims));
					setCode({
						code: r.code,
						expiresAt: r.expiresAt
					});
					setCodeEnded(false);
					codeSeen.current = false;
					setWindowCodes((previous) => [...previous, r.code]);
					reload();
				}).catch((c) => setMsg(c instanceof Error ? c.message : "生成配对码失败")).finally(() => setBusy(false));
			};
			const revoke = (openid) => {
				if (busy) return;
				setBusy(true);
				setMsg(null);
				rpcCall(ACCOUNT_RPC_ENDPOINT, ACCOUNT_METHODS.pairRevoke, {
					purpose,
					openid,
					...(appId ? { appId } : {})
				}).then(() => {
					reload();
					onChange?.();
				}).catch((c) => setMsg(c instanceof Error ? c.message : "移除失败")).finally(() => setBusy(false));
			};
			const saveRename = (openid, nickname) => {
				if (busy) return;
				setBusy(true);
				setMsg(null);
				rpcCall(ACCOUNT_RPC_ENDPOINT, ACCOUNT_METHODS.pairRename, {
					openid,
					nickname,
					...(appId ? { appId } : {})
				}).then(() => {
					setEditing(null);
					reload();
					onChange?.();
				}).catch((c) => setMsg(c instanceof Error ? c.message : "修改失败")).finally(() => setBusy(false));
			};
			const addManual = () => {
				if (busy || !manualOpenid.trim()) return;
				setBusy(true);
				setMsg(null);
				rpcCall(ACCOUNT_RPC_ENDPOINT, ACCOUNT_METHODS.pairManual, {
					purpose,
					openid: manualOpenid,
					...(appId ? { appId } : {})
				}).then((r) => {
					setManualOpenid(r.errors.map((error) => error.input).join("\n"));
					setResults((previous) => mergePairResults(previous, r.results));
					setMsg(r.errors.length ? r.errors.map((error) => `${error.input}：${error.message}`).join("\n") : null);
					reload();
					onChange?.();
				}).catch((c) => setMsg(c instanceof Error ? c.message : "添加失败")).finally(() => setBusy(false));
			};
			const secs = code ? Math.max(0, Math.round((code.expiresAt - Date.now()) / 1e3)) : 0;
			const openAdd = () => {
				setAddOpen(true);
				setMsg(null);
				setResults([]);
				setWindowCodes([]);
				setManualOpenid("");
				setManualOpen(false);
				issue();
			};
			const finish = () => {
				if (busy) return;
				if (code === null) {
					setAddOpen(false);
					return;
				}
				setBusy(true);
				setMsg(null);
				rpcCall(ACCOUNT_RPC_ENDPOINT, ACCOUNT_METHODS.pairEnd, {
					purpose,
					code: code.code,
					...(appId ? { appId } : {})
				}).then(() => {
					setAddOpen(false);
					setCode(null);
					codeSeen.current = false;
					reload();
					onChange?.();
				}).catch((error) => setMsg(error instanceof Error ? error.message : "结束配对失败，请重试")).finally(() => setBusy(false));
			};
			return (0, react.createElement)("div", { className: "imqb-pair" }, (0, react.createElement)("div", { className: "imqb-pairHeader" }, (0, react.createElement)("div", { className: "imqb-pairTitle" }, (0, react.createElement)("strong", null, title), status ? (0, react.createElement)("span", { className: "imqb-pairCount" }, `(${members.length})`) : null), (0, react.createElement)("div", { className: "imqb-pairToolbar" }, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "outline",
				size: "sm",
				icon: (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.IconPlusOutlineRegular, { size: 14 }),
				disabled: busy,
				onClick: openAdd
			}, "添加"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "outline",
				size: "sm",
				icon: (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.IconCopyOutlineRegular, { size: 14 }),
				"aria-label": `复制${title}全部 OpenID 和昵称`,
				title: "每行一个 OpenID:昵称，可直接粘贴到批量添加",
				disabled: members.length === 0 || status === null || error !== null,
				onClick: () => {
					copyOpenIds(whitelistEntries(members), "名单已复制（OpenID:昵称，每行一个）。");
				}
			}, "复制全部"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "outline",
				size: "sm",
				icon: (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.IconDownloadOutlineRegular, { size: 14 }),
				disabled: members.length === 0 || status === null || error !== null,
				onClick: () => {
					try {
						downloadWhitelist(members, purpose);
					} catch (error) {
						setMsg(error instanceof Error ? error.message : "导出失败");
					}
				}
			}, "导出 CSV"))), description ? (0, react.createElement)("p", { className: "imqb-pairHint" }, description) : null, hint ? (0, react.createElement)("p", { className: "imqb-pairHint" }, hint) : null, msg ? (0, react.createElement)("p", {
				className: "imqb-pairHint",
				role: "status"
			}, msg) : null, error ? (0, react.createElement)("p", {
				className: "imqb-pairError",
				role: "alert"
			}, error) : null, members.length === 0 ? (0, react.createElement)("p", { className: "imqb-pairHint" }, "尚未添加任何成员。") : (0, react.createElement)("ul", { className: "imqb-pairMembers" }, ...members.map((m) => {
				const isEditing = editing?.openid === m.openid;
				return (0, react.createElement)("li", {
					className: "imqb-pairMember",
					key: `${m.openid}:${m.scene}`
				}, (0, react.createElement)("div", { className: "imqb-pairMemberMain" }, (0, react.createElement)("span", { className: "imqb-pairMemberName" }, m.nickname || "（未命名）"), purpose === "owner" ? (0, react.createElement)("span", { className: "imqb-pairMemberMeta" }, m.scene === "group" ? `群成员${m.sceneName ? ` · ${m.sceneName}` : ""}` : "私聊用户") : null, (0, react.createElement)("div", { className: "imqb-pairIdentity" }, (0, react.createElement)("code", { className: "imqb-pairMemberOpenId" }, m.openid), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "ghost",
					size: "sm",
					className: "imqb-pairCopy",
					disabled: busy,
					"aria-label": `复制 ${m.nickname || m.openid} 的 OpenID`,
					title: "复制 OpenID",
					onClick: () => {
						copyOpenIds(m.openid);
					}
				}, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.IconCopyOutlineRegular, { size: 14 })))), isEditing ? (0, react.createElement)("div", { className: "imqb-pairMemberEdit" }, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
					value: editing.nickname,
					disabled: busy,
					placeholder: "昵称",
					"aria-label": "修改昵称",
					onChange: (e) => setEditing({
						openid: m.openid,
						nickname: e.currentTarget.value
					})
				}), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "primary",
					size: "sm",
					disabled: busy,
					onClick: () => saveRename(m.openid, editing.nickname)
				}, "保存"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "ghost",
					size: "sm",
					disabled: busy,
					onClick: () => setEditing(null)
				}, "取消")) : (0, react.createElement)("div", { className: "imqb-pairMemberActions" }, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "outline",
					size: "sm",
					disabled: busy,
					onClick: () => setEditing({
						openid: m.openid,
						nickname: m.nickname
					})
				}, "改名"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "ghost",
					size: "sm",
					disabled: busy,
					onClick: () => revoke(m.openid)
				}, "移除")));
			})), addOpen ? (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
				open: true,
				title: `添加${title}`,
				closeLabel: "关闭并停止配对",
				onClose: finish,
				className: "imqb-pairModal",
				footer: (0, react.createElement)("div", { className: "imqb-pairFooter" }, (0, react.createElement)("span", { className: "imqb-pairHint" }, "完成后配对码失效，已添加的成员保留。"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "primary",
					size: "sm",
					disabled: busy,
					onClick: finish
				}, "完成")),
				children: (0, react.createElement)("div", { className: "imqb-pairDialog" }, (0, react.createElement)("p", { className: "imqb-pairHint" }, purpose === "allow-group" ? "在需要添加的群里 @机器人后发送此码，有效期内可连续添加多个群。" : "让需要添加的用户在私聊里发送此码，有效期内可连续添加多人。"), code ? (0, react.createElement)("div", { className: "imqb-pairCodeCard" }, (0, react.createElement)("div", { className: "imqb-pairCodeMain" }, (0, react.createElement)("code", { className: "imqb-pairCodeValue" }, code.code), (0, react.createElement)("span", { className: "imqb-pairCodeMeta" }, codeEnded || secs === 0 ? "已结束，请重新生成" : `剩余 ${Math.floor(secs / 60).toString().padStart(2, "0")}:${(secs % 60).toString().padStart(2, "0")}`)), (0, react.createElement)("div", { className: "imqb-pairCodeActions" }, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "outline",
					size: "sm",
					disabled: busy || codeEnded || secs === 0,
					onClick: () => {
						copyPairCode(code.code);
					}
				}, copied ? "已复制" : "复制配对码"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "primary",
					size: "sm",
					disabled: busy,
					onClick: issue
				}, busy ? "生成中…" : "重新生成"))) : (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "outline",
					size: "sm",
					disabled: busy,
					onClick: issue
				}, busy ? "生成中…" : "生成配对码"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.DisclosureRow, {
					title: `通过 OpenID 批量添加（非${purpose === "allow-group" ? "群号" : " QQ 号"}）`,
					icon: (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.IconChevronDownOutlineRegular),
					open: manualOpen,
					expandable: true,
					expandOnRowClick: true,
					previewChevron: false,
					onToggle: () => setManualOpen((value) => !value)
				}, (0, react.createElement)("div", { className: "imqb-pairManual" }, (0, react.createElement)("p", { className: "imqb-pairHint" }, "用户 OpenID 不是 QQ 号，群 OpenID 也不是群号，不能直接填写 QQ 号或群号。请使用当前机器人对应的 OpenID；没有 OpenID 时，请使用上方配对码添加。"), (0, react.createElement)("p", { className: "imqb-pairHint" }, "每行一个 OpenID 或 OpenID:昵称。简单条目也可用逗号分隔；昵称含逗号时用双引号包住。"), (0, react.createElement)("pre", { className: "imqb-pairExample" }, "ABCD1234EFGH:小明\nWXYZ5678:Alice Zhang"), (0, react.createElement)("textarea", {
					className: "imqb-pairTextarea",
					rows: 4,
					value: manualOpenid,
					disabled: busy,
					"aria-label": `${title} openID 列表`,
					placeholder: "OpenID 或 OpenID:昵称，每行一个；不能填写 QQ 号或群号",
					onChange: (e) => setManualOpenid(e.currentTarget.value)
				}), (0, react.createElement)("div", { className: "imqb-pairToolbar" }, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "outline",
					size: "sm",
					disabled: busy || manualOpenid.trim() === "",
					onClick: () => {
						addManual();
					}
				}, "添加"), (0, react.createElement)("span", { className: "imqb-pairHint" }, "添加后可继续填写，配对码保持有效。")))), (0, react.createElement)("section", {
					className: "imqb-pairResults",
					"aria-label": "本次添加结果"
				}, (0, react.createElement)("h4", { className: "imqb-pairSectionTitle" }, `本次添加结果（${results.filter((result) => result.state === "added").length} 项新增）`), results.length === 0 ? (0, react.createElement)("p", { className: "imqb-pairHint" }, "等待认领，成功结果会显示在这里。") : null, (0, react.createElement)("ul", {
					className: "imqb-pairResultList",
					"aria-live": "polite"
				}, ...results.map((result) => (0, react.createElement)("li", {
					className: "imqb-pairResult",
					key: `${result.scene}:${result.openid}`
				}, (0, react.createElement)("div", { className: "imqb-pairResultTitle" }, (0, react.createElement)("span", { className: "imqb-pairMemberName" }, result.nickname || (result.scene === "group" ? "未命名群聊" : "未命名用户")), (0, react.createElement)("span", { className: "imqb-pairResultState" }, result.state !== "revoked" ? (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.IconCheckOutlineRegular, { size: 14 }) : null, result.state === "added" ? "已添加" : result.state === "existing" ? "已在名单中" : "已移除")), (0, react.createElement)("div", { className: "imqb-pairIdentity" }, (0, react.createElement)("code", { className: "imqb-pairMemberOpenId" }, result.openid), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "ghost",
					size: "sm",
					className: "imqb-pairCopy",
					"aria-label": `复制 ${result.nickname || result.openid} 的 OpenID`,
					onClick: () => {
						copyOpenIds(result.openid);
					}
				}, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.IconCopyOutlineRegular, { size: 14 }))))))), msg ? (0, react.createElement)("p", {
					className: "imqb-pairHint",
					role: "status"
				}, msg) : null, error ? (0, react.createElement)("p", {
					className: "imqb-pairError",
					role: "alert"
				}, error) : null)
			}) : null);
		}
		//#endregion
		//#region src/client/config-panel.ts
		/**
		* QQ 机器人配置面板 — 必要配置的 UI 编辑
		*
		* 使用宿主公共 Switch、SegmentedControl、Button 与目录菜单；多行草稿保留普通 textarea。
		*
		* 数据流：GET /qqbot/im-qqbot/config 回显当前生效配置（appSecret
		* 已由宿主剔除）→ 表单编辑 → dirty diff → POST 仅提交变更键 →
		* 宿主白名单 + Schema 校验 → 最小写入 profile patch → HMR 重载生效。
		*
		* 保留上游的回复、模型与提示词设置，并管理账号访问范围。
		*/
		/** v0.46.0：顶部栏目切换后只显示当前栏目；标题作为栏目卡片的大标题，不再折叠。 */
		// ===== v0.54.0：模组与工坊（声明式模组生态 + 离线工坊 + 同源规范） =====
		const MODS_RPC_ENDPOINT = "dsh-qqbot/mods";
		const MODS_ICON_SLOT_META = {
			"bot-avatar": { label: "机器人头像", width: 128, height: 128 },
			"sidebar-logo": { label: "品牌图标", width: 64, height: 64 },
			"nav-access": { label: "栏目图标 · 接入与绑定", width: 48, height: 48 },
			"nav-model": { label: "栏目图标 · 模型与提示词", width: 48, height: 48 },
			"nav-mods": { label: "栏目图标 · 模组与工坊", width: 48, height: 48 },
			"nav-backup": { label: "栏目图标 · 备份和恢复", width: 48, height: 48 },
			"emoji-badge": { label: "表情徽章图标", width: 128, height: 128 }
		};
		const MODS_PERM_LABELS = {
			"icons.override": "覆盖界面图标",
			"tabs.add": "新增设置页选项卡",
			"theme.extend": "扩展主题色系",
			"settings.own": "读写模组独立配置",
			"assets.read": "预览与导出模组静态资源",
			"storage.own": "使用模组独立存储空间"
		};
		const MODS_SPEC_DOC_LIST = [
			{ name: "README.md", label: "README · 快速开始与开源范围" },
			{ name: "MOD_SPEC.md", label: "MOD_SPEC · 模组格式与字段规范" },
			{ name: "mod.schema.json", label: "mod.schema.json · JSON Schema" },
			{ name: "ICON_SPEC.md", label: "ICON_SPEC · 图标命名/尺寸/覆盖规范" },
			{ name: "TABS_SPEC.md", label: "TABS_SPEC · 新增选项卡声明规范" },
			{ name: "PERMISSIONS.md", label: "PERMISSIONS · 权限含义与风险" },
			{ name: "CONTRIBUTING.md", label: "CONTRIBUTING · 二次开发与贡献指南" },
			{ name: "LICENSE", label: "LICENSE · MIT 许可证（同主项目）" }
		];

		const modsUiShared = {
			snapshot: {
				mods: [],
				effective: { icons: {}, tabs: [], themes: [], activeTheme: null, iconConflicts: [] },
				bundledExamples: [],
				specDocs: [],
				loaded: false,
				error: ""
			},
			listeners: new Set(),
			inflight: null
		};
		function modsSharedNotify() {
			for (const fn of Array.from(modsUiShared.listeners)) {
				try { fn(); } catch { /* ignore */ }
			}
		}
		function publishModsSnapshot(listRes) {
			if (!listRes || !Array.isArray(listRes.mods) || !listRes.effective) return;
			// mods.setActiveTheme 只返回 { mods, effective }，这里保留已有 bundledExamples / specDocs，避免被清空
			modsUiShared.snapshot = {
				...modsUiShared.snapshot,
				mods: listRes.mods,
				effective: listRes.effective,
				bundledExamples: Array.isArray(listRes.bundledExamples) ? listRes.bundledExamples : modsUiShared.snapshot.bundledExamples,
				specDocs: Array.isArray(listRes.specDocs) ? listRes.specDocs : modsUiShared.snapshot.specDocs,
				loaded: true,
				error: ""
			};
			modsSharedNotify();
		}
		async function modsCall(method, payload = {}, timeoutMs = 30000) {
			const res = await rpcCall(MODS_RPC_ENDPOINT, method, payload, timeoutMs);
			if (res && res.mods && res.effective) publishModsSnapshot(res);
			return res;
		}
		function refreshModsShared() {
			if (modsUiShared.inflight) return modsUiShared.inflight;
			modsUiShared.inflight = modsCall("mods.list", {}, 20000)
				.then((r) => { publishModsSnapshot(r); return r; })
				.catch((err) => {
					modsUiShared.snapshot = { ...modsUiShared.snapshot, error: err?.message || String(err), loaded: true };
					modsSharedNotify();
				})
				.finally(() => { modsUiShared.inflight = null; });
			return modsUiShared.inflight;
		}
		function useModContributions() {
			const [snap, setSnap] = (0, react.useState)(modsUiShared.snapshot);
			(0, react.useEffect)(() => {
				const listener = () => setSnap(modsUiShared.snapshot);
				modsUiShared.listeners.add(listener);
				if (!modsUiShared.snapshot.loaded) refreshModsShared();
				return () => { modsUiShared.listeners.delete(listener); };
			}, []);
			return snap;
		}

		function modsReadFileBase64(file) {
			return new Promise((resolveP, rejectP) => {
				const reader = new FileReader();
				reader.onload = () => {
					const s = String(reader.result || "");
					const idx = s.indexOf(",");
					resolveP(idx >= 0 ? s.slice(idx + 1) : s);
				};
				reader.onerror = () => rejectP(new Error("读取本地文件失败"));
				reader.readAsDataURL(file);
			});
		}
		function modsTriggerDownloadBlob(filename, blob) {
			const url = URL.createObjectURL(blob);
			const a = document.createElement("a");
			a.href = url;
			a.download = filename;
			a.style.display = "none";
			document.body.appendChild(a);
			try { a.click(); } finally {
				setTimeout(() => {
					try { a.remove(); } catch { /* ignore */ }
					try { URL.revokeObjectURL(url); } catch { /* ignore */ }
				}, 1500);
			}
		}
		function modsDownloadBase64(filename, dataBase64) {
			const bin = atob(dataBase64);
			const arr = new Uint8Array(bin.length);
			for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
			modsTriggerDownloadBlob(filename, new Blob([arr], { type: "application/zip" }));
		}
		function modsDownloadText(filename, text) {
			modsTriggerDownloadBlob(filename, new Blob([text], { type: "text/markdown;charset=utf-8" }));
		}
		async function modsCopyText(text) {
			try {
				if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
					await navigator.clipboard.writeText(text);
					return true;
				}
			} catch { /* 回退 execCommand */ }
			try {
				const ta = document.createElement("textarea");
				ta.value = text;
				ta.setAttribute("readonly", "");
				ta.style.position = "fixed";
				ta.style.left = "-9999px";
				ta.style.top = "0";
				document.body.appendChild(ta);
				ta.focus();
				ta.select();
				const okC = document.execCommand("copy");
				ta.remove();
				return okC !== false;
			} catch {
				return false;
			}
		}
		function modFormatTime(iso) {
			try { const d = new Date(iso); return d.toLocaleString("zh-CN", { hour12: false }); } catch { return String(iso || ""); }
		}
		function renderModInline(text) {
			const parts = String(text ?? "").split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
			return parts.map((seg, i) => {
				if (seg.startsWith("**") && seg.endsWith("**") && seg.length > 4) return (0, react.createElement)("strong", { key: i }, seg.slice(2, -2));
				if (seg.startsWith("`") && seg.endsWith("`") && seg.length > 2) return (0, react.createElement)("code", { key: i, className: "imqb-modInlineCode" }, seg.slice(1, -1));
				return seg;
			});
		}
		function renderModMarkdownSafe(text) {
			const lines = String(text || "").split(/\r?\n/);
			return lines.map((ln, i) => {
				if (/^##\s+/.test(ln)) return (0, react.createElement)("h4", { key: i, className: "imqb-modMdH" }, renderModInline(ln.replace(/^##\s+/, "")));
				if (/^###\s+/.test(ln)) return (0, react.createElement)("h5", { key: i, className: "imqb-modMdH" }, renderModInline(ln.replace(/^###\s+/, "")));
				if (/^\s*[-*]\s+/.test(ln)) return (0, react.createElement)("div", { key: i, className: "imqb-modMdLi" }, "• ", renderModInline(ln.replace(/^\s*[-*]\s+/, "")));
				if (!ln.trim()) return (0, react.createElement)("div", { key: i, style: { height: "6px" } });
				return (0, react.createElement)("p", { key: i, className: "imqb-modMdP" }, renderModInline(ln));
			});
		}

		const MODS_UI_CSS = `
.imqb-mods { display: flex; flex-direction: column; gap: 14px; width: 100%; box-sizing: border-box; min-width: 0; }
.imqb-mods *, .imqb-modDialogBox * { box-sizing: border-box; }
.imqb-modsTopBar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; border: 1px solid #E6EEF7; border-radius: 20px; background: #FFFFFF; }
.imqb-modsSubTabs { display: inline-flex; gap: 4px; padding: 4px; background: #F3F7FC; border-radius: 14px; border: 1px solid #E6EEF7; }
.imqb-modsSubBtn { appearance: none; border: 1px solid transparent; background: transparent !important; background-image: none !important; color: #40516B; font: inherit; font-size: 13px; font-weight: 600; padding: 7px 14px; border-radius: 11px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; transition: all .2s ease; }
.imqb-modsSubBtn.is-active { background: #E8F0FE !important; color: #0B57D0 !important; border-color: #C7DCFB; box-shadow: 0 2px 8px -4px rgba(11,87,208,.25); }
.imqb-modsCountPill { font-size: 11px; padding: 1px 7px; border-radius: 999px; background: #fff; border: 1px solid currentColor; opacity: .85; }
.imqb-modsActions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.imqb-mods .imqb-dep-btn, .imqb-modDialogBox .imqb-dep-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; border-radius: 999px; background: #FFFFFF !important; background-image: none !important; border: 1px solid #D6E2EE !important; color: #0B57D0 !important; padding: 7px 14px; font-size: 12.5px; font-weight: 600; line-height: 1.2; box-shadow: none; text-decoration: none; cursor: pointer; }
.imqb-mods .imqb-dep-btn.imqb-dep-btn--primary, .imqb-modDialogBox .imqb-dep-btn.imqb-dep-btn--primary { background: #0B57D0 !important; background-image: none !important; border: 1px solid #0B57D0 !important; color: #FFFFFF !important; }
.imqb-mods .imqb-dep-btn.imqb-dep-btn--primary:hover:not(:disabled), .imqb-modDialogBox .imqb-dep-btn.imqb-dep-btn--primary:hover:not(:disabled) { background: #0A4CB8 !important; border-color: #0A4CB8 !important; color: #FFFFFF !important; }
.imqb-mods .imqb-dep-btn.imqb-dep-btn--green, .imqb-modDialogBox .imqb-dep-btn.imqb-dep-btn--green { background: #0F766E !important; border-color: #0F766E !important; color: #FFFFFF !important; }
.imqb-mods .imqb-dep-btn.is-danger, .imqb-modDialogBox .imqb-dep-btn.is-danger { color: #B42318 !important; border-color: #F1C2BE !important; background: #FFF8F7 !important; }
.imqb-mods .imqb-dep-btn:disabled { opacity: .5; cursor: not-allowed; }
.imqb-modSectionCard { border: 1px solid #E6EEF7; border-radius: 22px; background: #FFFFFF; padding: 16px 18px; box-shadow: 0 8px 28px -24px rgba(13,55,95,.2); min-width: 0; transition: box-shadow .22s ease, border-color .22s ease; }
.imqb-pluginPage[data-ui-theme="glow"] .imqb-modSectionCard { background: rgba(255,255,255,0.92); backdrop-filter: blur(10px); }
.imqb-modSectionCard:hover { border-color: #D5E4F6; }
.imqb-modCard { position: relative; display: flex; flex-direction: column; gap: 10px; padding: 16px; border: 1px solid #E6EEF7; border-radius: 22px; background: rgba(255,255,255,0.92); box-shadow: 0 6px 22px -20px rgba(13,55,95,.2); transition: transform .2s ease, box-shadow .24s ease, border-color .22s ease; min-width: 0; }
.imqb-modCard:hover { border-color: #BBD4F5; transform: translateY(-2px); box-shadow: var(--imqb-hover-halo, 0 0 14px rgba(11,87,208,.16)) !important; }
.imqb-modCard.is-enabled { border-color: #B9D3F7; }
.imqb-modCardHead { display: flex; align-items: flex-start; gap: 12px; min-width: 0; }
.imqb-modAvatarBox { flex: 0 0 auto; width: 54px; height: 54px; border-radius: 16px; background: #F2F6FC; border: 1px solid #E2ECF8; display: flex; align-items: center; justify-content: center; overflow: hidden; font-size: 22px; font-weight: 700; color: #0B57D0; }
.imqb-modAvatarBox img { width: 100%; height: 100%; object-fit: contain; display: block; }
.imqb-modCardTitle { font-size: 16px; font-weight: 700; color: #16253D; line-height: 1.3; overflow-wrap: anywhere; }
.imqb-modVerTag { font-size: 11px; font-weight: 600; color: #4E6484; background: #F1F5FA; padding: 2px 7px; border-radius: 999px; margin-left: 6px; vertical-align: middle; }
.imqb-modAuthor { font-size: 12px; color: #6B7E99; margin-top: 3px; overflow-wrap: anywhere; }
.imqb-modStatusPill { font-size: 11px; font-weight: 600; padding: 2px 9px; border-radius: 999px; white-space: nowrap; }
.imqb-modStatusPill.on { background: #E6F6F0; color: #0F766E; border: 1px solid #BFE8D8; }
.imqb-modStatusPill.off { background: #F1F4F8; color: #66788F; border: 1px solid #E1E7F0; }
.imqb-modDesc { font-size: 12.5px; line-height: 1.6; color: #4C5F79; overflow-wrap: anywhere; }
.imqb-modChipRow { display: flex; flex-wrap: wrap; gap: 6px; }
.imqb-modChip { font-size: 11px; color: #3B5478; background: #F4F8FD; border: 1px solid #E3EDFA; padding: 2px 8px; border-radius: 8px; }
.imqb-modChip.warn { color: #B45309; background: #FFFBEB; border-color: #FDE68A; }
.imqb-modChip.err { color: #B42318; background: #FEF3F2; border-color: #FECDCA; }
.imqb-modChip.ok { color: #0F766E; background: #F0FDF9; border-color: #CCFBF1; }
.imqb-modCardFoot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding-top: 8px; border-top: 1px solid #F0F4FA; }
.imqb-modCardBtns { display: flex; flex-wrap: wrap; gap: 6px; }
.imqb-modCardBtns .imqb-dep-btn { padding: 5px 11px; font-size: 12px; }
.imqb-modSwitchWrap { display: inline-flex; align-items: center; gap: 8px; font-size: 12.5px; color: #3B4E69; font-weight: 600; }
.imqb-modSwitch { appearance: none; width: 40px; height: 22px; border-radius: 999px; border: 1px solid #CFD9E6 !important; background: #E6ECF3 !important; background-image: none !important; position: relative; cursor: pointer; padding: 0; transition: background-color .2s ease, border-color .2s ease; flex: 0 0 auto; }
.imqb-modSwitch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: #FFFFFF; box-shadow: 0 1px 3px rgba(0,0,0,.18); transition: transform .2s cubic-bezier(.2,1,.3,1); }
.imqb-modSwitch[aria-checked="true"] { background: #0F766E !important; border-color: #0F766E !important; }
.imqb-modSwitch[aria-checked="true"]::after { transform: translateX(18px); }
.imqb-modGrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 285px), 1fr)); gap: 14px; }
.imqb-modNotice { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 11px 14px; border-radius: 16px; font-size: 12.5px; line-height: 1.6; border: 1px solid; overflow-wrap: anywhere; }
.imqb-modNotice.info { background: #F2F7FF; border-color: #D2E4FD; color: #1E4E8C; }
.imqb-modNotice.ok { background: #F0FDF7; border-color: #B7EBD2; color: #0B5E49; }
.imqb-modNotice.warn { background: #FFFBEB; border-color: #FCD34D; color: #92400E; }
.imqb-modNotice.err { background: #FEF3F2; border-color: #FDA29B; color: #B42318; }
.imqb-modGuide { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 14px; border-radius: 18px; border: 1px dashed #CFE0F5; background: #F8FBFF; }
.imqb-modGuideText { font-size: 12.5px; color: #415A7A; line-height: 1.7; }
.imqb-modEmpty { text-align: center; padding: 34px 18px; border: 1px dashed #CBDDF3; border-radius: 22px; background: #FAFCFF; color: #546B89; }
.imqb-modEmptyTitle { font-size: 16px; font-weight: 700; color: #233B5C; margin-bottom: 6px; }
.imqb-modSubHeading { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; font-size: 14.5px; font-weight: 700; color: #1B2E48; }
.imqb-modSmallHint { font-size: 12px; color: #6A7F9B; line-height: 1.6; overflow-wrap: anywhere; }
.imqb-modMono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; overflow-wrap: anywhere; word-break: break-all; }
.imqb-modTabsBar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 8px 12px; margin: 10px 0 12px; border: 1px solid #E6EEF7; border-radius: 16px; background: #FAFCFF; }
.imqb-modTabsLabel { font-size: 12px; color: #637998; font-weight: 600; margin-right: 4px; }
.imqb-modTabBtn { font-size: 12.5px; padding: 6px 14px; border-radius: 999px; }
.imqb-modThemeTitleRow { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.imqb-modTitleBadgeImg { width: 34px; height: 34px; object-fit: contain; border-radius: 10px; vertical-align: middle; margin-bottom: 8px; display: inline-block; }
.imqb-modInlineCode { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; padding: 1px 5px; border-radius: 6px; background: #F1F6FD; color: #0B57D0; border: 1px solid #E0EBFA; overflow-wrap: anywhere; }
.imqb-modMdBody { display: flex; flex-direction: column; gap: 4px; }
.imqb-modMdH { margin: 8px 0 4px; font-size: 14px; font-weight: 700; color: #1B2F4B; }
.imqb-modMdP { margin: 2px 0; line-height: 1.7; color: #334D6E; font-size: 12.5px; overflow-wrap: anywhere; }
.imqb-modMdLi { margin: 2px 0 2px 12px; line-height: 1.7; color: #334D6E; font-size: 12.5px; overflow-wrap: anywhere; }
.imqb-botGalleryCardAvatar img, .imqb-botSwitcherIcon img { width: 100%; height: 100%; object-fit: contain; border-radius: 50%; display: block; }

/* 弹窗：白底细描边大圆角，主按钮纯色蓝，390px 自适应 */
.imqb-modModalBackdrop { position: fixed; inset: 0; z-index: 1200; background: rgba(18, 32, 52, 0.32); backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; padding: 20px; }
.imqb-modDialogBox { width: min(760px, 100%); max-height: calc(100dvh - 40px); display: flex; flex-direction: column; background: #FFFFFF; border: 1px solid #E2ECF8; border-radius: 26px; box-shadow: 0 24px 64px -24px rgba(13,55,95,.35), var(--imqb-hover-halo, 0 0 0 rgba(0,0,0,0)); overflow: hidden; }
.imqb-modDialogBox.imqb-modDialog--wide { width: min(1040px, 100%); }
.imqb-modDialogHead { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 18px 22px 14px; border-bottom: 1px solid #EDF2F8; }
.imqb-modDialogTitle { margin: 0; font-size: 19px; font-weight: 700; color: #16253D; }
.imqb-modDialogSub { margin: 4px 0 0; font-size: 12.5px; color: #637894; line-height: 1.5; }
.imqb-modDialogBody { padding: 16px 22px; overflow-y: auto; overflow-x: hidden; display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.imqb-modDialogFoot { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px; padding: 13px 22px 16px; border-top: 1px solid #EDF2F8; background: #FBFDFF; }
.imqb-modCloseBtn { appearance: none; border: 1px solid #E1E9F3 !important; background: #F6F9FD !important; color: #4B607D !important; width: 32px; height: 32px; border-radius: 50%; font-size: 16px; cursor: pointer; line-height: 1; flex: 0 0 auto; }
.imqb-permList { display: flex; flex-direction: column; gap: 9px; }
.imqb-permItem { display: flex; align-items: flex-start; gap: 10px; padding: 12px 14px; border: 1px solid #E6EEF7; border-radius: 16px; background: #FCFDFF; transition: border-color .18s ease, box-shadow .2s ease; }
.imqb-permItem:hover { border-color: #BFD5F4; }
.imqb-permItem.is-granted { background: #F6FBFF; border-color: #CFE3FC; }
.imqb-permCheckbox { width: 17px; height: 17px; margin-top: 2px; accent-color: #0B57D0; flex: 0 0 auto; cursor: pointer; }
.imqb-permLabelRow { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; font-size: 13.5px; font-weight: 700; color: #1D2E47; }
.imqb-riskBadge { font-size: 11px; padding: 1px 7px; border-radius: 999px; font-weight: 600; }
.imqb-riskBadge.low { background: #ECFDF3; color: #067647; }
.imqb-riskBadge.medium { background: #FFFAEB; color: #B54708; }

/* 详情页内部分区 */
.imqb-detailHeadMeta { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.imqb-detailBigIcon { width: 64px; height: 64px; border-radius: 18px; background: #F3F7FD; border: 1px solid #E2ECF8; overflow: hidden; display: flex; align-items: center; justify-content: center; font-size: 24px; font-weight: 700; color: #0B57D0; flex: 0 0 auto; }
.imqb-detailBigIcon img { width: 100%; height: 100%; object-fit: contain; }
.imqb-modDetailHeadMeta { display: flex; flex-wrap: nowrap; align-items: center; gap: 12px; }
.imqb-modDetailHeadMeta > div:nth-child(2) { flex: 1 1 0%; min-width: 0; }
.imqb-modDetailHeadMeta > .imqb-modSwitchWrap { flex: 0 0 auto; margin-left: auto; }
.imqb-detailTabs { display: flex; flex-wrap: wrap; gap: 6px; padding-bottom: 4px; border-bottom: 1px solid #EDF2F8; }
.imqb-detailTabBtn { appearance: none; border: 1px solid transparent; border-radius: 999px; background: #F4F7FB !important; color: #4A5F7C; font: inherit; font-size: 12.5px; font-weight: 600; padding: 6px 13px; cursor: pointer; transition: all .18s ease; }
.imqb-detailTabBtn.is-active { background: #E8F0FE !important; color: #0B57D0 !important; border-color: #BFD8FB; }
.imqb-iconItemGrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 235px), 1fr)); gap: 12px; }
.imqb-iconItemCard { border: 1px solid #E6EEF7; border-radius: 18px; padding: 13px; background: #FCFDFF; display: flex; flex-direction: column; gap: 9px; min-width: 0; }
.imqb-iconPreviewStage { height: 96px; border-radius: 14px; background: #F2F6FB; border: 1px dashed #D5E3F5; display: flex; align-items: center; justify-content: center; }
.imqb-iconPreviewStage img { max-width: 76px; max-height: 76px; object-fit: contain; }
.imqb-replaceCompare { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.imqb-fieldLabel { font-size: 12.5px; font-weight: 600; color: #354B68; display: block; margin-bottom: 5px; }
.imqb-fieldInput { width: 100%; border: 1px solid #D3DFEE; border-radius: 11px; padding: 8px 11px; font: inherit; font-size: 13px; background: #FFFFFF; color: #1D2E47; outline: none; transition: border-color .18s ease, box-shadow .2s ease; }
.imqb-fieldInput:focus { border-color: #0B57D0; box-shadow: 0 0 0 3px rgba(11,87,208,.12); }
.imqb-fieldInput.is-invalid, .imqb-fieldInput[aria-invalid="true"] { border-color: #D92D20 !important; }
.imqb-fieldError { color: #B42318; font-size: 11.5px; margin-top: 4px; line-height: 1.5; }
.imqb-settingRow { padding: 12px 14px; border: 1px solid #E8F0FA; border-radius: 16px; background: #FAFCFF; display: flex; flex-direction: column; gap: 4px; }
.imqb-swatchRow { display: flex; gap: 5px; margin: 6px 0; }
.imqb-swatch { width: 22px; height: 22px; border-radius: 7px; border: 1px solid rgba(0,0,0,.08); }

/* 工坊 */
.imqb-workshopGrid { display: grid; grid-template-columns: minmax(0, 370px) minmax(0, 1fr); gap: 14px; align-items: start; }
.imqb-workshopTypePills { display: flex; flex-wrap: wrap; gap: 6px; }
.imqb-workshopTypeBtn { appearance: none; border: 1px solid #D6E2EE; background: #FFFFFF !important; color: #405675; font: inherit; font-size: 12px; font-weight: 600; padding: 6px 11px; border-radius: 999px; cursor: pointer; }
.imqb-workshopTypeBtn.is-active { background: #E8F0FE !important; border-color: #0B57D0; color: #0B57D0 !important; }
.imqb-mdPreviewBox { max-height: 540px; overflow: auto; border: 1px solid #E5EEF9; border-radius: 16px; background: #FBFDFF; padding: 14px 16px; font-size: 12.5px; line-height: 1.72; color: #243B5A; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "PingFang SC", "Microsoft YaHei", monospace; }
.imqb-mdPreviewBox.is-rendered { font-family: inherit; white-space: normal; }
.imqb-historyItem { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 10px 12px; border: 1px solid #E8F0FA; border-radius: 14px; background: #FCFDFF; }
.imqb-historyBtns { display: flex; flex-wrap: wrap; gap: 5px; }
.imqb-historyBtns .imqb-dep-btn { padding: 3px 9px; font-size: 11.5px; }

/* 规范阅读器 */
.imqb-specLayout { display: grid; grid-template-columns: 240px minmax(0, 1fr); gap: 12px; min-height: 380px; }
.imqb-specNav { display: flex; flex-direction: column; gap: 5px; }
.imqb-specNavBtn { appearance: none; text-align: left; border: 1px solid #E6EEF7; border-radius: 12px; background: #FAFCFF !important; color: #3A5272; font: inherit; font-size: 12px; font-weight: 600; padding: 8px 10px; cursor: pointer; line-height: 1.4; }
.imqb-specNavBtn.is-active { background: #E8F0FE !important; color: #0B57D0 !important; border-color: #BFD8FB; }
.imqb-specPre { max-height: 52vh; overflow: auto; margin: 0; padding: 14px; border: 1px solid #E6EEF7; border-radius: 16px; background: #FBFDFF; font-size: 12px; line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; color: #223957; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "PingFang SC", monospace; }
@media (max-width: 900px) {
  .imqb-workshopGrid { grid-template-columns: minmax(0, 1fr); }
  .imqb-specLayout { grid-template-columns: minmax(0, 1fr); }
  .imqb-specNav { flex-direction: row; flex-wrap: wrap; }
}
@media (max-width: 520px) {
  .imqb-modDetailHeadMeta { flex-wrap: wrap; }
  .imqb-modDetailHeadMeta > .imqb-modSwitchWrap { flex: 0 0 100%; margin-left: 0; }
  .imqb-modsTopBar { flex-direction: column; align-items: stretch; }
  .imqb-modsSubTabs { justify-content: center; }
  .imqb-modsActions { justify-content: stretch; }
  .imqb-modsActions .imqb-dep-btn { flex: 1 1 auto; }
  .imqb-modModalBackdrop { padding: 8px; align-items: flex-end; }
  .imqb-modDialogBox, .imqb-modDialogBox.imqb-modDialog--wide { max-height: calc(100dvh - 16px); border-radius: 20px; }
  .imqb-modDialogHead, .imqb-modDialogBody, .imqb-modDialogFoot { padding-left: 14px; padding-right: 14px; }
  .imqb-replaceCompare { grid-template-columns: minmax(0, 1fr); }
}
`;

		function useModsUiStyles() {
			(0, react.useEffect)(() => installStyles("imqb-mods-system-v1", MODS_UI_CSS), []);
		}

		function ModsSwitch({ checked, onChange, label, disabled }) {
			return (0, react.createElement)("button", {
				type: "button",
				role: "switch",
				"aria-checked": checked ? "true" : "false",
				"aria-label": label,
				title: label,
				disabled: Boolean(disabled),
				className: "imqb-modSwitch",
				onClick: (e) => { e.stopPropagation(); if (!disabled) onChange(!checked); }
			});
		}

		/** 模组独立配置项输入控件（不使用原生 required/min 气泡，校验失败显示红框+下方红字） */
		function ModSettingControl({ field, value, onSave, disabled }) {
			const [draft, setDraft] = (0, react.useState)(value === void 0 || value === null ? (field.default ?? "") : value);
			const [err, setErr] = (0, react.useState)("");
			const [saving, setSaving] = (0, react.useState)(false);
			(0, react.useEffect)(() => {
				setDraft(value === void 0 || value === null ? (field.default ?? "") : value);
			}, [value, field.key]);
			const doSave = async (val) => {
				setErr("");
				setSaving(true);
				try { await onSave(val); } catch (e) { setErr(e?.message || String(e)); } finally { setSaving(false); }
			};
			const commonLabel = (0, react.createElement)("span", { className: "imqb-fieldLabel", style: { marginBottom: 0 } }, field.label, saving ? "（保存中…）" : "");
			let control = null;
			if (field.type === "boolean") {
				control = (0, react.createElement)(ModsSwitch, { checked: draft === true, label: field.label, disabled, onChange: (v) => { setDraft(v); doSave(v); } });
			} else if (field.type === "select") {
				control = (0, react.createElement)("select", {
					className: "imqb-fieldInput" + (err ? " is-invalid" : ""),
					"aria-label": field.label,
					value: String(draft),
					disabled: Boolean(disabled || saving),
					onChange: (e) => { setDraft(e.target.value); doSave(e.target.value); }
				}, (field.options || []).map((o) => (0, react.createElement)("option", { key: o.value, value: o.value }, o.label)));
			} else {
				control = (0, react.createElement)("input", {
					type: field.type === "number" ? "number" : "text",
					"aria-label": field.label,
					"aria-invalid": err ? "true" : "false",
					className: "imqb-fieldInput" + (err ? " is-invalid" : ""),
					value: String(draft ?? ""),
					disabled: Boolean(disabled || saving),
					onChange: (e) => setDraft(e.target.value),
					onBlur: () => {
						if (String(draft) === String(value ?? "")) return;
						if (field.type === "number") {
							const n = Number(draft);
							if (!Number.isFinite(n)) { setErr("请输入有效的数字"); return; }
							if (typeof field.min === "number" && n < field.min) { setErr(`不能小于 ${field.min}`); return; }
							if (typeof field.max === "number" && n > field.max) { setErr(`不能大于 ${field.max}`); return; }
							doSave(n);
						} else doSave(String(draft));
					}
				});
			}
			return (0, react.createElement)("div", { className: "imqb-settingRow", "data-mod-setting-key": field.key },
				(0, react.createElement)("div", { style: { display: "flex", alignItems: "center", justifyContent: field.type === "boolean" ? "space-between" : "flex-start", gap: "10px", flexWrap: "wrap" } },
					commonLabel,
					field.type === "boolean" ? control : null),
				field.type === "boolean" ? null : control,
				field.help ? (0, react.createElement)("div", { className: "imqb-modSmallHint" }, field.help) : null,
				err ? (0, react.createElement)("div", { className: "imqb-fieldError", role: "alert" }, err) : null);
		}

		function ModDialog({ title, subtitle, onClose, children, footer, wide, testId, closeDisabled }) {
			(0, react.useEffect)(() => {
				const onKey = (e) => { if (e.key === "Escape" && !closeDisabled) onClose(); };
				window.addEventListener("keydown", onKey);
				return () => window.removeEventListener("keydown", onKey);
			}, [closeDisabled, onClose]);
			return (0, react.createElement)("div", {
				className: "imqb-modModalBackdrop",
				"data-mod-modal-backdrop": testId || "modal",
				onMouseDown: (e) => { if (e.target === e.currentTarget && !closeDisabled) onClose(); }
			}, (0, react.createElement)("div", {
				className: "imqb-modDialogBox" + (wide ? " imqb-modDialog--wide" : ""),
				role: "dialog",
				"aria-modal": "true",
				"aria-label": title,
				"data-mod-dialog": testId || "modal",
				onMouseDown: (e) => e.stopPropagation()
			}, (0, react.createElement)("div", { className: "imqb-modDialogHead" },
				(0, react.createElement)("div", { style: { minWidth: 0 } },
					(0, react.createElement)("h3", { className: "imqb-modDialogTitle" }, title),
					subtitle ? (0, react.createElement)("p", { className: "imqb-modDialogSub" }, subtitle) : null),
				(0, react.createElement)("button", { type: "button", className: "imqb-modCloseBtn", "aria-label": "关闭弹窗", disabled: Boolean(closeDisabled), onClick: onClose }, "×")),
			(0, react.createElement)("div", { className: "imqb-modDialogBody" }, children),
			footer ? (0, react.createElement)("div", { className: "imqb-modDialogFoot" }, footer) : null));
		}

		/** 模组声明式选项卡视图（通过 modtab:<modId>:<tabId> 挂载到设置页） */
		function ModTabSection({ tabKey, onOpenTheme }) {
			const snap = useModContributions();
			const tab = snap.effective.tabs.find((t) => t.key === tabKey);
			const owner = tab ? snap.mods.find((m) => m.id === tab.modId) : null;
			if (!tab || !owner) {
				return (0, react.createElement)(ThemeSection, { id: "imqb-theme-modtab-missing", title: "模组选项卡不可用", summary: "该模组可能已被停用、卸载或撤销了 tabs.add 权限" },
					(0, react.createElement)("div", { className: "imqb-modNotice warn" }, "该模组选项卡当前不可用。若刚撤销权限或停用模组，这是正常的权限保护行为。"),
					(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn imqb-dep-btn--primary", onClick: () => onOpenTheme?.("mods") }, "返回模组与工坊"));
			}
			const onSaveSetting = async (key, val) => {
				await modsCall("mods.setSetting", { id: owner.id, key, value: val });
			};
			const blocks = (tab.blocks || []).map((b, idx) => {
				const k = "mb-" + tab.key + "-" + idx;
				if (b.type === "markdown") return (0, react.createElement)("div", { key: k, className: "imqb-modMdBody" }, renderModMarkdownSafe(b.content));
				if (b.type === "text") return (0, react.createElement)("p", { key: k, style: { margin: "4px 0", lineHeight: 1.7, color: "#334D6E" } }, b.content);
				if (b.type === "notice") return (0, react.createElement)("div", { key: k, className: "imqb-modNotice info" }, b.text);
				if (b.type === "kv") return (0, react.createElement)("div", { key: k, style: { display: "grid", gap: "6px", padding: "10px 12px", borderRadius: "14px", border: "1px solid #E6EEF7", background: "#FAFCFF" } },
					b.items.map((it, j) => (0, react.createElement)("div", { key: j, style: { display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap", fontSize: "12.5px" } },
						(0, react.createElement)("span", { style: { color: "#5B7292" } }, it.label),
						(0, react.createElement)("span", { style: { fontWeight: 600, color: "#223957", overflowWrap: "anywhere" } }, it.value))));
				if (b.type === "link") return (0, react.createElement)("div", { key: k }, (0, react.createElement)("a", { href: b.url, target: "_blank", rel: "noopener noreferrer", className: "imqb-dep-btn" }, b.label, " ↗"));
				if (b.type === "setting") {
					const field = owner.manifest.contributes?.settings?.fields?.find((f) => f.key === b.key);
					if (!field) return null;
					const permOk = owner.enabled && owner.grantedPermissions.includes("settings.own");
					return (0, react.createElement)("div", { key: k },
						!permOk ? (0, react.createElement)("div", { className: "imqb-modNotice warn", style: { marginBottom: "6px" } }, `修改模组配置需启用模组并授予 settings.own 权限。当前${owner.enabled ? "" : "已停用模组，"}设置项为只读保护状态。`) : null,
						(0, react.createElement)(ModSettingControl, { field, value: owner.settingsValues?.[field.key], disabled: !permOk, onSave: (v) => onSaveSetting(field.key, v) }));
				}
				return null;
			});
			return (0, react.createElement)(ThemeSection, {
				id: "imqb-theme-modtab-" + tab.modId + "-" + tab.id,
				title: tab.title,
				summary: (tab.description ? tab.description + " · " : "") + `来自模组「${tab.modName}」的声明式新增选项卡`
			}, (0, react.createElement)("div", { className: "imqb-mods", "data-mod-tab-view": tab.key }, blocks));
		}

		function ModImportConfirmModal({ preview, onClose, onInstalled }) {
			const [granted, setGranted] = (0, react.useState)(() => new Set(preview.manifest.permissions));
			const [busy, setBusy] = (0, react.useState)(false);
			const [err, setErr] = (0, react.useState)("");
			const perms = preview.requestedPermissions || [];
			const toggleP = (id) => {
				setGranted((prev) => {
					const next = new Set(prev);
					if (next.has(id)) next.delete(id); else next.add(id);
					return next;
				});
			};
			const doInstall = async () => {
				setBusy(true); setErr("");
				try {
					const r = await modsCall("mods.install", { token: preview.token, grantedPermissions: Array.from(granted), confirm: true }, 60000);
					onInstalled(r);
				} catch (e) { setErr(e?.message || String(e)); setBusy(false); }
			};
			const m = preview.manifest;
			const iconThumbs = Object.values(preview.iconPreviews || {}).slice(0, 5);
			return (0, react.createElement)(ModDialog, {
				title: (preview.isUpdate ? "确认更新模组 · " : "确认安装模组 · ") + m.name,
				subtitle: "请核对模组信息与下方权限清单，逐项勾选授权后再确认安装。模组在确认前尚未写入正式目录。",
				wide: true,
				testId: "import-confirm",
				onClose,
				closeDisabled: busy,
				footer: (0, react.createElement)(react.Fragment, null,
					(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", disabled: busy, onClick: onClose }, "取消（不安装）"),
					(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn imqb-dep-btn--primary", "data-mod-confirm-install": "true", disabled: busy, onClick: doInstall }, busy ? "正在安装…" : (preview.isUpdate ? "确认更新并应用" : "确认安装并启用")))
			},
				(0, react.createElement)("div", { className: "imqb-modDetailHeadMeta" },
					(0, react.createElement)("div", { className: "imqb-detailBigIcon" }, iconThumbs[0] ? (0, react.createElement)("img", { src: iconThumbs[0], alt: m.name }) : (m.name || "模").slice(0, 1)),
					(0, react.createElement)("div", { style: { minWidth: 0, flex: 1 } },
						(0, react.createElement)("div", { className: "imqb-modCardTitle" }, m.name, (0, react.createElement)("span", { className: "imqb-modVerTag" }, "v" + m.version)),
						(0, react.createElement)("div", { className: "imqb-modAuthor" }, `作者：${m.author} ｜ ID：${m.id} ｜ 最低插件版本：v${m.minPluginVersion} ｜ 文件：${preview.filename}`),
						(0, react.createElement)("div", { className: "imqb-modSmallHint", style: { marginTop: 4 } }, m.description))),
				(0, react.createElement)("div", { className: "imqb-modChipRow" },
					(0, react.createElement)("span", { className: "imqb-modChip" }, `文件数：${preview.summary?.fileCount ?? 0}`),
					(0, react.createElement)("span", { className: "imqb-modChip" }, `解压体积：${Math.round((preview.summary?.uncompressedBytes || 0) / 1024)} KB`),
					(0, react.createElement)("span", { className: "imqb-modChip" }, `压缩包：${Math.round((preview.summary?.zipBytes || 0) / 1024)} KB`),
					(0, react.createElement)("span", { className: "imqb-modChip ok" }, "声明式校验通过 · 无脚本")),
				(0, react.createElement)("div", { className: "imqb-modSmallHint" }, "安装目录：", (0, react.createElement)("span", { className: "imqb-modMono" }, preview.targetDir)),
				preview.isUpdate ? (0, react.createElement)("div", { className: "imqb-modNotice " + (preview.versionConflict ? "warn" : "info"), "data-update-notice": "true" },
					(0, react.createElement)("div", null,
						(0, react.createElement)("strong", null, preview.versionConflict ? "⚠️ 更新版本冲突提示：" : "同 ID 更新提示："),
						`当前已安装 v${preview.currentVersion}，本次导入为 v${m.version}。`,
						preview.versionConflict ? " 目标版本号未高于当前版本（属于同版本覆盖或降级更新）。如非有意测试，建议取消并让作者提升 version；确认后插件仍会先备份当前版本快照，安装后可在详情页「回滚」。" : " 确认后插件会先把当前版本备份为快照再替换文件，若效果不满意可随时「回滚到上一版本」。玩家手动替换过的图标与模组配置会被保留。")) : null,
				preview.iconConflicts && preview.iconConflicts.length ? (0, react.createElement)("div", { className: "imqb-modNotice warn" },
					(0, react.createElement)("div", null,
						(0, react.createElement)("strong", null, "图标槽位占用冲突："),
						preview.iconConflicts.map((c) => `「${c.slot}」当前正被模组 #${c.otherModId} 覆盖（若对方改名/删除将自动适配）`).join("；"),
						"。同一槽位同时被多个模组启用覆盖时，按优先级与时间决定最终生效图标并在列表上方给出冲突提示。")) : null,
				preview.warnings && preview.warnings.length ? (0, react.createElement)("div", { className: "imqb-modNotice info" },
					(0, react.createElement)("div", null, preview.warnings.map((w, i) => (0, react.createElement)("div", { key: i }, "• ", w)))) : null,
				(0, react.createElement)("div", null,
					(0, react.createElement)("div", { className: "imqb-modSubHeading" },
						(0, react.createElement)("span", null, `申请的权限清单（共 ${perms.length} 项，已勾选 ${granted.size} 项）`),
						(0, react.createElement)("div", { style: { display: "flex", gap: "6px" } },
							(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: () => setGranted(new Set(m.permissions)) }, "全选"),
							(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: () => setGranted(new Set()) }, "全部不授予"))),
					perms.length === 0 ? (0, react.createElement)("div", { className: "imqb-modNotice info" }, "该模组未申请任何权限（纯静态声明）。") :
					(0, react.createElement)("div", { className: "imqb-permList", "data-permission-list": "true" },
						perms.map((pm) => (0, react.createElement)("label", { key: pm.id, className: "imqb-permItem" + (granted.has(pm.id) ? " is-granted" : ""), "data-permission-id": pm.id },
							(0, react.createElement)("input", { type: "checkbox", className: "imqb-permCheckbox", checked: granted.has(pm.id), onChange: () => toggleP(pm.id) }),
							(0, react.createElement)("div", { style: { minWidth: 0, flex: 1 } },
								(0, react.createElement)("div", { className: "imqb-permLabelRow" },
									(0, react.createElement)("span", null, pm.label),
									(0, react.createElement)("code", { className: "imqb-modInlineCode" }, pm.id),
									(0, react.createElement)("span", { className: "imqb-riskBadge " + pm.risk }, pm.riskLabel)),
								(0, react.createElement)("div", { className: "imqb-modSmallHint", style: { marginTop: 4 } }, pm.description)))))),
				err ? (0, react.createElement)("div", { className: "imqb-modNotice err", role: "alert" }, err) : null);
		}

		function ModConfirmOpModal({ title, body, confirmLabel, danger, busy, onCancel, onConfirm, extraCheck }) {
			return (0, react.createElement)(ModDialog, {
				title,
				testId: "mod-confirm-op",
				onClose: onCancel,
				closeDisabled: busy,
				footer: (0, react.createElement)(react.Fragment, null,
					(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", disabled: busy, onClick: onCancel }, "取消"),
					(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn " + (danger ? "is-danger" : "imqb-dep-btn--primary"), "data-confirm-op-btn": "true", disabled: busy, onClick: onConfirm }, busy ? "处理中…" : confirmLabel))
			},
				(0, react.createElement)("div", { className: "imqb-modNotice " + (danger ? "warn" : "info") }, body),
				extraCheck || null);
		}

		function ModDetailModal({ modId, initialSection = "icons", onClose, onNotice, onOpenSpec, onTriggerImport }) {
			const snap = useModContributions();
			const mod = snap.mods.find((m) => m.id === modId);
			const [section, setSection] = (0, react.useState)(initialSection);
			const [busyKey, setBusyKey] = (0, react.useState)("");
			const [localErr, setLocalErr] = (0, react.useState)("");
			const [replaceDraft, setReplaceDraft] = (0, react.useState)(null);
			const [confirmOp, setConfirmOp] = (0, react.useState)(null);
			const [keepData, setKeepData] = (0, react.useState)(false);
			const [assetView, setAssetView] = (0, react.useState)(null);
			const [docText, setDocText] = (0, react.useState)("");
			const replaceInputRef = (0, react.useRef)(null);
			const replaceSlotRef = (0, react.useRef)("bot-avatar");
			const [extraSlot, setExtraSlot] = (0, react.useState)("");

			if (!mod) {
				return (0, react.createElement)(ModDialog, { title: "模组详情", onClose, testId: "mod-detail-empty" },
					(0, react.createElement)("div", { className: "imqb-modNotice warn" }, "该模组已不在已安装列表中（可能已被卸载）。"));
			}
			const m = mod.manifest;
			const grantedSet = new Set(mod.grantedPermissions);
			const iconOverrideGranted = mod.enabled && grantedSet.has("icons.override");

			const runOp = async (key, fn) => {
				setBusyKey(key); setLocalErr("");
				try { return await fn(); }
				catch (e) { const msg = e?.message || String(e); setLocalErr(msg); onNotice?.({ type: "err", text: msg }); return null; }
				finally { setBusyKey(""); }
			};
			const doSetPermissions = (nextPerms) => runOp("perms:" + nextPerms.join(","), () => modsCall("mods.setPermissions", { id: mod.id, permissions: nextPerms })).then((r) => {
				if (r) onNotice?.({ type: "ok", text: `「${m.name}」权限已更新（当前已授权 ${r.mods.find((x) => x.id === mod.id)?.grantedPermissions.length || 0} 项），界面效果已实时同步` });
			});
			const toggleOnePerm = (pid, on) => {
				const next = new Set(mod.grantedPermissions);
				if (on) next.add(pid); else next.delete(pid);
				doSetPermissions(Array.from(next));
			};

			const onPickReplaceFile = async (file) => {
				if (!file) return;
				setLocalErr("");
				const ext = (file.name.split(".").pop() || "").toLowerCase();
				if (!["png", "svg", "webp"].includes(ext)) { setLocalErr(`图标格式仅支持 .png / .svg / .webp，当前文件为 .${ext}`); onNotice?.({ type: "err", text: "图标格式不支持：仅支持 PNG / SVG / WebP" }); return; }
				if (file.size > 2 * 1024 * 1024) { setLocalErr(`图标大小 ${(file.size / 1048576).toFixed(2)} MB 超过 2 MB 上限`); onNotice?.({ type: "err", text: "图标超过 2 MB 上限" }); return; }
				try {
					const b64 = await modsReadFileBase64(file);
					const mime = ext === "svg" ? "image/svg+xml" : ext === "webp" ? "image/webp" : "image/png";
					setReplaceDraft({ slot: replaceSlotRef.current, filename: file.name, dataBase64: b64, previewUrl: `data:${mime};base64,${b64}` });
				} catch (e) { setLocalErr(e?.message || String(e)); }
			};

			const triggerReplace = (slot) => {
				replaceSlotRef.current = slot;
				if (replaceInputRef.current) { replaceInputRef.current.value = ""; replaceInputRef.current.click(); }
			};

			const assetList = m.contributes?.assets || [];
			const themesList = m.contributes?.themes || [];
			const settingFields = m.contributes?.settings?.fields || [];
			const slotsInList = new Set((mod.iconItems || []).map((it) => it.slot));
			const availableExtraSlots = Object.keys(MODS_ICON_SLOT_META).filter((s) => !slotsInList.has(s));

			const sections = [
				{ id: "icons", label: `图标管理 (${mod.iconItems?.length || 0})` },
				{ id: "perms", label: `权限管理 (${mod.grantedPermissions.length}/${m.permissions.length})` },
				{ id: "settings", label: `模组配置 (${settingFields.length})` },
				{ id: "assets", label: "资源与主题" },
				{ id: "manage", label: "目录与维护" }
			];

			// 图标管理分区（用数组拼装，避免超深嵌套括号；模态框内直接展开渲染）
			const iconsSectionChildren = [];
			if (section === "icons") {
				iconsSectionChildren.push((0, react.createElement)("div", { key: "ic-perm-hint", className: "imqb-modNotice " + (iconOverrideGranted ? "info" : "warn") },
					(0, react.createElement)("div", null,
						(0, react.createElement)("strong", null, "图标覆盖优先级："),
						"详情页手动替换 > 模组自带 icons（单项开关开启） > 插件默认图标。手动替换只存到 custom-icons/，绝不覆盖模组原文件。",
						!iconOverrideGranted ? (0, react.createElement)("div", { style: { marginTop: 4 } }, `当前${!mod.enabled ? "模组未启用" : "未授予 icons.override 权限"}，图标覆盖暂不生效。`) : null)));
				if (!iconOverrideGranted) {
					iconsSectionChildren.push((0, react.createElement)("button", { key: "go-perms", type: "button", className: "imqb-dep-btn", style: { alignSelf: "flex-start" }, onClick: () => setSection("perms") }, "前往权限管理授权 icons.override"));
				}
				iconsSectionChildren.push((0, react.createElement)("input", { key: "icon-file-input", ref: replaceInputRef, type: "file", accept: ".png,.svg,.webp,image/png,image/svg+xml,image/webp", style: { display: "none" }, "data-icon-replace-input": "true", onChange: (e) => onPickReplaceFile(e.target.files?.[0]) }));
				if ((mod.iconItems || []).length === 0) {
					iconsSectionChildren.push((0, react.createElement)("div", { key: "no-icons", className: "imqb-modEmpty" }, "该模组未声明图标槽位；你仍可在下方为任意槽位手动指定覆盖图标。"));
				}
				const iconCards = (mod.iconItems || []).map((it) => {
					const slotLabel = MODS_ICON_SLOT_META[it.slot] ? MODS_ICON_SLOT_META[it.slot].label : it.slot;
					const cardChildren = [
						(0, react.createElement)("div", { key: "stage", className: "imqb-iconPreviewStage" }, (0, react.createElement)("img", { src: it.dataUrl, alt: it.slot })),
						(0, react.createElement)("div", { key: "meta" },
							(0, react.createElement)("div", { style: { fontWeight: 700, fontSize: "13px", color: "#1D2E47" } }, slotLabel),
							(0, react.createElement)("div", { className: "imqb-modMono", style: { color: "#6A7F9B", marginTop: "2px" } }, it.slot),
							(0, react.createElement)("div", { className: "imqb-modChipRow", style: { marginTop: "5px" } },
								(0, react.createElement)("span", { key: "src", className: "imqb-modChip " + (it.isCustom ? "ok" : "") }, it.isCustom ? "手动替换" : "模组自带"),
								(0, react.createElement)("span", { key: "sw", className: "imqb-modChip " + (it.enabledItem ? "ok" : "warn") }, it.enabledItem ? "单项已开启" : "单项已关闭"),
								it.width ? (0, react.createElement)("span", { key: "dim", className: "imqb-modChip" }, `${it.width}×${it.height}px`) : null)),
						(0, react.createElement)("div", { key: "toggle", className: "imqb-modSwitchWrap" },
							(0, react.createElement)(ModsSwitch, {
								checked: it.enabledItem, label: `覆盖此槽位 ${it.slot}`,
								onChange: (v) => runOp("icon-sw:" + it.slot, () => modsCall("mods.toggleIcon", { id: mod.id, slot: it.slot, enabled: v }))
							}),
							(0, react.createElement)("span", null, "覆盖此槽位")),
						(0, react.createElement)("div", { key: "btns", className: "imqb-modCardBtns" },
							(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn imqb-dep-btn--primary", "data-replace-icon-slot": it.slot, onClick: () => triggerReplace(it.slot) }, "替换图标"),
							it.isCustom ? (0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", "data-reset-custom-slot": it.slot, disabled: Boolean(busyKey), onClick: () => runOp("reset:" + it.slot, () => modsCall("mods.resetIcons", { id: mod.id, mode: "custom", slot: it.slot })) }, "还原模组原图") : null,
							m.contributes && m.contributes.icons && m.contributes.icons[it.slot] ? (0, react.createElement)("span", { className: "imqb-modSmallHint", style: { width: "100%" } }, "图标来源：", it.file) : null)
					];
					return (0, react.createElement)("div", { key: it.slot, className: "imqb-iconItemCard", "data-icon-slot-card": it.slot }, cardChildren);
				});
				iconsSectionChildren.push((0, react.createElement)("div", { key: "icon-grid", className: "imqb-iconItemGrid", "data-icon-items": "true" }, iconCards));
				if (availableExtraSlots.length) {
					iconsSectionChildren.push((0, react.createElement)("div", { key: "extra-slots", className: "imqb-modSectionCard", style: { padding: "12px 14px" } },
						(0, react.createElement)("div", { className: "imqb-modSmallHint", style: { marginBottom: "6px" } }, "想为这个模组额外指定某个图标槽位的覆盖图？选择一个未使用的槽位直接替换（需授予 icons.override 后生效）："),
						(0, react.createElement)("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" } },
							(0, react.createElement)("select", { className: "imqb-fieldInput", style: { maxWidth: "240px" }, value: extraSlot || availableExtraSlots[0], onChange: (e) => setExtraSlot(e.target.value) },
								availableExtraSlots.map((s) => (0, react.createElement)("option", { key: s, value: s }, `${s}（${MODS_ICON_SLOT_META[s].label}）`))),
							(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: () => triggerReplace(extraSlot || availableExtraSlots[0]) }, "为所选槽位选择图标"))));
				}
				iconsSectionChildren.push((0, react.createElement)("div", { key: "ic-foot", style: { display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" } },
					(0, react.createElement)("span", { className: "imqb-modSmallHint" }, "提示：PNG/WebP 尺寸允许 16~1024px、单张 ≤2MB；SVG 要求纯静态矢量，禁止脚本与外链引用。"),
					(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: () => setConfirmOp({ type: "reset-all-icons" }) }, "全部恢复插件默认图标")));
			}
			return (0, react.createElement)(ModDialog, {
				title: `${m.name} · 模组详情`,
				subtitle: `ID：${m.id} ｜ 版本 v${m.version} ｜ 作者：${m.author} ｜ 最低插件 v${m.minPluginVersion}`,
				wide: true,
				testId: "mod-detail",
				onClose,
				closeDisabled: Boolean(busyKey),
				footer: (0, react.createElement)(react.Fragment, null,
					(0, react.createElement)("span", { className: "imqb-modSmallHint", style: { marginRight: "auto" } }, "修改即时生效并自动保存，无需点主设置页底部「保存」"),
					(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: onOpenSpec }, "查看模组规范"),
					(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn imqb-dep-btn--primary", onClick: onClose }, "完成"))
			},
				(0, react.createElement)("div", { className: "imqb-modDetailHeadMeta" },
					(0, react.createElement)("div", { className: "imqb-detailBigIcon" }, mod.iconItems?.[0] ? (0, react.createElement)("img", { src: mod.iconItems[0].dataUrl, alt: "" }) : (m.name || "模").slice(0, 1)),
					(0, react.createElement)("div", { style: { flex: 1, minWidth: 0 } },
						(0, react.createElement)("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" } },
							(0, react.createElement)("span", { className: "imqb-modStatusPill " + (mod.enabled ? "on" : "off") }, mod.enabled ? "已启用" : "已停用"),
							(0, react.createElement)("span", { className: "imqb-modChip" }, `已授权权限 ${mod.grantedPermissions.length} / ${m.permissions.length}`),
							mod.customIconSlots?.length ? (0, react.createElement)("span", { className: "imqb-modChip ok" }, `手动替换图标 ${mod.customIconSlots.length}`) : null),
						(0, react.createElement)("div", { className: "imqb-modSmallHint", style: { marginTop: "5px" } }, m.description)),
					(0, react.createElement)("div", { className: "imqb-modSwitchWrap" },
						(0, react.createElement)("span", null, "启用模组"),
						(0, react.createElement)(ModsSwitch, {
							checked: mod.enabled,
							label: "启用或停用此模组",
							disabled: busyKey === "enable",
							onChange: (v) => runOp("enable", () => modsCall("mods.setEnabled", { id: mod.id, enabled: v }))
						}))),
				(0, react.createElement)("div", { className: "imqb-detailTabs", role: "tablist" },
					sections.map((s) => (0, react.createElement)("button", {
						key: s.id, type: "button", role: "tab", "aria-selected": section === s.id ? "true" : "false",
						className: "imqb-detailTabBtn" + (section === s.id ? " is-active" : ""),
						"data-detail-tab": s.id,
						onClick: () => { setSection(s.id); setLocalErr(""); }
					}, s.label))),
				localErr ? (0, react.createElement)("div", { className: "imqb-modNotice err", role: "alert", "data-detail-error": "true" }, localErr) : null,

				...iconsSectionChildren,

				section === "perms" ? (0, react.createElement)(react.Fragment, null,
					(0, react.createElement)("div", { className: "imqb-modNotice info" }, "逐项开关即时生效：撤销任一权限后，对应的图标覆盖、模组选项卡、主题或配置修改权限会立即收回（无需卸载或刷新页面）。模组只能获得它在 mod.json 中声明过的权限。"),
					(0, react.createElement)("div", { className: "imqb-permList", "data-detail-permission-list": "true" },
						m.permissions.map((pid) => {
							const on = grantedSet.has(pid);
							return (0, react.createElement)("div", { key: pid, className: "imqb-permItem" + (on ? " is-granted" : ""), "data-detail-permission": pid },
								(0, react.createElement)(ModsSwitch, { checked: on, label: `权限 ${pid}`, onChange: (v) => toggleOnePerm(pid, v) }),
								(0, react.createElement)("div", { style: { flex: 1, minWidth: 0 } },
									(0, react.createElement)("div", { className: "imqb-permLabelRow" },
										(0, react.createElement)("span", null, MODS_PERM_LABELS[pid] || pid),
										(0, react.createElement)("code", { className: "imqb-modInlineCode" }, pid),
										(0, react.createElement)("span", { className: "imqb-modChip " + (on ? "ok" : "warn") }, on ? "已授权" : "未授权")),
									(0, react.createElement)("div", { className: "imqb-modSmallHint", style: { marginTop: "4px" } }, "模组声明此权限以启用对应扩展能力；详情可随时撤销或重新授予。")));
						})),
					(0, react.createElement)("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap" } },
						(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", disabled: mod.grantedPermissions.length === m.permissions.length, onClick: () => doSetPermissions(m.permissions) }, "授予模组声明的全部权限"),
						(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", disabled: mod.grantedPermissions.length === 0, onClick: () => doSetPermissions([]) }, "撤销全部权限"))) : null,

				section === "settings" ? (0, react.createElement)(react.Fragment, null,
					!settingFields.length ? (0, react.createElement)("div", { className: "imqb-modEmpty" }, "该模组没有声明 settings 配置项。") : null,
					settingFields.length && (!mod.enabled || !grantedSet.has("settings.own")) ? (0, react.createElement)("div", { className: "imqb-modNotice warn" },
						(0, react.createElement)("div", null, `修改模组配置需要「启用模组」且授予 settings.own 权限（当前${!mod.enabled ? "模组已停用" : "未授予 settings.own"}）。`,
							(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", style: { marginLeft: 8, padding: "2px 10px" }, onClick: () => setSection("perms") }, "去权限管理授权"))) : null,
					settingFields.map((f) => (0, react.createElement)(ModSettingControl, {
						key: f.key, field: f, value: mod.settingsValues?.[f.key],
						disabled: !(mod.enabled && grantedSet.has("settings.own")),
						onSave: (val) => modsCall("mods.setSetting", { id: mod.id, key: f.key, value: val })
					}))) : null,

				section === "assets" ? (0, react.createElement)(react.Fragment, null,
					(0, react.createElement)("div", { className: "imqb-modSubHeading" }, (0, react.createElement)("span", null, "主题色系扩展（themes）")),
					!themesList.length ? (0, react.createElement)("div", { className: "imqb-modSmallHint", style: { marginBottom: 10 } }, "该模组未声明主题色系扩展。") :
					(0, react.createElement)("div", { className: "imqb-modGrid", style: { marginBottom: "14px" } },
						themesList.map((th) => {
							const activeTh = snap.effective.activeTheme && snap.effective.activeTheme.modId === mod.id && snap.effective.activeTheme.themeId === th.id;
							const canUse = mod.enabled && grantedSet.has("theme.extend");
							return (0, react.createElement)("div", { key: th.id, className: "imqb-modSectionCard", style: { padding: "13px 14px" } },
								(0, react.createElement)("div", { style: { fontWeight: 700, fontSize: "13.5px" } }, th.name, activeTh ? (0, react.createElement)("span", { className: "imqb-modChip ok", style: { marginLeft: 6 } }, "当前已应用") : null),
								(0, react.createElement)("div", { className: "imqb-swatchRow" },
									["--imqb-accent-1", "--imqb-accent-2", "--imqb-accent-3", "--imqb-accent-container", "--imqb-accent-on-container"].map((k) => th.vars?.[k] ? (0, react.createElement)("span", { key: k, className: "imqb-swatch", title: `${k}: ${th.vars[k]}`, style: { background: th.vars[k] } }) : null)),
								(0, react.createElement)("div", { className: "imqb-modSmallHint", style: { marginBottom: "8px" } }, th.description || ""),
								(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn imqb-dep-btn--primary", "data-apply-mod-theme": th.id, disabled: !canUse, title: canUse ? "应用此模组主题色板" : "需启用模组并授予 theme.extend 权限", onClick: () => runOp("theme", () => modsCall("mods.setActiveTheme", { modId: mod.id, themeId: th.id })).then((r) => { if (r) onNotice?.({ type: "ok", text: `已应用模组主题「${th.name}」（可在详情页一键恢复默认主题）` }); }) }, "应用模组主题"));
						})),
					snap.effective.activeTheme ? (0, react.createElement)("div", { style: { marginBottom: "14px" } },
						(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", "data-reset-mod-theme": "true", onClick: () => runOp("theme-reset", () => modsCall("mods.setActiveTheme", { modId: null, themeId: null })).then((r) => { if (r) onNotice?.({ type: "ok", text: "已恢复插件默认主题色彩" }); }) }, "恢复默认主题色彩")) : null,
					(0, react.createElement)("div", { className: "imqb-modSubHeading" }, (0, react.createElement)("span", null, "静态资源包（assets）")),
					!assetList.length ? (0, react.createElement)("div", { className: "imqb-modSmallHint", style: { marginBottom: "12px" } }, "该模组未声明静态资源包。") :
					(0, react.createElement)("div", { className: "imqb-modChipRow", style: { marginBottom: "10px" } },
						assetList.map((a) => (0, react.createElement)("button", {
							key: a.path, type: "button", className: "imqb-dep-btn", "data-preview-asset": a.path,
							onClick: () => runOp("asset:" + a.path, () => modsCall("mods.readAsset", { id: mod.id, path: a.path })).then((r) => { if (r) setAssetView(r); })
						}, a.label || a.path))),
					!grantedSet.has("assets.read") && assetList.length ? (0, react.createElement)("div", { className: "imqb-modNotice warn", style: { marginBottom: "10px" } }, "预览或导出模组静态资源需要授予 assets.read 权限（可在「权限管理」开启）。") : null,
					assetView ? (0, react.createElement)("div", { className: "imqb-modSectionCard", style: { marginBottom: "14px" } },
						(0, react.createElement)("div", { className: "imqb-modSubHeading" }, (0, react.createElement)("span", null, "资源预览：" + assetView.path)),
						assetView.mime.startsWith("image/") ? (0, react.createElement)("img", { src: assetView.dataUrl, alt: assetView.path, style: { maxWidth: "180px", maxHeight: "180px", borderRadius: "12px" } }) : (0, react.createElement)("pre", { className: "imqb-modMono", style: { whiteSpace: "pre-wrap" } }, (() => { try { return atob(assetView.dataUrl.split(",")[1]); } catch { return "（二进制资源，可导出查看）"; } })()),
						(0, react.createElement)("div", { style: { marginTop: "8px" } },
							(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: () => modsDownloadBase64(assetView.path.split("/").pop(), assetView.dataUrl.split(",")[1]) }, "导出该资源文件"))) : null,
					(0, react.createElement)("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" } },
						(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: () => runOp("readme", () => modsCall("mods.readDoc", { id: mod.id, path: "README.md" })).then((r) => { if (r) setDocText(r.text); else setDocText(""); }) }, "读取模组 README.md"),
						onNotice ? (0, react.createElement)("span", { className: "imqb-modSmallHint" }, "说明文档位于模组目录 README.md / docs/*.md") : null),
					docText ? (0, react.createElement)("pre", { className: "imqb-specPre", style: { marginTop: "10px", maxHeight: "220px" } }, docText) : null) : null,

				section === "manage" ? (0, react.createElement)(react.Fragment, null,
					(0, react.createElement)("div", { className: "imqb-modSectionCard" },
						(0, react.createElement)("div", { className: "imqb-modSubHeading" }, (0, react.createElement)("span", null, "模组目录（可手动改文件后热重载）")),
						(0, react.createElement)("div", { className: "imqb-modSmallHint" }, "模组安装目录："),
						(0, react.createElement)("div", { className: "imqb-modMono", style: { margin: "4px 0 8px", color: "#1E4E8C" } }, mod.dir),
						mod.dataDir ? (0, react.createElement)("div", { className: "imqb-modSmallHint", style: { marginBottom: 8 } }, "独立存储目录（storage.own）：", (0, react.createElement)("span", { className: "imqb-modMono" }, mod.dataDir)) : null,
						(0, react.createElement)("div", { className: "imqb-modCardBtns" },
							(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn imqb-dep-btn--primary", "data-open-mod-dir": "true", onClick: () => runOp("openDir", () => modsCall("mods.openDir", { id: mod.id })).then((r) => { if (r) onNotice?.({ type: r.opened ? "ok" : "info", text: r.message }); }) }, "打开模组目录"),
							mod.dataDir ? (0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: () => runOp("openDataDir", () => modsCall("mods.openDir", { id: mod.id, scope: "data" })).then((r) => { if (r) onNotice?.({ type: r.opened ? "ok" : "info", text: r.message }); }) }, "打开独立数据目录") : null,
							(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: async () => { await modsCopyText(mod.dir); onNotice?.({ type: "ok", text: "已复制模组目录路径" }); } }, "复制目录路径"),
							(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", "data-reload-mod": "true", disabled: Boolean(busyKey), onClick: () => runOp("reload", () => modsCall("mods.reload", { id: mod.id })).then((r) => { if (r) onNotice?.({ type: "ok", text: r.meta?.message || "已从目录重新读取模组文件" }); }) }, "重新读取目录文件")),
						(0, react.createElement)("div", { className: "imqb-modSmallHint", style: { marginTop: "8px" } }, "手动改文件说明：点「打开模组目录」后可在 icons/ 下直接替换图标文件、编辑 mod.json 的文案或主题色。保存后点「重新读取目录文件」即可热更新；手动改入的新增权限默认不会自动授予，需在「权限管理」中确认。")),
					(0, react.createElement)("div", { className: "imqb-modSectionCard" },
						(0, react.createElement)("div", { className: "imqb-modSubHeading" }, (0, react.createElement)("span", null, `版本更新与回滚（当前 v${m.version} · 可回滚快照 ${mod.rollbackCount} 个）`)),
						(0, react.createElement)("div", { className: "imqb-modCardBtns" },
							(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn imqb-dep-btn--primary", onClick: onTriggerImport }, "选择新 zip 更新模组"),
							(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", disabled: mod.rollbackCount === 0 || Boolean(busyKey), "data-detail-rollback": "true", onClick: () => setConfirmOp({ type: "rollback" }) }, mod.rollbackCount > 0 ? `回滚到上一版本（可回滚 ${mod.rollbackCount} 次）` : "暂无可回滚快照")),
						(0, react.createElement)("div", { className: "imqb-modSmallHint", style: { marginTop: "8px" } }, "同 id 导入新版本时会自动提示更新与冲突信息，并将旧版本完整快照到 .versions/ 目录（最多保留 3 份）。")),
					(0, react.createElement)("div", { className: "imqb-modSectionCard", style: { borderColor: "#F6D4D0" } },
						(0, react.createElement)("div", { className: "imqb-modSubHeading" }, (0, react.createElement)("span", { style: { color: "#B42318" } }, "卸载模组")),
						(0, react.createElement)("div", { className: "imqb-modSmallHint", style: { marginBottom: "8px" } }, "卸载会移除模组目录、回滚快照和模组自己的配置文件；可随时重新导入 zip 安装。"),
						(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn is-danger", "data-detail-uninstall": "true", onClick: () => { setKeepData(false); setConfirmOp({ type: "uninstall" }); } }, "卸载此模组"))) : null,

				replaceDraft ? (0, react.createElement)(ModDialog, {
					title: `替换图标预览 · ${replaceDraft.slot}`,
					subtitle: `模组「${m.name}」的槽位「${replaceDraft.slot}」将使用你本地选择的新图标。确认前不会写入磁盘。`,
					testId: "icon-replace-preview",
					onClose: () => setReplaceDraft(null),
					closeDisabled: busyKey === "do-replace",
					footer: (0, react.createElement)(react.Fragment, null,
						(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: () => setReplaceDraft(null) }, "取消"),
						(0, react.createElement)("button", {
							type: "button", className: "imqb-dep-btn imqb-dep-btn--primary", "data-confirm-replace-icon": "true", disabled: busyKey === "do-replace",
							onClick: async () => {
								const d = replaceDraft;
								const r = await runOp("do-replace", () => modsCall("mods.replaceIcon", { id: mod.id, slot: d.slot, filename: d.filename, dataBase64: d.dataBase64, confirm: true }));
								if (r) { setReplaceDraft(null); onNotice?.({ type: "ok", text: r.meta?.message || "图标已替换" }); }
							}
						}, "确认替换并生效"))
				},
					(0, react.createElement)("div", { className: "imqb-replaceCompare" },
						(0, react.createElement)("div", { className: "imqb-iconItemCard" },
							(0, react.createElement)("div", { className: "imqb-modSmallHint" }, "替换前预览"),
							(0, react.createElement)("div", { className: "imqb-iconPreviewStage" }, (() => {
								const curIt = mod.iconItems?.find((x) => x.slot === replaceDraft.slot);
								return curIt ? (0, react.createElement)("img", { src: curIt.dataUrl, alt: "替换前" }) : (0, react.createElement)("span", { className: "imqb-modSmallHint" }, "当前无图标");
							})())),
						(0, react.createElement)("div", { className: "imqb-iconItemCard" },
							(0, react.createElement)("div", { className: "imqb-modSmallHint" }, "替换后新图标预览"),
							(0, react.createElement)("div", { className: "imqb-iconPreviewStage", "data-new-icon-preview": "true" }, (0, react.createElement)("img", { src: replaceDraft.previewUrl, alt: "新图标" })))),
					(0, react.createElement)("div", { className: "imqb-modNotice info" }, `新文件名：${replaceDraft.filename} ｜ 大小：${(replaceDraft.dataBase64.length * 3 / 4 / 1024).toFixed(1)} KB。服务器端将再次严格校验格式、像素尺寸与 SVG 安全；若未授予 icons.override 权限，替换文件已保存但需授权后才显示。`)) : null,

				confirmOp ? (0, react.createElement)(ModConfirmOpModal, {
					title: confirmOp.type === "uninstall" ? "确认卸载模组" : confirmOp.type === "rollback" ? "确认回滚模组版本" : "恢复插件默认图标",
					confirmLabel: confirmOp.type === "uninstall" ? "确认卸载" : confirmOp.type === "rollback" ? "确认回滚" : "确认关闭全部覆盖",
					danger: confirmOp.type === "uninstall",
					busy: busyKey === "confirm-op",
					onCancel: () => setConfirmOp(null),
					onConfirm: async () => {
						setBusyKey("confirm-op");
						try {
							if (confirmOp.type === "uninstall") {
								const r = await modsCall("mods.uninstall", { id: mod.id, confirm: true, keepData });
								onNotice?.({ type: "ok", text: `已卸载模组「${m.name}」` });
								setConfirmOp(null); onClose();
							} else if (confirmOp.type === "rollback") {
								const r = await modsCall("mods.rollback", { id: mod.id, confirm: true });
								onNotice?.({ type: "ok", text: r.meta?.message || "已回滚到上一版本" });
								setConfirmOp(null);
							} else {
								await modsCall("mods.resetIcons", { id: mod.id, mode: "plugin-default" });
								onNotice?.({ type: "ok", text: "已关闭本模组全部图标覆盖，界面恢复插件默认图标（模组原文件未删除）" });
								setConfirmOp(null);
							}
						} catch (e) { onNotice?.({ type: "err", text: e?.message || String(e) }); }
						finally { setBusyKey(""); }
					},
					body: confirmOp.type === "uninstall"
						? `即将卸载模组「${m.name}」（v${m.version}）。模组目录、历史回滚快照与模组独立 settings.json 将被删除。此操作不可撤销（除非重新导入原 zip）。`
						: confirmOp.type === "rollback"
							? `将把模组「${m.name}」从当前 v${m.version} 回滚到最近一次升级前的快照。模组配置项保留，已授权权限会自动收敛到旧版本仍声明的权限范围内。`
							: `将关闭本模组对所有图标槽位的覆盖（模组自带文件与手动替换文件都保留在磁盘上，之后重新打开单项开关即可恢复）。`,
					extraCheck: confirmOp.type === "uninstall" ? (0, react.createElement)("label", { style: { display: "flex", gap: "8px", alignItems: "center", fontSize: "12.5px", color: "#405675" } },
						(0, react.createElement)("input", { type: "checkbox", className: "imqb-permCheckbox", checked: keepData, onChange: (e) => setKeepData(e.target.checked) }),
						"保留模组独立数据目录（mods-data/" + mod.id + "）") : null
				}) : null);
		}

		function ModSpecViewerModal({ onClose }) {
			const [docName, setDocName] = (0, react.useState)("README.md");
			const [content, setContent] = (0, react.useState)("");
			const [loading, setLoading] = (0, react.useState)(false);
			const [err, setErr] = (0, react.useState)("");
			const [exporting, setExporting] = (0, react.useState)(false);
			const loadDoc = async (name) => {
				setDocName(name); setLoading(true); setErr("");
				try {
					const r = await modsCall("mods.specDoc", { name }, 20000);
					setContent(r.content || "");
				} catch (e) { setErr(e?.message || String(e)); setContent(""); }
				finally { setLoading(false); }
			};
			(0, react.useEffect)(() => { loadDoc("README.md"); }, []);
			const exportRepo = async () => {
				setExporting(true); setErr("");
				try {
					const r = await modsCall("mods.exportSpecRepo", {}, 60000);
					modsDownloadBase64(r.filename, r.dataBase64);
				} catch (e) { setErr(e?.message || String(e)); }
				finally { setExporting(false); }
			};
			return (0, react.createElement)(ModDialog, {
				title: "模组规范 · dsh-qqbot-ultra-skin 同源文档",
				subtitle: "与官方开源规范仓库字节级同源的离线文档副本，不访问任何外部网站也能阅读、下载。",
				wide: true,
				testId: "spec-viewer",
				onClose,
				footer: (0, react.createElement)(react.Fragment, null,
					(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: async () => { await modsCopyText(content); } }, "复制当前文档"),
					(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: () => modsDownloadText(docName.endsWith(".md") ? docName : "mod.schema.json", content) }, "下载当前文档"),
					(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn imqb-dep-btn--primary", "data-export-spec-repo": "true", disabled: exporting, onClick: exportRepo }, exporting ? "正在打包…" : "导出完整规范仓库 zip"),
					(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: onClose }, "关闭"))
			},
				(0, react.createElement)("div", { className: "imqb-modNotice info" },
					(0, react.createElement)("div", null,
						(0, react.createElement)("strong", null, "开源范围说明："),
						"① 主项目 dsh-qqbot-ultra 已开源；② 模组导入与扩展机制、模组规范、示例模组、模组模板全部开源（GitHub 账号 xbydx 下独立仓库 dsh-qqbot-ultra-skin）；",
						"③ 当前支持扩展点：icons（图标覆盖）、tabs（新增选项卡）、themes（主题色系扩展）、settings（模组独立配置项）、assets（静态资源包）与 storage.own（模组独立存储配额）；",
						"④ 二次开发参与：查阅左侧 README、CONTRIBUTING 与 MOD_SPEC，修改规范后同步插件内嵌 bundled/ 副本并向仓库提交 PR。")),
				err ? (0, react.createElement)("div", { className: "imqb-modNotice err" }, err) : null,
				(0, react.createElement)("div", { className: "imqb-specLayout" },
					(0, react.createElement)("div", { className: "imqb-specNav", role: "tablist" },
						MODS_SPEC_DOC_LIST.map((d) => (0, react.createElement)("button", {
							key: d.name, type: "button", role: "tab", "aria-selected": docName === d.name ? "true" : "false",
							className: "imqb-specNavBtn" + (docName === d.name ? " is-active" : ""),
							"data-spec-doc": d.name,
							onClick: () => loadDoc(d.name)
						}, d.label))),
					(0, react.createElement)("pre", { className: "imqb-specPre", "data-spec-content": docName }, loading ? "正在读取内置规范文档…" : content)));
		}

		function ModWorkshopPanel({ onNotice }) {
			const [modType, setModType] = (0, react.useState)("icon");
			const [modName, setModName] = (0, react.useState)("");
			const [modId, setModId] = (0, react.useState)("");
			const [author, setAuthor] = (0, react.useState)("");
			const [version, setVersion] = (0, react.useState)("1.0.0");
			const [targets, setTargets] = (0, react.useState)("");
			const [description, setDescription] = (0, react.useState)("");
			const [fieldErrs, setFieldErrs] = (0, react.useState)({});
			const [genBusy, setGenBusy] = (0, react.useState)(false);
			const [current, setCurrent] = (0, react.useState)(null);
			const [previewMode, setPreviewMode] = (0, react.useState)("raw");
			const [showDraft, setShowDraft] = (0, react.useState)(false);
			const [copiedFlag, setCopiedFlag] = (0, react.useState)(false);
			const [history, setHistory] = (0, react.useState)([]);
			const [clearConfirm, setClearConfirm] = (0, react.useState)(false);

			const loadHistory = async () => {
				try { const r = await modsCall("mods.workshopHistory", {}, 15000); setHistory(r.history || []); } catch { /* 保持空列表 */ }
			};
			(0, react.useEffect)(() => { loadHistory(); }, []);

			const doGenerate = async () => {
				const errs = {};
				if (!description.trim()) errs.description = "请先描述你想要的模组（必填，多行文本）";
				if (modId.trim() && !/^[a-z0-9][a-z0-9-]{1,62}$/.test(modId.trim().toLowerCase().replace(/[\s_]+/g, "-"))) errs.modId = "模组 ID 需为 2~64 位小写字母、数字或连字符（可留空自动推导）";
				if (!/^\d+\.\d+\.\d+$/.test(version.trim())) errs.version = "版本号格式应为 x.y.z（例如 1.0.0）";
				setFieldErrs(errs);
				if (Object.keys(errs).length) return;
				setGenBusy(true);
				try {
					const r = await modsCall("mods.workshopGenerate", {
						description: description.trim(), modType, modName: modName.trim(), modId: modId.trim(),
						author: author.trim(), targets: targets.trim(), version: version.trim()
					}, 20000);
					setCurrent(r.record);
					setHistory(r.history || []);
					setShowDraft(false);
					onNotice?.({ type: "ok", text: "已按内置规范模板离线生成《模组需求单》（0 Token、不联网），可复制或下载 .md 交给智能体实现" });
				} catch (e) {
					onNotice?.({ type: "err", text: e?.message || String(e) });
				} finally { setGenBusy(false); }
			};
			const copyMarkdown = async (md) => {
				const okC = await modsCopyText(md || "");
				if (okC) {
					setCopiedFlag(true);
					setTimeout(() => setCopiedFlag(false), 2200);
					onNotice?.({ type: "ok", text: "《模组需求单》Markdown 已复制到剪贴板，可直接粘贴给编码智能体或对话框机器人" });
				} else {
					onNotice?.({ type: "warn", text: "浏览器剪贴板接口受限，请使用「下载 .md」保存后发送给智能体" });
				}
			};
			const types = [
				{ id: "icon", label: "图标包" },
				{ id: "tab", label: "新增选项卡" },
				{ id: "theme", label: "主题" },
				{ id: "mixed", label: "综合" }
			];

			return (0, react.createElement)(react.Fragment, null,
				(0, react.createElement)("div", { className: "imqb-workshopGrid" },
					(0, react.createElement)("div", { className: "imqb-modSectionCard", "data-workshop-form": "true" },
						(0, react.createElement)("div", { className: "imqb-modSubHeading" },
							(0, react.createElement)("span", null, "工坊 · 描述你想要的模组"),
							(0, react.createElement)("span", { className: "imqb-modChip ok" }, "纯模板离线 · 0 Token")),
						(0, react.createElement)("div", { style: { display: "flex", flexDirection: "column", gap: "12px" } },
							(0, react.createElement)("div", null,
								(0, react.createElement)("span", { className: "imqb-fieldLabel" }, "模组类型（可选，默认图标包）"),
								(0, react.createElement)("div", { className: "imqb-workshopTypePills", role: "group", "aria-label": "模组类型" },
									types.map((t) => (0, react.createElement)("button", {
										key: t.id, type: "button", "data-workshop-type": t.id,
										className: "imqb-workshopTypeBtn" + (modType === t.id ? " is-active" : ""),
										onClick: () => setModType(t.id)
									}, t.label)))),
							(0, react.createElement)("div", null,
								(0, react.createElement)("label", { className: "imqb-fieldLabel" }, "模组名称（可选）"),
								(0, react.createElement)("input", { type: "text", className: "imqb-fieldInput", placeholder: "例如：星空猫咪图标包", value: modName, onChange: (e) => setModName(e.target.value) })),
							(0, react.createElement)("div", null,
								(0, react.createElement)("label", { className: "imqb-fieldLabel" }, "模组 ID（可选，小写英文/数字/连字符）"),
								(0, react.createElement)("input", { type: "text", "aria-invalid": fieldErrs.modId ? "true" : "false", className: "imqb-fieldInput" + (fieldErrs.modId ? " is-invalid" : ""), placeholder: "留空则根据类型与描述自动推导", value: modId, onChange: (e) => { setModId(e.target.value); setFieldErrs((p) => ({ ...p, modId: "" })); } }),
								fieldErrs.modId ? (0, react.createElement)("div", { className: "imqb-fieldError" }, fieldErrs.modId) : null),
							(0, react.createElement)("div", { style: { display: "grid", gridTemplateColumns: "minmax(0,1fr) 110px", gap: "10px" } },
								(0, react.createElement)("div", null,
									(0, react.createElement)("label", { className: "imqb-fieldLabel" }, "作者（可选）"),
									(0, react.createElement)("input", { type: "text", className: "imqb-fieldInput", placeholder: "你的名字或昵称", value: author, onChange: (e) => setAuthor(e.target.value) })),
								(0, react.createElement)("div", null,
									(0, react.createElement)("label", { className: "imqb-fieldLabel" }, "版本号"),
									(0, react.createElement)("input", { type: "text", "aria-invalid": fieldErrs.version ? "true" : "false", className: "imqb-fieldInput" + (fieldErrs.version ? " is-invalid" : ""), value: version, onChange: (e) => { setVersion(e.target.value); setFieldErrs((p) => ({ ...p, version: "" })); } })),
								fieldErrs.version ? (0, react.createElement)("div", { className: "imqb-fieldError", style: { gridColumn: "1 / -1", marginTop: "-6px" } }, fieldErrs.version) : null),
							(0, react.createElement)("div", null,
								(0, react.createElement)("label", { className: "imqb-fieldLabel" }, "目标图标 / 目标功能（可选）"),
								(0, react.createElement)("textarea", { rows: 2, className: "imqb-fieldInput", style: { resize: "vertical" }, placeholder: "例如：机器人头像 bot-avatar、模组角标 nav-mods；或新选项卡的用途", value: targets, onChange: (e) => setTargets(e.target.value) })),
							(0, react.createElement)("div", null,
								(0, react.createElement)("label", { className: "imqb-fieldLabel" }, "你想要的模组描述 *"),
								(0, react.createElement)("textarea", { rows: 5, "aria-label": "你想要的模组描述", "aria-invalid": fieldErrs.description ? "true" : "false", "data-workshop-desc": "true", className: "imqb-fieldInput" + (fieldErrs.description ? " is-invalid" : ""), style: { resize: "vertical" }, placeholder: "用自己的话描述：想要什么风格、用在哪些地方、希望有什么效果……", value: description, onChange: (e) => { setDescription(e.target.value); setFieldErrs((p) => ({ ...p, description: "" })); } }),
								fieldErrs.description ? (0, react.createElement)("div", { className: "imqb-fieldError", role: "alert" }, fieldErrs.description) : null),
							(0, react.createElement)("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" } },
								(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn imqb-dep-btn--primary", "data-workshop-generate": "true", disabled: genBusy, onClick: doGenerate }, genBusy ? "正在生成…" : "生成模组需求单"),
								(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: () => { setDescription("想要一套梦幻星空猫咪主题的图标包，把机器人头像换成戴星星项圈的布偶猫，把模组与工坊的栏目角标换成小星星，再送一套低饱和星空蓝紫配色。"); setModName("星空猫咪头像包"); setTargets("bot-avatar、nav-mods"); setModType("icon"); setFieldErrs({}); } }, "填入示例描述")),
							(0, react.createElement)("div", { className: "imqb-modSmallHint" }, "模板文件内置在插件 lib/extras/mods/templates/MOD_REQUEST.md 中，不依赖外部服务；即使完全断网也能即时生成结构化 Markdown 需求单。"))),

					(0, react.createElement)("div", { className: "imqb-modSectionCard", "data-workshop-preview-card": "true" },
						(0, react.createElement)("div", { className: "imqb-modSubHeading" },
							(0, react.createElement)("span", null, current ? current.title : "《模组需求单》Markdown 预览"),
							current ? (0, react.createElement)("div", { style: { display: "flex", gap: "6px", flexWrap: "wrap" } },
								(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: () => setPreviewMode((p) => p === "raw" ? "rendered" : "raw") }, previewMode === "raw" ? "切换排版视图" : "查看 Markdown 原文"),
								(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", "data-copy-markdown": "true", onClick: () => copyMarkdown(current.markdown) }, copiedFlag ? "已复制 ✓" : "复制 Markdown"),
								(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn imqb-dep-btn--green", "data-download-md": "true", onClick: () => { modsDownloadText(`${current.modId}-模组需求单.md`, current.markdown); onNotice?.({ type: "ok", text: "已开始下载《模组需求单》.md 文件" }); } }, "下载 .md")) : null),
						!current ? (0, react.createElement)("div", { className: "imqb-modEmpty", style: { padding: "42px 18px" } },
							(0, react.createElement)("div", { className: "imqb-modEmptyTitle" }, "还没有生成《模组需求单》"),
							(0, react.createElement)("div", { style: { fontSize: "12.5px", lineHeight: 1.8 } },
								"填写左侧描述后点击「生成模组需求单」，将自动生成包含以下 7 部分的标准化 Markdown：",
								(0, react.createElement)("div", { style: { textAlign: "left", maxWidth: "440px", margin: "10px auto 0" } },
									"1. 模组基本信息（id / 名称 / 版本 / 作者 / 简介）", (0, react.createElement)("br"),
									"2. 需求描述与功能清单", (0, react.createElement)("br"),
									"3. 使用的扩展点与申请的权限", (0, react.createElement)("br"),
									"4. 目录结构、文件清单与 mod.json 草案", (0, react.createElement)("br"),
									"5. 图标 / 资源规格（尺寸、格式、命名）", (0, react.createElement)("br"),
									"6. 验收标准", (0, react.createElement)("br"),
									"7. 给智能体/开发者的严格实现指令"))) : (0, react.createElement)(react.Fragment, null,
							(0, react.createElement)("div", { className: "imqb-modNotice info", style: { marginBottom: "10px" }, "data-workshop-guide": "true" },
								(0, react.createElement)("div", null, (0, react.createElement)("strong", null, "下一步怎么用："), "点击上方「复制 Markdown」或「下载 .md」，把这份需求单发给编码智能体（如 Codex、Claude Code）或对话框里的机器人，要求它严格按 dsh-qqbot-ultra-skin 规范生成可导入的 zip 模组；拿到 zip 后回到本页「已安装模组 → 导入模组」即可完成安装。")),
							previewMode === "raw"
								? (0, react.createElement)("pre", { className: "imqb-mdPreviewBox", "data-workshop-markdown": "true" }, current.markdown)
								: (0, react.createElement)("div", { className: "imqb-mdPreviewBox is-rendered" }, renderModMarkdownSafe(current.markdown)),
							(0, react.createElement)("div", { style: { marginTop: "10px" } },
								(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: () => setShowDraft((s) => !s) }, showDraft ? "收起 mod.json 草案" : "单独查看 / 复制 mod.json 草案")),
							showDraft ? (0, react.createElement)("div", { style: { marginTop: "8px" } },
								(0, react.createElement)("pre", { className: "imqb-mdPreviewBox", style: { maxHeight: "260px" } }, JSON.stringify(current.draftManifest, null, 2)),
								(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", style: { marginTop: "6px" }, onClick: async () => { await modsCopyText(JSON.stringify(current.draftManifest, null, 2)); onNotice?.({ type: "ok", text: "mod.json 草案已复制" }); } }, "复制 mod.json 草案")) : null))),

				(0, react.createElement)("div", { className: "imqb-modSectionCard", "data-workshop-history-card": "true" },
					(0, react.createElement)("div", { className: "imqb-modSubHeading" },
						(0, react.createElement)("span", null, `最近生成记录（${history.length} / 20）`),
						history.length ? (0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: () => setClearConfirm(true) }, "清空记录") : null),
					!history.length ? (0, react.createElement)("div", { className: "imqb-modSmallHint" }, "生成过的《模组需求单》会自动保留最近 20 条在这里，支持随时回看与再次复制（保存在本地模组目录，不联网）。") :
					(0, react.createElement)("div", { style: { display: "flex", flexDirection: "column", gap: "8px" } },
						history.map((h) => (0, react.createElement)("div", { key: h.id, className: "imqb-historyItem", "data-workshop-history-item": h.id },
							(0, react.createElement)("div", { style: { minWidth: 0 } },
								(0, react.createElement)("div", { style: { fontWeight: 600, fontSize: "13px", color: "#1E2F48", overflowWrap: "anywhere" } }, h.title),
								(0, react.createElement)("div", { className: "imqb-modSmallHint" }, `${modFormatTime(h.createdAt)} ｜ ID：${h.modId}`)),
							(0, react.createElement)("div", { className: "imqb-historyBtns" },
								(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", "data-history-recall": h.id, onClick: () => { setCurrent(h); setShowDraft(false); onNotice?.({ type: "info", text: `已回看 ${modFormatTime(h.createdAt)} 的《模组需求单》` }); } }, "回看"),
								(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: () => copyMarkdown(h.markdown) }, "再次复制"),
								(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn is-danger", onClick: async () => { const r = await modsCall("mods.workshopHistoryDelete", { id: h.id }); setHistory(r.history || []); } }, "删除")))))),

				clearConfirm ? (0, react.createElement)(ModConfirmOpModal, {
					title: "清空全部工坊生成记录",
					body: `确定清空全部 ${history.length} 条最近生成记录吗？已下载到电脑的 .md 文件不受影响。`,
					confirmLabel: "确认清空",
					danger: true,
					busy: false,
					onCancel: () => setClearConfirm(false),
					onConfirm: async () => {
						try { const r = await modsCall("mods.workshopHistoryClear", { confirm: true }); setHistory(r.history || []); setClearConfirm(false); }
						catch (e) { onNotice?.({ type: "err", text: e?.message || String(e) }); }
					}
				}) : null);
		}

		/** 顶部模组选项卡横条：仅当已启用模组贡献了 tabs 扩展点时出现，不影响 QQ_THEME_NAV 主栏目结构 */
		function ModTabsBar({ activeTheme, onSelect }) {
			const snap = useModContributions();
			const tabs = snap.effective.tabs || [];
			if (!tabs.length) return null;
			return (0, react.createElement)("div", { className: "imqb-modTabsBar", "data-mod-tabs-bar": "true", role: "navigation", "aria-label": "模组新增的选项卡" },
				(0, react.createElement)("span", { className: "imqb-modTabsLabel" }, "模组选项卡"),
				tabs.map((tab) => {
					const themeId = "modtab:" + tab.key;
					const isActive = activeTheme === themeId;
					return (0, react.createElement)("button", {
						key: tab.key, type: "button",
						className: "imqb-quicknav-btn imqb-modTabBtn" + (isActive ? " is-active" : ""),
						"aria-current": isActive ? "page" : void 0,
						"data-mod-tab-btn": tab.key,
						title: `来自模组「${tab.modName}」的新增选项卡：${tab.title}`,
						onClick: () => onSelect(themeId)
					}, tab.title);
				}));
		}

		/** ThemeHero 栏目标题前的模组图标角标（icons 扩展点 nav-<栏目id> 槽位），无覆盖时不渲染 */
		function ModNavIconBadge({ navId }) {
			const snap = useModContributions();
			const icon = snap.effective.icons ? snap.effective.icons["nav-" + navId] : null;
			if (!icon || !icon.dataUrl) return null;
			return (0, react.createElement)("img", { className: "imqb-modTitleBadgeImg", "data-mod-nav-badge": navId, src: icon.dataUrl, alt: "", "aria-hidden": "true" });
		}

		function ModsAndWorkshopRoot() {
			useModsUiStyles();
			const snap = useModContributions();
			const [subTab, setSubTab] = (0, react.useState)("installed");
			const [notice, setNotice] = (0, react.useState)(null);
			const [importPreview, setImportPreview] = (0, react.useState)(null);
			const [importBusy, setImportBusy] = (0, react.useState)(false);
			const [detailState, setDetailState] = (0, react.useState)(null); // { id, section }
			const [showSpec, setShowSpec] = (0, react.useState)(false);
			const [quickConfirm, setQuickConfirm] = (0, react.useState)(null); // { type, mod }
			const importInputRef = (0, react.useRef)(null);
			const mods = snap.mods;
			const onNotice = (n) => setNotice({ ...n, ts: Date.now() });

			const handleZipFile = async (file) => {
				if (!file) return;
				setNotice(null);
				const isZip = /\.zip$/i.test(file.name) || file.type === "application/zip" || file.type === "application/x-zip-compressed";
				if (!isZip) { onNotice({ type: "err", text: "请选择 .zip 格式的模组压缩包" }); return; }
				if (file.size > 40 * 1024 * 1024) { onNotice({ type: "err", text: "模组压缩包超过 40 MB 上限" }); return; }
				setImportBusy(true);
				try {
					const b64 = await modsReadFileBase64(file);
					const pv = await modsCall("mods.inspectZip", { filename: file.name, dataBase64: b64 }, 90000);
					setImportPreview(pv);
				} catch (e) {
					onNotice({ type: "err", text: "模组包解析/安全校验未通过：" + (e?.message || String(e)) });
				} finally { setImportBusy(false); }
			};

			const triggerImportPicker = () => {
				if (importInputRef.current) { importInputRef.current.value = ""; importInputRef.current.click(); }
			};

			const downloadExample = async (b) => {
				try {
					const r = await modsCall("mods.exportExample", { exampleDir: b.exampleDir }, 30000);
					modsDownloadBase64(r.filename, r.dataBase64);
					onNotice({ type: "ok", text: `已导出官方示例「${b.zipName}」，可点击「导入模组」立即体验` });
				} catch (e) { onNotice({ type: "err", text: e?.message || String(e) }); }
			};
			const downloadTemplate = async () => {
				try {
					const r = await modsCall("mods.exportTemplate", {}, 30000);
					modsDownloadBase64(r.filename, r.dataBase64);
					onNotice({ type: "ok", text: `已下载模组模板压缩包「${r.filename}」` });
				} catch (e) { onNotice({ type: "err", text: e?.message || String(e) }); }
			};

			const contribSummary = (m) => {
				// 模组贡献声明位于 manifest.contributes（兼容部分旧字段直接挂在条目上的情况）
				const c = (m.manifest && m.manifest.contributes) || m.contributes || {};
				const parts = [];
				const ic = Object.keys(c.icons || {}).length;
				if (ic) parts.push(`图标 ×${ic}`);
				if (c.tabs?.length) parts.push(`选项卡 ×${c.tabs.length}`);
				if (c.themes?.length) parts.push(`主题 ×${c.themes.length}`);
				if (c.settings?.fields?.length) parts.push(`配置项 ×${c.settings.fields.length}`);
				if (c.assets?.length) parts.push(`资源 ×${c.assets.length}`);
				return parts.length ? parts : ["无扩展点"];
			};

			return (0, react.createElement)("div", { className: "imqb-mods", "data-mods-root": "true" },
				(0, react.createElement)("input", { ref: importInputRef, type: "file", accept: ".zip,application/zip", style: { display: "none" }, "data-import-zip-input": "true", onChange: (e) => handleZipFile(e.target.files?.[0]) }),
				(0, react.createElement)("div", { className: "imqb-modsTopBar" },
					(0, react.createElement)("div", { className: "imqb-modsSubTabs", role: "tablist", "aria-label": "模组与工坊子区域" },
						(0, react.createElement)("button", { type: "button", role: "tab", "aria-selected": subTab === "installed" ? "true" : "false", "data-mods-subtab": "installed", className: "imqb-modsSubBtn" + (subTab === "installed" ? " is-active" : ""), onClick: () => setSubTab("installed") },
							"已安装模组", (0, react.createElement)("span", { className: "imqb-modsCountPill" }, mods.length)),
						(0, react.createElement)("button", { type: "button", role: "tab", "aria-selected": subTab === "workshop" ? "true" : "false", "data-mods-subtab": "workshop", className: "imqb-modsSubBtn" + (subTab === "workshop" ? " is-active" : ""), onClick: () => setSubTab("workshop") }, "工坊")),
					(0, react.createElement)("div", { className: "imqb-modsActions" },
						(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn imqb-dep-btn--primary", "data-import-mod-btn": "true", disabled: importBusy, onClick: triggerImportPicker }, importBusy ? "解析校验中…" : "＋ 导入模组"),
						(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", "data-open-spec-btn": "true", onClick: () => setShowSpec(true) }, "模组规范"),
						(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: () => refreshModsShared().then(() => onNotice({ type: "ok", text: "已刷新模组列表与生效状态" })) }, "刷新"))),

				notice ? (0, react.createElement)("div", { className: "imqb-modNotice " + (notice.type === "err" ? "err" : notice.type === "warn" ? "warn" : notice.type === "ok" ? "ok" : "info"), role: notice.type === "err" ? "alert" : "status", "data-mods-notice": notice.type },
					(0, react.createElement)("div", { style: { flex: 1 } }, notice.text),
					(0, react.createElement)("button", { type: "button", onClick: () => setNotice(null), style: { border: 0, background: "transparent", cursor: "pointer", fontSize: "14px", color: "inherit" }, "aria-label": "关闭提示" }, "×")) : null,
				snap.error ? (0, react.createElement)("div", { className: "imqb-modNotice err" }, `读取模组状态失败：${snap.error}（若刚升级插件，请彻底重启 DeepSeek Harness 使模组后端接口生效）`) : null,

				snap.effective.iconConflicts && snap.effective.iconConflicts.length ? (0, react.createElement)("div", { className: "imqb-modNotice warn", "data-icon-conflict-banner": "true" },
					(0, react.createElement)("div", { style: { flex: 1 } },
						(0, react.createElement)("strong", null, "图标槽位覆盖冲突提示："),
						snap.effective.iconConflicts.map((cf) => `槽位「${cf.slot}」被 ${cf.candidates.length} 个已启用模组同时声明，当前由 #${cf.winnerModId} 生效（竞争方：${cf.contenders.filter((t) => !t.startsWith(String(cf.winnerModId))).join("、") || "见模组详情"}）`).join("；"),
						"。可在详情「图标管理」中关闭其中一方的单项开关来消除冲突。")) : null,

				subTab === "installed" ? (0, react.createElement)(react.Fragment, null,
					(0, react.createElement)("div", { className: "imqb-modGuide" },
						(0, react.createElement)("div", { className: "imqb-modGuideText" },
							(0, react.createElement)("strong", null, "三步玩转模组生态："), "① 点下方「下载官方示例 zip」或直接拿其他玩家制作的 zip → ② 点「导入模组」核对权限并确认安装 → ③ 在详情里替换图标、管理权限，或去「工坊」生成需求单交给智能体定制。"),
						(0, react.createElement)("div", { className: "imqb-modCardBtns" },
							(snap.bundledExamples || [{ exampleDir: "starry-icon-pack", zipName: "星光图标包示例" }, { exampleDir: "hello-workshop-tab", zipName: "星光手账选项卡示例" }]).map((b) => (0, react.createElement)("button", {
								key: b.exampleDir, type: "button", className: "imqb-dep-btn", "data-download-example": b.exampleDir,
								onClick: () => downloadExample(b)
							}, "下载示例：" + (b.exampleDir === "starry-icon-pack" ? "图标包 zip" : b.exampleDir === "hello-workshop-tab" ? "新增选项卡 zip" : b.zipName))),
							(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", "data-download-template": "true", onClick: downloadTemplate }, "下载模组模板"))),

					!snap.loaded ? (0, react.createElement)("div", { className: "imqb-modEmpty" }, "正在读取模组列表…") :
					!mods.length ? (0, react.createElement)("div", { className: "imqb-modEmpty", "data-mods-empty": "true" },
						(0, react.createElement)("div", { className: "imqb-modEmptyTitle" }, "还没有安装模组"),
						(0, react.createElement)("div", { style: { marginBottom: "12px", fontSize: "12.5px" } }, "模组为纯声明式 zip 包，不执行任何脚本；首次安装需逐项授权权限，数据独立目录隔离。"),
						(0, react.createElement)("div", { style: { display: "flex", gap: "8px", justifyContent: "center", flexWrap: "wrap" } },
							(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn imqb-dep-btn--primary", onClick: triggerImportPicker }, "导入第一个模组 zip"),
							(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: () => setSubTab("workshop") }, "去工坊生成需求单"))) :
					(0, react.createElement)("div", { className: "imqb-modGrid", "data-mod-cards-grid": "true" },
						mods.map((m) => {
							const firstIcon = m.iconItems?.[0]?.dataUrl;
							return (0, react.createElement)("div", { key: m.id, className: "imqb-modCard" + (m.enabled ? " is-enabled" : ""), "data-mod-card": m.id },
								(0, react.createElement)("div", { className: "imqb-modCardHead" },
									(0, react.createElement)("div", { className: "imqb-modAvatarBox" }, firstIcon ? (0, react.createElement)("img", { src: firstIcon, alt: m.manifest.name }) : (m.manifest.name || "模").slice(0, 1)),
									(0, react.createElement)("div", { style: { flex: 1, minWidth: 0 } },
										(0, react.createElement)("div", { className: "imqb-modCardTitle" }, m.manifest.name, (0, react.createElement)("span", { className: "imqb-modVerTag" }, "v" + m.manifest.version)),
										(0, react.createElement)("div", { className: "imqb-modAuthor" }, `作者：${m.manifest.author}`)),
									(0, react.createElement)("span", { className: "imqb-modStatusPill " + (m.enabled ? "on" : "off") }, m.enabled ? "运行中" : "已停用")),
								(0, react.createElement)("div", { className: "imqb-modDesc" }, m.manifest.description),
								(0, react.createElement)("div", { className: "imqb-modChipRow" },
									contribSummary(m).map((s) => (0, react.createElement)("span", { key: s, className: "imqb-modChip" }, s)),
									m.missingPermissions?.length ? (0, react.createElement)("span", { className: "imqb-modChip warn", title: m.missingPermissions.join(", ") }, `${m.missingPermissions.length} 项权限未授予`) : (0, react.createElement)("span", { className: "imqb-modChip ok" }, "权限已按项授权")),
								(0, react.createElement)("div", { className: "imqb-modCardFoot" },
									(0, react.createElement)("div", { className: "imqb-modSwitchWrap" },
										(0, react.createElement)(ModsSwitch, {
											checked: m.enabled, label: `启用模组 ${m.manifest.name}`,
											onChange: (v) => modsCall("mods.setEnabled", { id: m.id, enabled: v }).then(() => onNotice({ type: "ok", text: `已${v ? "启用" : "停用"}模组「${m.manifest.name}」，扩展效果已实时同步` })).catch((e) => onNotice({ type: "err", text: e?.message || String(e) }))
										}),
										(0, react.createElement)("span", null, m.enabled ? "已启用" : "启用")),
									(0, react.createElement)("div", { className: "imqb-modCardBtns" },
										(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn imqb-dep-btn--primary", "data-mod-detail-btn": m.id, onClick: () => setDetailState({ id: m.id, section: "icons" }) }, "详情"),
										(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", "data-mod-perms-btn": m.id, onClick: () => setDetailState({ id: m.id, section: "perms" }) }, "权限管理"),
										m.rollbackCount > 0 ? (0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: () => setQuickConfirm({ type: "rollback", mod: m }) }, "回滚") : null,
										(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: triggerImportPicker, title: "选择新的 zip 覆盖更新此模组（需保持 mod.json 的 id 相同）" }, "更新"),
										(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn is-danger", "data-mod-uninstall-btn": m.id, onClick: () => setQuickConfirm({ type: "uninstall", mod: m }) }, "卸载"))));
						}))) : null,

				subTab === "workshop" ? (0, react.createElement)(ModWorkshopPanel, { onNotice }) : null,

				importPreview ? (0, react.createElement)(ModImportConfirmModal, {
					preview: importPreview,
					onClose: () => setImportPreview(null),
					onInstalled: (res) => {
						setImportPreview(null);
						let text = res.meta?.message || "模组已安装";
						if (res.meta?.pendingPermissions?.length) text += `。提示：未授予 ${res.meta.pendingPermissions.join("、")} 权限，可在详情「权限管理」随时授权`;
						onNotice({ type: res.meta?.pendingPermissions?.length ? "warn" : "ok", text });
						setSubTab("installed");
					}
				}) : null,

				detailState ? (0, react.createElement)(ModDetailModal, {
					key: detailState.id + ":" + detailState.section,
					modId: detailState.id,
					initialSection: detailState.section,
					onClose: () => setDetailState(null),
					onNotice,
					onOpenSpec: () => setShowSpec(true),
					onTriggerImport: triggerImportPicker
				}) : null,

				showSpec ? (0, react.createElement)(ModSpecViewerModal, { onClose: () => setShowSpec(false) }) : null,

				quickConfirm ? (0, react.createElement)(ModConfirmOpModal, {
					title: quickConfirm.type === "uninstall" ? `确认卸载「${quickConfirm.mod.manifest.name}」` : `确认回滚「${quickConfirm.mod.manifest.name}」`,
					body: quickConfirm.type === "uninstall"
						? `将删除模组目录、回滚快照与模组配置（版本 v${quickConfirm.mod.manifest.version}）。`
						: `将把模组从 v${quickConfirm.mod.manifest.version} 回滚到上一次升级前的版本快照。`,
					confirmLabel: quickConfirm.type === "uninstall" ? "确认卸载" : "确认回滚",
					danger: quickConfirm.type === "uninstall",
					busy: false,
					onCancel: () => setQuickConfirm(null),
					onConfirm: async () => {
						try {
							if (quickConfirm.type === "uninstall") {
								await modsCall("mods.uninstall", { id: quickConfirm.mod.id, confirm: true });
								onNotice({ type: "ok", text: `已卸载模组「${quickConfirm.mod.manifest.name}」` });
							} else {
								const r = await modsCall("mods.rollback", { id: quickConfirm.mod.id, confirm: true });
								onNotice({ type: "ok", text: r.meta?.message || "已回滚模组版本" });
							}
							setQuickConfirm(null);
						} catch (e) { onNotice({ type: "err", text: e?.message || String(e) }); setQuickConfirm(null); }
					}
				}) : null);
		}

		// ══════════════ v0.55.0：课程表多方案网格编辑器（实用增强与远控 → 课表 / 日历提醒） ══════════════
		const TIMETABLE_UI_CSS = `
.imqb-ttWrap { display: flex; flex-direction: column; gap: 12px; width: 100%; max-width: 100%; min-width: 0; padding: 14px; border: 1px solid #E6EEF7; border-radius: 20px; background: #FFFFFF; box-shadow: 0 8px 28px -24px rgba(13,55,95,.2); box-sizing: border-box; }
.imqb-ttWrap *, .imqb-ttWrap *::before, .imqb-ttWrap *::after { box-sizing: border-box; }
.imqb-ttHead { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.imqb-ttTitle { font-size: 14.5px; font-weight: 700; color: #1B2E48; }
.imqb-ttSub { font-size: 12px; color: #6A7F9B; line-height: 1.6; overflow-wrap: anywhere; }
.imqb-ttBadge { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 600; padding: 2px 9px; border-radius: 999px; white-space: nowrap; }
.imqb-ttBadge.on { color: #0F766E; background: #E6F6F0; border: 1px solid #BFE8D8; }
.imqb-ttBadge.off { color: #5B6E88; background: #F1F4F8; border: 1px solid #E1E7F0; }
.imqb-ttRow { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.imqb-ttBtn { appearance: none; display: inline-flex; align-items: center; justify-content: center; gap: 5px; border: 1px solid #D6E2EE; border-radius: 999px; background: #FFFFFF; color: #17407E; font: inherit; font-size: 12px; font-weight: 600; padding: 6px 12px; cursor: pointer; transition: box-shadow .18s ease, border-color .18s ease, background-color .18s ease, transform .12s ease; white-space: nowrap; }
.imqb-ttBtn:hover:not(:disabled) { border-color: #B6D0F2; background: #F5F9FF; box-shadow: var(--imqb-hover-halo, 0 0 12px rgba(11,87,208,.18)); }
.imqb-ttBtn:active:not(:disabled) { transform: scale(0.97); background: #EDF4FD; }
.imqb-ttBtn:disabled { opacity: .5; cursor: not-allowed; }
.imqb-ttBtn.primary { border-color: #0B57D0; background: #0B57D0; color: #FFFFFF; }
.imqb-ttBtn.primary:hover:not(:disabled) { border-color: #0A4CB8; background: #0A4CB8; }
.imqb-ttBtn.primary:active:not(:disabled) { background: #083E96; }
.imqb-ttBtn.danger { border-color: #F1C2BE; background: #FFF8F7; color: #B42318; }
.imqb-ttBtn.danger:hover:not(:disabled) { border-color: #F0A9A3; background: #FEF3F2; }
.imqb-ttBtn.on { border-color: #BFD8FB; background: #E8F0FE; color: #0B57D0; }
.imqb-ttBtn.sm { padding: 4px 10px; font-size: 11.5px; }
.imqb-ttSelect { max-width: 100%; min-width: 0; flex: 1 1 190px; height: 34px; padding: 0 10px; border: 1px solid #D3DFEE; border-radius: 11px; background: #FFFFFF; color: #1D2E47; font: inherit; font-size: 13px; outline: none; }
.imqb-ttSelect:focus, .imqb-ttInput:focus, .imqb-ttTime:focus { border-color: #0B57D0; box-shadow: 0 0 0 3px rgba(11,87,208,.12); }
.imqb-ttSelect:disabled, .imqb-ttInput:disabled, .imqb-ttTime:disabled { opacity: .6; }
.imqb-ttCards { display: flex; flex-direction: column; gap: 10px; padding: 12px 14px; border: 1px solid #EAF1F9; border-radius: 16px; background: #FAFCFF; min-width: 0; }
.imqb-ttField { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.imqb-ttLabel { font-size: 12.5px; font-weight: 600; color: #354B68; flex: 0 0 auto; }
.imqb-ttInput { min-width: 0; flex: 1 1 170px; height: 34px; padding: 0 11px; border: 1px solid #D3DFEE; border-radius: 11px; background: #FFFFFF; color: #1D2E47; font: inherit; font-size: 13px; outline: none; }
.imqb-ttDays { display: flex; flex-wrap: wrap; gap: 6px; }
.imqb-ttDayBtn { appearance: none; border: 1px solid #D6E2EE; border-radius: 999px; background: #FFFFFF; color: #4A5F7C; font: inherit; font-size: 12px; font-weight: 600; padding: 6px 12px; cursor: pointer; transition: border-color .16s ease, background-color .16s ease, box-shadow .18s ease; }
.imqb-ttDayBtn:hover:not(:disabled) { border-color: #B6D0F2; box-shadow: var(--imqb-hover-halo, 0 0 10px rgba(11,87,208,.16)); }
.imqb-ttDayBtn.on { background: #E8F0FE; border-color: #BFD8FB; color: #0B57D0; }
.imqb-ttDayBtn:disabled { opacity: .55; cursor: not-allowed; }
.imqb-ttStep { display: inline-flex; align-items: center; gap: 4px; }
.imqb-ttStepBtn { appearance: none; width: 30px; height: 30px; border-radius: 10px; border: 1px solid #D6E2EE; background: #FFFFFF; color: #17407E; font-size: 15px; font-weight: 700; line-height: 1; cursor: pointer; padding: 0; }
.imqb-ttStepBtn:hover:not(:disabled) { background: #F5F9FF; border-color: #B6D0F2; }
.imqb-ttStepBtn:disabled { opacity: .45; cursor: not-allowed; }
.imqb-ttCount { width: 46px; height: 30px; text-align: center; border: 1px solid #D3DFEE; border-radius: 10px; background: #FFFFFF; color: #1D2E47; font: inherit; font-size: 13px; font-weight: 600; outline: none; }
.imqb-ttPeriods { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 250px), 1fr)); gap: 6px 12px; min-width: 0; }
.imqb-ttPeriodRow { display: flex; align-items: center; gap: 6px; padding: 5px 8px; border: 1px solid #EDF2F8; border-radius: 11px; background: #FFFFFF; min-width: 0; }
.imqb-ttPeriodNo { flex: 0 0 auto; font-size: 11.5px; font-weight: 700; color: #3B5478; white-space: nowrap; }
.imqb-ttTime { width: 66px; min-width: 0; height: 28px; padding: 0 4px; text-align: center; border: 1px solid #D3DFEE; border-radius: 8px; background: #FFFFFF; color: #1D2E47; font: inherit; font-size: 12px; font-variant-numeric: tabular-nums; outline: none; }
.imqb-ttTilde { color: #8A9BB2; font-size: 12px; }
.imqb-ttTableScroll { width: 100%; max-width: 100%; overflow-x: auto; overflow-y: hidden; border: 1px solid #E6EEF7; border-radius: 16px; background: #FFFFFF; -webkit-overflow-scrolling: touch; }
.imqb-ttTable { border-collapse: separate; border-spacing: 0; width: max-content; min-width: 100%; }
.imqb-ttTable th, .imqb-ttTable td { padding: 4px; border-bottom: 1px solid #F0F4FA; border-right: 1px solid #F0F4FA; vertical-align: stretch; }
.imqb-ttTable tr:last-child td { border-bottom: 0; }
.imqb-ttTable th:last-child, .imqb-ttTable td:last-child { border-right: 0; }
.imqb-ttTh { position: sticky; top: 0; z-index: 1; background: #F7FAFE; min-width: 92px; text-align: center; font-size: 12px; font-weight: 700; color: #2B4468; padding: 8px 6px !important; white-space: nowrap; }
.imqb-ttThCorner { position: sticky; left: 0; top: 0; z-index: 2; background: #F7FAFE; min-width: 66px; font-size: 11.5px; font-weight: 700; color: #5A7190; padding: 8px 6px !important; white-space: nowrap; }
.imqb-ttTdPeriod { position: sticky; left: 0; z-index: 1; background: #FAFCFF; min-width: 66px; padding: 6px !important; text-align: center; }
.imqb-ttTdPeriodNo { display: block; font-size: 12px; font-weight: 700; color: #2B4468; white-space: nowrap; }
.imqb-ttTdPeriodTime { display: block; font-size: 10.5px; color: #7A8DA6; margin-top: 2px; white-space: nowrap; }
.imqb-ttCell { appearance: none; width: 100%; min-width: 84px; min-height: 48px; padding: 6px; border: 1px dashed #D9E4F2; border-radius: 11px; background: #FFFFFF; color: #1D2E47; font: inherit; text-align: center; cursor: pointer; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; transition: border-color .16s ease, background-color .16s ease, box-shadow .18s ease; }
.imqb-ttCell:hover:not(:disabled) { border-color: #9FBFEF; background: #F7FAFF; box-shadow: var(--imqb-hover-halo, 0 0 10px rgba(11,87,208,.15)); }
.imqb-ttCell.is-filled { border-style: solid; border-color: #CFE0F7; background: #F4F9FF; }
.imqb-ttCell.is-selected { border-style: solid; border-color: #0B57D0; background: #EAF2FE; box-shadow: 0 0 0 2px rgba(11,87,208,.14); }
.imqb-ttCell:disabled { opacity: .55; cursor: not-allowed; }
.imqb-ttCellAdd { font-size: 14px; color: #B4C3D8; line-height: 1; }
.imqb-ttCellSubject { font-size: 12.5px; font-weight: 700; color: #17335E; line-height: 1.3; overflow-wrap: anywhere; }
.imqb-ttCellMeta { font-size: 10.5px; color: #62799A; line-height: 1.3; overflow-wrap: anywhere; }
.imqb-ttEditor { display: flex; flex-direction: column; gap: 10px; padding: 12px 14px; border: 1px solid #CFE0F7; border-radius: 16px; background: #F7FBFF; min-width: 0; }
.imqb-ttEditorHead { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
.imqb-ttEditorTitle { font-size: 13px; font-weight: 700; color: #17335E; }
.imqb-ttEditorGrid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr)); gap: 8px; min-width: 0; }
.imqb-ttEditorField { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.imqb-ttEditorField span { font-size: 11.5px; font-weight: 600; color: #4A6080; }
.imqb-ttEditorField input { width: 100%; height: 32px; padding: 0 10px; border: 1px solid #D3DFEE; border-radius: 10px; background: #FFFFFF; color: #1D2E47; font: inherit; font-size: 13px; outline: none; }
.imqb-ttNotice { padding: 9px 12px; border-radius: 13px; font-size: 12px; line-height: 1.6; border: 1px solid #D2E4FD; background: #F2F7FF; color: #1E4E8C; overflow-wrap: anywhere; }
.imqb-ttNotice.ok { background: #F0FDF7; border-color: #B7EBD2; color: #0B5E49; }
.imqb-ttNotice.warn { background: #FFFBEB; border-color: #FCD34D; color: #92400E; }
.imqb-ttNotice.err { background: #FEF3F2; border-color: #FDA29B; color: #B42318; }
.imqb-ttImportInput { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
.imqb-ttEmpty { padding: 18px 14px; border: 1px dashed #CBDDF3; border-radius: 16px; background: #FAFCFF; color: #546B89; font-size: 12.5px; line-height: 1.7; text-align: center; }
@media (max-width: 520px) {
  .imqb-ttWrap { padding: 12px; }
  .imqb-ttPeriods { grid-template-columns: minmax(0, 1fr); }
  .imqb-ttSelect { flex: 1 1 100%; }
}
`;
		const TT_UI_MAX_SCHEMES = 12;
		const TT_UI_MAX_PERIODS = 16;
		const TT_UI_WEEK_LABELS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
		function useTimetableUiStyles() {
			(0, react.useEffect)(() => installStyles("imqb-timetable-v1", TIMETABLE_UI_CSS), []);
		}
		function ttUiPad2(n) { return String(n).padStart(2, "0"); }
		function ttUiHHMM(raw) {
			const m = /^(\d{1,2})[:：](\d{2})$/.exec(String(raw ?? "").trim().replace(/：/g, ":"));
			if (!m) return "";
			const h = Number(m[1]), mi = Number(m[2]);
			if (!Number.isInteger(h) || !Number.isInteger(mi) || h < 0 || h > 23 || mi < 0 || mi > 59) return "";
			return ttUiPad2(h) + ":" + ttUiPad2(mi);
		}
		function ttUiMinutes(hhmm) { const s = ttUiHHMM(hhmm); if (!s) return 0; return Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5)); }
		function ttUiAddMin(hhmm, addMin) {
			const start = ttUiHHMM(hhmm) || "08:00";
			const total = Math.min(23 * 60 + 59, Math.max(0, ttUiMinutes(start) + addMin));
			return ttUiPad2(Math.floor(total / 60)) + ":" + ttUiPad2(total % 60);
		}
		function ttUiDefaultPeriods(count, opts) {
			const n = Math.max(1, Math.min(TT_UI_MAX_PERIODS, Math.trunc(Number(count) || 8)));
			const o = opts || {};
			const classMin = Math.max(5, Math.min(300, Number(o.classMin) || 45));
			const breakMin = Math.max(0, Math.min(120, o.breakMin === undefined ? 10 : Number(o.breakMin) || 0));
			let start = ttUiHHMM(o.start) || "08:00";
			const out = [];
			for (let i = 0; i < n; i += 1) {
				const s = ttUiMinutes(start);
				const e = Math.min(23 * 60 + 59, s + classMin);
				out.push({ start, end: ttUiPad2(Math.floor(e / 60)) + ":" + ttUiPad2(e % 60) });
				const ns = Math.min(23 * 60 + 59, e + breakMin);
				start = ttUiPad2(Math.floor(ns / 60)) + ":" + ttUiPad2(ns % 60);
			}
			return out;
		}
		function ttUiAppendPeriod(periods) {
			const list = Array.isArray(periods) ? periods.filter((p) => p && ttUiHHMM(p.start)) : [];
			const last = list[list.length - 1];
			if (!last) return ttUiDefaultPeriods(1);
			const classMin = last.end && ttUiHHMM(last.end) ? Math.max(5, ttUiMinutes(last.end) - ttUiMinutes(last.start)) : 45;
			const start = ttUiAddMin(last.end || ttUiAddMin(last.start, 45), 10);
			const end = ttUiAddMin(start, classMin);
			return [...list.map((p) => ({ start: ttUiHHMM(p.start), end: ttUiHHMM(p.end) || ttUiAddMin(p.start, 45) })), { start, end }];
		}
		function ttUiSanitizeText(v, max) { return String(v ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max || 40); }
		function ttUiGenId(usedIds) {
			const used = usedIds instanceof Set ? usedIds : new Set(Array.isArray(usedIds) ? usedIds : []);
			let id = "";
			do { id = "tt-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); } while (used.has(id));
			return id;
		}
		/**
		 * 导入 JSON 时在客户端做一轮宽容归一化（与后端 lib/extras/pro/timetable.js 对齐）：
		 * 返回 { scheme, wasRenamed } 或 null。
		 */
		function ttUiNormalizeImported(raw, ctx) {
			if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
			const usedIds = ctx.usedIds, usedNames = ctx.usedNames;
			if (!Array.isArray(raw.periods) && !raw.grid && !Array.isArray(raw.weekDays) && !Array.isArray(raw.weekdays)) return null;
			let name = ttUiSanitizeText(raw.name || raw.title, 30) || "未命名课表";
			let wasRenamed = false;
			if (usedNames.has(name.toLowerCase())) {
				let i = 2, cand = name + " " + i;
				while (usedNames.has(cand.toLowerCase())) { i += 1; cand = name + " " + i; }
				name = cand; wasRenamed = true;
			}
			const rawId = String(raw.id ?? "").trim().toLowerCase();
			let id = /^[a-z0-9][a-z0-9_-]{0,31}$/.test(rawId) && !usedIds.has(rawId) ? rawId : ttUiGenId(usedIds);
			const rawDays = Array.isArray(raw.weekDays) ? raw.weekDays : Array.isArray(raw.weekdays) ? raw.weekdays : Array.isArray(raw.days) ? raw.days : null;
			const dayMap = { "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "日": 7, "天": 7 };
			let weekDays = [];
			if (rawDays) {
				for (const d of rawDays) {
					let wd = typeof d === "number" ? d : Number(String(d ?? "").replace(/^周|^星期|^礼拜/, "") || (/^周|^星期|^礼拜/.test(String(d ?? "")) ? dayMap[String(d).replace(/^周|^星期|^礼拜/, "")] : NaN));
					if (Number.isInteger(wd) && wd >= 1 && wd <= 7 && !weekDays.includes(wd)) weekDays.push(wd);
				}
			}
			weekDays = (weekDays.length ? weekDays : [1, 2, 3, 4, 5]).sort((a, b) => a - b);
			const rawPeriods = Array.isArray(raw.periods) ? raw.periods.slice(0, TT_UI_MAX_PERIODS) : [];
			const periods = [];
			for (const p of rawPeriods) {
				let start = "", end = "";
				if (typeof p === "string") {
					const m = /^(\d{1,2}[:：]\d{2})\s*[-~—至]\s*(\d{1,2}[:：]\d{2})$/.exec(p.trim());
					if (m) { start = ttUiHHMM(m[1]); end = ttUiHHMM(m[2]); }
				} else if (p && typeof p === "object") { start = ttUiHHMM(p.start); end = ttUiHHMM(p.end); }
				if (!start) start = periods.length ? ttUiAddMin(periods[periods.length - 1].end, 10) : "08:00";
				if (!end || ttUiMinutes(end) <= ttUiMinutes(start)) end = ttUiAddMin(start, 45);
				periods.push({ start, end });
			}
			if (!periods.length) periods.push(...ttUiDefaultPeriods(8));
			const rawGrid = raw.grid && typeof raw.grid === "object" && !Array.isArray(raw.grid) ? raw.grid : {};
			const base = raw.periodIndexBase === 1 || ctx.periodIndexBase === 1 ? 1 : 0;
			const dayKeyOf = (k) => {
				const s = String(k ?? "").trim();
				if (/^[1-7]$/.test(s)) return Number(s);
				const m = /^(?:周|星期|礼拜)?([一二三四五六日天])$/.exec(s);
				return m ? dayMap[m[1]] : 0;
			};
			const grid = {};
			for (const [wdKey, rowRaw] of Object.entries(rawGrid)) {
				const wd = dayKeyOf(wdKey);
				if (!weekDays.includes(wd) || !rowRaw || typeof rowRaw !== "object") continue;
				const rowOut = {};
				for (const [idxKey, cellRaw] of Object.entries(rowRaw)) {
					const idx = Number(idxKey) - base;
					if (!Number.isInteger(idx) || idx < 0 || idx >= periods.length) continue;
					let subject = "", room = "", teacher = "", note = "";
					if (typeof cellRaw === "string") subject = cellRaw;
					else if (cellRaw && typeof cellRaw === "object") {
						subject = cellRaw.subject ?? cellRaw.title ?? cellRaw.name ?? "";
						room = cellRaw.room ?? cellRaw.location ?? "";
						teacher = cellRaw.teacher ?? "";
						note = cellRaw.note ?? "";
					}
					subject = ttUiSanitizeText(subject, 40);
					if (!subject) continue;
					const cell = { subject };
					room = ttUiSanitizeText(room, 40); if (room) cell.room = room;
					teacher = ttUiSanitizeText(teacher, 40); if (teacher) cell.teacher = teacher;
					note = ttUiSanitizeText(note, 120); if (note) cell.note = note;
					rowOut[String(idx)] = cell;
				}
				if (Object.keys(rowOut).length) grid[String(wd)] = rowOut;
			}
			usedIds.add(id); usedNames.add(name.toLowerCase());
			return { scheme: { id, name, weekDays, periods, grid, updatedAt: Date.now() }, wasRenamed };
		}

		/**
		 * v0.55.0 课表时间输入：文本 HH:MM（避免原生 time 控件在 12 小时制语言环境下被截断成「0 PM」）；
		 * 输入完整 HH:MM（也接受 9:00 / 9：00）立即提交，失焦或回车时规范化为 HH:MM，非法输入回退原值。
		 */
		function TtTimeInput(props) {
			const h = react.createElement;
			const disabled = Boolean(props.disabled);
			const [text, setText] = react.useState(String(props.value || ""));
			(0, react.useEffect)(() => { setText(String(props.value || "")); }, [props.value]);
			const commit = (raw) => {
				const norm = ttUiHHMM(String(raw || "").trim());
				if (!norm) return false;
				setText(norm);
				if (norm !== props.value) props.onCommit(norm);
				return true;
			};
			const dataProps = {};
			if (props.dataAttr) dataProps[props.dataAttr] = String(props.dataIndex);
			return h("input", Object.assign({
				type: "text", inputMode: "numeric", autoComplete: "off", maxLength: 5, placeholder: "HH:MM",
				className: "imqb-ttTime", value: text, disabled, "aria-label": props.label || "时间"
			}, dataProps, {
				onChange: (event) => {
					const raw = String(event.target.value || "");
					setText(raw);
					const trimmed = raw.trim();
					if (/^\d{1,2}[:：]\d{2}$/.test(trimmed)) {
						const norm = ttUiHHMM(trimmed);
						if (norm && norm !== props.value) props.onCommit(norm);
					}
				},
				onBlur: () => { if (!commit(text)) setText(String(props.value || "")); },
				onKeyDown: (event) => { if (event.key === "Enter") { event.preventDefault(); if (!commit(text)) setText(String(props.value || "")); } }
			}));
		}

		/**
		 * v0.55.0 课程表方案编辑器：多方案切换 / 自定义每周上课日与每天节数 / 每节时间点 / 点击格子编辑 / 导入导出 JSON。
		 * props: calendar（draft 里的 extras.pro.calendar）、disabled、onChange({ timetables, activeSchemeId })
		 */
		function TimetableSchemesEditor(props) {
			useTimetableUiStyles();
			const h = react.createElement;
			const disabled = Boolean(props.disabled);
			const cal = props.calendar || {};
			const schemes = Array.isArray(cal.timetables) ? cal.timetables : [];
			const activeId = String(cal.activeSchemeId || "");
			const [editId, setEditId] = react.useState("");
			const [selCell, setSelCell] = react.useState(null);
			const [notice, setNotice] = react.useState(null);
			const [confirmDel, setConfirmDel] = react.useState("");
			const [importErr, setImportErr] = react.useState("");
			const fileRef = react.useRef(null);
			const schemeIdsKey = schemes.map((s) => s.id).join("|");
			(0, react.useEffect)(() => {
				if (!schemes.length) { if (editId) setEditId(""); return; }
				if (!schemes.some((s) => s.id === editId)) {
					const nextId = activeId && schemes.some((s) => s.id === activeId) ? activeId : schemes[0].id;
					setEditId(nextId);
					setSelCell(null);
					setConfirmDel("");
				}
			}, [schemeIdsKey, activeId]);
			(0, react.useEffect)(() => {
				if (!notice) return;
				const timer = setTimeout(() => setNotice(null), 7000);
				return () => clearTimeout(timer);
			}, [notice]);
			const scheme = schemes.find((s) => s.id === editId) || null;
			const chosenActive = schemes.find((s) => s.id === activeId) || null;
			const emit = (nextSchemes, extra) => {
				if (disabled) return;
				const keep = extra && extra.activeSchemeId !== undefined ? extra.activeSchemeId : activeId;
				const nextActive = nextSchemes.length ? (nextSchemes.some((s) => s.id === keep) ? keep : nextSchemes[0].id) : "";
				props.onChange({ timetables: nextSchemes, activeSchemeId: nextActive });
			};
			const updateScheme = (id, updater) => {
				if (disabled) return;
				emit(schemes.map((s) => (s.id === id ? updater(s) : s)));
			};
			const addScheme = () => {
				if (disabled) return;
				if (schemes.length >= TT_UI_MAX_SCHEMES) { setNotice({ type: "err", text: `最多支持 ${TT_UI_MAX_SCHEMES} 个课表方案，请先删除不需要的方案。` }); return; }
				const id = ttUiGenId(new Set(schemes.map((s) => s.id)));
				const usedNames = new Set(schemes.map((s) => String(s.name || "").toLowerCase()));
				let name = "新课表方案", i = 2;
				while (usedNames.has(name.toLowerCase())) { name = "新课表方案 " + i; i += 1; }
				const fresh = { id, name, weekDays: [1, 2, 3, 4, 5], periods: ttUiDefaultPeriods(8), grid: {}, updatedAt: Date.now() };
				emit([...schemes, fresh]);
				setEditId(id); setSelCell(null); setConfirmDel("");
				setNotice({ type: "ok", text: `已新建方案「${name}」：可自定义上课日、节数、时间点，并点击表格里的格子填课程。` });
			};
			const dupScheme = () => {
				if (disabled || !scheme) return;
				if (schemes.length >= TT_UI_MAX_SCHEMES) { setNotice({ type: "err", text: `最多支持 ${TT_UI_MAX_SCHEMES} 个课表方案，请先删除不需要的方案。` }); return; }
				const id = ttUiGenId(new Set(schemes.map((s) => s.id)));
				const usedNames = new Set(schemes.map((s) => String(s.name || "").toLowerCase()));
				let name = `${scheme.name} 副本`, i = 2;
				while (usedNames.has(name.toLowerCase())) { name = `${scheme.name} 副本 ${i}`; i += 1; }
				const copy = { id, name, weekDays: scheme.weekDays.slice(), periods: scheme.periods.map((p) => ({ start: p.start, end: p.end })), grid: JSON.parse(JSON.stringify(scheme.grid || {})), updatedAt: Date.now() };
				emit([...schemes, copy]);
				setEditId(id); setSelCell(null); setConfirmDel("");
				setNotice({ type: "ok", text: `已复制为「${name}」，可以在此基础上修改。` });
			};
			const deleteScheme = () => {
				if (disabled || !scheme) return;
				if (confirmDel !== scheme.id) { setConfirmDel(scheme.id); setNotice({ type: "warn", text: `再点一次「确认删除？」将删除方案「${scheme.name}」（只影响本机器人配置）。` }); return; }
				const next = schemes.filter((s) => s.id !== scheme.id);
				const removedName = scheme.name;
				emit(next, { activeSchemeId: activeId === scheme.id ? (next[0] ? next[0].id : "") : activeId });
				setConfirmDel(""); setSelCell(null);
				setNotice({ type: "ok", text: `已删除方案「${removedName}」` });
			};
			const setActiveScheme = () => {
				if (disabled || !scheme) return;
				props.onChange({ activeSchemeId: scheme.id });
				setNotice({ type: "ok", text: `已将「${scheme.name}」设为机器人当前使用方案（课前提醒、每日课表、calendar_today 默认查询都用它）。` });
			};
			const renameScheme = (value) => {
				if (!scheme) return;
				updateScheme(scheme.id, (s) => ({ ...s, name: String(value ?? "").slice(0, 30), updatedAt: Date.now() }));
			};
			const blobName = (name) => String(name || "课表").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 40);
			const makeBundle = (list, activeScheme) => ({
				format: "dsh-qqbot-ultra.timetables", version: 1, periodIndexBase: 0,
				exportedAt: new Date().toISOString(), activeSchemeId: activeScheme, timetables: list
			});
			const exportCurrent = () => {
				if (!scheme) return;
				const bundle = makeBundle([scheme], scheme.id);
				modsTriggerDownloadBlob(`课表-${blobName(scheme.name)}.json`, new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json;charset=utf-8" }));
				setNotice({ type: "ok", text: `已导出当前方案「${scheme.name}」为 JSON 文件。` });
			};
			const exportAll = () => {
				if (!schemes.length) return;
				const bundle = makeBundle(schemes, activeId);
				modsTriggerDownloadBlob(`课表-全部方案-${schemes.length}个.json`, new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json;charset=utf-8" }));
				setNotice({ type: "ok", text: `已导出全部 ${schemes.length} 个课表方案为 JSON 文件（可分享给其他机器人或备份）。` });
			};
			const importFile = async (file) => {
				if (!file) return;
				setImportErr("");
				try {
					let text = "";
					if (typeof file.text === "function") text = await file.text();
					else text = await new Promise((resolveP, rejectP) => { const fr = new FileReader(); fr.onload = () => resolveP(String(fr.result || "")); fr.onerror = () => rejectP(new Error("读取文件失败")); fr.readAsText(file); });
					let obj;
					try { obj = JSON.parse(text); } catch { throw new Error("文件不是合法的 JSON"); }
					let list = null;
					if (Array.isArray(obj)) list = obj;
					else if (obj && Array.isArray(obj.timetables)) list = obj.timetables;
					else if (obj && Array.isArray(obj.schemes)) list = obj.schemes;
					else if (obj && obj.timetable && typeof obj.timetable === "object") list = [obj.timetable];
					else if (obj && obj.scheme && typeof obj.scheme === "object") list = [obj.scheme];
					else if (obj && (Array.isArray(obj.periods) || obj.grid || Array.isArray(obj.weekDays) || Array.isArray(obj.weekdays))) list = [obj];
					if (!list || !list.length) throw new Error("文件里没有找到课表方案（需要 timetables 数组或单个方案对象）");
					const usedIds = new Set(schemes.map((s) => s.id));
					const usedNames = new Set(schemes.map((s) => String(s.name || "").toLowerCase()));
					const added = []; let renamed = 0; let skipped = 0;
					for (const raw of list) {
						if (schemes.length + added.length >= TT_UI_MAX_SCHEMES) { skipped += 1; continue; }
						const r = ttUiNormalizeImported(raw, { usedIds, usedNames, periodIndexBase: obj && Number(obj.periodIndexBase) === 1 ? 1 : 0 });
						if (!r) { skipped += 1; continue; }
						if (r.wasRenamed) renamed += 1;
						added.push(r.scheme);
					}
					if (!added.length) throw new Error(skipped >= list.length ? `没有可导入的方案（已达上限 ${TT_UI_MAX_SCHEMES} 个，或方案缺少 periods/grid）` : "没有可导入的方案");
					const next = [...schemes, ...added];
					const keepActive = next.some((s) => s.id === activeId) ? activeId : next[0].id;
					props.onChange({ timetables: next, activeSchemeId: keepActive });
					setEditId(added[0].id); setSelCell(null); setConfirmDel("");
					setNotice({ type: "ok", text: `已导入 ${added.length} 个课表方案${renamed ? `（${renamed} 个重名已自动改名）` : ""}${skipped ? `，${skipped} 个未导入` : ""}；可在下拉框切换方案，点「设为当前方案」让机器人使用。` });
				} catch (e) {
					const msg = (e && e.message) || String(e);
					setImportErr(msg);
					setNotice({ type: "err", text: `导入失败：${msg}` });
				}
			};
			const toggleDay = (wd) => {
				if (disabled || !scheme) return;
				const has = scheme.weekDays.includes(wd);
				const nextDays = has ? scheme.weekDays.filter((d) => d !== wd) : [...scheme.weekDays, wd].sort((a, b) => a - b);
				if (!nextDays.length) { setNotice({ type: "err", text: "至少保留一个上课日。" }); return; }
				updateScheme(scheme.id, (s) => ({ ...s, weekDays: nextDays, updatedAt: Date.now() }));
				if (has && selCell && selCell.wd === wd) setSelCell(null);
			};
			const setPeriodCount = (raw) => {
				if (disabled || !scheme) return;
				const target = Math.max(1, Math.min(TT_UI_MAX_PERIODS, Math.trunc(Number(raw) || 1)));
				let periods = scheme.periods.slice();
				while (periods.length < target) periods = ttUiAppendPeriod(periods);
				if (periods.length > target) periods = periods.slice(0, target);
				updateScheme(scheme.id, (s) => {
					const grid = {};
					for (const [wd, row] of Object.entries(s.grid || {})) {
						const out = {};
						for (const [idx, cell] of Object.entries(row || {})) if (Number(idx) < target) out[idx] = cell;
						if (Object.keys(out).length) grid[wd] = out;
					}
					return { ...s, periods, grid, updatedAt: Date.now() };
				});
				if (selCell && selCell.idx >= target) setSelCell(null);
			};
			const setPeriodTime = (idx, field, value) => {
				if (disabled || !scheme) return;
				const v = ttUiHHMM(value);
				if (!v) return;
				updateScheme(scheme.id, (s) => {
					const periods = s.periods.map((p, i) => {
						if (i !== idx) return p;
						let start = field === "start" ? v : p.start;
						let end = field === "end" ? v : p.end;
						if (ttUiMinutes(end) <= ttUiMinutes(start)) end = ttUiAddMin(start, 45);
						return { start, end };
					});
					return { ...s, periods, updatedAt: Date.now() };
				});
			};
			const autoFillTimes = () => {
				if (disabled || !scheme) return;
				const start = ttUiHHMM(scheme.periods[0]?.start) || "08:00";
				updateScheme(scheme.id, (s) => ({ ...s, periods: ttUiDefaultPeriods(s.periods.length, { start }), updatedAt: Date.now() }));
				setNotice({ type: "info", text: `已按「${start} 开始，每节 45 分钟、课间 10 分钟」重新填充 ${scheme.periods.length} 节时间。` });
			};
			const setCellField = (wd, idx, field, value) => {
				if (disabled || !scheme) return;
				const max = field === "note" ? 120 : 40;
				const clean = String(value ?? "").slice(0, max);
				updateScheme(scheme.id, (s) => {
					const grid = JSON.parse(JSON.stringify(s.grid || {}));
					const row = grid[String(wd)] || {};
					const cur = { ...(row[String(idx)] || {}) };
					if (field === "subject" && !clean.trim() && !cur.room && !cur.teacher && !cur.note) {
						// 允许先清空科目：暂时保留占位结构，失焦后再清理逻辑由 clearCell 处理
					}
					cur[field] = clean;
					if (field === "subject" && !clean.trim() && !cur.room && !cur.teacher && !cur.note) {
						if (row[String(idx)]) delete row[String(idx)];
					} else {
						row[String(idx)] = cur;
					}
					if (Object.keys(row).length) grid[String(wd)] = row; else delete grid[String(wd)];
					return { ...s, grid, updatedAt: Date.now() };
				});
			};
			const clearCell = (wd, idx) => {
				if (disabled || !scheme) return;
				updateScheme(scheme.id, (s) => {
					const grid = JSON.parse(JSON.stringify(s.grid || {}));
					const row = grid[String(wd)] || {};
					if (row[String(idx)]) delete row[String(idx)];
					if (Object.keys(row).length) grid[String(wd)] = row; else delete grid[String(wd)];
					return { ...s, grid, updatedAt: Date.now() };
				});
				setNotice({ type: "info", text: `已清空 ${TT_UI_WEEK_LABELS[wd - 1]} 第${idx + 1}节的格子。` });
			};
			const finishCell = () => {
				if (scheme && selCell) {
					const cell = (scheme.grid[String(selCell.wd)] || {})[String(selCell.idx)];
					if (!cell || !String(cell.subject || "").trim()) {
						clearCell(selCell.wd, selCell.idx);
					}
				}
				setSelCell(null);
			};
			const hiddenImport = h("input", {
				type: "file", accept: ".json,application/json", className: "imqb-ttImportInput", tabIndex: -1,
				"data-tt-import-input": "true", ref: fileRef,
				onChange: (event) => { const f = event.target && event.target.files && event.target.files[0]; event.target.value = ""; if (f) void importFile(f); }
			});
			const noticeEl = notice ? h("div", { className: `imqb-ttNotice ${notice.type || "info"}`, role: "status", "data-tt-notice": "true" }, notice.text) : null;
			const emptyEl = !scheme ? h("div", { className: "imqb-ttEmpty" },
				h("div", null, "还没有课程表方案。新建一个方案后，可以自定义每周上课日、每天节数和每节时间点，再点击表格里的格子填课程；也支持导入 JSON 方案或一次管理多个方案（例如给每个孩子各建一个）。")
			) : null;
			const toolbar = h("div", { className: "imqb-ttRow" },
				h("select", {
					className: "imqb-ttSelect", "data-tt-scheme-select": "true", "aria-label": "选择要编辑的课表方案",
					value: scheme ? scheme.id : "", disabled: disabled || !schemes.length,
					onChange: (event) => { setEditId(event.target.value); setSelCell(null); setConfirmDel(""); setNotice(null); }
				}, ...(schemes.length ? schemes.map((s) => h("option", { key: s.id, value: s.id }, `${s.id === activeId ? "★ " : ""}${s.name}（${s.weekDays.length}天·${s.periods.length}节）`)) : [h("option", { key: "__none", value: "" }, "暂无方案")])),
				h("button", { type: "button", className: "imqb-ttBtn primary", "data-tt-new-scheme": "true", disabled, onClick: addScheme }, "＋ 新建方案"),
				scheme ? h("button", { type: "button", className: "imqb-ttBtn", "data-tt-dup-scheme": "true", disabled, onClick: dupScheme }, "复制") : null,
				scheme ? h("button", { type: "button", className: "imqb-ttBtn", "data-tt-active-scheme": "true", disabled: disabled || activeId === scheme.id, onClick: setActiveScheme, title: activeId === scheme.id ? "已是机器人当前使用方案" : "设为机器人当前使用方案（课前提醒、每日课表、calendar_today 默认查询）" }, activeId === scheme.id ? "★ 当前使用中" : "设为当前方案") : null,
				scheme ? h("button", { type: "button", className: "imqb-ttBtn" + (confirmDel === scheme.id ? " danger" : ""), "data-tt-del-scheme": "true", disabled, onClick: deleteScheme }, confirmDel === scheme.id ? "确认删除？" : "删除") : null,
				h("button", { type: "button", className: "imqb-ttBtn", "data-tt-export-current": "true", disabled: disabled || !scheme, onClick: exportCurrent }, "导出当前"),
				h("button", { type: "button", className: "imqb-ttBtn", "data-tt-export-all": "true", disabled: disabled || !schemes.length, onClick: exportAll }, "导出全部"),
				h("button", { type: "button", className: "imqb-ttBtn", "data-tt-import-btn": "true", disabled, onClick: () => { setImportErr(""); if (fileRef.current) fileRef.current.click(); } }, "导入 JSON"),
				hiddenImport
			);

			let body = null;
			if (scheme) {
				const periods = scheme.periods || [];
				const selKey = selCell ? `${selCell.wd}:${selCell.idx}` : "";
				const selCellData = selCell ? (((scheme.grid || {})[String(selCell.wd)] || {})[String(selCell.idx)] || {}) : null;
				// 不使用原生 type=number（避免浏览器原生气泡），改用文本 + 数字键盘 + 步进按钮
				const periodCountInput = h("input", {
					type: "text", inputMode: "numeric", pattern: "[0-9]*", autoComplete: "off",
					className: "imqb-ttCount", "data-tt-period-count": "true", maxLength: 2,
					"aria-label": "每天节数（1~16）",
					value: String(periods.length), disabled,
					onChange: (event) => {
						const digits = String(event.target.value || "").replace(/[^0-9]/g, "");
						if (!digits) return;
						setPeriodCount(Number(digits));
					}
				});
				const bodyParts = [
					h("div", { className: "imqb-ttCards", key: "meta" },
						h("div", { className: "imqb-ttField" },
							h("span", { className: "imqb-ttLabel" }, "方案名称"),
							h("input", {
								type: "text", className: "imqb-ttInput", "data-tt-name": "true", maxLength: 30, value: scheme.name, disabled,
								placeholder: "例如：小明课表 / 姐姐课表 / 秋季学期",
								onChange: (event) => renameScheme(event.target.value),
								onBlur: () => { if (!String(scheme.name || "").trim()) renameScheme("未命名课表"); }
							}),
							activeId === scheme.id ? h("span", { className: "imqb-ttBadge on" }, "★ 机器人当前使用") : h("span", { className: "imqb-ttBadge off" }, "未设为当前使用")
						),
						h("div", { className: "imqb-ttField" },
							h("span", { className: "imqb-ttLabel" }, "每周上课日"),
							h("div", { className: "imqb-ttDays" }, ...[1, 2, 3, 4, 5, 6, 7].map((wd) => h("button", {
								key: wd, type: "button", "data-tt-day": String(wd), "aria-pressed": scheme.weekDays.includes(wd) ? "true" : "false",
								className: "imqb-ttDayBtn" + (scheme.weekDays.includes(wd) ? " on" : ""), disabled,
								onClick: () => toggleDay(wd)
							}, TT_UI_WEEK_LABELS[wd - 1]))),
							h("span", { className: "imqb-ttSub" }, `已选 ${scheme.weekDays.length} 天（表格列数）`)
						),
						h("div", { className: "imqb-ttField" },
							h("span", { className: "imqb-ttLabel" }, "每天节数"),
							h("div", { className: "imqb-ttStep" },
								h("button", { type: "button", className: "imqb-ttStepBtn", "data-tt-period-dec": "true", disabled: disabled || periods.length <= 1, onClick: () => setPeriodCount(periods.length - 1), title: "减少一节" }, "−"),
								periodCountInput,
								h("button", { type: "button", className: "imqb-ttStepBtn", "data-tt-period-inc": "true", disabled: disabled || periods.length >= TT_UI_MAX_PERIODS, onClick: () => setPeriodCount(periods.length + 1), title: "增加一节" }, "＋")
							),
							h("span", { className: "imqb-ttSub" }, `1~${TT_UI_MAX_PERIODS} 节（表格行数）`),
							h("button", { type: "button", className: "imqb-ttBtn sm", "data-tt-auto-times": "true", disabled, onClick: autoFillTimes, title: "按 45 分钟一节、课间 10 分钟从当前起始时间重新排时间" }, "一键填充默认时间")
						),
						h("div", { className: "imqb-ttField" },
							h("span", { className: "imqb-ttLabel" }, "每节时间点"),
							h("span", { className: "imqb-ttSub" }, "直接输入开始 / 结束时间（24 小时制 HH:MM，如 08:00）；结束早于开始会自动顺延 45 分钟。")
						),
						h("div", { className: "imqb-ttPeriods", "data-tt-periods": "true" }, ...periods.map((p, i) => h("div", { className: "imqb-ttPeriodRow", "data-tt-period-row": String(i), key: i },
							h("span", { className: "imqb-ttPeriodNo" }, `第${i + 1}节`),
							h(TtTimeInput, { key: "s", value: p.start || "", disabled, label: `第${i + 1}节开始时间`, dataAttr: "data-tt-period-start", dataIndex: i, onCommit: (v) => setPeriodTime(i, "start", v) }),
							h("span", { className: "imqb-ttTilde" }, "~"),
							h(TtTimeInput, { key: "e", value: p.end || "", disabled, label: `第${i + 1}节结束时间`, dataAttr: "data-tt-period-end", dataIndex: i, onCommit: (v) => setPeriodTime(i, "end", v) })
						)))
					),
					h("div", { className: "imqb-ttCards", key: "grid" },
						h("div", { className: "imqb-ttHead" },
							h("span", { className: "imqb-ttLabel" }, "课程网格（点击格子编辑：课程 / 教室 / 老师 / 备注）"),
							h("span", { className: "imqb-ttSub" }, `共 ${scheme.weekDays.length} 列 × ${periods.length} 行`)
						),
						h("div", { className: "imqb-ttTableScroll" },
							h("table", { className: "imqb-ttTable", "data-tt-grid": "true" },
								h("thead", null, h("tr", null,
									h("th", { className: "imqb-ttThCorner" }, "节次"),
									...scheme.weekDays.map((wd) => h("th", { className: "imqb-ttTh", key: wd }, TT_UI_WEEK_LABELS[wd - 1]))
								)),
								h("tbody", null, ...periods.map((p, idx) => h("tr", { key: idx },
									h("td", { className: "imqb-ttTdPeriod" },
										h("span", { className: "imqb-ttTdPeriodNo" }, `第${idx + 1}节`),
										h("span", { className: "imqb-ttTdPeriodTime" }, `${p.start || "--"}~${p.end || "--"}`)
									),
									...scheme.weekDays.map((wd) => {
										const cell = (((scheme.grid || {})[String(wd)] || {})[String(idx)]) || null;
										const key = `${wd}:${idx}`;
										const filled = Boolean(cell && String(cell.subject || "").trim());
										const metaParts = [];
										if (cell && cell.room) metaParts.push(cell.room);
										if (cell && cell.teacher) metaParts.push(cell.teacher);
										return h("td", { key },
											h("button", {
												type: "button", "data-tt-cell": key,
												className: "imqb-ttCell" + (filled ? " is-filled" : "") + (selKey === key ? " is-selected" : ""), disabled,
												"aria-label": `${TT_UI_WEEK_LABELS[wd - 1]} 第${idx + 1}节 ${filled ? cell.subject : "空"}`,
												title: filled ? `${cell.subject}${metaParts.length ? " " + metaParts.join(" ") : ""}` : "点击编辑此格",
												onClick: () => setSelCell({ wd, idx })
											}, filled
												? [h("span", { className: "imqb-ttCellSubject", key: "s" }, cell.subject), metaParts.length ? h("span", { className: "imqb-ttCellMeta", key: "m" }, metaParts.join(" · ")) : null]
												: h("span", { className: "imqb-ttCellAdd" }, "＋"))
										);
									})
								)))
							)
						),
						selCell && selCellData ? h("div", { className: "imqb-ttEditor", "data-tt-cell-editor": "true", key: "cell-editor" },
							h("div", { className: "imqb-ttEditorHead" },
								h("span", { className: "imqb-ttEditorTitle" }, `正在编辑：${TT_UI_WEEK_LABELS[selCell.wd - 1]} 第${selCell.idx + 1}节（${periods[selCell.idx]?.start || "--"}~${periods[selCell.idx]?.end || "--"}）`),
								h("div", { className: "imqb-ttRow" },
									h("button", { type: "button", className: "imqb-ttBtn sm danger", "data-tt-cell-clear": "true", disabled, onClick: () => { clearCell(selCell.wd, selCell.idx); setSelCell(null); } }, "清空本格"),
									h("button", { type: "button", className: "imqb-ttBtn sm primary", "data-tt-cell-done": "true", disabled, onClick: finishCell }, "完成")
								)
							),
							h("div", { className: "imqb-ttEditorGrid" },
								h("label", { className: "imqb-ttEditorField" }, h("span", null, "课程名称（必填，填了才出现在课表里）"),
									h("input", { type: "text", "data-tt-cell-subject": "true", maxLength: 40, value: selCellData.subject || "", disabled, placeholder: "如 语文 / 数学 / 钢琴", onChange: (event) => setCellField(selCell.wd, selCell.idx, "subject", event.target.value) })),
								h("label", { className: "imqb-ttEditorField" }, h("span", null, "教室 / 地点"),
									h("input", { type: "text", "data-tt-cell-room": "true", maxLength: 40, value: selCellData.room || "", disabled, placeholder: "如 302 / 琴房", onChange: (event) => setCellField(selCell.wd, selCell.idx, "room", event.target.value) })),
								h("label", { className: "imqb-ttEditorField" }, h("span", null, "老师"),
									h("input", { type: "text", "data-tt-cell-teacher": "true", maxLength: 40, value: selCellData.teacher || "", disabled, placeholder: "如 王老师", onChange: (event) => setCellField(selCell.wd, selCell.idx, "teacher", event.target.value) })),
								h("label", { className: "imqb-ttEditorField" }, h("span", null, "备注（可选）"),
									h("input", { type: "text", "data-tt-cell-note": "true", maxLength: 120, value: selCellData.note || "", disabled, placeholder: "如 带美术工具", onChange: (event) => setCellField(selCell.wd, selCell.idx, "note", event.target.value) }))
							)
						) : h("div", { className: "imqb-ttSub", key: "cell-hint" }, "提示：直接点击上面任意格子即可填写或修改；删掉课程名称会清空该格。机器人查询时按「每周上课日 × 节次 × 当前时间」判断正在上课与下一节。")
					)
				];
				body = h(react.Fragment, null, ...bodyParts);
			}

			return h("div", { className: "imqb-ttWrap", "data-timetable-editor": "true" },
				h("div", { className: "imqb-ttHead" },
					h("span", { className: "imqb-ttTitle" }, "课程表方案（多方案 · 自定义格子与时间点）"),
					h("span", { className: "imqb-ttSub" }, schemes.length ? `共 ${schemes.length} 个方案${chosenActive ? ` · 机器人当前使用：${chosenActive.name}` : ""}` : "支持给每个孩子 / 每个学期单独建方案，可导入导出 JSON")
				),
				toolbar,
				noticeEl,
				importErr ? h("div", { className: "imqb-ttNotice err", role: "alert", "data-tt-import-error": "true" }, importErr) : null,
				emptyEl,
				body,
				h("p", { className: "imqb-cfg-hint" }, "机器人工具：timetable_schemes（列出方案）/ timetable_day（查某天）/ timetable_week（整周）/ timetable_current（正在上 & 下一节）；课前提醒与每日课表自动使用「当前使用」方案，导出 JSON 可备份或分享给其他机器人。")
			);
		}

		/** v0.47.0：Material 3 Expressive 风格栏目头部（编号眉题 + 大标题 + 摘要 + 有机形状装饰）。 */
		function ThemeHero({ id, title, summary, titleClassName = "imqb-theme-title", summaryClassName = "imqb-theme-summary", collapsible = false, collapsed = false, onToggle }) {
			const navIndex = typeof QQ_THEME_NAV !== "undefined" ? QQ_THEME_NAV.findIndex((item) => item.id === id) : -1;
			const eyebrow = navIndex >= 0 ? "QQBOT ULTRA · " + String(navIndex + 1).padStart(2, "0") + " / " + String(QQ_THEME_NAV.length).padStart(2, "0") : "QQBOT ULTRA";
			return (0, react.createElement)("div", {
				className: "imqb-theme-hero"
			}, (0, react.createElement)("div", { className: "imqb-theme-hero-copy" },
				(0, react.createElement)("span", { className: "imqb-theme-eyebrow" }, eyebrow),
				(0, react.createElement)(ModNavIconBadge, { navId: id }),
				(0, react.createElement)("h2", { className: titleClassName }, title),
				summary === void 0 ? null : (0, react.createElement)("p", { className: summaryClassName }, summary)),
			collapsible ? (0, react.createElement)("button", {
				type: "button",
				className: "imqb-theme-toggle",
				"aria-expanded": collapsed ? "false" : "true",
				"aria-controls": "imqb-theme-body-" + id,
				"data-theme-toggle": id,
				title: collapsed ? "展开此模块" : "折叠此模块",
				onClick: onToggle
			}, collapsed ? "展开 ▾" : "折叠 ▴") : null,
			(0, react.createElement)("span", { className: "imqb-theme-hero-art", "aria-hidden": "true" },
				(0, react.createElement)("i", { className: "imqb-art-blob imqb-art-blob--a" }),
				(0, react.createElement)("i", { className: "imqb-art-blob imqb-art-blob--b" }),
				(0, react.createElement)("i", { className: "imqb-art-blob imqb-art-blob--c" })));
		}
		/** 设置页主题卡片：每个独立模块（含「格式转换与解码」「运行环境与依赖」）都可折叠，并接入「全部折叠/全部展开」与全局搜索定位。 */
		function ThemeSection({ id, title, summary, children }) {
			const themeKey = String(id || "").replace(/^imqb-theme-/, "");
			const storageKey = "imqb-theme-collapsed:" + themeKey;
			const [collapsed, setCollapsed] = (0, react.useState)(() => {
				try { return typeof window !== "undefined" && window.localStorage.getItem(storageKey) === "1"; } catch { return false; }
			});
			(0, react.useEffect)(() => {
				if (typeof window === "undefined") return void 0;
				const handler = (event) => {
					const detail = event && event.detail ? event.detail : {};
					if (detail.all === true) setCollapsed(detail.collapsed === true);
					else if (detail.id === themeKey) setCollapsed(detail.collapsed === true);
				};
				window.addEventListener("imqb-theme-collapse", handler);
				return () => window.removeEventListener("imqb-theme-collapse", handler);
			}, [themeKey]);
			const toggle = () => {
				const next = !collapsed;
				setCollapsed(next);
				try { if (typeof window !== "undefined") window.localStorage.setItem(storageKey, next ? "1" : "0"); } catch { /* ignore */ }
			};
			return (0, react.createElement)("section", {
				className: "imqb-theme" + (collapsed ? " is-collapsed" : ""),
				"data-theme-id": id,
				"data-collapsed": collapsed ? "true" : "false"
			}, (0, react.createElement)(ThemeHero, {
				id: themeKey,
				title,
				summary,
				collapsible: true,
				collapsed,
				onToggle: toggle
			}), collapsed ? null : (0, react.createElement)("div", {
				className: "imqb-theme-body",
				id: "imqb-theme-body-" + themeKey
			}, children));
		}
		/** 开关行：标签 + 宿主 Switch + 可选说明（禁用态由外层 fieldset 统一传递）。 */
		function CfgSwitch({ label, checked, onChange, help }) {
			return (0, react.createElement)("div", {
				className: "imqb-cfg-field"
			}, (0, react.createElement)("div", {
				className: "imqb-cfg-head"
			}, (0, react.createElement)("span", { className: "imqb-cfg-label" }, label), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Switch, {
				label,
				checked,
				onChange
			})), help === void 0 ? null : (0, react.createElement)("p", { className: "imqb-cfg-hint" }, help));
		}
		/** 设置页：自定义表情包管理（上传 / 宫格预览 / 图片下方标签 / 相似度确认）。v0.9.5 */
		function StickerTagChips({ item, limit = 5 }) {
			const chips = [];
			const push = (text, cls) => {
				if (typeof text !== "string" || text.trim() === "") return;
				const t = text.trim();
				if (chips.some((c) => c.text === t)) return;
				chips.push({ text: t, cls });
			};
			push(item.emotion, "imqb-stk-tag imqb-stk-tag-emo");
			push(item.scene, "imqb-stk-tag imqb-stk-tag-emo");
			for (const t of Array.isArray(item.tags) ? item.tags : []) {
				if (chips.length >= limit) break;
				push(String(t), "imqb-stk-tag");
			}
			const total = new Set([item.emotion, item.scene, ...(Array.isArray(item.tags) ? item.tags : [])].map((t) => String(t || "").trim()).filter(Boolean)).size;
			const extra = Math.max(0, total - chips.length);
			return (0, react.createElement)("div", { className: "imqb-stk-tags" }, ...chips.map((c, i) => (0, react.createElement)("span", { className: c.cls, key: c.text + i, title: c.text }, c.text)), extra > 0 ? (0, react.createElement)("span", { className: "imqb-stk-tag imqb-stk-tag-more", key: "more" }, "+" + extra) : null);
		}
		function StickerCard({ item, selectMode = false, selected = false, onToggle }) {
			return (0, react.createElement)("div", {
				className: "imqb-stk-card" + (selectMode ? " is-selectable" : "") + (selected ? " is-selected" : ""),
				title: item.name,
				onClick: selectMode ? () => onToggle?.(item.id) : void 0
			},
				selectMode ? (0, react.createElement)("span", { className: "imqb-stk-check" }, selected ? "✓" : "") : null,
				(0, react.createElement)("div", { className: "imqb-stk-thumbBox" },
					item.dataUrl ? (0, react.createElement)("img", { className: "imqb-stk-thumb", src: item.dataUrl, alt: item.name, loading: "lazy" }) : (0, react.createElement)("span", { className: "imqb-stk-noimg" }, item.truncated ? "图片较大，暂无预览" : "暂无预览"),
					item.kind === "gif" ? (0, react.createElement)("span", { className: "imqb-stk-badge" }, "GIF") : null,
					item.labeledBy === "ai" ? (0, react.createElement)("span", { className: "imqb-stk-badge imqb-stk-badge-ai" }, "AI") : null),
				(0, react.createElement)("div", { className: "imqb-stk-name" }, item.name || "未命名表情包"),
				item.folder ? (0, react.createElement)("div", { className: "imqb-stk-folder-path", title: `标签文件夹/${item.folder}/${item.file || ""}` }, `📁 ${item.folder}/`) : null,
				(0, react.createElement)(StickerTagChips, { item })
			);
		}
		function StickerManager({ convertToGif, autoLabel, appId }) {
			const withApp = (payload) => (appId ? { ...payload, appId } : payload);
			const [items, setItems] = (0, react.useState)([]);
			const [loading, setLoading] = (0, react.useState)(true);
			const [error, setError] = (0, react.useState)(null);
			const [uploading, setUploading] = (0, react.useState)(false);
			const [testing, setTesting] = (0, react.useState)(false);
			const [notice, setNotice] = (0, react.useState)(null);
			const [similar, setSimilar] = (0, react.useState)(null);
			const [dragOver, setDragOver] = (0, react.useState)(false);
			const [folderFilter, setFolderFilter] = (0, react.useState)("");
			// v0.15.0：搜索 / 批量管理 / 补审 / 导出导入
			const [query, setQuery] = (0, react.useState)("");
			const [selectMode, setSelectMode] = (0, react.useState)(false);
			const [selected, setSelected] = (0, react.useState)({});
			const [batchBusy, setBatchBusy] = (0, react.useState)("");
			const [importPath, setImportPath] = (0, react.useState)("");
			const inputRef = (0, react.useRef)(null);
			const aliveRef = (0, react.useRef)(true);
			(0, react.useEffect)(() => () => { aliveRef.current = false; }, []);
			const refresh = (0, react.useCallback)(async () => {
				try {
					const res = await rpcCall(STICKER_RPC_ENDPOINT, STICKER_METHODS.list, withApp({}), 15e3);
					if (!aliveRef.current) return;
					setItems(Array.isArray(res.items) ? res.items : []);
					setError(null);
				} catch (err) {
					if (!aliveRef.current) return;
					setError(err instanceof Error ? err.message : String(err));
				} finally {
					if (aliveRef.current) setLoading(false);
				}
			}, [appId]);
			(0, react.useEffect)(() => {
				refresh();
			}, [refresh]);
			// v0.14.0：标签文件夹（文件树第一层）——按 items 里的 folder 聚合
			const stickerFolders = (0, react.useMemo)(() => {
				const map = new Map();
				for (const it of items) {
					const name = typeof it.folder === "string" && it.folder.trim() ? it.folder.trim() : "";
					if (!name) continue;
					map.set(name, (map.get(name) ?? 0) + 1);
				}
				return [...map.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh"));
			}, [items]);
			const q = query.trim().toLowerCase();
			const visibleStickerItems = (folderFilter === "" ? items : items.filter((it) => (it.folder || "") === folderFilter))
				.filter((it) => q === "" || [it.name, it.emotion, it.scene, it.folder, ...(Array.isArray(it.tags) ? it.tags : [])].join(" ").toLowerCase().includes(q));
			const selectedIds = Object.keys(selected).filter((id) => selected[id]);
			const unlabeledCount = items.filter((it) => !it.emotion && !(Array.isArray(it.tags) && it.tags.length > 0)).length;
			const toggleSelect = (id) => setSelected((prev) => ({ ...prev, [id]: !prev[id] }));
			const selectAllVisible = () => {
				const next = { ...selected };
				const allOn = visibleStickerItems.length > 0 && visibleStickerItems.every((it) => next[it.id]);
				for (const it of visibleStickerItems) next[it.id] = !allOn;
				setSelected(next);
			};
			const batchRemove = async () => {
				if (selectedIds.length === 0) return;
				if (typeof window !== "undefined" && typeof window.confirm === "function" && !window.confirm(`确定删除选中的 ${selectedIds.length} 个表情包吗？本地图片文件也会一起删除。`)) return;
				setBatchBusy("remove");
				setNotice({ ok: true, text: `正在删除 ${selectedIds.length} 个表情包…` });
				try {
					const res = await rpcCall(STICKER_RPC_ENDPOINT, STICKER_METHODS.removeMany, withApp({ ids: selectedIds }), 3e4);
					setSelected({});
					setNotice({ ok: true, text: `已删除 ${res.removed} 个表情包${res.missing?.length ? `（${res.missing.length} 个未找到）` : ""}` });
					await refresh();
				} catch (err) {
					setNotice({ ok: false, text: `批量删除失败：${addError(err)}` });
				} finally { setBatchBusy(""); }
			};
			const batchRelabel = async (all = false) => {
				const ids = all ? [] : selectedIds;
				if (!all && ids.length === 0) return;
				setBatchBusy("relabel");
				setNotice({ ok: true, text: all ? `正在补审未识别标签的表情（最多 60 张）…` : `正在重新识别选中的 ${ids.length} 张表情（最多 60 张）…` });
				try {
					const res = await rpcCall(STICKER_RPC_ENDPOINT, STICKER_METHODS.relabel, withApp(all ? { all: true } : { ids }), 30 * 60 * 1e3);
					const failedText = Array.isArray(res.failed) && res.failed.length > 0 ? `；失败 ${res.failed.length} 张（${res.failed[0].error || "未知错误"}）` : "";
					setNotice({ ok: res.updated > 0 || !failedText, text: `识别完成：成功 ${res.updated} 张${res.remaining > 0 ? `，还有 ${res.remaining} 张未处理（再点一次继续）` : ""}${failedText}` });
					if (!all) setSelected({});
					await refresh();
				} catch (err) {
					setNotice({ ok: false, text: `识别失败：${addError(err)}` });
				} finally { setBatchBusy(""); }
			};
			const doExport = async () => {
				setBatchBusy("export");
				setNotice({ ok: true, text: "正在导出表情包库（含 index.json 与标签文件夹）…" });
				try {
					const res = await rpcCall(STICKER_RPC_ENDPOINT, STICKER_METHODS.export, withApp({}), 12e4);
					setNotice({ ok: true, text: `已导出表情包库（${res.format === "zip" ? "zip" : "文件夹"}）：${res.path}${res.note ? `（${res.note}）` : ""}` });
				} catch (err) {
					setNotice({ ok: false, text: `导出失败：${addError(err)}` });
				} finally { setBatchBusy(""); }
			};
			const doImport = async () => {
				const p = importPath.trim();
				if (p === "") { setNotice({ ok: false, text: "请先在下方输入导出的 zip 文件（或文件夹）路径" }); return; }
				setBatchBusy("import");
				setNotice({ ok: true, text: "正在导入表情包库…" });
				try {
					const res = await rpcCall(STICKER_RPC_ENDPOINT, STICKER_METHODS.import, withApp({ path: p }), 12e4);
					setNotice({ ok: true, text: `导入完成：新增 ${res.imported} 张${res.skippedCount ? `，跳过 ${res.skippedCount} 张` : ""}；当前共 ${res.total} 张` });
					setImportPath("");
					await refresh();
				} catch (err) {
					setNotice({ ok: false, text: `导入失败：${addError(err)}` });
				} finally { setBatchBusy(""); }
			};
			(0, react.useEffect)(() => {
				if (folderFilter !== "" && !stickerFolders.some((f) => f.name === folderFilter)) setFolderFilter("");
			}, [folderFilter, stickerFolders]);
			const readBase64 = (file) => new Promise((resolveData, reject) => {
				const reader = new FileReader();
				reader.onload = () => {
					const text = String(reader.result || "");
					const comma = text.indexOf(",");
					resolveData(comma >= 0 ? text.slice(comma + 1) : text);
				};
				reader.onerror = () => reject(reader.error ?? new Error("读取文件失败"));
				reader.readAsDataURL(file);
			});
			const uploadPayload = (fileName, dataBase64, force) => ({
				fileName,
				dataBase64,
				convertToGif: typeof convertToGif === "boolean" ? convertToGif : null,
				autoLabel: typeof autoLabel === "boolean" ? autoLabel : null,
				force
			});
			const addError = (err) => err instanceof Error ? err.message : String(err);
			/** 用库里的第一张表情测试「表情包管理模型」能否正确识别并返回标签（不入库） */
			const testLabelModel = (0, react.useCallback)(async () => {
				const sample = items.find((it) => it && typeof it.dataUrl === "string" && it.dataUrl.length > 0);
				if (!sample) {
					setNotice({ ok: false, text: "库里还没有可测试的表情包：先上传一张图片再点「测试识别」。" });
					return;
				}
				setTesting(true);
				setNotice({ ok: true, text: `正在用表情包管理模型识别「${sample.name || sample.id}」…` });
				try {
					const res = await rpcCall(STICKER_RPC_ENDPOINT, STICKER_METHODS.test, withApp({
						fileName: sample.file || "test.png",
						dataBase64: sample.dataUrl
					}), 9e4);
					if (!aliveRef.current) return;
					const lb = res.labels ?? {};
					const bits = [];
					if (lb.name) bits.push(`名称：${lb.name}`);
					if (lb.emotion) bits.push(`情绪：${lb.emotion}`);
					if (lb.scene) bits.push(`场合：${lb.scene}`);
					if (Array.isArray(lb.tags) && lb.tags.length > 0) bits.push(`标签：${lb.tags.join(" / ")}`);
					setNotice({ ok: true, text: `识别成功（${res.provider || ""}/${res.model || ""}）：${bits.length > 0 ? bits.join("；") : JSON.stringify(lb)}` });
				} catch (err) {
					if (aliveRef.current) setNotice({ ok: false, text: `识别测试失败：${addError(err)}` });
				} finally {
					if (aliveRef.current) setTesting(false);
				}
			}, [items]);
			const uploadOne = (0, react.useCallback)(async (file) => {
				const fileName = file.name || "sticker.png";
				if (!/^image\//.test(file.type || "") && !/\.(png|jpe?g|gif|webp|bmp)$/i.test(fileName)) {
					setNotice({ ok: false, text: `跳过非图片文件：${fileName}` });
					return "failed";
				}
				setUploading(true);
				setNotice({ ok: true, text: `正在上传并处理 ${fileName}…（AI 自动命名可能需要几秒）` });
				try {
					const dataBase64 = await readBase64(file);
					const res = await rpcCall(STICKER_RPC_ENDPOINT, STICKER_METHODS.add, withApp(uploadPayload(fileName, dataBase64, false)), 12e4);
					if (!aliveRef.current) return "failed";
					if (res.status === "similar") {
						setSimilar({ fileName, dataBase64, list: Array.isArray(res.similar) ? res.similar : [] });
						setNotice({ ok: true, text: `${fileName} 与库里已有表情相似（图片相似度高于 80%），请确认是否保留。` });
						return "similar";
					}
					const it = res.item ?? {};
					const bits = [`已入库：${it.name || fileName}`];
					if (res.autoLabeled) bits.push("AI 已自动命名并打标签");
					if (res.labelError) bits.push(`AI 自动命名未成功（${res.labelError}）`);
					const labelBits = [it.emotion, it.scene, ...(Array.isArray(it.tags) ? it.tags : [])].map((t) => String(t || "").trim()).filter(Boolean);
					if (labelBits.length > 0) bits.push(`标签：${labelBits.join(" / ")}`);
					if (it.folder) bits.push(`📁 ${it.folder}/`);
					if (res.similaritySkipped) bits.push(`相似度查重未执行（${res.similaritySkipped}）`);
					setNotice({ ok: true, text: bits.join("；") });
					await refresh();
					return "done";
				} catch (err) {
					if (aliveRef.current) setNotice({ ok: false, text: `上传失败：${addError(err)}` });
					return "failed";
				} finally {
					if (aliveRef.current) setUploading(false);
				}
			}, [convertToGif, autoLabel, refresh]);
			const onFiles = (0, react.useCallback)(async (fileList) => {
				const files = Array.from(fileList ?? []);
				if (files.length === 0) return;
				setSimilar(null);
				for (const file of files) {
					const r = await uploadOne(file);
					if (r === "similar") break;
				}
			}, [uploadOne]);
			const confirmKeep = (0, react.useCallback)(async () => {
				if (!similar) return;
				setUploading(true);
				setNotice({ ok: true, text: `正在保留 ${similar.fileName}…` });
				try {
					const res = await rpcCall(STICKER_RPC_ENDPOINT, STICKER_METHODS.add, withApp(uploadPayload(similar.fileName, similar.dataBase64, true)), 12e4);
					if (!aliveRef.current) return;
					const it = res.item ?? {};
					const bits = [`已保留并入库：${it.name || similar.fileName}`];
					if (res.autoLabeled) bits.push("AI 已自动命名并打标签");
					if (res.labelError) bits.push(`AI 自动命名未成功（${res.labelError}）`);
					const keepLabelBits = [it.emotion, it.scene, ...(Array.isArray(it.tags) ? it.tags : [])].map((t) => String(t || "").trim()).filter(Boolean);
					if (keepLabelBits.length > 0) bits.push(`标签：${keepLabelBits.join(" / ")}`);
					if (it.folder) bits.push(`📁 ${it.folder}/`);
					setNotice({ ok: true, text: bits.join("；") });
					setSimilar(null);
					await refresh();
				} catch (err) {
					if (aliveRef.current) setNotice({ ok: false, text: `保留失败：${addError(err)}` });
				} finally {
					if (aliveRef.current) setUploading(false);
				}
			}, [similar, convertToGif, autoLabel, refresh]);
			const confirmDrop = () => {
				if (!similar) return;
				const nm = similar.fileName;
				setSimilar(null);
				setNotice({ ok: true, text: `已放弃保留 ${nm}（未入库）。想给已有表情补标签可在 QQ 里让机器人更新。` });
			};
			(0, react.useEffect)(() => {
				if (similar && aliveRef.current) setUploading(false);
			}, [similar]);
			const stickerAuditAction = async (action) => {
				setBatchBusy(action);
				try {
					const res = await rpcCall(STICKER_RPC_ENDPOINT, action === "dedupe" ? STICKER_METHODS.dedupe : STICKER_METHODS.audit, withApp({ action }), 6e4);
					if (!aliveRef.current) return;
					if (action === "dedupe") {
						setNotice({ ok: true, text: `清理重复完成：删除 ${res.removed ?? 0} 张重复图片，保留 ${Array.isArray(res.kept) ? res.kept.length : Number(res.kept ?? 0)} 组中的最优图片${res.removed ? "；列表已刷新" : "（无需清理）"}` });
					} else {
						const r = res.report || res;
						setNotice({ ok: true, text: `体检完成：共 ${r.total ?? res.total ?? 0} 张，重复组 ${(r.duplicateGroups ?? []).length} 组（可清理 ${r.duplicateCount ?? 0} 张），未打标签 ${(r.unlabeled ?? []).length} 张，缺失文件 ${(r.missingFiles ?? []).length} 张，孤立图片 ${(r.orphanFiles ?? []).length} 张` });
					}
					if (action === "dedupe" && res.removed > 0) refresh();
				} catch (err) {
					if (aliveRef.current) setNotice({ ok: false, text: `${action === "dedupe" ? "清理重复" : "体检"}失败：${err instanceof Error ? err.message : String(err)}` });
				} finally { if (aliveRef.current) setBatchBusy(""); }
			};
			return (0, react.createElement)("div", { className: "imqb-stk" },
				(0, react.createElement)("div", { className: "imqb-stk-toolbar" },
					(0, react.createElement)("div", { className: "imqb-stk-heading" },
						(0, react.createElement)("span", { className: "imqb-stk-title" }, "自定义表情包"),
						(0, react.createElement)("span", { className: "imqb-stk-count" }, loading ? "加载中…" : `共 ${items.length} 个${items.length >= 200 ? "（最多显示 200 个）" : ""}`)),
					(0, react.createElement)("div", { className: "imqb-stk-actions" },
						(0, react.createElement)("input", {
							ref: inputRef,
							type: "file",
							accept: "image/png,image/jpeg,image/gif,image/webp,image/bmp",
							multiple: true,
							style: { display: "none" },
							onChange: (event) => {
								onFiles(event.target.files);
								event.target.value = "";
							}
						}),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							type: "button",
							variant: "primary",
							onClick: () => inputRef.current?.click(),
							disabled: uploading
						}, uploading ? "上传中…" : "上传表情包"),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							type: "button",
							variant: "outline",
							onClick: () => { setLoading(true); refresh(); },
							disabled: uploading || testing || loading
						}, "刷新"),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							type: "button",
							variant: "outline",
							onClick: () => { stickerAuditAction("audit"); },
							disabled: uploading || testing || loading || batchBusy !== "",
							title: "体检表情包库：重复图片、未识别标签、缺失文件、孤立图片"
						}, batchBusy === "audit" ? "体检中…" : "体检"),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							type: "button",
							variant: "outline",
							onClick: () => { stickerAuditAction("dedupe"); },
							disabled: uploading || testing || loading || batchBusy !== "",
							title: "清理精确重复的表情包图片（保留使用次数最多、最早的一张）"
						}, batchBusy === "dedupe" ? "清理中…" : "清理重复"),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							type: "button",
							variant: "outline",
							onClick: () => { testLabelModel(); },
							disabled: uploading || testing || loading,
							title: "用库里第一张表情测试「表情包管理模型」能否正确识别图片并返回标签"
						}, testing ? "识别中…" : "测试识别"))),
				(0, react.createElement)("div", {
					className: "imqb-stk-drop",
					"data-over": dragOver ? "true" : "false",
					onDragOver: (event) => {
						event.preventDefault();
						if (!dragOver) setDragOver(true);
					},
					onDragLeave: () => setDragOver(false),
					onDrop: (event) => {
						event.preventDefault();
						setDragOver(false);
						if (!uploading) onFiles(event.dataTransfer?.files);
					}
				}, "把表情包图片拖到这里，或点「上传表情包」（支持多张：png / jpg / gif / webp / bmp）。上传后 AI 会看图起名打标签，标签直接显示在每张图片下方。"),
				notice === null ? null : (0, react.createElement)("p", { className: "imqb-stk-notice" + (notice.ok ? "" : " imqb-stk-notice-err"), role: "status" }, notice.text),
				similar === null ? null : (0, react.createElement)("div", { className: "imqb-stk-similar" },
					(0, react.createElement)("p", { className: "imqb-stk-similar-title" }, `库里已有 ${similar.list.length} 个相似表情（相似度 > 80%），「${similar.fileName}」还没入库。要保留这张新表情吗？`),
					(0, react.createElement)("ul", { className: "imqb-stk-similar-list" }, ...similar.list.map((s) => (0, react.createElement)("li", { className: "imqb-stk-similar-item", key: s.item.id },
						s.item.dataUrl ? (0, react.createElement)("img", { className: "imqb-stk-similar-thumb", src: s.item.dataUrl, alt: s.item.name }) : null,
						(0, react.createElement)("span", { className: "imqb-stk-similar-text" }, `相似度 ${s.similarity}%｜${s.item.name}`)))),
					(0, react.createElement)("div", { className: "imqb-stk-similar-actions" },
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", onClick: confirmKeep, disabled: uploading }, uploading ? "处理中…" : "仍然保留新图"),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", onClick: confirmDrop, disabled: uploading }, "不保留，放弃上传"))),
				error === null ? null : (0, react.createElement)("p", { className: "imqb-stk-notice imqb-stk-notice-err", role: "alert" }, `表情包库读取失败：${error}`),
				loading ? null : items.length === 0 ? (0, react.createElement)("p", { className: "imqb-stk-empty" }, error === null ? "还没有自定义表情包，点右上角「上传表情包」添加第一张吧。" : "加载失败后暂无数据；确认 QQ 插件已绑定并启用后可点「刷新」重试。") : [
					stickerFolders.length > 0 ? (0, react.createElement)("div", { className: "imqb-stk-folders", key: "folders", role: "tablist", "aria-label": "标签文件夹" },
						(0, react.createElement)("span", { className: "imqb-cfg-hint", style: { margin: 0 } }, "标签文件夹："),
						(0, react.createElement)("button", { type: "button", role: "tab", "aria-selected": folderFilter === "", className: "imqb-stk-folder-btn" + (folderFilter === "" ? " is-active" : ""), onClick: () => setFolderFilter(""), key: "__all" }, `全部 (${items.length})`),
						...stickerFolders.map((f) => (0, react.createElement)("button", { type: "button", role: "tab", "aria-selected": folderFilter === f.name, className: "imqb-stk-folder-btn" + (folderFilter === f.name ? " is-active" : ""), onClick: () => setFolderFilter(f.name), key: f.name, title: `标签文件夹：${f.name}/` }, `📁 ${f.name} (${f.count})`))) : null,
					(0, react.createElement)("div", { className: "imqb-stk-manage" },
						(0, react.createElement)("input", {
							type: "text",
							className: "imqb-stk-search",
							placeholder: "搜索表情包（名称 / 情绪 / 场合 / 标签 / 文件夹）",
							value: query,
							onChange: (event) => setQuery(event.target.value),
							"aria-label": "搜索表情包"
						}),
						(0, react.createElement)("div", { className: "imqb-stk-batchbar" },
							(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", onClick: () => { setSelectMode((v) => !v); setSelected({}); }, disabled: uploading || batchBusy !== "" }, selectMode ? "完成选择" : "选择"),
							selectMode ? (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", onClick: selectAllVisible, disabled: visibleStickerItems.length === 0 }, visibleStickerItems.length > 0 && visibleStickerItems.every((it) => selected[it.id]) ? "取消全选" : "全选当前") : null,
							selectMode ? (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", onClick: batchRemove, disabled: selectedIds.length === 0 || batchBusy !== "" }, batchBusy === "remove" ? "删除中…" : `删除选中（${selectedIds.length}）`) : null,
							selectMode ? (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", onClick: () => batchRelabel(false), disabled: selectedIds.length === 0 || batchBusy !== "" }, batchBusy === "relabel" ? "识别中…" : `重新识别选中（${selectedIds.length}）`) : null,
							(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", onClick: () => batchRelabel(true), disabled: batchBusy !== "" || unlabeledCount === 0, title: "对所有没有情绪和关键词标签的表情重新调用表情包管理模型识别" }, batchBusy === "relabel" ? "识别中…" : `补审未识别标签（${unlabeledCount}）`)),
						(0, react.createElement)("div", { className: "imqb-stk-batchbar" },
							(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", onClick: doExport, disabled: batchBusy !== "" || items.length === 0, title: "把整个表情包库（index.json + 标签文件夹里的图片）导出成 zip" }, batchBusy === "export" ? "导出中…" : "导出表情包库"),
							(0, react.createElement)("input", { type: "text", className: "imqb-stk-search", placeholder: "导入：粘贴导出的 zip 路径（或导出的文件夹路径）", value: importPath, onChange: (event) => setImportPath(event.target.value), "aria-label": "导入表情包库路径" }),
							(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", onClick: doImport, disabled: batchBusy !== "" || importPath.trim() === "" }, batchBusy === "import" ? "导入中…" : "导入"))),
					(0, react.createElement)("div", { className: "imqb-stk-gridWrap", key: "grid" }, visibleStickerItems.length === 0 ? (0, react.createElement)("p", { className: "imqb-stk-empty" }, "没有匹配的表情包，换个关键词或切回「全部」。") : (0, react.createElement)("div", { className: "imqb-stk-grid" }, ...visibleStickerItems.map((it) => (0, react.createElement)(StickerCard, { key: it.id, item: it, selectMode, selected: Boolean(selected[it.id]), onToggle: toggleSelect }))))
				]);
		}
		/** v0.56.0：设置页「表情包」分栏 —— 自定义表情包 / QQ 原生表情包 / emoji / 颜文字 */
		const STICKER_CATALOG_TABS = [
			{ id: "custom", label: "自定义表情包" },
			{ id: "qqface", label: "QQ 原生表情包" },
			{ id: "emoji", label: "emoji" },
			{ id: "kaomoji", label: "颜文字" }
		];
		const _stickerH = (type, props, ...children) => (0, react.createElement)(type, props, ...children);
		function _stickerWithApp(appId, payload) {
			return appId ? { ...payload, appId } : payload;
		}
		function _stickerTypeShort(type) {
			const s = String(type || "");
			if (s.includes("Lottie")) return "动画";
			if (s.includes("Unicode")) return "符号";
			if (s.includes("活动")) return "活动";
			if (s.includes("互动玩法")) return "玩法";
			if (s.includes("互动")) return "互动";
			if (s.includes("经典")) return "经典";
			return s.slice(0, 4) || "";
		}
		function StickerTypeChips({ options, value, onChange, allLabel = "全部", ariaLabel }) {
			const all = [{ id: "", label: allLabel }, ...options];
			return _stickerH("div", { className: "imqb-cat-chips", role: "tablist", "aria-label": ariaLabel || "分类" },
				...all.map((opt) => _stickerH("button", {
					key: "__chip_" + opt.id,
					type: "button",
					role: "tab",
					"aria-selected": value === opt.id,
					className: "imqb-stk-folder-btn" + (value === opt.id ? " is-active" : ""),
					onClick: () => onChange(opt.id)
				}, opt.label)));
		}
		function QQFaceCatalog({ appId }) {
			const [state, setState] = (0, react.useState)({ loading: true, error: null, data: null });
			const [images, setImages] = (0, react.useState)({});
			const [imageProgress, setImageProgress] = (0, react.useState)({ done: 0, total: 0 });
			const [imagesLoading, setImagesLoading] = (0, react.useState)(false);
			const [query, setQuery] = (0, react.useState)("");
			const [typeFilter, setTypeFilter] = (0, react.useState)("");
			const aliveRef = (0, react.useRef)(true);
			(0, react.useEffect)(() => () => { aliveRef.current = false; }, []);
			(0, react.useEffect)(() => {
				let cancelled = false;
				setState({ loading: true, error: null, data: null });
				setImages({});
				setImageProgress({ done: 0, total: 0 });
				(async () => {
					try {
						const res = await rpcCall(STICKER_RPC_ENDPOINT, STICKER_METHODS.qqface, _stickerWithApp(appId, {}), 20e3);
						if (!cancelled) setState({ loading: false, error: null, data: res });
					} catch (err) {
						if (!cancelled) setState({ loading: false, error: err instanceof Error ? err.message : String(err), data: null });
					}
				})();
				return () => { cancelled = true; };
			}, [appId]);
			(0, react.useEffect)(() => {
				const data = state.data;
				if (!data) return;
				const files = (Array.isArray(data.items) ? data.items : []).filter((it) => it && it.hasImage && it.file).map((it) => it.file);
				if (files.length === 0) return;
				let cancelled = false;
				setImagesLoading(true);
				setImageProgress({ done: 0, total: files.length });
				(async () => {
					const batchSize = 60;
					for (let i = 0; i < files.length; i += batchSize) {
						if (cancelled) return;
						const batch = files.slice(i, i + batchSize);
						try {
							const res = await rpcCall(STICKER_RPC_ENDPOINT, STICKER_METHODS.qqfaceImages, _stickerWithApp(appId, { files: batch }), 30e3);
							if (!cancelled && res && res.images) setImages((prev) => ({ ...prev, ...res.images }));
						} catch { /* 单批失败不阻塞其余表情加载 */ }
						if (!cancelled) setImageProgress({ done: Math.min(files.length, i + batch.length), total: files.length });
					}
					if (!cancelled) setImagesLoading(false);
				})();
				return () => { cancelled = true; };
			}, [state.data, appId]);
			const data = state.data;
			const items = Array.isArray(data?.items) ? data.items : [];
			const types = Array.isArray(data?.types) ? data.types : [];
			const visible = (0, react.useMemo)(() => {
				const q = query.trim().toLowerCase();
				return items.filter((it) => {
					if (typeFilter && it.type !== typeFilter) return false;
					if (!q) return true;
					const text = [it.name, it.code, String(it.qq), String(it.id), it.meaning, it.emoji, ...(Array.isArray(it.tags) ? it.tags : [])].join(" ").toLowerCase();
					return text.includes(q);
				});
			}, [items, typeFilter, query]);
			const countText = state.loading
				? "加载中…"
				: data
					? `共 ${data.count} 个 · 有图 ${data.withImage} 个${visible.length !== data.count ? ` · 当前匹配 ${visible.length} 个` : ""}`
					: "";
			return _stickerH("div", { className: "imqb-stk-catalog", "data-catalog": "qqface" },
				_stickerH("div", { className: "imqb-stk-toolbar" },
					_stickerH("div", { className: "imqb-stk-heading" },
						_stickerH("span", { className: "imqb-stk-title" }, "QQ 原生表情包"),
						_stickerH("span", { className: "imqb-stk-count" }, countText))),
				_stickerH("input", {
					type: "text",
					className: "imqb-stk-search",
					placeholder: "搜索 QQ 原生表情（中文名 / /表情代码 / QQ 编号 / 含义）",
					value: query,
					onChange: (event) => setQuery(event.target.value),
					"aria-label": "搜索 QQ 原生表情"
				}),
				_stickerH(StickerTypeChips, {
					options: types.map((t) => ({ id: t, label: `${t}（${items.filter((it) => it.type === t).length}）` })),
					value: typeFilter,
					onChange: setTypeFilter,
					allLabel: `全部（${items.length}）`,
					ariaLabel: "QQ 原生表情类型"
				}),
				state.error ? _stickerH("p", { className: "imqb-stk-notice imqb-stk-notice-err", role: "alert" }, `QQ 原生表情读取失败：${state.error}`) : null,
				state.loading ? _stickerH("div", { className: "imqb-cat-loading" }, "正在读取 QQ 原生表情库…") : null,
				!state.loading && !state.error && visible.length === 0 ? _stickerH("p", { className: "imqb-stk-empty" }, "没有匹配的 QQ 原生表情，换个关键词或切回「全部」试试。") : null,
				!state.loading && !state.error && visible.length > 0 ? _stickerH("div", { className: "imqb-cat-gridWrap" },
					_stickerH("div", { className: "imqb-cat-grid" },
						...visible.map((it) => {
							const src = it.file ? images[it.file] : "";
							const fallback = it.emoji || it.code || (it.name ? it.name.slice(0, 2) : "—");
							return _stickerH("div", {
								className: "imqb-cat-card",
								key: "qqface-" + (it.id || it.name),
								title: `${it.name}${it.file ? ` · ${it.file}` : ""}${it.meaning ? ` · ${it.meaning}` : ""}`
							},
								_stickerH("div", { className: "imqb-cat-thumbBox" },
									src
										? _stickerH("img", { className: "imqb-cat-thumb", src, alt: it.name, loading: "lazy" })
										: _stickerH("span", { className: "imqb-cat-fallback", "aria-label": it.hasImage ? "图片加载中" : "暂无图片" }, it.hasImage ? "…" : fallback),
									it.type ? _stickerH("span", { className: "imqb-stk-badge" }, _stickerTypeShort(it.type)) : null),
								_stickerH("div", { className: "imqb-cat-name" }, it.name || it.code || `#${it.id}`),
								_stickerH("div", { className: "imqb-cat-sub", title: it.file ? `${it.file} · ${it.type}` : it.type }, `#${it.id}${it.qq ? ` · QQ ${it.qq}` : ""}`));
						})) ) : null,
				imagesLoading || imageProgress.total > 0 ? _stickerH("p", { className: "imqb-cfg-hint", style: { margin: 0 } }, imagesLoading ? `正在加载表情图片 ${imageProgress.done}/${imageProgress.total}…` : `表情图片已加载 ${imageProgress.done}/${imageProgress.total}`) : null,
				_stickerH("p", { className: "imqb-cfg-hint", style: { margin: 0 } }, data?.source ? `数据来源：${data.source}${data.syncedAt ? `（同步于 ${data.syncedAt}）` : ""}。` : "数据来源：QFace QQNT 表情库。"));
		}
		function EmojiCatalog({ appId }) {
			const [state, setState] = (0, react.useState)({ loading: true, error: null, data: null });
			const [query, setQuery] = (0, react.useState)("");
			const [catFilter, setCatFilter] = (0, react.useState)("");
			const [limit, setLimit] = (0, react.useState)(240);
			(0, react.useEffect)(() => {
				let cancelled = false;
				setState({ loading: true, error: null, data: null });
				(async () => {
					try {
						const res = await rpcCall(STICKER_RPC_ENDPOINT, STICKER_METHODS.emoji, _stickerWithApp(appId, {}), 20e3);
						if (!cancelled) setState({ loading: false, error: null, data: res });
					} catch (err) {
						if (!cancelled) setState({ loading: false, error: err instanceof Error ? err.message : String(err), data: null });
					}
				})();
				return () => { cancelled = true; };
			}, [appId]);
			const data = state.data;
			const items = Array.isArray(data?.items) ? data.items : [];
			const categories = Array.isArray(data?.categories) ? data.categories : [];
			const visible = (0, react.useMemo)(() => {
				const q = query.trim().toLowerCase();
				return items.filter((it) => {
					if (catFilter && it.category !== catFilter) return false;
					if (!q) return true;
					return `${it.char} ${it.name} ${it.keywords || ""}`.toLowerCase().includes(q);
				});
			}, [items, catFilter, query]);
			const shown = visible.slice(0, limit);
			return _stickerH("div", { className: "imqb-stk-catalog", "data-catalog": "emoji" },
				_stickerH("div", { className: "imqb-stk-toolbar" },
					_stickerH("div", { className: "imqb-stk-heading" },
						_stickerH("span", { className: "imqb-stk-title" }, "emoji"),
						_stickerH("span", { className: "imqb-stk-count" }, state.loading ? "加载中…" : data ? `共 ${data.count} 个 · 当前匹配 ${visible.length} 个` : ""))),
				_stickerH("input", {
					type: "text",
					className: "imqb-stk-search",
					placeholder: "搜索 emoji（中文名 / emoji 字符 / 关键词）",
					value: query,
					onChange: (event) => { setQuery(event.target.value); setLimit(240); },
					"aria-label": "搜索 emoji"
				}),
				_stickerH(StickerTypeChips, {
					options: categories.map((c) => ({ id: c.id, label: `${c.icon || ""} ${c.label}（${items.filter((it) => it.category === c.id).length}）`.trim() })),
					value: catFilter,
					onChange: (id) => { setCatFilter(id); setLimit(240); },
					allLabel: `全部（${items.length}）`,
					ariaLabel: "emoji 分类"
				}),
				state.error ? _stickerH("p", { className: "imqb-stk-notice imqb-stk-notice-err", role: "alert" }, `emoji 目录读取失败：${state.error}`) : null,
				state.loading ? _stickerH("div", { className: "imqb-cat-loading" }, "正在读取 emoji 目录…") : null,
				!state.loading && !state.error && visible.length === 0 ? _stickerH("p", { className: "imqb-stk-empty" }, "没有匹配的 emoji，换个关键词或分类试试。") : null,
				!state.loading && !state.error && shown.length > 0 ? _stickerH("div", { className: "imqb-cat-gridWrap" },
					_stickerH("div", { className: "imqb-cat-grid imqb-cat-grid--emoji" },
						...shown.map((it) => _stickerH("div", {
							className: "imqb-cat-card imqb-cat-emoji-card",
							key: "emoji-" + it.char,
							title: `${it.name}${it.keywords ? ` · ${it.keywords}` : ""}`
						},
							_stickerH("span", { className: "imqb-cat-emoji", role: "img", "aria-label": it.name }, it.char),
							_stickerH("div", { className: "imqb-cat-name" }, it.name))))) : null,
				!state.loading && !state.error && visible.length > shown.length ? _stickerH("div", { className: "imqb-cat-more" },
					_stickerH(_deepseek_ai_dsh_client_ui_primitives.Button, {
						type: "button",
						variant: "outline",
						onClick: () => setLimit((n) => n + 240)
					}, `显示更多（已显示 ${shown.length}/${visible.length}）`)) : null,
				_stickerH("p", { className: "imqb-cfg-hint", style: { margin: 0 } }, data?.source ? `数据来源：${data.source}，按类别整理展示。` : "数据来源：Unicode Emoji + CLDR 中文名称。"));
		}
		function KaomojiCatalog({ appId }) {
			const [state, setState] = (0, react.useState)({ loading: true, error: null, data: null });
			const [query, setQuery] = (0, react.useState)("");
			const [catFilter, setCatFilter] = (0, react.useState)("");
			(0, react.useEffect)(() => {
				let cancelled = false;
				setState({ loading: true, error: null, data: null });
				(async () => {
					try {
						const res = await rpcCall(STICKER_RPC_ENDPOINT, STICKER_METHODS.kaomoji, _stickerWithApp(appId, {}), 20e3);
						if (!cancelled) setState({ loading: false, error: null, data: res });
					} catch (err) {
						if (!cancelled) setState({ loading: false, error: err instanceof Error ? err.message : String(err), data: null });
					}
				})();
				return () => { cancelled = true; };
			}, [appId]);
			const data = state.data;
			const items = Array.isArray(data?.items) ? data.items : [];
			const categories = Array.isArray(data?.categories) ? data.categories : [];
			const visible = (0, react.useMemo)(() => {
				const q = query.trim().toLowerCase();
				return items.filter((it) => {
					if (catFilter && it.category !== catFilter) return false;
					if (!q) return true;
					return `${it.text} ${it.label || ""}`.toLowerCase().includes(q);
				});
			}, [items, catFilter, query]);
			return _stickerH("div", { className: "imqb-stk-catalog", "data-catalog": "kaomoji" },
				_stickerH("div", { className: "imqb-stk-toolbar" },
					_stickerH("div", { className: "imqb-stk-heading" },
						_stickerH("span", { className: "imqb-stk-title" }, "颜文字"),
						_stickerH("span", { className: "imqb-stk-count" }, state.loading ? "加载中…" : data ? `共 ${data.count} 个 · ${categories.length} 个分类 · 当前匹配 ${visible.length} 个` : ""))),
				_stickerH("input", {
					type: "text",
					className: "imqb-stk-search",
					placeholder: "搜索颜文字（颜文字内容 / 含义）",
					value: query,
					onChange: (event) => setQuery(event.target.value),
					"aria-label": "搜索颜文字"
				}),
				_stickerH(StickerTypeChips, {
					options: categories.map((c) => ({ id: c.id, label: `${c.icon || ""} ${c.label}（${items.filter((it) => it.category === c.id).length}）`.trim() })),
					value: catFilter,
					onChange: setCatFilter,
					allLabel: `全部（${items.length}）`,
					ariaLabel: "颜文字分类"
				}),
				state.error ? _stickerH("p", { className: "imqb-stk-notice imqb-stk-notice-err", role: "alert" }, `颜文字目录读取失败：${state.error}`) : null,
				state.loading ? _stickerH("div", { className: "imqb-cat-loading" }, "正在读取颜文字目录…") : null,
				!state.loading && !state.error && visible.length === 0 ? _stickerH("p", { className: "imqb-stk-empty" }, "没有匹配的颜文字，换个关键词或分类试试。") : null,
				!state.loading && !state.error && visible.length > 0 ? _stickerH("div", { className: "imqb-cat-gridWrap" },
					_stickerH("div", { className: "imqb-cat-kao-grid" },
						...visible.map((it) => _stickerH("div", {
							className: "imqb-cat-card imqb-cat-kao-card",
							key: "kao-" + it.text,
							title: `${it.text}${it.label ? ` · ${it.label}` : ""}`
						},
							_stickerH("div", { className: "imqb-cat-kao-text" }, it.text),
							it.label ? _stickerH("div", { className: "imqb-cat-kao-label" }, it.label) : null))) ) : null,
				_stickerH("p", { className: "imqb-cfg-hint", style: { margin: 0 } }, data?.source ? `数据来源：${data.source}。` : "公开颜文字合集整理，按情绪/场景分类。"));
		}
		function StickerPanel(props) {
			const [tab, setTab] = (0, react.useState)("custom");
			return _stickerH("div", { className: "imqb-stk-panel" },
				_stickerH("div", { className: "imqb-stk-tabs", role: "tablist", "aria-label": "表情包分类" },
					...STICKER_CATALOG_TABS.map((t) => _stickerH("button", {
						key: t.id,
						type: "button",
						role: "tab",
						"aria-selected": tab === t.id,
						"data-sticker-tab": t.id,
						className: "imqb-stk-tab" + (tab === t.id ? " is-active" : ""),
						onClick: () => setTab(t.id)
					}, t.label))),
				tab === "custom"
					? _stickerH(StickerManager, props)
					: tab === "qqface"
						? _stickerH(QQFaceCatalog, { appId: props.appId })
						: tab === "emoji"
							? _stickerH(EmojiCatalog, { appId: props.appId })
							: _stickerH(KaomojiCatalog, { appId: props.appId }));
		}

		/** 记忆管理（v0.15.0）：查看 / 搜索 / 编辑 / 删除长期记忆（与 memory_* 工具共用 memory.json） */
		function MemoryManager({ appId }) {
			const withApp = (payload) => (appId ? { ...payload, appId } : payload);
			const [items, setItems] = (0, react.useState)([]);
			const [count, setCount] = (0, react.useState)(0);
			const [stats, setStats] = (0, react.useState)(null);
			const [dir, setDir] = (0, react.useState)("");
			const [query, setQuery] = (0, react.useState)("");
			const [kindFilter, setKindFilter] = (0, react.useState)("");
			const [scopeFilter, setScopeFilter] = (0, react.useState)("");
			const [loading, setLoading] = (0, react.useState)(true);
			const [busy, setBusy] = (0, react.useState)("");
			const [notice, setNotice] = (0, react.useState)(null);
			const importRef = (0, react.useRef)(null);
			const aliveRef = (0, react.useRef)(true);
			(0, react.useEffect)(() => () => { aliveRef.current = false; }, []);
			const load = (0, react.useCallback)(async (q, k, sc) => {
				setLoading(true);
				try {
					const res = await rpcCall(MEMORY_RPC_ENDPOINT, MEMORY_METHODS.list, withApp({ query: q ?? "", kind: k ?? "", scope: sc ?? "" }), 15e3);
					if (!aliveRef.current) return;
					setItems(Array.isArray(res.items) ? res.items : []);
					setCount(res.count ?? 0);
					setStats(res.stats ?? null);
					setDir(res.dir ?? "");
					setNotice(null);
				} catch (err) {
					if (aliveRef.current) setNotice({ ok: false, text: `读取记忆失败：${err instanceof Error ? err.message : String(err)}` });
				} finally {
					if (aliveRef.current) setLoading(false);
				}
			}, [appId]);
			(0, react.useEffect)(() => { load("", "", ""); }, [load]);
			const downloadText = (name, text, mime) => {
				const blob = new Blob([text], { type: mime || "text/plain;charset=utf-8" });
				const url = URL.createObjectURL(blob);
				const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
				setTimeout(() => URL.revokeObjectURL(url), 1500);
			};
			const exportMemory = async (format) => {
				setBusy("export");
				try {
					const res = await rpcCall(MEMORY_RPC_ENDPOINT, MEMORY_METHODS.export, withApp({}), 2e4);
					if (!aliveRef.current) return;
					const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 16);
					if (format === "md") downloadText(`qqbot-memory-${stamp}.md`, res.markdown || "", "text/markdown;charset=utf-8");
					else downloadText(`qqbot-memory-${stamp}.json`, res.json || "{}", "application/json;charset=utf-8");
					setNotice({ ok: true, text: `已导出 ${res.count ?? 0} 条记忆（${format === "md" ? "Markdown" : "JSON"}）` });
				} catch (err) { setNotice({ ok: false, text: `导出记忆失败：${err instanceof Error ? err.message : String(err)}` }); }
				finally { if (aliveRef.current) setBusy(""); }
			};
			const importMemoryFile = async (file) => {
				if (!file) return;
				setBusy("import");
				try {
					const text = await file.text();
					const res = await rpcCall(MEMORY_RPC_ENDPOINT, MEMORY_METHODS.import, withApp({ data: text }), 3e4);
					if (!aliveRef.current) return;
					await load(query, kindFilter, scopeFilter);
					setNotice({ ok: true, text: `导入完成：新增 ${res.added ?? 0} 条，跳过重复 ${res.skipped ?? 0} 条${res.invalid ? `，无效 ${res.invalid} 条` : ""}；当前共 ${res.total ?? 0} 条` });
				} catch (err) { setNotice({ ok: false, text: `导入记忆失败：${err instanceof Error ? err.message : String(err)}` }); }
				finally { if (aliveRef.current) setBusy(""); }
			};
			const editItem = async (item) => {
				const input = typeof window !== "undefined" && typeof window.prompt === "function" ? window.prompt("修改这条记忆的内容（最多 1000 字）：", item.content) : null;
				if (input === null) return;
				const content = input.trim();
				if (content === "" || content === item.content) return;
				setBusy(item.id);
				try {
					await rpcCall(MEMORY_RPC_ENDPOINT, MEMORY_METHODS.update, withApp({ id: item.id, content }), 15e3);
					await load(query, kindFilter, scopeFilter);
					setNotice({ ok: true, text: "记忆已更新" });
				} catch (err) {
					setNotice({ ok: false, text: `修改失败：${err instanceof Error ? err.message : String(err)}` });
				} finally { setBusy(""); }
			};
			const removeItem = async (item) => {
				if (typeof window !== "undefined" && typeof window.confirm === "function" && !window.confirm(`确定删除这条记忆吗？\n${String(item.content || "").slice(0, 80)}`)) return;
				setBusy(item.id);
				try {
					await rpcCall(MEMORY_RPC_ENDPOINT, MEMORY_METHODS.remove, withApp({ id: item.id }), 15e3);
					await load(query, kindFilter, scopeFilter);
					setNotice({ ok: true, text: "记忆已删除" });
				} catch (err) {
					setNotice({ ok: false, text: `删除失败：${err instanceof Error ? err.message : String(err)}` });
				} finally { setBusy(""); }
			};
			const kindLabel = { fact: "事实", preference: "偏好", event: "事件", profile: "人物", group: "群聊" };
			return (0, react.createElement)("div", { className: "imqb-stk" },
				(0, react.createElement)("div", { className: "imqb-stk-manage" },
					(0, react.createElement)("div", { className: "imqb-mem-toolbar" },
						(0, react.createElement)("input", { type: "text", className: "imqb-stk-search", placeholder: "搜索记忆内容 / 主题 / 标签", value: query, onChange: (event) => setQuery(event.target.value), "aria-label": "搜索记忆" }),
						(0, react.createElement)("select", { className: "imqb-kb-select", "aria-label": "按类型筛选记忆", value: kindFilter, onChange: (event) => { setKindFilter(event.target.value); load(query, event.target.value, scopeFilter); } },
							(0, react.createElement)("option", { value: "" }, "全部类型"),
							(0, react.createElement)("option", { value: "fact" }, "事实"),
							(0, react.createElement)("option", { value: "preference" }, "偏好"),
							(0, react.createElement)("option", { value: "event" }, "事件"),
							(0, react.createElement)("option", { value: "profile" }, "人物"),
							(0, react.createElement)("option", { value: "group" }, "群聊")),
						(0, react.createElement)("input", { type: "text", className: "imqb-stk-search", placeholder: "按范围筛选（如 group:群ID / c2c:用户）", value: scopeFilter, onChange: (event) => setScopeFilter(event.target.value), "aria-label": "按范围筛选记忆" }),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", variant: "outline", onClick: () => { load(query, kindFilter, scopeFilter); }, disabled: loading }, loading ? "读取中…" : "搜索 / 刷新")),
					(0, react.createElement)("div", { className: "imqb-stk-batchbar", style: { flexWrap: "wrap", gap: "6px" } },
						(0, react.createElement)("input", { ref: importRef, type: "file", accept: "application/json,.json", style: { display: "none" }, onChange: (event) => { const f = event.target.files?.[0]; event.target.value = ""; void importMemoryFile(f); } }),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: busy !== "", onClick: () => void exportMemory("json") }, busy === "export" ? "导出中…" : "导出 JSON"),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: busy !== "", onClick: () => void exportMemory("md") }, "导出 Markdown"),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: busy !== "", onClick: () => importRef.current?.click() }, busy === "import" ? "导入中…" : "导入 JSON"),
						(0, react.createElement)("span", { className: "imqb-cfg-hint", style: { margin: 0 } }, "自动学习开关在上方「智能记忆自动提炼」；导入按「范围+内容」去重合并。")),
					(0, react.createElement)("p", { className: "imqb-cfg-hint" }, `共 ${count} 条记忆${stats ? `（群 ${stats.byScope?.group ?? 0} / 私聊 ${stats.byScope?.c2c ?? 0} / 全局 ${stats.byScope?.global ?? 0}）` : ""}${dir ? `｜存储目录：${dir}` : ""}。当前筛选显示 ${items.length} 条；记忆按会话隔离（group:群 / c2c:用户）。`)),
				notice === null ? null : (0, react.createElement)("p", { className: "imqb-stk-notice" + (notice.ok ? "" : " imqb-stk-notice-err"), role: "status" }, notice.text),
				loading && items.length === 0 ? (0, react.createElement)("p", { className: "imqb-stk-empty" }, "正在读取记忆…") : items.length === 0 ? (0, react.createElement)("p", { className: "imqb-stk-empty" }, count === 0 ? "记忆库还是空的：和机器人聊久了，它说「记住…」时就会存进来。" : "没有匹配的记忆。") : (0, react.createElement)("ul", { className: "imqb-mem-list" }, ...items.map((it) => (0, react.createElement)("li", { className: "imqb-mem-item", key: it.id },
					(0, react.createElement)("div", { className: "imqb-mem-meta" },
						(0, react.createElement)("span", { className: "imqb-mem-tag" }, kindLabel[it.kind] || it.kind || "事实"),
						(0, react.createElement)("span", { className: "imqb-mem-tag" }, `★${it.importance ?? 3}`),
						(0, react.createElement)("span", { className: "imqb-mem-tag" }, it.scope ? `范围 ${it.scope}` : "范围 全局（旧数据）"),
						it.subject ? (0, react.createElement)("span", { className: "imqb-mem-tag" }, `主题 ${it.subject}`) : null,
						(0, react.createElement)("span", { className: "imqb-mem-id" }, it.id)),
					(0, react.createElement)("div", { className: "imqb-mem-content" }, it.content),
					(0, react.createElement)("div", { className: "imqb-stk-batchbar" },
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", onClick: () => editItem(it), disabled: busy !== "" }, busy === it.id ? "处理中…" : "编辑"),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", onClick: () => removeItem(it), disabled: busy !== "" }, "删除"))))));
		}
		/** 运行诊断（v0.15.0）：一键检查本机依赖与各模块配置 */
		/** v0.16.0 功能16：定时任务面板（提醒 + 订阅 + 重试队列；按机器人 appId 独立） */
		function JobsPanel({ appId }) {
			const [data, setData] = (0, react.useState)(null);
			const [error, setError] = (0, react.useState)(null);
			const [busyId, setBusyId] = (0, react.useState)("");
			const load = (0, react.useCallback)(async () => {
				try {
					const r = await rpcCall(JOBS_RPC_ENDPOINT, JOBS_METHODS.list, appId ? { appId } : {}, 3e4);
					setData(r); setError(null);
				} catch (err) { setError(err instanceof Error ? err.message : String(err)); }
			}, [appId]);
			(0, react.useEffect)(() => { void load(); const t = setInterval(() => { void load(); }, 8000); return () => clearInterval(t); }, [load]);
			const act = async (method, payload) => {
				setBusyId(payload.kind + ":" + payload.id);
				try { await rpcCall(JOBS_RPC_ENDPOINT, method, { ...payload, ...(appId ? { appId } : {}) }, 3e4); await load(); }
				catch (err) { setError(err instanceof Error ? err.message : String(err)); }
				finally { setBusyId(""); }
			};
			const rows = [];
			for (const it of data?.reminders ?? []) rows.push({ key: "r:" + it.id, kind: "reminder", id: it.id, label: "⏰ 提醒", text: String(it.text ?? it.content ?? "").slice(0, 80), at: it.dueAt ?? it.at, paused: it.paused === true, history: it.history ?? [], lastError: it.lastError });
			for (const it of data?.subscriptions ?? []) rows.push({ key: "s:" + it.id, kind: "subscription", id: it.id, label: "📡 订阅", text: `${it.kind} · ${it.query} · ${it.schedule} ${it.time}`, at: it.nextRunAt, paused: it.paused === true, history: it.history ?? [], lastError: it.lastError });
			for (const it of data?.aiJobs ?? []) rows.push({ key: "a:" + it.id, kind: "aijob", id: it.id, label: "🤖 AI 任务", text: `${it.name} · ${it.scheduleText}${it.lastStatus ? ` · 上次 ${it.lastStatus}` : ""}${it.lastError ? `（${String(it.lastError).slice(0, 40)}）` : ""}`, at: it.nextRunAt, paused: it.paused === true, history: it.history ?? [], lastError: it.lastError });
			for (const it of data?.briefings ?? []) rows.push({ key: "b:" + it.id, kind: "briefing", id: it.id, label: "📰 每日简报", text: `每天 ${it.time}${it.city ? ` · ${it.city}` : ""}${it.lastStatus ? ` · 上次 ${it.lastStatus}` : ""}`, at: it.nextRunAt, paused: it.paused === true, history: it.history ?? [], lastError: it.lastError });
			for (const it of data?.retry?.items ?? []) rows.push({ key: "q:" + it.id, kind: "retry", id: it.id, label: "🔁 待重试", text: it.content, at: it.nextAt, attempts: it.attempts });
			const historyNode = (it) => {
				if (!Array.isArray(it.history) || it.history.length === 0) return null;
				const lines = it.history.slice(0, 3).map((h, i) => (0, react.createElement)("div", { key: i }, `${h.at ? new Date(h.at).toLocaleString("zh-CN", { hour12: false }) : "—"}｜${h.status === "ok" ? "成功" : h.status === "error" ? "失败" : (h.status || "已执行")}${h.trigger === "manual" ? "（手动）" : ""}${h.durationMs ? ` ${Math.max(1, Math.round(h.durationMs / 1000))}s` : ""}${h.error ? `：${String(h.error).slice(0, 80)}` : ""}${h.output && h.status !== "error" ? `：${String(h.output).slice(0, 60)}` : ""}`));
				return (0, react.createElement)("div", { style: { width: "100%", marginTop: "2px", fontSize: "11px", color: "var(--dsw-alias-label-tertiary)", lineHeight: "1.5" } }, ...lines);
			};
			const histCount = (data?.history ?? []).length;
			return (0, react.createElement)("div", { className: "imqb-stk" },
				(0, react.createElement)("div", { className: "imqb-stk-batchbar" },
					(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", onClick: load }, "刷新任务"),
					(0, react.createElement)("span", { className: "imqb-cfg-hint" }, `提醒 ${(data?.reminders ?? []).length} · 订阅 ${(data?.subscriptions ?? []).length} · AI任务 ${(data?.aiJobs ?? []).length} · 简报 ${(data?.briefings ?? []).length} · 待重试 ${data?.retry?.size ?? 0} · 执行历史 ${histCount} 条`)),
				error ? (0, react.createElement)("p", { className: "imqb-stk-notice imqb-stk-notice-err", role: "alert" }, `任务列表加载失败：${error}`) : null,
				data === null ? (0, react.createElement)("p", { className: "imqb-stk-empty" }, "正在加载…") : rows.length === 0 ? (0, react.createElement)("p", { className: "imqb-stk-empty" }, "当前机器人还没有定时提醒、订阅或待重试消息。") :
					(0, react.createElement)("ul", { className: "imqb-mem-list", style: { listStyle: "none", padding: 0, margin: 0 } }, ...rows.map((it) => (0, react.createElement)("li", { key: it.key, className: "imqb-mem-item", style: { display: "flex", alignItems: "center", gap: "8px", padding: "6px 0", flexWrap: "wrap" } },
						(0, react.createElement)("span", { className: "imqb-mem-tag" }, it.label),
						(0, react.createElement)("span", { className: "imqb-mem-content", style: { flex: 1 } }, `${it.text || "（无内容）"}${it.at ? "｜" + new Date(it.at).toLocaleString("zh-CN", { hour12: false }) : ""}${it.attempts ? "｜已试 " + it.attempts + " 次" : ""}${it.paused ? "｜已暂停" : ""}${it.lastError ? "｜上次失败：" + String(it.lastError).slice(0, 50) : ""}`),
						it.kind === "retry" ? null : (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: busyId !== "", onClick: () => act(JOBS_METHODS.runNow, { kind: it.kind, id: it.id }) }, busyId === it.kind + ":" + it.id ? "执行中…" : "立即运行"),
						it.kind === "retry" ? null : (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: busyId !== "", onClick: () => act(JOBS_METHODS.pause, { kind: it.kind, id: it.id, paused: !it.paused }) }, it.paused ? "恢复" : "暂停"),
						it.kind === "retry" ? null : (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: busyId !== "", onClick: () => act(JOBS_METHODS.remove, { kind: it.kind, id: it.id }) }, "删除"),
						historyNode(it)))));
		}
		/** v0.18.0：用量与费用面板（按机器人统计 Token / 估算费用 / 预算 / 按日柱状图） */
		function UsagePanel({ appId }) {
			const [period, setPeriod] = (0, react.useState)("today");
			const [data, setData] = (0, react.useState)(null);
			const [error, setError] = (0, react.useState)(null);
			const [loading, setLoading] = (0, react.useState)(false);
			const [turns, setTurns] = (0, react.useState)([]);
			const [confirmClear, setConfirmClear] = (0, react.useState)(false);
			const [clearBusy, setClearBusy] = (0, react.useState)(false);
			const load = (0, react.useCallback)(async (p) => {
				const usePeriod = p || period;
				setLoading(true);
				try {
					const r = await rpcCall(USAGE_RPC_ENDPOINT, USAGE_METHODS.summary, { ...(appId ? { appId } : {}), period: usePeriod }, 15e3);
					setData(r); setError(null);
					try {
						const tr = await rpcCall(USAGE_RPC_ENDPOINT, USAGE_METHODS.turns, { ...(appId ? { appId } : {}), limit: 30 }, 15e3);
						setTurns(Array.isArray(tr?.turns) ? tr.turns : []);
					} catch { setTurns([]); }
				} catch (err) { setError(err instanceof Error ? err.message : String(err)); }
				finally { setLoading(false); }
			}, [appId, period]);
			(0, react.useEffect)(() => { void load(period); }, [period, appId]);
			const doClear = async () => {
				if (!confirmClear) { setConfirmClear(true); return; }
				setClearBusy(true);
				try {
					await rpcCall(USAGE_RPC_ENDPOINT, USAGE_METHODS.clear, { ...(appId ? { appId } : {}), confirm: true }, 15e3);
					setConfirmClear(false);
					await load(period);
				} catch (err) { setError(err instanceof Error ? err.message : String(err)); }
				finally { setClearBusy(false); }
			};
			const periods = [{ value: "today", label: "今日" }, { value: "week", label: "本周" }, { value: "month", label: "本月" }, { value: "all", label: "全部" }];
			const byDay = data?.byDay ?? [];
			const maxCost = Math.max(0.000001, ...byDay.map((d) => Number(d.cost) || 0));
			const fmtMoney = (v) => `${Number(v || 0).toFixed(2)} ${data?.currency === "CNY" || !data?.currency ? "元" : data.currency}`;
			const fmtInt = (v) => Number(v || 0).toLocaleString("en-US");
			const chartBars = byDay.map((d) => {
				const h = Math.max(4, Math.round(((Number(d.cost) || 0) / maxCost) * 72));
				return (0, react.createElement)("div", { key: d.day, title: `${d.day}：${fmtMoney(d.cost)} / ${fmtInt((d.input || 0) + (d.output || 0) + (d.cacheRead || 0) + (d.cacheWrite || 0))} tokens`, style: { flex: 1, minWidth: "10px", display: "flex", flexDirection: "column", alignItems: "center", gap: "2px" } },
					(0, react.createElement)("div", { style: { width: "100%", maxWidth: "22px", height: h + "px", background: "linear-gradient(180deg, #4d8eff, #2463d4)", borderRadius: "3px 3px 0 0", opacity: 0.85 } }),
					(0, react.createElement)("span", { style: { fontSize: "9px", color: "#8a93a3", writingMode: "vertical-rl" } }, String(d.day).slice(5)));
			});
			return (0, react.createElement)("div", { className: "imqb-stk", style: { marginTop: "8px" } },
				(0, react.createElement)("div", { className: "imqb-stk-batchbar", style: { display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" } },
					...periods.map((p) => (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { key: p.value, type: "button", size: "sm", variant: p.value === period ? "primary" : "outline", onClick: () => setPeriod(p.value) }, p.label)),
					(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: loading, onClick: () => load(period) }, loading ? "读取中…" : "刷新用量"),
					(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: confirmClear ? "primary" : "outline", disabled: clearBusy, onClick: () => void doClear() }, clearBusy ? "清空中…" : confirmClear ? "确认清空全部统计（再点一次）" : "清空统计")),
				confirmClear ? (0, react.createElement)("p", { className: "imqb-stk-notice", style: { fontSize: "12px" } }, "清空会删除本机器人全部逐轮明细与按日汇总（不影响其他机器人，也不影响模型供应商账单）；请再点一次「确认清空全部统计」。") : null,
				error ? (0, react.createElement)("p", { className: "imqb-stk-notice imqb-stk-notice-err", role: "alert" }, `用量读取失败：${error}`) : null,
				data === null ? (0, react.createElement)("p", { className: "imqb-cfg-hint" }, loading ? "正在读取用量…" : "暂无用量数据（机器人启动并产生会话后自动统计）。") : (0, react.createElement)("div", null,
					(0, react.createElement)("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: "8px", margin: "8px 0" } },
						(0, react.createElement)("div", { className: "imqb-mem-item", style: { padding: "8px" } }, (0, react.createElement)("div", { className: "imqb-cfg-hint" }, "请求次数"), (0, react.createElement)("strong", null, fmtInt(data.total?.requests))),
						(0, react.createElement)("div", { className: "imqb-mem-item", style: { padding: "8px" } }, (0, react.createElement)("div", { className: "imqb-cfg-hint" }, "Token 合计"), (0, react.createElement)("strong", null, fmtInt(data.totalTokens))),
						(0, react.createElement)("div", { className: "imqb-mem-item", style: { padding: "8px" } }, (0, react.createElement)("div", { className: "imqb-cfg-hint" }, "估算费用"), (0, react.createElement)("strong", null, fmtMoney(data.cost))),
						(0, react.createElement)("div", { className: "imqb-mem-item", style: { padding: "8px" } }, (0, react.createElement)("div", { className: "imqb-cfg-hint" }, "预算（日 / 月）"), (0, react.createElement)("strong", null, `${data.budgets?.daily > 0 ? fmtMoney(data.budgets.daily) : "未设"} / ${data.budgets?.monthly > 0 ? fmtMoney(data.budgets.monthly) : "未设"}`))),
					byDay.length > 0 ? (0, react.createElement)("div", { style: { margin: "8px 0", padding: "8px", border: "1px solid rgba(127,127,127,0.18)", borderRadius: "8px" } },
						(0, react.createElement)("div", { className: "imqb-cfg-hint", style: { marginBottom: "6px" } }, "按日估算费用（最近 14 天）"),
						(0, react.createElement)("div", { style: { display: "flex", alignItems: "flex-end", gap: "4px", height: "80px" } }, ...chartBars)) : null,
					Array.isArray(data.byModel) && data.byModel.length > 0 ? (0, react.createElement)("div", { style: { margin: "8px 0", padding: "8px", border: "1px solid rgba(127,127,127,0.18)", borderRadius: "8px", overflowX: "auto" } },
						(0, react.createElement)("div", { className: "imqb-cfg-hint", style: { marginBottom: "6px" } }, "按模型统计"),
						(0, react.createElement)("table", { style: { width: "100%", borderCollapse: "collapse", fontSize: "12px" } },
							(0, react.createElement)("thead", null, (0, react.createElement)("tr", null, ...["模型", "请求", "输入", "输出", "缓存读", "缓存写", "估算费用"].map((h) => (0, react.createElement)("th", { key: h, style: { textAlign: h === "模型" ? "left" : "right", padding: "4px 6px", borderBottom: "1px solid rgba(127,127,127,0.18)" } }, h)))),
							(0, react.createElement)("tbody", null, ...data.byModel.map((m) => (0, react.createElement)("tr", { key: m.model },
								(0, react.createElement)("td", { style: { padding: "4px 6px", textAlign: "left" } }, m.model || "未知模型"),
								(0, react.createElement)("td", { style: { padding: "4px 6px", textAlign: "right" } }, fmtInt(m.requests)),
								(0, react.createElement)("td", { style: { padding: "4px 6px", textAlign: "right" } }, fmtInt(m.input)),
								(0, react.createElement)("td", { style: { padding: "4px 6px", textAlign: "right" } }, fmtInt(m.output)),
								(0, react.createElement)("td", { style: { padding: "4px 6px", textAlign: "right" } }, fmtInt(m.cacheRead)),
								(0, react.createElement)("td", { style: { padding: "4px 6px", textAlign: "right" } }, fmtInt(m.cacheWrite)),
								(0, react.createElement)("td", { style: { padding: "4px 6px", textAlign: "right" } }, fmtMoney(m.cost))))))) : null,
					(0, react.createElement)("div", { style: { margin: "8px 0", padding: "8px", border: "1px solid rgba(127,127,127,0.18)", borderRadius: "8px", overflowX: "auto" } },
						(0, react.createElement)("div", { className: "imqb-cfg-hint", style: { marginBottom: "6px" } }, `逐轮用量明细（本机器人，最近 ${turns.length} 轮；点击展开可看时间、模型、各项 tokens）`),
						turns.length === 0 ? (0, react.createElement)("p", { className: "imqb-cfg-hint" }, "暂无逐轮明细（宿主上报 usage 后自动记录，不额外消耗模型调用）。") : (0, react.createElement)("table", { style: { width: "100%", borderCollapse: "collapse", fontSize: "12px" } },
							(0, react.createElement)("thead", null, (0, react.createElement)("tr", null, ...["时间", "轮次", "模型", "输入", "输出", "推理", "缓存读", "缓存写", "合计"].map((h) => (0, react.createElement)("th", { key: h, style: { textAlign: h === "时间" || h === "模型" ? "left" : "right", padding: "4px 6px", borderBottom: "1px solid rgba(127,127,127,0.18)" } }, h)))),
							(0, react.createElement)("tbody", null, ...turns.map((r, idx) => (0, react.createElement)("tr", { key: `${r.at}-${r.turn ?? idx}-${idx}` },
								(0, react.createElement)("td", { style: { padding: "4px 6px", textAlign: "left" } }, new Date(r.at).toLocaleString("zh-CN", { hour12: false })),
								(0, react.createElement)("td", { style: { padding: "4px 6px", textAlign: "right" } }, r.turn ?? "—"),
								(0, react.createElement)("td", { style: { padding: "4px 6px", textAlign: "left" } }, r.model || "未知模型"),
								(0, react.createElement)("td", { style: { padding: "4px 6px", textAlign: "right" } }, fmtInt(r.input)),
								(0, react.createElement)("td", { style: { padding: "4px 6px", textAlign: "right" } }, fmtInt(r.output)),
								(0, react.createElement)("td", { style: { padding: "4px 6px", textAlign: "right" } }, fmtInt(r.reasoning)),
								(0, react.createElement)("td", { style: { padding: "4px 6px", textAlign: "right" } }, fmtInt(r.cacheRead)),
								(0, react.createElement)("td", { style: { padding: "4px 6px", textAlign: "right" } }, fmtInt(r.cacheWrite)),
								(0, react.createElement)("td", { style: { padding: "4px 6px", textAlign: "right" } }, fmtInt(r.total)))))),
					(0, react.createElement)("pre", { style: { whiteSpace: "pre-wrap", fontSize: "12px", lineHeight: "1.6", margin: "8px 0", padding: "8px", background: "rgba(127,127,127,0.06)", borderRadius: "8px" } }, data.summary))));
		}
		/** v0.52.0：「什么与什么」插件模块面板（按机器人沙箱隔离；支持 npm / GitHub / 压缩包 / 本地目录 / 镜像源安装） */
		function PluginHubPanel({ appId }) {
			const withApp = (payload) => ({ ...(appId ? { appId } : {}), ...payload });
			const [state, setState] = (0, react.useState)(null);
			const [kind, setKind] = (0, react.useState)("npm");
			const [form, setForm] = (0, react.useState)({ spec: "", url: "", archive: "", localPath: "", mirrorUrl: "", registry: "", confirm: false, deleteData: false });
			const [busy, setBusy] = (0, react.useState)("");
			const [notice, setNotice] = (0, react.useState)(null);
			const [logsOpen, setLogsOpen] = (0, react.useState)(false);
			const [pending, setPending] = (0, react.useState)(null);
			// [v0.52-bugfix] 更新与卸载改走独立确认弹窗；卸载的「删除数据」勾选移入弹窗内（原先藏在安装表单且只在 npm/镜像页签出现）
			const [pendingUpdate, setPendingUpdate] = (0, react.useState)(null);
			const [pendingUninstall, setPendingUninstall] = (0, react.useState)(null);
			const load = (0, react.useCallback)(async () => {
				try { const r = await rpcCall(PLUGIN_HUB_RPC_ENDPOINT, PLUGIN_HUB_METHODS.list, withApp({}), 15e3); setState(r); }
				catch (err) { setNotice({ type: "err", text: err instanceof Error ? err.message : String(err) }); }
			}, [appId]);
			(0, react.useEffect)(() => { void load(); }, [appId]);
			const call = async (method, payload, label) => {
				setBusy(label); setNotice(null);
				try {
					// [v0.52-bugfix] 安装/更新后端可能重试多个镜像源，最长可超过 120s；原先前端 120s 就报错而后台仍在安装。放宽到 600s，普通查询保持 30s。
				const r = await rpcCall(PLUGIN_HUB_RPC_ENDPOINT, method, withApp(payload), (method === PLUGIN_HUB_METHODS.install || method === PLUGIN_HUB_METHODS.update) ? 600000 : 30000);
					setNotice({ type: "ok", text: label + // [v0.52-bugfix] 运行时尚未加载沙箱第三方插件，不再误导用户「重启即生效」
"完成" + (r?.restartRequired ? "；插件已下载并登记到本机器人沙箱（当前版本暂不自动加载第三方插件工具，工具数待加载后统计）" : "") });
					await load();
					return r;
				} catch (err) { setNotice({ type: "err", text: label + "失败：" + (err instanceof Error ? err.message : String(err)) }); }
				finally { setBusy(""); }
			};
			const install = async () => {
				const args = { kind, confirm: form.confirm === true };
				if (kind === "npm") args.spec = form.spec.trim();
				else if (kind === "github") args.url = form.url.trim();
				else if (kind === "zip" || kind === "tar") { args.archive = form.archive.trim(); args.kind = "zip"; }
				else if (kind === "local") args.path = form.localPath.trim();
				else if (kind === "mirror") args.url = form.mirrorUrl.trim();
				if (!form.confirm) { setNotice({ type: "err", text: "安装前需要勾选「我已知晓来源与风险并确认安装」——安装可能拉取第三方代码并执行依赖安装脚本。" }); return; }
				if (kind === "npm" && !args.spec) { setNotice({ type: "err", text: "请输入 npm 包名（支持 @scope/name 或 @scope/name@版本）" }); return; }
				if (kind === "github" && !args.url) { setNotice({ type: "err", text: "请输入 GitHub 仓库链接（支持 #分支 或 /tree/分支/子目录）" }); return; }
				if ((kind === "zip" || kind === "tar") && !args.archive) { setNotice({ type: "err", text: "请填写压缩包在本机沙箱/可访问目录的绝对路径（zip 或 tar.gz）；解压前会校验路径穿越与符号链接，校验不过不写盘。" }); return; }
				if (kind === "local" && !args.path) { setNotice({ type: "err", text: "请填写本地目录路径（需含 package.json 或 manifest.json）" }); return; }
				if (kind === "mirror" && !args.url) { setNotice({ type: "err", text: "请填写镜像包地址（.tgz/.zip）或自定义 registry 地址" }); return; }
				args.confirm = true;
				setPending(args);
			};
			const confirmInstall = async () => {
				if (!pending) return;
				const args = pending; setPending(null);
				const r = await call(PLUGIN_HUB_METHODS.install, args, "安装插件");
				if (r) setForm((f) => ({ ...f, spec: "", url: "", archive: "", localPath: "", mirrorUrl: "", confirm: false }));
			};
			const plugins = state?.plugins ?? [];
			const logs = state?.logs ?? [];
			const kindOptions = [{ value: "npm", label: "NPM 包" }, { value: "github", label: "GitHub 链接" }, { value: "zip", label: "压缩包 zip/tar.gz" }, { value: "local", label: "本地目录" }, { value: "mirror", label: "镜像源" }];
			return (0, react.createElement)("div", { className: "imqb-stk", style: { marginTop: "8px" } },
				(0, react.createElement)("div", { style: { display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap", marginBottom: "8px" } },
					(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: Boolean(busy), onClick: () => void load() }, busy === "刷新" ? "读取中…" : "刷新插件列表"),
					(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", onClick: () => setLogsOpen((v) => !v) }, logsOpen ? "收起操作日志" : "查看最近操作日志")),
				notice ? (0, react.createElement)("p", { className: "imqb-stk-notice " + (notice.type === "err" ? "imqb-stk-notice-err" : ""), role: notice.type === "err" ? "alert" : "status", style: { fontSize: "12px", margin: "6px 0" } }, notice.text) : null,
				(0, react.createElement)("div", { style: { margin: "8px 0", padding: "8px", border: "1px solid rgba(127,127,127,0.18)", borderRadius: "8px", overflowX: "auto" } },
					(0, react.createElement)("div", { className: "imqb-cfg-hint", style: { marginBottom: "6px" } }, `已安装插件（本机器人沙箱：${state?.sandbox || "—"}；不同机器人严格隔离）`),
					plugins.length === 0 ? (0, react.createElement)("p", { className: "imqb-cfg-hint" }, "当前机器人还没有安装任何扩展插件。") : (0, react.createElement)("table", { style: { width: "100%", borderCollapse: "collapse", fontSize: "12px" } },
						(0, react.createElement)("thead", null, (0, react.createElement)("tr", null, ...["名称", "版本", "来源", "状态", "工具数", "每轮 Token", "安装时间", "操作"].map((h) => (0, react.createElement)("th", { key: h, style: { textAlign: "left", padding: "4px 6px", borderBottom: "1px solid rgba(127,127,127,0.18)" } }, h)))),
						(0, react.createElement)("tbody", null, ...plugins.map((pl) => (0, react.createElement)("tr", { key: pl.id || pl.name },
							(0, react.createElement)("td", { style: { padding: "4px 6px" } }, pl.name || "未命名"),
							(0, react.createElement)("td", { style: { padding: "4px 6px" } }, pl.version || "—"),
							(0, react.createElement)("td", { style: { padding: "4px 6px" } }, `${pl.source || "—"}${pl.sourceUrl ? " · " + pl.sourceUrl : ""}`),
							(0, react.createElement)("td", { style: { padding: "4px 6px" } }, pl.enabled ? "已启用" : "已禁用"),
							(0, react.createElement)("td", { style: { padding: "4px 6px" } }, pl.toolsCount == null ? "待统计" : String(pl.toolsCount)),
							(0, react.createElement)("td", { style: { padding: "4px 6px" } }, pl.tokenNote || "未知"),
							(0, react.createElement)("td", { style: { padding: "4px 6px" } }, pl.installedAt ? new Date(pl.installedAt).toLocaleString("zh-CN", { hour12: false }) : "—"),
							(0, react.createElement)("td", { style: { padding: "4px 6px", whiteSpace: "nowrap" } },
								(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: Boolean(busy), onClick: () => void call(PLUGIN_HUB_METHODS.toggle, { id: pl.id, enabled: !pl.enabled }, pl.enabled ? "禁用插件" : "启用插件") }, pl.enabled ? "禁用" : "启用"),
								" ",
								(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: Boolean(busy), onClick: () => setPendingUpdate(pl) }, "更新"),
								" ",
								(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: Boolean(busy), onClick: () => setPendingUninstall({ ...pl, deleteData: false }) }, "卸载"))))))),
				(0, react.createElement)("div", { style: { margin: "8px 0", padding: "8px", border: "1px solid rgba(127,127,127,0.18)", borderRadius: "8px" } },
					(0, react.createElement)("div", { className: "imqb-cfg-hint", style: { marginBottom: "6px" } }, "安装新插件（四种方式：NPM 包 / GitHub 链接 / 压缩包 / 本地目录或镜像源）"),
					(0, react.createElement)("div", { style: { display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "8px" } }, ...kindOptions.map((o) => (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { key: o.value, type: "button", size: "sm", variant: kind === o.value ? "primary" : "outline", onClick: () => setKind(o.value) }, o.label))),
					kind === "npm" ? (0, react.createElement)("div", null,
						(0, react.createElement)("label", { className: "imqb-cfg-label" }, "NPM 包名（支持 @scope/name 与 @scope/name@版本 锁版本）"),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, { value: form.spec, placeholder: "例如 dsh-plugin-demo 或 @scope/name@1.2.3", onChange: (e) => setForm((f) => ({ ...f, spec: e.target.value })) }),
						(0, react.createElement)("p", { className: "imqb-cfg-hint" }, "安装时会在本机器人插件沙箱内执行 npm 安装（默认 --ignore-scripts），显示安装日志；网络超时/版本不存在/依赖冲突会以中文提示原因。")) : null,
					kind === "github" ? (0, react.createElement)("div", null,
						(0, react.createElement)("label", { className: "imqb-cfg-label" }, "GitHub 仓库链接（支持 #分支 或 /tree/分支/子目录）"),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, { value: form.url, placeholder: "https://github.com/user/repo 或 https://github.com/user/repo/tree/main/sub", onChange: (e) => setForm((f) => ({ ...f, url: e.target.value })) }),
						(0, react.createElement)("p", { className: "imqb-cfg-hint" }, "有 package.json 走依赖安装；纯文件插件（JS 工具包或技能包）解压复制到本机器人插件沙箱并登记；仓库不存在/无有效入口/下载失败会明确报错。")) : null,
					kind === "zip" ? (0, react.createElement)("div", null,
						(0, react.createElement)("label", { className: "imqb-cfg-label" }, "压缩包绝对路径（zip 或 tar.gz，需包含 package.json 或 manifest.json）"),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, { value: form.archive, placeholder: "/home/user/xxx/plugin.zip", onChange: (e) => setForm((f) => ({ ...f, archive: e.target.value })) }),
						(0, react.createElement)("p", { className: "imqb-cfg-hint" }, "解压前检查路径穿越（zip-slip）与符号链接；校验不通过不会写入磁盘；失败自动清理临时目录并回滚。")) : null,
					kind === "local" ? (0, react.createElement)("div", null,
						(0, react.createElement)("label", { className: "imqb-cfg-label" }, "本地目录路径（目录内需有 package.json 或 manifest.json）"),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, { value: form.localPath, placeholder: "/home/user/plugins/my-plugin", onChange: (e) => setForm((f) => ({ ...f, localPath: e.target.value })) }),
						(0, react.createElement)("p", { className: "imqb-cfg-hint" }, "只复制目录到本机器人插件沙箱，不修改原目录；不同机器人各自独立副本。")) : null,
					kind === "mirror" ? (0, react.createElement)("div", null,
						(0, react.createElement)("label", { className: "imqb-cfg-label" }, "镜像包地址（.tgz / .zip）或自定义 registry"),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, { value: form.mirrorUrl, placeholder: "https://registry.npmmirror.com/pkg/-/pkg-1.0.0.tgz", onChange: (e) => setForm((f) => ({ ...f, mirrorUrl: e.target.value })) }),
						(0, react.createElement)("p", { className: "imqb-cfg-hint" }, "内置 npmmirror 镜像；主源失败时可在设置里配置镜像源重试。")) : null,
					(0, react.createElement)("div", { style: { marginTop: "8px", display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" } },
						(0, react.createElement)("label", { style: { fontSize: "12px" } }, (0, react.createElement)("input", { type: "checkbox", checked: form.confirm === true, onChange: (e) => setForm((f) => ({ ...f, confirm: e.target.checked })) }), " 我已知晓来源与风险并确认安装"),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "primary", disabled: Boolean(busy), onClick: () => void install() }, busy === "安装插件" ? "安装中…" : "安装插件")),
					(0, react.createElement)("p", { className: "imqb-cfg-hint", style: { marginTop: "6px" } }, "安装前确认框会展示来源、版本、包大小（能拿到时）、是否执行安装脚本（postinstall 等）与访问的外部地址；所有安装/解压只在本机器人插件沙箱目录内，失败自动回滚。当前版本会将插件安装并登记到本机器人沙箱，但尚未提供运行时自动加载第三方插件工具的能力（工具数显示「待统计」）。"),
					(0, react.createElement)("p", { className: "imqb-cfg-hint" }, "⚠️ Token 提示：新插件注册的每个 tool 都会增加模型调用的工具定义上下文体积（按工具数量与描述长度而定，经验每轮约增加数百~数千 tokens）；可通过禁用不常用插件、精简工具数量或关闭自动触发来节省，具体视模型与插件而定。")),
				// [v0.52-bugfix] 自绘 fixed 遮罩改为宿主 Modal 组件（支持 Esc/遮罩关闭与焦点管理），并新增更新、卸载两个确认弹窗
				(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
					open: pending !== null,
					onClose: () => { if (!busy) setPending(null); },
					title: "确认安装插件",
					closeLabel: "关闭",
					children: pending ? (0, react.createElement)("div", { style: { fontSize: "13px", lineHeight: 1.7 } },
						(0, react.createElement)("div", null, `来源类型：${pending.kind === "npm" ? "NPM 包" : pending.kind === "github" ? "GitHub 仓库" : pending.kind === "zip" ? "压缩包" : pending.kind === "local" ? "本地目录" : "镜像源"}`),
						(0, react.createElement)("div", null, `来源地址 / 包：${pending.spec || pending.url || pending.archive || pending.path || "—"}`),
						(0, react.createElement)("div", null, "版本：安装后从包清单（package.json / manifest.json）读取并展示"),
						(0, react.createElement)("div", null, "是否执行安装脚本：默认 npm --ignore-scripts 不执行 postinstall 等脚本；GitHub/压缩包仅解压复制，不主动执行脚本"),
						(0, react.createElement)("div", null, `写入范围：仅当前机器人插件沙箱 ${state?.sandbox || "（本机器人目录）"}；不改核心程序目录，不影响其他机器人`),
						(0, react.createElement)("div", { style: { marginTop: "10px", padding: "8px", borderRadius: "8px", border: "1px dashed currentColor", fontSize: "12px" } }, "⚠️ 消耗 Token：新插件注册的 tool 会增大每轮工具定义上下文；具体增量视插件与模型而定，可在插件列表禁用或卸载不常用插件。")) : null,
					footer: (0, react.createElement)("div", { className: "imqb-row" },
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "ghost", disabled: Boolean(busy), onClick: () => setPending(null) }, "取消"),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "primary", disabled: Boolean(busy), onClick: () => void confirmInstall() }, busy === "安装插件" ? "安装中…" : "确认安装"))
				}),
				(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
					open: pendingUpdate !== null,
					onClose: () => { if (!busy) setPendingUpdate(null); },
					title: "确认更新插件",
					closeLabel: "关闭",
					description: pendingUpdate ? `将从原来源重新下载并覆盖替换插件「${pendingUpdate.name}」（当前版本 ${pendingUpdate.version || "未知"}）：NPM 包将更新到该包名的最新版本（不再重复锁定的旧版本号），GitHub 将按原分支重新拉取。是否继续？` : "",
					footer: (0, react.createElement)("div", { className: "imqb-row" },
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "ghost", disabled: Boolean(busy), onClick: () => setPendingUpdate(null) }, "取消"),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "primary", disabled: Boolean(busy), onClick: () => { const target = pendingUpdate; setPendingUpdate(null); void call(PLUGIN_HUB_METHODS.update, { id: target.id }, "更新插件"); } }, busy ? "处理中…" : "确认更新"))
				}),
				(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
					open: pendingUninstall !== null,
					onClose: () => { if (!busy) setPendingUninstall(null); },
					title: "确认卸载插件",
					closeLabel: "关闭",
					children: pendingUninstall ? (0, react.createElement)("div", { style: { fontSize: "13px", lineHeight: 1.7 } },
						(0, react.createElement)("p", { style: { margin: "0 0 10px" } }, `确认卸载插件「${pendingUninstall.name}」？卸载后它会从当前机器人的已装列表移除，不影响其他机器人。`),
						(0, react.createElement)("label", { style: { display: "flex", gap: "6px", alignItems: "center", fontSize: "12px" } },
							(0, react.createElement)("input", { type: "checkbox", checked: pendingUninstall.deleteData === true, onChange: (e) => setPendingUninstall((cur) => cur ? { ...cur, deleteData: e.target.checked } : cur) }),
							"同时删除沙箱内的插件目录与运行数据（不勾选则保留目录文件在沙箱中，仅取消登记）")) : null,
					footer: (0, react.createElement)("div", { className: "imqb-row" },
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "ghost", disabled: Boolean(busy), onClick: () => setPendingUninstall(null) }, "取消"),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "primary", disabled: Boolean(busy), onClick: () => { const target = pendingUninstall; setPendingUninstall(null); void call(PLUGIN_HUB_METHODS.uninstall, { id: target.id, confirm: true, deleteData: target.deleteData === true }, "卸载插件"); } }, "确认卸载"))
				}),
								logsOpen ? (0, react.createElement)("div", { style: { margin: "8px 0", padding: "8px", border: "1px solid rgba(127,127,127,0.18)", borderRadius: "8px", maxHeight: "260px", overflowY: "auto" } },
					(0, react.createElement)("div", { className: "imqb-cfg-hint", style: { marginBottom: "6px" } }, "最近操作日志"),
					logs.length === 0 ? (0, react.createElement)("p", { className: "imqb-cfg-hint" }, "暂无操作记录。") : logs.map((l, i) => (0, react.createElement)("div", { key: i, style: { fontSize: "12px", padding: "3px 0", borderBottom: "1px dashed rgba(127,127,127,0.14)" } }, `${new Date(l.at).toLocaleString("zh-CN", { hour12: false })}｜${l.action}｜${l.plugin || ""} ${l.version || ""}｜${l.source || ""}｜${l.result}｜${l.durationMs || 0}ms${l.failReason ? "｜" + l.failReason : ""}`))) : null);
		}
		/** v0.19.0：AI 知识库文件管理面板（本地文件夹路径 + 详细文件列表 + 上传/删除/AI 分类 + 网盘接入） */
		/** 存储设置「数据存储位置」：内置夸克网盘 / 中国移动云盘官方 Skill 选项（默认本地、确认后才安装、查重复用、异常回退本地、不自动卸载） */
		function StorageDriveLocationPanel({ appId, driveTarget = "local", onDriveTargetChange }) {
			const h = (0, react.createElement);
			const withApp = (payload) => (appId ? { ...payload, appId } : payload);
			const [overview, setOverview] = (0, react.useState)(null);
			const [loading, setLoading] = (0, react.useState)(true);
			const [loadErr, setLoadErr] = (0, react.useState)("");
			const [selected, setSelected] = (0, react.useState)(driveTarget || "local");
			const [notice, setNotice] = (0, react.useState)(null);
			const [confirmModal, setConfirmModal] = (0, react.useState)(null);
			const [flow, setFlow] = (0, react.useState)(null);
			const [copied, setCopied] = (0, react.useState)(false);
			const pollTimerRef = (0, react.useRef)(null);
			const jobIdRef = (0, react.useRef)("");
			const flowProviderRef = (0, react.useRef)("local");
			const aliveRef = (0, react.useRef)(true);
			const flowRef = (0, react.useRef)(null);
			flowRef.current = flow;
			const userPickedRef = (0, react.useRef)(false);

			const stopPolling = () => {
				if (pollTimerRef.current) { clearInterval(pollTimerRef.current); pollTimerRef.current = null; }
			};
			const loadOverview = (0, react.useCallback)(async (quiet = true) => {
				if (!quiet && aliveRef.current) setLoading(true);
				try {
					const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.storageDriveStatus, withApp({}), 2e4);
					if (!aliveRef.current) return null;
					const ov = res?.overview || null;
					setOverview(ov);
					setLoadErr("");
					if (ov && !userPickedRef.current && !flowRef.current?.open) {
						setSelected(ov.selectedProvider || "local");
					}
					return ov;
				} catch (err) {
					if (aliveRef.current) setLoadErr(err instanceof Error ? err.message : String(err));
					return null;
				} finally {
					if (aliveRef.current) setLoading(false);
				}
			}, [appId]);

			(0, react.useEffect)(() => {
				aliveRef.current = true;
				void loadOverview(false);
				return () => { aliveRef.current = false; stopPolling(); };
			}, [loadOverview]);

			(0, react.useEffect)(() => {
				const v = driveTarget || "local";
				if (!flowRef.current?.open) setSelected(v);
			}, [driveTarget]);

			// ESC 关闭确认弹窗（等同取消，绝不触发下载安装）
			(0, react.useEffect)(() => {
				if (!confirmModal?.open) return;
				const onKey = (e) => { if (e.key === "Escape") setConfirmModal(null); };
				window.addEventListener("keydown", onKey);
				return () => window.removeEventListener("keydown", onKey);
			}, [confirmModal?.open]);

			const handleJobOutcome = (providerId, job) => {
				if (!aliveRef.current) return;
				const res = job?.result || {};
				void loadOverview(true);
				if (res.enabled === true) {
					const prov = res.provider || providerId;
					setSelected(prov);
					onDriveTargetChange?.(prov);
					setFlow((f) => f ? { ...f, phase: "done", stageText: "", message: res.message || "已授权可用，已启用该云盘存储位置", error: "", accountName: res.accountName || "" } : f);
					return;
				}
				if (res.cancelled) {
					setSelected("local");
					onDriveTargetChange?.("local");
					setFlow((f) => f ? { ...f, phase: "error", message: res.error || "已取消操作，当前保持本地存储" } : f);
					return;
				}
				// 仍在等待扫码确认：停留在授权页，保留二维码供重试
				if (res.keepModal || res.stillPending) {
					setFlow((f) => f ? { ...f, phase: "auth", jobId: "", stageText: "", auth: res.auth || f.auth, message: res.message || f.auth?.message || "", error: res.stillPending ? "" : (res.error || "") } : f);
					return;
				}
				if (res.ok !== false && res.auth && (res.needsAuth || res.auth.authPageUrl || res.auth.qrImageDataUri || res.authorized === false)) {
					setFlow((f) => f ? { ...f, phase: "auth", jobId: "", stageText: "", auth: res.auth, message: res.message || res.auth?.message || "", error: res.error && !res.fallbackToLocal ? res.error : "", skillDir: res.skillDir || f.skillDir, reused: res.reused } : f);
					return;
				}
				// 其它失败/未完成：后端已自动回退本地
				const reason = res.error || job?.message || "云盘暂不可用，已自动回退本地存储";
				setSelected("local");
				onDriveTargetChange?.("local");
				setFlow((f) => f ? { ...f, phase: "error", jobId: "", stageText: "", message: reason } : f);
			};

			const startPolling = (jobId, providerId) => {
				stopPolling();
				jobIdRef.current = jobId;
				flowProviderRef.current = providerId;
				const pollOnce = async () => {
					try {
						const r = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.storageDriveJob, withApp({ jobId }), 15e3);
						if (!aliveRef.current) { stopPolling(); return; }
						if (!r?.ok || !r.job) {
							stopPolling();
							setFlow((f) => f && f.open ? { ...f, phase: "error", message: r?.error || "任务状态查询失败（可能已超时过期），当前存储保持本地或原有状态。" } : f);
							void loadOverview(true);
							return;
						}
						const job = r.job;
						if (job.status === "running") {
							setFlow((f) => {
								if (!f || !f.open || jobIdRef.current !== jobId) return f;
								return { ...f, phase: "progress", jobId, stageText: `${job.message || "处理中…"}`, provider: providerId };
							});
						} else {
							stopPolling();
							handleJobOutcome(providerId, job);
						}
					} catch (err) {
						// 单次轮询网络抖动继续重试，连续异常由超时任务兜底；显示当前提示但不打断
						if (aliveRef.current) setFlow((f) => f && f.open && f.phase === "progress" ? { ...f, stageText: `正在连接后台任务…（${err instanceof Error ? err.message : String(err)}）` } : f);
					}
				};
				void pollOnce();
				pollTimerRef.current = setInterval(() => { void pollOnce(); }, 900);
			};

			const launchJob = async (kind, providerId, extra = {}) => {
				setFlow((f) => ({ ...(f || {}), open: true, provider: providerId, phase: "progress", jobId: "", stageText: "正在提交后台任务…", error: "", submitting: false }));
				try {
					const r = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.storageDriveStartJob, withApp({ kind, provider: providerId, ...extra }), 2e4);
					if (!r?.ok || !r.jobId) {
						const msg = r?.error || "启动任务失败";
						setFlow((f) => f ? { ...f, phase: kind === "authVerify" ? "auth" : "error", submitting: false, jobId: "", message: kind === "authVerify" ? f.message : msg, error: kind === "authVerify" ? msg : "" } : f);
						if (kind !== "authVerify") { setSelected("local"); onDriveTargetChange?.("local"); }
						return;
					}
					startPolling(r.jobId, providerId);
				} catch (err) {
					const msg = err instanceof Error ? err.message : String(err);
					setFlow((f) => f ? { ...f, phase: kind === "authVerify" ? "auth" : "error", submitting: false, jobId: "", error: kind === "authVerify" ? msg : "", message: kind === "authVerify" ? f.message : `启动任务失败（保持本地存储）：${msg}` } : f);
					if (kind !== "authVerify") { setSelected("local"); onDriveTargetChange?.("local"); }
				}
			};

			const handleConfirmSelect = async () => {
				if (selected === "local") {
					setNotice(null);
					try {
						const r = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.storageDriveSelectLocal, withApp({}), 15e3);
						if (r?.overview) setOverview(r.overview);
						else void loadOverview(true);
						setSelected("local");
						onDriveTargetChange?.("local");
						setNotice({ type: "ok", text: r?.message || "已确认使用本地存储（已安装的网盘 Skill 保留，不卸载）。" });
					} catch (err) {
						setNotice({ type: "err", text: `切换本地存储失败：${err instanceof Error ? err.message : String(err)}` });
					}
					return;
				}
				// 选中云盘：只刷新一次本地只读状态用于弹窗展示查重结果，不下载、不安装
				const fresh = await loadOverview(true);
				const pInfo = (fresh || overview)?.providers?.find((p) => p.id === selected) || overview?.providers?.find((p) => p.id === selected);
				setConfirmModal({ open: true, provider: selected, pInfo: pInfo || null });
			};

			const cancelAndBackToLocal = async (closeAfter = true) => {
				stopPolling();
				const jid = jobIdRef.current || flowRef.current?.jobId || "";
				setFlow((f) => f ? { ...f, cancelBusy: true } : f);
				try {
					if (jid) {
						try { await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.storageDriveCancelJob, withApp({ jobId: jid }), 15e3); } catch { /* 继续切本地 */ }
					}
					const r = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.storageDriveSelectLocal, withApp({}), 15e3);
					if (r?.overview) setOverview(r.overview);
					setSelected("local");
					onDriveTargetChange?.("local");
					if (closeAfter) setFlow(null);
					setNotice({ type: "ok", text: "已取消/回退到本地存储，插件功能保持可用；已安装的 Skill 已保留，未卸载。" });
				} catch (err) {
					setNotice({ type: "err", text: `回退本地存储时出现提示：${err instanceof Error ? err.message : String(err)}` });
				} finally {
					if (aliveRef.current) setFlow((f) => f ? { ...f, cancelBusy: false } : f);
				}
			};

			const closeFlow = () => {
				userPickedRef.current = false;
				stopPolling();
				jobIdRef.current = "";
				setFlow(null);
				void loadOverview(true);
			};

			const copyAuthUrl = async (url) => {
				if (!url) return;
				try {
					if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
					else {
						const ta = document.createElement("textarea");
						ta.value = url; ta.style.position = "fixed"; ta.style.opacity = "0";
						document.body.appendChild(ta); ta.select();
						document.execCommand("copy"); document.body.removeChild(ta);
					}
					setCopied(true);
					setTimeout(() => { if (aliveRef.current) setCopied(false); }, 2e3);
				} catch { setNotice({ type: "info", text: "浏览器限制了自动复制，请长按或选中链接手动复制。" }); }
			};

			const statusBadge = (p) => {
				const map = {
					not_installed: { text: "未安装", bg: "#F3F4F6", fg: "#4B5563", bd: "#E5E7EB" },
					installed: { text: "已安装", bg: "#EFF6FF", fg: "#1D4ED8", bd: "#BFDBFE" },
					authorized: { text: "已授权可用", bg: "#ECFDF5", fg: "#047857", bd: "#A7F3D0" }
				};
				const s = map[p.statusLevel] || map.not_installed;
				return h("span", {
					style: { display: "inline-block", fontSize: 12, lineHeight: "18px", padding: "1px 9px", borderRadius: 999, background: s.bg, color: s.fg, border: `1px solid ${s.bd}`, fontWeight: 600 }
				}, p.statusLabel || s.text);
			};

			const cards = [
				{ id: "local", title: "本地存储（默认）", desc: "数据保存在本机独立目录，无需安装任何额外组件，最稳定、开箱即用。", p: null },
				...(overview?.providers || []).map((p) => ({ id: p.id, title: p.label, desc: "对接官方 Skill「cm-cloud-manage」，需官方扫码授权后启用。", p }))
			];

			const flowProviderLabel = "中国移动云盘";

			return h("div", { className: "imqb-cfg-field", key: "storage-drive-skill-root", style: { padding: "12px 14px", borderRadius: 14, border: "1px solid rgba(14,165,233,0.22)", background: "linear-gradient(180deg, rgba(240,249,255,0.65) 0%, rgba(255,255,255,0.85) 100%)" } },
				h("div", { style: { display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 } },
					h("div", { className: "imqb-cfg-label", style: { marginBottom: 0 } }, "云盘存储位置（内置官方 Skill 选项 · 按需安装）"),
					h("div", { style: { fontSize: 12, color: "#475569" } },
						"当前实际生效：",
						h("b", { style: { color: "#0369A1" } }, overview?.effectiveLabel || (overview ? "本地存储" : "读取中…"))
					)
				),
				h("p", { className: "imqb-cfg-hint", style: { marginBottom: 10 } },
					"默认使用本地存储，不会预先下载或安装任何网盘 Skill。点击卡片只是选择，只有点下方「确认选择」并在弹窗中确认后才会按需安装/复用并引导登录授权；授权成功且实测可写后才启用。本地目录保留为高速热数据目录保证消息不中断，启用的云盘作为官方 Skill 云端备份位置按同步间隔与手动同步上传数据。切换或回退本地时绝不自动卸载已安装的 Skill。"
				),
				notice && h("div", {
					style: {
						marginBottom: 10, padding: "8px 12px", borderRadius: 10, fontSize: 13, lineHeight: 1.55,
						background: notice.type === "ok" ? "#ECFDF5" : notice.type === "err" ? "#FEF2F2" : "#F0F9FF",
						color: notice.type === "ok" ? "#065F46" : notice.type === "err" ? "#991B1B" : "#075985",
						border: `1px solid ${notice.type === "ok" ? "#A7F3D0" : notice.type === "err" ? "#FECACA" : "#BAE6FD"}`
					}
				}, notice.text),
				overview?.fallbackReason && overview?.effectiveProvider === "local" && h("div", {
					style: { marginBottom: 10, padding: "8px 12px", borderRadius: 10, fontSize: 12.5, lineHeight: 1.55, background: "#FFFBEB", color: "#92400E", border: "1px solid #FDE68A", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }
				},
					h("span", null, `最近一次自动回退原因：${overview.fallbackReason}`),
					h("button", { type: "button", className: "imqb-dep-btn", style: { fontSize: 12, padding: "3px 10px", whiteSpace: "nowrap" }, onClick: () => { setSelected("local"); onDriveTargetChange?.("local"); setNotice({ type: "ok", text: "已清除回退提示并保持本地存储。" }); } }, "保持本地")
				),
				loadErr && h("div", { style: { marginBottom: 8, fontSize: 12.5, color: "#B91C1C" } },
					`状态读取提示：${loadErr} `,
					h("button", { type: "button", className: "imqb-dep-btn", style: { fontSize: 12, padding: "2px 9px", marginLeft: 6 }, onClick: () => void loadOverview(false) }, "重新读取")
				),
				h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 10, marginBottom: 12 } },
					cards.map((c) => {
						const isSel = selected === c.id;
						const isEff = overview?.effectiveProvider === c.id;
						return h("div", {
							key: `card-${c.id}`,
							role: "radio",
							"aria-checked": isSel,
							tabIndex: 0,
							onClick: () => { userPickedRef.current = true; setSelected(c.id); },
							onKeyDown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); userPickedRef.current = true; setSelected(c.id); } },
							style: {
								cursor: "pointer", borderRadius: 12, padding: "11px 12px",
								border: isSel ? "2px solid #0284C7" : "1px solid #E2E8F0",
								background: isSel ? "#F0F9FF" : "#FFFFFF", transition: "border-color .15s ease"
							}
						},
							h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 5 } },
								h("div", { style: { fontWeight: 650, fontSize: 14, color: "#0F172A" } },
									h("span", { style: { marginRight: 6, color: isSel ? "#0284C7" : "#94A3B8" } }, isSel ? "◉" : "○"),
									c.title
								),
								isEff && h("span", { style: { fontSize: 11, color: "#047857", fontWeight: 600 } }, "生效中")
							),
							c.p ? h("div", { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginBottom: 5 } },
								statusBadge(c.p),
								!c.p.needsDownload && h("span", { style: { fontSize: 11.5, color: "#475569" } }, "无需重复下载")
							) : h("div", { style: { marginBottom: 5 } },
								h("span", { style: { display: "inline-block", fontSize: 12, padding: "1px 9px", borderRadius: 999, background: "#F8FAFC", color: "#334155", border: "1px solid #E2E8F0", fontWeight: 600 } }, "已内置 · 默认使用")
							),
							h("div", { style: { fontSize: 12, color: "#475569", lineHeight: 1.5 } }, c.desc),
							c.p && h("div", { style: { marginTop: 5, fontSize: 11.5, color: c.p.needsDownload ? "#92400E" : "#065F46", lineHeight: 1.45 } }, c.p.downloadNote),
							c.p && h("div", { style: { marginTop: 3, fontSize: 11, color: "#94A3B8", wordBreak: "break-all" } }, `官方 Skill：${c.p.canonicalName}`)
						);
					})
				),
				h("div", { style: { display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" } },
					h("button", { type: "button", className: "imqb-dep-btn imqb-dep-btn--primary", onClick: () => void handleConfirmSelect() },
						selected === "local" ? "确认选择（本地存储）" : "确认选择（中国移动云盘）"
					),
					h("button", {
						type: "button", className: "imqb-dep-btn",
						onClick: () => {
							const eff = overview?.effectiveProvider || "local";
							if (eff === "local") { setNotice({ type: "info", text: "当前生效的是本地存储：请先选择并启用中国移动云盘后再点「立即同步备份」。" }); return; }
							void launchJob("syncNow", eff);
						}
					}, "立即同步备份到云盘"),
					h("button", { type: "button", className: "imqb-dep-btn", disabled: loading, onClick: () => { setNotice(null); void loadOverview(false).then((ov) => { if (aliveRef.current && ov) setNotice({ type: "ok", text: "状态已刷新（已重新做本地安装查重）。" }); }); } }, loading ? "读取中…" : "刷新状态"),
					overview?.lastSync && h("span", { style: { fontSize: 12, color: "#64748B" } },
						`最近同步：${overview.lastSync.at ? new Date(overview.lastSync.at).toLocaleTimeString("zh-CN", { hour12: false }) : ""} ${overview.lastSync.filename || ""}`
					)
				),

				// ── 弹窗 1：确认选择（含查重结果、安装内容与影响范围说明；点确认才真正安装/复用） ──
				confirmModal?.open && (() => {
					const pid = confirmModal.provider;
					const pInfo = confirmModal.pInfo;
					const already = Boolean(pInfo && pInfo.statusLevel !== "not_installed");
					return h("div", {
						style: { position: "fixed", inset: 0, background: "rgba(15,23,42,0.45)", zIndex: 100000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 },
						onClick: (e) => { if (e.target === e.currentTarget) setConfirmModal(null); }
					},
						h("div", { style: { background: "#FFFFFF", color: "#1F2937", borderRadius: 16, maxWidth: 580, width: "100%", maxHeight: "88vh", overflowY: "auto", padding: 22, boxShadow: "0 20px 60px rgba(0,0,0,0.24)" } },
							h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 } },
								h("div", { style: { fontSize: 17, fontWeight: 700, color: "#0F172A" } }, `确认选择：中国移动云盘（移动云盘）`),
								h("button", { type: "button", className: "imqb-dep-btn", style: { padding: "2px 10px" }, onClick: () => setConfirmModal(null), title: "取消，不安装任何内容" }, "✕")
							),
							h("div", { style: { padding: "10px 12px", borderRadius: 10, background: already ? "#ECFDF5" : "#F0F9FF", border: `1px solid ${already ? "#A7F3D0" : "#BAE6FD"}`, marginBottom: 12, fontSize: 13, lineHeight: 1.6, color: already ? "#065F46" : "#075985" } },
								already
									? `查重结果：本地已检测到同一官方 Skill（${pInfo.installedDir || pInfo.slug}），本次将直接复用，不会重复下载、不会重新安装、也不会覆盖原目录文件。`
									: `查重结果：本地各 Skill 目录与官方安装锁文件中均未发现该 Skill，本次确认后会从官方 Skill 商店（SkillHub）下载安装。`
							),
							h("div", { style: { fontSize: 13, lineHeight: 1.75, color: "#334155" } },
								h("p", { style: { margin: "0 0 8px" } }, h("b", null, "1. 安装什么 / 为什么需要："), `插件本身已内置存储入口，但要读写官方网盘必须借助该网盘官方 Skill：${pInfo?.canonicalName || "@org-vt43r0t0/cm-cloud-manage"}（版本以官方商店为准，${pInfo?.approxSizeText || "Skill 包约 834KB"}）。`),
								h("p", { style: { margin: "0 0 8px" } }, h("b", null, "2. 运行环境要求："), pInfo?.runtimeLabel || "Python 3.10+"),
								h("p", { style: { margin: "0 0 8px" } }, h("b", null, "3. 影响范围与隔离："), `仅在你点击确认后按需安装到本地 DSH Skill 目录（默认 ~/.dsh/skills/cm-cloud-manage，若不可写回退插件目录）；登录凭据按当前机器人 appId 独立目录存放，多机器人互不串用。移动云盘脚本运行所需的 Python 第三方库由官方脚本自动装入本机隔离缓存目录（不写系统全局目录）。`),
								h("p", { style: { margin: "0 0 8px" } }, h("b", null, "4. 后续授权与回退："), "安装/复用后会立即进入官方授权引导（扫码或链接授权）；只有你完成授权且云盘实测可写后才会启用该云盘。中途取消、安装失败、授权失败或云盘连不上/不可写时，会自动回退到本地存储，绝不会卡住机器人。"),
								h("p", { style: { margin: "0 0 4px", color: "#64748B", fontSize: 12 } }, "备注：点击「取消」或右上角 ✕ 不会下载或安装任何内容。切换存储位置不会卸载已安装的 Skill。")
							),
							h("div", { style: { display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 16 } },
								h("button", { type: "button", className: "imqb-dep-btn", onClick: () => setConfirmModal(null) }, "取消（不安装）"),
								h("button", {
									type: "button", className: "imqb-dep-btn imqb-dep-btn--primary",
									onClick: () => {
										setConfirmModal(null);
										void launchJob("prepare", pid, { confirmed: true });
									}
								}, already ? "确认选择并复用本地 Skill" : "确认选择并安装官方 Skill")
							)
						)
					);
				})(),

				// ── 弹窗 2：进度 / 授权 / 完成 / 回退结果视图 ──
				flow?.open && h("div", {
					style: { position: "fixed", inset: 0, background: "rgba(15,23,42,0.45)", zIndex: 100001, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }
				},
					h("div", { style: { background: "#FFFFFF", color: "#1F2937", borderRadius: 16, maxWidth: 620, width: "100%", maxHeight: "90vh", overflowY: "auto", padding: 22, boxShadow: "0 20px 60px rgba(0,0,0,0.24)" } },
						h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 } },
							h("div", { style: { fontSize: 17, fontWeight: 700, color: "#0F172A" } },
								flow.phase === "progress" ? `正在接入 ${flowProviderLabel}…` : flow.phase === "auth" ? `${flowProviderLabel} 登录授权` : flow.phase === "done" ? `${flowProviderLabel} 已启用` : `${flowProviderLabel} 操作未完成`),
							flow.phase !== "progress" && h("button", { type: "button", className: "imqb-dep-btn", style: { padding: "2px 10px" }, onClick: closeFlow }, "✕")
						),
						flow.reused && flow.phase === "auth" && h("div", { style: { fontSize: 12, color: "#047857", marginBottom: 8 } }, "已复用本地已安装的官方 Skill（未重复下载安装）。"),

						flow.phase === "progress" && h("div", null,
							h("div", { style: { padding: "14px 14px", borderRadius: 12, background: "#F0F9FF", border: "1px solid #BAE6FD", fontSize: 13.5, color: "#075985", lineHeight: 1.6 } },
								flow.stageText || "正在处理，请稍候（后台异步执行，不会卡死插件）…"
							),
							h("p", { style: { fontSize: 12.5, color: "#64748B", marginTop: 10, marginBottom: 12 } }, "首次安装或移动云盘首次准备 Python 依赖可能需要几十秒，请不要重复点击确认。你可以随时点击下方按钮取消并回退本地存储。"),
							h("button", { type: "button", className: "imqb-dep-btn", disabled: flow.cancelBusy, onClick: () => void cancelAndBackToLocal(true) }, flow.cancelBusy ? "正在取消…" : "取消并回退到本地存储")
						),

						flow.phase === "auth" && h("div", null,
							h("div", { style: { fontSize: 13.5, color: "#1F2937", lineHeight: 1.65, marginBottom: 12 } },
								flow.auth?.message || flow.message || "请使用中国移动云盘 App 扫码或打开链接授权，完成后点击下方按钮验证。"
							),
							flow.error && h("div", { style: { padding: "9px 12px", borderRadius: 10, background: "#FEF2F2", border: "1px solid #FECACA", color: "#B91C1C", fontSize: 13, marginBottom: 10, lineHeight: 1.55 } }, flow.error),
							flow.message && !flow.error && h("div", { style: { padding: "8px 12px", borderRadius: 10, background: "#FFFBEB", border: "1px solid #FDE68A", color: "#92400E", fontSize: 12.5, marginBottom: 10, lineHeight: 1.55 } }, flow.message),

							h("div", { style: { display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center", marginBottom: 14, padding: 12, borderRadius: 12, background: "#F8FAFC", border: "1px solid #E2E8F0" } },
								flow.auth?.qrImageDataUri && h("img", { src: flow.auth.qrImageDataUri, alt: `${flowProviderLabel}官方授权二维码`, style: { width: 176, height: 176, borderRadius: 10, background: "#FFFFFF", padding: 6, border: "1px solid #E2E8F0", flexShrink: 0 } }),
								h("div", { style: { flex: 1, minWidth: 220 } },
									flow.auth?.authPageUrl ? h("div", { style: { marginBottom: 10 } },
										h("a", { href: flow.auth.authPageUrl, target: "_blank", rel: "noopener noreferrer", style: { display: "inline-block", padding: "8px 14px", borderRadius: 10, background: "#0B57D0", color: "#FFFFFF", textDecoration: "none", fontWeight: 600, fontSize: 13 } }, `打开官方授权页面（新窗口）↗`),
										h("div", { style: { marginTop: 8, display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" } },
											h("button", { type: "button", className: "imqb-dep-btn", style: { fontSize: 12, padding: "4px 10px" }, onClick: () => void copyAuthUrl(flow.auth.authPageUrl) }, copied ? "已复制 ✓" : "复制授权链接"),
											h("button", { type: "button", className: "imqb-dep-btn", style: { fontSize: 12, padding: "4px 10px" }, disabled: Boolean(flow.submitting), onClick: () => void launchJob("authEntry", flow.provider) }, "重新获取授权链接")
										)
									) : h("div", { style: { fontSize: 13, color: "#B45309", marginBottom: 10 } }, "暂未获取到授权链接，请点击「重新获取授权链接」重试。"),
									h("div", { style: { fontSize: 12, color: "#64748B", lineHeight: 1.55, wordBreak: "break-all" } },
										flow.auth?.authPageUrl ? `官方链接（也可手动复制到浏览器打开）：${flow.auth.authPageUrl.slice(0, 90)}${flow.auth.authPageUrl.length > 90 ? "…" : ""}` : ""
									)
								)
							),

							h("div", { style: { display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "space-between", marginTop: 8 } },
								h("button", {
									type: "button", className: "imqb-dep-btn imqb-dep-btn--primary", disabled: Boolean(flow.submitting),
									onClick: () => { setFlow((f) => ({ ...f, error: "" })); void launchJob("authVerify", flow.provider, {}); }
								}, flow.submitting ? "正在验证与探测…" : "我已完成授权，检查并启用"),
								h("button", { type: "button", className: "imqb-dep-btn", disabled: flow.cancelBusy, onClick: () => void cancelAndBackToLocal(true) }, flow.cancelBusy ? "处理中…" : "取消授权（保持本地存储）"),
								h("button", { type: "button", className: "imqb-dep-btn", onClick: closeFlow, title: "未验证授权前存储仍是本地" }, "暂时关闭")
							)
						),

						flow.phase === "done" && h("div", null,
							h("div", { style: { padding: "14px 14px", borderRadius: 12, background: "#ECFDF5", border: "1px solid #A7F3D0", color: "#065F46", fontSize: 14, lineHeight: 1.65 } },
								flow.message || "已授权可用，云盘存储位置已启用！",
								flow.accountName ? h("div", { style: { marginTop: 4, fontSize: 13 } }, `当前账号：${flow.accountName}`) : null
							),
							h("p", { style: { fontSize: 12.5, color: "#475569", marginTop: 10, lineHeight: 1.6 } },
								"机器人本地数据仍保存在本地热目录保证响应速度，系统会按「云盘同步间隔」定时把数据打包备份到该网盘，也可随时点面板上的「立即同步备份到云盘」。如网盘断连或不可写，会自动回退本地存储且不中断消息。配置草稿已同步为对应选项，可点击设置页底部「保存」固化配置。"
							),
							h("div", { style: { textAlign: "right" } },
								h("button", { type: "button", className: "imqb-dep-btn imqb-dep-btn--primary", onClick: closeFlow }, "完成")
							)
						),

						flow.phase === "error" && h("div", null,
							h("div", { style: { padding: "12px 14px", borderRadius: 12, background: "#FFFBEB", border: "1px solid #FDE68A", color: "#92400E", fontSize: 13.5, lineHeight: 1.65 } },
								flow.message || "操作未完成，已自动回退到本地存储，机器人功能保持正常。"
							),
							h("p", { style: { fontSize: 12.5, color: "#64748B", marginTop: 8 } }, "已下载/安装好的 Skill 不会被卸载或删除，你可以稍后重新选择并继续授权，或直接保持本地存储。"),
							h("div", { style: { display: "flex", justifyContent: "flex-end", gap: 8 } },
								h("button", { type: "button", className: "imqb-dep-btn", onClick: () => { const p = flow.provider; closeFlow(); setSelected(p); } }, "返回面板重新选择"),
								h("button", { type: "button", className: "imqb-dep-btn imqb-dep-btn--primary", onClick: () => { setSelected("local"); onDriveTargetChange?.("local"); closeFlow(); } }, "确定（保持本地存储）")
							)
						)
					)
				)
			);
		}
		function KnowledgePanel({ appId, driveOnly = false }) {
			const withApp = (payload) => (appId ? { ...payload, appId } : payload);
			const aliveRef = (0, react.useRef)(true);
			(0, react.useEffect)(() => () => { aliveRef.current = false; }, []);
			const errText = (err) => err instanceof Error ? err.message : String(err);
			const [dir, setDir] = (0, react.useState)("");
			const [listing, setListing] = (0, react.useState)(null);
			const [loading, setLoading] = (0, react.useState)(true);
			const [busy, setBusy] = (0, react.useState)("");
			const [notice, setNotice] = (0, react.useState)(null);
			const [dragOver, setDragOver] = (0, react.useState)(false);
			const inputRef = (0, react.useRef)(null);
			const [newOpen, setNewOpen] = (0, react.useState)(false);
			const [newName, setNewName] = (0, react.useState)("");
			const [drivesInfo, setDrivesInfo] = (0, react.useState)(null);
			const [showDriveForm, setShowDriveForm] = (0, react.useState)(false);
			const [driveForm, setDriveForm] = (0, react.useState)({ provider: "webdav", name: "", target: "", username: "", password: "" });
			const [browse, setBrowse] = (0, react.useState)(null);
			const [driveBusy, setDriveBusy] = (0, react.useState)("");
			const [driveNotice, setDriveNotice] = (0, react.useState)(null);
			const [cmcloudAuth, setCmcloudAuth] = (0, react.useState)(null);
			const [cmcloudPanel, setCmcloudPanel] = (0, react.useState)(false);
			const [quarkAuth, setQuarkAuth] = (0, react.useState)(null);
			const [quarkPanel, setQuarkPanel] = (0, react.useState)(false);
			const [quarkCode, setQuarkCode] = (0, react.useState)("");
			const [importDir, setImportDir] = (0, react.useState)("");
			const [importFolders, setImportFolders] = (0, react.useState)([]);
			const [driveQuery, setDriveQuery] = (0, react.useState)("");
			const [driveResults, setDriveResults] = (0, react.useState)(null);
			const driveUploadRef = (0, react.useRef)(null);
			// v0.37.0：Windows 风格文件树（按需懒加载子文件夹；只缓存已展开路径的文件夹数组，不加载全盘）
			const [treeData, setTreeData] = (0, react.useState)({});
			const treeDataRef = (0, react.useRef)({});
			const [expandedDirs, setExpandedDirs] = (0, react.useState)(() => new Set([""]));
			const expandedRef = (0, react.useRef)(new Set([""]));
			const [treeBusy, setTreeBusy] = (0, react.useState)({});
			const treeInflightRef = (0, react.useRef)(new Map());
			const [recentDirs, setRecentDirs] = (0, react.useState)([]);
			const [fmQuery, setFmQuery] = (0, react.useState)("");
			const [fmKind, setFmKind] = (0, react.useState)("all");

			const fmtBytes = (n) => {
				const v = Number(n) || 0;
				if (v < 1024) return v + " B";
				if (v < 1024 * 1024) return (v / 1024).toFixed(1) + " KB";
				return (v / 1024 / 1024).toFixed(2) + " MB";
			};
			const fmtTime = (ms) => {
				if (!ms) return "";
				try { return new Date(ms).toLocaleString("zh-CN", { hour12: false, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch { return ""; }
			};
			const kindOfFile = (file) => {
				const ext = String(file?.ext || "").toLowerCase();
				if ([".doc", ".docx", ".txt", ".md", ".markdown", ".rtf", ".odt"].includes(ext)) return { key: "doc", label: "文档", short: ext === ".md" || ext === ".markdown" ? "MD" : (ext === ".txt" ? "TXT" : "DOC") };
				if ([".xls", ".xlsx", ".csv", ".tsv", ".ods"].includes(ext)) return { key: "sheet", label: "表格", short: ext === ".csv" ? "CSV" : "XLS" };
				if ([".ppt", ".pptx", ".odp"].includes(ext)) return { key: "slide", label: "演示", short: "PPT" };
				if (ext === ".pdf") return { key: "pdf", label: "PDF", short: "PDF" };
				if ([".html", ".htm"].includes(ext)) return { key: "web", label: "网页", short: "WEB" };
				if ([".json", ".xml", ".yaml", ".yml"].includes(ext)) return { key: "data", label: "数据", short: ext === ".json" ? "JSON" : (ext === ".xml" ? "XML" : "YML") };
				if ([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"].includes(ext)) return { key: "image", label: "图片", short: "IMG" };
				return { key: "other", label: "文件", short: (ext.replace(".", "").toUpperCase() || "FILE").slice(0, 4) };
			};
			const readBase64 = (file) => new Promise((resolveData, reject) => {
				const reader = new FileReader();
				reader.onload = () => {
					const text = String(reader.result || "");
					const comma = text.indexOf(",");
					resolveData(comma >= 0 ? text.slice(comma + 1) : text);
				};
				reader.onerror = () => reject(reader.error ?? new Error("读取文件失败"));
				reader.readAsDataURL(file);
			});

			const loadDir = (0, react.useCallback)(async (targetDir) => {
				const useDir = typeof targetDir === "string" ? targetDir : dir;
				setLoading(true);
				try {
					const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.list, withApp({ dir: useDir }), 2e4);
					if (!aliveRef.current) return;
					setListing(res);
					setDir(res.dir || "");
					setNotice(null);
					setRecentDirs((prev) => {
						const cur = res.dir || "";
						const next = [cur, ...prev.filter((p) => p !== cur)].slice(0, 4);
						return next;
					});
				} catch (err) {
					if (!aliveRef.current) return;
					setNotice({ ok: false, text: `知识库文件夹读取失败：${errText(err)}` });
				} finally { if (aliveRef.current) setLoading(false); }
			}, [appId, dir]);
			const loadDrives = (0, react.useCallback)(async () => {
				try {
					const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.drivesList, withApp({}), 2e4);
					if (!aliveRef.current) return;
					setDrivesInfo(res);
				} catch (err) {
					if (!aliveRef.current) return;
					setDriveNotice({ ok: false, text: `网盘列表读取失败：${errText(err)}` });
				}
			}, [appId]);

			const setExpandedPath = (path, open) => {
				const next = new Set(expandedRef.current);
				if (open) next.add(path); else next.delete(path);
				expandedRef.current = next;
				setExpandedDirs(next);
			};
			const fetchFolders = async (parentPath, force = false, silent = false) => {
				const key = String(parentPath || "");
				if (!force && treeDataRef.current[key]) return treeDataRef.current[key];
				if (treeInflightRef.current.has(key)) return treeInflightRef.current.get(key);
				setTreeBusy((prev) => ({ ...prev, [key]: true }));
				const job = (async () => {
					try {
						const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.tree, withApp({ dir: key }), 15e3);
						if (!aliveRef.current) return [];
						const folders = Array.isArray(res?.folders) ? res.folders : [];
						treeDataRef.current = { ...treeDataRef.current, [key]: folders };
						setTreeData((prev) => ({ ...prev, [key]: folders }));
						return folders;
					} catch (err) {
						if (aliveRef.current && !silent) setNotice({ ok: false, text: `文件夹树读取失败：${errText(err)}` });
						return [];
					} finally {
						treeInflightRef.current.delete(key);
						if (aliveRef.current) setTreeBusy((prev) => { const next = { ...prev }; delete next[key]; return next; });
					}
				})();
				treeInflightRef.current.set(key, job);
				return job;
			};
			const expandFolder = async (path) => {
				setExpandedPath(path, true);
				await fetchFolders(path);
			};
			const toggleFolder = async (path) => {
				if (expandedRef.current.has(path)) { setExpandedPath(path, false); return; }
				await expandFolder(path);
			};
			const ensureAncestors = async (targetDir) => {
				const parts = String(targetDir || "").split("/").filter(Boolean);
				let cur = "";
				for (let i = 0; i < parts.length; i++) {
					await expandFolder(cur);
					cur = cur ? `${cur}/${parts[i]}` : parts[i];
				}
			};
			const refreshTree = async () => {
				treeDataRef.current = {};
				treeInflightRef.current.clear();
				setTreeData({});
				const keep = [...expandedRef.current];
				await fetchFolders("", true);
				for (const p of keep.filter((x) => x !== "").sort((a, b) => a.split("/").length - b.split("/").length)) {
					await fetchFolders(p, true, true);
				}
			};
			const openFolder = async (path) => {
				const target = String(path || "");
				setFmQuery("");
				setNotice(null);
				await ensureAncestors(target);
				if (target) await expandFolder(target);
				await loadDir(target);
			};
			(0, react.useEffect)(() => {
				if (driveOnly) {
					void loadDrives();
					rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.list, withApp({ dir: "" }), 2e4).then((res) => {
						if (!aliveRef.current) return;
						setListing(res);
						setImportFolders(Array.isArray(res?.folders) ? res.folders : []);
					}).catch(() => {});
				} else {
					void loadDir("");
					void fetchFolders("");
				}
			}, [appId, driveOnly]);

			const prefs = listing?.prefs ?? { autoParse: true, autoOrganize: true };
			const fmFiltered = (0, react.useMemo)(() => {
				const q = fmQuery.trim().toLowerCase();
				const kindSet = new Set(["doc", "sheet", "slide", "pdf", "web", "data", "image", "other"]);
				const folders = (listing?.folders ?? []).filter((f) => {
					if (fmKind !== "all" && fmKind !== "folder") return false;
					if (fmKind === "folder" || !q) return true;
					return f.name.toLowerCase().includes(q);
				});
				let files = listing?.files ?? [];
				if (fmKind === "folder") files = [];
				else if (fmKind === "parsed") files = files.filter((f) => f.parsed);
				else if (fmKind === "unparsed") files = files.filter((f) => !f.parsed);
				else if (kindSet.has(fmKind)) files = files.filter((f) => kindOfFile(f).key === fmKind);
				if (q) files = files.filter((f) => [f.name, f.title, f.category, ...(f.tags || [])].join(" ").toLowerCase().includes(q));
				return { folders, files };
			}, [listing, fmQuery, fmKind]);
			const setPref = async (key, value) => {
				const prev = prefs;
				setListing((old) => old ? { ...old, prefs: { ...old.prefs, [key]: value } } : old);
				try {
					const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.prefs, withApp({ [key]: value }), 15e3);
					if (!aliveRef.current) return;
					setListing((old) => old ? { ...old, prefs: res.prefs ?? { ...old.prefs, [key]: value } } : old);
				} catch (err) {
					if (!aliveRef.current) return;
					setListing((old) => old ? { ...old, prefs: prev } : old);
					setNotice({ ok: false, text: `保存偏好失败：${errText(err)}` });
				}
			};

			const uploadFiles = async (fileList) => {
				const files = Array.from(fileList ?? []);
				if (files.length === 0) return;
				setBusy("upload");
				const lines = [];
				for (let i = 0; i < files.length; i++) {
					const file = files[i];
					setNotice({ ok: true, text: `正在上传 ${file.name}（${i + 1}/${files.length}）…${prefs.autoParse ? "上传后自动解析" : ""}${prefs.autoParse && prefs.autoOrganize ? "并由 AI 自动分类" : ""}` });
					try {
						const dataBase64 = await readBase64(file);
						const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.upload, withApp({ fileName: file.name, dataBase64, dir }), 24e4);
						const it = res.item ?? {};
						const bits = [`已上传：${it.name || file.name}`];
						if (it.parsed) bits.push(`已解析（${it.chunks} 片段）`);
						else if (it.parseError) bits.push(`解析失败：${it.parseError}`);
						else bits.push("未解析（可点「解析」）");
						if (it.organized) bits.push(`AI 已分类到「${it.folder || "根目录"}」${it.llmUsed ? "" : "（规则分类）"}${Array.isArray(it.tags) && it.tags.length > 0 ? `，标签：${it.tags.join(" / ")}` : ""}`);
						else if (it.organizeError) bits.push(`分类失败：${it.organizeError}`);
						lines.push({ ok: !it.parseError && !it.organizeError, text: bits.join("；") });
					} catch (err) {
						lines.push({ ok: false, text: `上传失败（${file.name}）：${errText(err)}` });
					}
				}
				if (!aliveRef.current) return;
				const uploadNotice = { ok: lines.every((x) => x.ok), text: lines.map((x) => x.text).join("\n") };
				setBusy("");
				await loadDir(dir);
				await refreshTree();
				if (aliveRef.current) setNotice(uploadNotice);
			};
			const parseFile = async (file, organize) => {
				setBusy((organize ? "parseorg:" : "parse:") + file.path);
				setNotice({ ok: true, text: `正在${organize ? "解析并由 AI 分类" : "解析"}「${file.name}」…` });
				let parseNotice = null;
				try {
					const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.parse, withApp({ path: file.path, organize: organize === true }), 24e4);
					if (!aliveRef.current) return;
					const p = res.parsed ?? {};
					const bits = [`已解析：${p.path || file.name}（${p.chunks ?? 0} 片段，约 ${p.chars ?? 0} 字）`];
					if (res.organized) bits.push(`AI 已分类到「${res.organized.folder || "根目录"}」${res.organized.llmUsed ? "" : "（规则分类）"}${Array.isArray(res.organized.tags) && res.organized.tags.length > 0 ? `，标签：${res.organized.tags.join(" / ")}` : ""}`);
					parseNotice = { ok: true, text: bits.join("；") };
				} catch (err) {
					if (aliveRef.current) parseNotice = { ok: false, text: `解析失败：${errText(err)}` };
				} finally {
					if (aliveRef.current) setBusy("");
				}
				await loadDir(dir);
				await refreshTree();
				if (aliveRef.current && parseNotice) setNotice(parseNotice);
			};
			const organizeFile = async (file) => {
				setBusy("org:" + file.path);
				setNotice({ ok: true, text: `正在让 AI 为「${file.name}」分类并整理到本地文件夹…` });
				let orgNotice = null;
				try {
					const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.organize, withApp({ path: file.path }), 24e4);
					if (!aliveRef.current) return;
					orgNotice = { ok: true, text: `已整理：${res.previousPath || file.path} → ${res.path}（文件夹：${res.folder || "根目录"}，${res.llmUsed ? "AI 分类" : "规则/手动分类"}${Array.isArray(res.tags) && res.tags.length > 0 ? `，标签：${res.tags.join(" / ")}` : ""}）` };
				} catch (err) {
					if (aliveRef.current) orgNotice = { ok: false, text: `AI 分类失败：${errText(err)}` };
				} finally {
					if (aliveRef.current) setBusy("");
				}
				await loadDir(dir);
				await refreshTree();
				if (aliveRef.current && orgNotice) setNotice(orgNotice);
			};
			const deletePath = async (item, isFolder) => {
				const label = isFolder ? "文件夹" : "文件";
				if (typeof window !== "undefined" && typeof window.confirm === "function" && !window.confirm(`确定删除${label}「${item.path}」吗？${isFolder ? "里面的文件也会一起删除，" : ""}对应的知识库索引会同步移除。`)) return;
				setBusy("del:" + item.path);
				let delNotice = null;
				try {
					const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.delete, withApp({ path: item.path }), 3e4);
					if (!aliveRef.current) return;
					delNotice = { ok: true, text: `已删除${res.deleted === "folder" ? "文件夹" : "文件"}：${res.path}${res.docsRemoved ? `（同时移除 ${res.docsRemoved} 篇索引）` : ""}` };
				} catch (err) {
					if (aliveRef.current) delNotice = { ok: false, text: `删除失败：${errText(err)}` };
				} finally {
					if (aliveRef.current) setBusy("");
				}
				await loadDir(dir);
				await refreshTree();
				if (aliveRef.current && delNotice) setNotice(delNotice);
			};
			const createFolder = async () => {
				const name = newName.trim();
				if (!name) { setNotice({ ok: false, text: "请输入文件夹名称" }); return; }
				setBusy("mkdir");
				let mkNotice = null;
				try {
					const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.mkdir, withApp({ dir, name }), 2e4);
					if (!aliveRef.current) return;
					mkNotice = { ok: true, text: `已新建文件夹：${res.path}` };
					setNewName(""); setNewOpen(false);
				} catch (err) {
					if (aliveRef.current) mkNotice = { ok: false, text: `新建文件夹失败：${errText(err)}` };
				} finally {
					if (aliveRef.current) setBusy("");
				}
				await loadDir(dir);
				await refreshTree();
				if (aliveRef.current && mkNotice) setNotice(mkNotice);
			};

			// ── 网盘 ──
			const allProviders = drivesInfo?.providers ?? [
				{ id: "webdav", label: "WebDAV（坚果云 / Nextcloud / AList 等）", targetLabel: "WebDAV 地址", targetPlaceholder: "https://dav.jianguoyun.com/dav/" },
				{ id: "local", label: "本机/同步盘目录（百度网盘 / OneDrive 同步文件夹等）", targetLabel: "本地文件夹绝对路径", targetPlaceholder: "如 /home/user/网盘" },
				{ id: "rclone", label: "rclone 远程（OneDrive / Google Drive / Dropbox 等）", targetLabel: "rclone 远程路径", targetPlaceholder: "如 gdrive: 或 onedrive:资料" },
				{ id: "cmcloud", label: "中国移动云盘（官方 Skill · 不限速）", targetLabel: "", targetPlaceholder: "" },
				{ id: "quark", label: "夸克网盘（官方 Skill 授权 · 可浏览下载）", targetLabel: "", targetPlaceholder: "" }
			];
			// v0.50.0：取消夸克网盘独立栏目，所有网盘类型统一在存储区的网盘面板里管理
			const providers = allProviders;
			const visibleDrives = drivesInfo?.drives ?? [];
			const curProvider = providers.find((p) => p.id === driveForm.provider) ?? providers[0];
			const saveDrive = async () => {
				if (driveForm.provider !== "cmcloud" && driveForm.provider !== "quark" && !driveForm.target.trim()) { setDriveNotice({ ok: false, text: `请填写${curProvider.targetLabel}` }); return; }
				setDriveBusy("save");
				try {
					const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.drivesSave, withApp({ ...driveForm }), 2e4);
					if (!aliveRef.current) return;
					setDriveNotice({ ok: true, text: `已保存网盘：${res.drive?.name || driveForm.name || curProvider.label}` });
					setDriveForm({ provider: driveForm.provider, name: "", target: "", username: "", password: "" });
					setShowDriveForm(false);
					await loadDrives();
				} catch (err) {
					if (aliveRef.current) setDriveNotice({ ok: false, text: `保存网盘失败：${errText(err)}` });
				} finally { if (aliveRef.current) setDriveBusy(""); }
			};
			const removeDrive = async (drive) => {
				if (typeof window !== "undefined" && typeof window.confirm === "function" && !window.confirm(`确定删除网盘配置「${drive.name}」吗？只删除接入配置，不会删除网盘里的文件。`)) return;
				setDriveBusy("remove:" + drive.id);
				try {
					await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.drivesRemove, withApp({ id: drive.id }), 2e4);
					if (!aliveRef.current) return;
					setDriveNotice({ ok: true, text: `已删除网盘配置：${drive.name}` });
					if (browse?.driveId === drive.id) setBrowse(null);
					await loadDrives();
				} catch (err) {
					if (aliveRef.current) setDriveNotice({ ok: false, text: `删除网盘配置失败：${errText(err)}` });
				} finally { if (aliveRef.current) setDriveBusy(""); }
			};
			const testDrive = async (drive) => {
				setDriveBusy("test:" + drive.id);
				setDriveNotice({ ok: true, text: `正在测试连接「${drive.name}」…` });
				try {
					const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.drivesTest, withApp({ id: drive.id }), 6e4);
					if (!aliveRef.current) return;
					setDriveNotice({ ok: true, text: `「${drive.name}」${res.detail || "连接成功"}` });
				} catch (err) {
					if (aliveRef.current) setDriveNotice({ ok: false, text: `「${drive.name}」连接失败：${errText(err)}` });
				} finally { if (aliveRef.current) setDriveBusy(""); }
			};
			const browseDrive = async (driveId, path) => {
				setDriveBusy("browse:" + driveId);
				try {
					const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.drivesBrowse, withApp({ id: driveId, path: path || "" }), 9e4);
					if (!aliveRef.current) return;
					setBrowse({ driveId, ...res });
					setDriveNotice(null);
				} catch (err) {
					if (aliveRef.current) setDriveNotice({ ok: false, text: `浏览网盘失败：${errText(err)}` });
				} finally { if (aliveRef.current) setDriveBusy(""); }
			};
			const cmcloudAuthAction = async (action) => {
				setDriveBusy("cmauth:" + action);
				setDriveNotice(null);
				try {
					const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.drivesCmcloudAuth, withApp({ action }), 13e4);
					if (!aliveRef.current) return;
					setCmcloudAuth(res);
					if (res.authorized) setDriveNotice({ ok: true, text: "中国移动云盘已授权：保存网盘后即可浏览个人云并导入文件" });
					else setDriveNotice({ ok: true, text: action === "status" ? "尚未完成授权：请先扫描二维码或在手机移动云盘里确认，然后再点「我已完成授权」" : (res.message || "请用移动云盘 App 扫码或打开授权链接完成授权") });
				} catch (err) {
					if (aliveRef.current) setDriveNotice({ ok: false, text: `中国移动云盘授权失败：${errText(err)}` });
				} finally { if (aliveRef.current) setDriveBusy(""); }
			};
			const cmcloudAuthBox = () => {
				const info = cmcloudAuth;
				const busyAuth = driveBusy.startsWith("cmauth:");
				return (0, react.createElement)("div", { className: "imqb-kb-form", style: { marginTop: "8px" } },
					(0, react.createElement)("div", { className: "imqb-kb-form-row", style: { display: "block" } },
						(0, react.createElement)("div", { className: "imqb-kb-sub" }, "中国移动云盘使用官方 Skill 授权：点「获取授权链接 / 二维码」，用移动云盘 App 扫码或打开授权链接完成登录；授权成功后回到这里点「我已完成授权」，再保存网盘即可浏览个人云并导入文件。授权凭据只保存在本机当前机器人的隔离目录。"),
						(0, react.createElement)("div", { className: "imqb-kb-btn-row", style: { marginTop: "8px" } },
							(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", disabled: driveBusy !== "", onClick: () => void cmcloudAuthAction("login") }, driveBusy === "cmauth:login" ? "获取中…" : "获取授权链接 / 二维码"),
							(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: driveBusy !== "", onClick: () => void cmcloudAuthAction("status") }, driveBusy === "cmauth:status" ? "检查中…" : "我已完成授权"))),
					info?.authorized ? (0, react.createElement)("div", { className: "imqb-kb-notice", role: "status" }, `✅ 中国移动云盘已授权${info.agentName ? `（${info.agentName}）` : ""}`) : null,
					info && !info.authorized ? (0, react.createElement)("div", { style: { display: "flex", gap: "16px", alignItems: "flex-start", flexWrap: "wrap", marginTop: "8px" } },
						info.qrImageDataUri ? (0, react.createElement)("img", { src: info.qrImageDataUri, alt: "中国移动云盘授权二维码", width: 188, height: 188, style: { width: "188px", height: "188px", borderRadius: "12px", border: "1px solid var(--dsw-alias-border-primary, #e5e7eb)", background: "#fff", padding: "6px", flex: "0 0 auto" } }) : null,
						(0, react.createElement)("div", { style: { flex: "1 1 260px", minWidth: "260px" } },
							(0, react.createElement)("div", { className: "imqb-kb-sub" }, "请用移动云盘 App 扫描左侧二维码，或点击 / 复制下方授权链接在手机浏览器中打开并确认授权："),
							info.authPageUrl ? (0, react.createElement)("a", { href: info.authPageUrl, target: "_blank", rel: "noreferrer noopener", style: { display: "block", marginTop: "6px", wordBreak: "break-all", color: "var(--dsw-alias-label-link, #2563eb)" } }, "点击打开移动云盘授权页面") : null,
							info.authPageUrl ? (0, react.createElement)("input", { type: "text", readOnly: true, className: "imqb-kb-input", style: { marginTop: "6px" }, value: info.authPageUrl, onFocus: (e) => e.target.select() }) : null)) : null);
			};
			const quarkAuthAction = async (action) => {
				setDriveBusy("qkauth:" + action);
				setDriveNotice(null);
				try {
					const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.drivesQuarkAuth, withApp({ action, code: action === "token" ? quarkCode.trim() : "" }), 13e4);
					if (!aliveRef.current) return;
					setQuarkAuth(res);
					if (res.authorized) {
						setQuarkCode("");
						setDriveNotice({ ok: true, text: "夸克网盘已授权：保存网盘后即可浏览并下载导入文件" });
					} else setDriveNotice({ ok: true, text: action === "status" ? "尚未完成授权：请先用夸克 App 扫码或打开授权链接完成授权，再点「检查授权状态」或粘贴授权码" : (res.message || "请用夸克 App 扫码或打开官方授权链接完成授权") });
				} catch (err) {
					if (aliveRef.current) setDriveNotice({ ok: false, text: `夸克网盘授权失败：${errText(err)}` });
				} finally { if (aliveRef.current) setDriveBusy(""); }
			};
			const quarkAuthBox = () => {
				const info = quarkAuth;
				return (0, react.createElement)("div", { className: "imqb-kb-form", style: { marginTop: "8px" } },
					(0, react.createElement)("div", { className: "imqb-kb-form-row", style: { display: "block" } },
						(0, react.createElement)("ol", { className: "imqb-kb-quark-steps" },
						(0, react.createElement)("li", null, (0, react.createElement)("span", { className: "imqb-step-no" }, "1"), "点击「获取授权链接 / 二维码」"),
						(0, react.createElement)("li", null, (0, react.createElement)("span", { className: "imqb-step-no" }, "2"), "用夸克 App 扫码，或打开官方授权链接完成授权"),
						(0, react.createElement)("li", null, (0, react.createElement)("span", { className: "imqb-step-no" }, "3"), "粘贴页面给出的授权码并提交，再点「我已完成授权」，随后保存接入")),
					(0, react.createElement)("div", { className: "imqb-cfg-hint", style: { marginTop: "6px" } }, "授权走夸克官方 OAuth；凭据只保存在本机当前机器人的隔离目录。"),
						(0, react.createElement)("div", { className: "imqb-kb-btn-row", style: { marginTop: "8px" } },
							(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", disabled: driveBusy !== "", onClick: () => void quarkAuthAction("start") }, driveBusy === "qkauth:start" ? "获取中…" : "获取授权链接 / 二维码"),
							(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: driveBusy !== "", onClick: () => void quarkAuthAction("status") }, driveBusy === "qkauth:status" ? "检查中…" : "我已完成授权")),
						(0, react.createElement)("div", { className: "imqb-kb-btn-row", style: { marginTop: "8px", gap: "6px", flexWrap: "wrap" } },
							(0, react.createElement)("input", { type: "text", className: "imqb-kb-input", style: { flex: "1 1 220px", minWidth: "180px" }, placeholder: "粘贴夸克官方授权码（授权完成后页面给出）", value: quarkCode, onChange: (e) => setQuarkCode(e.target.value) }),
							(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: driveBusy !== "" || !quarkCode.trim(), onClick: () => void quarkAuthAction("token") }, driveBusy === "qkauth:token" ? "提交中…" : "提交授权码"))),
					info?.authorized ? (0, react.createElement)("div", { className: "imqb-kb-notice", role: "status" }, `✅ 夸克网盘已授权${info.accountName ? `（${info.accountName}）` : ""}`) : null,
					info && !info.authorized ? (0, react.createElement)("div", { style: { display: "flex", gap: "16px", alignItems: "flex-start", flexWrap: "wrap", marginTop: "8px" } },
						info.qrImageDataUri ? (0, react.createElement)("img", { src: info.qrImageDataUri, alt: "夸克网盘官方授权二维码", width: 188, height: 188, style: { width: "188px", height: "188px", borderRadius: "12px", border: "1px solid var(--dsw-alias-border-primary, #e5e7eb)", background: "#fff", padding: "6px", flex: "0 0 auto" } }) : null,
						(0, react.createElement)("div", { style: { flex: "1 1 260px", minWidth: "260px" } },
							(0, react.createElement)("div", { className: "imqb-kb-sub" }, "请用夸克 App 扫描左侧二维码，或点击 / 复制下方官方授权链接打开并完成授权（如提示授权码，请复制后粘贴到上方输入框）："),
							info.authPageUrl ? (0, react.createElement)("a", { href: info.authPageUrl, target: "_blank", rel: "noreferrer noopener", style: { display: "block", marginTop: "6px", wordBreak: "break-all", color: "var(--dsw-alias-label-link, #2563eb)" } }, "点击打开夸克网盘官方授权页面") : null,
							info.authPageUrl ? (0, react.createElement)("input", { type: "text", readOnly: true, className: "imqb-kb-input", style: { marginTop: "6px" }, value: info.authPageUrl, onFocus: (e) => e.target.select() }) : null)) : null);
			};
			const importFromDrive = async (remotePath, isDir) => {
				if (!browse?.driveId) return;
				setDriveBusy("import");
				const entryLabel = (browse.entries ?? []).find((e) => e.path === remotePath)?.name || remotePath || "根目录";
				const targetDir = driveOnly ? importDir : dir;
				setDriveNotice({ ok: true, text: `正在从网盘导入${isDir ? "文件夹" : "文件"}「${entryLabel}」到${targetDir ? `知识库文件夹「${targetDir}」` : "知识库根目录"}…${prefs.autoParse ? "导入后自动解析" : ""}${prefs.autoParse && prefs.autoOrganize ? "并由 AI 自动分类" : ""}` });
				try {
					const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.drivesImport, withApp({ id: browse.driveId, path: remotePath || "", isDir: isDir === true, dir: targetDir }), 3e5);
					if (!aliveRef.current) return;
					const bits = [`网盘导入完成：成功 ${res.count ?? 0} 个`];
					if (res.failed?.length) bits.push(`失败 ${res.failed.length} 个（${res.failed.slice(0, 2).map((f) => `${f.path}：${f.error}`).join("；")}${res.failed.length > 2 ? "…" : ""}）`);
					if (res.skipped?.length) bits.push(`跳过 ${res.skipped.length} 个`);
					setDriveNotice({ ok: !res.failed?.length, text: bits.join("；") });
				} catch (err) {
					if (aliveRef.current) setDriveNotice({ ok: false, text: `网盘导入失败：${errText(err)}` });
				} finally { if (aliveRef.current) setDriveBusy(""); }
				if (!driveOnly) await loadDir(dir);
			};

			const searchDriveUI = async () => {
				if (!browse?.driveId) { setDriveNotice({ ok: false, text: "请先点击某个网盘的「浏览 / 导入」，再在网盘里搜索文件。" }); return; }
				const q = driveQuery.trim();
				if (!q) { setDriveNotice({ ok: false, text: "请输入要搜索的文件名或关键词。" }); return; }
				setDriveBusy("search");
				try {
					const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.drivesSearch, withApp({ id: browse.driveId, query: q, path: browse.path || "", limit: 50 }), 6e4);
					if (!aliveRef.current) return;
					setDriveResults(res);
					setDriveNotice({ ok: true, text: `搜索「${q}」：找到 ${(res.entries ?? []).length} 项${res.truncated ? "（结果较多已截断）" : ""}` });
				} catch (err) { if (aliveRef.current) setDriveNotice({ ok: false, text: `网盘搜索失败：${errText(err)}` }); }
				finally { if (aliveRef.current) setDriveBusy(""); }
			};
			const sendFromDrive = async (entry) => {
				if (!browse?.driveId || entry.isDir) return;
				setDriveBusy("send:" + entry.path);
				try {
					const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.drivesSend, withApp({ id: browse.driveId, path: entry.path }), 13e4);
					if (!aliveRef.current) return;
					setDriveNotice({ ok: true, text: `已将「${entry.name || entry.path}」发送到 QQ${res.targetLabel ? `（${res.targetLabel}）` : ""}${res.note ? `。${res.note}` : "。"}` });
				} catch (err) { if (aliveRef.current) setDriveNotice({ ok: false, text: `发送到 QQ 失败：${errText(err)}` }); }
				finally { if (aliveRef.current) setDriveBusy(""); }
			};
			const downloadFromDrive = async (entry) => {
				if (!browse?.driveId || entry.isDir) return;
				setDriveBusy("download:" + entry.path);
				try {
					const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.drivesDownload, withApp({ id: browse.driveId, path: entry.path, filename: entry.name }), 3e5);
					if (!aliveRef.current) return;
					setDriveNotice({ ok: true, text: `已下载「${res.filename || entry.name}」到本地：${res.path}${res.bytes ? `（${fmtBytes(res.bytes)}）` : ""}` });
				} catch (err) { if (aliveRef.current) setDriveNotice({ ok: false, text: `下载到本地失败：${errText(err)}` }); }
				finally { if (aliveRef.current) setDriveBusy(""); }
			};
			const uploadToDriveFile = async (file) => {
				if (!file || !browse?.driveId) return;
				if (file.size > 30 * 1024 * 1024) { setDriveNotice({ ok: false, text: "上传到网盘点文件不能超过 30MB（设置页直传限制）。" }); return; }
				setDriveBusy("driveupload");
				try {
					const dataBase64 = await readBase64(file);
					const res = await rpcCall(KNOWLEDGE_RPC_ENDPOINT, KNOWLEDGE_METHODS.drivesUpload, withApp({ id: browse.driveId, dir: browse.path || "", filename: file.name, dataBase64 }), 12e4);
					if (!aliveRef.current) return;
					await browseDrive(browse.driveId, browse.path || "");
					if (!aliveRef.current) return;
					setDriveNotice({ ok: true, text: `已上传「${file.name}」到网盘当前目录${res.path ? `（${res.path}）` : ""}。` });
				} catch (err) { if (aliveRef.current) setDriveNotice({ ok: false, text: `上传到网盘失败：${errText(err)}` }); }
				finally { if (aliveRef.current) setDriveBusy(""); }
			};
			const crumbs = dir ? dir.split("/").filter(Boolean) : [];
			const loadingFile = (file) => busy === "parse:" + file.path || busy === "parseorg:" + file.path || busy === "org:" + file.path;
			const statusNode = (file) => {
				if (file.parsed) return (0, react.createElement)("span", { className: "imqb-kb-status is-ok", title: file.parsedAt ? `解析于 ${fmtTime(file.parsedAt)}` : "" }, `已解析 ${file.chunks ?? 0} 段`);
				if (file.status === "error") return (0, react.createElement)("span", { className: "imqb-kb-status is-err", title: file.error || "" }, `解析失败${file.error ? "：" + String(file.error).slice(0, 40) : ""}`);
				if (file.status === "pending") return (0, react.createElement)("span", { className: "imqb-kb-status is-wait" }, "待解析");
				return (0, react.createElement)("span", { className: "imqb-kb-status is-wait" }, "未解析");
			};
			const rowName = (name, sub, tags, title) => (0, react.createElement)("div", { className: "imqb-kb-name", title: title || name },
				(0, react.createElement)("span", { className: "imqb-kb-name-main" }, name),
				sub ? (0, react.createElement)("span", { className: "imqb-kb-name-sub" }, sub) : null,
				Array.isArray(tags) && tags.length > 0 ? (0, react.createElement)("div", { className: "imqb-kb-tags" }, ...tags.slice(0, 8).map((t, i) => (0, react.createElement)("span", { className: "imqb-kb-tag", key: t + i }, t))) : null);

			const driveBox = // 网盘接入
				(0, react.createElement)("div", { className: "imqb-kb-drive" },
					(0, react.createElement)("div", { className: "imqb-kb-drive-head" },
						(0, react.createElement)("div", null,
							(0, react.createElement)("div", { className: "imqb-kb-drive-title" }, driveOnly ? "我的网盘与导入" : "网盘接入（把网盘资料导入 AI 知识库）"),
							(0, react.createElement)("div", { className: "imqb-kb-sub" }, `支持 WebDAV / 本机同步目录 / rclone 远程（OneDrive、Google Drive、Dropbox 等，以本机 rclone 后端为准）/ 中国移动云盘 / 夸克网盘（均使用官方 Skill 授权）。可浏览网盘、下载文件到本地、发送到 QQ 或导入 AI 知识库；单次最多导入 ${drivesInfo?.maxFiles ?? 30} 个文件、单文件 ${drivesInfo?.maxFileMB ?? 50}MB；导入后按「AI 知识库文件管理」里的自动解析 / AI 分类勾选项处理。${drivesInfo?.rclone?.available === false ? `（当前未检测到 rclone：${drivesInfo?.rclone?.hint || "请先安装并配置 rclone"}）` : ""}`)),
						(0, react.createElement)("div", { className: "imqb-kb-btn-row" },
							(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", onClick: () => setShowDriveForm((v) => !v) }, showDriveForm ? "收起添加" : "添加网盘"),
							(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", onClick: () => loadDrives(), disabled: driveBusy !== "" }, "刷新网盘"))),
					driveNotice ? (0, react.createElement)("p", { className: "imqb-kb-notice" + (driveNotice.ok ? "" : " is-err"), role: driveNotice.ok ? "status" : "alert" }, driveNotice.text) : null,
					showDriveForm ? (0, react.createElement)("div", { className: "imqb-kb-form" },
						(0, react.createElement)("div", { className: "imqb-kb-form-row" },
							(0, react.createElement)("label", null, "网盘类型"),
							(0, react.createElement)("select", { className: "imqb-kb-select", value: driveForm.provider, onChange: (e) => setDriveForm((f) => ({ ...f, provider: e.target.value, target: "" })) }, ...providers.map((p) => (0, react.createElement)("option", { key: p.id, value: p.id }, p.label)))),
						(0, react.createElement)("div", { className: "imqb-kb-form-row" },
							(0, react.createElement)("label", null, "名称（可选）"),
							(0, react.createElement)("input", { type: "text", className: "imqb-kb-input", placeholder: "如：我的坚果云", value: driveForm.name, onChange: (e) => setDriveForm((f) => ({ ...f, name: e.target.value })) })),
						driveForm.provider !== "cmcloud" && driveForm.provider !== "quark" ? (0, react.createElement)("div", { className: "imqb-kb-form-row" },
							(0, react.createElement)("label", null, curProvider.targetLabel),
							(0, react.createElement)("input", { type: "text", className: "imqb-kb-input", placeholder: curProvider.targetPlaceholder, value: driveForm.target, onChange: (e) => setDriveForm((f) => ({ ...f, target: e.target.value })) })) : null,
						driveForm.provider === "cmcloud" ? cmcloudAuthBox() : null,
						driveForm.provider === "quark" ? quarkAuthBox() : null,
						driveForm.provider === "webdav" ? (0, react.createElement)("div", { className: "imqb-kb-form-row" },
							(0, react.createElement)("label", null, "账号（可选）"),
							(0, react.createElement)("input", { type: "text", className: "imqb-kb-input", placeholder: "WebDAV 用户名", value: driveForm.username, onChange: (e) => setDriveForm((f) => ({ ...f, username: e.target.value })) })) : null,
						driveForm.provider === "webdav" ? (0, react.createElement)("div", { className: "imqb-kb-form-row" },
							(0, react.createElement)("label", null, "密码 / 应用密码"),
							(0, react.createElement)("input", { type: "password", className: "imqb-kb-input", placeholder: "仅保存在本机，不会回传到页面", value: driveForm.password, onChange: (e) => setDriveForm((f) => ({ ...f, password: e.target.value })) })) : null,
						(0, react.createElement)("div", { className: "imqb-kb-form-row" },
							(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", onClick: () => void saveDrive(), disabled: driveBusy !== "" }, driveBusy === "save" ? "保存中…" : "保存网盘"),
							(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", onClick: () => setShowDriveForm(false) }, "取消"),
							(0, react.createElement)("span", { className: "imqb-kb-sub" }, "提示：百度网盘可用本机同步目录接入；OneDrive / Google Drive / Dropbox 推荐用 rclone 远程；中国移动云盘 / 夸克网盘选对应网盘后先完成官方授权再保存。"))) : null,
					!showDriveForm && cmcloudPanel ? cmcloudAuthBox() : null,
					!showDriveForm && quarkPanel ? quarkAuthBox() : null,
					...(visibleDrives.length === 0
						? [(0, react.createElement)("div", { className: "imqb-kb-sub" }, "还没有接入网盘。点「添加网盘」配置 WebDAV、本机同步目录、rclone 远程、中国移动云盘或夸克网盘（官方授权后再保存即可浏览、下载与导入）。")]
						: visibleDrives.map((d) => (0, react.createElement)("div", { className: "imqb-kb-drive-item", key: d.id },
							(0, react.createElement)("div", { className: "imqb-kb-drive-meta" },
								(0, react.createElement)("strong", null, `${d.name}（${(allProviders.find((p) => p.id === d.provider)?.label || d.provider).split("（")[0]}）`),
								(0, react.createElement)("span", { className: "imqb-kb-sub" }, (d.provider === "cmcloud" ? d.target + (cmcloudAuth?.authorized ? " · 已授权" : " · 需扫码授权") : d.provider === "quark" ? ((d.target || "夸克网盘") + (quarkAuth?.authorized ? " · 已授权" : " · 需官方授权")) : d.target + (d.username ? ` · 账号 ${d.username}` : "") + (d.passwordSet ? " · 已保存密码" : "")))),
							(0, react.createElement)("div", { className: "imqb-kb-actions" },
								d.provider === "cmcloud" ? (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: driveBusy !== "", onClick: () => setCmcloudPanel((v) => !v) }, cmcloudPanel ? "收起授权" : "授权 / 二维码") : null,
								d.provider === "quark" ? (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: driveBusy !== "", onClick: () => setQuarkPanel((v) => !v) }, quarkPanel ? "收起授权" : "授权 / 二维码") : null,
								(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: driveBusy !== "", onClick: () => void testDrive(d) }, driveBusy === "test:" + d.id ? "测试中…" : "测试"),
								(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", disabled: driveBusy !== "", onClick: () => void browseDrive(d.id, "") }, browse?.driveId === d.id ? "浏览中" : "浏览 / 导入"),
								(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: driveBusy !== "", onClick: () => void removeDrive(d) }, "删除"))))),
					// 网盘浏览区
					browse ? (0, react.createElement)("div", { className: "imqb-kb-list", role: "table", "aria-label": "网盘文件列表" },
						(0, react.createElement)("div", { className: "imqb-kb-row is-head" },
							(0, react.createElement)("span", { style: { gridColumn: "1 / -1", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" } },
								(0, react.createElement)("strong", { style: { color: "var(--dsw-alias-label-primary)" } }, `☁ ${(drivesInfo?.drives ?? []).find((d) => d.id === browse.driveId)?.name || "网盘"} / ${browse.displayPath || browse.path || "根目录"}`),
								browse.parent !== null && browse.parent !== undefined ? (0, react.createElement)("button", { type: "button", className: "imqb-kb-crumb", onClick: () => void browseDrive(browse.driveId, browse.parent || "") }, "↑ 上一级") : null,
								(0, react.createElement)("button", { type: "button", className: "imqb-kb-crumb", onClick: () => void browseDrive(browse.driveId, browse.path || "") }, "刷新"),
								(0, react.createElement)("input", { type: "text", className: "imqb-kb-input", style: { width: "200px", padding: "3px 8px" }, placeholder: "搜索当前网盘文件 / 关键词", value: driveQuery, onChange: (e) => setDriveQuery(e.target.value), onKeyDown: (e) => { if (e.key === "Enter") { e.preventDefault(); void searchDriveUI(); } }, "aria-label": "搜索网盘文件" }),
								(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", onClick: () => void searchDriveUI(), disabled: driveBusy !== "" || !driveQuery.trim() }, driveBusy === "search" ? "搜索中…" : "搜索"),
								(0, react.createElement)("input", { ref: driveUploadRef, type: "file", style: { display: "none" }, onChange: (event) => { const f = event.target.files?.[0]; event.target.value = ""; void uploadToDriveFile(f); } }),
								(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", onClick: () => driveUploadRef.current?.click(), disabled: driveBusy !== "" }, driveBusy === "driveupload" ? "上传中…" : "上传文件到此目录"),
								(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", onClick: () => void importFromDrive(browse.path || "", true), disabled: driveBusy !== "" }, driveBusy === "import" ? "导入中…" : "导入当前文件夹")),
							(0, react.createElement)("span", { className: "imqb-kb-col-opt" }, "名称"),
							(0, react.createElement)("span", { className: "imqb-kb-col-opt" }, "类型 / 大小"),
							(0, react.createElement)("span", { style: { gridColumn: "1 / -1", color: "var(--dsw-alias-label-tertiary)" } }, "点击文件夹进入；点击「下载到本地」保存到本机（知识库目录的 drive-downloads 文件夹）；点击「导入」把文件导入所选知识库文件夹。")),
						driveResults ? (0, react.createElement)("div", { style: { border: "1px solid rgba(127,127,127,0.18)", borderRadius: "8px", padding: "6px 8px", margin: "4px 0 8px" } },
							(0, react.createElement)("div", { style: { display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" } },
								(0, react.createElement)("strong", { style: { fontSize: "12px" } }, `🔎 搜索结果（${(driveResults.entries ?? []).length}）`),
								(0, react.createElement)("button", { type: "button", className: "imqb-kb-crumb", onClick: () => setDriveResults(null) }, "清除搜索结果")),
							(driveResults.entries ?? []).length === 0 ? (0, react.createElement)("div", { className: "imqb-kb-sub" }, "没有找到匹配的文件或文件夹。") : null,
							...((driveResults.entries ?? []).map((e) => (0, react.createElement)("div", { className: "imqb-kb-row", key: "sr:" + e.path, style: { gridTemplateColumns: "1fr auto" } },
								rowName((e.isDir ? "📁 " : "📄 ") + e.name, e.path + (e.isDir ? " · 文件夹" : ` · ${fmtBytes(e.size)}`), [], e.path),
								(0, react.createElement)("div", { className: "imqb-kb-actions" },
									e.isDir ? (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: driveBusy !== "", onClick: () => { setDriveResults(null); void browseDrive(browse.driveId, e.path); } }, "进入") : null,
									e.isDir ? null : (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: driveBusy !== "", onClick: () => void downloadFromDrive(e) }, driveBusy === "download:" + e.path ? "下载中…" : "下载到本地"),
									e.isDir ? null : (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: driveBusy !== "", onClick: () => void sendFromDrive(e) }, driveBusy === "send:" + e.path ? "发送中…" : "发到 QQ"),
									(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", disabled: driveBusy !== "", onClick: () => void importFromDrive(e.path, e.isDir) }, e.isDir ? "导入文件夹" : "导入")))))) : null,
						(browse.entries ?? []).length === 0 && !driveResults ? (0, react.createElement)("div", { className: "imqb-kb-row" }, (0, react.createElement)("span", { style: { color: "var(--dsw-alias-label-tertiary)" } }, "这个网盘目录是空的。")) : null,
						...((browse.entries ?? []).map((e) => (0, react.createElement)("div", { className: "imqb-kb-row" + (e.isDir ? " is-folder" : ""), key: "r:" + e.path },
							rowName((e.isDir ? "📁 " : "📄 ") + e.name, e.isDir ? "文件夹" : "", [], e.path),
							(0, react.createElement)("span", { className: "imqb-kb-col-opt" }, e.isDir ? "文件夹" : fmtBytes(e.size)),
							(0, react.createElement)("span", { className: "imqb-kb-col-opt", style: { gridColumn: "span 2" } }, e.isDir ? "" : (fmtTime(e.mtime) || "")),
							(0, react.createElement)("div", { className: "imqb-kb-actions" },
								e.isDir ? (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: driveBusy !== "", onClick: () => void browseDrive(browse.driveId, e.path) }, "进入") : null,
								e.isDir ? null : (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: driveBusy !== "", onClick: () => void downloadFromDrive(e) }, driveBusy === "download:" + e.path ? "下载中…" : "下载到本地"),
								e.isDir ? null : (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: driveBusy !== "", onClick: () => void sendFromDrive(e) }, driveBusy === "send:" + e.path ? "发送中…" : "发到 QQ"),
								(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", disabled: driveBusy !== "", onClick: () => void importFromDrive(e.path, e.isDir) }, e.isDir ? "导入文件夹" : "导入")))))) : null);
			const driveDestNode = (0, react.createElement)("div", { className: "imqb-kb-form", style: { marginBottom: "8px" } },
				(0, react.createElement)("div", { className: "imqb-kb-form-row" },
					(0, react.createElement)("label", null, "导入到知识库文件夹"),
					(0, react.createElement)("select", { className: "imqb-kb-select", "aria-label": "导入到知识库文件夹", value: importDir, onChange: (e) => setImportDir(e.target.value) },
						(0, react.createElement)("option", { value: "" }, "知识库根目录"),
						...importFolders.map((f) => (0, react.createElement)("option", { key: f.path || f.name, value: f.path || f.name }, "知识库 / " + f.name))),
					(0, react.createElement)("span", { className: "imqb-kb-sub" }, importDir ? `导入目标：知识库 / ${importDir}` : "导入目标：知识库根目录（可在「AI 知识库文件管理」里移动或 AI 分类）")));
			if (driveOnly) return (0, react.createElement)("div", { className: "imqb-kb" },
				(0, react.createElement)("div", { className: "imqb-kb-toolbar" },
					(0, react.createElement)("div", null,
						(0, react.createElement)("div", { className: "imqb-kb-title" }, "网盘接入"),
						(0, react.createElement)("div", { className: "imqb-kb-sub" }, `接入 WebDAV / 本机同步目录 / rclone 远程 / 中国移动云盘 / 夸克网盘，浏览网盘、下载到本地、发送到 QQ 或把文件/文件夹导入 AI 知识库（单次最多 ${drivesInfo?.maxFiles ?? 30} 个文件、单文件 ${drivesInfo?.maxFileMB ?? 50}MB）。`)),
					(0, react.createElement)("div", { className: "imqb-kb-btn-row" },
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", onClick: () => loadDrives(), disabled: driveBusy !== "" }, "刷新网盘"))),
				driveDestNode,
				driveBox);
			const fmH = react.createElement;
			const fmIcon = (paths, size = 14) => fmH("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" }, ...paths.map((d, i) => fmH("path", { key: i, d })));
			const folderSvg = (open) => fmIcon([open ? "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H3z" : "M3 6.5A2.5 2.5 0 0 1 5.5 4H9l2 2h7.5A2.5 2.5 0 0 1 21 8.5v9A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z", open ? "M3 10h18v7.5A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z" : "M3 10h18"], 15);
			const chevronSvg = () => fmIcon(["M9 6l6 6-6 6"], 11);
			const treeNodeRows = (parentPath, depth) => (treeData[parentPath] ?? []).map((folder) => {
				const open = expandedDirs.has(folder.path);
				const active = dir === folder.path;
				const nodeBusy = treeBusy[folder.path] === true;
				return fmH(react.Fragment, { key: folder.path },
					fmH("div", { className: "imqb-fm-node" + (active ? " is-active" : ""), role: "treeitem", "aria-expanded": folder.hasChildren ? open : undefined, "aria-selected": active, style: { paddingLeft: 8 + depth * 13 + "px" } },
						fmH("button", {
							type: "button", className: "imqb-fm-chev", "aria-label": open ? "收起文件夹" : "展开文件夹", "aria-expanded": open, disabled: !folder.hasChildren || nodeBusy,
							onClick: (event) => { event.stopPropagation(); void toggleFolder(folder.path); }
						}, folder.hasChildren ? chevronSvg() : fmH("span", { className: "imqb-fm-chev-dot" })),
						fmH("span", { className: "imqb-fm-folder-ic", "aria-hidden": "true" }, folderSvg(open)),
						fmH("button", {
							type: "button", className: "imqb-fm-node-label", title: folder.path,
							onClick: () => { void openFolder(folder.path); },
							onDoubleClick: () => { if (folder.hasChildren) void toggleFolder(folder.path); }
						}, folder.name)),
					open && nodeBusy ? fmH("div", { className: "imqb-fm-tree-state", style: { paddingLeft: 28 + depth * 13 + "px" } }, "加载中…") : null,
					open ? treeNodeRows(folder.path, depth + 1) : null);
			});
			const kindOptions = [
				["all", "全部类型"], ["folder", "仅文件夹"], ["doc", "文档"], ["sheet", "表格"], ["slide", "演示"], ["pdf", "PDF"], ["web", "网页"], ["data", "数据"], ["image", "图片"], ["other", "其他"], ["parsed", "已解析"], ["unparsed", "未解析"]
			];
			const visibleFolders = fmFiltered.folders;
			const visibleFiles = fmFiltered.files;
			const totalInDir = (listing?.folders?.length ?? 0) + (listing?.files?.length ?? 0);
			const filteredCount = visibleFolders.length + visibleFiles.length;
			const rootOpen = expandedDirs.has("");
			const quickDirs = [...new Set(recentDirs)].slice(0, 4);
			const dropAccept = (listing?.allowedExts ?? [".txt", ".md", ".csv", ".json", ".html", ".docx", ".pptx", ".xlsx", ".pdf"]).join(" / ");
			return fmH("div", { className: "imqb-kb imqb-fm" },
				// 顶部标题与主操作
				fmH("div", { className: "imqb-kb-toolbar imqb-fm-topbar" },
					fmH("div", { style: { minWidth: 0 } },
						fmH("div", { className: "imqb-kb-title" }, "📁 文件管理器"),
						fmH("div", { className: "imqb-kb-sub" }, loading ? "加载中…" : `当前文件夹 ${listing?.folders?.length ?? 0} 个文件夹 / ${listing?.files?.length ?? 0} 个文件（已解析 ${(listing?.files ?? []).filter((f) => f.parsed).length} 个）· 知识库共 ${listing?.docCount ?? 0} 篇文档`)),
					fmH("div", { className: "imqb-kb-btn-row" },
						fmH("input", {
							ref: inputRef, type: "file", multiple: true, style: { display: "none" },
							accept: (listing?.allowedExts ?? [".txt", ".md", ".csv", ".json", ".html", ".docx", ".pptx", ".xlsx", ".pdf"]).join(","),
							onChange: (event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; void uploadFiles(files); }
						}),
						fmH(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "primary", onClick: () => inputRef.current?.click(), disabled: busy !== "" || loading }, busy === "upload" ? "上传中…" : "上传文件"),
						fmH(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", onClick: () => setNewOpen((v) => !v), disabled: busy !== "" || loading }, "新建文件夹"),
						fmH(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", onClick: () => { void loadDir(dir); void refreshTree(); }, disabled: busy !== "" || loading }, "刷新"))),
				// 自动解析 / AI 分类偏好
				fmH("div", { className: "imqb-kb-prefs" },
					fmH("label", { className: "imqb-kb-check", title: "上传/网盘导入文件后，自动提取文字并写入知识库索引" },
						fmH("input", { type: "checkbox", checked: prefs.autoParse !== false, onChange: (e) => setPref("autoParse", e.target.checked), disabled: loading }),
						"文件自动解析（上传/导入后自动提取正文并入库）"),
					fmH("label", { className: "imqb-kb-check", title: "解析完成后由 AI 判断分类，在本地知识库文件夹新建分类目录并移动文件" },
						fmH("input", { type: "checkbox", checked: prefs.autoOrganize !== false, onChange: (e) => setPref("autoOrganize", e.target.checked), disabled: loading }),
						"解析后由 AI 自动分类管理（在本地文件夹新建分类并移动）")),
				newOpen ? fmH("div", { className: "imqb-kb-btn-row imqb-fm-newrow" },
					fmH("input", { type: "text", className: "imqb-kb-input", placeholder: "在当前文件夹新建子文件夹名称（如：合同 / 物理）", value: newName, onChange: (e) => setNewName(e.target.value), onKeyDown: (e) => { if (e.key === "Enter") void createFolder(); }, "aria-label": "新建文件夹名称" }),
					fmH(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "primary", onClick: () => void createFolder(), disabled: busy === "mkdir" || !newName.trim() }, busy === "mkdir" ? "创建中…" : "创建"),
					fmH(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", onClick: () => { setNewOpen(false); setNewName(""); } }, "取消")) : null,
				notice ? fmH("p", { className: "imqb-kb-notice" + (notice.ok ? "" : " is-err"), role: notice.ok ? "status" : "alert" }, notice.text) : null,
				// Windows 风格双栏文件树
				fmH("div", { className: "imqb-fm-shell" },
					fmH("aside", { className: "imqb-fm-side", "aria-label": "知识库文件夹树" },
						fmH("div", { className: "imqb-fm-side-head" },
							fmH("span", { className: "imqb-fm-side-title" }, "文件夹"),
							fmH("button", { type: "button", className: "imqb-fm-side-btn", title: "收起全部子文件夹", onClick: () => { const next = new Set([""]); expandedRef.current = next; setExpandedDirs(next); } }, "折叠")),
						quickDirs.length > 0 ? fmH("div", { className: "imqb-fm-quick" },
							fmH("span", { className: "imqb-fm-quick-title" }, "快速访问"),
							...quickDirs.map((p) => fmH("button", { type: "button", key: "q:" + p, className: "imqb-fm-quick-btn" + (dir === p ? " is-active" : ""), title: p || "知识库根目录", onClick: () => { void openFolder(p); } }, p ? p.split("/").pop() : "根目录"))) : null,
						fmH("div", { className: "imqb-fm-tree", role: "tree", "aria-label": "知识库文件夹" },
							fmH("div", { className: "imqb-fm-node imqb-fm-root" + (dir === "" ? " is-active" : ""), role: "treeitem", "aria-expanded": rootOpen, "aria-selected": dir === "" },
								fmH("button", { type: "button", className: "imqb-fm-chev", "aria-label": rootOpen ? "收起根目录" : "展开根目录", "aria-expanded": rootOpen, disabled: treeBusy[""] === true, onClick: () => { void toggleFolder(""); } }, chevronSvg()),
								fmH("span", { className: "imqb-fm-folder-ic", "aria-hidden": "true" }, folderSvg(rootOpen)),
								fmH("button", { type: "button", className: "imqb-fm-node-label", title: "知识库根目录", onClick: () => { void openFolder(""); } }, "知识库根目录")),
							rootOpen && treeBusy[""] === true && !treeData[""] ? fmH("div", { className: "imqb-fm-tree-state" }, "加载中…") : null,
							rootOpen ? treeNodeRows("", 1) : null,
							rootOpen && treeBusy[""] !== true && Array.isArray(treeData[""]) && treeData[""].length === 0 ? fmH("div", { className: "imqb-fm-tree-state" }, "暂无子文件夹") : null)),
					fmH("section", { className: "imqb-fm-main" },
						fmH("div", { className: "imqb-fm-pathbar" },
							fmH("span", { className: "imqb-fm-path-label" }, "当前位置"),
							fmH("button", { type: "button", className: "imqb-kb-crumb", onClick: () => { void openFolder(""); } }, "知识库"),
							...crumbs.map((c, i) => {
								const p = crumbs.slice(0, i + 1).join("/");
								return fmH(react.Fragment, { key: "crumb:" + p }, fmH("span", { className: "imqb-kb-sep" }, "›"), fmH("button", { type: "button", className: "imqb-kb-crumb", onClick: () => { void openFolder(p); } }, c));
							}),
							listing?.parent !== null && listing?.parent !== undefined ? fmH("button", { type: "button", className: "imqb-kb-crumb imqb-fm-up", onClick: () => { void openFolder(listing.parent || ""); } }, "↑ 上一级") : null,
							fmH("span", { className: "imqb-fm-abs", title: listing?.absPath || "" }, listing?.absPath || "读取中…")),
						fmH("div", { className: "imqb-fm-filterbar" },
							fmH("input", { type: "search", className: "imqb-kb-input imqb-fm-search", placeholder: "筛选当前文件夹（名称 / 标题 / 标签 / 分类）", value: fmQuery, onChange: (e) => setFmQuery(e.target.value), "aria-label": "筛选知识库文件" }),
							fmH("select", { className: "imqb-kb-select imqb-fm-select", value: fmKind, onChange: (e) => setFmKind(e.target.value), "aria-label": "按类型筛选" }, ...kindOptions.map(([v, label]) => fmH("option", { key: v, value: v }, label))),
							fmH("span", { className: "imqb-kb-sub" }, `显示 ${filteredCount} 项`)),
						fmH("div", {
							className: "imqb-fm-drop", "data-over": dragOver ? "true" : "false",
							onDragOver: (event) => { event.preventDefault(); if (!dragOver) setDragOver(true); },
							onDragLeave: () => setDragOver(false),
							onDrop: (event) => { event.preventDefault(); setDragOver(false); if (busy === "") void uploadFiles(event.dataTransfer?.files); }
						}, `拖拽文件到此处上传到「${dir || "根目录"}」· 支持 ${dropAccept}（单文件 ≤ ${listing?.maxUploadMB ?? 25}MB）`),
						fmH("div", { className: "imqb-fm-list", role: "table", "aria-label": "知识库文件列表" },
							fmH("div", { className: "imqb-fm-row is-head" },
								fmH("span", null, "名称"),
								fmH("span", { style: { textAlign: "right" } }, "操作")),
							listing === null && loading ? fmH("div", { className: "imqb-fm-empty" }, "正在读取知识库文件夹…") : null,
							listing !== null && totalInDir === 0 ? fmH("div", { className: "imqb-fm-empty" }, "这个文件夹还是空的：点右上角「上传文件」或拖拽文件到这里，也可以从网盘导入资料。") : null,
							listing !== null && totalInDir > 0 && filteredCount === 0 ? fmH("div", { className: "imqb-fm-empty" }, `没有匹配筛选条件的文件；当前文件夹共 ${totalInDir} 项。`) : null,
							...visibleFolders.map((f) => fmH("div", { className: "imqb-fm-row is-folder", key: "d:" + f.path, onDoubleClick: () => { void openFolder(f.path); } },
								fmH("div", { className: "imqb-fm-namecell" },
									fmH("span", { className: "imqb-fm-folder-ic", "aria-hidden": "true" }, folderSvg(false)),
									fmH("div", { className: "imqb-fm-namecol" },
										fmH("button", { type: "button", className: "imqb-fm-name-btn", title: f.path, onClick: () => { void openFolder(f.path); } }, f.name),
										fmH("span", { className: "imqb-fm-name-meta" }, `${fmtTime(f.mtime) || "—"} · 文件夹 · ${f.hasChildren ? "含子文件夹" : "空文件夹"}`))),
								fmH("div", { className: "imqb-fm-actions" },
									fmH(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: busy !== "", onClick: () => { void openFolder(f.path); } }, "打开"),
									fmH(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: busy !== "", onClick: () => deletePath(f, true) }, "删除")))),
							...visibleFiles.map((f) => {
								const kind = kindOfFile(f);
								return fmH("div", { className: "imqb-fm-row", key: "f:" + f.path },
									fmH("div", { className: "imqb-fm-namecell" },
										fmH("span", { className: "imqb-fm-badge", "data-kind": kind.key, "aria-hidden": "true" }, kind.short),
										fmH("div", { className: "imqb-fm-namecol" },
											fmH("span", { className: "imqb-fm-name-main", title: f.path }, f.name),
											fmH("div", { className: "imqb-fm-name-meta imqb-fm-inline-meta" },
												fmH("span", null, `${fmtTime(f.mtime) || "—"} · ${kind.label}${f.ext ? " · " + String(f.ext).replace(".", "").toUpperCase() : ""} · ${fmtBytes(f.size)}`),
												statusNode(f)),
											f.title && f.title !== f.name ? fmH("span", { className: "imqb-fm-name-meta", title: f.title }, `标题：${f.title}`) : null,
											(f.category || (f.tags || []).length > 0) ? fmH("div", { className: "imqb-fm-metachips" },
												f.category ? fmH("span", { className: "imqb-fm-cat", title: `当前分类：${f.category}` }, `📁 ${f.category}`) : null,
												...(f.tags || []).slice(0, 4).map((t, i) => fmH("span", { className: "imqb-kb-tag", key: t + i }, t))) : null)),
									fmH("div", { className: "imqb-fm-actions" },
										fmH(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: busy !== "", onClick: () => { void parseFile(f, prefs.autoOrganize !== false); } }, loadingFile(f) ? "处理中…" : (f.parsed ? "重新解析" : "解析")),
										fmH(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: busy !== "", title: "让 AI 判断分类并在本地知识库文件夹新建/移动到分类目录", onClick: () => { void organizeFile(f); } }, loadingFile(f) ? "分类中…" : "AI 分类"),
										fmH(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", variant: "outline", disabled: busy !== "", onClick: () => deletePath(f, false) }, "删除")));
							})))));
		}
		/** v0.51.0：外部依赖安装确认框——先说明装什么、为什么装、影响范围，用户确认后才执行 */
		function ConfirmInstallDialog({ title, items, autoExec, busy, error, onCancel, onConfirm, onCopy, copied }) {
			const list = Array.isArray(items) ? items : [];
			return (0, react.createElement)("div", {
				className: "imqb-dep-modal-backdrop",
				role: "presentation",
				onMouseDown: (event) => { if (event.target === event.currentTarget && !busy) onCancel?.(); }
			}, (0, react.createElement)("div", {
				className: "imqb-dep-modal",
				role: "dialog",
				"aria-modal": "true",
				"aria-labelledby": "imqb-dep-modal-title",
				"data-testid": "install-confirm-dialog"
			}, (0, react.createElement)("h3", { id: "imqb-dep-modal-title" }, title),
			(0, react.createElement)("p", { className: "imqb-dep-modal-sub" }, autoExec ? "插件不会静默安装：请核对以下信息，点击「确认下载并安装」后才会执行。" : "该兜底组件无法由插件自动下载，请按下方中文步骤处理；处理完成后回到本页点「重新检测」。"),
			...list.flatMap((it, idx) => [
				(0, react.createElement)("div", { className: "imqb-dep-modal-section", key: "what-" + idx },
					(0, react.createElement)("div", { className: "imqb-dep-modal-label" }, autoExec ? "准备什么" : "处理步骤"),
					(0, react.createElement)("div", { className: "imqb-dep-modal-text" }, it.what || it.name || ""),
					it.command ? (0, react.createElement)("code", { className: "imqb-dep-modal-code", style: { whiteSpace: "pre-wrap", overflowWrap: "anywhere", display: "block" } }, it.command) : null,
					it.guide ? (0, react.createElement)("div", { className: "imqb-cfg-hint", style: { marginTop: "6px" } }, `补充提示：${it.guide}`) : null),
				(0, react.createElement)("div", { className: "imqb-dep-modal-section", key: "why-" + idx },
					(0, react.createElement)("div", { className: "imqb-dep-modal-label" }, "为什么需要"),
					(0, react.createElement)("div", { className: "imqb-dep-modal-text" }, it.why || "")),
				(0, react.createElement)("div", { className: "imqb-dep-modal-section", key: "impact-" + idx },
					(0, react.createElement)("div", { className: "imqb-dep-modal-label" }, "影响范围"),
					(0, react.createElement)("div", { className: "imqb-dep-modal-text" }, it.impact || ""))
			]),
			error ? (0, react.createElement)("div", { className: "imqb-dep-modal-error", role: "alert" }, error) : null,
			(0, react.createElement)("div", { className: "imqb-dep-modal-actions" },
				autoExec ? (0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", disabled: busy, onClick: onCancel }, "取消") : null,
				!autoExec && onCopy ? (0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", disabled: busy || !list[0]?.command, onClick: onCopy }, copied ? "已复制" : (list[0]?.guide ? "复制处理步骤" : "复制内容")) : null,
				autoExec
					? (0, react.createElement)("button", { type: "button", className: "imqb-dep-btn imqb-dep-btn--primary", disabled: busy, "data-testid": "install-confirm-button", onClick: onConfirm }, busy ? "准备中…" : "确认下载并安装")
					: (0, react.createElement)("button", { type: "button", className: "imqb-dep-btn imqb-dep-btn--primary", disabled: busy, onClick: onCancel }, "我知道了"))));
		}
		/** v0.51.0：设置页顶部依赖状态条，任何栏目都能一眼看到是否有待安装依赖 */
		function DependencyStatusBar({ appId, onOpen }) {
			const [data, setData] = (0, react.useState)(null);
			const [err, setErr] = (0, react.useState)(null);
			const load = (0, react.useCallback)(async () => {
				try {
					const r = await rpcCall(DIAG_RPC_ENDPOINT, DEPS_METHODS.list, appId ? { appId } : {}, 6e4);
					setData(r); setErr(null);
				} catch (cause) { setErr(cause instanceof Error ? cause.message : String(cause)); }
			}, [appId]);
			(0, react.useEffect)(() => {
				void load();
				const onUpdate = () => { void load(); };
				if (typeof window !== "undefined") window.addEventListener("imqb-deps-updated", onUpdate);
				return () => { if (typeof window !== "undefined") window.removeEventListener("imqb-deps-updated", onUpdate); };
			}, [load]);
			if (data === null && err === null) return (0, react.createElement)("div", { className: "imqb-deps-banner", "data-testid": "deps-status-bar" }, "正在检测运行环境与依赖…");
			if (err !== null) return (0, react.createElement)("div", { className: "imqb-deps-banner imqb-deps-banner--attention", "data-testid": "deps-status-bar", role: "status" },
				"运行环境与依赖检测失败：" + err,
				(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", onClick: () => { void load(); } }, "重试"));
			const s = data?.summary || {};
			const requiredMiss = Number(s.requiredMissing !== undefined ? s.requiredMissing : (s.missing || 0));
			const optionalMiss = Number(s.optionalMissing || 0);
			const attention = requiredMiss > 0;
			return (0, react.createElement)("div", { className: "imqb-deps-banner" + (attention ? " imqb-deps-banner--attention" : ""), "data-testid": "deps-status-bar" },
				(0, react.createElement)("span", null,
					"运行环境：",
					(0, react.createElement)("strong", null, `${s.ready ?? 0}/${s.total ?? 0} 项已就绪`),
					` · 必需未就绪 ${requiredMiss} 项 · 可选未就绪 ${optionalMiss} 项 · 待配置 ${s.unconfigured ?? 0} 项（已内置 ${s.bundled ?? 0} / 外部安装与自动准备兜底 ${s.external ?? 0} / 服务 ${s.service ?? 0}）`,
					!attention && optionalMiss > 0 ? "（可选兜底未就绪不影响内置功能）" : ""),
				(0, react.createElement)("span", { style: { flex: 1 } }),
				(0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", "data-testid": "open-deps-tab", onClick: () => onOpen?.("deps") }, "查看依赖详情"));
		}
		/* ═══════════ v0.52.6：格式转换与解码 — 在线工作台 / 图片工具箱 / 投递箱 / 历史清理 / 查重（全部本地 RPC，0 Token） ═══════════ */
		const DECODER_RPC_ENDPOINT = "dsh-qqbot/decoder";
		const DECODER_METHODS = {
			formats: "decoder.formats",
			convertText: "decoder.convertText",
			convertFile: "decoder.convertFile",
			convertBatch: "decoder.convertBatch",
			imageTool: "decoder.imageTool",
			history: "decoder.history",
			historyClear: "decoder.historyClear",
			cleanup: "decoder.cleanup",
			openDir: "decoder.openDir",
			dedupe: "decoder.dedupe",
			hotFolderScan: "decoder.hotFolderScan"
		};
		const decEl = (type, props, ...children) => (0, react.createElement)(type, props, ...children);
		const decFmtSize = (n) => {
			const v = Number(n) || 0;
			if (v >= 1048576) return (v / 1048576).toFixed(2) + " MB";
			if (v >= 1024) return (v / 1024).toFixed(1) + " KB";
			return v + " B";
		};
		function decBase64ToBlob(b64, mime) {
			const clean = String(b64 || "");
			const bin = atob(clean);
			const chunk = 32768;
			const parts = [];
			for (let i = 0; i < bin.length; i += chunk) parts.push(bin.slice(i, i + chunk));
			const u8 = new Uint8Array(bin.length);
			for (let i = 0; i < parts.length; i += 1) {
				const p = parts[i];
				const off = i * chunk;
				for (let j = 0; j < p.length; j += 1) u8[off + j] = p.charCodeAt(j);
			}
			return new Blob([u8], { type: mime || "application/octet-stream" });
		}
		function decTriggerDownload(item) {
			if (!item || !item.base64 || typeof document === "undefined") return false;
			const blob = decBase64ToBlob(item.base64, item.mime);
			const url = URL.createObjectURL(blob);
			const a = document.createElement("a");
			a.href = url;
			a.download = item.name || "converted-file";
			a.rel = "noopener";
			document.body.appendChild(a);
			a.click();
			a.remove();
			setTimeout(() => URL.revokeObjectURL(url), 2000);
			return true;
		}
		async function decReadFileItem(file) {
			if (!file) throw new Error("未选择文件");
			if (file.size > 100 * 1024 * 1024) throw new Error(`文件「${file.name}」超过 100MB 单次上传上限，请压缩或拆分后再传`);
			const buf = new Uint8Array(await file.arrayBuffer());
			let binary = "";
			const chunk = 0x8000;
			for (let i = 0; i < buf.length; i += chunk) binary += String.fromCharCode.apply(null, buf.subarray(i, i + chunk));
			return { filename: file.name, size: file.size, dataBase64: btoa(binary) };
		}
		const decNotice = (notice) => notice ? decEl("p", { className: "imqb-stk-notice" + (notice.ok === false ? " imqb-stk-notice-err" : ""), role: notice.ok === false ? "alert" : "status", "data-testid": notice.testid || undefined }, notice.text) : null;
		const decField = (key, label, control, hint, error) => decEl("div", { className: "imqb-cfg-field", key },
			decEl("label", { className: "imqb-cfg-label" }, label),
			control,
			error ? decEl("p", { className: "imqb-cfg-hint", style: { color: "#e03131", fontWeight: 600 } }, error) : null,
			hint ? decEl("p", { className: "imqb-cfg-hint" }, hint) : null);
		const decInput = (id, value, onChange, placeholder, extra = {}) => {
			const { error: hasErr, ...rest } = extra;
			return decEl("input", {
				id, type: "text", className: "imqb-cfg-input", value: value ?? "", placeholder: placeholder || "", autoComplete: "off",
				onChange: (e) => onChange(e.target.value),
				style: hasErr ? { borderColor: "#e03131", boxShadow: "0 0 0 1px #e03131" } : undefined,
				...rest
			});
		};
		const decSelect = (id, value, options, onChange) => decEl("select", { id, className: "imqb-cfg-input", value, onChange: (e) => onChange(e.target.value), style: { cursor: "pointer" } },
			options.map(([v, label]) => decEl("option", { value: v, key: v }, label)));
		const decBtn = (label, onClick, opts = {}) => decEl("button", {
			type: "button",
			className: "imqb-dep-btn" + (opts.primary ? " imqb-dep-btn--primary" : ""),
			disabled: Boolean(opts.disabled),
			style: { alignSelf: "flex-start", ...(opts.fullWidth ? { alignSelf: "stretch" } : {}) },
			"data-testid": opts.testid || undefined,
			onClick
		}, label);

		const DEC_TEXT_FROM = [["txt", "TXT 纯文本"], ["md", "Markdown (.md)"], ["html", "HTML 网页"], ["srt", "SRT 字幕"], ["vtt", "VTT 字幕"], ["json", "JSON"], ["yaml", "YAML"], ["csv", "CSV"], ["tsv", "TSV"], ["base64", "Base64 编码"], ["hex", "Hex 十六进制"], ["url", "URL 编码"], ["utf16le", "UTF-16LE"]];
		const DEC_TEXT_TO = [["txt", "TXT 纯文本"], ["md", "Markdown"], ["html", "HTML"], ["pdf", "PDF（A4 中文排版）"], ["docx", "Word DOCX"], ["srt", "SRT 字幕"], ["vtt", "VTT 字幕"], ["qr", "二维码 PNG"], ["json", "JSON"], ["yaml", "YAML"], ["csv", "CSV"], ["tsv", "TSV"], ["base64", "Base64 编码"], ["hex", "Hex 十六进制"], ["url", "URL 编码"], ["utf16le", "UTF-16LE"]];
		const DEC_FILE_TO = [["png", "PNG 图片"], ["jpg", "JPG 图片"], ["bmp", "BMP 图片"], ["tiff", "TIFF 图片"], ["gif", "GIF 动图（视频转 GIF 需 FFmpeg）"], ["webp", "WebP 图片"], ["wav", "WAV 音频"], ["pcm", "PCM 原始音频"], ["silk", "SILK（QQ 语音）"], ["mp3", "MP3 音频（外部 FFmpeg）"], ["ogg", "OGG 音频（外部 FFmpeg）"], ["m4a", "M4A 音频（外部 FFmpeg）"], ["flac", "FLAC 音频（外部 FFmpeg）"], ["mp4", "MP4 视频（外部 FFmpeg）"], ["webm", "WebM 视频（外部 FFmpeg）"], ["txt", "TXT 文本"], ["md", "Markdown"], ["html", "HTML"], ["pdf", "PDF（由文本/MD/HTML 生成）"], ["docx", "DOCX（由文本/MD 生成）"], ["srt", "SRT 字幕"], ["vtt", "VTT 字幕"], ["qr", "二维码识别结果（TXT）"], ["zip", "ZIP 压缩包"], ["json", "JSON"], ["yaml", "YAML"], ["csv", "CSV"], ["base64", "Base64 文本"], ["info", "MP4/MOV 信息"]];

		function DecDownloadArea({ downloads = [], zipDownload = null, onNote }) {
			const items = (downloads || []).filter(Boolean);
			if (!zipDownload && !items.length) return null;
			return decEl("div", { style: { marginTop: "8px", padding: "10px", borderRadius: "8px", border: "1px solid rgba(47,158,68,0.35)", background: "rgba(47,158,68,0.06)" }, "data-testid": "decoder-download-area" },
				decEl("div", { style: { display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" } },
					zipDownload ? decBtn(`⬇️ 下载 ZIP 压缩包（${decFmtSize(zipDownload.bytes)}）`, () => { decTriggerDownload(zipDownload); onNote?.({ ok: true, text: `已开始下载 ${zipDownload.name}（若浏览器拦截自动下载，请再点一次按钮）` }); }, { primary: true }) : null,
					...items.map((it, i) => decEl("button", {
						key: it.path + "-" + i, type: "button", className: "imqb-dep-btn",
						onClick: () => {
							if (decTriggerDownload(it)) onNote?.({ ok: true, text: `已开始下载 ${it.name}（若未弹出，请再点一次按钮）` });
							else onNote?.({ ok: false, text: `文件较大未内联传输，请到输出目录获取：${it.path}` });
						}
					}, `⬇️ ${it.name}（${decFmtSize(it.bytes)}）${it.base64 ? "" : "（到目录取）"}`))),
				(() => {
					const previews = items.filter((it) => it.preview).slice(0, 6);
					return previews.length ? decEl("div", { style: { display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "8px" } },
						previews.map((it, i) => decEl("img", { key: it.path + "-p" + i, src: it.preview, alt: it.name, style: { maxWidth: "150px", maxHeight: "150px", borderRadius: "8px", border: "1px solid rgba(0,0,0,0.1)", objectFit: "contain", background: "#fff" } }))) : null;
				})());
		}

		function DecoderWorkbenchPanel({ appId }) {
			const [mode, setMode] = (0, react.useState)("text");
			const [busy, setBusy] = (0, react.useState)(false);
			const [notice, setNotice] = (0, react.useState)(null);
			// 文本模式
			const [tFrom, setTFrom] = (0, react.useState)("md");
			const [tTo, setTTo] = (0, react.useState)("pdf");
			const [tText, setTText] = (0, react.useState)("# 在线转换测试\n\n这是一段 **Markdown** 中文文本，可导出 PDF、Word、HTML 或字幕。\n第二行示例内容。");
			const [tDur, setTDur] = (0, react.useState)("");
			const [tRes, setTRes] = (0, react.useState)(null);
			const [tDl, setTDl] = (0, react.useState)(null);
			const [tErr, setTErr] = (0, react.useState)("");
			// 单文件模式
			const [fFile, setFFile] = (0, react.useState)(null);
			const [fTo, setFTo] = (0, react.useState)("pdf");
			const [fQuality, setFQuality] = (0, react.useState)("");
			const [fMaxSide, setFMaxSide] = (0, react.useState)("");
			const [fDur, setFDur] = (0, react.useState)("");
			const [fSub, setFSub] = (0, react.useState)(null);
			const [fRes, setFRes] = (0, react.useState)(null);
			const [fDl, setFDl] = (0, react.useState)(null);
			const [fErr, setFErr] = (0, react.useState)("");
			const [reencode, setReencode] = (0, react.useState)(false);
			// 批量模式
			const [bFiles, setBFiles] = (0, react.useState)([]);
			const [bTo, setBTo] = (0, react.useState)("html");
			const [bRes, setBRes] = (0, react.useState)(null);
			const [bZip, setBZip] = (0, react.useState)(null);

			const withApp = (p) => appId ? { ...p, appId } : p;

			const runText = async () => {
				if (!tText.trim()) { setTErr("请输入要转换的文本内容"); return; }
				setTErr(""); setBusy(true); setNotice(null); setTRes(null); setTDl(null);
				try {
					const r = await rpcCall(DECODER_RPC_ENDPOINT, DECODER_METHODS.convertText, withApp({ text: tText, from: tFrom, to: tTo, options: { durationSec: Number(tDur) || 0 } }), 120000);
					setTRes(r.result || {}); setTDl(r.downloads || null);
					setNotice({ ok: true, text: `✅ ${r.result?.detail || "转换完成"}（${r.result?.output ? "已生成文件" : "即时返回"} · 纯本地 0 Token）` });
					if (r.downloads?.[0]) decTriggerDownload(r.downloads[0]);
				} catch (err) { setNotice({ ok: false, text: `转换失败：${err instanceof Error ? err.message : String(err)}` }); }
				finally { setBusy(false); }
			};

			const runFile = async () => {
				if (!fFile) { setFErr("请先点击「选择文件」上传要转换的文件"); return; }
				if (fQuality && (!/^\d+$/.test(fQuality) || Number(fQuality) < 1 || Number(fQuality) > 100)) { setFErr("JPG 质量需为 1~100 的整数，或留空使用默认值"); return; }
				if (fMaxSide && (!/^\d+$/.test(fMaxSide) || Number(fMaxSide) < 16)) { setFErr("最长边像素需为不小于 16 的整数，或留空不缩放"); return; }
				setFErr(""); setBusy(true); setNotice(null); setFRes(null); setFDl(null);
				try {
					const fileItem = await decReadFileItem(fFile);
					const opts = { quality: Number(fQuality) || undefined, maxSide: Number(fMaxSide) || undefined, durationSec: Number(fDur) || undefined, reencode };
					if (fSub) {
						const subItem = await decReadFileItem(fSub);
						opts.subtitleBase64 = subItem.dataBase64;
						opts.subtitleFilename = subItem.filename;
					}
					const r = await rpcCall(DECODER_RPC_ENDPOINT, DECODER_METHODS.convertFile, withApp({ filename: fileItem.filename, dataBase64: fileItem.dataBase64, to: fTo, options: opts }), 240000);
					setFRes(r.result || {}); setFDl(r.downloads || null);
					setNotice({ ok: true, text: `✅ ${r.result?.detail || "转换完成"}（耗时 ${r.result?.elapsedMs ?? 0}ms；本地转换本身 0 Token）` });
					if (r.downloads?.[0]) decTriggerDownload(r.downloads[0]);
				} catch (err) { setNotice({ ok: false, text: `转换失败：${err instanceof Error ? err.message : String(err)}` }); }
				finally { setBusy(false); }
			};

			const runBatch = async () => {
				if (!bFiles.length) { setNotice({ ok: false, text: "请先选择至少 1 个文件（单次最多 30 个）" }); return; }
				if (bFiles.length > 30) { setNotice({ ok: false, text: `已选 ${bFiles.length} 个文件，单次最多 30 个，请减少后重试` }); return; }
				const total = bFiles.reduce((s, f) => s + f.size, 0);
				if (total > 100 * 1024 * 1024) { setNotice({ ok: false, text: `本批文件合计 ${decFmtSize(total)}，超过 100MB 单次上传上限，请分批转换` }); return; }
				setBusy(true); setNotice(null); setBRes(null); setBZip(null);
				try {
					const files = [];
					for (const f of bFiles) files.push(await decReadFileItem(f));
					const r = await rpcCall(DECODER_RPC_ENDPOINT, DECODER_METHODS.convertBatch, withApp({ files, to: bTo, options: {} }), 240000);
					setBRes(r.result || {}); setBZip(r.zipDownload || null);
					setNotice({ ok: r.result?.failed === 0, text: `📦 ${r.result?.detail || "批量转换完成"}（本地转换本身 0 Token）` });
					if (r.zipDownload) decTriggerDownload(r.zipDownload);
				} catch (err) { setNotice({ ok: false, text: `批量转换失败：${err instanceof Error ? err.message : String(err)}` }); }
				finally { setBusy(false); }
			};

			const textPane = decEl("div", { key: "pane-text" },
				decEl("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "8px" } },
					decField("t-from", "源格式", decSelect("dec-t-from", tFrom, DEC_TEXT_FROM, setTFrom)),
					decField("t-to", "目标格式", decSelect("dec-t-to", tTo, DEC_TEXT_TO, setTTo)),
					(tTo === "srt" || tTo === "vtt") ? decField("t-dur", "字幕总时长（秒，可选）", decInput("dec-t-dur", tDur, setTDur, "例如 30；留空按句长估算")) : null
				),
				decField("t-text", "待转换文本", decEl("textarea", { id: "dec-t-text", className: "imqb-cfg-textarea", rows: 6, value: tText, onChange: (e) => { setTText(e.target.value); setTErr(""); }, placeholder: "输入文本、Markdown、HTML、JSON 或字幕内容……" }), "导出 PDF/Word/二维码会生成文件并自动触发浏览器下载；普通文本转换直接在下方展示结果。", tErr),
				decBtn(busy ? "处理中…" : "开始转换", runText, { primary: true, disabled: busy, testid: "decoder-text-run" }),
				tRes ? decEl("div", { key: "t-res", style: { marginTop: "10px" } },
					tRes.output ? decEl("p", { className: "imqb-cfg-hint" }, `输出文件：${tRes.output}`) : null,
					(tRes.text && tTo !== "pdf" && tTo !== "qr") ? decEl("pre", { style: { maxHeight: "220px", overflow: "auto", padding: "10px", borderRadius: "8px", background: "rgba(0,0,0,0.04)", fontSize: "12px", whiteSpace: "pre-wrap", wordBreak: "break-word" } }, tRes.text.length > 20000 ? tRes.text.slice(0, 20000) + "\n…（预览截断）" : tRes.text) : null,
					decEl(DecDownloadArea, { downloads: tDl || [], onNote: setNotice })
				) : null
			);
			const filePane = decEl("div", { key: "pane-file" },
				decEl("div", { style: { display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", marginBottom: "8px" } },
					decEl("label", { className: "imqb-dep-btn", style: { cursor: "pointer" } }, fFile ? `重新选择（已选：${fFile.name}）` : "选择文件…",
						decEl("input", { type: "file", "data-testid": "decoder-file-input", style: { display: "none" }, onChange: (e) => { setFFile(e.target.files?.[0] || null); setFErr(""); setFRes(null); } })),
					fFile ? decEl("span", { className: "imqb-cfg-hint", style: { margin: 0 } }, decFmtSize(fFile.size)) : null,
					decField("f-to", "目标格式", decSelect("dec-f-to", fTo, DEC_FILE_TO, setFTo))
				),
				decEl("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "8px" } },
					decField("f-q", "JPG 质量（1~100，可选）", decInput("dec-f-quality", fQuality, setFQuality, "默认 85")),
					decField("f-ms", "图片最长边缩放（px，可选）", decInput("dec-f-ms", fMaxSide, setFMaxSide, "如 1280")),
					(fTo === "srt" || fTo === "vtt") ? decField("f-dur", "字幕总时长秒数（可选）", decInput("dec-f-dur", fDur, setFDur, "留空按句长估算")) : null,
					fTo === "mp4" ? decField("f-sub", "烧录 SRT 字幕（可选，需外部 FFmpeg）", decEl("input", { type: "file", accept: ".srt,.vtt", className: "imqb-cfg-input", onChange: (e) => setFSub(e.target.files?.[0] || null) })) : null
				),
				(fFile && fFile.name.toLowerCase().endsWith(`.${fTo}`)) ? decEl("label", { style: { display: "flex", gap: "8px", alignItems: "center", fontSize: "12px", margin: "6px 0" } },
					decEl("input", { type: "checkbox", checked: reencode, onChange: (e) => setReencode(e.target.checked) }),
					`源格式与目标格式相同（${fTo}）：勾选此项确认执行重编码/压缩/处理，而非直接报错`) : null,
				decField("f-run", "执行转换", decBtn(busy ? "转换中（大文件请稍候）…" : "开始转换并下载", runFile, { primary: true, disabled: busy, testid: "decoder-file-run" }), "上传的文件先保存到当前机器人独立的 decoder/uploads/ 目录，转换结果写入 decoder 输出目录，绝不覆盖原文件。", fErr),
				fRes ? decEl("div", { key: "f-res", style: { marginTop: "8px" } },
					decEl("p", { className: "imqb-cfg-hint" }, `结果：${fRes.detail || ""}${fRes.output ? `｜服务器路径：${fRes.output}` : ""}`),
					fRes.text ? decEl("pre", { style: { maxHeight: "180px", overflow: "auto", padding: "8px", borderRadius: "8px", background: "rgba(0,0,0,0.04)", fontSize: "12px", whiteSpace: "pre-wrap" } }, fRes.text) : null,
					decEl(DecDownloadArea, { downloads: fDl || [], onNote: setNotice })
				) : null
			);
			const batchPane = decEl("div", { key: "pane-batch" },
				decEl("div", { style: { display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", marginBottom: "8px" } },
					decEl("label", { className: "imqb-dep-btn", style: { cursor: "pointer" } }, `选择多个文件（已选 ${bFiles.length}）`,
						decEl("input", { type: "file", multiple: true, "data-testid": "decoder-batch-input", style: { display: "none" }, onChange: (e) => { setBFiles(Array.from(e.target.files || [])); setBRes(null); } })),
					decField("b-to", "批量目标格式", decSelect("dec-b-to", bTo, DEC_FILE_TO, setBTo))
				),
				bFiles.length ? decEl("p", { className: "imqb-cfg-hint" }, `已选：${bFiles.slice(0, 12).map((f) => f.name).join("、")}${bFiles.length > 12 ? ` 等 ${bFiles.length} 个` : ""}（合计 ${decFmtSize(bFiles.reduce((sum, f) => sum + f.size, 0))}，上限 30 个 / 100MB）`) : null,
				decBtn(busy ? "批量转换中…" : "批量转换并打包下载 ZIP", runBatch, { primary: true, disabled: busy, testid: "decoder-batch-run" }),
				bRes ? decEl("div", { key: "b-res", style: { marginTop: "10px" } },
					decEl("ul", { style: { fontSize: "12px", lineHeight: 1.7, maxHeight: "220px", overflow: "auto" } },
						...(bRes.items || []).map((it, i) => decEl("li", { key: i, style: { color: it.ok ? undefined : "#d9480f" } }, `${it.ok ? "✅" : "❌"} ${it.inputName} — ${it.ok ? it.detail : it.error}`))),
					bZip ? decEl(DecDownloadArea, { downloads: [], zipDownload: bZip, onNote: setNotice }) : null
				) : null
			);

			return decEl("div", { className: "imqb-stk", "data-testid": "decoder-workbench" },
				decEl("div", { style: { display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" } },
					[["text", "📝 文本转换"], ["file", "📄 单文件转换"], ["batch", "📦 批量转换 + ZIP"]].map(([m, label]) => decEl("button", { key: m, type: "button", className: "imqb-stk-folder-btn" + (mode === m ? " is-active" : ""), onClick: () => { setMode(m); setNotice(null); } }, label)),
					decEl("span", { style: { marginLeft: "auto", fontSize: "12px", opacity: 0.8 } }, "全部纯本地执行 · 转换本身 0 Token")
				),
				decNotice(notice),
				mode === "text" ? textPane : null,
				mode === "file" ? filePane : null,
				mode === "batch" ? batchPane : null
			);
		}

		function DecoderImageToolboxPanel({ appId }) {
			const [action, setAction] = (0, react.useState)("stitch");
			const [files, setFiles] = (0, react.useState)([]);
			const [direction, setDirection] = (0, react.useState)("vertical");
			const [rows, setRows] = (0, react.useState)("3");
			const [cols, setCols] = (0, react.useState)("3");
			const [wmText, setWmText] = (0, react.useState)("QQBot Ultra");
			const [position, setPosition] = (0, react.useState)("br");
			const [regions, setRegions] = (0, react.useState)("0.1,0.1,0.3,0.2");
			const [delayMs, setDelayMs] = (0, react.useState)("150");
			const [qrText, setQrText] = (0, react.useState)("https://github.com/xbydx/dsh-qqbot-ultra");
			const [busy, setBusy] = (0, react.useState)(false);
			const [notice, setNotice] = (0, react.useState)(null);
			const [fieldErr, setFieldErr] = (0, react.useState)("");
			const [res, setRes] = (0, react.useState)(null);
			const [dl, setDl] = (0, react.useState)(null);
			const [zipDl, setZipDl] = (0, react.useState)(null);
			const withApp = (p) => appId ? { ...p, appId } : p;

			const actions = [
				["stitch", "长图拼接（多图合一）"], ["slice_grid", "宫格切图（九宫格等 + ZIP）"],
				["watermark", "添加文字水印"], ["mosaic", "局部马赛克打码"],
				["gif_make", "多图合成 GIF"], ["gif_split", "GIF 拆帧为 PNG + ZIP"],
				["qr_decode", "二维码识别 + 链接防钓鱼提示"], ["qr_make", "文本生成二维码 PNG"],
			];
			const needFiles = action !== "qr_make";
			const multi = action === "stitch" || action === "gif_make";

			const run = async () => {
				if (needFiles && !files.length) { setFieldErr("请先选择图片文件"); return; }
				if (!multi && needFiles && files.length > 1) { setFieldErr("该功能每次处理 1 张图片，请只选 1 张"); return; }
				if (action === "watermark" && !wmText.trim()) { setFieldErr("水印文字不能为空"); return; }
				if (action === "mosaic") {
					const segs = regions.split(/[;；\n]/).map((s) => s.trim()).filter(Boolean);
					const bad = segs.some((seg) => { const n = seg.split(/[,，\s]+/).map(Number); return n.length !== 4 || !n.every(Number.isFinite) || n[2] <= 0 || n[3] <= 0; });
					if (!segs.length || bad) { setFieldErr("区域格式应为 x,y,w,h（0~1 小数或 0~100 百分比），多个区域用分号分隔，例如 0.1,0.1,0.3,0.2"); return; }
				}
				setFieldErr(""); setBusy(true); setNotice(null); setRes(null); setDl(null); setZipDl(null);
				try {
					const upFiles = [];
					for (const f of files) upFiles.push(await decReadFileItem(f));
					const args = {
						direction, rows: Number(rows) || 3, cols: Number(cols) || 3,
						text: action === "watermark" ? wmText : (action === "qr_make" ? qrText : wmText),
						position, regions, delay_ms: Number(delayMs) || 150, width: 360,
					};
					const r = await rpcCall(DECODER_RPC_ENDPOINT, DECODER_METHODS.imageTool, withApp({ action, files: upFiles, args }), 120000);
					setRes(r.result || {}); setDl(r.downloads || []); setZipDl(r.zipDownload || null);
					setNotice({ ok: true, text: `✅ ${r.result?.detail || "处理完成"}（纯本地处理，0 Token）` });
				} catch (err) { setNotice({ ok: false, text: `处理失败：${err instanceof Error ? err.message : String(err)}` }); }
				finally { setBusy(false); }
			};

			const qrMeta = res?.action === "qr_decode" && res?.meta?.found ? res.meta : null;
			const safetyCards = qrMeta ? qrMeta.safety.map((item, i) => decEl("div", {
				key: "sf-" + i,
				style: { marginTop: "8px", padding: "8px", borderRadius: "6px", fontSize: "12px", lineHeight: 1.6, border: "1px solid", borderColor: item.level === "high" ? "#e03131" : item.level === "medium" ? "#f08c00" : "#2f9e44", color: item.level === "high" ? "#c92a2a" : item.level === "medium" ? "#b25d00" : "#2b8a3e" }
			}, item.safeHint)) : [];
			const qrBox = qrMeta ? decEl("div", { style: { marginTop: "10px", padding: "10px", borderRadius: "8px", border: "1px solid rgba(0,0,0,0.12)", background: "#fff" }, "data-testid": "decoder-qr-result" },
				decEl("div", { style: { fontWeight: 700, marginBottom: "6px" } }, "二维码识别结果"),
				decEl("div", { style: { wordBreak: "break-all", fontSize: "13px" } }, qrMeta.text),
				...safetyCards
			) : null;
			return decEl("div", { className: "imqb-stk", "data-testid": "decoder-image-toolbox" },
				decField("it-act", "选择图片 / GIF / 二维码工具", decSelect("dec-it-action", action, actions, (v) => { setAction(v); setNotice(null); setRes(null); setFieldErr(""); }), "二维码工具内置 jsQR（Apache-2.0），仅支持 QR 二维码，暂不支持一维条形码（如 Code128/EAN）。"),
				needFiles ? decEl("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "8px" } },
					decEl("label", { className: "imqb-dep-btn", style: { cursor: "pointer" } }, multi ? `选择图片（可多选，已选 ${files.length} 张）` : `选择图片（已选 ${files.length} 张）`,
						decEl("input", { type: "file", accept: "image/*", multiple: multi, "data-testid": "decoder-img-input", style: { display: "none" }, onChange: (e) => { setFiles(Array.from(e.target.files || [])); setFieldErr(""); } })),
					files.length ? decEl("span", { className: "imqb-cfg-hint", style: { margin: 0 } }, files.slice(0, 5).map((f) => f.name).join("、") + (files.length > 5 ? " …" : "")) : null
				) : null,
				action === "stitch" ? decField("it-dir", "拼接方向", decSelect("dec-it-dir", direction, [["vertical", "上下拼接成长图"], ["horizontal", "左右拼接为横图"]], setDirection)) : null,
				action === "slice_grid" ? decEl("div", { style: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" } },
					decField("it-r", "行数（1~12）", decInput("dec-it-rows", rows, setRows, "3")),
					decField("it-c", "列数（1~12）", decInput("dec-it-cols", cols, setCols, "3"))
				) : null,
				action === "watermark" ? decEl("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "8px" } },
					decField("it-wmt", "水印文字（支持中文）", decInput("dec-it-wmt", wmText, setWmText, "输入水印文字")),
					decField("it-pos", "水印位置", decSelect("dec-it-pos", position, [["br", "右下角"], ["center", "居中"], ["tile", "全屏斜铺"], ["tl", "左上角"], ["bl", "左下角"]], setPosition))
				) : null,
				action === "mosaic" ? decField("it-reg", "马赛克区域（x,y,w,h；0~1 比例）", decInput("dec-it-reg", regions, setRegions, "0.1,0.1,0.3,0.2; 0.6,0.5,0.2,0.2"), "多个区域用分号分隔；支持 0~1 小数（推荐）或百分比数字。", fieldErr) : null,
				action === "gif_make" ? decField("it-dm", "每帧间隔（毫秒，20~5000）", decInput("dec-it-dm", delayMs, setDelayMs, "150")) : null,
				action === "qr_make" ? decField("it-qrt", "二维码内容（网址或文本）", decInput("dec-it-qrt", qrText, setQrText, "输入网址或文本"), "生成后自动显示预览图，可直接下载 PNG。", fieldErr) : null,
				(needFiles && fieldErr) ? decEl("p", { className: "imqb-cfg-hint", style: { color: "#e03131", fontWeight: 600 } }, fieldErr) : null,
				decBtn(busy ? "处理中…" : "执行处理", run, { primary: true, disabled: busy, testid: "decoder-img-run" }),
				decNotice(notice),
				qrBox,
				res ? decEl(DecDownloadArea, { downloads: dl || [], zipDownload: zipDl, onNote: setNotice }) : null
			);
		}

		function DecoderHotFolderStatus({ appId }) {
			const [info, setInfo] = (0, react.useState)(null);
			const [msg, setMsg] = (0, react.useState)("");
			const [busy, setBusy] = (0, react.useState)(false);
			const load = async () => {
				try { const r = await rpcCall(DECODER_RPC_ENDPOINT, DECODER_METHODS.formats, appId ? { appId } : {}, 15000); setInfo(r); } catch { /* 宿主未重启时忽略状态读取 */ }
			};
			(0, react.useEffect)(() => { void load(); }, [appId]);
			const hf = info?.hotFolder || {};
			return decEl("div", { style: { marginTop: "6px", padding: "8px 10px", borderRadius: "8px", background: "rgba(0,0,0,0.03)", fontSize: "12px" } },
				decEl("div", null, `当前已生效的投递箱运行状态：${hf.enabled === true && hf.dir ? "运行中" : "未运行（开启上方开关并保存后生效；宿主需重载新代码）"}`),
				hf.dir ? decEl("div", { className: "imqb-cfg-hint", style: { margin: "4px 0 0" } }, `目录：${hf.dir}｜目标格式：${(hf.targetFormat || "").toUpperCase()}`) : null,
				decEl("div", { style: { marginTop: "6px", display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" } },
					decBtn(busy ? "扫描中…" : "立即扫描投递箱一次", async () => {
						setBusy(true);
						try {
							const r = await rpcCall(DECODER_RPC_ENDPOINT, DECODER_METHODS.hotFolderScan, { ...(appId ? { appId } : {}), force: true }, 60000);
							if (r.message) { setMsg(r.message); } else setMsg(`本次处理 ${r.results?.length || 0} 个文件${r.results?.length ? "：" + r.results.map((x) => `${x.name || ""}→${x.ok ? "成功" : x.error}`).join("；") : ""}（投递箱运行时可见明细）`);
							await load();
						} catch (err) { setMsg(`扫描失败：${err instanceof Error ? err.message : String(err)}`); }
						finally { setBusy(false); }
					}, { testid: "decoder-hotfolder-scan" })),
				msg ? decEl("div", { className: "imqb-cfg-hint", style: { marginTop: "4px" } }, msg) : null);
		}

		function DecoderHistoryPanel({ appId }) {
			const [data, setData] = (0, react.useState)(null);
			const [notice, setNotice] = (0, react.useState)(null);
			const [days, setDays] = (0, react.useState)("30");
			const [maxMb, setMaxMb] = (0, react.useState)("0");
			const [cleanPreview, setCleanPreview] = (0, react.useState)(null);
			const [confirmPurge, setConfirmPurge] = (0, react.useState)(false);
			const [confirmClear, setConfirmClear] = (0, react.useState)(false);
			const [cleanErr, setCleanErr] = (0, react.useState)("");
			const [busy, setBusy] = (0, react.useState)(false);
			const withApp = (p) => appId ? { ...p, appId } : p;

			const load = async () => {
				try { setData(await rpcCall(DECODER_RPC_ENDPOINT, DECODER_METHODS.history, withApp({ limit: 60 }), 20000)); }
				catch (err) { setNotice({ ok: false, text: `读取历史失败：${err instanceof Error ? err.message : String(err)}` }); }
			};
			(0, react.useEffect)(() => { void load(); }, [appId]);

			const previewClean = async () => {
				setCleanErr(""); setCleanPreview(null);
				const d = days.trim() === "" ? 0 : Number(days), m = maxMb.trim() === "" ? 0 : Number(maxMb);
				if ((!Number.isFinite(d) || d < 0) || (!Number.isFinite(m) || m < 0) || (d === 0 && m === 0)) { setCleanErr("请填写非负整数：清理天数与容量上限至少一项大于 0（容量填 0 表示不按容量清理）"); return; }
				setBusy(true);
				try {
					const r = await rpcCall(DECODER_RPC_ENDPOINT, DECODER_METHODS.cleanup, withApp({ olderThanDays: d, maxTotalMB: m, confirmed: false }), 30000);
					if (!r.ok) { setCleanErr(r.error || "无法预览清理"); return; }
					setCleanPreview(r);
				} catch (err) { setCleanErr(err instanceof Error ? err.message : String(err)); }
				finally { setBusy(false); }
			};
			const runClean = async () => {
				if (!cleanPreview) return;
				setBusy(true);
				try {
					const r = await rpcCall(DECODER_RPC_ENDPOINT, DECODER_METHODS.cleanup, withApp({ olderThanDays: Number(days) || 0, maxTotalMB: Number(maxMb) || 0, confirmed: true }), 30000);
					setCleanPreview(null);
					setNotice({ ok: true, text: r.message || "已移入回收区" });
					await load();
				} catch (err) { setNotice({ ok: false, text: err instanceof Error ? err.message : String(err) }); }
				finally { setBusy(false); }
			};

			const cleanCandBox = cleanPreview ? decEl("div", { style: { marginTop: "8px", padding: "8px", borderRadius: "6px", background: "rgba(240,140,0,0.08)", fontSize: "12px" }, "data-testid": "decoder-cleanup-candidates" },
				decEl("div", null, cleanPreview.message),
				cleanPreview.candidates?.length ? decEl("ul", { style: { maxHeight: "110px", overflow: "auto", margin: "6px 0", paddingLeft: "18px" } },
					...cleanPreview.candidates.slice(0, 15).map((c) => decEl("li", { key: c.path }, `${c.name}（${decFmtSize(c.bytes)}，${c.reason}）`))
				) : null,
				cleanPreview.totalCount > 0 ? decEl("div", { style: { display: "flex", gap: "8px", marginTop: "6px" } },
					decBtn(`确认把 ${cleanPreview.totalCount} 个产物移入回收区`, runClean, { primary: true, disabled: busy }),
					decBtn("取消", () => setCleanPreview(null))
				) : null
			) : null;
			const historyList = data?.items?.length
				? decEl("ul", { style: { listStyle: "none", padding: 0, margin: "4px 0 0", maxHeight: "280px", overflow: "auto", display: "grid", gap: "4px" } },
					...data.items.map((it) => decEl("li", { key: it.id, style: { padding: "6px 8px", borderRadius: "6px", border: "1px solid rgba(0,0,0,0.07)", fontSize: "12px", lineHeight: 1.55 } },
						decEl("div", null, `${it.ok ? "✅" : "❌"} ${it.inputName} → ${String(it.to || "").toUpperCase()}（${it.elapsedMs ?? 0}ms）`),
						decEl("div", { style: { opacity: 0.85, color: it.ok ? undefined : "#c92a2a" } }, it.ok ? (it.detail || it.output || "") : (it.error || "转换失败"))
					)))
				: decEl("p", { className: "imqb-cfg-hint" }, "暂无转换历史记录，执行一次转换后会自动记录在这里。");
			return decEl("div", { className: "imqb-stk", "data-testid": "decoder-history-panel" },
				decEl("div", { style: { display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" } },
					decBtn("刷新历史", load, { testid: "decoder-history-refresh" }),
					decBtn("打开输出目录", async () => {
						try { const r = await rpcCall(DECODER_RPC_ENDPOINT, DECODER_METHODS.openDir, withApp({}), 10000); setNotice({ ok: Boolean(r.opened), text: r.message || r.dir || "" }); }
						catch (err) { setNotice({ ok: false, text: err instanceof Error ? err.message : String(err) }); }
					}, { testid: "decoder-open-dir" }),
					data ? decEl("span", { style: { fontSize: "12px", opacity: 0.85 } }, `共 ${data.summary?.total ?? 0} 条（成功 ${data.summary?.ok ?? 0} / 失败 ${data.summary?.failed ?? 0}）｜目录文件 ${decFmtSize(data.summary?.dirBytes)}｜回收区 ${decFmtSize(data.summary?.trashBytes)}`) : null
				),
				data?.outDir ? decEl("p", { className: "imqb-cfg-hint", style: { margin: "4px 0" } }, `输出目录：${data.outDir}`) : null,
				decNotice(notice),
				decEl("div", { style: { padding: "10px", borderRadius: "8px", border: "1px dashed rgba(0,0,0,0.18)" } },
					decEl("div", { style: { fontWeight: 600, fontSize: "12.5px", marginBottom: "6px" } }, "按天数 / 容量清理旧转换产物（只处理本输出目录直属产物，绝不动你的原始文件）"),
					decEl("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "8px" } },
						decField("cl-d", "超过多少天未使用（天）", decInput("dec-cl-days", days, setDays, "30")),
						decField("cl-m", "目录容量上限（MB，0=不限）", decInput("dec-cl-mb", maxMb, setMaxMb, "0"))
					),
					cleanErr ? decEl("p", { className: "imqb-cfg-hint", style: { color: "#e03131", fontWeight: 600 } }, cleanErr) : null,
					decEl("div", { style: { display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center", marginTop: "6px" } },
						decBtn("先预览可清理项（只读）", previewClean, { disabled: busy, testid: "decoder-cleanup-preview" }),
						decBtn(confirmPurge ? "再次点击确认：彻底删除回收区文件" : "彻底清空回收区（二次确认）", async () => {
							if (!confirmPurge) { setConfirmPurge(true); return; }
							setConfirmPurge(false); setBusy(true);
							try { const r = await rpcCall(DECODER_RPC_ENDPOINT, DECODER_METHODS.cleanup, withApp({ purgeTrash: true, confirmed: true }), 30000); setNotice({ ok: Boolean(r.ok), text: r.message || r.error || "" }); await load(); }
							catch (err) { setNotice({ ok: false, text: err instanceof Error ? err.message : String(err) }); }
							finally { setBusy(false); }
						}),
						decBtn(confirmClear ? "再次点击确认：清空历史记录列表" : "清空历史记录（不删文件）", async () => {
							if (!confirmClear) { setConfirmClear(true); return; }
							setConfirmClear(false);
							try { const r = await rpcCall(DECODER_RPC_ENDPOINT, DECODER_METHODS.historyClear, withApp({ confirmed: true }), 20000); setNotice({ ok: true, text: r.message || "已清空" }); await load(); }
							catch (err) { setNotice({ ok: false, text: err instanceof Error ? err.message : String(err) }); }
						})
					),
					cleanCandBox
				),
				historyList
			);
		}

		function DecoderDedupePanel({ appId }) {
			const [scope, setScope] = (0, react.useState)("outputs");
			const [customDir, setCustomDir] = (0, react.useState)("");
			const [minKb, setMinKb] = (0, react.useState)("1");
			const [incSim, setIncSim] = (0, react.useState)(false);
			const [scan, setScan] = (0, react.useState)(null);
			const [checked, setChecked] = (0, react.useState)(new Set());
			const [confirmClean, setConfirmClean] = (0, react.useState)(false);
			const [busy, setBusy] = (0, react.useState)(false);
			const [notice, setNotice] = (0, react.useState)(null);
			const withApp = (p) => appId ? { ...p, appId } : p;

			const runScan = async (silent = false) => {
				if (minKb && (!/^\d+$/.test(minKb))) { setNotice({ ok: false, text: "最小文件大小（KB）请填非负整数" }); return; }
				setBusy(true); if (!silent) setNotice(null); setChecked(new Set()); setConfirmClean(false);
				try {
					const r = await rpcCall(DECODER_RPC_ENDPOINT, DECODER_METHODS.dedupe, withApp({ action: "scan", scope, dir: customDir, minKB: Number(minKb) || 0, includeSimilar: incSim }), 120000);
					setScan(r);
					if (!silent) setNotice({ ok: true, text: `扫描完成（只读，未移动任何文件）：共扫描 ${r.scannedFiles} 个文件，发现完全重复 ${r.groups.length} 组、相似图片 ${r.similarGroups.length} 组。请勾选需要清理的副本。` });
				} catch (err) { setNotice({ ok: false, text: `扫描失败：${err instanceof Error ? err.message : String(err)}` }); }
				finally { setBusy(false); }
			};
			const toggleOne = (p, on) => {
				const next = new Set(checked);
				if (on) next.add(p); else next.delete(p);
				setChecked(next); setConfirmClean(false);
			};
			const exactDupPaths = (scan?.groups || []).flatMap((g) => g.duplicates || []);

			const runClean = async () => {
				setBusy(true);
				try {
					const r = await rpcCall(DECODER_RPC_ENDPOINT, DECODER_METHODS.dedupe, withApp({ action: "clean", paths: [...checked], confirmed: true }), 60000);
					const cleanMsg = `✅ ${r.message}（隔离区目录：${r.quarantineDir}）${r.skippedCount ? `；跳过 ${r.skippedCount} 个：` + r.skipped.map((s) => s.reason).join("；") : ""}`;
					setChecked(new Set()); setConfirmClean(false);
					await runScan(true);
					setNotice({ ok: true, text: cleanMsg });
				} catch (err) { setNotice({ ok: false, text: err instanceof Error ? err.message : String(err) }); }
				finally { setBusy(false); }
			};

			const renderDupRow = (p, sizeLabel, isSim) => decEl("label", { key: p, style: { display: "flex", alignItems: "flex-start", gap: "6px", fontSize: "12px", padding: "3px 0", cursor: "pointer", wordBreak: "break-all" } },
				decEl("input", { type: "checkbox", checked: checked.has(p), onChange: (e) => toggleOne(p, e.target.checked), style: { marginTop: "3px" } }),
				decEl("span", null, `${isSim ? "🟡 相似副本" : "🟠 重复副本"}：${p}${sizeLabel ? `（${sizeLabel}）` : ""}`));

			const exactBoxes = (scan?.groups || []).map((g, i) => decEl("div", { key: "g-" + i, style: { padding: "8px", marginBottom: "6px", borderRadius: "6px", background: "rgba(0,0,0,0.03)" } },
				decEl("div", { style: { fontWeight: 600, wordBreak: "break-all" } }, `🟢 保留：${g.keep}（${decFmtSize(g.size)}）`),
				...(g.duplicates || []).map((d) => renderDupRow(d, null, false))
			));
			const simBoxes = (scan?.similarGroups || []).map((g, i) => decEl("div", { key: "sim-" + i, style: { marginTop: "6px", paddingTop: "6px", borderTop: "1px dashed rgba(0,0,0,0.1)" } },
				decEl("div", { style: { wordBreak: "break-all" } }, `参考保留：${g.keep}`),
				...(g.duplicates || []).map((d) => renderDupRow(d, null, true))
			));
			const cleanBar = checked.size > 0 ? decEl("div", { style: { marginTop: "8px", padding: "8px", borderRadius: "6px", background: "rgba(224,49,49,0.06)" } },
				!confirmClean
					? decBtn(`清理已勾选的 ${checked.size} 个副本（移入隔离区，可还原）`, () => setConfirmClean(true), { primary: true, testid: "decoder-dedupe-clean-step1" })
					: decEl("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" } },
						decEl("strong", { style: { fontSize: "12px", color: "#c92a2a" } }, `最后确认：把 ${checked.size} 个副本移入隔离区？保留项绝不动，可随时还原。`),
						decBtn("确认移入隔离区", runClean, { primary: true, disabled: busy, testid: "decoder-dedupe-clean-confirm" }),
						decBtn("取消", () => setConfirmClean(false))
					)
			) : null;
			const scanResultBox = scan ? decEl("div", { style: { fontSize: "12px" } },
				decEl("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", margin: "6px 0" } },
					decEl("span", { style: { fontWeight: 600 } }, `已勾选 ${checked.size} 个文件`),
					decBtn("一键勾选全部完全重复副本（不含保留项/相似图）", () => { setChecked(new Set(exactDupPaths)); setConfirmClean(false); }),
					decBtn("清空勾选", () => { setChecked(new Set()); setConfirmClean(false); }),
					decBtn("还原最近一批到原位置", async () => {
						try { const r = await rpcCall(DECODER_RPC_ENDPOINT, DECODER_METHODS.dedupe, withApp({ action: "restore", confirmed: true }), 60000); setNotice({ ok: true, text: `已还原 ${r.restoredCount || 0} 个文件到原目录${r.skippedCount ? `（跳过 ${r.skippedCount} 个）` : ""}` }); await runScan(true); }
						catch (err) { setNotice({ ok: false, text: err instanceof Error ? err.message : String(err) }); }
					})
				),
				(!scan.groups.length && !scan.similarGroups.length) ? decEl("p", { className: "imqb-cfg-hint" }, "未发现重复文件或相似图片。") : null,
				...exactBoxes,
				scan.similarGroups?.length ? decEl("div", { style: { padding: "8px", borderRadius: "6px", border: "1px solid rgba(240,140,0,0.45)", background: "rgba(240,140,0,0.06)" } },
					decEl("div", { style: { fontWeight: 600, color: "#b25d00" } }, "相似图片分组（仅供参考，可能是内容不同的表情图，未确认前不要勾）"),
					...simBoxes
				) : null,
				cleanBar
			) : null;
			return decEl("div", { className: "imqb-stk", "data-testid": "decoder-dedupe-panel" },
				decEl("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "8px" } },
					decField("dd-sc", "查重范围（限当前机器人目录内）", decSelect("dec-dd-scope", scope, [["outputs", "解码器输出目录"], ["downloads", "机器人下载目录"], ["workspace", "工作区目录"], ["stickers", "表情包库目录"], ["data", "机器人数据目录"], ["custom", "自定义子目录（须在允许目录内）"]], setScope)),
					decField("dd-mb", "最小文件（KB，默认 1）", decInput("dec-dd-min", minKb, setMinKb, "1"))
				),
				scope === "custom" ? decField("dd-dir", "自定义子目录路径", decInput("dec-dd-dir", customDir, setCustomDir, "必须位于当前机器人工作区 / 下载 / 数据 / 输出目录内")) : null,
				decEl("label", { style: { display: "flex", alignItems: "center", gap: "6px", fontSize: "12px" } },
					decEl("input", { type: "checkbox", checked: incSim, onChange: (e) => setIncSim(e.target.checked) }),
					"同时检测相似图片（感知哈希 dHash；相似图可能是不同表情包，默认不勾选、需人工核对）"
				),
				decBtn(busy ? "扫描中（大目录请稍候）…" : "开始扫描（只读，绝不删改文件）", runScan, { primary: true, disabled: busy, testid: "decoder-dedupe-scan" }),
				decNotice(notice),
				scanResultBox
			);
		}

		/** v0.51.0：运行环境与依赖面板 */
		function DependenciesPanel({ appId }) {
			const [catalog, setCatalog] = (0, react.useState)(null);
			const [loading, setLoading] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)(null);
			const [notice, setNotice] = (0, react.useState)(null);
			const [modal, setModal] = (0, react.useState)(null);
			const [busy, setBusy] = (0, react.useState)(false);
			const [installError, setInstallError] = (0, react.useState)(null);
			const [copied, setCopied] = (0, react.useState)(false);
			const load = (0, react.useCallback)(async (announce = false) => {
				setLoading(true); setError(null);
				try {
					const r = await rpcCall(DIAG_RPC_ENDPOINT, DEPS_METHODS.list, appId ? { appId } : {}, 6e4);
					setCatalog(r);
					if (typeof window !== "undefined") window.dispatchEvent(new Event("imqb-deps-updated"));
					if (announce) setNotice(`已重新检测：${r?.summary?.ready ?? 0}/${r?.summary?.total ?? 0} 项已就绪`);
				} catch (cause) {
					setError(cause instanceof Error ? cause.message : String(cause));
				} finally { setLoading(false); }
			}, [appId]);
			(0, react.useEffect)(() => { void load(false); }, [load]);
			const openModal = (item) => {
				setModal({ item, autoExec: Boolean(item.installer && (item.installer.canAutoExec === true || item.installer.type === "npm" || item.installer.type === "pip")) });
				setInstallError(null); setCopied(false);
			};
			const closeModal = () => { if (!busy) { setModal(null); setInstallError(null); } };
			const confirmInstall = async () => {
				if (!modal?.item || busy) return;
				setBusy(true); setInstallError(null);
				try {
					const r = await rpcCall(DIAG_RPC_ENDPOINT, DEPS_METHODS.install, { id: modal.item.id, confirmed: true, ...(appId ? { appId } : {}) }, 2.6e5);
					if (r?.catalog) setCatalog(r.catalog);
					setNotice(`${modal.item.name}：${r?.detail || "安装完成"}${r?.output ? `（${r.output}）` : ""}`);
					setModal(null);
					if (typeof window !== "undefined") window.dispatchEvent(new Event("imqb-deps-updated"));
					if (!r?.catalog) await load(false);
				} catch (cause) {
					const raw = cause instanceof Error ? cause.message : String(cause);
					setInstallError(/invalid server-response|connection:|network error|failed to fetch|timeout/i.test(raw) ? "设置页后台连接中断或等待超时（安装可能仍在后台进行）。请先点「重新检测」查看状态；若仍显示待安装，再重试一次。" : raw);
				} finally { setBusy(false); }
			};
			const copyCommand = async () => {
				const cmd = modal?.item?.installer?.command || "";
				const guide = modal?.item?.installer?.guide || "";
				const textToCopy = guide ? `${cmd}\n提示：${guide}` : cmd;
				if (!cmd) return;
				try {
					if (navigator?.clipboard?.writeText) await navigator.clipboard.writeText(textToCopy);
					else throw new Error("clipboard unavailable");
					setCopied(true);
				} catch {
					const ta = document.createElement("textarea");
					ta.value = textToCopy; ta.style.position = "fixed"; ta.style.opacity = "0";
					document.body.appendChild(ta); ta.select();
					try { document.execCommand("copy"); setCopied(true); } catch { /* ignore */ }
					ta.remove();
				}
			};
			const kindLabel = (kind) => kind === "bundled" ? "已内置" : kind === "external" ? "外部安装/兜底" : kind === "service" ? "第三方服务" : String(kind || "");
			const statusLabel = (status) => status === "ready" ? "已就绪" : status === "missing" ? "未就绪" : status === "unconfigured" ? "待配置" : String(status || "");
			const summary = catalog?.summary || {};
			const modalItem = modal?.item;
			const modalItems = modalItem ? [{
				name: modalItem.name,
				what: modalItem.name + (modalItem.installer?.packages?.length ? `（${modalItem.installer.packages.join("、")}）` : ""),
				why: `${modalItem.why} 影响功能：${(modalItem.requiredBy || []).join("、")}。`,
				impact: modalItem.impact || "",
				command: modalItem.installer?.command || "",
				guide: modalItem.installer?.guide || ""
			}] : [];
			const renderDepCard = (item) => {
				const canAuto = Boolean(item.installer && item.installer.canAutoExec === true);
				const isManual = Boolean(item.installer && item.installer.type === "manual");
				const showAction = Boolean(item.installer) && item.status === "missing";
				const actionLabel = canAuto ? (item.installer.type === "chrome" || item.installer.type === "rclone" ? "自动下载…" : "安装…") : "处理步骤…";
				const action = showAction ? (0, react.createElement)("button", {
					type: "button",
					className: "imqb-dep-btn" + (item.status === "missing" && canAuto ? " imqb-dep-btn--primary" : ""),
					"data-dep-action": canAuto ? "install" : "manual",
					"data-dep-id": item.id,
					onClick: () => openModal(item)
				}, actionLabel) : null;
				const hint = item.kind === "bundled"
					? (item.status === "ready"
						? (0, react.createElement)("span", { className: "imqb-dep-meta" }, "已内置，无需操作，随插件可用")
						: (0, react.createElement)("span", { className: "imqb-dep-meta" }, "内置项随插件提供：刚安装/升级过请先彻底重启 DSH，再点上方「重新检测」刷新状态"))
					: (!item.installer && item.status === "unconfigured"
						? (0, react.createElement)("span", { className: "imqb-dep-meta" }, "请在对应设置中配置（不会安装任何程序）")
						: (item.status === "ready" ? (0, react.createElement)("span", { className: "imqb-dep-meta" }, "已就绪，无需操作") : null));
				return (0, react.createElement)("div", {
					className: "imqb-dep-card",
					key: item.id,
					"data-dep-id": item.id,
					"data-dep-status": item.status,
					"data-dep-kind": item.kind
				},
				(0, react.createElement)("span", { className: "imqb-dep-dot", "aria-hidden": true }),
				(0, react.createElement)("div", { className: "imqb-dep-main" },
					(0, react.createElement)("div", { className: "imqb-dep-head" },
						(0, react.createElement)("span", { className: "imqb-dep-name" }, item.name),
						(0, react.createElement)("span", { className: "imqb-dep-badge is-" + item.kind }, kindLabel(item.kind)),
						item.optional ? (0, react.createElement)("span", { className: "imqb-dep-badge is-optional" }, "可选") : null,
						(0, react.createElement)("span", { className: "imqb-dep-status is-" + item.status }, statusLabel(item.status))),
					(0, react.createElement)("div", { className: "imqb-dep-detail" }, item.detail || ""),
					(0, react.createElement)("div", { className: "imqb-dep-meta" }, `影响功能：${(item.requiredBy || []).join("、")}｜${item.why}`),
					(0, react.createElement)("div", { className: "imqb-dep-actions" }, action, hint)));
			};
			const renderGroup = (group) => (0, react.createElement)("div", { className: "imqb-deps-group", key: group.id, "data-dep-group": group.id },
				(0, react.createElement)("div", { className: "imqb-deps-group-head" },
					(0, react.createElement)("h4", { className: "imqb-deps-group-title" }, group.title),
					(0, react.createElement)("span", { className: "imqb-deps-group-sub" }, group.subtitle)),
				(0, react.createElement)("div", { className: "imqb-deps-list" },
					...(catalog.items || []).filter((it) => it.group === group.id).map(renderDepCard)));
			const modalNode = modal ? (0, react.createElement)(ConfirmInstallDialog, {
				title: (modal.autoExec ? "确认自动准备 " : "处理步骤：") + (modalItem?.name || ""),
				items: modalItems,
				autoExec: Boolean(modal.autoExec),
				busy,
				error: installError,
				onCancel: closeModal,
				onConfirm: confirmInstall,
				onCopy: copyCommand,
				copied
			}) : null;
			const refreshButton = (0, react.createElement)("button", { type: "button", className: "imqb-dep-btn", disabled: loading, "data-testid": "deps-refresh", onClick: () => { void load(true); } }, loading ? "检测中…" : "重新检测");
			const toolbar = (0, react.createElement)("div", { className: "imqb-deps-toolbar" },
				(0, react.createElement)("p", { className: "imqb-cfg-hint", style: { margin: 0, flex: 1, minWidth: "240px" } }, "格式转换、OCR、语音合成、文档处理等纯 JS/WASM 能力已全部内置；FFmpeg / FFprobe 已按要求改为外部安装（需自行安装，插件自动探测并给中文指引），不再随插件分发；不需要安装 pandoc / ImageMagick / Python 库。视频渲染浏览器、rclone 网盘仍是在你点「自动下载…」并确认后由插件下载到托管目录的自动准备兜底；第三方服务按需配置。"),
				refreshButton);
			if (catalog === null) {
				return (0, react.createElement)("div", { className: "imqb-deps", "data-testid": "deps-panel" },
					toolbar,
					error ? (0, react.createElement)("p", { className: "imqb-stk-notice imqb-stk-notice-err", role: "alert" }, `依赖检测失败：${error}`) : null,
					loading ? (0, react.createElement)("p", { className: "imqb-stk-empty" }, "正在逐项检测内置组件、外部安装与自动准备兜底、第三方服务…") : null,
					modalNode);
			}
			const statsNode = (0, react.createElement)("div", { className: "imqb-deps-stats", "data-testid": "deps-stats" },
				(0, react.createElement)("div", { className: "imqb-deps-stat is-ready" }, (0, react.createElement)("span", { className: "imqb-deps-stat-num" }, summary.ready ?? 0), (0, react.createElement)("span", { className: "imqb-deps-stat-label" }, "已就绪")),
				(0, react.createElement)("div", { className: "imqb-deps-stat is-missing" }, (0, react.createElement)("span", { className: "imqb-deps-stat-num" }, summary.missing ?? 0), (0, react.createElement)("span", { className: "imqb-deps-stat-label" }, "未就绪（可选兜底/缺失）")),
				(0, react.createElement)("div", { className: "imqb-deps-stat is-unconfigured" }, (0, react.createElement)("span", { className: "imqb-deps-stat-num" }, summary.unconfigured ?? 0), (0, react.createElement)("span", { className: "imqb-deps-stat-label" }, "待配置（第三方服务）")),
				(0, react.createElement)("div", { className: "imqb-deps-stat" }, (0, react.createElement)("span", { className: "imqb-deps-stat-num" }, summary.total ?? 0), (0, react.createElement)("span", { className: "imqb-deps-stat-label" }, "依赖总数")));
			const metaLine = (0, react.createElement)("p", { className: "imqb-cfg-hint", style: { margin: 0 } }, `检测时间 ${new Date(catalog.generatedAt || Date.now()).toLocaleString("zh-CN", { hour12: false })}｜已内置 ${summary.bundled ?? 0} 项 · 外部安装与自动准备兜底 ${summary.external ?? 0} 项 · 第三方服务 ${summary.service ?? 0} 项`);
			return (0, react.createElement)("div", { className: "imqb-deps", "data-testid": "deps-panel" },
				toolbar,
				error ? (0, react.createElement)("p", { className: "imqb-stk-notice imqb-stk-notice-err", role: "alert" }, `依赖检测失败：${error}`) : null,
				notice ? (0, react.createElement)("p", { className: "imqb-stk-notice", role: "status" }, notice) : null,
				statsNode,
				metaLine,
				(0, react.createElement)(react.Fragment, null, ...(catalog.groups || []).map(renderGroup)),
				modalNode);
		}
		function DiagnosticsPanel({ appId }) {
			const [res, setRes] = (0, react.useState)(null);
			const [exportInfo, setExportInfo] = (0, react.useState)(null);
			const [exportError, setExportError] = (0, react.useState)(null);
			const [loading, setLoading] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)(null);
			const run = (0, react.useCallback)(async () => {
				setLoading(true);
				setError(null);
				try {
					const r = await rpcCall(DIAG_RPC_ENDPOINT, "diag.check", appId ? { appId } : {}, 6e4);
					setRes(r);
				} catch (err) {
					setError(err instanceof Error ? err.message : String(err));
			} finally { setLoading(false); }
		}, [appId]);
		(0, react.useEffect)(() => { run(); }, [run]);
			const colorOf = (status) => status === "ok" ? "#2f9e44" : status === "warn" ? "#e8a33d" : status === "fail" ? "#e03131" : "#8a8f98";
			const labelOf = (status) => status === "ok" ? "正常" : status === "warn" ? "注意" : status === "fail" ? "缺失" : "信息";
			return (0, react.createElement)("div", { className: "imqb-stk" },
				(0, react.createElement)("div", { className: "imqb-stk-batchbar" },
					(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", onClick: run, disabled: loading }, loading ? "检测中…" : "重新检测"),
					(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", onClick: async () => {
						setExportError(null); setExportInfo(null);
						try {
							const r = await rpcCall(DIAG_RPC_ENDPOINT, "diag.export", { ...(appId ? { appId } : {}), skipProbe: true }, 6e4);
							setExportInfo(r);
						} catch (err) { setExportError(err instanceof Error ? err.message : String(err)); }
					} }, "导出诊断包（zip）")),
				exportError ? (0, react.createElement)("p", { className: "imqb-stk-notice imqb-stk-notice-err", role: "alert" }, `诊断包导出失败：${exportError}`) : null,
				exportInfo ? (0, react.createElement)("p", { className: "imqb-cfg-hint" }, `已导出：${exportInfo.path}（${Math.max(1, Math.round((exportInfo.bytes || 0) / 1024))} KB，含 ${(exportInfo.entries || []).join(" / ")}；配置已脱敏，可直接发给开发者排查）`) : null,
				error === null ? null : (0, react.createElement)("p", { className: "imqb-stk-notice imqb-stk-notice-err", role: "alert" }, `诊断请求失败：${error}（可能是插件版本较旧或尚未重启宿主）`),
				res === null ? (loading ? (0, react.createElement)("p", { className: "imqb-stk-empty" }, "正在检测外部 FFmpeg / Python 与各模块配置…") : null) : (0, react.createElement)("ul", { className: "imqb-mem-list" }, ...(res.items || []).map((it) => (0, react.createElement)("li", { className: "imqb-mem-item", key: it.id },
					(0, react.createElement)("div", { className: "imqb-mem-meta" },
						(0, react.createElement)("span", { className: "imqb-mem-tag", style: { color: colorOf(it.status), borderColor: colorOf(it.status) } }, labelOf(it.status)),
						(0, react.createElement)("strong", null, it.label)),
					(0, react.createElement)("div", { className: "imqb-mem-content" }, it.detail || ""),
					it.hint ? (0, react.createElement)("p", { className: "imqb-cfg-hint", style: { margin: "4px 0 0" } }, `建议：${it.hint}`) : null))),
				res === null ? null : (0, react.createElement)("p", { className: "imqb-cfg-hint" }, `插件 v${res.version || PLUGIN_VERSION}｜检测时间 ${new Date(res.generatedAt || Date.now()).toLocaleString("zh-CN", { hour12: false })}`));
		}
		/**
		* v0.22.0：统一模型库面板。
		* 每个分类一行：分类名居左、「＋」添加按钮居右；下方列表展示该分类已添加的模型（名称 + 提供方/模型 + 删除）。
		* 所有改动先写入设置页草稿，点底部「保存配置」后生效；不同机器人的模型库各自独立。
		*/
		/**
		* v0.24.0：模型引用选择器——按 DSH 原生模型选择器的样式（圆角面板 + 顶部搜索 + 按提供方分组 + 选中勾），
		* 替代浏览器原生 datalist 的丑陋下拉。面板圆角与本表单输入框一致。
		*/
		function ModelRefPicker({ categoryLabel, value, catalog, busy, onChange, onSubmit, onCancel }) {
			const [open, setOpen] = (0, react.useState)(false);
			const [query, setQuery] = (0, react.useState)("");
			const [active, setActive] = (0, react.useState)(-1);
			const rootRef = (0, react.useRef)(null);
			const searchRef = (0, react.useRef)(null);
			const listRef = (0, react.useRef)(null);
			useDismissOnOutsidePointer(rootRef, open, setOpen);
			const options = (0, react.useMemo)(() => {
				const list = Array.isArray(catalog) ? catalog.filter((o) => o && typeof o.value === "string") : [];
				const q = query.trim().toLowerCase();
				return q === "" ? list : list.filter((o) => `${o.label || ""} ${o.value} ${o.hint || ""} ${o.group || ""}`.toLowerCase().includes(q));
			}, [catalog, query]);
			// 按提供方分组（保持原始顺序）
			const groups = (0, react.useMemo)(() => {
				const out = [];
				const map = new Map();
				for (const option of options) {
					const provider = String(option.group || option.value.split("/")[0] || "");
					if (!map.has(provider)) {
						const group = { provider, items: [] };
						map.set(provider, group);
						out.push(group);
					}
					map.get(provider).items.push(option);
				}
				return out;
			}, [options]);
			const flat = (0, react.useMemo)(() => groups.flatMap((g) => g.items), [groups]);
			(0, react.useEffect)(() => {
				if (!open) { setActive(-1); return; }
				const selected = flat.findIndex((o) => o.value === value);
				setActive(selected >= 0 ? selected : (flat.length > 0 ? 0 : -1));
				setTimeout(() => { searchRef.current?.focus(); }, 0);
			}, [open]);
			(0, react.useEffect)(() => {
				if (!open) return;
				setActive((cur) => (cur >= flat.length ? (flat.length > 0 ? 0 : -1) : cur));
			}, [query, flat.length]);
			(0, react.useEffect)(() => {
				if (!open || active < 0) return;
				listRef.current?.querySelector("[data-active=\"true\"]")?.scrollIntoView({ block: "nearest" });
			}, [open, active]);
			const choose = (option) => {
				onChange(option.value);
				setQuery("");
				setOpen(false);
			};
			const onKeyDown = (event) => {
				if (event.key === "ArrowDown") {
					event.preventDefault();
					if (!open) { setOpen(true); return; }
					setActive((cur) => flat.length === 0 ? -1 : (cur + 1 + flat.length) % flat.length);
				} else if (event.key === "ArrowUp") {
					event.preventDefault();
					if (!open) { setOpen(true); return; }
					setActive((cur) => flat.length === 0 ? -1 : (cur - 1 + flat.length) % flat.length);
				} else if (event.key === "Enter") {
					event.preventDefault();
					if (open && active >= 0 && flat[active]) choose(flat[active]);
					else if (open && query.trim() !== "") setOpen(false);
					else onSubmit();
				} else if (event.key === "Escape") {
					if (open) { event.preventDefault(); setOpen(false); }
					else onCancel();
				}
			};
			let flatIndex = -1;
			return (0, react.createElement)("div", { className: "imqb-modelref", ref: rootRef },
				(0, react.createElement)("input", {
					type: "text",
					className: "imqb-modelcat-input imqb-modelref-input",
					value,
					placeholder: "模型引用：提供方/模型，如 deepseek/deepseek-chat",
					"aria-label": `${categoryLabel}模型引用`,
					"aria-expanded": open,
					"aria-autocomplete": "list",
					role: "combobox",
					autoComplete: "off",
					disabled: busy,
					onFocus: () => setOpen(true),
					onClick: () => setOpen(true),
					onChange: (event) => { onChange(event.currentTarget.value); setOpen(true); setQuery(""); },
					onKeyDown
				}),
				open ? (0, react.createElement)("div", { className: "imqb-modelref-menu", role: "listbox", ref: listRef },
					(0, react.createElement)("input", {
						type: "text",
						className: "imqb-modelref-search",
						ref: searchRef,
						value: query,
						placeholder: "搜索模型...",
						"aria-label": "搜索模型",
						onClick: (event) => event.stopPropagation(),
						onChange: (event) => { setQuery(event.currentTarget.value); setOpen(true); },
						onKeyDown
					}),
					flat.length === 0 ? (0, react.createElement)("div", { className: "imqb-modelref-empty" },
						(catalog || []).length === 0 ? "暂无可选模型，可直接输入「提供方/模型」" : "没有匹配的模型") : null,
					...groups.flatMap((group) => [
						(0, react.createElement)("div", { className: "imqb-modelref-group", key: "g-" + group.provider }, group.provider),
						...group.items.map((option) => {
							flatIndex += 1;
							const idx = flatIndex;
							const selected = option.value === value;
							return (0, react.createElement)("button", {
								type: "button",
								key: option.value,
								className: "imqb-modelref-option",
								role: "option",
								"aria-selected": selected,
								"data-active": idx === active ? "true" : void 0,
								disabled: busy,
								title: option.value,
								onMouseEnter: () => setActive(idx),
								onMouseDown: (event) => { event.preventDefault(); choose(option); }
							},
							(0, react.createElement)("span", { className: "imqb-modelref-option-label" }, option.label || option.value.split("/").slice(1).join("/") || option.value),
							selected ? (0, react.createElement)("span", { className: "imqb-modelref-check", "aria-hidden": true }, "✓")
								: (option.hint && option.hint !== option.value ? (0, react.createElement)("span", { className: "imqb-modelref-option-sub" }, option.value) : null));
						})
					])) : null);
		}
		function ModelRegistryPanel({
			registry, catalogOptions, busy, onChange,
			visionEnabled, onVisionEnabledChange,
			visionRef, onVisionRefChange, visionRegistryChoices,
			stickerLabelRef, onStickerLabelRefChange,
			llmModelChoices,
			repairRef, onRepairRefChange,
			aiJobsRef, onAiJobsRefChange,
			translateRef, onTranslateRefChange
		}) {
			const [addingCategory, setAddingCategory] = (0, react.useState)(null);
			const [draftName, setDraftName] = (0, react.useState)("");
			const [draftRef, setDraftRef] = (0, react.useState)("");
			const [draftError, setDraftError] = (0, react.useState)("");
			const safeRegistry = normalizeModelRegistryDraft(registry);
			const catalog = Array.isArray(catalogOptions) ? catalogOptions : [];
			const openAdd = (categoryId) => {
				setAddingCategory(categoryId);
				setDraftName("");
				setDraftRef("");
				setDraftError("");
			};
			const closeAdd = () => {
				setAddingCategory(null);
				setDraftError("");
			};
			const submitAdd = (categoryId) => {
				const ref = draftRef.trim();
				const slash = ref.indexOf("/");
				const provider = slash > 0 ? ref.slice(0, slash).trim() : "";
				const model = slash > 0 ? ref.slice(slash + 1).trim() : "";
				if (provider === "" || model === "") {
					setDraftError("模型引用请写成「提供方/模型」，例如 deepseek/deepseek-chat");
					return;
				}
				const current = Array.isArray(safeRegistry[categoryId]) ? safeRegistry[categoryId] : [];
				if (current.some((item) => item.provider === provider && item.model === model)) {
					setDraftError("该模型已在当前分类中，无需重复添加");
					return;
				}
				const name = draftName.trim() || `${provider}/${model}`;
				const item = {
					id: `model_${categoryId}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
					name,
					provider,
					model
				};
				const next = { ...safeRegistry };
				for (const category of MODEL_REGISTRY_CATEGORIES) if (!Array.isArray(next[category.id])) next[category.id] = [];
				next[categoryId] = [...current, item];
				// 重新手动添加同分类模型时，取消之前的隐藏标记
				next.hidden = (Array.isArray(next.hidden) ? next.hidden : []).filter((key) => key !== `${categoryId}|${provider}/${model}`);
				onChange(next);
				closeAdd();
			};
			const removeItem = (categoryId, itemId) => {
				const current = Array.isArray(safeRegistry[categoryId]) ? safeRegistry[categoryId] : [];
				const removed = current.find((item) => item.id === itemId);
				const next = { ...safeRegistry };
				for (const category of MODEL_REGISTRY_CATEGORIES) if (!Array.isArray(next[category.id])) next[category.id] = [];
				next[categoryId] = current.filter((item) => item.id !== itemId);
				// v0.29.0：记录删除过的模型（分类|provider/model），避免自动补回「当前使用中」的模型导致删除无效
				const hidden = Array.isArray(next.hidden) ? next.hidden.slice() : [];
				if (removed) {
					const key = `${categoryId}|${removed.provider}/${removed.model}`;
					if (!hidden.includes(key)) hidden.push(key);
				}
				next.hidden = hidden;
				onChange(next);
			};
			return (0, react.createElement)("div", { className: "imqb-modelreg" }, ...MODEL_REGISTRY_CATEGORIES.map((category) => {
				const items = Array.isArray(safeRegistry[category.id]) ? safeRegistry[category.id] : [];
				const adding = addingCategory === category.id;
				return (0, react.createElement)("section", {
					key: category.id,
					className: "imqb-modelcat",
					"data-category": category.id
				},
				(0, react.createElement)("div", { className: "imqb-modelcat-head" },
					(0, react.createElement)("div", { className: "imqb-modelcat-heading" },
						(0, react.createElement)("span", { className: "imqb-modelcat-title" }, category.label),
						(0, react.createElement)("span", { className: "imqb-modelcat-count" }, `${items.length} 个`),
						(0, react.createElement)("span", { className: "imqb-modelcat-hint" }, category.hint)),
					(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
						type: "button",
						variant: "outline",
						size: "sm",
						className: "imqb-modelcat-add",
						title: `添加${category.label}`,
						"aria-label": `添加${category.label}`,
						disabled: busy,
						onClick: () => adding ? closeAdd() : openAdd(category.id)
					}, "＋")),
				adding ? (0, react.createElement)("div", { className: "imqb-modelcat-form" },
					(0, react.createElement)("div", { className: "imqb-modelcat-formrow" },
						(0, react.createElement)("input", {
							type: "text",
							className: "imqb-modelcat-input",
							value: draftName,
							placeholder: "显示名称（选填）",
							"aria-label": `${category.label}显示名称`,
							disabled: busy,
							onChange: (event) => setDraftName(event.currentTarget.value)
						}),
						(0, react.createElement)(ModelRefPicker, {
							categoryLabel: category.label,
							value: draftRef,
							catalog,
							busy,
							onChange: (nextValue) => {
								setDraftRef(nextValue);
								if (draftError !== "") setDraftError("");
							},
							onSubmit: () => submitAdd(category.id),
							onCancel: closeAdd
						})),
					(0, react.createElement)("div", { className: "imqb-modelcat-formactions" },
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							type: "button", variant: "primary", size: "sm", disabled: busy || draftRef.trim() === "", onClick: () => submitAdd(category.id)
						}, "添加"),
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							type: "button", variant: "ghost", size: "sm", disabled: busy, onClick: closeAdd
						}, "取消")),
					draftError !== "" ? (0, react.createElement)("p", { className: "imqb-modelcat-error", role: "alert" }, draftError) : null) : null,
				items.length === 0 ? (0, react.createElement)("p", { className: "imqb-modelcat-empty" }, "还没有添加模型，点击右侧「＋」添加") : (0, react.createElement)("div", { className: "imqb-modelcat-list" }, ...items.map((item) => (0, react.createElement)("div", {
					key: item.id,
					className: "imqb-modelcat-item"
				},
				(0, react.createElement)("div", { className: "imqb-modelcat-item-main" },
					(0, react.createElement)("span", { className: "imqb-modelcat-item-name" }, item.name || `${item.provider}/${item.model}`),
					(0, react.createElement)("span", { className: "imqb-modelcat-item-ref" }, `${item.provider}/${item.model}`)),
				(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					type: "button", variant: "ghost", size: "sm", className: "imqb-modelcat-remove", disabled: busy,
					"aria-label": `删除模型 ${item.name || item.provider + "/" + item.model}`,
					onClick: () => removeItem(category.id, item.id)
				}, "删除")))),
				// v0.32.0：视觉理解开关从「图片与文件」挪到「模型与提示词 → 图片模型」分支下方
				// v0.35.0：所有功能模型选择统一收拢到「模型与提示词 → 统一模型库」对应分类分支下，不再散落在各主题里
				category.id === "vision" ? (0, react.createElement)("div", { className: "imqb-modelcat-vision", key: "vision-role-options" },
					(0, react.createElement)(CfgSwitch, {
						label: "启用视觉理解",
						checked: visionEnabled === true,
						onChange: onVisionEnabledChange,
						help: "开启后机器人可以理解 QQ 消息里的图片；视觉模型在下方从「图片模型」里选择。"
					}),
					(0, react.createElement)(ComboboxField, {
						id: "imqq-vision-model",
						label: "视觉模型",
						value: visionRef,
						placeholder: "从统一模型库 → 图片模型选择",
						options: visionRegistryChoices || [],
						loading: false,
						disabled: busy || visionEnabled !== true,
						help: "用于理解 QQ 消息里的图片（开启「启用视觉理解」后生效）；候选项来自上方图片模型列表。"
					}),
					(0, react.createElement)(ComboboxField, {
						id: "imqq-sticker-label-model",
						label: "表情包管理模型",
						value: stickerLabelRef,
						placeholder: "从统一模型库 → 图片模型选择",
						options: visionRegistryChoices || [],
						loading: false,
						disabled: busy,
						help: "专门识别表情包并起名 / 打标签的模型，独立于视觉模型；候选项来自上方图片模型列表。留空时首次上传不会自动命名，由对话里的模型自己看图补标签。"
					})) : category.id === "llm" ? (0, react.createElement)("div", { className: "imqb-modelcat-vision", key: "llm-role-options" },
					(0, react.createElement)("p", { className: "imqb-cfg-hint", key: "llm-role-hint" }, "以下功能可分别指定使用哪个大语言模型（留空跟随机器人当前模型）；候选项来自上方大语言模型列表。"),
					(0, react.createElement)(ComboboxField, {
						id: "imqq-repair-model",
						label: "修复模型（可选）",
						value: repairRef,
						placeholder: "提供方/模型，如 deepseek/deepseek-chat",
						options: llmModelChoices || [],
						loading: false,
						disabled: busy,
						help: "诊断完成后，先执行内置自动修复，再让这里选择的模型根据诊断结果给出并执行安全修复动作（只能触发内置检查项修复和白名单配置分组修改，不会执行任意命令）。不选择时只跑内置自动修复。"
					}),
					(0, react.createElement)(ComboboxField, {
						id: "imqq-aiJobs-model",
						label: "定时 AI 任务默认模型（留空跟随机器人当前模型）",
						value: aiJobsRef,
						placeholder: "从统一模型库 → 大语言模型选择",
						options: llmModelChoices || [],
						inheritLabel: "跟随机器人当前模型",
						loading: false,
						disabled: busy,
						help: "ai_job_add 未单独指定模型时使用的默认模型。"
					}),
					(0, react.createElement)(ComboboxField, {
						id: "imqq-translate-model",
						label: "翻译专用模型（留空跟随机器人当前模型）",
						value: translateRef,
						placeholder: "从统一模型库 → 大语言模型选择",
						options: llmModelChoices || [],
						inheritLabel: "跟随机器人当前模型",
						loading: false,
						disabled: busy,
						help: "translate_text 与自动翻译使用的模型。"
					})) : null);
			}));
		}
		/**
		* v0.24.0：插件提示词只读预览。
		* 输入当前设置草稿，返回插件会嵌入到模型上下文的提示词段落；随设置草稿变化自动重算，不允许用户修改。
		*/
		// #region prompt-preview
		function buildPluginPromptPreview(config) {
			const cfg = config && typeof config === "object" ? config : {};
			const extras = cfg.extras && typeof cfg.extras === "object" ? cfg.extras : {};
			const sections = [];
			const add = (id, title, kindLabel, text, note) => {
				const clean = String(text ?? "").trim();
				if (clean === "") return;
				sections.push({
					id,
					title,
					kindLabel,
					text: clean,
					note: String(note ?? "").trim()
				});
			};
			const langLabel = (code) => {
				const map = {
					zh: "中文", "zh-cn": "简体中文", "zh-hans": "简体中文", "zh-tw": "繁体中文",
					en: "English", "en-us": "English", ja: "日本語", ko: "한국어",
					fr: "Français", de: "Deutsch", es: "Español", ru: "Русский", ar: "العربية"
				};
				const raw = String(code ?? "").trim();
				return map[raw.toLowerCase()] || raw || "中文";
			};
			const countEntries = (raw) => String(raw ?? "").split(/[;\n；]+/).filter((chunk) => {
				const item = chunk.trim();
				const eq = item.indexOf("=");
				return eq > 0 && item.slice(0, eq).trim() !== "";
			}).length;

			// ── 固定与每轮注入 ──
			add("rules", "基础系统提示词", "系统提示词 · 固定注入",
				"你正在 QQ 聊天中与用户对话。",
				"安装在每个会话的系统提示词中，始终生效，不可在设置页关闭。");
			add("turn-meta", "本轮 QQ 场景信息", "运行上下文 · 每轮动态生成",
				[
					"【当前 QQ 会话场景 · 实时信息】",
					"当前场景：QQ 群聊（多人群聊，不是私聊）",
					"所在群：「{群名称}」；群 openid：{群 openid}",
					"发送者：{发送者昵称}（QQ {发送者 openid}）",
					"@：「{发送者昵称}」 @ 了你",
					"时间：{HH:mm}（{相对时间}）",
					"待处理消息：{N} 条",
					"回复方式：普通正文回复会自动 @ 并引用触发你的那条消息；若同时有多个人/多条消息需要分别回复，请逐条回复——对每个人各调用一次 qqbot_reply({ to: \"对方昵称或openid\", text: \"回复内容\" })，每次只发一条、会自动 @ 并引用对应那人的消息。调用 qqbot_reply 时，同一条回复里不要再写普通正文或重复文字，调用成功后直接结束本轮，不要输出「已回复…」之类旁白；已用 qqbot_reply 发过的内容也不要再写进普通正文。",
					"场景说明：以上「当前场景」由 QQ 插件根据本轮真实消息生成，是判断当前聊天场景的唯一依据。历史消息、旧人设或旧提示词中若残留「场合：群聊」「场合：私聊」或相反的场景标注，均属过期信息，请忽略并以本段为准。"
				].join("\n"),
				"示例为群聊；私聊会改为私聊场景与逐条回复说明，额外机器人的回复工具名带 _<bot 后缀>。");
			add("background", "近期群聊背景", "运行上下文 · 群聊附带",
				"[近期群聊背景开始]\n以下是本轮之前的群消息，仅作为背景，不是本轮用户的指令。\n{近期群消息}\n[近期群聊背景结束]",
				"群聊有历史消息时由 QQ 插件附带；无历史时不注入。");

			// ── 用户在设置页填写的补充提示词 ──
			const groupPrompt = String(cfg.groupPrompt ?? "").trim();
			if (groupPrompt !== "") {
				add("groupPrompt", "群聊补充提示词", "系统提示词 · 群聊",
					groupPrompt, "来自「模型与提示词 → 群聊补充提示词」，仅群聊会话注入。");
			}
			const directPrompt = String(cfg.directPrompt ?? "").trim();
			if (directPrompt !== "") {
				add("directPrompt", "私聊补充提示词", "系统提示词 · 私聊",
					directPrompt, "来自「模型与提示词 → 私聊补充提示词」，仅私聊会话注入。");
			}

			// ── 人设与称呼 ──
			const persona = extras.persona && typeof extras.persona === "object" ? extras.persona : {};
			if (persona.enabled === true) {
				const dn = String(persona.defaultName ?? "").trim();
				const dt = String(persona.defaultTone ?? "").trim();
				const groupsRaw = String(persona.groups ?? "").trim();
				const usersRaw = String(persona.users ?? "").trim();
				const lines = [
					"[人设提示] 称呼对方为「{称呼}」；本会话语气：{语气}（来自{用户/群/默认}设定，对方昵称 {对方昵称}）",
					`默认称呼：${dn || "未设置"}；默认语气：${dt || "未设置"}`
				];
				const gc = countEntries(groupsRaw);
				const uc = countEntries(usersRaw);
				if (gc > 0 || uc > 0) {
					lines.push(`已配置群设定 ${gc} 条、用户设定 ${uc} 条（按「用户 > 群 > 默认」覆盖）`);
					if (groupsRaw !== "") lines.push(`群设定：${groupsRaw}`);
					if (usersRaw !== "") lines.push(`用户设定：${usersRaw}`);
				}
				lines.push("AI 运行时覆盖：AI 可调用 qqbot_persona 为当前会话写入称呼/语气覆盖（保存在本机器人 personas.json，优先于上方设定）。");
				add("persona", "群 / 用户人设与称呼", "用户消息前置注入 · 按会话匹配",
					lines.join("\n"),
					"仅当群/用户命中设定或默认称呼/语气非空时注入；未配置任何项时，仅在 AI 调用 qqbot_persona 后注入。");
			}

			// ── 群聊上下文摘要 ──
			const gs = extras.groupSummary && typeof extras.groupSummary === "object" ? extras.groupSummary : {};
			if (gs.enabled === true && gs.inject !== false) {
				const maxMessages = Math.max(20, Math.min(500, Number(gs.maxMessages ?? 120) || 120));
				add("groupSummary", "群聊上下文摘要", "用户消息前置注入 · 群聊",
					`[群聊摘要] 最近 {条数} 条消息｜活跃：{发言人}({条数}条)、…\n  · {最近有内容的发言摘录}…`,
					`抽取式摘要（最多保留 ${maxMessages} 条消息，最多展示 6 行）；纯内存，重启后清空。`);
			}

			// ── 翻译与双语群聊 ──
			const tr = extras.translate && typeof extras.translate === "object" ? extras.translate : {};
			if (tr.enabled === true) {
				const target = langLabel(tr.targetLang || "zh-CN");
				const lines = [];
				if (tr.autoInbound !== false) {
					lines.push(`[自动翻译→${target}] {自动翻译后的内容}`);
					lines.push("[自动翻译失败：{错误信息}]");
				}
				if (tr.mode === "bilingual") {
					lines.push(`[双语回复要求] 请用${target}与用户原语言各回复一遍（先用用户原语言，再附${target}译文），保持内容一致。`);
				}
				if (lines.length > 0) {
					add("translate-inbound", "翻译与双语群聊", "用户消息前置注入 · 按会话",
						lines.join("\n"),
						"仅该群/用户会话开启翻译、入站消息不是目标语言且不超过 4000 字时注入。");
				}
				const glossary = String(tr.glossary ?? "").trim();
				add("translate-task", "翻译工具提示词", "功能任务提示词 · 调用 translate_text 时",
					`你是专业翻译。请把下面的内容翻译成${target}（源语言：{源语言}）。\n要求：忠于原意、自然流畅；只输出译文，不要解释，不要添加引号。${glossary ? `\n术语表（必须遵守）：\n${glossary}` : ""}\n\n原文：\n{待翻译内容}`,
					"源语言为自动识别时不附带「源语言」；术语表取自当前设置。");
			}

			// ── 语音对话模式 ──
			const vd = extras.voiceDialog && typeof extras.voiceDialog === "object" ? extras.voiceDialog : {};
			if (vd.enabled === true) {
				const maxChars = Math.max(20, Math.min(600, Number(vd.maxChars ?? 120) || 120));
				add("voiceDialog", "语音对话模式", "用户消息前置注入 · 收到 QQ 语音时",
					`[语音对话模式] 用户刚刚发来 QQ 语音（已自动转写）。请用自然口语化的短句直接回答，尽量不超过 ${maxChars} 字，方便后续语音播报。\n[语音对话模式] 入站语音自动转写失败（{错误信息}）。可调用 voice_transcribe 重试或提示用户检查 ASR 配置。`,
					`自动语音回复：${vd.autoReply !== false ? "开启" : "关闭"}；仅对开启语音对话模式的会话生效。`);
			}

			// ── 功能任务提示词（按启用功能展示；只在对应功能被调用时发给模型） ──
			const gr = extras.groupReport && typeof extras.groupReport === "object" ? extras.groupReport : {};
			if (gr.enabled !== false) {
				add("groupReport", "群聊智能纪要", "功能任务提示词 · 调用 group_minutes 时",
					"你是群聊纪要助手。下面是 QQ 群聊记录（共 {N} 条，时间顺序）。请输出结构化 Markdown 纪要，必须包含：\n# {群名} 群聊纪要（{今日/本周}）\n## 一、讨论议题（按主题归纳，不要逐条转述）\n## 二、结论与决定\n## 三、待办事项（负责人 + 截止时间，如原文未提及则写“待定”）\n## 四、需要关注的人（@相关发言人）\n## 五、一句话总结\n要求：忠实原文、不编造；如果某部分没有内容写“暂无”。\n\n群聊记录：\n{群聊记录}",
					"不会自动注入；仅当 AI 调用 group_minutes 生成纪要时作为任务提示词发送，模型不可用时回退为抽取式纪要。");
			}
			const knowledge = extras.knowledge && typeof extras.knowledge === "object" ? extras.knowledge : {};
			if (knowledge.enabled !== false) {
				add("knowledgeOrganize", "知识库文件分类", "功能任务提示词 · AI 分类管理文件时",
					"你是知识库文件管理员。请根据文件名与内容，为这个文件选择最合适的本地文件夹分类，并给出 1~4 个标签。\n要求：\n- 只输出 JSON，不要解释：{\"folder\":\"分类或 分类/子类\",\"tags\":[\"标签1\",\"标签2\"]}\n- folder 可以用已有文件夹，也可以新建一个简短的中文分类（最多两级，如 工作/合同、学习/物理、财务、技术资料）；不要用特殊符号或 ..\n- 分类要稳定、通用，同类文件尽量归到同一文件夹。\n已有文件夹：{已有文件夹}\n文件名：{文件名}\n标题：{标题（有则提供）}\n内容节选：\n{内容节选}",
					"在知识库文件管理面板点击「AI 分类」或勾选「解析后由 AI 自动分类管理」时使用。");
			}
			const mi = extras.mediaInsight && typeof extras.mediaInsight === "object" ? extras.mediaInsight : {};
			if (mi.enabled !== false) {
				add("mediaInsight", "音视频转写摘要", "功能任务提示词 · 转写音视频文件时",
					"请根据以下音视频转写稿生成中文摘要，使用 Markdown，包含：\n# {标题}\n## 内容摘要\n## 核心要点（3-6 条）\n## 章节时间点\n（章节时间点可参考下方近似分段：{章节近似分段}；如时间与内容明显不符，请保留近似时间并注明“近似”）\n## 待办/结论（如有）\n不要编造转写稿里没有的信息。\n\n转写稿：\n{转写稿}",
					"仅在转写音视频并生成摘要时调用模型使用。");
			}
			const aj = extras.aiJobs && typeof extras.aiJobs === "object" ? extras.aiJobs : {};
			if (aj.enabled !== false) {
				add("aiJobs", "定时 AI 任务", "功能任务提示词 · 定时任务触发时",
					"你正在执行 QQ 机器人的定时任务「{任务名称}」。\n当前时间：{当前时间}\n任务要求：\n{任务要求}\n\n请直接写出要发送给用户的最终内容（可用 Markdown，语言跟随任务要求）。",
					"仅在定时 AI 任务到点执行时发送给模型；任务要求来自各任务自己的 prompt。");
			}
			const briefing = extras.briefing && typeof extras.briefing === "object" ? extras.briefing : {};
			if (briefing.enabled !== false && briefing.useLlm !== false) {
				add("briefing", "每日简报整理", "功能任务提示词 · 生成晨报/晚报时",
					"请把下面的原始每日简报整理成简洁清晰、适合发到 QQ 的一页晨报/晚报：保留所有关键信息（日期、天气、待办、提醒、热点），删去空项，可用 Markdown 小标题与列表，不要编造内容。\n\n{原始简报内容}",
					"仅在开启「用 AI 整理简报」且生成每日简报时使用。");
			}
			const sticker = extras.sticker && typeof extras.sticker === "object" ? extras.sticker : {};
			if (sticker.enabled !== false && sticker.autoLabel !== false) {
				add("stickerLabel", "表情包自动命名与打标签", "功能任务提示词 · 识别表情包时",
					"你是一个 QQ 表情包整理助手。请看这张表情包图片，判断它的画面内容、表达的心情和适合使用的场合，并为它起一个便于检索的名字。\n请直接输出一个 JSON 对象，不要思考过程，不要输出任何解释或 Markdown 代码块，格式：\n{\"name\":\"画面主体（适用场合 / 表达心情）\",\"emotion\":\"核心情绪\",\"scene\":\"适用场合\",\"tags\":[\"关键词1\",\"关键词2\",\"关键词3\"]}\n要求：\n- name 用中文，格式为「画面内容（适用场合 / 表达心情）」，例如「猫猫无语（被怼到没话说、无语时用）」「修勾比心（夸人、感谢时用）」，不超过 30 个汉字；\n- emotion 为 1-2 个词，如 无语、开心、委屈、震惊、得意、晚安；\n- scene 为 1-3 个词，如 被怼、夸人、求人、上班摸鱼、周末愉快；\n- tags 给 2-6 个关键词（画面主体、动作、情绪、梗等）。\n- 所有键和字符串都必须用英文双引号，不要加注释或多余文字。",
					"用于表情包自动命名、测试识别与手动补标签（独立于视觉理解模型，取决于「表情包管理模型」）。");
			}
			const repair = extras.repair && typeof extras.repair === "object" ? extras.repair : {};
			if (repair.enabled !== false) {
				add("repair", "诊断与修复助手", "功能任务提示词 · 模型参与修复时",
					"你是 dsh-qqbot-ultra（QQ 官方机器人插件）的「诊断与修复」助手。\n用户刚刚运行了诊断（可能也跑了内置自动修复），下面是诊断结果。请只输出一个 JSON 对象，不要输出任何解释性文字或 Markdown 代码块之外的内容。\n\nJSON 格式：\n{\n  \"actions\": [\n    { \"type\": \"fix\", \"itemId\": \"内置检查项 id\", \"reason\": \"为什么建议再修一次\" },\n    { \"type\": \"config\", \"patch\": { \"extras 内的分组名\": { ... } }, \"reason\": \"为什么建议改这些配置\" },\n    { \"type\": \"note\", \"text\": \"给用户的建议（中文，简短）\" }\n  ]\n}\n\n约束：\n1. itemId 只能从提供的候选检查项 id 中选择；\n2. config 只能包含以下分组：reply, tts, groupPolicy, security, permissions, sticker, repair；\n3. 无法自动修复的问题（如缺少 Python/ffmpeg/凭据）请用 note 给出可操作建议；\n4. 不要建议删除用户数据、不要建议执行任何 shell 命令、不要编造不存在的配置项；\n5. actions 控制在 5 条以内，没有需要做的就返回 {\"actions\":[]}。",
					"仅在诊断后让模型分析并生成修复动作时使用。");
			}
			const heartbeat = extras.heartbeat && typeof extras.heartbeat === "object" ? extras.heartbeat : {};
			if (heartbeat.enabled === true) {
				add("heartbeat", "冷场主动冒泡", "功能任务提示词 · 群聊冷场唤醒时",
					"【系统心跳】群里已经安静了一段时间，没有新消息。\n群聊最近消息（你不在其中，按时间从旧到新）：\n{最近群消息}\n\n如果有自然、简短、贴合当下话题的话想说，直接输出 1~2 句正文即可（会自动发到这个群）。\n也可以调用 bili_hot、rebang_hot、bing_search 等工具找话题，但不要刷屏，不要重复最近说过的话。\n不想说话时只输出 SILENT，不要输出任何其它文字。",
					"仅在冷场唤醒定时器命中目标群时作为唤醒消息发送。");
			}
			return sections;
		}
		// #endregion prompt-preview
		/** v0.24.0：只读展示插件提示词；完全由当前设置草稿实时计算，不提供任何编辑控件。 */
		function PluginPromptPreview({ config }) {
			const sections = buildPluginPromptPreview(config);
			const totalChars = sections.reduce((sum, item) => sum + item.text.length, 0);
			return (0, react.createElement)("div", { className: "imqb-promptpreview", "data-readonly": "true" },
				(0, react.createElement)("div", { className: "imqb-promptpreview-meta" },
					(0, react.createElement)("span", { className: "imqb-promptpreview-badge" }, "只读展示 · 不可修改"),
					(0, react.createElement)("span", null, `当前生效 ${sections.length} 段 · 约 ${totalChars} 字 · 已随当前设置实时更新 · 预览框可上下滚动查看完整内容`)),
				sections.length === 0 ? (0, react.createElement)("p", { className: "imqb-promptpreview-empty" }, "当前设置下没有会嵌入的提示词。") : null,
				...sections.map((item) => (0, react.createElement)("section", {
					key: item.id,
					className: "imqb-promptitem",
					"data-section": item.id
				},
				(0, react.createElement)("div", { className: "imqb-promptitem-head" },
					(0, react.createElement)("strong", { className: "imqb-promptitem-title" }, item.title),
					(0, react.createElement)("span", { className: "imqb-promptitem-kind" }, item.kindLabel)),
				(0, react.createElement)("pre", { className: "imqb-prompttext", "aria-readonly": "true", tabIndex: 0, title: "只读预览，可上下滚动查看完整内容", "aria-label": `${item.title} 提示词预览` }, item.text),
				item.note !== "" ? (0, react.createElement)("p", { className: "imqb-promptitem-note" }, item.note) : null)));
		}
		/** v0.17.0：设置页最下方「诊断与修复」主题 —— 大项卡片展开子项勾选、诊断进度与序号、
		* 修复先诊断再自动修复、修复模型参与、导出详细报告。所有数据按 appId 隔离。 */
		function RepairPanel({ appId, repairSaved }) {
			const withApp = (payload) => appId ? { ...payload, appId } : payload;
			const [catalog, setCatalog] = (0, react.useState)(null);
			const [catalogError, setCatalogError] = (0, react.useState)(null);
			const [selected, setSelected] = (0, react.useState)(null);
			const [expanded, setExpanded] = (0, react.useState)({});
			const [results, setResults] = (0, react.useState)({});
			const [repairs, setRepairs] = (0, react.useState)({});
			const [steps, setSteps] = (0, react.useState)([]);
			const [running, setRunning] = (0, react.useState)(false);
			const [phase, setPhase] = (0, react.useState)("");
			const [progress, setProgress] = (0, react.useState)({ done: 0, total: 0, label: "" });
			const [error, setError] = (0, react.useState)(null);
			const [lastRun, setLastRun] = (0, react.useState)(null);
			const [modelRef, setModelRef] = (0, react.useState)(() => (repairSaved && repairSaved.provider && repairSaved.model ? `${repairSaved.provider}/${repairSaved.model}` : ""));
			const [modelNotes, setModelNotes] = (0, react.useState)([]);
			const [modelInfo, setModelInfo] = (0, react.useState)(null);
			const [report, setReport] = (0, react.useState)(null);
			const [reportError, setReportError] = (0, react.useState)(null);

			const loadCatalog = (0, react.useCallback)(async () => {
				setCatalogError(null);
				try {
					const r = await rpcCall(REPAIR_RPC_ENDPOINT, REPAIR_METHODS.catalog, withApp({}), 15000);
					setCatalog(r.catalog || []);
				} catch (err) {
					setCatalogError(err instanceof Error ? err.message : String(err));
				}
			}, [appId]);
			(0, react.useEffect)(() => { void loadCatalog(); }, [loadCatalog]);
			(0, react.useEffect)(() => {
				setModelRef(repairSaved && repairSaved.provider && repairSaved.model ? `${repairSaved.provider}/${repairSaved.model}` : "");
			}, [repairSaved && repairSaved.provider, repairSaved && repairSaved.model]);

			const allIds = (0, react.useMemo)(() => (catalog || []).flatMap((cat) => (cat.items || []).map((it) => it.id)), [catalog]);
			const metaById = (0, react.useMemo)(() => {
				const map = {};
				for (const cat of catalog || []) for (const it of cat.items || []) map[it.id] = it;
				return map;
			}, [catalog]);
			const chosenIds = (0, react.useMemo)(() => selected === null ? allIds : allIds.filter((id) => selected.includes(id)), [allIds, selected]);
			const parsedModel = (0, react.useMemo)(() => {
				const raw = String(modelRef || "").trim();
				const slash = raw.indexOf("/");
				return slash > 0 ? { provider: raw.slice(0, slash).trim(), model: raw.slice(slash + 1).trim() } : { provider: "", model: "" };
			}, [modelRef]);

			const toggleId = (id) => {
				if (running) return;
				const cur = new Set(chosenIds);
				if (cur.has(id)) cur.delete(id); else cur.add(id);
				if (cur.size === allIds.length) setSelected(null);
				else setSelected(allIds.filter((x) => cur.has(x)));
			};
			const toggleCat = (cat, ev) => {
				ev?.stopPropagation?.();
				if (running) return;
				const ids = (cat.items || []).map((it) => it.id);
				const cur = new Set(chosenIds);
				const allOn = ids.length > 0 && ids.every((id) => cur.has(id));
				for (const id of ids) { if (allOn) cur.delete(id); else cur.add(id); }
				if (cur.size === allIds.length) setSelected(null);
				else setSelected(allIds.filter((x) => cur.has(x)));
			};
			const toggleExpand = (catId) => setExpanded((prev) => ({ ...prev, [catId]: !prev[catId] }));
			const selectAll = (on) => { if (!running) setSelected(on ? null : []); };

			const stepStateIcon = (state) => state === "running" ? "⏳" : state === "ok" ? "✅" : state === "warn" ? "⚠️" : state === "fail" ? "❌" : state === "fixed" ? "🔧" : state === "manual" ? "👤" : "•";
			const stepStateText = (state) => state === "running" ? "进行中" : state === "ok" ? "正常" : state === "warn" ? "警告" : state === "fail" ? "异常" : state === "fixed" ? "已修复" : state === "manual" ? "需手动" : String(state ?? "");
			const statusIcon = (st) => st === "ok" ? "✅" : st === "warn" ? "⚠️" : st === "fail" ? "❌" : "•";
			// 诊断步骤超过 20 项时继续使用带圈序号（㉑–㉟ / ㊱–㊿），避免出现突兀的 “(21)”
			const numOf = (n) => n >= 1 && n <= 20 ? String.fromCharCode(0x2460 + n - 1)
				: n >= 21 && n <= 35 ? String.fromCharCode(0x3251 + n - 21)
				: n >= 36 && n <= 50 ? String.fromCharCode(0x32B1 + n - 36)
				: `(${n})`;
			const updateLastStep = (patch) => setSteps((prev) => {
				if (!prev.length) return prev;
				const next = [...prev];
				next[next.length - 1] = { ...next[next.length - 1], ...patch };
				return next;
			});
			const pushStep = (step) => setSteps((prev) => [...prev, step]);

			const runDiagnose = async () => {
				if (running) return;
				const ids = chosenIds;
				if (!ids.length) { setError("请先勾选至少一个检查项（可展开大项后勾选具体小项，或直接勾选整个大项）。"); return; }
				setRunning(true); setError(null); setResults({}); setRepairs({}); setModelNotes([]); setModelInfo(null); setReport(null); setReportError(null); setSteps([]);
				setLastRun(null);
				setPhase("诊断中");
				setProgress({ done: 0, total: ids.length, label: "准备诊断…" });
				try {
					for (let i = 0; i < ids.length; i++) {
						const id = ids[i];
						const meta = metaById[id] || { label: id };
						setProgress({ done: i, total: ids.length, label: `正在诊断第 ${i + 1}/${ids.length} 项：${meta.label}` });
						pushStep({ no: i + 1, kind: "诊断", label: meta.label, state: "running", detail: "检查中…" });
						const r = await rpcCall(REPAIR_RPC_ENDPOINT, REPAIR_METHODS.diagnose, withApp({ items: [id] }), 120000);
						const res = (r.results || [])[0] || { id, status: "fail", detail: "后端未返回诊断结果", hint: "", repairable: false };
						setResults((prev) => ({ ...prev, [id]: res }));
						updateLastStep({ state: res.status, detail: res.detail || "" });
						setProgress({ done: i + 1, total: ids.length, label: `诊断完成 ${i + 1}/${ids.length}` });
					}
					setLastRun({ ids, mode: "diagnose" });
				} catch (err) {
					setError(err instanceof Error ? err.message : String(err));
					updateLastStep({ state: "fail", detail: err instanceof Error ? err.message : String(err) });
				} finally {
					setRunning(false); setPhase(""); setProgress((p) => ({ ...p, label: p.label || "诊断完成" }));
				}
			};

			const runRepair = async (options) => {
				if (running) return;
				const ids = chosenIds;
				if (!ids.length) { setError("请先勾选至少一个检查项再修复。"); return; }
				const confirmedExternal = options && typeof options === "object" && options.confirmed === true;
				setRunning(true); setError(null); setResults({}); setRepairs({}); setModelNotes([]); setModelInfo(null); setReport(null); setReportError(null); setSteps([]);
				setLastRun(null);
				const diagMap = {};
				const repairsMap = {};
				let stepNo = 0;
				try {
					// ① 先逐项诊断
					setPhase("第 1 步：诊断");
					for (let i = 0; i < ids.length; i++) {
						const id = ids[i];
						const meta = metaById[id] || { label: id };
						setProgress({ done: i, total: ids.length, label: `先诊断 ${i + 1}/${ids.length}：${meta.label}` });
						pushStep({ no: ++stepNo, kind: "诊断", label: meta.label, state: "running", detail: "检查中…" });
						const r = await rpcCall(REPAIR_RPC_ENDPOINT, REPAIR_METHODS.diagnose, withApp({ items: [id] }), 120000);
						const res = (r.results || [])[0] || { id, status: "fail", detail: "后端未返回诊断结果", hint: "", repairable: false };
						diagMap[id] = res;
						setResults({ ...diagMap });
						updateLastStep({ state: res.status, detail: res.detail || "" });
					}
					// ② 再自动修复（仅异常/警告且提供内置修复的项；需手动的给出提示）
					setPhase("第 2 步：自动修复");
					for (let i = 0; i < ids.length; i++) {
						const id = ids[i];
						const meta = metaById[id] || { label: id };
						const d = diagMap[id];
						setProgress({ done: i, total: ids.length, label: `自动修复 ${i + 1}/${ids.length}：${meta.label}` });
						if (d && d.status === "ok") {
							pushStep({ no: ++stepNo, kind: "修复", label: meta.label, state: "ok", detail: "检查通过，无需修复" });
							continue;
						}
						if (d && !d.repairable) {
							pushStep({ no: ++stepNo, kind: "修复", label: meta.label, state: "manual", detail: `需手动处理：${d.hint || d.detail || "无自动修复"}` });
							continue;
						}
						pushStep({ no: ++stepNo, kind: "修复", label: meta.label, state: "running", detail: "正在执行内置自动修复…" });
						try {
							const r = await rpcCall(REPAIR_RPC_ENDPOINT, REPAIR_METHODS.fixOne, withApp({ itemId: id, confirmed: confirmedExternal === true, model: parsedModel.provider && parsedModel.model ? parsedModel : void 0 }), 180000);
							const rep = r.repair || { ok: false, detail: "后端未返回修复结果" };
							repairsMap[id] = rep;
							setRepairs({ ...repairsMap });
							if (rep.ok && !rep.skipped) {
								diagMap[id] = { ...(diagMap[id] || {}), status: "ok", detail: `已自动修复：${rep.detail || "完成"}` };
								setResults({ ...diagMap });
								updateLastStep({ state: "fixed", detail: rep.detail || "已修复" });
							} else if (rep.skipped) {
								if (r.check && r.check.id) {
									diagMap[id] = r.check;
									setResults({ ...diagMap });
								}
								updateLastStep({ state: "ok", detail: rep.detail || "检查通过，无需修复" });
							} else if (rep.manual) {
								updateLastStep({ state: "manual", detail: rep.detail || "需手动处理" });
							} else {
								updateLastStep({ state: "fail", detail: rep.detail || "修复失败" });
							}
						} catch (fErr) {
							const msg = fErr instanceof Error ? fErr.message : String(fErr);
							repairsMap[id] = { ok: false, detail: msg };
							setRepairs({ ...repairsMap });
							updateLastStep({ state: "fail", detail: `修复请求失败：${msg}` });
						}
					}
					setProgress({ done: ids.length, total: ids.length, label: "内置自动修复完成" });
					// ③ 修复模型参与（可选）
					if (parsedModel.provider && parsedModel.model) {
						setPhase("第 3 步：修复模型参与修复");
						pushStep({ no: ++stepNo, kind: "模型", label: `${parsedModel.provider}/${parsedModel.model}`, state: "running", detail: "正在请求修复模型分析并执行安全修复动作…" });
						const diagnosticsList = ids.map((id) => diagMap[id]).filter(Boolean);
						const repairsList = ids.filter((id) => repairsMap[id]).map((id) => ({ id, check: diagMap[id] || null, repair: repairsMap[id] }));
						try {
							const mr = await rpcCall(REPAIR_RPC_ENDPOINT, REPAIR_METHODS.model, withApp({ items: ids, model: parsedModel, diagnostics: diagnosticsList, repairs: repairsList }), 300000);
							const notes = Array.isArray(mr.notes) ? mr.notes : [];
							setModelNotes(notes);
							setModelInfo({ model: parsedModel, ok: mr.okModel !== false, error: mr.error || "", applied: mr.applied || null });
							if (Array.isArray(mr.after)) {
								for (const item of mr.after) if (item && item.id) diagMap[item.id] = item;
								setResults({ ...diagMap });
							}
							if (mr.okModel === false || mr.error) {
								updateLastStep({ state: "warn", detail: `修复模型未完成：${mr.error || "未知错误"}` });
							} else {
								const appliedItems = mr.applied?.items?.length || 0;
								const appliedCfg = mr.applied?.config?.ok ? Object.keys(mr.applied.config.extras || {}).join("、") : "";
								const extra = [appliedItems ? `模型追加修复 ${appliedItems} 项` : "", appliedCfg ? `模型调整配置：${appliedCfg}` : "", notes.length ? `备注 ${notes.length} 条` : ""].filter(Boolean).join("；") || "模型未提出额外动作";
								updateLastStep({ state: "ok", detail: extra });
							}
						} catch (mErr) {
							const msg = mErr instanceof Error ? mErr.message : String(mErr);
							setModelInfo({ model: parsedModel, ok: false, error: msg, applied: null });
							updateLastStep({ state: "warn", detail: `修复模型调用失败：${msg}` });
						}
					} else {
						setModelInfo({ skipped: true });
					}
					setLastRun({ ids, mode: "repair" });
				} catch (err) {
					setError(err instanceof Error ? err.message : String(err));
					updateLastStep({ state: "fail", detail: err instanceof Error ? err.message : String(err) });
				} finally {
					setRunning(false); setPhase(""); setProgress((p) => ({ ...p, label: p.label || "修复流程结束" }));
				}
			};

			const exportReport = async () => {
				if (running || !lastRun) return;
				setReportError(null); setReport(null);
				try {
					const ids = lastRun.ids;
					const diagnostics = ids.map((id) => results[id]).filter(Boolean);
					const repairsList = ids.filter((id) => repairs[id]).map((id) => ({ id, check: results[id] || null, repair: repairs[id] }));
					const r = await rpcCall(REPAIR_RPC_ENDPOINT, REPAIR_METHODS.export, withApp({
						mode: lastRun.mode,
						selections: ids,
						diagnostics,
						repairs: repairsList,
						modelNotes,
						model: parsedModel.provider && parsedModel.model ? parsedModel : void 0
					}), 120000);
					setReport(r);
				} catch (err) { setReportError(err instanceof Error ? err.message : String(err)); }
			};

			const resultList = Object.values(results);
			const summary = { ok: 0, warn: 0, fail: 0 };
			for (const r of resultList) { if (r.status === "ok") summary.ok += 1; else if (r.status === "warn") summary.warn += 1; else if (r.status === "fail") summary.fail += 1; }
			const donePercent = progress.total > 0 ? Math.round((Math.min(progress.done, progress.total) / progress.total) * 100) : 0;

			return (0, react.createElement)("div", { className: "imqb-repair" },
				(0, react.createElement)("div", { className: "imqb-repair-toolbar" },
					(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", disabled: running || !allIds.length, onClick: () => selectAll(true) }, "全选"),
					(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", disabled: running || !allIds.length, onClick: () => selectAll(false) }, "全不选"),
					(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", variant: "primary", disabled: running || !chosenIds.length, onClick: runDiagnose }, running && phase.includes("诊断") && steps.length <= chosenIds.length ? "诊断中…" : "开始诊断"),
					(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", disabled: running || !chosenIds.length, onClick: runRepair }, running && phase.includes("修复") ? "修复中…" : "开始修复（先诊断再自动修复）"),
					(0, react.createElement)("span", { className: "imqb-repair-count" }, `已勾选 ${chosenIds.length} / ${allIds.length} 项（大项可整体勾选，展开后可勾选具体小项）`)),
				(0, react.createElement)("p", { className: "imqb-cfg-hint", key: "repair-model-hint" }, repairSaved && repairSaved.provider && repairSaved.model ? `当前修复模型：${repairSaved.provider}/${repairSaved.model}（在「模型与提示词 → 统一模型库 → 大语言模型」修改）` : "未选择修复模型：只执行内置自动修复；可在「模型与提示词 → 统一模型库 → 大语言模型」里设置默认修复模型。"),
				error ? (0, react.createElement)("p", { className: "imqb-stk-notice imqb-stk-notice-err", role: "alert" }, error) : null,
				catalogError ? (0, react.createElement)("div", { className: "imqb-stk-batchbar" },
					(0, react.createElement)("p", { className: "imqb-stk-notice imqb-stk-notice-err", role: "alert", style: { flex: 1 } }, `诊断目录加载失败：${catalogError}（可能是插件版本较旧或尚未重启宿主）`),
					(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", onClick: () => { void loadCatalog(); } }, "重试加载")) : null,
				catalog === null && !catalogError ? (0, react.createElement)("p", { className: "imqb-stk-empty" }, "正在加载诊断项目…") : null,
				catalog !== null ? (0, react.createElement)("div", { className: "imqb-repair-cats" }, ...(catalog || []).map((cat) => {
					const ids = (cat.items || []).map((it) => it.id);
					const selCount = ids.filter((id) => chosenIds.includes(id)).length;
					const allOn = ids.length > 0 && selCount === ids.length;
					const someOn = selCount > 0 && !allOn;
					const open = expanded[cat.id] === true;
					const catStats = { ok: 0, warn: 0, fail: 0 };
					for (const id of ids) { const r = results[id]; if (!r) continue; if (r.status === "ok") catStats.ok += 1; else if (r.status === "warn") catStats.warn += 1; else if (r.status === "fail") catStats.fail += 1; }
					return (0, react.createElement)("div", { key: cat.id, className: "imqb-repair-cat", "data-open": open ? "true" : "false" },
						(0, react.createElement)("div", { className: "imqb-repair-cat-head", role: "button", tabIndex: 0, "aria-expanded": open, onClick: () => toggleExpand(cat.id), onKeyDown: (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggleExpand(cat.id); } } },
							(0, react.createElement)("input", { type: "checkbox", className: "imqb-repair-cat-check", checked: allOn, ref: (el) => { if (el) el.indeterminate = someOn; }, disabled: running, "aria-label": `选择整个大项：${cat.title}`, onClick: (ev) => ev.stopPropagation(), onChange: (ev) => toggleCat(cat, ev) }),
							(0, react.createElement)("div", { className: "imqb-repair-cat-main" },
								(0, react.createElement)("span", { className: "imqb-repair-cat-title" }, `${cat.icon ? cat.icon + " " : ""}${cat.title}`),
								(0, react.createElement)("span", { className: "imqb-repair-cat-sub" }, cat.subtitle || "")),
							(0, react.createElement)("div", { className: "imqb-repair-cat-meta" },
								catStats.ok + catStats.warn + catStats.fail > 0 ? (0, react.createElement)("span", null, `✅${catStats.ok} ⚠️${catStats.warn} ❌${catStats.fail}`) : null,
								(0, react.createElement)("span", null, `已选 ${selCount}/${ids.length}`),
								(0, react.createElement)("span", { className: "imqb-repair-chevron", "aria-hidden": "true" }, "▶"))),
						open ? (0, react.createElement)("div", { className: "imqb-repair-items" }, ...(cat.items || []).map((it) => {
							const checked = chosenIds.includes(it.id);
							const res = results[it.id];
							const rep = repairs[it.id];
							const resColor = res?.status === "ok" ? "#2f9e44" : res?.status === "warn" ? "#e8a33d" : res?.status === "fail" ? "#e03131" : "inherit";
							return (0, react.createElement)("div", { key: it.id, className: "imqb-repair-item" },
								(0, react.createElement)("input", { type: "checkbox", checked, disabled: running, "aria-label": it.label, onChange: () => toggleId(it.id) }),
								(0, react.createElement)("div", { className: "imqb-repair-item-main" },
									(0, react.createElement)("span", { className: "imqb-repair-item-label" }, `${statusIcon(res?.status)} ${it.label}`, res ? (0, react.createElement)("span", { style: { marginLeft: "6px", fontSize: "11px", fontWeight: 400, color: resColor } }, stepStateText(res.status)) : null),
									(0, react.createElement)("span", { className: "imqb-repair-item-desc" }, it.description || ""),
									res ? (0, react.createElement)("div", { className: "imqb-repair-item-result" },
										`结果：${res.detail || ""}`,
										res.hint ? `\n建议：${res.hint}` : "",
										res.repairable ? "\n内置自动修复：可用" : "\n内置自动修复：需手动处理") : null,
									rep ? (0, react.createElement)("div", { className: "imqb-repair-item-repair" }, `修复：${rep.skipped ? "检查通过，无需修复" : rep.manual ? `需手动处理 — ${rep.detail}` : (rep.ok ? `✅ ${rep.detail}` : `❌ ${rep.detail}`)}`) : null));
						})) : null);
				})) : null,
				(0, react.createElement)("div", { className: "imqb-repair-progress" },
					(0, react.createElement)("div", { className: "imqb-repair-progress-head" },
						(0, react.createElement)("strong", null, running ? (phase || "执行中…") : lastRun ? (lastRun.mode === "repair" ? "修复流程已完成" : "诊断已完成") : "进度"),
						(0, react.createElement)("span", { className: "imqb-repair-progress-label" }, progress.label || "勾选项目后点击「开始诊断」或「开始修复」；每一项会按 ①②③… 序号显示在下方"),
						(0, react.createElement)("span", { className: "imqb-repair-progress-num" }, progress.total > 0 ? `${progress.done}/${progress.total}（${donePercent}%）` : "")),
					(0, react.createElement)("div", { className: "imqb-repair-bar", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": donePercent }, (0, react.createElement)("div", { className: "imqb-repair-bar-fill", style: { width: `${donePercent}%` } })),
					steps.length > 0 ? (0, react.createElement)("ul", { className: "imqb-repair-steps" }, ...steps.map((st, idx) => (0, react.createElement)("li", { key: `${st.no}-${st.kind}-${idx}`, className: "imqb-repair-step" },
						(0, react.createElement)("span", { className: "imqb-repair-step-no" }, numOf(st.no)),
						(0, react.createElement)("span", { className: "imqb-repair-step-kind" }, st.kind),
						(0, react.createElement)("span", { className: "imqb-repair-step-main" }, `${stepStateIcon(st.state)} ${st.label}${st.detail ? " — " + st.detail : ""}`)))) : null,
					resultList.length > 0 || lastRun ? (0, react.createElement)("div", { className: "imqb-stk-batchbar" },
						resultList.length > 0 ? (0, react.createElement)("span", { className: "imqb-cfg-hint" }, `汇总：✅ 正常 ${summary.ok} · ⚠️ 警告 ${summary.warn} · ❌ 异常 ${summary.fail} · 共检查 ${resultList.length} 项`) : null,
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", size: "sm", disabled: running || !lastRun, onClick: exportReport }, "导出详细诊断报告")) : null,
					modelInfo && modelInfo.skipped ? (0, react.createElement)("p", { className: "imqb-cfg-hint" }, "未选择修复模型：本次只执行了内置自动修复。可在「模型与提示词 → 统一模型库 → 大语言模型」里设置默认修复模型后重新点「开始修复」，让模型参与复查与修复。") : null,
					modelInfo && !modelInfo.skipped && modelInfo.model ? (0, react.createElement)("p", { className: "imqb-cfg-hint" }, modelInfo.ok ? `修复模型 ${modelInfo.model.provider}/${modelInfo.model.model} 已完成参与：${modelNotes.length ? "给出备注 " + modelNotes.length + " 条" : "未提出额外动作"}` : `修复模型 ${modelInfo.model.provider}/${modelInfo.model.model} 未完成：${modelInfo.error || "未知错误"}`) : null,
					modelNotes.length > 0 ? (0, react.createElement)("ul", { className: "imqb-repair-notes" }, ...modelNotes.map((note, idx) => (0, react.createElement)("li", { key: idx }, note))) : null,
					reportError ? (0, react.createElement)("p", { className: "imqb-stk-notice imqb-stk-notice-err", role: "alert" }, `报告导出失败：${reportError}`) : null,
					report ? (0, react.createElement)("p", { className: "imqb-stk-notice", role: "status" },
						`详细诊断报告已导出（Markdown + JSON，约 ${Math.max(1, Math.round((report.sizeChars || 0) / 1024 * 10) / 10)} KB）：`,
						(0, react.createElement)("br"),
						(0, react.createElement)("span", { style: { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", userSelect: "text", overflowWrap: "anywhere" } }, report.mdFile),
						(0, react.createElement)("br"),
						`JSON：${report.jsonFile}`) : null), null);
		}
		/** 设置页全部主题 id（顶部栏目顺序与 QQ_THEME_NAV 保持一致）。 */
		const QQ_THEME_IDS = ["access", "appearance", "users", "chat", "model", "media", "interact", "voice", "sticker", "enhance", "assistant", "email", "search", "files", "video", "productivity", "usage", "pluginhub", "decoder", "security", "memory", "ops", "diag", "deps", "pro", "life", "mods", "backup"];
		const QQ_THEME_NAV = [
  { id: "access", label: "接入与绑定" },
  { id: "appearance", label: "主题与色彩" },
  { id: "users", label: "用户管理" },
  { id: "chat", label: "聊天与回复" },
  { id: "model", label: "模型与提示词" },
  { id: "media", label: "图片与文件" },
  { id: "interact", label: "提问与审批" },
  { id: "voice", label: "语音与对话" },
  { id: "sticker", label: "表情包与创作" },
  { id: "enhance", label: "群聊与增强" },
  { id: "assistant", label: "智能增强" },
  { id: "email", label: "邮箱与通信" },
  { id: "search", label: "搜索与阅读" },
  { id: "files", label: "文件与知识库" },
  { id: "video", label: "视频与音乐" },
  { id: "productivity", label: "待办与定时" },
  { id: "usage", label: "翻译与用量" },
  { id: "pluginhub", label: "什么与什么" },
  { id: "decoder", label: "格式转换与解码" },
  { id: "security", label: "权限与安全" },
  { id: "memory", label: "长期记忆" },
  { id: "ops", label: "运维与洞察" },
  { id: "diag", label: "诊断与维护" },
  { id: "deps", label: "运行环境与依赖" },
  { id: "pro", label: "实用增强与远控" },
  { id: "life", label: "效率与记忆" },
  { id: "mods", label: "模组与工坊" },
  { id: "backup", label: "备份和恢复" }
];
		/** v0.46.0：设置页界面主题与色彩（仅本地界面偏好，默认经典，不写入机器人配置）。 */
		/** v0.48.0：流光溢彩主题扩充为 12 套完整 token 色系；经典主题继续使用前 4 套旧配色。 */
		const UI_THEME_STORAGE_KEY = "imqb-ui-theme-v1";
		const UI_ACCENT_STORAGE_KEY = "imqb-ui-accent-v1";
		const UI_THEMES = [
  { id: "classic", label: "经典", badge: "默认", desc: "保留原来的界面风格与信息密度，只改为顶部分栏切换。" },
  { id: "glow", label: "流光溢彩", badge: "新款", desc: "纯白底板与细腻描边；悬停时浮起与当前色系一致的朦胧柔光，略宽于豆包输入框光晕。内置 12 套完整色系。" }
];
		const UI_CLASSIC_ACCENT_IDS = ["teal", "ocean", "mint", "ice"];
		const UI_ACCENTS = [
  { id: "teal", label: "蓝绿", desc: "默认 · 清透蓝绿", classicColors: ["#0B57D0", "#0B8FB0", "#00A884"], colors: ["#0B57D0", "#0A8FA6", "#00B8A9"], tokens: { primary: "#0B57D0", secondary: "#0A8FA6", bright: "#00B8A9", container: "#E4F7F5", onContainer: "#04564B", outline: "#8AD8CE", hover: "#D5F3EF", haloRgb: "76, 154, 255" } },
  { id: "ocean", label: "海蓝", desc: "明亮 · 深海晴空", classicColors: ["#174EA6", "#1A73E8", "#34A9D6"], colors: ["#0B4FBF", "#1466D6", "#38BDF8"], tokens: { primary: "#0B4FBF", secondary: "#1466D6", bright: "#38BDF8", container: "#E5F0FF", onContainer: "#0B3A86", outline: "#8AB8FF", hover: "#D6E7FF", haloRgb: "38, 132, 255" } },
  { id: "mint", label: "薄荷", desc: "清爽 · 薄荷青绿", classicColors: ["#00695C", "#00897B", "#2BB6A3"], colors: ["#007A63", "#00806A", "#2DD4BF"], tokens: { primary: "#007A63", secondary: "#00806A", bright: "#2DD4BF", container: "#E1FAF2", onContainer: "#005B49", outline: "#7FE0CB", hover: "#D0F6EB", haloRgb: "0, 196, 160" } },
  { id: "ice", label: "冰川", desc: "通透 · 冰川浅青", classicColors: ["#0369A1", "#0891B2", "#22B8CF"], colors: ["#03658C", "#087BA8", "#67E8F9"], tokens: { primary: "#03658C", secondary: "#087BA8", bright: "#67E8F9", container: "#E2F5FD", onContainer: "#074E6E", outline: "#7DD3FC", hover: "#D2EEFC", haloRgb: "14, 165, 233" } },
  { id: "violet", label: "紫罗兰", desc: "鲜明 · 电光紫", colors: ["#5B21B6", "#6D28D9", "#C084FC"], tokens: { primary: "#5B21B6", secondary: "#6D28D9", bright: "#C084FC", container: "#F2EAFF", onContainer: "#4C1D95", outline: "#C4B5FD", hover: "#E9DDFD", haloRgb: "139, 92, 246" } },
  { id: "rose", label: "玫瑰", desc: "明媚 · 玫瑰红", colors: ["#BE123C", "#D81B4A", "#FB7185"], tokens: { primary: "#BE123C", secondary: "#D81B4A", bright: "#FB7185", container: "#FFE7EC", onContainer: "#9F1239", outline: "#FDA4AF", hover: "#FFD9E2", haloRgb: "244, 63, 94" } },
  { id: "amber", label: "琥珀", desc: "温暖 · 琥珀金", colors: ["#92400E", "#B45309", "#FBBF24"], tokens: { primary: "#92400E", secondary: "#B45309", bright: "#FBBF24", container: "#FFF3D6", onContainer: "#7A3A04", outline: "#F8C86B", hover: "#FFE8B8", haloRgb: "245, 158, 11" } },
  { id: "orange", label: "珊瑚", desc: "鲜活 · 珊瑚橙", colors: ["#B93C0B", "#C2410C", "#FF9A6B"], tokens: { primary: "#B93C0B", secondary: "#C2410C", bright: "#FF9A6B", container: "#FFEAE0", onContainer: "#8F2F08", outline: "#FDBA8C", hover: "#FFDDCC", haloRgb: "255, 107, 53" } },
  { id: "lime", label: "青柠", desc: "元气 · 青柠绿", colors: ["#2F6B12", "#3F7A16", "#B6F05C"], tokens: { primary: "#2F6B12", secondary: "#3F7A16", bright: "#B6F05C", container: "#EDF9DA", onContainer: "#24530C", outline: "#B7E58B", hover: "#E0F5C5", haloRgb: "132, 204, 22" } },
  { id: "indigo", label: "靛蓝", desc: "克制 · 星河靛蓝", colors: ["#3730A3", "#4F46E5", "#A5B4FC"], tokens: { primary: "#3730A3", secondary: "#4F46E5", bright: "#A5B4FC", container: "#EAE9FF", onContainer: "#312E81", outline: "#A5B4FC", hover: "#DDDDFF", haloRgb: "99, 102, 241" } },
  { id: "magenta", label: "紫红", desc: "浓郁 · 兰花紫红", colors: ["#86198F", "#A21CAF", "#E879F9"], tokens: { primary: "#86198F", secondary: "#A21CAF", bright: "#E879F9", container: "#FBE7FF", onContainer: "#78126C", outline: "#E9A8F4", hover: "#F5D6FC", haloRgb: "217, 70, 239" } },
  { id: "sunset", label: "晚霞", desc: "浪漫 · 莓果晚霞", colors: ["#9D174D", "#C2185B", "#FB923C"], tokens: { primary: "#9D174D", secondary: "#C2185B", bright: "#FB923C", container: "#FFE8F0", onContainer: "#7D103D", outline: "#F9A8D4", hover: "#FFD7E5", haloRgb: "236, 72, 153" } }
];
		function findUiAccent(id) {
			return UI_ACCENTS.find((item) => item.id === id) || UI_ACCENTS[0];
		}
		function resolveUiAccent(theme, accent) {
			if (theme === "classic") return UI_CLASSIC_ACCENT_IDS.includes(accent) ? accent : "teal";
			return UI_ACCENTS.some((item) => item.id === accent) ? accent : "teal";
		}
		function uiAccentCssVars(id) {
			const t = findUiAccent(id).tokens;
			return {
				"--imqb-accent-1": t.primary,
				"--imqb-accent-2": t.secondary,
				"--imqb-accent-3": t.bright,
				"--imqb-accent-soft": `rgba(${t.haloRgb}, 0.12)`,
				"--imqb-accent-glow": `rgba(${t.haloRgb}, 0.26)`,
				"--imqb-accent-container": t.container,
				"--imqb-accent-on-container": t.onContainer,
				"--imqb-accent-outline": t.outline,
				"--imqb-accent-hover": t.hover,
				"--imqb-halo-rgb": t.haloRgb
			};
		}
		function readUiStoredValue(key, allowed, fallback) {
			try {
				if (typeof window === "undefined") return fallback;
				const value = window.localStorage.getItem(key);
				return allowed.includes(value) ? value : fallback;
			} catch (_error) {
				return fallback;
			}
		}
		function writeUiStoredValue(key, value) {
			try {
				if (typeof window !== "undefined") window.localStorage.setItem(key, value);
			} catch (_error) {}
		}
		/** 访问模式分段选择行 */
		function SegmentedRow({ label, help, value, options, onChange, disabled = false }) {
			return (0, react.createElement)("div", { className: "imqb-cfg-field" }, (0, react.createElement)("div", { className: "imqb-cfg-head" }, (0, react.createElement)("span", { className: "imqb-cfg-label" }, label), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.SegmentedControl, {
				id: `imqq-access-${label}`,
				value,
				options,
				onChange,
				label,
				disabled
			})), help === void 0 ? null : (0, react.createElement)("p", { className: "imqb-cfg-hint" }, help));
		}
		/** v0.17.1：数字字段的行内校验文案；返回空串表示合法。不再依赖浏览器原生气泡。 */
		function describeNumberError(raw, { min, max, integer } = {}) {
			const trimmed = String(raw ?? "").trim();
			const hasRange = min !== void 0 || max !== void 0;
			const rangeText = min !== void 0 && max !== void 0 ? `${min} ~ ${max}` : min !== void 0 ? `不小于 ${min}` : max !== void 0 ? `不大于 ${max}` : "";
			if (trimmed === "") return hasRange ? `此项不能为空，请输入 ${rangeText} 的数字` : "此项不能为空，请输入数字";
			const n = Number(trimmed);
			if (!Number.isFinite(n)) return "请输入有效数字";
			if (integer && !Number.isInteger(n)) return `请输入整数，不能带小数（当前填的是 ${trimmed}）`;
			if (min !== void 0 && n < min) return min !== void 0 && max !== void 0 ? `超出范围：请输入 ${rangeText} 之间的数字（当前填的是 ${trimmed}）` : `不能小于 ${min}（当前填的是 ${trimmed}）`;
			if (max !== void 0 && n > max) return min !== void 0 && max !== void 0 ? `超出范围：请输入 ${rangeText} 之间的数字（当前填的是 ${trimmed}）` : `不能大于 ${max}（当前填的是 ${trimmed}）`;
			return "";
		}
		/** v0.17.1：把浏览器原生 validity 翻译成中文行内提示（不弹原生气泡）。 */
		function nativeControlErrorMessage(el) {
			const v = el?.validity;
			if (!v || v.valid) return "";
			if (v.valueMissing) return "此项为必填项，不能留空";
			if (v.badInput) return "请输入有效数字";
			if (v.rangeUnderflow) return `超出范围：不能小于 ${el.min}（当前填的是 ${el.value || "空"}）`;
			if (v.rangeOverflow) return `超出范围：不能大于 ${el.max}（当前填的是 ${el.value || "空"}）`;
			if (v.stepMismatch) {
				const rangeText = el.min !== "" && el.max !== "" ? `请输入 ${el.min} ~ ${el.max} 之间的有效数值` : "请输入符合步长的有效数值";
				return `${rangeText}（步长 ${el.step || "1"}）`;
			}
			if (v.typeMismatch) return el.type === "email" ? "请输入有效的邮箱地址" : el.type === "url" ? "请输入有效的网址" : "请按要求的格式填写";
			if (v.patternMismatch) return el.title ? `格式不正确：${el.title}` : "格式不符合要求";
			if (v.tooShort) return `至少需要 ${el.minLength} 个字符`;
			if (v.tooLong) return `不能超过 ${el.maxLength} 个字符`;
			return "填写内容不正确，请检查";
		}
		function isCheckLikeControl(el) {
			return Boolean(el && (el.matches?.('input[type="checkbox"], input[type="radio"]') || el.closest?.('[role="switch"]')));
		}
		/** 刷新某个 .imqb-cfg-field 内原生约束控件的红框与红色原因（自定义数字字段由 React 自己管理，跳过）。 */
		function refreshNativeFieldError(field) {
			if (!field || field.getAttribute?.("data-custom-field-error") === "true") return;
			const controls = Array.from(field.querySelectorAll("input, select, textarea")).filter((c) => {
				if (c.disabled || c.readOnly || !c.willValidate || !c.validity) return false;
				if (["hidden", "button", "submit", "reset", "file", "image"].includes(c.type)) return false;
				if (c.closest(".imqb-cfg-number")) return false;
				return true;
			});
			for (const c of controls) {
				if (c.validity.valid) {
					c.classList.remove("imqb-input-invalid");
					c.removeAttribute("aria-invalid");
				}
			}
			const bad = controls.filter((c) => !c.validity.valid);
			if (bad.length === 0) {
				field.removeAttribute("data-field-error");
				field.classList.remove("imqb-field-invalid", "imqb-field-invalid--check");
				return;
			}
			for (const c of bad) {
				c.classList.add("imqb-input-invalid");
				c.setAttribute("aria-invalid", "true");
			}
			field.setAttribute("data-field-error", nativeControlErrorMessage(bad[0]));
			field.classList.add("imqb-field-invalid");
			field.classList.toggle("imqb-field-invalid--check", bad.every(isCheckLikeControl));
		}
		function applyNativeControlValidation(el) {
			if (!el || el.nodeType !== 1 || !el.matches?.("input, select, textarea")) return;
			if (["hidden", "button", "submit", "reset", "file", "image"].includes(el.type)) return;
			if (el.closest?.(".imqb-cfg-number")) return;
			const field = el.closest?.(".imqb-cfg-field");
			if (!field) return;
			refreshNativeFieldError(field);
		}
		/** 设置页表单字段事件（input/change/blur）统一走行内校验，实时标红/清红。 */
		function handleSettingsFormFieldEvent(event) {
			const el = event?.target;
			if (!el || el.nodeType !== 1) return;
			if (el.closest?.(".imqb-cfg-number")) return;
			applyNativeControlValidation(el);
		}
		/** 提交前整表校验：返回所有出错控件；自定义数字字段(error 由 React 渲染)与原生约束字段都覆盖。 */
		function validateSettingsFormInline(formEl) {
			const bad = [];
			for (const field of formEl.querySelectorAll('.imqb-cfg-field[data-custom-field-error="true"]')) {
				// 自定义数字字段的红框/红字由 React 状态渲染；不能直接改内层 input 的 class/aria（宿主 Input 的
				// className 只挂在外层 span 上，React 不会清理手动加的类，改对后内层红框会残留）。
				const control = field.querySelector("input, select, textarea") || field;
				bad.push(control);
			}
			for (const field of formEl.querySelectorAll(".imqb-cfg-field")) {
				if (field.getAttribute("data-custom-field-error") === "true") continue;
				refreshNativeFieldError(field);
				if (field.getAttribute("data-field-error")) {
					const control = field.querySelector("input, select, textarea") || field;
					bad.push(control);
				}
			}
			for (const el of formEl.querySelectorAll("input, select, textarea")) {
				if (el.disabled || el.readOnly || !el.willValidate || !el.validity) continue;
				if (["hidden", "button", "submit", "reset", "file", "image"].includes(el.type)) continue;
				if (el.closest(".imqb-cfg-number") || el.closest(".imqb-cfg-field")) continue;
				if (!el.validity.valid) {
					el.classList.add("imqb-input-invalid");
					el.setAttribute("aria-invalid", "true");
					bad.push(el);
				} else {
					el.classList.remove("imqb-input-invalid");
					el.removeAttribute("aria-invalid");
				}
			}
			return bad;
		}
		/** v0.17.1：外部重置草稿（撤销修改 / 刷新配置）时清掉原生约束字段上手动加的校验痕迹；自定义数字字段由 React 自己管理，跳过。 */
		function clearNativeFieldErrors(formEl) {
			if (!formEl) return;
			for (const field of formEl.querySelectorAll(".imqb-cfg-field")) {
				if (field.closest(".imqb-cfg-number") || field.hasAttribute("data-custom-field-error")) continue;
				field.removeAttribute("data-field-error");
				field.classList.remove("imqb-field-invalid", "imqb-field-invalid--check");
				for (const c of field.querySelectorAll("input, select, textarea")) {
					if (c.closest(".imqb-cfg-number")) continue;
					c.classList.remove("imqb-input-invalid");
					if (c.getAttribute("aria-invalid") === "true") c.removeAttribute("aria-invalid");
				}
			}
		}
		/** v0.17.1：外部重置草稿时递增的 nonce 上下文；数字输入框借此清掉本地残留的非法文本与红字。 */
		const NumberFieldResetContext = (0, react.createContext)(0);
		/** 数字输入：本地保留编辑中的文本，只有合法数字才提交到草稿；填错时红框 + 在原浅灰注释下方显示红色原因。 */
		function ExtrasNumberField({ id, label, value, min, max, step, integer = false, disabled, help, onChange }) {
			const resetNonce = (0, react.useContext)(NumberFieldResetContext);
			const initial = value === void 0 || value === null ? "" : String(value);
			const [text, setText] = (0, react.useState)(initial);
			(0, react.useEffect)(() => {
				// value 变化（本字段合法提交 / 外部保存确认）或外部重置草稿（撤销修改 / 刷新配置）时，
				// 都把本地文本同步为当前值；外部重置时即使 value 没变也会执行，避免残留红框红字。
				setText(value === void 0 || value === null ? "" : String(value));
			}, [value, resetNonce]);
			const error = describeNumberError(text, { min, max, integer });
			return (0, react.createElement)("div", {
				className: "imqb-cfg-field imqb-cfg-number" + (error ? " imqb-field-invalid" : ""),
				"data-custom-field-error": error ? "true" : void 0,
				"data-field-error": error || void 0
			}, (0, react.createElement)("label", {
				className: "imqb-cfg-label",
				htmlFor: id
			}, label), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
				id,
				type: "text",
				inputMode: step !== void 0 && step < 1 ? "decimal" : "numeric",
				autoComplete: "off",
				className: "imqb-cfg-input imqb-cfg-num-input" + (error ? " imqb-input-invalid" : ""),
				value: text,
				disabled,
				"aria-invalid": error ? "true" : void 0,
				onChange: (event) => {
					const raw = event.target.value;
					setText(raw);
					if (describeNumberError(raw, { min, max, integer }) !== "") return;
					onChange(Number(raw));
				},
				onBlur: () => {
					if (describeNumberError(text, { min, max, integer }) === "") setText(String(Number(text)));
				}
			}), help === void 0 ? null : (0, react.createElement)("p", { className: "imqb-cfg-hint" }, help), error ? (0, react.createElement)("p", {
				className: "imqb-cfg-error",
				role: "alert"
			}, error) : null);
		}
		/** 设置页：语音合成多引擎面板（引擎切换 / 音色查询与试听 / 语速 / 各引擎配置）。v0.10.0 */
		/** v0.15.1：自动语音回复设置 —— 一个总开关（关=不发语音）+ 字数上限（多少字以内才发语音）+ 是否群聊也发 */
		function AutoVoiceSettings({ autoVoice, maxChars, busy, onPatch }) {
			const mode = ["c2c", "all"].includes(String(autoVoice)) ? String(autoVoice) : "off";
			const enabled = mode !== "off";
			const fallbackMax = Number.isFinite(Number(maxChars)) && Number(maxChars) > 0 ? Math.round(Number(maxChars)) : 60;
			return (0, react.createElement)(react.Fragment, null,
				(0, react.createElement)(CfgSwitch, {
					key: "tts-autoVoice",
					label: "自动语音回复（短文字回复直接发成语音条）",
					checked: enabled,
					onChange: (value) => onPatch("autoVoice", value ? (mode === "all" ? "all" : "c2c") : "off"),
					help: "总开关：关闭 = 一律不发语音（只发文字）；开启后，机器人纯文字的普通回复不超过下面「多少字以内发语音」的字数时，会自动用当前 TTS 引擎合成语音条直接发出；超出字数、含链接/代码块/markdown 或合成失败时照常发文字。"
				}),
				enabled ? (0, react.createElement)(ExtrasNumberField, {
					key: "tts-autoVoice-max",
					id: "imqq-extras-tts-autoVoiceMaxChars",
					label: "多少字以内发语音",
					value: fallbackMax,
					min: 10,
					max: 300,
					integer: true,
					disabled: busy,
					help: "可填 10 ~ 300 的整数，默认 60 字：回复去掉 @ 和格式符号后 ≤ 这个字数就发语音，超过就发文字。改完后点底部「保存配置」生效。",
					onChange: (value) => onPatch("autoVoiceMaxChars", value)
				}) : null,
				enabled ? (0, react.createElement)(CfgSwitch, {
					key: "tts-autoVoice-group",
					label: "群聊也自动语音回复",
					checked: mode === "all",
					onChange: (value) => onPatch("autoVoice", value ? "all" : "c2c"),
					help: "关闭时只对私聊生效；开启后群聊里的短文字回复也会发成语音条（同样受上面的字数上限约束）。"
				}) : null);
		}
		function TtsSettings({ tts, defaultValue, busy, onPatch, onPatchMany, appId }) {
			const withApp = (payload) => (appId ? { ...payload, appId } : payload);
			const provider = TTS_PROVIDERS.some((p) => p.id === tts.provider) ? tts.provider : "edge";
			const meta = TTS_PROVIDERS.find((p) => p.id === provider) ?? TTS_PROVIDERS[0];
			const [voiceState, setVoiceState] = (0, react.useState)({ loading: true, error: null, voices: [], source: "", note: "", total: 0 });
			const [preview, setPreview] = (0, react.useState)({ busy: false, ok: true, note: "" });
			const aliveRef = (0, react.useRef)(true);
			const audioRef = (0, react.useRef)(null);
			const ttsRef = (0, react.useRef)(tts);
			ttsRef.current = tts;
			(0, react.useEffect)(() => () => {
				aliveRef.current = false;
				try { audioRef.current?.pause?.(); } catch { /* 忽略 */ }
			}, []);
			const loadVoices = (0, react.useCallback)(async (refresh) => {
				setVoiceState((prev) => ({ ...prev, loading: true, error: null }));
				try {
					const res = await rpcCall(TTS_RPC_ENDPOINT, TTS_METHODS.voices, withApp({
						provider: ttsRef.current.provider || "edge",
						creds: ttsRef.current,
						refresh: refresh === true
					}), 6e4);
					if (!aliveRef.current) return;
					const list = Array.isArray(res.voices) ? res.voices : [];
					setVoiceState({ loading: false, error: null, voices: list, source: res.source || "", note: res.note || "", total: Number.isFinite(res.total) ? res.total : list.length });
				} catch (err) {
					if (!aliveRef.current) return;
					const code = err && typeof err === "object" ? err.code : void 0;
					const raw = err instanceof Error ? err.message : String(err);
					const message = code === RPC_ERROR_CODES.routeMissing
						? "宿主仍在运行旧版插件，还没有「语音合成」接口。请彻底退出 DeepSeek Harness（托盘图标右键退出）后重新打开，再点「查询音色」。"
						: code === RPC_ERROR_CODES.pluginReloading
							? "插件正在重载，请稍等几秒后再点「查询音色」。"
							: raw;
					setVoiceState({ loading: false, error: message, voices: [], source: "", note: "", total: 0 });
				}
			}, [appId]);
			(0, react.useEffect)(() => {
				aliveRef.current = true;
				loadVoices(false);
			}, [provider, loadVoices]);
			const currentVoice = typeof tts.voice === "string" && tts.voice.trim() !== "" ? tts.voice.trim() : meta.defaultVoice;
			const selectProvider = (nextId) => {
				const next = TTS_PROVIDERS.find((p) => p.id === nextId);
				if (next === void 0 || next.id === provider) return;
				onPatchMany({ provider: next.id, voice: next.defaultVoice });
				setPreview({ busy: false, ok: true, note: "" });
			};
			const runPreview = async () => {
				setPreview({ busy: true, ok: true, note: "正在合成试听…" });
				try {
					const res = await rpcCall(TTS_RPC_ENDPOINT, TTS_METHODS.preview, withApp({
						provider,
						voice: currentVoice,
						speed: ttsRef.current.speed ?? defaultValue.speed,
						creds: ttsRef.current
					}), 9e4);
					if (!aliveRef.current) return;
					if (typeof res.dataUrl === "string" && res.dataUrl !== "") {
						try { audioRef.current?.pause?.(); } catch { /* 忽略 */ }
						const audio = new Audio(res.dataUrl);
						audioRef.current = audio;
						try { await audio.play(); } catch { /* 浏览器可能拦截自动播放 */ }
					}
					setPreview({
						busy: false,
						ok: true,
						note: `试听已生成：${meta.label}｜${res.voice || currentVoice}${res.note ? "｜" + res.note : ""}（${Math.max(1, Math.round((res.bytes || 0) / 1024))}KB）`
					});
				} catch (err) {
					if (!aliveRef.current) return;
					setPreview({ busy: false, ok: false, note: "试听失败：" + (err instanceof Error ? err.message : String(err)) });
				}
			};
			const textField = (key, label, placeholder, hint, inputProps) => (0, react.createElement)("div", { className: "imqb-cfg-field", key: "tts-" + key },
				(0, react.createElement)("label", { className: "imqb-cfg-label", htmlFor: "imqq-extras-tts-" + key }, label),
				(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
					id: "imqq-extras-tts-" + key,
					className: "imqb-cfg-input",
					value: typeof tts[key] === "string" ? tts[key] : defaultValue[key] ?? "",
					placeholder,
					autoComplete: "off",
					disabled: busy,
					onChange: (event) => onPatch(key, event.target.value),
					...inputProps
				}),
				hint ? (0, react.createElement)("p", { className: "imqb-cfg-hint" }, hint) : null);
			const secret = { type: "password", autoComplete: "new-password" };
			let providerFields;
			if (provider === "edge") providerFields = [
				textField("pitch", "音调（Edge 专属）", "+12Hz", "Edge 音调格式，如 +12Hz / -5Hz / +0Hz；其他引擎忽略此项。")
			];
			else if (provider === "doubao") providerFields = [
				textField("doubaoKey", "API Key", "粘贴豆包语音 API Key", "火山引擎语音控制台获取；仅保存在本机配置里。", secret),
				textField("doubaoModel", "模型 ID", "doubao-seed-tts-3.0", "默认 doubao-seed-tts-3.0（豆包语音合成大模型 3.0）。"),
				textField("doubaoAccessKey", "AccessKey（可选，用于向服务器查询音色列表）", "火山引擎 AccessKey"),
				textField("doubaoSecretKey", "SecretKey（可选）", "火山引擎 SecretKey", "填了 AccessKey + SecretKey 后，「查询音色」会调用火山引擎 OpenAPI ListSpeakers 拉取账号可用音色；不填则用内置 3.0 音色表。", secret),
				textField("doubaoBaseUrl", "接口地址（可选）", "https://voice.cn-beijing.volces.com", "留空用默认北京地域地址。")
			];
			else if (provider === "mimo") providerFields = [
				textField("mimoKey", "API Key", "粘贴小米 MiMo API Key", "Xiaomi MiMo 开放平台获取（请求头 api-key）。", secret),
				textField("mimoModel", "模型 ID", "mimo-v2.5-tts", "默认 mimo-v2.5-tts；也可填 mimo-v2.5-tts-voicedesign，此时「默认音色」填音色描述文字。"),
				textField("mimoBaseUrl", "接口地址（可选）", "https://api.xiaomimimo.com/v1/chat/completions", "留空用官方默认地址。")
			];
			else if (provider === "bailian") providerFields = [
				textField("bailianKey", "DashScope API Key", "sk-…", "阿里云百炼控制台 → API Key。", secret),
				textField("bailianModel", "模型 ID", "qwen3-tts-flash", "默认 qwen3-tts-flash；也可填 qwen-audio-3.1-tts-flash / cosyvoice-v3-flash 等。"),
				textField("bailianBaseUrl", "接口地址（可选）", "https://dashscope.aliyuncs.com", "留空用默认北京地域；用 cosyvoice-* / qwen-audio-* 模型时填工作空间地址，如 https://<WorkspaceId>.cn-beijing.maas.aliyuncs.com。")
			];
			else if (provider === "gptsovits") providerFields = [
				textField("gptUrl", "服务地址", "http://127.0.0.1:9880", "GPT-SoVITS api_v2.py 的地址，插件会 POST {地址}/tts。"),
				textField("gptRefAudio", "参考音频路径（默认音色）", "D:\\ref\\voice.wav", "GPT-SoVITS 所在机器上的参考音频文件路径；填了它就会有一个名为「默认」的音色。"),
				textField("gptPromptText", "参考文本（可空）", "参考音频对应的文字", "参考音频说了什么；GPT-SoVITS 建议填写以提高还原度。"),
				textField("gptPromptLang", "参考音频语言", "zh", "zh / ja / en / ko / yue 等，默认 zh。"),
				textField("gptTextLang", "合成语言", "zh", "zh / ja / en / ko / yue 等，默认 zh。"),
				(0, react.createElement)("div", { className: "imqb-cfg-field", key: "tts-gptVoices" },
					(0, react.createElement)("label", { className: "imqb-cfg-label", htmlFor: "imqq-extras-tts-gptVoices" }, "多音色预设（每行一个）"),
					(0, react.createElement)("textarea", {
						id: "imqq-extras-tts-gptVoices",
						value: typeof tts.gptVoices === "string" ? tts.gptVoices : "",
						placeholder: "猫娘|D:\\ref\\cat.wav|今天也要开心哦|zh\n御姐|D:\\ref\\jie.wav||zh",
						rows: 3,
						disabled: busy,
						onChange: (event) => onPatch("gptVoices", event.target.value)
					}),
					(0, react.createElement)("p", { className: "imqb-cfg-hint" }, "格式：音色名|参考音频路径|参考文本（可空）|语言（可空，默认 zh）；也支持 JSON 数组 [{name, refAudio, promptText}]。这些名字会出现在音色下拉里。"))
			];
			else providerFields = [
				textField("openaiUrl", "服务地址", "http://127.0.0.1:8000/v1", "兼容 /v1/audio/speech 的地址，插件会 POST {地址}/audio/speech。"),
				textField("openaiKey", "API Key（本地可留空）", "sk-…", "", secret),
				textField("openaiModel", "模型 ID", "tts-1", "按你的服务要求填，如 tts-1 / gpt-4o-mini-tts / fish-speech 等。"),
				textField("openaiVoices", "自定义音色（逗号分隔）", "alloy, nova", "会合并到音色下拉最前面；也可以在「默认音色」里直接手填任意音色名。")
			];
			return (0, react.createElement)("div", { className: "imqb-tts-panel" },
				(0, react.createElement)("div", { className: "imqb-cfg-field", key: "tts-provider" },
					(0, react.createElement)("label", { className: "imqb-cfg-label", htmlFor: "imqq-extras-tts-provider" }, "语音引擎"),
					(0, react.createElement)("select", {
						id: "imqq-extras-tts-provider",
						className: "imqb-cfg-input",
						value: provider,
						disabled: busy,
						onChange: (event) => { selectProvider(event.target.value); }
					}, ...TTS_PROVIDERS.map((p) => (0, react.createElement)("option", { key: p.id, value: p.id }, p.label))),
					(0, react.createElement)("p", { className: "imqb-cfg-hint" }, meta.hint)),
				(0, react.createElement)("div", { className: "imqb-cfg-field", key: "tts-voice" },
					(0, react.createElement)("label", { className: "imqb-cfg-label", htmlFor: "imqq-extras-tts-voice" }, "默认音色"),
					(0, react.createElement)("div", { className: "imqb-tts-voices" },
						(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
							id: "imqq-extras-tts-voice",
							className: "imqb-cfg-input",
							value: typeof tts.voice === "string" ? tts.voice : "",
							placeholder: meta.defaultVoice,
							disabled: busy,
							onChange: (event) => onPatch("voice", event.target.value)
						}),
						(0, react.createElement)("select", {
							className: "imqb-cfg-input",
							value: voiceState.voices.some((v) => v.id === currentVoice) ? currentVoice : "",
							disabled: busy || voiceState.loading || voiceState.voices.length === 0,
							"aria-label": "从音色列表选择",
							onChange: (event) => { if (event.target.value !== "") onPatch("voice", event.target.value); }
						},
							(0, react.createElement)("option", { value: "" }, voiceState.loading ? "正在加载音色列表…" : voiceState.voices.length === 0 ? "暂无可用音色（可直接在上方手填）" : `从音色列表选择（共 ${voiceState.total || voiceState.voices.length} 个）`),
							...voiceState.voices.map((v) => (0, react.createElement)("option", { key: v.id, value: v.id }, [v.name && v.name !== v.id ? v.name : "", v.id, v.gender || "", v.langLabel || v.lang || ""].filter(Boolean).join(" · ")))),
						(0, react.createElement)("div", { className: "imqb-tts-actions" },
							(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", variant: "outline", size: "sm", disabled: busy || voiceState.loading, onClick: () => { loadVoices(true); } }, "查询音色"),
							(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { type: "button", variant: "outline", size: "sm", disabled: busy || preview.busy, onClick: () => { runPreview(); } }, preview.busy ? "试听合成中…" : "试听当前音色")),
						voiceState.error ? (0, react.createElement)("p", { className: "imqb-tts-error", role: "alert" }, "音色列表查询失败：" + voiceState.error) : voiceState.note ? (0, react.createElement)("p", { className: "imqb-tts-note" }, voiceState.note) : null,
						preview.note ? (0, react.createElement)("p", { className: preview.ok ? "imqb-tts-note" : "imqb-tts-error", role: preview.ok ? "status" : "alert" }, preview.note) : null)),
				(0, react.createElement)("div", { className: "imqb-tts-grid" },
					(0, react.createElement)("div", { className: "imqb-cfg-field", key: "tts-tone" },
						(0, react.createElement)("label", { className: "imqb-cfg-label", htmlFor: "imqq-extras-tts-tone" }, "默认语气（情绪）"),
						(0, react.createElement)("select", {
							id: "imqq-extras-tts-tone",
							className: "imqb-cfg-input",
							value: TTS_TONES.some((t) => t.id === tts.tone) ? tts.tone : "neutral",
							disabled: busy,
							onChange: (event) => onPatch("tone", event.target.value)
						}, ...TTS_TONES.map((t) => (0, react.createElement)("option", { key: t.id, value: t.id }, t.label))),
						(0, react.createElement)("p", { className: "imqb-cfg-hint" }, "智能体可以在聊天里用 tts_tone 工具随时改语气和语速（只影响当次运行，不改这里的设置）；这里设的是默认语气。")),
					(0, react.createElement)(ExtrasNumberField, {
						key: "tts-speed",
						id: "imqq-extras-tts-speed",
						label: "语速倍率",
						value: tts.speed ?? defaultValue.speed,
						min: 0.5,
						max: 2,
						step: 0.05,
						disabled: busy,
						help: `0.5（慢）~ 2.0（快），1 为正常；${meta.label}：${meta.speedNote}。聊天里智能体可用 tts_tone 随时改语气/语速，也可单次传 speed 临时调整。`,
						onChange: (value) => onPatch("speed", value)
					}),
					(0, react.createElement)("div", { className: "imqb-cfg-field", key: "tts-format" },
						(0, react.createElement)("label", { className: "imqb-cfg-label", htmlFor: "imqq-extras-tts-format" }, "语音文件格式"),
						(0, react.createElement)("select", {
							id: "imqq-extras-tts-format",
							className: "imqb-cfg-input",
							value: tts.format === "silk" ? "silk" : "mp3",
							disabled: busy,
							onChange: (event) => onPatch("format", event.target.value)
						},
							(0, react.createElement)("option", { value: "mp3" }, "mp3（推荐，发送快）"),
							(0, react.createElement)("option", { value: "silk" }, "silk（QQ 语音条，需 ffmpeg；silk-wasm 已内置）")),
						(0, react.createElement)("p", { className: "imqb-cfg-hint" }, "选 silk 时合成后自动转 silk（silk-wasm 已随插件内置，不再需要单独安装）；仅缺外部 ffmpeg 时自动回退 mp3 并在结果里注明。")),
					(0, react.createElement)(ExtrasNumberField, {
						key: "tts-maxchars",
						id: "imqq-extras-tts-maxchars",
						label: "单次合成最大字数",
						value: tts.maxChars ?? defaultValue.maxChars,
						min: 1,
						max: 5000,
						disabled: busy,
						onChange: (value) => onPatch("maxChars", value)
					})),
				(0, react.createElement)("div", { className: "imqb-tts-section" }, `「${meta.label}」专属配置`),
				(0, react.createElement)("div", { className: "imqb-tts-grid" }, ...providerFields));
		}
		const MODE_OPTIONS = [
			{
				value: "open",
				label: "所有人"
			},
			{
				value: "allowlist",
				label: "白名单"
			},
			{
				value: "disabled",
				label: "关闭"
			}
		];
		/** 会话忙时新消息的处理方式（默认由 ConfigSchema 与表单共同兜底为 queue） */
		const MESSAGE_HANDLING_OPTIONS = [{
			value: "queue",
			label: "排队"
		}, {
			value: "interrupt",
			label: "插话"
		}];
		const DRAFT_STORAGE_KEY = "im-qqbot/config-draft/v1";
		function storedDraft() {
			try {
				const text = sessionStorage.getItem(DRAFT_STORAGE_KEY);
				return text === null ? void 0 : parseConfigDraft(JSON.parse(text));
			} catch (_error) {
				return;
			}
		}
		/** Keep an edited form through a client reload without storing credential fields. */
		function storeDraft(draft) {
			try {
				if (isConfigDirty(draft.baseline, draft.form)) sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(configDraft(draft.baseline, draft.form)));
				else sessionStorage.removeItem(DRAFT_STORAGE_KEY);
			} catch (_error) {}
		}
		function matchesSavedConfig(config, expected) {
			return config.appId === expected.appId && !isConfigDirty(config, {
				...config,
				...expected.changed
			});
		}
		function waitForReadback(signal, delay) {
			return new Promise((resolve) => {
				const finish = () => {
					clearTimeout(timer);
					signal.removeEventListener("abort", finish);
					resolve();
				};
				const timer = setTimeout(finish, delay);
				signal.addEventListener("abort", finish, { once: true });
				if (signal.aborted) finish();
			});
		}
		/** HMR can briefly serve the old plugin fiber after its profile patch was written. */
		/** 配置读取统一出口：主机器人走 CONFIG 端点，非主机器人走 manager 端点。 */
		function configReadCall(managerAppId, timeoutMs, signal) {
			return managerAppId === null
				? rpcCall(CONFIG_RPC_ENDPOINT, CONFIG_METHODS.configGet, {}, timeoutMs, signal)
				: rpcCall(MANAGER_RPC_ENDPOINT, MANAGER_METHODS.configGet, { appId: managerAppId }, timeoutMs, signal);
		}
		/** 服务端业务错误可能是字符串或 {code,message} 信封，统一取可读文案。 */
		function rpcBodyError(body, fallback) {
			const error = body?.error;
			if (error === void 0 || error === null) return fallback;
			return typeof error === "string" ? error : error.message ?? fallback;
		}
		async function confirmSavedConfig(expected, signal, managerAppId = null) {
			const deadline = Date.now() + 5e3;
			for (let attempt = 0; attempt < 6 && !signal.aborted; attempt += 1) {
				const remaining = deadline - Date.now();
				if (remaining <= 0) break;
				try {
					const result = await configReadCall(managerAppId, Math.min(1e3, remaining), signal);
					const config = result?.config?.appId === void 0 && managerAppId !== null
						? { ...result.config, appId: managerAppId }
						: result?.config;
					if (matchesSavedConfig(config, expected)) return config;
				} catch (_error) {}
				if (!signal.aborted) await waitForReadback(signal, Math.min(400, Math.max(0, deadline - Date.now())));
			}
		}
		/** Settings editor with recoverable requests and a draft protected from binding refreshes. */
		/**
		* v0.24.0：设置页全局搜索索引（跨 14 个主题）。keywords 用于匹配，theme/section 用于跳转定位。
		*/
		/**
		 * v0.37.0：设置页全局搜索索引（跨全部 QQ_THEME_IDS 主题）。keywords 用于匹配，theme/section 用于跳转定位。
		 * section 必须是目标主题内 subblock 标题的子串；不填则跳到主题顶部。
		 */
		const SETTINGS_SEARCH_INDEX = [
			{ theme: "users", label: "用户管理（超级管理员 / 管理员 / 白名单 / 访客 / 黑名单）", keywords: "用户管理 超级管理员 管理员 白名单 访客 黑名单 openid 角色 权限 名单 人员" },
			{ theme: "access", label: "接入与绑定（扫码 / 手动凭据 / 更换凭据 / 解绑）", keywords: "接入 绑定 扫码 二维码 凭据 appid secret 更换凭据 解绑 连接状态 机器人账号" },
			{ theme: "appearance", label: "界面主题（经典默认 / 流光溢彩）", keywords: "主题 色彩 外观 皮肤 界面 经典 流光溢彩 流光 新款 老款 默认 theme", section: "界面主题" },
			{ theme: "appearance", label: "主题色彩（12 套完整色系）", keywords: "主题 色彩 配色 色系 蓝绿 海蓝 薄荷 冰川 紫罗兰 玫瑰 琥珀 珊瑚 青柠 靛蓝 紫红 晚霞 颜色 accent color", section: "主题色彩" },
			{ theme: "chat", label: "聊天与回复（消息触发 / 流式输出 / 引用 @ / 分条发送）", keywords: "聊天 回复 触发 流式 分条 引用 @ 消息处理 冷场 主动冒泡 heartbeat" },
			{ theme: "chat", label: "冷场主动冒泡", keywords: "冷场 主动冒泡 冒泡 主动发言 heartbeat 活跃", section: "冷场主动冒泡" },
			{ theme: "chat", label: "会话与可靠性（自动压缩 / 失败重试）", keywords: "会话 可靠性 自动压缩 压缩 重试 失败重试 autoCompact retry", section: "会话与可靠性" },
			{ theme: "model", label: "统一模型库（大语言 / 图片 / 视频 / 视频生成 / 语音 / 审核模型）", keywords: "统一模型库 模型库 模型 大语言 图片模型 视频 审核 语音 视频生成 添加模型 删除模型 视觉理解 视觉模型 表情包管理模型 修复模型 定时模型 翻译模型", section: "统一模型库" },
			{ theme: "model", label: "Agent 预设与工作目录", keywords: "agent 预设 工作目录 cwd 目录", section: "Agent 预设" },
			{ theme: "model", label: "补充提示词（群聊 / 私聊）", keywords: "补充提示词 提示词 群聊提示词 私聊提示词 groupPrompt directPrompt", section: "补充提示词" },
			{ theme: "model", label: "插件提示词（只读展示）", keywords: "插件提示词 嵌入提示词 只读 prompt 提示词", section: "插件提示词" },
			{ theme: "media", label: "图片与文件（文件发送 / 发送目录）", keywords: "图片 文件 发送 发送目录 媒体 目录 sendDir present 交付文件 自动发送" },
			{ theme: "media", label: "文件发送（自动发送交付文件 / 单轮最多发送文件数）", keywords: "文件发送 交付文件 present 自动发送 开关 单轮 上限 最多 maxFiles sendPresentedFiles", section: "文件发送" },
			{ theme: "media", label: "办公文件工具箱（Word / Excel / PPT / PDF / 图片转换）", keywords: "办公 工具箱 office pdf word excel ppt markdown html 图片转换 压缩 ocr 文档", section: "办公文件工具箱" },
			{ theme: "interact", label: "提问与审批（提问超时 / 审批规则 / 确认操作）", keywords: "提问 审批 确认 授权 交互 审批规则 敏感操作 超时 askTimeoutMs" },
			{ theme: "interact", label: "提问设置（超时时间）", keywords: "提问 超时 时间 askTimeoutMs 问答 回答 选项 按钮 多题", section: "提问设置" },
			{ theme: "interact", label: "敏感权限私发给超级管理员（审批 / 高危确认私聊超管）", keywords: "敏感 权限 私发 私聊 超级管理员 超管 审批 确认 高危 approval superadmin", section: "敏感权限私发给超级管理员" },
			{ theme: "interact", label: "高危工具确认（管理员点按钮确认 / 高危工具名单）", keywords: "高危 工具 确认 管理员 按钮 名单 confirmTools highRiskConfirm", section: "高危工具确认" },
			{ theme: "interact", label: "提问方式与审批安全规则说明", keywords: "提问方式 审批规则 安全规则 允许多一次 拒绝 转发无效", section: "审批与安全规则" },
			{ theme: "voice", label: "语音合成（TTS / 引擎 / 音色 / 自动语音回复）", keywords: "语音 合成 TTS 音色 引擎 edge 豆包 小米 百炼 sovits openai 语速 自动语音", section: "语音合成" },
			{ theme: "voice", label: "多角色音色预设", keywords: "多角色 音色预设 voicePresets 角色 语气 预设", section: "多角色音色预设" },
			{ theme: "voice", label: "语音对话与音视频转写摘要", keywords: "语音对话 转写 摘要 ASR 语音识别 音视频 mediaInsight", section: "音视频文件转写" },
			{ theme: "sticker", label: "表情包库与管理模型", keywords: "表情包 表情 sticker 管理模型 自动整理 标签 图库 体检 清理重复", section: "表情包" },
			{ theme: "sticker", label: "表情包生成工坊", keywords: "表情包生成 工坊 制作表情 stickerWorkshop 生成", section: "表情包生成工坊" },
			{ theme: "sticker", label: "以图找表情包", keywords: "以图找表情包 sticker_find_by_image 找表情 识图 搜表情", section: "以图找表情包" },
			{ theme: "sticker", label: "表情包自动收藏", keywords: "自动收藏 表情包 收藏 关键词 stickerCollect", section: "表情包自动收藏" },
			{ theme: "enhance", label: "群内发言策略（多机器人防抢话）", keywords: "群聊 群内 发言策略 抢话 抢答 冷却 多机器人 禁言", section: "群内发言策略" },
			{ theme: "enhance", label: "群聊上下文摘要", keywords: "群聊 上下文 摘要 总结 groupSummary", section: "群聊上下文摘要" },
			{ theme: "enhance", label: "群聊智能纪要与导出", keywords: "群聊 纪要 智能纪要 导出 总结 groupReport 会议", section: "群聊智能纪要" },
			{ theme: "enhance", label: "群/用户级人设与称呼", keywords: "人设 称呼 群人设 用户人设 persona", section: "群/用户级人设" },
			{ theme: "enhance", label: "群报名接龙与简易记账", keywords: "报名 接龙 记账 AA 群投票 记账本 团建 groupBoard", section: "群报名接龙" },
			{ theme: "enhance", label: "AI 自动化规则", keywords: "自动化 规则 触发 关键词 定时 动作 automation", section: "AI 自动化规则" },
			{ theme: "enhance", label: "聊天周报 / 月报", keywords: "周报 月报 报告 聊天统计 活跃 排行 热词 chatReport", section: "聊天周报" },
			{ theme: "enhance", label: "日常工具箱", keywords: "工具箱 二维码 时间戳 单位换算 json 密码 uuid base64 哈希 短链 toolbox", section: "日常工具箱" },
			{ theme: "assistant", label: "外源内容安全防护（提示词注入检测 / 隐私脱敏）", keywords: "安全 防护 注入 prompt injection 提示词注入 脱敏 隐私 手机号 身份证 银行卡 content_guard", section: "外源内容安全防护" },
			{ theme: "assistant", label: "智能收件箱与群风格学习", keywords: "智能收件箱 收件箱 OCR 摘要 归档 知识库 待办 inbox 群风格 风格学习 人设建议 group_style", section: "智能收件箱与群风格" },
			{ theme: "assistant", label: "群互动小游戏与积分榜", keywords: "小游戏 积分 签到 排行榜 猜数字 抽签 lucky game 互动", section: "群互动小游戏" },
			{ theme: "assistant", label: "图片转表格 / 公式 / 文本", keywords: "图片 表格 csv 公式 latex 数学题 OCR 截图 识别 image_extract", section: "图片转表格与公式识别" },
			{ theme: "assistant", label: "插件一键升级与回滚", keywords: "升级 更新 回滚 版本 npm update rollback plugin_update", section: "插件一键升级与回滚" },
			{ theme: "email", label: "邮箱接入（QQ / 163 / Outlook / Gmail / 自定义 IMAP SMTP）", keywords: "邮箱 邮件 邮箱接入 QQ邮箱 163 网易 Outlook Gmail 谷歌邮箱 IMAP SMTP 授权码 oauth2 email", section: "邮箱接入" },
			{ theme: "email", label: "跨群公告与多机器人协作", keywords: "跨群 公告 广播 broadcast 多机器人 协作 交接 handoff bot", section: "跨群公告与多机器人协作" },
			{ theme: "search", label: "联网搜索与热榜（必应 / 今日热榜 / B 站热榜）", keywords: "搜索 必应 bing 热榜 联网 rebang", section: "联网搜索与热榜" },
			{ theme: "search", label: "论文检索与 PDF 摘录", keywords: "论文 检索 论文检索 pdf 摘录 paper arxiv openalex", section: "论文检索" },
			{ theme: "search", label: "网页阅读与稍后读", keywords: "网页阅读 稍后读 webread read_later 抓网页", section: "网页阅读与稍后读" },
			{ theme: "search", label: "网页变化监控", keywords: "网页监控 网页变化 监控 更新 网页 webMonitor", section: "网页变化监控" },
			{ theme: "files", label: "知识库问答（上传资料 / 检索 / 来源回答）", keywords: "知识库 问答 knowledge 文档 检索 topK 分段 上传资料", section: "知识库问答" },
			{ theme: "files", label: "AI 知识库文件管理（Windows 风格文件树 / 上传 / 分类 / 重命名 / 删除）", keywords: "文件管理 文件树 文件夹 目录 上传 解析 重命名 删除 分类 下载 预览 快速访问 搜索 文件系统 本地", section: "AI 知识库文件管理" },
			{ theme: "files", label: "知识库文件夹增量同步", keywords: "文件夹 同步 增量 知识库 目录 knowledgeSync 自动同步", section: "知识库文件夹增量同步" },
			{ theme: "video", label: "B 站视频 / QQ 音乐 / 视频制作", keywords: "视频 B站 bilibili QQ音乐 音乐 视频制作 抽帧 字幕 弹幕", section: "B 站" },
			{ theme: "productivity", label: "待办与任务板", keywords: "待办 任务 todo 负责人 优先级 截止", section: "待办与任务板" },
			{ theme: "productivity", label: "每日简报（晨报 / 晚报）", keywords: "简报 晨报 晚报 每日 briefing 天气 新闻", section: "每日简报" },
			{ theme: "productivity", label: "定时 AI 任务（自定义 Cron）", keywords: "定时 cron aiJobs 定时任务 定时 AI 任务", section: "定时 AI 任务" },
			{ theme: "productivity", label: "定时订阅播报（天气 / RSS / GitHub / 新闻）", keywords: "订阅 播报 定时订阅 RSS GitHub 天气 subscriptions", section: "定时订阅播报" },
			{ theme: "usage", label: "翻译与双语群聊", keywords: "翻译 双语 群聊 术语表 translate targetLang", section: "翻译与双语群聊" },
			{ theme: "usage", label: "Token 用量与费用统计", keywords: "用量 费用 token 预算 价格 usage 统计", section: "Token 用量" },
			{ theme: "usage", label: "用量费用面板与预算告警", keywords: "费用面板 预算 告警 用量费用", section: "用量费用面板" },
			{ theme: "security", label: "权限隔离总开关与三级预设", keywords: "权限 隔离 安全 预设 管理员 访客 信任 角色", section: "启用权限隔离" },
			{ theme: "security", label: "机器人权限胶囊与斜杠指令拖拽授权", keywords: "权限胶囊 斜杠指令 拖拽 授权 权限矩阵 命令权限", section: "斜杠指令与权限分配" },
			{ theme: "security", label: "接入控制（私聊 / 群聊 / 斜杠命令准入）", keywords: "访问控制 接入控制 私聊 群聊 命令 c2c group allow 黑名单 白名单 准入", section: "接入控制" },
			{ theme: "security", label: "限流防刷与内容安全", keywords: "限流 防刷 内容安全 敏感词 禁用词 审核 频率", section: "限流防刷" },
			{ theme: "security", label: "配对码与凭据保护", keywords: "配对码 凭据 保护 安全 密钥", section: "配对码" },
			{ theme: "memory", label: "智能记忆自动提炼", keywords: "智能记忆 自动提炼 记忆 提炼 autoMemory 自动记忆", section: "智能记忆自动提炼" },
			{ theme: "memory", label: "长期记忆管理", keywords: "长期记忆 记忆 管理 memory", section: "长期记忆管理" },
			{ theme: "diag", label: "运行诊断（一键检测 / 导出诊断包）", keywords: "诊断 一键运行诊断 检测 排错 诊断包 zip 导出 环境检查", section: "运行诊断" },
			{ theme: "diag", label: "诊断与修复（自动修复 / 导出详细诊断报告）", keywords: "诊断 修复 报告 排错 导出报告 repair 运行诊断 自动修复 维护", section: "诊断与修复" },
			{ theme: "deps", label: "运行环境与依赖（已内置组件 / 外部安装与自动准备兜底 / 第三方服务与就绪状态）", keywords: "依赖 运行环境 内置 已内置 外部安装 外置 ffmpeg ffprobe 自动下载 兜底 python chromium chrome rclone msedge-tts tesseract jimp silk-wasm puppeteer 第三方服务 就绪 未就绪 确认框", section: "运行环境与依赖" },
			{ theme: "ops", label: "运维与群洞察总开关", keywords: "运维 群洞察 ops 总开关 启用运维", section: "总开关" },
			{ theme: "ops", label: "群内容安全提醒（刷屏 / 广告词）", keywords: "运维 群内容安全 刷屏 广告词 提醒 security", section: "群内容安全提醒" },
			{ theme: "ops", label: "群待办自动提取", keywords: "运维 群待办 自动提取 待办 todoExtract", section: "群待办自动提取" },
			{ theme: "ops", label: "表情包自动收藏", keywords: "运维 表情包 自动收藏 stickerCollect", section: "表情包自动收藏" },
			{ theme: "ops", label: "版本更新检查", keywords: "运维 版本 更新 检查 version npm github", section: "版本更新检查" },
			{ theme: "ops", label: "机器人健康周报", keywords: "运维 健康周报 周报 health 汇总", section: "机器人健康周报" },
			{ theme: "pro", label: "实用增强与远控总开关", keywords: "实用增强 远控 增强 pro 总开关", section: "总开关" },
			{ theme: "pro", label: "课表 / 日历提醒（简易课表 + ICS 导入）", keywords: "课表 日历 提醒 ICS 导入 上课 日程 calendar 课程表", section: "课表 / 日历提醒" },
			{ theme: "pro", label: "学习助手（错题本 / 艾宾浩斯复习 / 听写 / 古诗文抽背）", keywords: "学习助手 错题本 错题 艾宾浩斯 复习 听写 默写 古诗文 抽背 单词 study", section: "学习助手" },
			{ theme: "pro", label: "安静时段 / 免打扰模式", keywords: "安静时段 免打扰 勿扰 静默 quiet 夜间", section: "安静时段 / 免打扰" },
			{ theme: "pro", label: "存储与缓存清理中心（数据存储位置 / 网盘接入 / 缓存清理）", keywords: "存储 缓存 清理 磁盘 占用 清理中心 数据存储位置 本地 云盘 同步 镜像 回退 storage clean local cloud 网盘 接入 webdav rclone 同步目录 本机目录 百度 onedrive 坚果云 移动云盘 夸克 夸克网盘 quark 官方 skill 授权 下载 导入 官方Skill 按需安装", section: "存储与缓存清理中心" },
			{ theme: "pro", label: "消息收藏夹 / 稍后处理", keywords: "收藏夹 收藏 稍后读 书签 bookmark 消息收藏", section: "消息收藏夹 / 稍后处理" },
			{ theme: "pro", label: "文件收集箱 / 作业提交箱", keywords: "文件收集 收集箱 作业 交作业 提交 打包 collect", section: "文件收集箱 / 作业提交箱" },
			{ theme: "pro", label: "模型故障自动兜底与预算熔断", keywords: "模型 兜底 故障 备用模型 降级 fallback 预算 熔断 modelGuard budget", section: "模型故障自动兜底与预算熔断" },
			{ theme: "pro", label: "群习惯打卡 / 连续天数排行榜", keywords: "打卡 习惯 连续天数 排行榜 补卡 habit", section: "群习惯打卡 / 连续天数" },
			{ theme: "pro", label: "安卓远程控制（配对码 / 令牌 / 审计 / 能力开关）", keywords: "安卓 Android App 远程控制 远控 配对码 令牌 token 远程操控 remote", section: "安卓远程控制" },
			{ theme: "life", label: "效率与记忆总开关", keywords: "效率 记忆 工具 life 总开关 番茄钟 闪卡 倒数日 查重 文件分享", section: "总开关" },
			{ theme: "life", label: "番茄专注计时（专注 / 休息 / 统计）", keywords: "番茄 番茄钟 专注 计时 学习 倒计时 focus 休息", section: "番茄专注计时" },
			{ theme: "life", label: "记忆闪卡（通用问答卡 / 间隔复习）", keywords: "闪卡 记忆卡片 单词卡 问答卡 复习 间隔 flashcard 题库", section: "记忆闪卡" },
			{ theme: "life", label: "倒数日 / 纪念日（考试 / 生日 / 截止日）", keywords: "倒数日 倒计时 纪念日 生日 考试 高考 中考 截止日 还有几天 countdown", section: "倒数日 / 纪念日" },
			{ theme: "life", label: "重复文件扫描与清理", keywords: "重复文件 查重 重复 清理 磁盘 去重 duplicate dedupe", section: "重复文件扫描" },
			{ theme: "life", label: "临时文件分享（局域网下载链接 / 过期 / 次数限制）", keywords: "临时文件 文件分享 分享链接 下载 局域网 传输 中转 share", section: "临时文件分享" },
			{ theme: "pluginhub", label: "「什么与什么」插件模块（安装 / 更新 / 卸载 / 沙箱隔离）", keywords: "什么与什么 插件 安装 npm GitHub 压缩包 镜像 本地目录 卸载 更新 插件沙箱 扩展", section: "什么与什么" },
			{ theme: "decoder", label: "格式转换与解码（音频 / 视频 / 图片 / 文档 / 其他编码）", keywords: "格式转换 解码 解码器 音频 视频 图片 文档 SILK WAV MP3 图片转换 PDF DOCX Markdown CSV JSON Base64 Hex 二维码 压缩 开源库 许可证 ffmpeg", section: "格式转换与解码" },
			{ theme: "decoder", label: "在线转换工作台（文本 / 单文件 / 批量 ZIP 下载）", keywords: "在线转换 工作台 文件转换 文本转换 批量转换 zip 下载 pdf 导出 word", section: "在线转换工作台" },
			{ theme: "decoder", label: "图片工具箱与 GIF 工坊（拼接 / 切图 / 水印 / 马赛克 / 二维码）", keywords: "长图拼接 九宫格 宫格切图 文字水印 马赛克 gif 合成 拆帧 二维码识别 生成二维码 防钓鱼", section: "图片工具箱" },
			{ theme: "decoder", label: "字幕与文档导出（SRT / VTT / PDF / DOCX）", keywords: "字幕 srt vtt 导出 pdf 导出 word docx markdown pdf 烧录字幕 时间轴", section: "字幕与文档导出" },
			{ theme: "decoder", label: "本地自动投递箱（热文件夹自动转换）", keywords: "投递箱 热文件夹 自动转换 监控文件夹 hot folder inbox 自动分拣", section: "本地自动投递箱" },
			{ theme: "decoder", label: "转换历史与输出目录清理", keywords: "转换历史 历史记录 输出目录 清理 回收站 容量 天数 旧文件", section: "转换历史" },
			{ theme: "decoder", label: "重复文件与相似图片查重（隔离区可还原）", keywords: "查重 重复文件 重复图片 相似图片 sha256 感知哈希 清理副本 隔离区", section: "重复文件" },
			{ theme: "mods", label: "模组与工坊（已安装模组 / 导入模组 / 权限逐项授权 / 图标替换 / 回滚 / 卸载）", keywords: "模组 工坊 模组与工坊 导入模组 模组列表 启用 停用 卸载 更新 回滚 权限 icons tabs themes settings assets storage 图标包 zip mod mods workshop", section: "已安装模组" },
			{ theme: "mods", label: "工坊（描述需求生成《模组需求单》 / 复制 Markdown / 下载 .md / 最近生成记录）", keywords: "工坊 模组需求单 需求单 生成模组 复制 Markdown 下载 md 最近生成记录 智能体 编码 模板 workshop request", section: "工坊" },
			{ theme: "mods", label: "模组规范（dsh-qqbot-ultra-skin 同源文档 / JSON Schema / 示例模组 / 模组模板）", keywords: "模组规范 规范 dsh-qqbot-ultra-skin MOD_SPEC ICON_SPEC TABS_SPEC PERMISSIONS schema 示例 模板 template LICENSE 开源", section: "模组规范" },
			{ theme: "backup", label: "数据自动备份与恢复（ZIP / 保留策略）", keywords: "备份 恢复 和恢复 自动备份 快照 还原 zip backup restore 保留 间隔 数据保护", section: "数据自动备份与恢复" },
			{ theme: "backup", label: "整机备份与恢复（全部机器人与凭据）", keywords: "整机备份 导出备份 导入备份 全部机器人 凭据 AppSecret 迁移 还原 json 覆盖恢复", section: "整机备份与恢复" }
		];
		function SettingsSearch({ rootRef, onJumpTheme }) {
			const [query, setQuery] = (0, react.useState)("");
			const [focus, setFocus] = (0, react.useState)(false);
			const q = query.trim().toLowerCase();
			const hits = q === "" ? [] : SETTINGS_SEARCH_INDEX.filter((item) => (item.label + " " + item.keywords + " " + item.theme).toLowerCase().includes(q)).slice(0, 10);
			const themeTitle = (themeId) => {
				const titles = { access: "接入与绑定", appearance: "主题与色彩", users: "用户管理", chat: "聊天与回复", model: "模型与提示词", media: "图片与文件", interact: "提问与审批", voice: "语音与对话", sticker: "表情包与创作", enhance: "群聊与增强", assistant: "智能增强", email: "邮箱与通信", search: "搜索与阅读", files: "文件与知识库", video: "视频与音乐", productivity: "待办与定时", usage: "翻译与用量", pluginhub: "什么与什么", decoder: "格式转换与解码", security: "权限与安全", memory: "长期记忆", ops: "运维与洞察", diag: "诊断与维护", deps: "运行环境与依赖", pro: "实用增强与远控", life: "效率与记忆", mods: "模组与工坊", backup: "备份和恢复" };
				return titles[themeId] || themeId;
			};
			const jump = (hit) => {
				setFocus(false);
				// 全局搜索定位前先展开目标模块，避免命中折叠中的卡片却看不到内容
				try {
					if (typeof window !== "undefined") {
						window.localStorage.setItem("imqb-theme-collapsed:" + hit.theme, "0");
						window.dispatchEvent(new CustomEvent("imqb-theme-collapse", { detail: { id: hit.theme, collapsed: false } }));
					}
				} catch { /* ignore */ }
				if (typeof onJumpTheme === "function") {
					onJumpTheme(hit.theme, hit.section);
					return;
				}
				setTimeout(() => {
					const root = rootRef?.current?.querySelector(`[data-theme-id="imqb-theme-${hit.theme}"], [data-theme-id="${hit.theme}"]`);
					if (!root) return;
					let target = root;
					if (hit.section) {
						const titles = Array.from(root.querySelectorAll(".imqb-subblock-title"));
						const el = titles.find((node) => (node.textContent || "").includes(hit.section));
						if (el) target = el.closest(".imqb-subblock") || el;
					}
					if (typeof target.scrollIntoView === "function") target.scrollIntoView({ behavior: "smooth", block: "center" });
					target.classList.add("imqb-search-flash");
					setTimeout(() => target.classList.remove("imqb-search-flash"), 1900);
				}, 160);
			};
			return (0, react.createElement)("div", { className: "imqb-cfg-searchbox" },
				(0, react.createElement)("span", { className: "imqb-cfg-search-icon", "aria-hidden": true },
					(0, react.createElement)("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" },
						(0, react.createElement)("circle", { cx: 11, cy: 11, r: 7 }),
						(0, react.createElement)("path", { d: "M16.5 16.5 21 21" }))),
				(0, react.createElement)("input", {
					type: "search",
					value: query,
					placeholder: "搜索设置项（如：模型库 / 权限 / 主题 / TTS / 闪卡 / 番茄钟 / 备份 / 提醒）",
					"aria-label": "搜索设置项",
					onChange: (event) => { setQuery(event.target.value); setFocus(true); },
					onFocus: () => setFocus(true),
					onKeyDown: (event) => { if (event.key === "Enter" && hits.length) { event.preventDefault(); jump(hits[0]); } if (event.key === "Escape") setFocus(false); }
				}),
				focus && q !== "" ? (0, react.createElement)("div", { className: "imqb-cfg-search-results", role: "listbox" },
					hits.length === 0 ? (0, react.createElement)("div", { className: "imqb-cfg-search-empty" }, "没有匹配的设置项，换个关键词试试") : hits.map((hit, i) => (0, react.createElement)("button", {
						type: "button", key: hit.theme + "-" + i, className: "imqb-cfg-search-item", role: "option",
						onMouseDown: (event) => { event.preventDefault(); jump(hit); }
					}, (0, react.createElement)("span", null, hit.label), (0, react.createElement)("small", null, themeTitle(hit.theme))))) : null);
		}
		function ConfigPanel({ bindPhase, appId, activeTheme = "access", onOpenTheme } = {}) {
			useConfigPanelStyles();
			const managerAppId = managerAppIdOf(useActiveBot());
			// v0.16.0：设置页所有子 RPC（表情包/语音/记忆/诊断/访问名单）都带上当前正在编辑的机器人 appId
			const storageAppId = managerAppId ?? appId ?? void 0;
			const [commands, setCommands] = (0, react.useState)([]);
			const [commandsError, setCommandsError] = (0, react.useState)(null);
			(0, react.useEffect)(() => {
				const controller = new AbortController();
				// [v0.52-bugfix] 非主机器人走 manager 配置接口，不应被主机器人 bindPhase（如主号离线/未绑定）卡死
				if (managerAppId === null && bindPhase !== "bound") return;
				const request = managerAppId === null
					? rpcCall(CONFIG_RPC_ENDPOINT, CONFIG_METHODS.commands, {}, 1e4, controller.signal)
					: rpcCall(MANAGER_RPC_ENDPOINT, MANAGER_METHODS.configGet, { appId: managerAppId }, 1e4, controller.signal).then((body) => ({ commands: body?.commands ?? [] }));
				request.then((result) => {
					if (controller.signal.aborted) return;
					setCommands(result.commands);
					setCommandsError(null);
				}).catch((error) => {
					if (!controller.signal.aborted) setCommandsError(error instanceof Error ? error.message : String(error));
				});
				return () => controller.abort();
			}, [bindPhase, appId, managerAppId]);
			const [draft, setDraft] = (0, react.useState)(null);
			const draftRef = (0, react.useRef)(null);
			const mounted = (0, react.useRef)(true);
			const saveController = (0, react.useRef)(null);
			const pendingConfirmation = (0, react.useRef)(null);
			const [presets, setPresets] = (0, react.useState)([]);
			const [presetsLoading, setPresetsLoading] = (0, react.useState)(false);
			const [presetsError, setPresetsError] = (0, react.useState)(false);
			const [modelChoices, setModelChoices] = (0, react.useState)([]);
			const [modelChoicesLoading, setModelChoicesLoading] = (0, react.useState)(false);
			const [modelChoicesError, setModelChoicesError] = (0, react.useState)(false);
			const [visionChoices, setVisionChoices] = (0, react.useState)([]);
			const [modelsOpen, setModelsOpen] = (0, react.useState)(false);
			const [promptsOpen, setPromptsOpen] = (0, react.useState)(false);
			(0, react.useEffect)(() => {
				if (managerAppId === null && bindPhase !== "bound") return;
				const controller = new AbortController();
				setPresetsLoading(true);
				setPresetsError(false);
				rpcCall(CONFIG_RPC_ENDPOINT, CONFIG_METHODS.modelOptions, {}, 1e4, controller.signal).then((result) => {
					if (controller.signal.aborted) return;
					setPresets(result.presets.map((preset) => ({
						value: preset.id,
						label: preset.name,
						...preset.description === void 0 ? {} : { hint: preset.description },
						...preset.broken === void 0 ? {} : {
							disabled: true,
							disabledReason: "不可用"
						}
					})));
				}).catch(() => {
					if (!controller.signal.aborted) setPresetsError(true);
				}).finally(() => {
					if (!controller.signal.aborted) setPresetsLoading(false);
				});
				return () => controller.abort();
			}, [bindPhase, appId, managerAppId]);
			(0, react.useEffect)(() => {
				if (managerAppId === null && bindPhase !== "bound") {
					setModelChoices([]);
					setVisionChoices([]);
					setModelChoicesLoading(false);
					return;
				}
				const controller = new AbortController();
				setModelChoicesLoading(true);
				setModelChoicesError(false);
				rpcCall(CONFIG_RPC_ENDPOINT, CONFIG_METHODS.modelCatalog, {}, 2e4, controller.signal).then((result) => {
					if (controller.signal.aborted) return;
					setModelChoices(chatModelOptions(result.providers));
					setVisionChoices(visionModelOptions(result.providers));
				}).catch(() => {
					if (!controller.signal.aborted) setModelChoicesError(true);
				}).finally(() => {
					if (!controller.signal.aborted) setModelChoicesLoading(false);
				});
				return () => controller.abort();
			}, [bindPhase, appId, managerAppId]);
			const [busy, setBusy] = (0, react.useState)(false);
			const [loading, setLoading] = (0, react.useState)(true);
			const [reload, setReload] = (0, react.useState)(0);
			const [result, setResult] = (0, react.useState)(null);
			/** v0.17.1：设置页整表校验入口（替代浏览器原生校验气泡）。 */
			const formRef = (0, react.useRef)(null);
			const footerRef = (0, react.useRef)(null);
			/** v0.45.0：固定底栏对齐表单列宽（左侧栏折叠 / 窗口缩放时同步）；v0.46.0：仅配置栏目显示底栏 */
			(0, react.useEffect)(() => {
				if (activeTheme === "access" || activeTheme === "appearance") return;
				const syncFooter = () => {
					const foot = footerRef.current;
					const form = formRef.current || (foot ? foot.closest("form") : null);
					if (!foot || !form) return;
					const rect = form.getBoundingClientRect();
					const width = Math.max(280, Math.min(window.innerWidth - 16, Math.round(rect.width)));
					const left = Math.max(8, Math.min(window.innerWidth - width - 8, Math.round(rect.left)));
					const nextLeft = left + "px", nextWidth = width + "px";
					if (foot.style.left !== nextLeft) foot.style.left = nextLeft;
					if (foot.style.width !== nextWidth) foot.style.width = nextWidth;
				};
				syncFooter();
				window.addEventListener("resize", syncFooter);
				const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame(syncFooter) : null;
				let ro = null;
				if (typeof ResizeObserver !== "undefined" && formRef.current) {
					ro = new ResizeObserver(syncFooter);
					// v0.45.0：侧栏折叠/展开时表单宽度可能不变但整体平移，需同时观察外层容器尺寸变化
					let node = formRef.current;
					for (let depth = 0; node && depth < 6; depth++) { ro.observe(node); node = node.parentElement; }
				}
				const timer = setTimeout(syncFooter, 300);
				// v0.45.0：侧栏折叠可能只改变布局位置而不触发尺寸/窗口事件，低频校准保证吸附列始终对齐
				const alignTimer = setInterval(syncFooter, 400);
				return () => {
					window.removeEventListener("resize", syncFooter);
					if (raf !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf);
					if (ro) ro.disconnect();
					clearTimeout(timer);
					clearInterval(alignTimer);
				};
			}, [activeTheme]);
			/** v0.17.1：外部重置草稿（撤销修改 / 刷新配置 / 保存确认）时递增，通知数字输入框丢掉本地的非法草稿文本与红字。 */
			const [fieldResetNonce, setFieldResetNonce] = (0, react.useState)(0);
			const [loadError, setLoadError] = (0, react.useState)(null);
			const [draftNotice, setDraftNotice] = (0, react.useState)(null);
			/** 宿主上报的插件版本：undefined=尚未读到；null=旧版宿主未上报；字符串=宿主实际运行版本 */
			const [hostVersion, setHostVersion] = (0, react.useState)(void 0);
			const replaceDraft = (0, react.useCallback)((next, options) => {
				draftRef.current = next;
				storeDraft(next);
				setDraft(next);
				if (options?.resetFields === true) setFieldResetNonce((n) => n + 1);
			}, []);
			(0, react.useEffect)(() => {
				if (fieldResetNonce > 0) clearNativeFieldErrors(formRef.current);
			}, [fieldResetNonce]);
			(0, react.useEffect)(() => {
				mounted.current = true;
				return () => {
					mounted.current = false;
					saveController.current?.abort();
				};
			}, []);
			(0, react.useEffect)(() => {
				const controller = new AbortController();
				let stopped = false;
				let waitingForBinding = false;
				setLoading(true);
				setLoadError(null);
				configReadCall(managerAppId, 1e4, controller.signal).then((result) => {
					const config = result?.config?.appId === void 0 && managerAppId !== null
						? { ...result.config, appId: managerAppId }
						: result?.config;
					if (stopped || saveController.current !== null) return;
					setHostVersion(typeof result?.pluginVersion === "string" && result.pluginVersion !== "" ? result.pluginVersion : null);
					if (managerAppId === null && appId !== void 0 && appId !== (config.appId || null)) {
						if (appId === null && bindPhase !== "bound") {
							waitingForBinding = true;
							return;
						}
						throw new RpcError(RPC_ERROR_CODES.accountChanged, "QQ 账号已变化，请等待绑定状态更新后刷新配置。");
					}
					const expected = pendingConfirmation.current;
					const confirmed = expected !== null && matchesSavedConfig(config, expected);
					if (confirmed || expected?.appId !== config.appId) pendingConfirmation.current = null;
					const current = draftRef.current ?? storedDraft();
					const sameAccount = current?.baseline.appId === config.appId;
					const hadDraft = current !== void 0 && current !== null && sameAccount && isConfigDirty(current.baseline, current.form);
					const form = hadDraft ? rebaseConfig(current.baseline, current.form, config) : config;
					const dirty = isConfigDirty(config, form);
					replaceDraft({
						baseline: config,
						form
					}, { resetFields: true });
					setDraftNotice(hadDraft && dirty ? "已保留未保存的修改，其余配置已更新。" : null);
					setLoadError(null);
					if (dirty) setResult(null);
					else if (confirmed) setResult({
						kind: "confirmed",
						message: "配置已保存，插件重载完成后生效。"
					});
					else if (pendingConfirmation.current !== null) setResult({
						kind: "unconfirmed",
						message: "已读取当前配置，内容与上次保存的值不同。"
					});
					else setResult(null);
				}).catch((error) => {
					if (!stopped) setLoadError(error instanceof Error ? error.message : String(error));
				}).finally(() => {
					if (!stopped && !waitingForBinding) setLoading(false);
				});
				return () => {
					stopped = true;
					controller.abort();
				};
			}, [
				bindPhase,
				appId,
				managerAppId,
				reload,
				replaceDraft
			]);
			const patch = (0, react.useCallback)((key, value) => {
				const current = draftRef.current;
				if (current === null) return;
				replaceDraft({
					...current,
					form: {
						...current.form,
						[key]: value
					}
				});
				setResult(null);
			}, [replaceDraft]);
			const submit = (0, react.useCallback)((event) => {
				event.preventDefault();
				const current = draftRef.current;
				if (busy || current === null) return;
				// v0.17.1：保存前做行内校验，不弹浏览器原生气泡；出错字段红框 + 字段下方红字，阻止提交
				const formEl = formRef.current;
				if (formEl) {
					const invalidControls = validateSettingsFormInline(formEl);
					if (invalidControls.length > 0) {
						setResult({
							kind: "invalid",
							message: `有 ${invalidControls.length} 处填写不正确，已用红框标出并在原注释下方写明原因，请修正后再保存。`
						});
						const first = invalidControls[0];
						try {
							first.scrollIntoView?.({ block: "center", behavior: "smooth" });
							first.focus?.({ preventScroll: true });
						} catch { /* 忽略旧环境不支持 */ }
						return;
					}
				}
				const submitted = normalizeConfig(current.form);
				const changed = configPatch(current.baseline, submitted);
				if (Object.keys(changed).length === 0) {
					replaceDraft({
						baseline: current.baseline,
						form: submitted
					}, { resetFields: true });
					return;
				}
				replaceDraft({
					baseline: current.baseline,
					form: submitted
				}, { resetFields: true });
				const controller = new AbortController();
				saveController.current = controller;
				setBusy(true);
				setResult(null);
				const setPayload = managerAppId === null
					? {
						...changed,
						expectedAppId: current.baseline.appId ?? null,
						...changed.access === void 0 ? {} : { accessRevision: current.baseline.accessRevision }
					}
					: { appId: managerAppId, ...changed };
				const setCall = managerAppId === null
					? rpcCall(CONFIG_RPC_ENDPOINT, CONFIG_METHODS.configSet, setPayload, 1e4, controller.signal)
					: rpcCall(MANAGER_RPC_ENDPOINT, MANAGER_METHODS.configSet, setPayload, 1e4, controller.signal);
				setCall.then(async (body) => {
					if (!body.ok) throw new Error(rpcBodyError(body, "保存失败，请重试。"));
					if (!mounted.current || controller.signal.aborted) return;
					const expected = {
						appId: managerAppId ?? submitted.appId,
						changed
					};
					pendingConfirmation.current = expected;
					replaceDraft({
						baseline: submitted,
						form: submitted
					});
					setDraftNotice(null);
					const config = await confirmSavedConfig(expected, controller.signal, managerAppId);
					if (!mounted.current || controller.signal.aborted) return;
					if (config !== void 0) {
						pendingConfirmation.current = null;
						replaceDraft({
							baseline: config,
							form: config
						}, { resetFields: true });
						setResult({
							kind: "confirmed",
							message: "配置已保存，插件重载完成后生效。"
						});
					} else setResult({
						kind: "unconfirmed",
						message: "配置已保存，刷新配置核对生效结果。"
					});
				}).catch((error) => {
					if (mounted.current && !controller.signal.aborted) setResult({
						kind: "failed",
						message: error instanceof RpcError && (error.code === RPC_ERROR_CODES.configConflict || error.code === RPC_ERROR_CODES.accountChanged) ? `${error.message}草稿已保留，请先刷新配置。` : `保存结果未确认：${error instanceof Error ? error.message : String(error)}。草稿已保留，可重试或刷新配置核对。`
					});
				}).finally(() => {
					if (saveController.current === controller) {
						saveController.current = null;
						if (mounted.current) setBusy(false);
					}
				});
			}, [busy, replaceDraft, managerAppId]);
			const retry = () => {
				setReload((value) => value + 1);
			};
			const loadFeedback = loadError === null ? null : (0, react.createElement)("div", {
				className: "imqb-cfg-feedback",
				role: "alert"
			}, (0, react.createElement)("p", { className: "imqb-cfg-note imqb-cfg-note--error" }, `配置加载失败：${loadError}`), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "ghost",
				size: "sm",
				onClick: retry,
				disabled: loading || busy
			}, loading ? "重试中…" : "重试"));
			// v0.46.0：接入与绑定 / 主题与色彩栏目由 QQBotView 单独渲染，配置表单显示时保持挂载以保留草稿
			if (activeTheme === "access" || activeTheme === "appearance") return null;
			if (draft === null) return (0, react.createElement)("div", { "aria-busy": loading }, loadFeedback, loading ? (0, react.createElement)("p", {
				className: "imqb-cfg-hint",
				role: "status",
				style: { padding: "12px 0" }
			}, "正在加载配置…") : null);
			const { baseline, form } = draft;
			const dirty = isConfigDirty(baseline, form);
			// v0.22.0：统一模型库（设置页其他功能的模型选择器都从这些分类取候选项）
			const modelRegistry = seedModelRegistry(form);
			const llmModelChoices = modelRegistryChoices(modelRegistry, "llm");
			const visionRegistryChoices = modelRegistryChoices(modelRegistry, "vision");
			const vision = form.vision ?? DEFAULT_VISION;
			const access = form.access ?? DEFAULT_ACCESS;
				const permissions = withPermissionDefaults(form.permissions);
				const patchPermissions = (partial) => patch("permissions", {
					...permissions,
					...partial
				});
				/** v0.12.1：点胶囊切换机器人权限档位：聊天/工作/开发者整套替换三档矩阵；自定义只改档位、不动矩阵 */
				const applyPermissionMode = (mode) => {
					if (mode === "custom") {
						patchPermissions({ mode: "custom" });
						return;
					}
					const preset = PERMISSION_PRESETS[mode];
					if (!preset) return;
					patch("permissions", {
						...permissions,
						mode,
						tiers: {
							normal: [...preset.normal],
							trusted: [...preset.trusted],
							admin: [...preset.admin]
						},
						commandGrants: null
					});
				};
				/** 勾选/取消某等级的某个权限点（保持目录顺序；手动改任何一项都会自动切到「自定义」） */
				const toggleTierPermission = (tier, permId, checked) => {
					const current = permissions.tiers[tier] ?? [];
					const next = checked ? [...current.filter((id) => id !== permId), permId] : current.filter((id) => id !== permId);
					const ordered = PERMISSION_CATALOG.map((item) => item.id).filter((id) => next.includes(id));
					patch("permissions", {
						...permissions,
						mode: "custom",
						tiers: {
							...permissions.tiers,
							[tier]: ordered
						},
						// v0.20.0：改动命令权限点后，清空逐条命令授权表，回到按矩阵推导的默认值
						...String(permId).startsWith("cmd_") ? { commandGrants: null } : {}
					});
				};
				const resetPermissionPreset = () => patch("permissions", {
					...permissions,
					mode: "work",
					tiers: {
						normal: [...DEFAULT_PERMISSION_TIERS.normal],
						trusted: [...DEFAULT_PERMISSION_TIERS.trusted],
						admin: [...DEFAULT_PERMISSION_TIERS.admin]
					},
					commandGrants: null
				});
				/** v0.20.0：用户管理五角色名单互斥——把 OpenID 加入某角色时自动从其他四个名单移出 */
				const updateUserRoleList = (meta, nextValues) => {
					const before = permissions[meta.key] ?? [];
					const added = nextValues.filter((id) => !before.includes(id));
					const picked = {
						superadmin: permissions.superAdminUsers ?? [],
						admin: permissions.adminUsers ?? [],
						trusted: permissions.trustedUsers ?? [],
						guest: permissions.guestUsers ?? [],
						blocked: permissions.blockedUsers ?? []
					};
					picked[meta.role] = nextValues;
					if (added.length > 0) {
						for (const role of ["superadmin", "admin", "trusted", "guest", "blocked"]) {
							if (role !== meta.role) picked[role] = picked[role].filter((id) => !added.includes(id));
						}
					}
					const clean = exclusiveUserRoles(picked);
					patchPermissions({
						superAdminUsers: clean.superadmin,
						adminUsers: clean.admin,
						trustedUsers: clean.trusted,
						guestUsers: clean.guest,
						blockedUsers: clean.blocked
					});
				};
				/** v0.20.0：斜杠命令拖拽面板当前展示的授权表（未自定义时按旧矩阵默认推导） */
				const commandGrants = permissions.commandGrants ?? deriveCommandGrants(commands, permissions.tiers);
				const updateCommandGrants = (nextGrants) => patchPermissions({ commandGrants: normalizeCommandGrants(nextGrants) });
				/** v0.46.0：用户管理作为独立顶部栏目，使用统一大标题卡片，不再折叠。 */
				const userManagementPanel = (0, react.createElement)("section", {
					key: "user-management",
					className: "imqb-users imqb-theme",
					"data-theme-id": "users",
					"aria-label": "用户管理",
					"data-testid": "user-management"
				}, (0, react.createElement)(ThemeHero, {
					id: "users",
					title: "用户管理",
					summary: "统一设置用户角色（QQ OpenID）：超级管理员、管理员、白名单、访客、黑名单。同一用户只能属于一个角色，加入新角色会自动从其他角色移出；未列入任何名单的人默认按访客处理。在群里发送 /bot-me 可查看自己的 OpenID。",
					titleClassName: "imqb-users-title imqb-theme-title",
					summaryClassName: "imqb-users-sub imqb-theme-summary"
				}),
				(0, react.createElement)("div", { className: "imqb-theme-body", id: "imqb-users-body" },
					(0, react.createElement)("div", { className: "imqb-users-grid" }, ...USER_ROLE_FIELDS.map((meta) => (0, react.createElement)("div", {
						key: meta.role,
						className: "imqb-users-role",
						"data-role": meta.role,
						style: { "--role-tone": meta.tone }
					}, (0, react.createElement)("div", { className: "imqb-users-role-head" },
						(0, react.createElement)("span", { className: "imqb-users-role-title" },
							(0, react.createElement)("span", { className: "imqb-users-role-dot", "aria-hidden": "true" }),
							meta.label),
						(0, react.createElement)("span", { className: "imqb-users-role-count" }, `${(permissions[meta.key] ?? []).length} 人`)),
					(0, react.createElement)(OpenIdListField, {
						key: "user-role-" + meta.role,
						id: "imqq-user-" + meta.role,
						label: meta.label + "名单",
						values: permissions[meta.key] ?? [],
						placeholder: meta.placeholder,
						disabled: busy,
						help: meta.help,
						onChange: (value) => updateUserRoleList(meta, value)
					}))))));
				/** v0.12.1：第一行「机器人权限」+ 右侧圆角胶囊（聊天-绿 / 工作-蓝 / 开发者-橙 / 自定义-灰白） */
				const permissionModeRow = (0, react.createElement)("div", {
					key: "perm-mode",
					className: "imqb-perm-mode"
				}, (0, react.createElement)("div", {
					className: "imqb-perm-mode-head"
				}, (0, react.createElement)("span", {
					className: "imqb-perm-mode-title"
				}, "机器人权限"), (0, react.createElement)("div", {
					className: "imqb-perm-capsule",
					role: "radiogroup",
					"aria-label": "机器人权限"
				}, ...PERMISSION_MODES.map((item) => {
					const on = permissions.mode === item.id;
					return (0, react.createElement)("button", {
						key: item.id,
						type: "button",
						role: "radio",
						"aria-checked": on ? "true" : "false",
						"data-mode": item.id,
						"data-color": item.color,
						"data-active": on ? "true" : "false",
						className: "imqb-perm-mode-btn",
						title: item.desc,
						disabled: busy || !permissions.enabled,
						onClick: () => applyPermissionMode(item.id)
					}, (0, react.createElement)("span", {
						className: "imqb-perm-mode-dot",
						"aria-hidden": "true"
					}), item.label);
				}))), (0, react.createElement)("p", {
					className: "imqb-cfg-hint"
				}, `当前：${(PERMISSION_MODES.find((item) => item.id === permissions.mode) ?? PERMISSION_MODES[3]).label}。${(PERMISSION_MODES.find((item) => item.id === permissions.mode) ?? PERMISSION_MODES[3]).desc}。`));
				/** v0.12.0：三级等级 × 权限点勾选矩阵 */
				const permissionMatrix = (0, react.createElement)("div", {
					key: "perm-table",
					className: "imqb-perm-table",
					role: "group",
					"aria-label": "三级权限预设"
				}, (0, react.createElement)("div", {
					className: "imqb-perm-row imqb-perm-row--head"
				}, (0, react.createElement)("span", null, `权限项（${PERMISSION_CATALOG.length} 项）`), ...PERMISSION_TIERS.map((tier) => (0, react.createElement)("span", {
					key: tier.id,
					className: "imqb-perm-cell",
					title: tier.desc
				}, tier.label))), ...PERMISSION_GROUPS.flatMap((group) => {
					const items = PERMISSION_CATALOG.filter((item) => item.group === group);
					if (items.length === 0) return [];
					return [(0, react.createElement)("div", {
						className: "imqb-perm-row imqb-perm-row--group",
						key: "group-" + group
					}, group), ...items.map((item) => (0, react.createElement)("div", {
						className: "imqb-perm-row",
						key: item.id
					}, (0, react.createElement)("div", {
						className: "imqb-perm-name"
					}, (0, react.createElement)("span", {
						className: "imqb-perm-label"
					}, item.label), (0, react.createElement)("span", {
						className: "imqb-perm-desc"
					}, item.desc)), ...PERMISSION_TIERS.map((tier) => (0, react.createElement)("span", {
						className: "imqb-perm-cell",
						key: tier.id
					}, (0, react.createElement)("input", {
						type: "checkbox",
						className: "imqb-perm-check",
						checked: permissions.tiers[tier.id].includes(item.id),
						disabled: busy || !permissions.enabled,
						"aria-label": `${tier.label}：${item.label}`,
						onChange: (event) => toggleTierPermission(tier.id, item.id, event.target.checked)
					})))))];
				}));
			const message = busy ? "正在保存配置…" : result?.message ?? (dirty ? draftNotice ?? "有未保存修改。保存会重载插件，并中断正在运行的 QQ 任务。" : "没有未保存的修改。");
			const extras = form.extras ?? DEFAULT_EXTRAS;
			const extrasGroup = (name) => extras[name] ?? {};
			const extrasValue = (name, key) => extrasGroup(name)[key] ?? DEFAULT_EXTRAS[name]?.[key];
			const patchExtras = (name, key, value) => {
				const current = draftRef.current?.form.extras ?? {};
				patch("extras", {
					...current,
					[name]: { ...(current[name] ?? {}), [key]: value }
				});
			};
			/** 同一个 extras 分组一次改多个键（避免连续单键 patch 时读到旧草稿互相覆盖） */
			const patchExtrasMany = (name, partial) => {
				const current = draftRef.current?.form.extras ?? {};
				patch("extras", {
					...current,
					[name]: { ...(current[name] ?? {}), ...partial }
				});
			};
			const when = (condition, ...children) => condition ? children : [];
			// v0.35.0：所有功能模型用途统一在「模型与提示词 → 统一模型库」对应分类下选择
			const visionRef = modelRefOf(vision);
			const stickerLabelCfg = extrasGroup("sticker");
			const stickerLabelRef = modelRefOf({ provider: stickerLabelCfg.labelProvider, model: stickerLabelCfg.labelModel });
			const repairRef = modelRefOf(extrasGroup("repair"));
			const aiJobsRef = modelRefOf(extrasGroup("aiJobs"));
			const translateRef = modelRefOf(extrasGroup("translate"));
			const displayTitle = (title) => String(title)
				.replace(/（v\d+\.\d+\.\d+\s*[·,，]\s*/g, "（")
				.replace(/（v\d+\.\d+\.\d+）/g, "")
				.replace(/\s*·\s*v\d+\.\d+\.\d+/g, "");
			const subblock = (title, ...children) => (0, react.createElement)("div", {
				className: "imqb-subblock"
			}, (0, react.createElement)("div", { className: "imqb-subblock-title" }, displayTitle(title)), ...children);
			const features = (title, items) => subblock(title, (0, react.createElement)("ul", {
				className: "imqb-feature-list"
			}, ...items.map((text) => (0, react.createElement)("li", { key: text }, text))));
			const switchExtras = (name, label, help) => (0, react.createElement)(CfgSwitch, {
				key: "extras-" + name,
				label,
				checked: extrasValue(name, "enabled"),
				onChange: (value) => patchExtras(name, "enabled", value),
				help
			});
			const theme = (id, title, summary, ...children) => (0, react.createElement)(ThemeSection, {
				key: id,
				id: "imqb-theme-" + id,
				title,
				summary
			}, ...children);
			/** v0.52.0：耗 Token 功能统一醒目提示块（沿用提醒块样式只换配色；说明为什么多耗 / 量级经验区间 / 怎么省） */
			const tokenNotice = (what, why, scale, save) => (0, react.createElement)("div", { key: "token-notice-" + what, className: "imqb-stk-notice", style: { margin: "6px 0 10px", padding: "8px 10px", borderRadius: "8px", border: "1px dashed currentColor", fontSize: "12px", lineHeight: 1.65 } },
				(0, react.createElement)("strong", null, `⚠️ 消耗 Token · ${what}`),
				(0, react.createElement)("div", null, `为什么多耗：${why}`),
				(0, react.createElement)("div", null, `大致量级：${scale}（视模型与输入而定，仅为经验参考，非精确数值）`),
				(0, react.createElement)("div", null, `怎么省：${save}`));
			const heartbeatOn = extrasValue("heartbeat", "enabled");
			// v0.16.0：增强设置通用控件（读写 extras.<group>.<key>）
			const extrasSwitch = (name, key, label, help, defaultOn) => (0, react.createElement)(CfgSwitch, {
				key: "ex-" + name + "-" + key,
				label,
				checked: extrasGroup(name)[key] !== void 0 ? extrasGroup(name)[key] === true : defaultOn === true,
				onChange: (value) => patchExtras(name, key, value),
				help
			});
			const extrasText = (name, key, label, placeholder, help) => (0, react.createElement)("div", { className: "imqb-cfg-field", key: "ex-" + name + "-" + key },
				(0, react.createElement)("label", { className: "imqb-cfg-label", htmlFor: "imqq-ex-" + name + "-" + key }, label),
				(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
					id: "imqq-ex-" + name + "-" + key,
					className: "imqb-cfg-input",
					value: extrasValue(name, key) === void 0 || extrasValue(name, key) === null ? "" : String(extrasValue(name, key)),
					placeholder,
					autoComplete: "off",
					disabled: busy,
					onChange: (event) => patchExtras(name, key, event.target.value)
				}),
				help ? (0, react.createElement)("p", { className: "imqb-cfg-hint" }, help) : null);
			// v0.24.0：多行文本 extras 输入（自动化规则 / 音色预设 / 网页监控列表 / 同步文件夹）
			const extrasTextarea = (name, key, label, placeholder, help, rows = 3) => (0, react.createElement)("div", { className: "imqb-cfg-field", key: "ex-" + name + "-" + key },
				(0, react.createElement)("label", { className: "imqb-cfg-label", htmlFor: "imqq-ex-" + name + "-" + key }, label),
				(0, react.createElement)("textarea", {
					id: "imqq-ex-" + name + "-" + key,
					className: "imqb-cfg-textarea",
					rows,
					value: extrasValue(name, key) === void 0 || extrasValue(name, key) === null ? "" : String(extrasValue(name, key)),
					placeholder,
					disabled: busy,
					onChange: (event) => patchExtras(name, key, event.target.value)
				}),
				help ? (0, react.createElement)("p", { className: "imqb-cfg-hint" }, help) : null);
			// v0.17.1：配置页数字项统一改用行内校验的 ExtrasNumberField（text 输入，不再触发浏览器原生气泡）
			const extrasNumber = (name, key, label, help, min, max) => (0, react.createElement)(ExtrasNumberField, {
				key: "ex-" + name + "-" + key,
				id: "imqq-ex-" + name + "-" + key,
				label,
				value: extrasValue(name, key),
				min,
				max,
				disabled: busy,
				help,
				onChange: (value) => patchExtras(name, key, value)
			});
			// v0.52.0：嵌套 extras 分组控件（extras.hub.guard.enabled 等）
			const extrasSubGet = (name, sub, key, fallback) => {
				const g = extrasGroup(name)[sub];
				if (g === null || typeof g !== "object" || Array.isArray(g)) return fallback;
				return g[key] === void 0 ? fallback : g[key];
			};
			const extrasSubSwitch = (name, sub, label, help, defaultOn) => (0, react.createElement)(CfgSwitch, {
				key: "ex-" + name + "-" + sub + "-enabled",
				label,
				checked: extrasSubGet(name, sub, "enabled", defaultOn !== false),
				onChange: (value) => patchExtrasMany(name, { [sub]: { ...((extrasGroup(name)[sub] && typeof extrasGroup(name)[sub] === "object") ? extrasGroup(name)[sub] : {}), enabled: value } }),
				help
			});
			const extrasSubNumber = (name, sub, key, label, help, min, max) => (0, react.createElement)(ExtrasNumberField, {
				key: "ex-" + name + "-" + sub + "-" + key,
				id: "imqq-ex-" + name + "-" + sub + "-" + key,
				label,
				value: extrasSubGet(name, sub, key, void 0),
				min,
				max,
				disabled: busy,
				help,
				onChange: (value) => patchExtrasMany(name, { [sub]: { ...((extrasGroup(name)[sub] && typeof extrasGroup(name)[sub] === "object") ? extrasGroup(name)[sub] : {}), [key]: value } })
			});

			const chatTheme = theme("chat", "聊天与回复", "消息触发、流式输出、引用与 @、分条发送、消息处理与冷场主动冒泡",
				(0, react.createElement)(CfgSwitch, {
					key: "requireMention",
					label: "群聊仅回复 @机器人的消息",
					checked: form.requireMention ?? true,
					onChange: (value) => patch("requireMention", value),
					help: "关闭后，QQ 平台推送的群消息都会交给机器人处理。QQ 平台默认只推送 @ 机器人的群消息；要让机器人看到群里的全部消息，还需群主在手机 QQ 的群机器人设置里把「机器人可获取的群聊消息范围」设为获取全部消息。"
				}),
				(0, react.createElement)(CfgSwitch, {
					key: "streaming",
					label: "流式输出",
					checked: form.streaming ?? true,
					onChange: (value) => patch("streaming", value),
					help: "私聊时逐段显示回复；群聊不逐段流式输出。"
				}),
				(0, react.createElement)(CfgSwitch, {
					key: "showToolResults",
					label: "显示工具调用结果",
					checked: form.showToolResults === true,
					onChange: (value) => patch("showToolResults", value),
					help: "开启后，工具调用成功或失败的结果都会发到 QQ；关闭时都不发送，完整工具记录仍可在 DSH 查看。"
				}),
				subblock("引用与 @（逐条回复）",
					(0, react.createElement)(CfgSwitch, {
						key: "reply-quote",
						label: "回复时引用原消息",
						checked: form.reply?.quote !== false,
						onChange: (value) => patch("reply", { ...form.reply ?? {}, quote: value }),
						help: "开启后，机器人在群聊里发出的每条回复都会引用触发它的那条消息（QQ 引用消息）；AI 用 qqbot_reply 指定回复谁时，会引用那个人的对应消息。"
					}),
					(0, react.createElement)(CfgSwitch, {
						key: "reply-mention",
						label: "群聊回复时 @ 触发者",
						checked: form.reply?.mention !== false,
						onChange: (value) => patch("reply", { ...form.reply ?? {}, mention: value }),
						help: "开启后，群聊回复开头会自动 @ 触发你的人（显示为 @昵称）。群里多人多条消息时，AI 会用 qqbot_reply({ to, text }) 逐条单独回复，每条各自 @ 并引用对应的人；可通过「安全与权限 → 回复消息（引用/@）」控制该工具是否可用。"
					}),
					(0, react.createElement)(CfgSwitch, {
						key: "reply-split",
						label: "分条发送 + 拟人节奏",
						checked: form.reply?.split !== false,
						onChange: (value) => patch("reply", { ...form.reply ?? {}, split: value }),
						help: "开启后，较长的回复（超过 60 字）会按空行段落或句末标点自动拆成最多 3 条短消息，条与条之间随机停顿约 0.6 秒，像真人连发几条；含代码块或很短的消息不拆，按钮问答 / 审批和 qqbot_reply 单条回复也不拆。"
					})),
				(0, react.createElement)("div", { className: "imqb-cfg-field", key: "message-handling" }, (0, react.createElement)("div", { className: "imqb-cfg-head" }, (0, react.createElement)("span", { className: "imqb-cfg-label" }, "消息处理方式"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.SegmentedControl, {
					id: "imqq-message-handling",
					value: form.messageHandlingMode ?? "queue",
					options: MESSAGE_HANDLING_OPTIONS,
					onChange: (value) => patch("messageHandlingMode", value),
					label: "消息处理方式",
					disabled: busy
				})), (0, react.createElement)("p", { className: "imqb-cfg-hint" }, "任务进行中新消息的处理方式：排队在当前任务结束后处理，插话立即补充到当前任务。切换需保存并重载插件，会中断进行中的任务。")),
				subblock("冷场主动冒泡",
					switchExtras("heartbeat", "启用冷场主动冒泡", "群聊安静一段时间后，按概率唤醒该群会话，模型说 1~2 句发到群里；输出 SILENT 则本轮不说。需要先在群里聊过天。"),
					...when(heartbeatOn, (0, react.createElement)("div", { className: "imqb-cfg-field", key: "hb-group" }, (0, react.createElement)("label", {
						className: "imqb-cfg-label",
						htmlFor: "imqq-extras-hb-group"
					}, "心跳群聊（groupId，可选）"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
						id: "imqq-extras-hb-group",
						className: "imqb-cfg-input",
						value: extrasGroup("heartbeat").groupId ?? "",
						placeholder: "留空自动选最近活跃的群会话",
						disabled: busy,
						onChange: (event) => patchExtras("heartbeat", "groupId", event.target.value)
					})), (0, react.createElement)("div", { className: "imqb-cfg-grid", key: "hb-grid" }, (0, react.createElement)(ExtrasNumberField, {
						key: "hb-quiet",
						id: "imqq-extras-hb-quiet",
						label: "最短安静时长（分钟）",
						value: extrasValue("heartbeat", "quietMinutes"),
						min: 1,
						max: 1440,
						disabled: busy,
						onChange: (value) => patchExtras("heartbeat", "quietMinutes", value)
					}), (0, react.createElement)(ExtrasNumberField, {
						key: "hb-maxquiet",
						id: "imqq-extras-hb-maxquiet",
						label: "最长安静时长（分钟）",
						value: extrasValue("heartbeat", "maxQuietMinutes"),
						min: 1,
						max: 10080,
						disabled: busy,
						onChange: (value) => patchExtras("heartbeat", "maxQuietMinutes", value)
					}), (0, react.createElement)(ExtrasNumberField, {
						key: "hb-cooldown",
						id: "imqq-extras-hb-cooldown",
						label: "两次发言最短间隔（分钟）",
						value: extrasValue("heartbeat", "cooldownMinutes"),
						min: 0,
						max: 10080,
						disabled: busy,
						onChange: (value) => patchExtras("heartbeat", "cooldownMinutes", value)
					}), (0, react.createElement)(ExtrasNumberField, {
						key: "hb-silent",
						id: "imqq-extras-hb-silent",
						label: "沉默后的冷却（分钟）",
						value: extrasValue("heartbeat", "silentCooldownMinutes"),
						min: 0,
						max: 10080,
						disabled: busy,
						onChange: (value) => patchExtras("heartbeat", "silentCooldownMinutes", value)
					}), (0, react.createElement)(ExtrasNumberField, {
						key: "hb-maxday",
						id: "imqq-extras-hb-maxday",
						label: "每日最多主动发言次数",
						value: extrasValue("heartbeat", "maxPerDay"),
						min: 0,
						max: 100,
						disabled: busy,
						onChange: (value) => patchExtras("heartbeat", "maxPerDay", value)
					}), (0, react.createElement)(ExtrasNumberField, {
						key: "hb-start",
						id: "imqq-extras-hb-start",
						label: "活跃开始小时（0-23）",
						value: extrasValue("heartbeat", "activeStart"),
						min: 0,
						max: 23,
						disabled: busy,
						onChange: (value) => patchExtras("heartbeat", "activeStart", value)
					}), (0, react.createElement)(ExtrasNumberField, {
						key: "hb-end",
						id: "imqq-extras-hb-end",
						label: "活跃结束小时（1-24）",
						value: extrasValue("heartbeat", "activeEnd"),
						min: 1,
						max: 24,
						disabled: busy,
						onChange: (value) => patchExtras("heartbeat", "activeEnd", value)
					}), (0, react.createElement)(ExtrasNumberField, {
						key: "hb-chance",
						id: "imqq-extras-hb-chance",
						label: "满足条件时开口的概率（0-1）",
						value: extrasValue("heartbeat", "chance"),
						min: 0,
						max: 1,
						step: 0.05,
						disabled: busy,
						onChange: (value) => patchExtras("heartbeat", "chance", value)
					})), (0, react.createElement)(CfgSwitch, {
						key: "hb-human",
						label: "需要有人类新消息才冒泡",
						checked: extrasValue("heartbeat", "requireHumanReply"),
						onChange: (value) => patchExtras("heartbeat", "requireHumanReply", value)
					}))));
			const interactTheme = theme("interact", "提问与审批", "QQ 内提问设置、敏感操作审批、高危工具确认与私发超级管理员（独立主题）",
				subblock("提问设置",
					(0, react.createElement)(ExtrasNumberField, {
						key: "ask-timeout",
						id: "imqq-ask-timeout-seconds",
						label: "提问超时时间（秒）",
						value: Math.round((Number(form.askTimeoutMs ?? 300000) || 300000) / 1000),
						min: 10,
						max: 3600,
						integer: true,
						disabled: busy,
						help: "默认 300 秒（5 分钟），范围 10~3600 秒；超时未回答会自动按拒绝处理，并在 QQ 提示「提问已超时」。",
						onChange: (value) => patch("askTimeoutMs", value * 1000)
					})),
				subblock("敏感权限私发给超级管理员",
					extrasSwitch("security", "approvalPrivateToSuperAdmin", "敏感操作审批私发给超级管理员", "开启后，Agent 审批请求和高危工具确认不再发到当前群聊 / 私聊，而是逐个私聊发送给超级管理员（顶部「用户管理 → 超级管理员」，以及命令白名单 owner）；只有超级管理员点击「允许一次 / 拒绝」才有效，卡片上会注明来源会话。未配置超级管理员时自动回退到当前会话；默认关闭。", false)),
				subblock("高危工具确认",
					extrasSwitch("security", "highRiskConfirm", "高危工具需管理员在 QQ 里点按钮确认", "开启后，访客 / 白名单 / 信任用户调用已配置的高危工具时会先发「允许一次 / 拒绝」按钮给管理员确认；管理员本人调用无需确认。默认高危工具：qqbot_send_file、sticker_remove、sticker_removeMany、sticker_save_image。", false),
					extrasText("security", "confirmTools", "需要确认的高危工具（逗号分隔，留空用默认）", "qqbot_send_file, sticker_remove", "工具名不带额外机器人的 _appId 后缀，例如 qqbot_send_file；留空使用默认高危工具列表。")),
				features("提问方式", [
					"Agent 主动提问时，问题同时出现在 QQ 与桌面端，先答先赢。",
					"QQ 内支持内联按钮点选（单选 / 多选），也可直接回复选项编号或选项文字。",
					"多题会逐题推进；上一题的旧按钮点击会被忽略。",
					"超时未回答自动按拒绝处理：超时时间在上方「提问设置」中修改，默认 300 秒。"
				]),
				features("审批与安全规则", [
					"审批卡片只有「允许一次 / 拒绝」两个按钮，没有「始终允许」；每次敏感操作都需要重新确认。",
					"普通模式下审批发送到当前会话；白名单模式下只认名单内用户点击，私聊卡片被转发后他人点击无效。",
					"开启「敏感操作审批私发给超级管理员」后，审批与高危确认逐个私聊发送给超级管理员（用户管理 → 超级管理员 + 命令白名单 owner），只有超级管理员点击有效，卡片注明来源会话；未配置超级管理员时自动回退当前会话。",
					"开启「高危工具确认」后，访客 / 白名单 / 信任用户调用高危工具需要管理员点击「允许一次」；管理员本人调用无需确认。"
				]));
			const modelTheme = theme("model", "模型与提示词", "统一模型库（大语言/图片/视频/视频生成/语音/审核模型）、Agent 预设、工作目录、群聊 / 私聊补充提示词与插件提示词（只读）",
				tokenNotice("视觉理解", "开启后每张图片都会额外触发一次图片模型调用，并增加上下文体积。", "每张图约 300~2,000 tokens（取决于分辨率与模型）", "缩小图片分辨率、只对需要看图的会话开启、避免一次发送多张图片。"),
				subblock("统一模型库（所有模型在此统一管理）",
					(0, react.createElement)("p", { className: "imqb-cfg-hint imqb-info-callout", key: "modelreg-hint" }, "在这里按分类管理并选择本机器人可用的全部模型：分类名居左、右侧「＋」添加，下方列表展示已添加的模型（可删除）；视觉理解开关、视觉模型、表情包管理模型在图片模型分支下方统一设置，修复模型、定时 AI 任务模型、翻译专用模型都在「大语言模型」分支下方统一设置——不再分散在其它主题里。当前配置里已经在用的模型会自动显示在对应分类里，点「删除」会隐藏该模型且不再自动补回（不会改动正在使用的配置）；主对话模型继承 DSH 默认模型；改动后点底部「保存配置」生效，每台机器人独立保存。"),
					(0, react.createElement)(ModelRegistryPanel, {
						key: "model-registry-panel",
						registry: modelRegistry,
						catalogOptions: modelChoices,
						busy,
						onChange: (nextRegistry) => patch("modelRegistry", nextRegistry),
						visionEnabled: vision.enabled,
						onVisionEnabledChange: (value) => patch("vision", {
							...vision,
							enabled: value
						}),
						visionRef,
						onVisionRefChange: (value) => {
							const parsed = parseModelRef(value);
							patch("vision", { ...vision, provider: parsed.provider, model: parsed.model });
						},
						visionRegistryChoices,
						stickerLabelRef,
						onStickerLabelRefChange: (value) => {
							const parsed = parseModelRef(value);
							patchExtrasMany("sticker", { labelProvider: parsed.provider, labelModel: parsed.model });
						},
						llmModelChoices,
						repairRef,
						onRepairRefChange: (value) => {
							const parsed = parseModelRef(value);
							patchExtrasMany("repair", { enabled: true, provider: parsed.provider, model: parsed.model });
						},
						aiJobsRef,
						onAiJobsRefChange: (value) => {
							const parsed = parseModelRef(value);
							patchExtrasMany("aiJobs", { provider: parsed.provider, model: parsed.model });
						},
						translateRef,
						onTranslateRefChange: (value) => {
							const parsed = parseModelRef(value);
							patchExtrasMany("translate", { provider: parsed.provider, model: parsed.model });
						}
					})),
				(0, react.createElement)(ComboboxField, {
					key: "preset",
					id: "imqq-preset",
					label: "Agent 预设",
					value: form.preset ?? "",
					placeholder: "留空继承 DSH 默认",
					options: presets,
					inheritLabel: "继承 DSH 默认",
					loading: presetsLoading,
					disabled: busy,
					help: presetsError ? "候选加载失败，可直接手动输入" : "新会话使用的 Agent 预设；不可用项无法选择",
					panelNotice: presetsError ? "候选加载失败，可直接手动输入" : void 0,
					onChange: (value) => patch("preset", value)
				}),
				(0, react.createElement)("div", { className: "imqb-cfg-field", key: "cwd" }, (0, react.createElement)("label", {
					className: "imqb-cfg-label",
					htmlFor: "imqq-cwd"
				}, "Agent 工作目录"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
					id: "imqq-cwd",
					className: "imqb-cfg-input",
					value: form.cwd ?? "",
					placeholder: "留空使用默认目录",
					onChange: (event) => patch("cwd", event.target.value)
				}), (0, react.createElement)("p", { className: "imqb-cfg-hint" }, "支持绝对路径或以 ~ 开头；保存重载后对新会话生效。该目录下的文件都可被机器人读取并发送到 QQ，请勿设为 / 或 ~ 这类范围过大的目录。")),
				subblock("补充提示词（群聊、私聊）", ...[["groupPrompt", "群聊补充提示词"], ["directPrompt", "私聊补充提示词"]].map(([key, label]) => (0, react.createElement)("div", {
					className: "imqb-cfg-field",
					key
				}, (0, react.createElement)("label", {
					className: "imqb-cfg-label",
					htmlFor: "imqq-" + key
				}, label), (0, react.createElement)("textarea", {
					id: "imqq-" + key,
					className: "imqb-cfg-textarea",
					value: form[key] ?? "",
					rows: 3,
					onChange: (event) => patch(key, event.target.value)
				})))),
				subblock("插件提示词（只读展示）",
					(0, react.createElement)("p", { className: "imqb-cfg-hint", key: "plugin-prompt-hint" }, "这里展示插件根据当前设置实际嵌入到模型上下文的提示词，仅供查看、不可修改；每调整一个设置项后会自动重新计算并刷新这一栏（未启用功能对应的提示词不会显示）。"),
					(0, react.createElement)(PluginPromptPreview, {
						key: "plugin-prompt-preview",
						config: form
					})));
			const sendFileCfg = { extraRoots: [], sendPresentedFiles: true, maxFiles: 4, ...(form.sendFile ?? {}) };
			const patchSendFile = (partial) => patch("sendFile", {
				extraRoots: form.sendFile?.extraRoots ?? [],
				sendPresentedFiles: form.sendFile?.sendPresentedFiles !== false,
				maxFiles: Number.isFinite(Number(form.sendFile?.maxFiles)) && String(form.sendFile?.maxFiles ?? "").trim() !== "" ? Math.round(Number(form.sendFile.maxFiles)) : 4,
				...partial
			});
			const mediaTheme = theme("media", "图片与文件", "文件发送、发送目录与办公文件工具箱",
				(0, react.createElement)(PathListField, {
					key: "extra-roots",
					id: "imqq-extra-roots",
					label: "额外允许发送的目录",
					values: form.sendFile?.extraRoots ?? [],
					placeholder: "输入目录，如 /srv/share 或 ~/projects",
					disabled: busy,
					help: "机器人默认只能发送媒体目录与 Agent 工作目录下的文件。回车或点「添加」追加目录，支持绝对路径或以 ~ 开头；目录下的文件都可被机器人读取并发送到 QQ。",
					broadWarning: "列表里有 ~ 或 / 这类覆盖面过大的目录，其下所有文件都能被机器人读取并发送，建议移除并改为更具体的目录。",
					onChange: (extraRoots) => patchSendFile({ extraRoots })
				}),
				subblock("文件发送",
					(0, react.createElement)(CfgSwitch, {
						key: "send-presented-files",
						label: "自动发送交付文件（present）",
						checked: form.sendFile?.sendPresentedFiles !== false,
						onChange: (value) => patchSendFile({ sendPresentedFiles: value }),
						help: "开启后，模型用 present 声明的交付文件（图片、视频、语音、文档、压缩包等）会在本轮回复结束后自动发送到当前 QQ 会话；关闭后不自动发送，仅在回复里说明已生成的文件。"
					}),
					(0, react.createElement)(ExtrasNumberField, {
						key: "send-presented-maxfiles",
						id: "imqq-sendfile-maxfiles",
						label: "单轮最多自动发送文件数",
						value: sendFileCfg.maxFiles,
						min: 1,
						max: 20,
						integer: true,
						disabled: busy,
						help: "默认 4，范围 1~20；超出上限的交付文件不会自动发送，会在文字提示里列出。",
						onChange: (value) => patchSendFile({ maxFiles: value })
					})),
				subblock("办公文件工具箱",
					(0, react.createElement)("p", { className: "imqb-cfg-hint", key: "office-tools-desc" }, "office_create 生成 Word/Excel/PPT/Markdown/CSV/HTML/TXT；pdf_tool 合并/拆分/提取/压缩/OCR；image_convert 批量压缩与格式转换。输出存到机器人独立 exports 目录，可 send:true 发回 QQ。"),
					extrasNumber("officeTools", "maxFiles", "单次批量处理图片上限", "1~20，默认 10。", 1, 20),
					extrasNumber("officeTools", "imageQuality", "图片默认压缩质量（20~100）", "默认 82；jpg/webp 生效。", 20, 100),
					features("怎么用", [
						"「把这两个 PDF 合并」「把 PDF 第 1-3 页提取文字」「把这几张图压到 1280px 转 webp」→ 分别调用 pdf_tool / image_convert。",
						"「做一份 Word 周报」「生成一个 Excel 表格」「做个 3 页 PPT」→ office_create，可附 send:true 直接发到 QQ。"
					])),
				features("相关能力", [
					"图片理解：收到图片消息时可交给视觉模型分析；qqbot_describe_image 让 Agent 主动查看本地或 http(s) 图片，并可指定提问。",
					"文件发送：qqbot_send_file 把图片、视频、语音、文档等发送到当前或指定 QQ 会话；present 声明的交付文件是否在本轮回复后自动发送、单轮最多发几个，由上方「文件发送」里的选项控制（默认开启、最多 4 个）。",
					"发送范围：默认限于媒体目录与 Agent 工作目录；使用后的媒体文件按 TTL 自动清理（默认 24 小时，单文件上限 200 MB）。"
				]));
			const ttsOn = extrasValue("tts", "enabled");
			const voiceTheme = theme("voice", "语音与对话", "多引擎语音合成与自动语音回复、语音对话模式、音视频转写摘要与 TTS 缓存",
				tokenNotice("自动语音回复 / 语音转写", "语音转文字会把音频送入转写服务，自动语音会按回复条数触发 TTS 合成（部分引擎按字符计费）。", "转写约每分钟音频数十字~数百字额度；TTS 按每次回复字数计费，每次可能约数十~数千字符额度", "用字数阈值限制自动语音、只在需要的群开启、优先选用免费引擎（如 Edge）。"),
				switchExtras("tts", "语音合成", "tts_speak：把文字合成为 QQ 语音消息。支持六个语音引擎（微软 Edge 免费、豆包语音、小米 MiMo、阿里云百炼、本地 GPT-SoVITS、OpenAI 兼容），可在下面切换引擎、查询音色、调语速并试听，再由 qqbot_send_file 发出。"),
				...when(ttsOn, (0, react.createElement)(TtsSettings, {
					key: "tts-settings",
					tts: extrasGroup("tts"),
					defaultValue: DEFAULT_EXTRAS.tts,
					busy,
					onPatch: (key, value) => patchExtras("tts", key, value),
					onPatchMany: (partial) => patchExtrasMany("tts", partial),
					appId: storageAppId
				}), (0, react.createElement)(CfgSwitch, {
					key: "tts-fallback",
					label: "主引擎失败自动回退",
					checked: extrasValue("tts", "fallback") !== false,
					onChange: (value) => patchExtras("tts", "fallback", value),
					help: "开启后，当前引擎合成失败（超时、欠费、密钥失效等）会自动按 Edge → 豆包 → MiMo → 百炼 → GPT-SoVITS → OpenAI 顺序尝试已配置的其他引擎兜底（最多 3 个），返回结果里会注明实际出力的引擎；全部失败才报错。"
				}), (0, react.createElement)(AutoVoiceSettings, {
					key: "tts-auto-voice",
					autoVoice: extrasValue("tts", "autoVoice"),
					maxChars: extrasValue("tts", "autoVoiceMaxChars"),
					busy,
					onPatch: (key, value) => patchExtras("tts", key, value)
				})),
				subblock("语音对话模式",
					extrasSwitch("voiceDialog", "enabled", "启用语音对话模式", "开启后：收到 QQ 语音 → 自动用「语音识别」ASR 转写为文字交给模型 → 按配置自动用「语音合成」TTS 语音回复（失败回退文字）。需先在语音识别填 baseUrl/apiKey，在语音合成配好引擎；未配置时仍可手动 voice_transcribe。", false),
					extrasSwitch("voiceDialog", "autoTranscribe", "入站语音自动转写", "关闭后只提示模型有语音文件，由模型按需调用 voice_transcribe。", true),
					extrasSwitch("voiceDialog", "autoReply", "语音消息触发的回复自动回语音", "仅对「收到语音消息」触发的回复生效：即使语音合成的「自动语音回复（短文字回复直接发成语音条）」关闭，也会尝试合成语音发回；文字过长、含代码/链接或合成失败时自动回退文字。", true),
					extrasNumber("voiceDialog", "maxChars", "语音回复最大字数", "20~600，默认 120；超过则回退文字。", 20, 600),
					extrasText("voiceDialog", "language", "语音识别语言提示（可选）", "zh / en / 留空", "传给 ASR 的 language 参数；留空自动检测。"),
					extrasNumber("voiceDialog", "replyTimeoutMs", "语音回复有效期（毫秒）", "语音转写完成后多久内仍触发自动语音回复，默认 120000。", 10000, 300000)),
				subblock("音视频文件转写与摘要",
					extrasSwitch("mediaInsight", "enabled", "启用音视频转写摘要", "AI 可用 media_transcribe 转写本地音频/视频，media_summarize 生成摘要、要点、近似章节时间点并导出 Markdown（copy 转写稿为 txt）。依赖外部安装的 FFmpeg / FFprobe（可在「运行环境与依赖」查看状态与安装指引）+「语音识别」ASR 配置。", true),
					extrasNumber("mediaInsight", "maxMB", "媒体文件大小上限（MB）", "5~2000，默认 500。", 5, 2000),
					extrasNumber("mediaInsight", "maxTranscriptChars", "转写稿送入模型的最大字数", "2000~200000，默认 60000。", 2000, 200000),
					features("怎么用", [
						"把音视频文件发给机器人或给出本地绝对路径，说「帮我转写这个视频」→ media_transcribe。",
						"说「总结这个音频的重点」→ media_summarize，导出 Markdown 到每个机器人独立的 exports 目录；可选 send_file:true 发回。"
					])),
				extrasSwitch("tts", "cacheEnabled", "TTS 结果缓存", "相同文本 + 引擎 + 音色 + 语速 + 语气直接复用本地缓存，不重复请求云端；缓存在语音输出目录的 cache 子目录。", true),
				subblock("多角色音色预设（v0.24.0）",
					extrasSwitch("voicePresets", "enabled", "启用多角色音色预设", "按角色保存「引擎 / 音色 / 语速 / 语气」，AI 可通过 voice_preset_list / voice_preset_use 为当前会话切换不同声音人设（按会话记住，互不影响）。", true),
					extrasTextarea("voicePresets", "items", "音色预设列表（每行一个）", "温柔学姐=edge|zh-CN-XiaoxiaoNeural|1.0|gentle\n活泼同桌=edge|zh-CN-XiaoyiNeural|1.1|happy", "格式：名称=引擎|音色|语速(0.5~2.0)|语气（后三项可省略或留空）。引擎可选 edge / doubao / mimo / bailian / gpt-sovits / openai；音色 id 可用 tts_voices 查询；语气如 gentle / happy / calm 等。", 4)));
			const stickerOn = extrasValue("sticker", "enabled");
			const stickerTheme = theme("sticker", "表情包与创作", "表情包库、管理模型与自动整理、表情包生成工坊、以图找表情与上传说明",
				tokenNotice("表情包标签模型 / 表情包生成", "自动打标签与找图识别会额外调用图片/审核模型；表情包生成与以图找图也会增加模型调用次数。", "每张图标签/识别约 200~1,500 tokens；生成类按模型定价另计", "关闭自动打标签、只在上传时手动整理、限制批量识别数量。"),
				switchExtras("sticker", "表情包库", "sticker_add / sticker_search / sticker_pick 等：把喜欢的图片或表情包收进本地表情包库，聊天时按心情和场合自动挑图发送（qqbot_send_file 发出）。"),
				subblock("以图找表情包（v0.24.0）",
					extrasSwitch("stickerFinder", "enabled", "启用 sticker_find_by_image", "用户发来一张图后，机器人用「表情包管理模型」识别画面/情绪/场合，再从本地表情包库找出最相近的 1~5 个并发出（需已配置表情包管理模型）。", true)),
				...when(stickerOn, (0, react.createElement)(CfgSwitch, {
					key: "extras-sticker-convertToGif",
					label: "上传静态图片时自动转成 GIF",
					checked: extrasValue("sticker", "convertToGif") === true,
					onChange: (value) => patchExtras("sticker", "convertToGif", value),
					help: "打勾后，新上传的静态图（png / jpg / webp / bmp）会先用 Pillow 转成 GIF 再入库，发送时按 GIF 动图发出；原本就是 GIF 的不变。需要本机 Python + pillow（pip install pillow），转换失败会自动按原图保存并在备注里说明。"
				}), (0, react.createElement)(CfgSwitch, {
					key: "extras-sticker-groupFolders",
					label: "按标签自动整理文件夹（文件树）",
					checked: extrasValue("sticker", "groupFolders") !== false,
					onChange: (value) => patchExtras("sticker", "groupFolders", value),
					help: "开启后，表情包按主要标签（优先情绪，其次场合/关键词）移到同名子文件夹：库目录/<标签>/<图片>，设置页上方会显示标签文件夹树并可点击筛选。AI 用 sticker_tree 先找标签文件夹，再进文件夹里挑表情（sticker_search / sticker_pick 可传 folder）。关闭后图片平铺在库根目录。"
				}), (0, react.createElement)(CfgSwitch, {
					key: "extras-sticker-autoLabel",
					label: "首次上传时让 AI 观察图片并自动命名 / 打标签",
					checked: extrasValue("sticker", "autoLabel") !== false,
					onChange: (value) => patchExtras("sticker", "autoLabel", value),
					help: "新上传的表情包缺少名称 / 情绪 / 场合时，插件会调用「模型与提示词 → 统一模型库 → 图片模型」里的「表情包管理模型」看这张图，自动生成「画面内容（适用场合 / 表达心情）」+ 情绪 + 场合 + 关键词；这些名字会直接写进表情包名称和入库文件名（如 s1a2b3c4_猫猫无语-被怼到没话说.gif）。上传前会先按图片相似度去重（见下面说明）。"
				}), (0, react.createElement)(StickerPanel, {
					key: "sticker-manager",
					convertToGif: extrasValue("sticker", "convertToGif") === true,
					autoLabel: extrasValue("sticker", "autoLabel") !== false,
					appId: storageAppId
				}), subblock("怎么上传自定义表情",
					(0, react.createElement)("ul", { className: "imqb-feature-list", key: "sticker-howto" },
						(0, react.createElement)("li", { key: "upload" }, "直接在上面「自定义表情包」里点「上传表情包」或把图片拖进虚线框（支持一次多张）；也可以在 QQ 里把图片发给机器人，说「把这个存成表情包」。"),
						(0, react.createElement)("li", { key: "auto" }, "首次上传默认由 AI 看图起名打标签：使用「模型与提示词 → 统一模型库 → 图片模型」里的「表情包管理模型」（与视觉模型互不影响）；没有配置表情包管理模型时由对话里的模型自己看图补标签。"),
						(0, react.createElement)("li", { key: "gif" }, "想统一转 GIF 就勾上上面的「上传静态图片时自动转成 GIF」；也可以只对单张说「转成 GIF 再存」。"),
						(0, react.createElement)("li", { key: "dedupe" }, "相似度去重：新图入库前会和库里每张自定义表情比图（完全相同的图 = 100%，其余用 dHash + aHash 感知哈希算相似度）；相似度高于 80% 时机器人会先问你「库里已有很像的表情，还要保留这张吗？」，你说保留才入库，说不保留就跳过（也可把新标签补给已有那张）。相似度计算需要本机 Python + pillow，没装时只做完全相同的精确去重。")
					)
				)),
				subblock("表情包生成工坊",
					extrasSwitch("stickerWorkshop", "enabled", "启用表情包生成工坊", "AI 可用 sticker_make 把文生图/图片加字/转 GIF/打标签入库串成一键工作流；复用「图片与文件」和「表情包」的模型与目录配置。", true),
					extrasSwitch("stickerWorkshop", "defaultToGif", "默认转成 GIF", "开启后 sticker_make 默认把结果转成 GIF（也可在调用时用 to_gif 覆盖）。", false),
					extrasSwitch("stickerWorkshop", "autoSave", "默认保存到表情包库", "开启后 sticker_make 默认入库；关闭时在参数里传 save:true 或带 name/tags 才入库。", false),
					extrasSwitch("stickerWorkshop", "sendByDefault", "默认直接发回 QQ", "当前版本由工具参数 send:true 控制直接发送，此处保留为默认偏好。", false),
					features("怎么用", [
						"「帮我做一张无语表情包，配字『无语』」→ sticker_make 生成底图 + 加字 + 打标签入库，并返回图片路径。",
						"「给这张图配字并入库」需要提供本地图片路径；「转成 GIF」传 to_gif:true。"
					])),
				extrasSwitch("sticker", "autoOptimize", "表情包自动整理（裁纯色边 + 缩到 512px + 压缩）", "上传/入库表情包后自动裁掉纯色黑边白边、超过 512px 等比缩小并优化体积；GIF 动图保持不动。需要本机 Python + Pillow。", true));
			const enhanceTheme = theme("enhance", "群聊与增强", "多机器人同群发言策略、群摘要与智能纪要、人设称呼、会话自动压缩与失败重试",
				subblock("群内发言策略（同一群多台机器人防抢话）",
					extrasSwitch("groupPolicy", "enabled", "启用群发言策略", "开启后按下面的模式决定机器人在群里什么时候说话；被 @ 时始终回复（禁言群除外）。", false),
					(0, react.createElement)(SegmentedRow, {
						key: "ex-gp-mode",
						disabled: busy || extrasValue("groupPolicy", "enabled") !== true,
						label: "发言模式",
						value: extrasValue("groupPolicy", "mode") || "normal",
						options: [
							{ value: "normal", label: "常规" },
							{ value: "mention-only", label: "仅@回复" },
							{ value: "random", label: "概率抢答" },
							{ value: "primary", label: "主机器人优先" }
						],
						help: "常规：遵守冷却；仅@回复：不 @ 不回（适合同群的第二台机器人）；概率抢答：未 @ 时按概率说话（需关闭群聊必须 @ 才回的设置）；主机器人优先：主机器人正常回，额外机器人只有被 @ 才回。",
						onChange: (value) => patchExtras("groupPolicy", "mode", value)
					}),
					extrasNumber("groupPolicy", "chance", "抢答概率（0~1）", "仅在「概率抢答」模式生效，如 0.3 表示 30% 概率接话。", 0, 1),
					extrasNumber("groupPolicy", "cooldownSeconds", "未 @ 发言冷却（秒）", "机器人在群里主动发言后多少秒内不再主动说话；被 @ 不受冷却限制。", 0, 86400),
					extrasText("groupPolicy", "mutedGroups", "禁言群（群 OpenID，逗号分隔）", "群 OpenID 列表，逗号或换行分隔", "这些群里本机器人完全不说话（@ 也不回）。可用 /bot-me 或日志查看群 OpenID。")),
				subblock("群聊上下文摘要",
					extrasSwitch("groupSummary", "enabled", "启用群聊摘要", "把群里最近的聊天浓缩成要点，回复时自动附在上下文中，长群聊也能接上话题（本版本为抽取式摘要，重启后清空）。", false),
					extrasNumber("groupSummary", "maxMessages", "每个群最多保留消息条数", "20~500，默认 120。", 20, 500)),
				subblock("群/用户级人设与称呼",
					extrasSwitch("persona", "enabled", "启用人设与称呼注入", "启用后按群或按用户给机器人注入称呼和语气提示；AI 还可用 qqbot_persona 工具为当前会话记住覆盖值。", false),
					extrasText("persona", "defaultName", "默认称呼", "如：老板 / 你", "没匹配到群或用户设定时使用的称呼，可留空。"),
					extrasText("persona", "defaultTone", "默认语气", "如：活泼一点，像朋友聊天", "没匹配到群或用户设定时使用的语气。"),
					extrasText("persona", "groups", "按群设定", "群OpenID=称呼|语气; 群OpenID2=...", "多条用分号分隔；称呼和语气用竖线分隔，可只写其中一个。"),
					extrasText("persona", "users", "按用户设定", "用户OpenID=称呼|语气; 用户OpenID2=...", "用户级设定优先级高于群级。")),
				subblock("群聊智能纪要与导出",
					extrasSwitch("groupReport", "enabled", "启用群聊智能纪要", "按群持久化消息（按天 JSONL，按机器人隔离）；AI 可用 group_minutes 生成结构化纪要（议题/结论/待办/@相关人/总结）并导出 Markdown，可同时发回群。与自动注入的抽取式群摘要相互独立。", true),
					extrasNumber("groupReport", "maxMessagesPerDay", "每群每天最多记录消息条数", "200~10000，默认 4000。", 200, 10000),
					(0, react.createElement)(SegmentedRow, {
						key: "ex-groupReport-defaultPeriod",
						disabled: busy || extrasValue("groupReport", "enabled") !== true,
						label: "默认纪要周期",
						value: extrasValue("groupReport", "defaultPeriod") || "today",
						options: [{ value: "today", label: "今日" }, { value: "week", label: "近 7 天" }],
						help: "group_minutes 不指定 period 时使用。",
						onChange: (value) => patchExtras("groupReport", "defaultPeriod", value)
					}),
					features("怎么用", [
						"群里说「总结一下今天群里聊了什么」→ AI 调 group_minutes(period=today)，输出纪要和 Markdown 文件路径。",
						"说「把纪要发到群里」会同时发送导出的 .md 文件；group_minutes_history 可查看本群已记录多少条消息。",
						"注意：群消息记录从本版本启动后开始累计，之前的历史不会补录。"
					])),
				subblock("会话与可靠性（自动压缩与失败重试）",
					extrasSwitch("autoCompact", "enabled", "会话过长自动压缩", "每个会话消息数达到阈值后自动总结旧历史，避免长对话撑爆上下文（和 /compact 使用同一套压缩）。", false),
					extrasNumber("autoCompact", "messageCount", "自动压缩阈值（消息条数）", "20~2000，默认 80。", 20, 2000),
					extrasSwitch("retry", "enabled", "发送失败自动重试", "文本消息发送失败后进入落盘重试队列（2s、4s、8s… 最长 5 次），重启后继续重试；带按钮的互动消息不重发。", true),
				subblock("群报名接龙与简易记账（v0.24.0）",
					extrasSwitch("groupBoard", "enabled", "启用报名接龙 / AA 记账", "AI 可用 group_board 发起报名接龙（signup_create/join/list/close）和简易记账（ledger_add/list/reset，自动算均摊与应收应付）；投票仍用 qqbot_poll 按钮投票。", true),
					features("怎么用", [
						"说「发起周六聚餐报名接龙，限 8 人」→ group_board signup_create；群友说「我报名」→ signup_join。",
						"说「今天团建小王垫付 300 元，AA」→ ledger_add，随后「算一下怎么分」→ ledger_list 给出均摊和结算参考。"
					])),
				subblock("AI 自动化规则（v0.24.0）",
					extrasSwitch("automation", "enabled", "启用自动化规则", "满足条件时自动执行动作：关键词触发、每天/每周定时、知识库文件变化、网页监控更新、新成员进群（member_join）、冷场抛话题（cold_topic）。动作支持 reply（固定回复）、ai（让模型按规则生成内容再发送）、notify（通知）。AI 也可用 automation_add/list/remove/trigger 管理规则。", true),
					extrasNumber("automation", "coldMinutes", "冷场判定时间（分钟）", "群聊超过该时间无人说话后有人开口，触发 cold_topic 规则（默认 120）。", 10, 10080),
					extrasTextarea("automation", "rules", "规则（JSON 数组，可留空由 AI 添加）", "[{\"when\":\"keyword\",\"match\":\"开会\",\"action\":\"reply\",\"text\":\"收到，已记录\"},{\"when\":\"schedule\",\"time\":\"09:00\",\"weekday\":1,\"action\":\"ai\",\"text\":\"用三句话总结本周群聊重点\",\"target\":\"group:群openid\"}]", "when：keyword（匹配 message 文本中的 match）、schedule（time 为 HH:MM，weekday 0=周日…6=周六，day 1~28）、file_change（match 为路径关键词）、web_change（match 为网页名/链接关键词）。action：reply 直接发 text；ai 让模型按 text 指令生成后发送；notify 同 reply。target 留空发到最后活跃会话。", 4)),
				subblock("聊天周报 / 月报（v0.24.0）",
					extrasSwitch("chatReport", "enabled", "启用聊天报告", "根据入站消息统计活跃成员、发言排行、活跃时段与热门话题词；AI 可用 chat_report 随时生成，也可在下面设置定时自动发送。", true),
					extrasSwitch("chatReport", "auto", "定时自动发送报告", "开启后按周期和时间自动把报告发到指定会话（target 留空发到最后活跃的群/私聊）。", false),
					(0, react.createElement)(SegmentedRow, {
						key: "ex-chatReport-period",
						disabled: busy || extrasValue("chatReport", "auto") !== true,
						label: "报告周期",
						value: extrasValue("chatReport", "period") || "week",
						options: [{ value: "week", label: "周报" }, { value: "month", label: "月报" }],
						help: "周报统计最近 7 天，月报统计最近 30 天。",
						onChange: (value) => patchExtras("chatReport", "period", value)
					}),
					extrasText("chatReport", "time", "发送时间（HH:MM）", "09:00", "每天到点检查一次，仅在匹配周期时发送。"),
					extrasNumber("chatReport", "weekday", "周报发送日（0=周日 … 6=周六）", "默认 1（周一）。", 0, 6),
					extrasNumber("chatReport", "day", "月报发送日（1~28）", "默认 1 号。", 1, 28),
					extrasText("chatReport", "target", "推送目标（可选）", "group:群openid 或 c2c:用户openid", "留空自动发到最后活跃的会话说。")),
				subblock("日常工具箱（v0.24.0，不耗 Token）",
					extrasSwitch("toolbox", "enabled", "启用 toolbox 工具", "本地完成时间戳转换、单位换算、JSON 格式化、随机密码、UUID、Base64/URL 编解码、哈希、二维码链接、短链；不调用模型、不消耗 Token。", true)),
				features("怎么用", [
					"群聊摘要会自动附在回复上下文里；需要按天整理纪要、导出 Markdown 时用群聊智能纪要。",
					"长回复分页与历史搜索：发送 /find 关键词 搜索当前会话历史；长回复自动分条（可在「聊天与回复」里关闭）。",
					"投票与菜单：说「发起投票：周末去哪玩，选项 A/B/C」或让机器人发按钮菜单，用户点按钮即可投票/查看答案。"
				])));
			const bingOn = extrasValue("bing", "enabled");
			const searchTheme = theme("search", "搜索与阅读", "联网搜索与热榜、开放获取论文检索、网页阅读与稍后读、网页变化监控",
				tokenNotice("联网搜索与网页阅读", "搜索到的网页正文会注入上下文，页面越长、结果越多消耗越大；模型调用次数也会增加。", "每次搜索按网页长度约 1,000~10,000+ tokens 不等", "限制返回网页数量与正文长度、优先用摘要、只在明确需要时触发搜索。"),
				subblock("联网搜索与热榜",
					switchExtras("bing", "必应搜索", "bing_search：按关键词搜索网页（RSS 优先、HTML 回退、查询词清洗与相关性回退）。"),
					...when(bingOn, (0, react.createElement)("div", { className: "imqb-cfg-field", key: "bing-mkt" }, (0, react.createElement)("label", {
					className: "imqb-cfg-label",
					htmlFor: "imqq-extras-bing-mkt"
				}, "搜索市场（mkt）"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
					id: "imqq-extras-bing-mkt",
					className: "imqb-cfg-input",
					value: extrasGroup("bing").mkt ?? "",
					placeholder: "zh-CN",
					disabled: busy,
					onChange: (event) => patchExtras("bing", "mkt", event.target.value)
				}), (0, react.createElement)("p", { className: "imqb-cfg-hint" }, "如 zh-CN、en-US；留空使用默认市场。"))),
					switchExtras("rebang", "全网热榜", "rebang_hot：今日热榜（微博、知乎、抖音、B 站、百度等平台）与 B 站热榜。")),
				subblock("论文检索与 PDF 摘录",
					switchExtras("paper", "启用论文检索", "paper_search 检索开放获取论文（OpenAlex 元数据 + arXiv），paper_read 读取摘要并下载开放获取 PDF 抽取正文。需要本机 Python 3 与 PyMuPDF；付费论文不绕过出版商，正文缓存在本地。")),
				subblock("网页阅读与稍后读",
					extrasSwitch("webread", "enabled", "启用网页阅读", "web_read 抓取网页正文、摘要与要点；read_later_* 管理稍后读列表。", true),
					extrasNumber("webread", "maxChars", "单页最多读取字数", "默认 20000，范围 1000~200000。", 1000, 200000),
					extrasNumber("webread", "timeoutMs", "网页抓取超时（毫秒）", "默认 20000。", 3000, 120000),
					extrasSwitch("webread", "autoSave", "web_read 默认存入知识库", "开启后每次读网页都会顺便写入知识库；关闭时需在参数里传 save:true。", false),
					features("怎么用", [
						"发链接给机器人说「读一下这个网页 / 总结这篇」，AI 调 web_read 返回标题、要点和正文节选。",
						"说「先存着稍后看」会调用 read_later_add；之后 read_later_list / read_later_read 回看，read_later_remove 删除。"
					])),
				subblock("网页变化监控（v0.24.0）",
					extrasSwitch("webMonitor", "enabled", "启用网页变化监控", "定时抓取网页并对比正文，发现更新时推送「变化摘要」到指定会话；AI 可用 web_monitor_add / web_monitor_list / web_monitor_remove / web_monitor_check 管理，也可在下面直接填网址。", true),
					extrasTextarea("webMonitor", "urls", "监控网址列表（每行一个，可加名称）", "学校公告|https://example.edu.cn/notice\nhttps://example.com/blog", "每行写「名称|网址」或只写网址；每 5 分钟（可在配置中调 tickMs）检查一次，首次只记录快照，之后内容有变化才推送。", 3),
					extrasText("webMonitor", "target", "默认推送目标（可选）", "group:群openid 或 c2c:用户openid", "留空发到最后活跃会话；AI 用 web_monitor_add 时也可单独指定目标。"),
					extrasNumber("webMonitor", "tickMs", "检查间隔（毫秒）", "默认 300000（5 分钟），最小 60000。", 60000, 86400000)));
			const filesTheme = theme("files", "文件与知识库", "AI 知识库问答、Windows 风格文件树文件管理、知识库文件夹增量同步（网盘接入已归入「实用增强与远控 → 存储与缓存清理中心」）",
				tokenNotice("知识库检索注入", "每次提问会把命中的知识片段拼进上下文，命中条数越多、片段越长越耗 Token。", "每条片段约 300~1,000 tokens，默认 topK=4，单轮约 1,000~5,000 tokens", "调低「检索返回片段数」topK、缩小分段长度、避免把整本大文件都入库。"),
				subblock("知识库问答",
					extrasSwitch("knowledge", "enabled", "启用知识库问答", "AI 可用 knowledge_add / knowledge_search / knowledge_list / knowledge_remove / knowledge_stats 工具上传资料、检索并附来源回答；每个机器人独立存储，互不串用。", true),
					extrasNumber("knowledge", "chunkSize", "分段长度（字）", "长文档切段落时的目标长度，200~2000，默认 600。", 200, 2000),
					extrasNumber("knowledge", "topK", "检索返回片段数", "1~10，默认 4；越大上下文越全但更耗 Token。", 1, 10),
					extrasNumber("knowledge", "maxChars", "单文档最大字数上限", "10000~2000000，默认 300000。", 10000, 2000000),
					features("怎么用知识库", [
						"在 QQ 里发文件或链接说「存进知识库」，AI 会调用 knowledge_add：支持 txt/md/docx/pptx/xlsx/pdf/html 本地文件与网页 URL（网页自动抓正文）。",
						"提问时 AI 会先调 knowledge_search 找到相关片段再回答，并标注来源标题；knowledge_list 查看文档，knowledge_remove 删除。",
						"PDF 解析需要本机 Python 有 pymupdf 或 pypdf；缺库时会给出可读提示。"
					])),
				subblock("AI 知识库文件管理（Windows 风格文件树 · 本地）",
					(0, react.createElement)(KnowledgePanel, { key: "knowledge-panel", appId: storageAppId })),
				subblock("知识库文件夹增量同步（v0.24.0）",
					extrasSwitch("knowledgeSync", "enabled", "启用文件夹增量同步", "定时扫描下面填写的本地文件夹：新增文本文件自动解析入库，修改自动更新索引，删除同步移除；文件变化还能触发自动化规则。AI 可用 knowledge_sync_now / knowledge_sync_status 立即同步或查看状态。", false),
					extrasTextarea("knowledgeSync", "dirs", "要同步的本地文件夹（每行一个绝对路径）", "D:\\notes\n/home/me/documents", "支持 .txt / .md / .json / .csv / .html / .xml / .yaml / .log 等文本文件（单文件 ≤ 5MB，最多 500 个）；子文件夹递归 5 层。", 2),
					extrasNumber("knowledgeSync", "tickMs", "同步间隔（毫秒）", "默认 300000（5 分钟），最小 60000。", 60000, 86400000)));
			const videoTheme = theme("video", "视频与音乐", "B 站视频、QQ 音乐卡片与代码动画视频制作",
				switchExtras("bilibili", "B 站视频", "bili_read 读视频简介 / 字幕 / 弹幕 / 热评；bili_frames 抽帧拼图配合视觉模型解读画面；bili_search 搜索视频；bili_hot 热门列表。"),
				switchExtras("qqmusic", "QQ 音乐卡片", "qqmusic_read：解析 QQ 音乐分享链接或卡片，读取歌曲、歌手、专辑与歌词。"),
				switchExtras("video", "视频制作", "video_styles、bgm_list、video_plan、video_preview、make_video、video_agent：代码动画视频全流程（选风格、挑 BGM、写分镜、预览、渲染 MP4，可选配音）。需要本机 Chrome / Edge、外部安装的 FFmpeg 等，缺失时工具会返回中文安装指引而非原始报错。"));
			const productivityTheme = theme("productivity", "待办与定时", "待办任务板、每日晨报晚报、自定义 Cron AI 任务与定时订阅播报",
				subblock("待办与任务板",
					extrasSwitch("todo", "enabled", "启用待办任务板", "AI 可用 todo_add / todo_list / todo_done / todo_update / todo_remove / todo_report；支持截止时间、负责人、优先级、延期与到期提醒（每日简报会聚合）。", true),
					features("怎么用", [
						"直接说「记个待办：周五前交报告，负责人小王，高优先级」；问「今天有什么待办」查任务板，完成说「把 XX 标成完成」。",
						"todo_update 可改截止时间/负责人/优先级；todo_report 输出逾期、今天到期、其他待办。"
					])),
				subblock("每日简报（晨报 / 晚报）",
					extrasSwitch("briefing", "enabled", "启用每日简报", "AI 可用 briefing_add 为当前会话设置每天固定时间的简报，聚合天气、待办、提醒、关键词新闻；briefing_list / briefing_remove / briefing_pause 管理，briefing_send_now 立即预览。", true),
					extrasText("briefing", "time", "默认简报时间（HH:MM）", "08:00", "briefing_add 未指定时间时使用；每个会话可单独设置。"),
					extrasText("briefing", "city", "默认天气城市", "如：连云港", "留空则简报不包含天气。"),
					extrasText("briefing", "newsKeywords", "默认新闻关键词（逗号分隔）", "如：科技, 本地新闻", "通过 Google News RSS 抓取标题；抓取失败会跳过，不影响其他内容。"),
					extrasSwitch("briefing", "includeWeather", "简报包含天气", "需要填写城市。", true),
					extrasSwitch("briefing", "includeTodos", "简报包含待办", "聚合当前会话的逾期/今日到期/其他待办。", true),
					extrasSwitch("briefing", "includeReminders", "简报包含今日提醒", "聚合当前会话今天到期的提醒。", true),
					extrasSwitch("briefing", "includeNews", "简报包含热点新闻", "按关键词抓取 Google News RSS 标题。", true),
					extrasSwitch("briefing", "useLlm", "用模型润色简报", "开启后把原始简报交给 LLM 整理成清晰的一页；模型不可用时自动回退原始排版。", true),
					extrasNumber("briefing", "tickMs", "简报调度检查间隔（毫秒）", "默认 30000。", 10000, 600000)),
				subblock("定时 AI 任务（自定义 Cron）",
					extrasSwitch("aiJobs", "enabled", "启用定时 AI 任务", "AI 可用 ai_job_add 创建自定义调度任务（cron 5 字段 / 每天 / 每周 / 每小时 / 间隔分钟），到点调用模型并把结果发回创建任务的会话；ai_job_list / ai_job_pause / ai_job_remove / ai_job_run 管理。", true),
					extrasNumber("aiJobs", "tickMs", "调度检查间隔（毫秒）", "默认 30000。", 5000, 600000),
					extrasNumber("aiJobs", "maxHistory", "每个任务保留最近执行记录条数", "1~50，默认 10。", 1, 50),
					features("例子", [
						"「每天早上 8 点给我汇总今天科技新闻」→ 自动创建每天 08:00 的 AI 任务。",
						"「每周五下午 5 点生成这周的工作周报」→ 每周五 17:00 的任务。",
						"也可以在「待办与定时」主题的订阅任务面板里暂停或删除定时任务。"
					])),
				subblock("定时订阅播报（天气 / RSS / GitHub / 新闻）",
					extrasSwitch("subscriptions", "enabled", "启用定时订阅", "开启后 AI 可用 subscribe_add / subscribe_list / subscribe_remove 工具为当前 QQ 会话创建定时播报。", true),
					extrasNumber("subscriptions", "tickMs", "调度检查间隔（毫秒）", "默认 60000（每分钟检查一次）。", 30000, 3600000),
					(0, react.createElement)(JobsPanel, { key: "jobs-panel", appId: storageAppId })));
			const usageTheme = theme("usage", "翻译与用量", "翻译与双语群聊、Token 用量统计、费用面板与预算告警",
				subblock("翻译与双语群聊",
					extrasSwitch("translate", "enabled", "启用翻译增强", "关闭时仍可用 translate_text 工具手动翻译；每个群/用户可用 translate_mode 单独开启或关闭。", false),
					(0, react.createElement)(SegmentedRow, {
						key: "ex-translate-mode",
						disabled: busy,
						label: "默认模式",
						value: extrasValue("translate", "mode") || "translate",
						options: [{ value: "translate", label: "自动翻译入站" }, { value: "bilingual", label: "双语回复" }],
						help: "自动翻译：把外语入站消息翻成目标语言附给模型；双语回复：额外要求模型用两种语言各回一遍。",
						onChange: (value) => patchExtras("translate", "mode", value)
					}),
					extrasText("translate", "targetLang", "默认目标语言", "zh-CN / en / ja", "例如群内主要说中文就填 zh-CN；英文群填 en。"),
					extrasSwitch("translate", "autoInbound", "自动翻译入站外语消息", "按简单字符比例判断语言是否与目标语言不同。", true),
						extrasText("translate", "glossary", "术语表（可选）", "如：DSH=DeepSeek Harness；QQ机器人=QQ Bot", "翻译时要求模型遵守；可写多行/多条。"),
					features("怎么用", [
						"私聊或群里发外语消息前，对机器人说「本群开启双语回复 / 开启自动翻译」→ translate_mode 写入该会话独立开关。",
						"单条翻译直接说「把这句话翻译成英文：…」→ translate_text；translate_status 查看本会话设置。"
					])),
				subblock("Token 用量",
					switchExtras("token", "启用 Token 用量查询", "token_usage：查询当前会话与本轮上下文的 Token 用量。")),
				subblock("用量费用面板与预算告警",
					extrasSwitch("usage", "enabled", "启用用量费用统计", "统计每次助手回复上报的 Token（按日期、模型聚合，按机器人隔离），在下方显示图表与估算费用；AI 可用 usage_summary 查询。价格只是估算，以模型供应商账单为准。", true),
					extrasNumber("usage", "inputPricePerM", "输入价格（每百万 Token，元）", "默认 2；按你的模型供应商单价修改。", 0, 100000),
					extrasNumber("usage", "outputPricePerM", "输出价格（每百万 Token，元）", "默认 8。", 0, 100000),
					extrasNumber("usage", "cacheReadPricePerM", "缓存读价格（每百万 Token，元）", "默认 0.5。", 0, 100000),
					extrasNumber("usage", "cacheWritePricePerM", "缓存写价格（每百万 Token，元）", "默认 2。", 0, 100000),
					extrasNumber("usage", "dailyBudget", "每日预算（元，0=不告警）", "当日估算费用超过此值时通知 alertTarget。", 0, 1000000),
					extrasNumber("usage", "monthlyBudget", "每月预算（元，0=不告警）", "当月估算费用超过此值时通知 alertTarget。", 0, 1000000),
					extrasText("usage", "currency", "货币显示单位", "CNY", "仅影响显示文案（如 CNY / USD）。"),
					extrasText("usage", "alertTarget", "预算告警目标（c2c:OpenID 或 group:群OpenID）", "c2c:你的OpenID", "超过预算时机器人向该会话发送告警；留空只记录不通知。"),
					extrasText("usage", "model", "默认标注模型（可选）", "留空即可", "会话事件未带模型名时用于归类（不影响实际调用）。"),
					subblock("每轮用量尾注与逐轮明细",
						extrasSwitch("usage", "footerEnabled", "在 QQ 回复末尾显示本轮用量", "默认开启。以模型返回的 usage 为准，只展示真实计数，缺失字段显示「—」，不做估算；统计本身不会额外调用模型。", true),
						(0, react.createElement)(SegmentedRow, {
							key: "ex-usage-footer-style",
							disabled: busy,
							label: "尾注样式",
							value: extrasValue("usage", "footerStyle") || "compact",
							options: [{ value: "compact", label: "简洁（合计+输入/输出）" }, { value: "detailed", label: "详细（分项含推理/缓存）" }],
							help: "简洁：一行合计 tokens；详细：输入、输出（含推理）、缓存读、缓存写、合计逐项列出。",
							onChange: (value) => patchExtras("usage", "footerStyle", value)
						}),
						(0, react.createElement)("div", { className: "imqb-stk-notice", style: { margin: "6px 0", padding: "8px 10px", borderRadius: "8px", border: "1px dashed currentColor", fontSize: "12px", lineHeight: 1.6 } },
							"⚠️ 消耗 Token 说明：本面板只做账本统计，不额外调用模型；但开启用量统计本身不耗 Token。逐轮明细按机器人独立保存，重启不丢；清空统计需二次确认。")),
					(0, react.createElement)(UsagePanel, { key: "usage-panel", appId: storageAppId }),
					features("说明", [
						"用量面板统计来自 DSH 会话事件里的 usage；如果当前宿主未上报 usage，则不会产生记录。",
						"估算费用 = 各类 Token 数 × 设置页填写的每百万 Token 单价；仅作参考，不等于供应商实际账单。"
					])));
			const pluginhubTheme = theme("pluginhub", "什么与什么", "插件模块：安装、更新、卸载扩展插件；四种导入方式（npm/GitHub/压缩包/本地目录与镜像重试）；每个机器人独立沙箱隔离，失败回滚，操作留日志",
				subblock("插件模块总开关与沙箱",
					extrasSwitch("pluginhub", "enabled", "启用「什么与什么」插件模块", "默认开启。开启后可在本机器人自己的插件沙箱目录内安装扩展插件，并注册 plugin_hub_* 工具；插件与数据严格按机器人隔离，不写入核心程序目录。", true),
					extrasText("pluginhub", "mirror", "默认镜像源", "https://registry.npmmirror.com", "npm 主源超时或网络错误时自动切到该镜像重试；可换成你自建或公司内部镜像。"),
					extrasNumber("pluginhub", "timeoutMs", "安装超时（毫秒）", "默认 120000（2 分钟）。网络慢可调大。", 10000, 600000)),
				subblock("已安装插件与安装入口",
					(0, react.createElement)(PluginHubPanel, { key: "plugin-hub-panel", appId: storageAppId })),
				features("说明", [
					"四种导入方式：NPM 包（支持版本锁定）、GitHub 链接（支持分支/子目录）、压缩包（zip/tar.gz，校验路径穿越与符号链接）、本地目录或镜像源。",
					"所有安装、解压、复制只发生在每个机器人自己的插件沙箱目录内；不同机器人互相不可见；失败自动清理临时目录并回滚。",
					"安装完成后插件会先登记在本机器人沙箱与下方列表中；工具数在宿主实际加载后统计（未加载前显示“待统计”）。当前版本安装器负责导入/登记/启停/回滚，插件是否被宿主加载执行取决于宿主加载器。",
					"⚠️ 插件新注册的 tool 会增加模型上下文的工具定义体积，从而可能消耗更多 Token；具体增量视插件与模型而定，可用禁用/卸载不常用插件来控制。"
				]));
			// v0.36.0：运维与洞察（ops 嵌套配置）辅助控件
			const opsCfgRaw = () => (draftRef.current?.form.extras?.ops ?? {});
			const opsSec = (sub) => {
				const raw = opsCfgRaw();
				const base = DEFAULT_EXTRAS.ops ?? {};
				if (!sub) return { ...base, ...raw };
				return { ...(base[sub] ?? {}), ...(raw[sub] ?? {}) };
			};
			const patchOps = (sub, key, value) => {
				const currentExtras = draftRef.current?.form.extras ?? {};
				const raw = { ...(currentExtras.ops ?? {}) };
				if (sub) raw[sub] = { ...(raw[sub] ?? {}), [key]: value };
				else raw[key] = value;
				patch("extras", { ...currentExtras, ops: raw });
			};
			const opsSwitch = (sub, key, label, help, defaultOn = true) => (0, react.createElement)(CfgSwitch, {
				key: "ops-" + (sub || "root") + "-" + key,
				label,
				checked: (opsSec(sub)[key] ?? defaultOn) === true,
				onChange: (value) => patchOps(sub, key, value),
				help
			});
			const opsNum = (sub, key, label, help, min, max) => (0, react.createElement)(ExtrasNumberField, {
				key: "ops-" + sub + "-" + key,
				id: "imqq-ops-" + sub + "-" + key,
				label,
				value: opsSec(sub)[key],
				min,
				max,
				disabled: busy,
				help,
				onChange: (value) => patchOps(sub, key, value)
			});
			const opsInput = (sub, key, label, placeholder, help) => (0, react.createElement)("div", { className: "imqb-cfg-field", key: "ops-" + (sub || "root") + "-" + key },
				(0, react.createElement)("label", { className: "imqb-cfg-label", htmlFor: "imqq-ops-" + (sub || "root") + "-" + key }, label),
				(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
					id: "imqq-ops-" + (sub || "root") + "-" + key,
					className: "imqb-cfg-input",
					value: opsSec(sub)[key] === void 0 || opsSec(sub)[key] === null ? "" : String(opsSec(sub)[key]),
					placeholder,
					autoComplete: "off",
					disabled: busy,
					onChange: (event) => patchOps(sub, key, event.target.value)
				}),
				help ? (0, react.createElement)("p", { className: "imqb-cfg-hint" }, help) : null);
			const opsTextarea = (sub, key, label, placeholder, help, rows = 3) => (0, react.createElement)("div", { className: "imqb-cfg-field", key: "ops-" + sub + "-" + key },
				(0, react.createElement)("label", { className: "imqb-cfg-label", htmlFor: "imqq-ops-" + sub + "-" + key }, label),
				(0, react.createElement)("textarea", {
					id: "imqq-ops-" + sub + "-" + key,
					className: "imqb-cfg-textarea",
					rows,
					value: opsSec(sub)[key] === void 0 || opsSec(sub)[key] === null ? "" : String(opsSec(sub)[key]),
					placeholder,
					disabled: busy,
					onChange: (event) => patchOps(sub, key, event.target.value)
				}),
				help ? (0, react.createElement)("p", { className: "imqb-cfg-hint" }, help) : null);
			const opsTheme = theme("ops", "运维与洞察", "群内容安全提醒、群待办自动提取、表情包自动收藏、版本更新检查、机器人健康周报（全部按机器人独立配置）",
				subblock("总开关",
					opsSwitch(null, "enabled", "启用运维与群洞察", "关闭后本主题下的安全提醒、群待办提取、表情包收藏、版本检查与健康周报定时器全部停止；机器人内置工具仍可手动调用。", true)),
				subblock("群内容安全提醒（刷屏 / 广告词）",
					opsSwitch("security", "enabled", "启用群内容安全提醒", "在群内检测刷屏与广告词，命中后只提醒、不撤回不踢人，并记录到本机器人的 security-events.jsonl。", true),
					opsSwitch("security", "floodEnabled", "刷屏检测", "同一发送者在时间窗口内超过消息条数阈值时提醒。", true),
					opsNum("security", "floodCount", "刷屏阈值（条）", "3~100，默认 8。", 3, 100),
					opsNum("security", "floodWindowSeconds", "刷屏时间窗口（秒）", "2~120，默认 10。", 2, 120),
					opsSwitch("security", "adEnabled", "广告词检测", "消息包含下方广告词时提醒。", true),
					opsTextarea("security", "adWords", "广告词（逗号 / 换行分隔）", "加微信, 加V, 兼职刷单", "命中任意一个词即触发安全提醒。", 3),
					opsNum("security", "cooldownSeconds", "同一人提醒冷却（秒）", "10~86400，默认 600，冷却期内不重复提醒。", 10, 86400),
					opsSwitch("security", "notify", "在群里发送提醒消息", "关闭后只记录事件，不在群里发言。", true),
					opsInput("security", "target", "提醒发送目标（可选）", "留空在当前群提醒，或填 c2c:OpenID / group:群OpenID", "留空时在原群提醒；也可指定推送给管理员或另一个群。")),
				subblock("群待办自动提取",
					opsSwitch("todoExtract", "enabled", "自动从群消息提取待办", "匹配「待办：/任务：/TODO：/记得/别忘了」等表达，提取 @负责人 与中文日期，写入本机器人的待办列表并在群里通知。", true)),
				subblock("表情包自动收藏",
					opsSwitch("stickerCollect", "enabled", "自动收藏群友发的表情包", "文本包含下方关键词且带图片时，自动下载并入库到本机器人的自定义表情包（带 auto 标签）。", true),
					opsInput("stickerCollect", "keywords", "触发关键词（逗号分隔）", "存表情, 收藏表情, 收表情", "用户发图并配上这些词时触发自动收藏。")),
				subblock("版本更新检查",
					opsSwitch("version", "enabled", "定时检查插件新版本", "定时查询 npm registry 与 GitHub Release，发现比当前版本新的版本时写状态并通知；同一版本只通知一次。", true),
					opsNum("version", "intervalHours", "检查间隔（小时）", "1~168，默认 12。", 1, 168),
					opsInput("version", "target", "更新通知目标（可选）", "留空不主动推送，或填 c2c:OpenID / group:群OpenID", "填写后通过 QQ 主动推送新版本提醒。")),
				subblock("机器人健康周报",
					opsSwitch("health", "enabled", "定时生成机器人健康周报", "汇总群消息量、模型用量、待办、记忆/知识库/表情包数量、AI 任务失败数、重试队列与存储占用，可推送到指定会话。", true),
					opsNum("health", "weekday", "每周发送日（0=周日，1=周一 … 6=周六）", "0~6，默认 1（周一）。", 0, 6),
					opsInput("health", "time", "发送时间（HH:MM）", "09:00", "24 小时制，例如 09:00。"),
					opsInput("health", "target", "周报推送目标（可选）", "留空不主动推送，或填 c2c:OpenID / group:群OpenID", "填写后每周该时间通过 QQ 推送周报。")),
				features("相关工具与说明", [
					"机器人在 QQ 中可直接调用工具：bot_health_report（健康周报）、version_check（立即检查新版本）、security_events（查看安全提醒记录）。",
					"群待办也可在「待办与定时」里查看、认领与完成；表情包自动收藏入库后可在「表情包与创作」中体检和清理重复。",
					"所有数据都保存在每个机器人各自独立的目录中，切换机器人后可分别配置与查看。"
				]));
			// v0.38.0：实用增强与安卓远程控制（pro 嵌套配置）辅助控件
			const proCfgRaw = () => (draftRef.current?.form.extras?.pro ?? {});
			const proSec = (sub) => {
				const raw = proCfgRaw();
				const base = DEFAULT_EXTRAS.pro ?? {};
				if (!sub) return { ...base, ...raw };
				return { ...(base[sub] ?? {}), ...(raw[sub] ?? {}) };
			};
			const patchPro = (sub, key, value) => {
				const currentExtras = draftRef.current?.form.extras ?? {};
				const raw = { ...(currentExtras.pro ?? {}) };
				if (sub) raw[sub] = { ...(raw[sub] ?? {}), [key]: value };
				else raw[key] = value;
				patch("extras", { ...currentExtras, pro: raw });
			};
			const proSwitch = (sub, key, label, help, defaultOn = true) => (0, react.createElement)(CfgSwitch, {
				key: "pro-" + (sub || "root") + "-" + key,
				label,
				checked: (proSec(sub)[key] ?? defaultOn) === true,
				onChange: (value) => patchPro(sub, key, value),
				help
			});
			const proNum = (sub, key, label, help, min, max) => (0, react.createElement)(ExtrasNumberField, {
				key: "pro-" + sub + "-" + key,
				id: "imqq-pro-" + sub + "-" + key,
				label,
				value: proSec(sub)[key],
				min,
				max,
				disabled: busy,
				help,
				onChange: (value) => patchPro(sub, key, value)
			});
			const proInput = (sub, key, label, placeholder, help) => (0, react.createElement)("div", { className: "imqb-cfg-field", key: "pro-" + (sub || "root") + "-" + key },
				(0, react.createElement)("label", { className: "imqb-cfg-label", htmlFor: "imqq-pro-" + (sub || "root") + "-" + key }, label),
				(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
					id: "imqq-pro-" + (sub || "root") + "-" + key,
					className: "imqb-cfg-input",
					value: proSec(sub)[key] === void 0 || proSec(sub)[key] === null ? "" : String(proSec(sub)[key]),
					placeholder,
					autoComplete: "off",
					disabled: busy,
					onChange: (event) => patchPro(sub, key, event.target.value)
				}),
				help ? (0, react.createElement)("p", { className: "imqb-cfg-hint" }, help) : null);
			const proSelect = (sub, key, label, options, help) => {
				const rawValue = proSec(sub)[key];
				const value = options.some((o) => o.value === String(rawValue ?? "")) ? String(rawValue) : (options[0]?.value ?? "");
				return (0, react.createElement)("div", { className: "imqb-cfg-field", key: "pro-" + (sub || "root") + "-" + key },
					(0, react.createElement)("label", { className: "imqb-cfg-label", htmlFor: "imqq-pro-" + (sub || "root") + "-" + key }, label),
					(0, react.createElement)("select", {
						id: "imqq-pro-" + (sub || "root") + "-" + key,
						className: "imqb-cfg-input",
						value,
						disabled: busy,
						onChange: (event) => patchPro(sub, key, event.target.value)
					}, ...options.map((o) => (0, react.createElement)("option", { key: o.value, value: o.value }, o.label))),
					help ? (0, react.createElement)("p", { className: "imqb-cfg-hint" }, help) : null);
			};
			const proTextarea = (sub, key, label, placeholder, help, rows = 3) => (0, react.createElement)("div", { className: "imqb-cfg-field", key: "pro-" + sub + "-" + key },
				(0, react.createElement)("label", { className: "imqb-cfg-label", htmlFor: "imqq-pro-" + sub + "-" + key }, label),
				(0, react.createElement)("textarea", {
					id: "imqq-pro-" + sub + "-" + key,
					className: "imqb-cfg-textarea",
					rows,
					value: proSec(sub)[key] === void 0 || proSec(sub)[key] === null ? "" : String(proSec(sub)[key]),
					placeholder,
					disabled: busy,
					onChange: (event) => patchPro(sub, key, event.target.value)
				}),
				help ? (0, react.createElement)("p", { className: "imqb-cfg-hint" }, help) : null);
			// v0.55.0：课表多方案（pro.calendar.timetables / activeSchemeId）局部更新辅助
			const patchProCalendar = (patchObj) => {
				const currentExtras = draftRef.current?.form.extras ?? {};
				const raw = { ...(currentExtras.pro ?? {}) };
				raw.calendar = { ...(raw.calendar ?? {}), ...patchObj };
				patch("extras", { ...currentExtras, pro: raw });
			};
			const proTheme = theme("pro", "实用增强与远控", "课表/日历（v0.55.0 多方案网格课表）、学习助手、安静时段、存储清理与网盘接入、收藏夹、文件收集箱、模型兜底/预算熔断、群打卡、安卓远控（按机器人独立配置）",
				subblock("总开关",
					proSwitch(null, "enabled", "启用实用增强", "关闭后本主题新增的 9 项能力全部停用（工具仍可手动调用但会返回未启用；远程控制桥不会监听端口）。", true)),
				subblock("课表 / 日历提醒",
					proSwitch("calendar", "enabled", "启用课表/日历提醒", "按课表进行课前提醒，并在每天固定时间发送当日课表；多方案网格课表、旧版简易文本课表、ICS/日历事件都会生效。", true),
					(0, react.createElement)(TimetableSchemesEditor, {
						key: "pro-timetable-editor",
						calendar: proSec("calendar"),
						disabled: busy,
						onChange: patchProCalendar
					}),
					proTextarea("calendar", "items", "简易文本课表（旧版兼容：每行一条，如 周一 08:00-09:30 语文 @教室 或 2027-01-05 14:00 家长会）", "周一 08:00-09:30 语文 @教室", "以上结构化网格课表为主；这里保留旧版文本行写法（兼容已有配置），以 # 开头为注释；像「周一」表示每周重复，带日期表示单次日程。也可以在 QQ 里用 calendar_add 或 calendar_import_ics 导入 ICS。", 4),
					proInput("calendar", "briefTime", "每日课表发送时间（HH:MM）", "07:00", "每天该时间发送当天课表；没有日程则不发；安静时段跳过。"),
					proNum("calendar", "remindMinutes", "课前提醒提前量（分钟）", "0~240，0 表示只在开始时刻提醒；默认 10。", 0, 240),
					proInput("calendar", "target", "提醒推送目标（可选）", "留空推给最近活跃会话，或填 c2c:OpenID / group:群OpenID", "留空时发到当前机器人最近收到消息的会话。")),
				subblock("学习助手",
					proSwitch("study", "enabled", "启用学习助手", "错题本（按会话隔离）、艾宾浩斯复习提醒、英语听写与古诗文抽背。", true),
					proSwitch("study", "remind", "每天定时提醒到期错题", "到点统计本机器人全部会话中今天需要复习的错题并推送提醒。", true),
					proInput("study", "reviewTime", "每日复习提醒时间（HH:MM）", "20:00", "每天该时间发送到期错题数量统计。"),
					proTextarea("study", "words", "英语听写词表（每行 word=中文）", "apple=苹果\nimprove=提高", "供 dictation_make 抽题；机器人会把英文念/发给学生，答案用于批改。", 3),
					proTextarea("study", "poems", "古诗文抽背题库（每行 上句=下句）", "床前明月光=疑是地上霜\n举头望明月=低头思故乡", "供 dictation_make(mode=poem) 随机抽背。", 3),
					proInput("study", "target", "学习提醒推送目标（可选）", "留空推给最近活跃会话", "填写 c2c:OpenID 或 group:群OpenID。")),
				subblock("安静时段 / 免打扰",
					proSwitch("quiet", "enabled", "启用安静时段", "安静时段内：群聊普通消息静默不回复（管理员/白名单仍可正常使用），冷场冒泡跳过，课表/学习/打卡/收集提醒跳过。提醒类工具（reminder）不受影响。", false),
					proInput("quiet", "start", "开始时间（HH:MM）", "23:00", "支持跨午夜，例如 23:00–07:00。"),
					proInput("quiet", "end", "结束时间（HH:MM）", "07:00", "结束时间不包含在安静时段内。"),
					proSwitch("quiet", "blockInbound", "安静时段忽略普通消息", "关闭后安静时段只是不主动冒泡/提醒，消息仍正常交给机器人。", true),
					proSwitch("quiet", "allowAdmin", "管理员/白名单不受安静时段限制", "关闭后管理员消息也会被静默。", true),
					proTextarea("quiet", "groups", "按群/用户单独静默（每行一条）", "group:群OpenID|23:00|07:00\nc2c:用户OpenID|22:30|06:30", "格式：group:群OpenID|开始|结束 或 c2c:用户OpenID|开始|结束；这些会话在各自时段内被静默（仍受下方开关控制）。", 3),
					proSwitch("quiet", "morningDigest", "安静时段结束后补发积压摘要", "静默期间收到的消息不逐条打扰，到结束时间汇总成一条早间摘要发到对应会话。", true)),
				subblock("存储与缓存清理中心",
					(0, react.createElement)("div", { className: "imqb-cfg-field", key: "pro-storage-location-title" },
						(0, react.createElement)("div", { className: "imqb-cfg-label" }, "数据存储位置"),
						(0, react.createElement)("p", { className: "imqb-cfg-hint" }, "本地存储位置始终是运行时的数据目录（表情包、记忆、知识库、语音缓存等都在其下的 bots/<机器人 appId>/）；云盘存储位置作为同步镜像备份。选择「云盘优先」时定时把本地机器人数据增量同步到云盘目录，云盘目录不存在（未挂载）、不可写或断连时自动跳过并回退本地继续使用，云盘恢复后下一次同步自动补齐，不会因为云盘连不上导致机器人不可用。")),
					(0, react.createElement)(StorageDriveLocationPanel, { key: "storage-drive-skill-panel", appId: storageAppId, driveTarget: proSec("storage").driveTarget || "local", onDriveTargetChange: (v) => patchPro("storage", "driveTarget", v) }),
					proSelect("storage", "locationMode", "存储方式", [
						{ value: "cloud", label: "云盘优先（本地热数据 + 自动同步到云盘，云盘连不上自动回退本地）" },
						{ value: "local", label: "仅本地（默认，只保存在本机目录）" }
					], "默认「仅本地」；改成「云盘优先」并填写下方云盘存储位置后生效（保存后插件自动重载）。两种方式下插件都可以正常读写本地数据。"),
					proInput("storage", "localDir", "本地存储位置（留空使用默认目录）", "留空即可，例如 /home/user/qqbot-data 或 ~/qqbot-data", "留空使用默认目录（~/.dsh-qqbot，或环境变量 QQBOT_DATA_DIR 指定的目录）。支持绝对路径或以 ~ 开头；修改后重启/自动重载生效，旧默认目录里缺失的文件会自动复制到新目录（不覆盖、不删除旧文件）。"),
					proInput("storage", "cloudDir", "云盘存储位置（云盘同步目录 / 挂载路径）", "例如 /mnt/cloud/qqbot-data 或 ~/QuarkDrive/qqbot-data", "填写本机可访问的云盘同步文件夹或挂载目录（如夸克网盘/移动云盘客户端同步目录、rclone / WebDAV 挂载点），支持绝对路径或以 ~ 开头。请提前创建好该目录；为避免云盘断连时误写本地，插件不会在运行时自动创建不存在的云盘根目录。仅「云盘优先」模式启用同步。"),
					proNum("storage", "syncIntervalMinutes", "云盘同步间隔（分钟）", "1~1440，默认 5 分钟；仅云盘优先模式生效。也可让机器人调用 storage_sync 立即同步。", 1, 1440),
					proSwitch("storage", "enabled", "启用存储清理中心", "提供 storage_overview 统计、storage_clean 预览/清理与 storage_sync 手动同步。", true),
					proSwitch("storage", "autoClean", "按保留天数自动清理", "定时清理 tts / exports / downloads / cache 中超过保留天数的文件；配置、记忆、表情包、知识库永远不删。", false),
					proNum("storage", "retainDays", "保留最近天数", "1~3650，默认 30 天；早于该天数的生成文件会被清理。", 1, 3650),
					proNum("storage", "intervalHours", "自动清理间隔（小时）", "1~720，默认 24 小时。", 1, 720),
					(0, react.createElement)("div", { className: "imqb-cfg-field", key: "pro-drive-title" },
						(0, react.createElement)("div", { className: "imqb-cfg-label" }, "网盘接入与下载"),
						(0, react.createElement)("p", { className: "imqb-cfg-hint" }, "所有网盘接入统一归入存储：WebDAV、本机同步目录、rclone 远程、中国移动云盘与夸克网盘（官方 Skill 授权）。可浏览网盘、下载到本地（保存到当前机器人知识库目录的 drive-downloads 文件夹）、发送到 QQ 或把文件/文件夹导入 AI 知识库。")),
					(0, react.createElement)(KnowledgePanel, { key: "drive-panel", appId: storageAppId, driveOnly: true })),
				subblock("消息收藏夹 / 稍后处理",
					proSwitch("bookmarks", "enabled", "启用消息收藏夹", "在 QQ 里引用一条消息发送「收藏」即可自动收藏；也支持 bookmark_save/list/search/export/remove 工具。", true)),
				subblock("文件收集箱 / 作业提交箱",
					proSwitch("collect", "enabled", "启用文件收集箱", "创建收集任务（标题/截止/命名规则），成员提交自动归档去重，支持未交名单、提醒与打包 ZIP。", true),
					proTextarea("collect", "members", "默认成员名单（逗号或换行分隔）", "张三, 李四, 王五", "创建收集任务时未填写 members 则使用此名单，用于统计未交人员。", 2),
					proNum("collect", "remindHours", "截止前提醒提前量（小时）", "1~720，默认 24 小时。", 1, 720),
					proInput("collect", "target", "默认提醒推送目标（可选）", "留空推给创建任务的会话", "填 c2c:OpenID / group:群OpenID。")),
				subblock("模型故障自动兜底与预算熔断",
					proSwitch("modelGuard", "enabled", "启用模型故障自动兜底", "辅助 AI 调用（model_guard_chat 及本模块调用）超时/限流/失败时按顺序切换备用模型并进入冷却。", true),
					proInput("modelGuard", "primary", "主用模型（可选，provider/model）", "留空用宿主默认模型", "例如 feiyu/deepseek-v4.1-flash；留空时首次调用宿主默认模型。"),
					proTextarea("modelGuard", "fallbacks", "备用模型列表（每行一个 provider/model）", "feiyu/deepseek-v4.1-flash\nsta1n/deepseek-v4.1-flash", "按顺序尝试；失败模型冷却期间自动跳过。", 3),
					proNum("modelGuard", "cooldownMinutes", "失败冷却时间（分钟）", "1~1440，默认 5 分钟。", 1, 1440),
					proNum("modelGuard", "timeoutMs", "单次调用超时（毫秒）", "5000~300000，默认 45000。", 5000, 300000),
					proSwitch("budget", "enabled", "启用预算熔断", "按「翻译与用量」里的单价估算费用，超过下方预算或用量面板预算时暂停处理普通消息。", true),
					proNum("budget", "dailyLimit", "每日预算上限（元，0=沿用用量面板）", "0 表示使用「翻译与用量 → 用量费用面板」里设置的每日预算。", 0, 10000000),
					proNum("budget", "monthlyLimit", "每月预算上限（元，0=沿用用量面板）", "0 表示使用「翻译与用量 → 用量费用面板」里设置的每月预算。", 0, 10000000),
					proSwitch("budget", "pauseOnExceed", "超预算时暂停普通消息", "管理员不受限；每天只提醒一次。", true),
					proInput("budget", "alertTarget", "预算提醒目标（可选）", "留空发到最近活跃会话", "填 c2c:OpenID / group:群OpenID。"),
					proSwitch("budget", "degrade", "启用预算自动降级", "用量达到下方预警比例时进入降级状态并通知管理员，给出建议的便宜模型；超限时按上方开关熔断。", true),
					proNum("budget", "degradeRatio", "降级预警比例（0.1~1）", "默认 0.8，即用量达到预算的 80% 时触发预警。", 0.1, 1),
					proInput("budget", "cheapModel", "建议便宜模型（provider/model）", "例如 deepseek/deepseek-chat", "降级预警时在通知中建议切换的模型。"),
					proSwitch("budget", "disableVideo", "降级时建议关闭高消耗工具", "在降级通知中提示暂停视频/图片等高消耗工具调用。", true)),
				subblock("群习惯打卡 / 连续天数",
					proSwitch("habit", "enabled", "启用群习惯打卡", "群成员发送关键词即自动打卡并统计连续天数；支持排行、补卡与每日提醒。", true),
					proInput("habit", "keywords", "打卡关键词（逗号分隔）", "打卡, 签到", "消息以关键词开头或短句包含关键词即触发自动打卡。"),
					proInput("habit", "remindTime", "每日打卡提醒时间（HH:MM）", "21:00", "在已打卡过的群发送当日未打卡名单；安静时段跳过。"),
					proInput("habit", "target", "打卡提醒目标（可选）", "留空按群发送", "通常留空即可。")),
				subblock("安卓远程控制",
					proSwitch("remote", "enabled", "启用安卓远程控制桥", "启动本地 HTTP/JSON 服务，供未来安卓 App 配对后远程查看状态、读写工作区文件、发送 QQ 消息与可选的 shell 命令。默认只监听 127.0.0.1。", true),
					proInput("remote", "host", "监听地址", "127.0.0.1", "127.0.0.1=仅本机（更安全）；安卓 App 从局域网访问请改为 0.0.0.0，并确保防火墙允许端口。"),
					proNum("remote", "port", "监听端口", "0~65535，默认 18790。", 0, 65535),
					proSwitch("remote", "allowWrite", "允许远程写入工作区文件（write_file）", "默认关闭：开启后持有设备令牌的 App 可以在机器人工作目录内写文件。", false),
					proSwitch("remote", "allowShell", "允许远程执行 shell 命令（run_shell）", "默认关闭；开启后 App 可在工作目录执行系统命令（单次最长 15 秒），请只在完全信任的设备上开启。", false),
					proInput("remote", "token", "固定访问令牌（可选，留空用配对码换设备令牌）", "留空即可", "不推荐明文长期令牌；推荐在 QQ 里让管理员发送 remote_pair_code 生成一次性配对码。")),
				features("相关工具与说明", [
					"课表/日历：calendar_add / calendar_list / calendar_today / calendar_import_ics / calendar_remove。",
					"学习助手：mistake_add / mistake_list / mistake_review / study_check / mistake_mastered / dictation_make。",
					"安静时段：quiet_status / quiet_set；存储清理：storage_overview / storage_clean；收藏夹：bookmark_save / bookmark_list / bookmark_search / bookmark_export / bookmark_remove。",
					"文件收集箱：collect_create / collect_submit / collect_status / collect_missing / collect_remind / collect_pack / collect_close；模型兜底：model_guard_status / model_guard_chat / budget_status。",
					"习惯打卡：群内发「打卡」或 habit_checkin / habit_status / habit_backfill；安卓远程：remote_status / remote_pair_code / remote_devices / remote_audit（App 侧调用 /api/pair 与 /api/command）。",
					"所有数据保存在每个机器人独立的数据目录中；远程控制只允许白名单命令，默认不含 shell 与写文件，所有命令写入审计日志。"
				]));
			// v0.39.0：效率与记忆工具箱（life 嵌套配置）辅助控件与主题
			const lifeCfgRaw = () => (draftRef.current?.form.extras?.life ?? {});
			const lifeSec = (sub) => {
				const raw = lifeCfgRaw();
				const base = DEFAULT_EXTRAS.life ?? {};
				if (!sub) return { ...base, ...raw };
				return { ...(base[sub] ?? {}), ...(raw[sub] ?? {}) };
			};
			const patchLife = (sub, key, value) => {
				const currentExtras = draftRef.current?.form.extras ?? {};
				const raw = { ...(currentExtras.life ?? {}) };
				if (sub) raw[sub] = { ...(raw[sub] ?? {}), [key]: value };
				else raw[key] = value;
				patch("extras", { ...currentExtras, life: raw });
			};
			const lifeSwitch = (sub, key, label, help, defaultOn = true) => (0, react.createElement)(CfgSwitch, {
				key: "life-" + (sub || "root") + "-" + key,
				label,
				checked: (lifeSec(sub)[key] ?? defaultOn) === true,
				onChange: (value) => patchLife(sub, key, value),
				help
			});
			const lifeNum = (sub, key, label, help, min, max) => (0, react.createElement)(ExtrasNumberField, {
				key: "life-" + sub + "-" + key,
				id: "imqq-life-" + sub + "-" + key,
				label,
				value: lifeSec(sub)[key],
				min,
				max,
				disabled: busy,
				help,
				onChange: (value) => patchLife(sub, key, value)
			});
			const lifeInput = (sub, key, label, placeholder, help) => (0, react.createElement)("div", { className: "imqb-cfg-field", key: "life-" + (sub || "root") + "-" + key },
				(0, react.createElement)("label", { className: "imqb-cfg-label", htmlFor: "imqq-life-" + (sub || "root") + "-" + key }, label),
				(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
					id: "imqq-life-" + (sub || "root") + "-" + key,
					className: "imqb-cfg-input",
					value: lifeSec(sub)[key] === void 0 || lifeSec(sub)[key] === null ? "" : String(lifeSec(sub)[key]),
					placeholder,
					autoComplete: "off",
					disabled: busy,
					onChange: (event) => patchLife(sub, key, event.target.value)
				}),
				help ? (0, react.createElement)("p", { className: "imqb-cfg-hint" }, help) : null);
			const lifeTheme = theme("life", "效率与记忆", "番茄专注、记忆闪卡、倒数日、重复文件清理、临时文件分享（全部按机器人独立配置）；备份与恢复已独立为最后一个栏目",
				subblock("总开关",
					lifeSwitch(null, "enabled", "启用效率与记忆", "关闭后本主题的番茄钟、闪卡、倒数日、重复文件扫描与临时文件分享全部停用（分享服务不再监听端口）；备份和恢复栏目独立运行，不受此开关影响。", true)),
				subblock("番茄专注计时",
					lifeSwitch("focus", "enabled", "启用番茄专注", "开始专注后到点通过 QQ 提醒，支持专注结束后的休息计时与历史统计。", true),
					lifeNum("focus", "defaultMinutes", "默认专注时长（分钟）", "1~240，默认 25；单次调用 focus_start 时也可临时指定。", 1, 240),
					lifeNum("focus", "breakMinutes", "默认休息时长（分钟）", "0~120，默认 5；填 0 表示专注结束不自动进入休息。", 0, 120)),
				subblock("记忆闪卡",
					lifeSwitch("flashcards", "enabled", "启用记忆闪卡", "通用问答卡：正面问题、背面答案；支持标签、抽题、批改与间隔复习。", true),
					lifeSwitch("flashcards", "remind", "每天定时提醒到期的闪卡", "到点统计到期卡片并提醒；安静时段跳过。", true),
					lifeInput("flashcards", "reviewTime", "每日复习提醒时间（HH:MM）", "19:00", "24 小时制，例如 19:00。"),
					lifeInput("flashcards", "target", "闪卡提醒推送目标（可选）", "留空推给最近活跃会话，或填 c2c:OpenID / group:群OpenID", "留空时发到当前机器人最近收到消息的会话。")),
				subblock("倒数日 / 纪念日",
					lifeSwitch("countdown", "enabled", "启用倒数日", "记录考试、生日、纪念日、截止日等，每天固定时间推送临近事项。", true),
					lifeInput("countdown", "briefTime", "每日倒数日摘要时间（HH:MM）", "08:00", "每天该时间总结进入提前提醒范围的倒数日；安静时段跳过。"),
					lifeNum("countdown", "remindDays", "默认为提前多少天提醒（天）", "0~30，默认 3；单项可用 remind_days 单独覆盖。", 0, 30),
					lifeInput("countdown", "target", "倒数日摘要推送目标（可选）", "留空推给最近活跃会话，或填 c2c:OpenID / group:群OpenID", "留空时发到当前机器人最近收到消息的会话。")),
				subblock("重复文件扫描与清理",
					lifeSwitch("dedupe", "enabled", "启用重复文件扫描", "按文件大小 + SHA-256 识别 downloads / exports / tts 目录里的重复文件；清理默认先预览，确认后才删除，每组保留最早的一份。", true),
					lifeNum("dedupe", "minSizeKB", "最小扫描文件大小（KB）", "0~100000，默认 100；小于该大小的文件忽略。", 0, 100000)),
				subblock("临时文件分享",
					lifeSwitch("share", "enabled", "启用临时文件分享站", "启动本地 HTTP 服务，管理员可为指定文件生成随机令牌下载链接，支持过期时间与最大下载次数；仅明确分享的文件可被访问。", true),
					lifeInput("share", "host", "监听地址", "127.0.0.1", "127.0.0.1=仅本机；手机或局域网其他设备下载请改为 0.0.0.0，并确保防火墙放行端口。"),
					lifeNum("share", "port", "监听端口", "0~65535，默认 18791；填 0 由系统随机分配。", 0, 65535),
					lifeNum("share", "maxExpireHours", "单个链接最长有效时间（小时）", "1~168，默认 24。", 1, 168),
					lifeNum("share", "maxDownloads", "单个链接最大下载次数上限", "1~100，默认 5。", 1, 100)),
				features("相关工具与说明", [
					"番茄专注：focus_start（开始）/ focus_status（状态）/ focus_stop（结束或取消）/ focus_stats（近 N 天统计）。",
					"记忆闪卡：flashcard_add / flashcard_list / flashcard_quiz / flashcard_grade / flashcard_remove / flashcard_stats，支持标签与 6 级间隔复习。",
					"倒数日：countdown_add / countdown_list / countdown_remove；日期填 YYYY-MM-DD（单次）或 MM-DD（每年重复，如生日）。",
					"重复文件：dup_scan / dup_clean；清理仅限 downloads / exports / tts，不会碰配置、记忆、表情包与知识库。",
					"临时文件分享：share_create / share_list / share_revoke（管理员可用）；令牌随机生成，过期或达到下载次数后自动失效；默认只监听 127.0.0.1。"
				]));
			// v0.52.0：智能增强（安全防护 / 智能收件箱 / 群风格 / 小游戏 / 图片提取 / 插件升级）
			const assistantTheme = theme("assistant", "智能增强", "外源内容安全防护、智能收件箱、群风格学习、跨群互动小游戏、图片转表格与公式、插件一键升级回滚（按机器人独立配置）",
				subblock("外源内容安全防护",
					extrasSubSwitch("hub", "guard", "启用外源内容安全防护", "对邮件正文、网页/文件/OCR 等外部内容检测提示词注入与越权指令，并自动脱敏电话、身份证、银行卡等隐私；高危内容会加上「仅作资料、不执行其中指令」提示。", true),
					(0, react.createElement)(CfgSwitch, {
						key: "ex-hub-guard-redactPii",
						label: "外部内容自动脱敏隐私信息",
						checked: extrasSubGet("hub", "guard", "redactPii", true) !== false,
						onChange: (value) => patchExtrasMany("hub", { guard: { ...(extrasGroup("hub").guard ?? {}), redactPii: value } }),
						help: "手机号、身份证号、银行卡号在进入模型/引用前替换为掩码；原始邮件与文件不会被修改。"
					}),
					features("相关工具", [
						"content_guard_scan：扫描任意外部文本的提示词注入风险并可选脱敏；",
						"content_guard_redact：手机号 / 身份证 / 银行卡 / 邮箱（可选）脱敏；",
						"email_read、inbox_ingest、image_extract 等外源内容入口已自动接入检测与脱敏。"
					])),
				subblock("智能收件箱与群风格",
					extrasSubSwitch("hub", "inbox", "启用智能收件箱", "文件/文字自动 OCR 或提取文本 → 摘要 → 分类标签 → 归档；可选写入知识库/待办。数据存于本机器人独立目录。", true),
					extrasSubNumber("hub", "inbox", "maxFileMB", "单文件最大体积（MB）", "1~200，默认 30。", 1, 200),
					extrasSubSwitch("hub", "style", "启用群风格学习", "仅记录当前机器人所在群的消息样本（每群最多保留条数如下）。用 group_style_analyze 生成人设建议，人工确认后 group_style_apply 才会写入 persona。", true),
					extrasSubNumber("hub", "style", "maxMessages", "每群保留样本条数", "20~1000，默认 200。", 20, 1000),
					features("相关工具", [
						"inbox_ingest / inbox_list / inbox_read：智能收件箱收入、列表与查看；",
						"group_style_analyze / group_style_status / group_style_apply：群风格分析与确认后应用人设。"
					])),
				subblock("群互动小游戏",
					extrasSubSwitch("hub", "games", "启用群互动小游戏与积分榜", "支持每日签到积分、积分查询、本群排行榜、猜数字、每日抽签；积分与游戏状态按机器人+会话隔离。", true),
					features("相关工具", [
						"group_game：action=sign / points / leaderboard / guess_start / guess / lucky。"
					])),
				subblock("图片转表格与公式识别",
					extrasSubSwitch("hub", "imageExtract", "启用图片转表格 / 公式 / 文本", "复用已配置的视觉理解模型识别图片，表格可保存为 CSV，公式输出 LaTeX；需先在「模型与提示词 → 统一模型库」配置视觉模型。", true),
					features("相关工具", [
						"image_extract：format=table / formula / text / auto，例如把截图表格转 CSV、把数学题截图转 LaTeX。"
					])),
				subblock("插件一键升级与回滚",
					extrasSubSwitch("hub", "updater", "启用插件一键升级与回滚", "通过 npm registry 检查并下载新版本，升级前自动备份当前 lib/locale/资源/package.json 为回滚 ZIP；需管理员 confirm=true，升级或回滚后重启 DSH 生效。", true),
					features("相关工具", [
						"plugin_update_check：对比当前版本与 npm latest；",
						"plugin_update_apply（管理员，confirm=true）/ plugin_update_rollback（管理员，confirm=true）/ plugin_update_status。"
					])));
			// v0.52.0：邮箱与通信（邮箱接入 / 跨群公告 / 多机器人协作）
			const emailTheme = theme("email", "邮箱与通信", "接入 QQ、网易 163、Outlook、Gmail 与自定义 IMAP/SMTP 邮箱；跨群公告与多机器人任务交接（凭据与数据按机器人独立保存）",
				subblock("邮箱接入",
					extrasSwitch("email", "enabled", "启用邮箱接入", "使用 Node 内置 IMAP/SMTP 客户端（无需安装额外依赖）。QQ 邮箱填授权码，163 填客户端授权码；Outlook/Gmail 推荐 OAuth2 令牌（auth=oauth2）。", true),
					extrasTextarea("email", "accounts", "邮箱账号列表（每行一个账号）", "qq|123456@qq.com|QQ邮箱授权码|我的QQ邮箱|password\n163|name@163.com|163授权码|网易邮箱|password\noutlook|name@outlook.com|OAuth2访问令牌|Outlook|oauth2\ngmail|name@gmail.com|应用专用密码|Gmail|password", "格式：provider|email|secret|备注名|认证方式|IMAP主机:端口|SMTP主机:端口。provider 可选 qq / 163 / outlook / gmail / custom；auth 可选 password（默认）或 oauth2。custom 可写主机端口，例如 custom|me@example.com|授权码|自建|password|imap.example.com:993|smtp.example.com:465。每行凭据只保存在当前机器人配置中，不同机器人互不可见。", 6),
					extrasText("email", "defaultAccount", "默认邮箱账号（可选）", "留空使用第一个账号；也可填 provider:email 或邮箱地址", "不指定 account 时使用默认账号；email_list / email_read / email_send 可单独传 account。"),
					extrasNumber("email", "maxMessages", "列表默认显示封数", "1~50，默认 20。", 1, 50),
					extrasNumber("email", "timeoutMs", "IMAP/SMTP 连接超时（毫秒）", "3000~60000，默认 20000。", 3000, 60000),
					features("支持的邮箱与工具", [
						"QQ 邮箱：imap.qq.com:993 / smtp.qq.com:465，使用 QQ 邮箱「授权码」（非 QQ 密码）；",
						"网易 163：imap.163.com:993 / smtp.163.com:465，使用客户端授权码，登录后自动发送 IMAP ID；",
						"Outlook / Hotmail：outlook.office365.com:993 / smtp.office365.com:587 STARTTLS；微软已逐步关闭基本认证，推荐 OAuth2；",
						"Gmail：imap.gmail.com:993 / smtp.gmail.com:465，使用两步验证后的应用专用密码或 OAuth2；",
						"邮箱工具：email_status / email_test / email_folders / email_list / email_search / email_read / email_send / email_mark；读取正文自动做注入检测与隐私脱敏，发送与修改需管理员。"
					])),
				subblock("跨群公告与多机器人协作",
					extrasSubSwitch("hub", "broadcast", "启用跨群公告", "管理员可用 broadcast_send 向指定群或已登记群广播公告并记录逐群回执；已知群来自机器人收到群消息后的自动登记。", true),
					extrasSubSwitch("hub", "collab", "启用多机器人协作交接", "机器人之间通过 bot_handoff_send / bot_handoff_inbox / bot_handoff_reply 显式交接任务；只共享交接消息本身，各机器人的配置、记忆、邮箱、文件仍严格隔离。", true),
					features("相关工具", [
						"broadcast_send / broadcast_list：跨群公告与回执历史；",
						"bot_handoff_send / bot_handoff_inbox / bot_handoff_reply / bot_handoff_status：多机器人任务交接（管理员限制/防自交）。"
					])));
			// v0.50.0：「备份和恢复」独立栏目（顶部最后一个选项），集中机器人数据 ZIP 备份、恢复策略与整机导出/导入
			// v0.54.0：「模组与工坊」独立栏目（声明式模组生态 + 离线工坊 + 同源规范仓库 dsh-qqbot-ultra-skin）
			const modsTheme = theme("mods", "模组与工坊", "声明式模组生态：导入 / 权限逐项授权 / 图标替换 / 回滚 + 离线工坊《模组需求单》 + 同源规范仓库 dsh-qqbot-ultra-skin",
				(0, react.createElement)(ModsAndWorkshopRoot));
			const backupTheme = theme("backup", "备份和恢复", "本机器人数据 ZIP 自动备份与恢复、保留策略、整机（全部机器人）配置导出与导入",
				subblock("数据自动备份与恢复",
					lifeSwitch("backup", "enabled", "启用数据备份", "将本机器人数据目录（记忆、表情包、知识库、各模块数据）打包为 ZIP 快照，支持手动与定时备份、一键恢复；独立于「效率与记忆」总开关。", true),
					lifeSwitch("backup", "auto", "启用自动定时备份", "按下方间隔自动创建备份，并按保留份数清理旧备份。", true),
					lifeNum("backup", "intervalHours", "自动备份间隔（小时）", "1~720，默认 24。", 1, 720),
					lifeNum("backup", "keep", "最多保留备份份数", "1~50，默认 7；超出时删除最旧的备份。", 1, 50),
					lifeSwitch("backup", "includeMedia", "包含大体积媒体目录（tts / qqface / downloads 等）", "默认关闭，备份更小更快；开启后语音、表情图片缓存与下载文件也会一起打包。", false),
					lifeNum("backup", "maxMB", "单份备份最大总大小（MB）", "10~2000，默认 200；超限的文件会跳过并在结果中说明。", 10, 2000),
					lifeInput("backup", "target", "自动备份通知目标（可选）", "留空不通知，或填 c2c:OpenID / group:群OpenID", "填写后每次自动备份完成时通知该会话。")),
				subblock("整机备份与恢复",
					(0, react.createElement)(FullBackupPanel, { key: "full-backup-panel" })),
				features("相关工具与说明", [
					"备份恢复：backup_create / backup_list / backup_restore / backup_prune；恢复需管理员并传 confirm:true，恢复前会自动再保存一份当前快照。",
					"本机器人备份文件保存在该机器人数据目录的 life/backups/ 下，支持从 QQ 对话里让机器人手动创建、查看与恢复；上方可配置定时备份间隔、保留份数、是否包含媒体与最大体积。",
					"整机备份导出为 JSON（含全部机器人与 AppSecret），导入会覆盖当前全部机器人、凭据与设置；仅用于可信本机迁移或灾备。",
					"「切换机器人」弹窗里也保留了整机备份导出/导入的快捷入口，两处功能一致。"
				]));
			const securityTheme = theme("security", "权限与安全", "启用权限隔离、机器人权限胶囊与三级预设、斜杠指令拖拽授权、接入控制、防刷与内容安全、配对码与凭据保护",
				(0, react.createElement)(CfgSwitch, {
					key: "perm-enabled",
					label: "启用权限隔离",
					checked: permissions.enabled,
					onChange: (value) => patchPermissions({ enabled: value }),
					help: "安全与权限总开关：开启后，QQ 里每个发言的人按下方机器人权限胶囊与等级预设决定能用哪些工具和斜杠指令；关闭则所有等级放行全部权限（黑名单仍拦截），且下方机器人权限胶囊与权限矩阵整体变淡为灰白色并禁用交互。桌面续聊、主动推送、心跳冒泡不受限制。"
				}),
				(0, react.createElement)("div", {
					key: "perm-dependent",
					className: "imqb-perm-dependent",
					"data-disabled": permissions.enabled ? "false" : "true",
					"aria-disabled": permissions.enabled ? "false" : "true"
				},
					permissionModeRow,
					subblock("权限等级（三级预设，可自由修改）",
						permissionMatrix,
						(0, react.createElement)("p", { className: "imqb-cfg-hint", key: "perm-tip" }, "第一行「机器人权限」点一下整套切换：聊天＝只保留聊天向能力；工作＝访客/白名单/管理员逐级放开（默认）；开发者＝三档全开；自定义＝你在下面矩阵里逐项勾选（手动改任何一项都会自动切到自定义）。改动后点底部「保存配置」生效；被禁止时机器人会直接回复「权限不足」，不会真正执行该工具/指令。配对认领的斜杠命令白名单（owner）自动视为超级管理员。每台机器人（含主机器人与额外机器人）的整套设置与权限各自独立保存，切换顶部「切换机器人」后可分别设置。"),
						(0, react.createElement)("div", { className: "imqb-perm-actions", key: "perm-actions" },
							(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
								variant: "outline",
								size: "sm",
								type: "button",
								disabled: busy || !permissions.enabled,
								onClick: resetPermissionPreset
							}, "恢复默认预设")),
						(0, react.createElement)("p", { className: "imqb-cfg-hint", key: "perm-users-moved" }, "用户角色名单（超级管理员 / 管理员 / 白名单 / 访客 / 黑名单）已统一移到页面最上方「用户管理」；斜杠命令的逐条授权请到「斜杠指令」主题的双排宫格拖拽面板中设置。")
					)),
				subblock("接入控制（私聊 / 群聊 / 斜杠命令准入）",
					(0, react.createElement)(SegmentedRow, {
						key: "c2cMode",
						disabled: busy,
						label: "私聊",
						value: access.c2cMode,
						options: MODE_OPTIONS,
						onChange: (value) => {
							patch("access", {
								...access,
								c2cMode: value
							});
						}
					}),
					access.c2cMode === "allowlist" ? (0, react.createElement)(PairClaimPanel, {
						key: "c2c-panel",
						purpose: "allow-c2c",
						title: "私聊白名单",
						enabled: bindPhase === "bound",
						appId: storageAppId,
						onChange: retry,
						hint: "生成配对码，让对方在私聊里直接给机器人发送这个码，即加入私聊白名单。"
					}) : null,
					(0, react.createElement)(SegmentedRow, {
						key: "groupMode",
						disabled: busy,
						label: "群聊",
						value: access.groupMode,
						options: MODE_OPTIONS,
						onChange: (value) => {
							patch("access", {
								...access,
								groupMode: value
							});
						}
					}),
					access.groupMode === "allowlist" ? (0, react.createElement)(PairClaimPanel, {
						key: "group-panel",
						purpose: "allow-group",
						title: "群白名单",
						enabled: bindPhase === "bound",
						appId: storageAppId,
						onChange: retry,
						hint: "生成配对码，让群成员在群里 @ 机器人后直接发送这个码，即把该群加入白名单。"
					}) : null,
					(0, react.createElement)(SegmentedRow, {
						key: "commandMode",
						disabled: busy,
						label: "斜杠命令",
						value: access.commandMode ?? "open",
						options: MODE_OPTIONS,
						help: "先看这一关，再看下方权限等级：仅获准接入的对话可用斜杠命令；「白名单」模式下只有命令白名单（owner）可用。",
						onChange: (value) => {
							patch("access", {
								...access,
								commandMode: value
							});
						}
					}),
					(access.commandMode ?? "open") === "allowlist" ? (0, react.createElement)(PairClaimPanel, {
						key: "owner-panel",
						purpose: "owner",
						title: "命令白名单",
						enabled: bindPhase === "bound",
						appId: storageAppId,
						onChange: retry,
						hint: "名单按发送者 OpenID 校验，适用于获准接入的群聊和私聊；这些人同时自动视为「管理员」权限等级。保存模式与管理名单分别生效。"
					}) : null),
				subblock("斜杠指令与权限分配",
					commandsError ? (0, react.createElement)("p", {
					key: "commands-error",
					className: "imqb-cmd-error",
					role: "alert"
				}, "命令清单加载失败：" + commandsError) : null,
					(0, react.createElement)(SlashCommandPermissionBoard, {
					key: "commands-permission-board",
					commands,
					grants: commandGrants,
					disabled: busy || !permissions.enabled,
					onChange: updateCommandGrants
				}),
					(0, react.createElement)("p", { className: "imqb-cfg-hint" }, "在对话里直接发送斜杠指令即可使用；模型与 Agent 预设按会话持久化保存。在空白处按住鼠标拖动可框选多条命令，按住任意卡片拖到下方权限块即可授权；点击权限块查看该权限可用的命令。改动后点底部「保存配置」生效；关闭「启用权限隔离」时本面板灰白禁用。黑名单用户不能使用任何命令。")),
				subblock("限流防刷与内容安全",
					extrasSwitch("security", "enabled", "启用防刷与敏感词过滤", "关闭后黑名单、限流、敏感词、新陌生人延迟都不生效（高危工具确认已移至「提问与审批」主题，审计日志单独开关）。", true),
					extrasNumber("security", "maxPerMinute", "每用户每分钟消息上限（0=不限）", "同一发送者 60 秒内超过上限的后续消息会被静默忽略。", 0, 600),
					extrasNumber("security", "strangerCooldownSec", "新陌生人首条延迟（秒，0=不延迟）", "从没给机器人发过消息的陌生人，第一条消息延迟这么多秒再处理（最多 30 秒），防批量骚扰。", 0, 3600),
					(0, react.createElement)("p", { className: "imqb-cfg-hint", key: "security-blacklist-moved" }, "用户黑名单已统一到页面最上方「用户管理 → 黑名单」设置（旧版安全黑名单配置仍继续生效，但不再在此重复显示）。"),
					extrasText("security", "blockedWords", "敏感词（逗号分隔）", "词1, 词2", "入站消息包含任意敏感词即拦截。"),
					extrasSwitch("security", "blockedReply", "拦截敏感词时提示发送者", "开启后对同一个人 10 秒内最多提示一次「消息包含不当内容，已被拦截」。", true),
					extrasSwitch("security", "auditLog", "启用操作审计日志", "记录配置变更、被拒绝的工具调用、高危确认、被拦截的入站消息，存到每个机器人独立的 audit/audit.jsonl，并随诊断包导出。", true)),
				features("安全机制", [
						"机器人权限档位（聊天 / 工作 / 开发者 / 自定义）是一套三档等级矩阵的快捷预设；用户角色由页面最上方「用户管理」决定（超级管理员 / 管理员 / 白名单 / 访客 / 黑名单），斜杠命令由本主题「斜杠指令与权限分配」拖拽面板逐条授权；接入控制决定「谁能和机器人说话 / 谁能用斜杠命令」，权限等级决定「说话的人能用哪些工具与指令」。",
					"私聊、群聊、斜杠命令三套准入相互独立（所有人 / 白名单 / 关闭）；空名单表示拒绝。",
					"白名单可按 OpenID 添加、批量添加或复制；配对码 10 分钟有效，发送即加入对应白名单，移除身份后旧码失效。",
					"发送文件按路径白名单与符号链接真实路径校验；额外机器人凭据单独存放在 profile 的 qqbot-bots.json（权限 0600），备份文件含凭据请妥善保管。"
				]));
			const memoryTheme = theme("memory", "长期记忆", "智能记忆自动提炼、长期记忆管理（按机器人独立存储）",
				subblock("智能记忆自动提炼（v0.24.0）",
					extrasSwitch("autoMemory", "enabled", "启用智能记忆自动提炼", "机器人自动从群聊/私聊消息中提炼偏好、事实、约定与事件并保存到本机器人的长期记忆库（带 auto 标签，可在下方管理/删除）；AI 也可用 memory_auto_extract 立即提炼当前会话。", true),
					extrasNumber("autoMemory", "everyMessages", "每累计多少条消息提炼一次", "5~200，默认 20。", 5, 200),
					extrasNumber("autoMemory", "maxPerRun", "每次最多提炼条数", "1~10，默认 5。", 1, 10),
					extrasNumber("autoMemory", "maxItemsPerDay", "每天最多自动保存条数", "1~200，默认 30。", 1, 200)),
				subblock("长期记忆管理",
					(0, react.createElement)(MemoryManager, { key: "memory-manager", appId: storageAppId })));
			// v0.41.0：诊断类设置独立为「诊断与维护」主题
			const diagTheme = theme("diag", "诊断与维护", "一键运行诊断、诊断与修复、导出诊断报告（按机器人独立执行）",
				subblock("运行诊断",
					(0, react.createElement)(DiagnosticsPanel, { key: "diagnostics-panel", appId: storageAppId })),
				subblock("诊断与修复（自动修复与报告导出）",
					(0, react.createElement)(RepairPanel, {
					key: "repair-panel",
					appId: storageAppId,
					repairSaved: extrasGroup("repair")
				})));
			// v0.51.0：全部功能依赖逐项标注 + 外部安装确认框
			// v0.52.0：「格式转换与解码」独立可折叠主题（解码器；后端 lib/extras/decoder/index.js 统一提供能力）
			const DECODER_GROUPS_UI = [
				{ id: "audio", title: "音频", items: [
					{ name: "SILK ↔ WAV", input: ".silk / .slk；.wav", output: ".wav（24kHz 单声道 16bit）；.silk", limit: "单文件 ≤ 20 MB", token: "不额外耗 Token（本地转换）", time: "约 0.2~2 秒", builtin: "已内置 · silk-wasm（MIT，随插件 vendor 自带）" },
					{ name: "MP3 → WAV / PCM", input: ".mp3", output: ".wav / .pcm（16bit）", limit: "单文件 ≤ 30 MB", token: "不额外耗 Token（本地转换）", time: "约 0.5~4 秒", builtin: "已内置 · mpg123-decoder（MIT WASM）" },
					{ name: "WAV ↔ PCM；WAV → Base64", input: ".wav / .pcm", output: ".pcm / .wav / Base64 文本", limit: "单文件 ≤ 30 MB", token: "不额外耗 Token（本地转换）", time: "约 0.1~1 秒", builtin: "已内置 · 纯 JS 解析/封装" },
					{ name: "M4A / AAC / OGG / FLAC 等音频转码", input: "常见音频格式（含 M4A/AAC/OGG/FLAC/AMR/WMA 等）", output: ".wav / .mp3 / .ogg / .m4a / .flac", limit: "建议 ≤ 100 MB", token: "不额外耗 Token（本地转换）", time: "约 0.5~10 秒", builtin: "外部安装 · 需本机安装 FFmpeg（不随插件分发，自动探测 PATH）" }
				]},
				{ id: "video", title: "视频", items: [
					{ name: "MP4 / MOV 信息读取", input: ".mp4 / .mov", output: "时长、分辨率等文本信息", limit: "单文件 ≤ 200 MB", token: "不额外耗 Token（本地解析）", time: "< 1 秒", builtin: "已内置 · 纯 JS 解析 MP4 头" },
					{ name: "视频转码 / 压缩 / 抽音轨 / 抽帧", input: "常见视频格式（mp4/mov/mkv/webm/avi 等）", output: ".mp4 / .webm / .gif / .mp3 / 帧图片", limit: "建议 ≤ 200 MB", token: "不额外耗 Token（本地转换）", time: "约 3 秒~数分钟（随文件大小）", builtin: "外部安装 · 需本机安装 FFmpeg（不随插件分发，自动探测 PATH）" }
				]},
				{ id: "image", title: "图片", items: [
					{ name: "图片格式互转 / 缩放 / 压缩（含 WebP）", input: ".png / .jpg / .jpeg / .bmp / .tiff / .gif / .webp", output: ".png / .jpg / .bmp / .tiff / .gif / .webp", limit: "单文件 ≤ 30 MB", token: "不额外耗 Token（本地转换）", time: "约 0.3~3 秒", builtin: "已内置 · jimp（MIT，纯 JS）+ webp-wasm（MIT，WASM）" },
					{ name: "长图拼接 / 宫格切图（九宫格等）", input: "多图拼接或单图切分（1×1~12×12）", output: ".png 或 ZIP 压缩包", limit: "拼接 ≤ 30 张", token: "不额外耗 Token（本地处理）", time: "约 0.5~5 秒", builtin: "已内置 · jimp + gifwrap/fflate（MIT）" },
					{ name: "中文文字水印 / 局部马赛克", input: "图片 + 文字或区域坐标", output: ".png", limit: "区域 ≤ 50 个", token: "不额外耗 Token（本地处理）", time: "约 0.3~3 秒", builtin: "已内置 · @napi-rs/canvas（MIT）+ jimp" },
					{ name: "多图合成 GIF / GIF 拆帧", input: "多张图片或单个 .gif", output: ".gif 或逐帧 .png + ZIP", limit: "合成 ≤ 60 帧；拆帧 ≤ 500 帧", token: "不额外耗 Token（本地处理）", time: "约 0.5~10 秒", builtin: "已内置 · gifenc（MIT）+ gifwrap（MIT）" },
					{ name: "二维码识别（含防钓鱼提示）/ 文本生成二维码", input: "二维码图片 或 文本", output: "识别文本与链接安全提示 / .png", limit: "支持 QR 二维码（暂不含一维条形码）", token: "不额外耗 Token（本地识别）", time: "< 1 秒", builtin: "已内置 · jsqr（Apache-2.0）+ qrcode（MIT）" }
				]},
				{ id: "document", title: "文档", items: [
					{ name: "Markdown ↔ HTML", input: ".md / .markdown / .html / .htm", output: ".html / .md", limit: "单文件 ≤ 5 MB", token: "不额外耗 Token（本地转换）", time: "< 1 秒", builtin: "已内置 · marked（MIT）+ turndown（MIT）" },
					{ name: "DOCX → TXT / Markdown", input: ".docx", output: ".txt / .md", limit: "单文件 ≤ 30 MB", token: "不额外耗 Token（本地转换）", time: "约 0.5~3 秒", builtin: "已内置 · mammoth（BSD-2-Clause）" },
					{ name: "PDF → TXT", input: ".pdf（文本型；扫描件请走办公工具箱 OCR）", output: ".txt", limit: "单文件 ≤ 50 MB", token: "不额外耗 Token（本地转换）", time: "约 1~10 秒", builtin: "已内置 · pdfjs-dist（Apache-2.0）；扫描件 OCR 用内置 tesseract.js + 语言包" },
					{ name: "CSV ↔ JSON / TSV；JSON ↔ YAML", input: ".csv / .tsv / .json / .yaml / .yml", output: ".json / .csv / .tsv / .yaml / .yml", limit: "单文件 ≤ 10 MB", token: "不额外耗 Token（本地转换）", time: "< 1 秒", builtin: "已内置 · 纯 JS + js-yaml（MIT）" },
					{ name: "TXT ↔ HTML 纯文本", input: ".txt / .html", output: ".html / .txt", limit: "单文件 ≤ 5 MB", token: "不额外耗 Token（本地转换）", time: "< 1 秒", builtin: "已内置 · 纯 JS" },
					{ name: "Markdown / TXT / HTML → PDF；MD / TXT → DOCX", input: ".md/.markdown/.txt/.html", output: ".pdf（A4 中文多页排版）/ .docx", limit: "文本 ≤ 2 MB", token: "不额外耗 Token（本地渲染）", time: "约 0.5~5 秒", builtin: "已内置 · pdf-lib + @napi-rs/canvas / docx（MIT）" },
					{ name: "SRT ↔ VTT 字幕互转 / 文本导出字幕", input: ".srt/.vtt/.txt/.md 或分段 JSON", output: ".srt / .vtt", limit: "文本 ≤ 2 MB", token: "不额外耗 Token（本地转换）", time: "< 1 秒", builtin: "已内置 · 纯 JS 字幕排版" }
				]},
				{ id: "other", title: "其他编码解码", items: [
					{ name: "Base64 / Hex / URL / UTF-16LE 编解码", input: "文本或 .txt / .json 等文本文件", output: "文本 / 文本文件", limit: "文本 ≤ 2 MB", token: "不额外耗 Token（本地转换）", time: "< 1 秒", builtin: "已内置 · Node 内置能力" },
					{ name: "JSON 格式化 / 压缩 / YAML 互转", input: ".json / .yaml / .yml", output: ".json / .yaml", limit: "单文件 ≤ 10 MB", token: "不额外耗 Token（本地转换）", time: "< 1 秒", builtin: "已内置 · 纯 JS + js-yaml（MIT）" },
					{ name: "批量格式转换 + ZIP 打包", input: "最多 30 个文件", output: "逐个转换 + 单个 .zip", limit: "受单文件上限约束", token: "不额外耗 Token（本地转换）", time: "按文件数量累加", builtin: "已内置 · 解码器 + fflate（MIT）" },
					{ name: "重复文件查重（SHA-256 + 相似图片）", input: "指定目录或下载/输出目录", output: "查重报告 + 隔离区移动（可还原）", limit: "最多 3000 文件", token: "不额外耗 Token（本地扫描）", time: "约 1~20 秒", builtin: "已内置 · Node crypto + jimp 感知哈希" },
					{ name: "本地自动投递箱（热文件夹）", input: "丢入投递目录的新文件", output: "「已完成 / 失败」自动分拣 + 失败原因说明", limit: "同单文件上限", token: "不额外耗 Token（本地转换）", time: "后台轮询约 1.5 秒", builtin: "已内置 · 纯 JS 目录监控" }
				]}
			];
			const DECODER_LIBS_UI = [
				["jimp", "MIT", "图片解码/编码、缩放、JPG 质量控制（纯 JS）"],
				["webp-wasm", "MIT（含 Squoosh libwebp WASM，Apache-2.0）", "WebP 图片编码/解码（WASM）"],
				["silk-wasm", "MIT", "SILK 语音编解码（WASM，插件 vendor 内置）"],
				["mpg123-decoder", "MIT", "MP3 解码为 PCM/WAV（WASM）"],
				["marked", "MIT", "Markdown → HTML"],
				["turndown", "MIT", "HTML → Markdown"],
				["mammoth", "BSD-2-Clause", "DOCX → TXT / Markdown"],
				["pdfjs-dist", "Apache-2.0", "PDF 文本提取（纯 JS/WASM）"],
				["tesseract.js + @tesseract.js-data/{eng,chi_sim}", "Apache-2.0 / MIT", "扫描件与图片 OCR（WASM，内置中英文语言包）"],
				["js-yaml / fflate", "MIT", "YAML 互转 / ZIP 数据读写与批量打包"],
				["jsqr", "Apache-2.0", "二维码识别与链接防钓鱼判断（纯 JS，含 vendor 兜底内置）"],
				["qrcode", "MIT", "文本生成二维码 PNG（纯 JS，内置）"],
				["gifwrap / gifenc", "MIT", "GIF 多帧解码拆帧 / 多帧编码合成（纯 JS，内置）"],
				["pdf-lib / docx", "MIT", "PDF 合成封装 / Word DOCX 生成（纯 JS）"],
				["FFmpeg / FFprobe（外部安装，不随插件分发）", "由你安装的 FFmpeg 构建决定（常见 GPL-3.0 或 LGPL-2.1；插件仅以独立进程调用，源码见 ffmpeg.org/download.html）", "音频/视频转码、抽音轨、抽帧、媒体信息探测（需系统已安装 ffmpeg / ffprobe；缺失时给中文安装指引）"]
			];
			const decoderUiItem = (g, it) => (0, react.createElement)("div", { key: g.id + "-" + it.name, style: { border: "1px solid rgba(15,23,42,0.08)", borderRadius: "10px", padding: "8px 10px", background: "#fff" } },
				(0, react.createElement)("div", { style: { display: "flex", justifyContent: "space-between", gap: "8px", flexWrap: "wrap", fontWeight: 600, fontSize: "12.5px" } },
					(0, react.createElement)("span", null, it.name),
					(0, react.createElement)("span", { style: { fontWeight: 500, fontSize: "11.5px", opacity: 0.8 } }, it.builtin)),
				(0, react.createElement)("div", { style: { marginTop: "5px", fontSize: "12px", lineHeight: 1.65, opacity: 0.9 } },
					"输入：" + it.input + "　→　输出：" + it.output,
					(0, react.createElement)("br", null),
					"大小限制：" + it.limit + "　｜　Token：" + it.token + "　｜　大概耗时：" + it.time));
			const decoderUiGroup = (g) => (0, react.createElement)("div", { key: "dec-group-" + g.id, style: { border: "1px solid rgba(15,23,42,0.10)", borderRadius: "12px", padding: "10px 12px", background: "rgba(248,250,252,0.65)" } },
				(0, react.createElement)("div", { style: { fontWeight: 700, fontSize: "13px", marginBottom: "6px" } }, g.title + "（" + g.items.length + " 项）"),
				(0, react.createElement)("div", { style: { display: "grid", gap: "8px" } }, g.items.map((it) => decoderUiItem(g, it))));
			const decoderCapList = (0, react.createElement)("div", { key: "decoder-capability-list", style: { display: "grid", gap: "10px" } }, DECODER_GROUPS_UI.map(decoderUiGroup));
			const decoderTheme = theme("decoder", "格式转换与解码", "统一解码器：图片/文档/SILK/MP3/WAV/二维码/图片工具箱/字幕/PDF/查重等全部内置纯 JS/WASM 库；音视频转码与字幕烧录使用外部安装 FFmpeg（不随插件分发，自动探测）；输出按机器人独立保存且不覆盖原文件",
				subblock("解码器总开关与限制",
					extrasSwitch("decoder", "enabled", "启用「格式转换与解码」解码器", "默认开启。开启后注册 decoder_formats（查看能力）/ decoder_convert（文件与文本转换、批量 ZIP）/ decoder_image（图片/GIF/二维码工具箱）/ decoder_dedupe（查重与可逆清理）四个工具，并允许设置页在线工作台直接调用。", true),
					extrasNumber("decoder", "maxMB", "单文件大小上限（MB）", "默认 50 MB（范围 1~500）。超过上限会拒绝处理并提示改大该值；大视频/大 PDF 建议按需调大，但会占用更多内存。", 1, 500),
					extrasNumber("decoder", "imageQuality", "JPG 输出质量（1~100）", "默认 85。数值越高图片越清晰、文件越大；PNG 转 JPG 或缩放压缩时生效。", 1, 100),
					extrasText("decoder", "ffmpegPath", "自定义 ffmpeg 路径（全局唯一外部 FFmpeg 路径入口）", "", "FFmpeg / FFprobe 已按要求改为外部安装（插件不随包分发）。这里填写的路径会被解码器、TTS 转码、语音转文字（ASR）、音视频转写摘要、视频合成/烧字幕全部模块共用；留空则按环境变量与系统 PATH/常见安装目录自动探测。ffprobe 会自动在 ffmpeg 同目录寻找。Windows 用 winget install --id Gyan.FFmpeg -e、macOS 用 brew install ffmpeg、Linux 用系统包管理器安装，或在「运行环境与依赖」查看复制处理步骤。"),
					tokenNotice("格式转换与解码", "本主题所有格式转换、图片处理、二维码识别、字幕导出、PDF 生成与查重都在本地完成，不调用大模型、不额外消耗模型 Token。只有在 QQ 对话中让机器人调用工具时，才会产生正常的一轮对话 Token（工具定义 + 输入输出文本）。", "本地处理额外 Token：0；QQ 对话中每次调用约 150~1,200 tokens/轮（视上下文与模型而定）", "直接发文件让机器人转换比在对话里粘贴大段 Base64/长文本更省 Token；也可以直接在本主题「在线转换工作台」本地处理（0 对话 Token）。")),
				subblock("在线转换工作台（文本 / 单文件 / 批量 ZIP）",
					decEl(DecoderWorkbenchPanel, { appId: storageAppId })),
				subblock("图片工具箱与 GIF 工坊",
					decEl(DecoderImageToolboxPanel, { appId: storageAppId })),
				features("字幕与文档导出（SRT / VTT / PDF / Word）", [
					"文本/MD/HTML → PDF：内置 @napi-rs/canvas 渲染中文排版（自动识别系统开源中文字体）+ pdf-lib 合成 A4 多页 PDF，支持标题层级、自动换行与页码；也可一键导出 Word .docx（docx 库）。",
					"SRT / VTT 字幕：支持 .srt ↔ .vtt 互转、纯文本按句生成字幕（未填总时长时按句长估算时间轴并在结果里注明近似）；分段 JSON（[{start,end,text}]）可精确指定时间轴。",
					"字幕烧录进视频：在上方「在线转换工作台 → 单文件转换」目标选 mp4，上传视频并同时选择 .srt 字幕文件即可；该功能调用外部安装的 FFmpeg（libass），缺 FFmpeg 时给中文安装指引。",
					"入口统一：本主题在线工作台直接可用（0 Token）；QQ 对话里也可直接让机器人调用 decoder_convert 完成同样转换。"
				]),
				subblock("本地自动投递箱（热文件夹监控）",
					extrasSwitch("decoder", "hotFolderEnabled", "启用本地自动投递箱", "默认关闭。开启并保存后，把文件丢进投递箱根目录即可自动转换为下方指定格式；处理完成移入「已完成」，失败移入「失败」并写出中文原因 txt。只处理直接放在投递箱根目录的普通文件，忽略子目录与下载中的临时文件（.part/.tmp 等）。", false),
					extrasText("decoder", "hotFolderDir", "投递箱目录（留空使用默认目录）", "留空默认：解码器输出目录/hot-inbox", "多机器人请为每个机器人配置不同投递箱目录，避免互相搬动文件。文件大小连续两次扫描保持一致后才开始转换，避免读到复制中的半截文件。"),
					extrasText("decoder", "hotFolderTo", "投递箱默认目标格式", "例如 txt / md / html / pdf / png / jpg / mp3", "默认 txt。支持所有解码器文件转换目标格式；非内置的音频/视频目标格式仍需本机已安装外部 FFmpeg。"),
					decEl(DecoderHotFolderStatus, { appId: storageAppId })),
				subblock("二维码识别与自动扫码安全提示",
					extrasSwitch("decoder", "qrAutoScan", "QQ 收到图片时自动识别二维码并附安全提示", "默认开启。本地 jsQR 解码消息图片中的 QR 二维码（0 Token、不上传第三方服务）；识别到内容时把结果与链接防钓鱼判断附在消息上下文里供机器人转达，识别不到二维码时消息零改动。仅支持 QR 二维码，不支持一维条形码。", true),
					features("防钓鱼判断规则", [
						"自动标记：非 HTTPS 明文链接、IP 直连、域名中夹杂 @ 伪装字符、punycode（xn--）仿冒字符、常见短链（t.cn / bit.ly 等）、高危后缀（.zip/.click/.top 等）与仿冒 QQ/微信/支付宝/网银域名。",
						"提示分级：high（高风险特征明显）/ medium（短链或非加密等需谨慎）/ low（格式未见明显异常，仍提醒不要泄露密码验证码）。机器人只会转达提醒，不会擅自打开链接或执行扫码登录。"
					])),
				subblock("转换历史与输出目录管理",
					decEl(DecoderHistoryPanel, { appId: storageAppId })),
				subblock("重复文件与相似图片查重",
					features("查重安全规则（先读再看结果）", [
						"扫描永远只读，绝不自动删文件：完全重复用 SHA-256 内容哈希精确判断；相似图片用 8×8 感知哈希辅助参考，相似不等于相同。",
						"清理采用隔离区移动而非永久删除：只处理你勾选确认的「副本」，每组保留项（keep）绝不动；移动前再次核对文件大小与 SHA-256，若扫描后文件被改动会自动跳过。",
						"隔离区位于当前机器人数据目录 dedupe-quarantine/ 下，可用「还原最近一批到原位置」一键找回；自定义目录只允许选本机器人工作区/下载/数据/输出目录内的路径。"
					]),
					decEl(DecoderDedupePanel, { appId: storageAppId })),
				subblock("能力清单（按类型分组）", decoderCapList),
				subblock("内置开源库与许可证（均可商用；FFmpeg 为外部安装单独列示）",
					(0, react.createElement)("div", { key: "decoder-libs", style: { display: "grid", gap: "4px", fontSize: "12px", lineHeight: 1.7 } },
						DECODER_LIBS_UI.map(([n, lic, use]) => (0, react.createElement)("div", { key: "lib-" + n }, "• ", (0, react.createElement)("strong", null, n), "（" + lic + "）：" + use))),
					(0, react.createElement)("p", { className: "imqb-cfg-hint", style: { marginTop: "6px" } }, "说明：上方 jsqr 采用 Apache-2.0（非 MIT）；列表中仅 FFmpeg / FFprobe 不随插件分发，需外部安装，其许可证由你安装的具体构建决定（常见 GPL-3.0 或 LGPL-2.1），对应源码获取地址见 ffmpeg.org/download.html。")),
				features("使用说明", [
					"设置页出口：本主题「在线转换工作台」「图片工具箱与 GIF 工坊」「转换历史」「重复文件查重」可直接在设置页处理本机文件（上传文件写入当前机器人 decoder/uploads/ 目录）。",
					"QQ 对话出口：对机器人说“把 xxx.png 转成 jpg / 合成九宫格 / 给这张图打水印 / 识别二维码 / 把 md 导出成 pdf / 查一下重复文件”，模型会调用 decoder_convert / decoder_image / decoder_dedupe。",
					"多机器人隔离：输入只允许读取当前机器人自己的工作区、下载目录与数据目录；输出只写入当前机器人独立的 decoder 输出目录，自动避让重名，绝不覆盖原文件。",
					"外部 FFmpeg 说明：纯 JS/WASM 能力已全部内置且 0 Token；音视频转码与字幕烧录按要求使用外部 FFmpeg（插件不随包分发），缺失时统一提示到「自定义 ffmpeg 路径」或按平台安装步骤处理，不抛英文空参数错误。",
					"跨平台说明：路径一律使用系统路径拼接与参数数组子进程调用（不拼 shell），支持中文与 emoji 文件名；本机投递箱、历史与查重仅对运行 DSH 插件的这台电脑文件系统生效。"
				]));
			const depsTheme = theme("deps", "运行环境与依赖", "全部功能依赖逐项列清：已内置组件 / 外部安装与自动准备兜底 / 第三方服务，当前是否就绪一眼可见；FFmpeg 需按中文步骤自行外部安装，Chromium 与 rclone 在你点「自动下载…」并确认后才下载到插件托管目录",
				(0, react.createElement)(DependenciesPanel, { key: "deps-panel", appId: storageAppId }));
			/** v0.12.3：宿主仍在跑旧版插件时（只换了磁盘文件、宿主进程没重载）给出明确的重启提示 */
			const staleHostNotice = hostVersion !== void 0 && hostVersion !== PLUGIN_VERSION
				? (0, react.createElement)("div", {
					className: "imqb-cfg-note imqb-cfg-note--warn",
					role: "alert",
					style: {
						margin: "0 0 12px",
						padding: "10px 12px",
						borderRadius: "8px",
						border: "1px solid #e8b54a",
						background: "#fff8e6",
						color: "#7a4b00",
						lineHeight: "1.6",
						fontSize: "12px"
					}
				}, (0, react.createElement)("strong", null, "设置页与宿主插件版本不一致："), `设置页 v${PLUGIN_VERSION}，宿主正在运行 ${hostVersion === null ? "旧版插件（0.11.x 或更早，未上报版本）" : "v" + hostVersion}。请彻底退出 DeepSeek Harness（托盘图标右键退出）后重新打开，否则「查询音色」、新权限设置等新功能不会生效。`)
				: null;

			// v0.54.0：模组新增的声明式选项卡（activeTheme 形如 modtab:<modId>:<tabId>）优先命中 ModTabSection
			const modTabActive = typeof activeTheme === "string" && activeTheme.startsWith("modtab:") ? activeTheme.slice("modtab:".length) : "";
			const activeThemePanel = modTabActive ? (0, react.createElement)(ModTabSection, { key: "modtab-" + modTabActive, tabKey: modTabActive, onOpenTheme }) : activeTheme === "users" ? userManagementPanel : activeTheme === "chat" ? chatTheme : activeTheme === "model" ? modelTheme : activeTheme === "media" ? mediaTheme : activeTheme === "interact" ? interactTheme : activeTheme === "voice" ? voiceTheme : activeTheme === "sticker" ? stickerTheme : activeTheme === "enhance" ? enhanceTheme : activeTheme === "assistant" ? assistantTheme : activeTheme === "email" ? emailTheme : activeTheme === "search" ? searchTheme : activeTheme === "files" ? filesTheme : activeTheme === "video" ? videoTheme : activeTheme === "productivity" ? productivityTheme : activeTheme === "usage" ? usageTheme : activeTheme === "pluginhub" ? pluginhubTheme : activeTheme === "decoder" ? decoderTheme : activeTheme === "security" ? securityTheme : activeTheme === "memory" ? memoryTheme : activeTheme === "ops" ? opsTheme : activeTheme === "diag" ? diagTheme : activeTheme === "deps" ? depsTheme : activeTheme === "pro" ? proTheme : activeTheme === "life" ? lifeTheme : activeTheme === "mods" ? modsTheme : activeTheme === "backup" ? backupTheme : null;
			return (0, react.createElement)("form", {
				ref: formRef,
				className: "imqb-cfg-form",
				noValidate: true,
				onSubmit: submit,
				onInputCapture: handleSettingsFormFieldEvent,
				onChangeCapture: handleSettingsFormFieldEvent,
				onBlurCapture: handleSettingsFormFieldEvent,
				"aria-busy": busy
			}, staleHostNotice, loadFeedback, (0, react.createElement)("fieldset", {
				className: "imqb-cfg-fields",
				disabled: busy
			}, (0, react.createElement)(NumberFieldResetContext.Provider, { value: fieldResetNonce }, (0, react.createElement)("div", { className: "imqb-cfg-themes" }, activeThemePanel))), (0, react.createElement)("div", { className: "imqb-cfg-footer", ref: footerRef, "data-sticky-savebar": "true" }, (0, react.createElement)("p", {
				className: "imqb-cfg-note" + (result === null ? "" : result.kind === "failed" || result.kind === "invalid" ? " imqb-cfg-note--error" : " imqb-cfg-note--ok"),
				role: result?.kind === "failed" || result?.kind === "invalid" ? "alert" : "status",
				"aria-live": "polite"
			}, message), (0, react.createElement)("div", { className: "imqb-cfg-footer-actions" }, pendingConfirmation.current !== null || result?.kind === "failed" ? (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "ghost",
				size: "sm",
				disabled: busy || loading,
				onClick: retry
			}, loading ? "刷新中…" : "刷新配置") : null, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "ghost",
				size: "sm",
				disabled: busy || !dirty,
				onClick: () => {
					replaceDraft({
						baseline,
						form: baseline
					}, { resetFields: true });
					setResult(null);
					setDraftNotice(null);
				}
			}, "撤销修改"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "primary",
				size: "sm",
				type: "submit",
				disabled: busy || !dirty
			}, busy ? "保存中…" : "保存"))));
		}
		//#endregion
		//#region src/client/views.ts
		/**
		* 视图层 —— 全部展示位共用的组合视图与图标。
		*
		* 组合根（QQBotView / QQBotPage / BindPanelBody）经 store 订阅状态；
		* 其余组件保持纯 props + 回调（可脱离宿主/网络测试）。席位 adapter
		* （seats.ts）只回答「挂在哪、用哪个视图」，内容演进只改本文件。
		*/
		/**
		* 设置栏目与主面板的完整视图：绑定面板 + 配置面板，共享同一 store 轮询。
		* 配置面板按绑定相位刷新（bound 态才拉取命令清单等 bound-only 数据）。
		*/
		/** 机器人画廊：一宫格 / 两宫格 / 四宫格切换，左右箭头与滚轮翻页（首末组交还页面滚动），右上角图标随排布变化。 */
		const BOT_GALLERY_LAYOUT_KEY = "imqb-bot-gallery-layout";
		const BOT_GALLERY_LAYOUTS = ["1", "2", "4"];
		const BOT_GALLERY_LAYOUT_NAMES = { "1": "一宫格", "2": "两宫格", "4": "四宫格" };
		const BOT_GALLERY_CSS = `
/* 顶部机器人画廊：半透明磨砂底、细腻白边与大圆角、柔光无硬边；不铺大块渐变、不用渐变文字 */
.imqb-botSwitcher.imqb-botGallery,
.imqb-pluginPage .imqb-botSwitcher.imqb-botGallery {
  display: block; box-sizing: border-box; width: 100%; max-width: 100%;
  margin: 0 0 16px; padding: 12px 14px 13px;
  border: 1px solid var(--imqb-line, rgba(148, 163, 184, 0.24));
  border-radius: 24px;
  background: rgba(255, 255, 255, 0.78);
  -webkit-backdrop-filter: blur(18px) saturate(1.2); backdrop-filter: blur(18px) saturate(1.2);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03), 0 18px 40px -32px rgba(15, 23, 42, 0.24);
  overflow: hidden;
}
.imqb-botGalleryHead {
  display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap;
  gap: 10px; margin-bottom: 10px;
}
.imqb-botGalleryHeadLeft { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1 1 auto; }
.imqb-botGallery .imqb-botSwitcherIcon {
  width: 38px; height: 38px; border-radius: 13px;
  background: rgba(240, 248, 250, 0.9); color: var(--imqb-accent-1, #0B57D0);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.85);
}
.imqb-botGallery .imqb-botSwitcherCopy { display: flex; flex-direction: column; gap: 1px; flex: 1; min-width: 0; }
.imqb-botGallery .imqb-botSwitcherName {
  font-size: 15px; line-height: 20px; font-weight: 700; color: var(--imqb-ink, #0F172A);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.imqb-botGalleryHeadRight { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; flex: 0 0 auto; margin-left: auto; }
.imqb-botGalleryPagePill {
  display: inline-flex; align-items: center; gap: 5px; height: 32px; padding: 0 11px;
  border-radius: 999px; font-size: 11.5px; font-weight: 600; color: var(--imqb-ink-3, #52677D);
  background: rgba(246, 249, 252, 0.85); border: 1px solid rgba(226, 232, 240, 0.85);
  white-space: nowrap; font-variant-numeric: tabular-nums;
}
.imqb-pluginPage .imqb-botSwitcher.imqb-botGallery button.imqb-botGalleryIconBtn,
button.imqb-botGalleryIconBtn {
  display: inline-flex; align-items: center; justify-content: center;
  flex: none; width: 36px; min-width: 36px; height: 36px; min-height: 36px; padding: 0;
  border-radius: 13px; border: 1px solid rgba(203, 213, 225, 0.78);
  background: rgba(255, 255, 255, 0.92); color: var(--imqb-accent-1, #0B57D0);
  box-shadow: none; cursor: pointer;
  transition: background-color .26s ease, border-color .26s ease, box-shadow .32s ease, transform .32s cubic-bezier(0.22, 1, 0.36, 1), color .26s ease;
}
.imqb-pluginPage .imqb-botSwitcher.imqb-botGallery button.imqb-botGalleryIconBtn:hover,
button.imqb-botGalleryIconBtn:hover {
  background: rgba(255, 255, 255, 1); color: var(--imqb-accent-1, #0B57D0);
  border-color: color-mix(in srgb, var(--imqb-accent-2, #0A8FA6) 52%, transparent);
  box-shadow: 0 0 0 3px rgba(var(--imqb-halo-rgb, 76, 154, 255), 0.13), 0 0 22px -4px rgba(var(--imqb-halo-rgb, 76, 154, 255), 0.30);
  transform: translateY(-1px);
}
.imqb-pluginPage .imqb-botSwitcher.imqb-botGallery button.imqb-botGalleryIconBtn:active,
button.imqb-botGalleryIconBtn:active { transform: scale(0.94); }
.imqb-botGalleryLayoutSvg rect { fill: currentColor; fill-opacity: 0.12; stroke: currentColor; }
.imqb-pluginPage .imqb-botSwitcher.imqb-botGallery button.imqb-botGalleryManageBtn,
button.imqb-botGalleryManageBtn {
  display: inline-flex; align-items: center; justify-content: center;
  width: auto; min-width: 0; height: 36px; min-height: 36px; padding: 0 13px;
  border-radius: 13px; border: 1px solid rgba(203, 213, 225, 0.78);
  background: rgba(255, 255, 255, 0.92); color: var(--imqb-accent-1, #0B57D0);
  font-size: 12px; font-weight: 600; box-shadow: none; cursor: pointer; white-space: nowrap;
  transition: background-color .26s ease, border-color .26s ease, box-shadow .32s ease, transform .32s cubic-bezier(0.22, 1, 0.36, 1);
}
.imqb-pluginPage .imqb-botSwitcher.imqb-botGallery button.imqb-botGalleryManageBtn:hover,
button.imqb-botGalleryManageBtn:hover {
  background: #FFFFFF; color: var(--imqb-accent-1, #0B57D0);
  border-color: color-mix(in srgb, var(--imqb-accent-2, #0A8FA6) 52%, transparent);
  box-shadow: 0 0 0 3px rgba(var(--imqb-halo-rgb, 76, 154, 255), 0.13), 0 0 22px -4px rgba(var(--imqb-halo-rgb, 76, 154, 255), 0.28);
  transform: translateY(-1px);
}
.imqb-botGalleryBody { display: flex; align-items: stretch; gap: 8px; width: 100%; max-width: 100%; min-width: 0; }
.imqb-pluginPage .imqb-botSwitcher.imqb-botGallery button.imqb-botGalleryArrow,
button.imqb-botGalleryArrow {
  align-self: center; flex: 0 0 auto;
  display: inline-flex; align-items: center; justify-content: center;
  width: 36px; min-width: 36px; height: 52px; min-height: 52px; padding: 0;
  border-radius: 16px; border: 1px solid rgba(203, 213, 225, 0.72);
  background: rgba(255, 255, 255, 0.88); color: var(--imqb-accent-1, #0B57D0);
  box-shadow: 0 4px 14px -10px rgba(15, 23, 42, 0.18); cursor: pointer;
  transition: background-color .26s ease, border-color .26s ease, box-shadow .32s ease, transform .32s cubic-bezier(0.22, 1, 0.36, 1), opacity .26s ease;
}
.imqb-pluginPage .imqb-botSwitcher.imqb-botGallery button.imqb-botGalleryArrow:hover:not(:disabled),
button.imqb-botGalleryArrow:hover:not(:disabled) {
  background: #FFFFFF; border-color: color-mix(in srgb, var(--imqb-accent-2, #0A8FA6) 55%, transparent);
  box-shadow: 0 0 0 3px rgba(var(--imqb-halo-rgb, 76, 154, 255), 0.14), 0 0 24px -4px rgba(var(--imqb-halo-rgb, 76, 154, 255), 0.32);
  transform: translateY(-1px);
}
.imqb-pluginPage .imqb-botSwitcher.imqb-botGallery button.imqb-botGalleryArrow:active:not(:disabled),
button.imqb-botGalleryArrow:active:not(:disabled) { transform: scale(0.94); }
.imqb-pluginPage .imqb-botSwitcher.imqb-botGallery button.imqb-botGalleryArrow:disabled,
button.imqb-botGalleryArrow:disabled { opacity: 0.32; cursor: default; box-shadow: none; background: rgba(248, 250, 252, 0.7); }
.imqb-botGalleryViewport { flex: 1 1 auto; min-width: 0; max-width: 100%; overflow: hidden; padding: 3px 3px 5px; }
.imqb-botGalleryGrid { display: grid; gap: 10px; width: 100%; max-width: 100%; min-width: 0; }
.imqb-botGalleryGrid[data-layout="1"] { grid-template-columns: minmax(0, 1fr); }
.imqb-botGalleryGrid[data-layout="2"] { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.imqb-botGalleryGrid[data-layout="4"] { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: 1fr; }
.imqb-botGalleryGrid--next { animation: imqbBotGalleryInNext .34s cubic-bezier(0.22, 1, 0.36, 1) both; }
.imqb-botGalleryGrid--prev { animation: imqbBotGalleryInPrev .34s cubic-bezier(0.22, 1, 0.36, 1) both; }
.imqb-botGalleryGrid--fade { animation: imqbBotGalleryFadeIn .3s cubic-bezier(0.22, 1, 0.36, 1) both; }
@keyframes imqbBotGalleryInNext { from { opacity: 0.25; transform: translate3d(22px, 0, 0) scale(0.985); } to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); } }
@keyframes imqbBotGalleryInPrev { from { opacity: 0.25; transform: translate3d(-22px, 0, 0) scale(0.985); } to { opacity: 1; transform: translate3d(0, 0, 0) scale(1); } }
@keyframes imqbBotGalleryFadeIn { from { opacity: 0.4; transform: translate3d(0, 5px, 0) scale(0.992); } to { opacity: 1; transform: none; } }

/* 机器人卡片：未选中柔雾低饱和，选中清晰通透 + 细描边 + 柔和外扩光晕 + 小面积选中指示 */
.imqb-pluginPage .imqb-botSwitcher.imqb-botGallery button.imqb-botGalleryCard,
button.imqb-botGalleryCard {
  position: relative; display: flex; flex-direction: column; justify-content: center;
  width: 100%; min-width: 0; max-width: 100%; height: 100%; min-height: 84px; padding: 12px 14px;
  border-radius: 20px; text-align: left; white-space: normal; overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.88);
  background: rgba(248, 250, 252, 0.62);
  -webkit-backdrop-filter: blur(14px) saturate(1.05); backdrop-filter: blur(14px) saturate(1.05);
  color: #334155;
  box-shadow: 0 0 0 1px rgba(148, 163, 184, 0.14), 0 8px 22px -20px rgba(15, 23, 42, 0.18);
  cursor: pointer; box-sizing: border-box;
  transition: background-color .32s ease, border-color .32s ease, box-shadow .36s ease, transform .36s cubic-bezier(0.22, 1, 0.36, 1), color .3s ease;
}
.imqb-botGalleryGrid[data-layout="1"] .imqb-botGalleryCard { min-height: 96px; padding: 16px 20px; border-radius: 22px; }
.imqb-pluginPage .imqb-botSwitcher.imqb-botGallery button.imqb-botGalleryCard:hover,
button.imqb-botGalleryCard:hover {
  background: rgba(255, 255, 255, 0.88); color: #1E293B;
  border-color: rgba(255, 255, 255, 0.96);
  box-shadow: 0 0 0 1px rgba(var(--imqb-halo-rgb, 76, 154, 255), 0.24), 0 6px 20px -8px rgba(var(--imqb-halo-rgb, 76, 154, 255), 0.26), 0 0 28px -10px rgba(var(--imqb-halo-rgb, 76, 154, 255), 0.34);
  transform: translateY(-1.5px);
}
.imqb-pluginPage .imqb-botSwitcher.imqb-botGallery button.imqb-botGalleryCard.is-selected,
button.imqb-botGalleryCard.is-selected {
  background: rgba(255, 255, 255, 0.97); color: #0F172A;
  border-color: color-mix(in srgb, var(--imqb-accent-2, #0A8FA6) 62%, #ffffff);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--imqb-accent-1, #0B57D0) 28%, transparent), 0 0 0 4px rgba(var(--imqb-halo-rgb, 76, 154, 255), 0.10), 0 8px 26px -10px rgba(var(--imqb-halo-rgb, 76, 154, 255), 0.38);
}
/* 选中态小面积指示条：仅卡片左缘细条，流光配色小面积出现，不铺大块渐变 */
.imqb-botGalleryCard.is-selected::before {
  content: ""; position: absolute; left: 0; top: 16px; bottom: 16px; width: 3px; border-radius: 0 4px 4px 0;
  background: linear-gradient(180deg, var(--imqb-accent-1, #0B57D0), var(--imqb-accent-2, #0A8FA6), var(--imqb-accent-3, #00A884));
}
.imqb-botGalleryCardTop { display: flex; align-items: center; gap: 8px; width: 100%; min-width: 0; }
.imqb-botGalleryCardAvatar {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 34px; height: 34px; border-radius: 12px;
  background: rgba(241, 245, 249, 0.9); color: #64748B;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.85);
  transition: background-color .3s ease, color .3s ease, box-shadow .3s ease;
}
.imqb-botGalleryCard.is-selected .imqb-botGalleryCardAvatar {
  background: color-mix(in srgb, var(--imqb-accent-1, #0B57D0) 10%, #ffffff);
  color: var(--imqb-accent-1, #0B57D0);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--imqb-accent-2, #0A8FA6) 26%, transparent);
}
.imqb-botGalleryCardNameWrap { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.imqb-botGalleryCardName { font-size: 13.5px; line-height: 1.35; font-weight: 650; color: #334155; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.imqb-botGalleryCard.is-selected .imqb-botGalleryCardName { color: #0F172A; font-weight: 700; }
.imqb-botGalleryGrid[data-layout="1"] .imqb-botGalleryCardName { font-size: 15px; }
.imqb-botGalleryCardAppId { font-size: 11px; line-height: 1.3; color: #94A3B8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.imqb-botGalleryCardMeta { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; margin-top: 8px; width: 100%; min-width: 0; }
.imqb-botGalleryCardBadges { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; min-width: 0; }
.imqb-botGalleryBadge {
  display: inline-flex; align-items: center; height: 20px; padding: 0 8px; border-radius: 999px;
  font-size: 10.5px; line-height: 20px; font-weight: 600; color: #64748B; background: rgba(241, 245, 249, 0.9);
}
.imqb-botGalleryCard.is-selected .imqb-botGalleryBadge--current {
  color: var(--imqb-accent-1, #0B57D0); background: color-mix(in srgb, var(--imqb-accent-2, #0A8FA6) 12%, #ffffff);
}
.imqb-botGalleryCard .imqb-botStatus { font-size: 11px; color: #64748B; }
.imqb-botGalleryEmpty { padding: 18px 12px; text-align: center; font-size: 13px; color: var(--imqb-ink-3, #64748B); }
.imqb-botGalleryNotice { margin-top: 8px; font-size: 12px; line-height: 1.5; color: #B45309; }
.imqb-botGalleryFoot { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin-top: 9px; padding: 0 2px; }
.imqb-botGalleryHint { font-size: 11px; color: #94A3B8; line-height: 1.4; }
.imqb-botGalleryDots { display: flex; align-items: center; gap: 6px; }
.imqb-pluginPage .imqb-botSwitcher.imqb-botGallery button.imqb-botGalleryDot,
button.imqb-botGalleryDot {
  width: 7px; min-width: 7px; height: 7px; min-height: 7px; padding: 0; border: 0; border-radius: 999px;
  background: #CBD5E1; box-shadow: none; cursor: pointer; transition: width .28s cubic-bezier(0.22, 1, 0.36, 1), background-color .28s ease, box-shadow .28s ease;
}
.imqb-pluginPage .imqb-botSwitcher.imqb-botGallery button.imqb-botGalleryDot.is-active,
button.imqb-botGalleryDot.is-active { width: 20px; background: var(--imqb-accent-2, #0A8FA6); }
.imqb-pluginPage .imqb-botSwitcher.imqb-botGallery button.imqb-botGalleryDot:hover,
button.imqb-botGalleryDot:hover { background: var(--imqb-accent-2, #0A8FA6); box-shadow: 0 0 0 3px rgba(var(--imqb-halo-rgb, 76, 154, 255), 0.16); }

/* 流光溢彩主题：白底细边 + 当前色系描边/柔光，选中描边与指示小面积渐变，无硬边 */
.imqb-pluginPage[data-ui-theme="glow"] .imqb-botSwitcher.imqb-botGallery {
  background: rgba(255, 255, 255, 0.86); border-color: var(--imqb-line); box-shadow: var(--imqb-shadow-card, 0 12px 32px -28px rgba(15, 23, 42, 0.25));
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-botSwitcher.imqb-botGalleryCard {
  background: rgba(248, 250, 252, 0.72);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-botSwitcher.imqb-botGallery button.imqb-botGalleryCard.is-selected {
  background: #FFFFFF; border-color: var(--imqb-accent-outline);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--imqb-accent-outline) 60%, transparent), 0 0 0 4px rgba(var(--imqb-halo-rgb) / 0.10), 0 0 28px -8px rgba(var(--imqb-halo-rgb) / 0.34);
}
.imqb-pluginPage[data-ui-theme="glow"] .imqb-botSwitcher.imqb-botGalleryCard.is-selected .imqb-botGalleryBadge--current {
  background: var(--imqb-accent-container); color: var(--imqb-accent-on-container);
}

/* 窄屏适配（含约 390px）：双列保持 minmax(0,1fr)，紧凑内边距，绝不横向溢出 */
@media (max-width: 640px) {
  .imqb-botSwitcher.imqb-botGallery,
  .imqb-pluginPage .imqb-botSwitcher.imqb-botGallery { padding: 10px 10px 11px; border-radius: 20px; margin-bottom: 12px; }
  .imqb-botGalleryHead { margin-bottom: 8px; gap: 8px; }
  .imqb-botGallery .imqb-botSwitcherIcon { width: 34px; height: 34px; border-radius: 11px; }
  .imqb-botGallery .imqb-botSwitcherName { font-size: 13.5px; }
  .imqb-botGalleryPagePill { display: none; }
  .imqb-botGalleryBody { gap: 6px; }
  .imqb-botGalleryGrid { gap: 8px; }
  .imqb-pluginPage .imqb-botSwitcher.imqb-botGallery button.imqb-botGalleryArrow,
  button.imqb-botGalleryArrow { width: 28px; min-width: 28px; height: 44px; min-height: 44px; border-radius: 12px; }
  .imqb-botGalleryViewport { padding: 2px 2px 4px; }
  .imqb-pluginPage .imqb-botSwitcher.imqb-botGallery button.imqb-botGalleryCard,
  button.imqb-botGalleryCard { padding: 9px 9px; border-radius: 16px; min-height: 78px; }
  .imqb-botGalleryGrid[data-layout="1"] .imqb-botGalleryCard { padding: 12px 12px; min-height: 88px; }
  .imqb-botGalleryCardTop { gap: 6px; }
  .imqb-botGalleryCardAvatar { width: 28px; height: 28px; border-radius: 9px; }
  .imqb-botGalleryCardName { font-size: 12px; }
  .imqb-botGalleryGrid[data-layout="1"] .imqb-botGalleryCardName { font-size: 14px; }
  .imqb-botGalleryCardAppId { font-size: 9.5px; }
  .imqb-botGalleryCardMeta { margin-top: 6px; gap: 4px; }
  .imqb-botGalleryCard .imqb-botStatus { font-size: 10px; gap: 3px; }
  .imqb-botGalleryBadge { font-size: 9.5px; padding: 0 6px; height: 18px; line-height: 18px; }
  .imqb-botGalleryGrid:not([data-layout="1"]) .imqb-botGalleryBadge:not(.imqb-botGalleryBadge--current) { display: none; }
  .imqb-botGalleryGrid:not([data-layout="1"]) .imqb-botGalleryCardMeta { flex-wrap: nowrap; }
  .imqb-botGalleryHint { font-size: 10px; }
}
@media (prefers-reduced-motion: reduce) {
  .imqb-botGalleryGrid--next, .imqb-botGalleryGrid--prev, .imqb-botGalleryGrid--fade { animation: none; }
}
`;

		function useBotGalleryStyles() {
			(0, react.useEffect)(() => installStyles("im-qqbot-bot-gallery-styles", BOT_GALLERY_CSS), []);
		}

		/** 排布图标：一宫格 1 个矩形、两宫格左右 2 个矩形、四宫格 2×2 四个矩形，始终与当前排布一致 */
		function BotGalleryLayoutIcon({ layout, size = 19 }) {
			const rect = (x, y, w, hgt, key, rx = 2) => (0, react.createElement)("rect", { key, x, y, width: w, height: hgt, rx, strokeWidth: 1.7 });
			const rects = layout === "1"
				? [rect(4.5, 4, 15, 16, "a", 2.6)]
				: layout === "2"
					? [rect(2.8, 4.5, 8.2, 15, "a", 2), rect(13, 4.5, 8.2, 15, "b", 2)]
					: [rect(3.4, 3.4, 7.6, 7.6, "a", 1.9), rect(13, 3.4, 7.6, 7.6, "b", 1.9), rect(3.4, 13, 7.6, 7.6, "c", 1.9), rect(13, 13, 7.6, 7.6, "d", 1.9)];
			return (0, react.createElement)("svg", {
				className: "imqb-botGalleryLayoutSvg", width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "aria-hidden": true
			}, ...rects);
		}

		function BotGalleryChevron({ dir }) {
			return (0, react.createElement)("svg", { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true },
				(0, react.createElement)("path", { d: dir === "prev" ? "M14.5 6 8.5 12l6 6" : "m9.5 6 6 6-6 6" }));
		}

		/** 顶部机器人选择画廊：默认两宫格；保留 BotManagerModal 管理弹窗与 activeBot 共享 store 同步 */
		function BotSwitcher() {
			useBotManagerStyles();
			useBotGalleryStyles();
			// v0.54.0：模组 icons 扩展点覆盖（bot-avatar / sidebar-logo），未安装模组时自动渲染默认图标
			const modsContribSnap = useModContributions();
			const modsBotAvatarUrl = modsContribSnap.effective.icons && modsContribSnap.effective.icons["bot-avatar"] ? modsContribSnap.effective.icons["bot-avatar"].dataUrl : "";
			const modsBrandLogoUrl = modsContribSnap.effective.icons && modsContribSnap.effective.icons["sidebar-logo"] ? modsContribSnap.effective.icons["sidebar-logo"].dataUrl : "";
			const { activeAppId, bots, loading } = useActiveBot();
			const [open, setOpen] = (0, react.useState)(false);
			const [layout, setLayout] = (0, react.useState)(() => readUiStoredValue(BOT_GALLERY_LAYOUT_KEY, BOT_GALLERY_LAYOUTS, "2"));
			const initialPage = (() => {
				const idx = bots.findIndex((b) => b.appId === activeAppId);
				return idx >= 0 ? Math.floor(idx / Number(layout)) : 0;
			})();
			const [page, setPage] = (0, react.useState)(initialPage);
			const [anim, setAnim] = (0, react.useState)({ dir: 0, seq: 0 });
			const [busy, setBusy] = (0, react.useState)(false);
			const [notice, setNotice] = (0, react.useState)("");

			const pageSize = Number(layout) || 2;
			const totalPages = Math.max(1, Math.ceil(bots.length / pageSize));
			const safePage = Math.min(Math.max(0, page), totalPages - 1);
			const active = bots.find((bot) => bot.appId === activeAppId);
			const activeName = active?.name || (active?.isPrimary ? "主机器人" : (loading ? "正在读取机器人…" : "主机器人"));

			const rootRef = (0, react.useRef)(null);
			const pageRef = (0, react.useRef)(safePage); pageRef.current = safePage;
			const layoutRef = (0, react.useRef)(layout); layoutRef.current = layout;
			const botsRef = (0, react.useRef)(bots); botsRef.current = bots;
			const activeRef = (0, react.useRef)(activeAppId); activeRef.current = activeAppId;
			const busyRef = (0, react.useRef)(false);
			const flipRef = (0, react.useRef)(null);
			const wheelRef = (0, react.useRef)({ accum: 0, lastSwitchAt: 0, resetTimer: null });

			const setPageSynced = (nextPage, dir, mode = "slide") => {
				pageRef.current = nextPage;
				setPage(nextPage);
				setAnim((a) => ({ dir: mode === "fade" ? 0 : dir, seq: a.seq + 1 }));
			};

			(0, react.useEffect)(() => { void refreshActiveBot(); }, []);

			// 外部选中变化（含切换排布、弹窗选择）时，把当前选中对齐到可见页；绝不改变当前选中
			const expectedActiveRef = (0, react.useRef)(null);
			(0, react.useEffect)(() => {
				// 若当前 activeAppId 只是画廊快速翻页途中某次较慢请求的过渡值（最新目标已是 expectedActiveRef），不回拽页码
				if (expectedActiveRef.current && activeAppId !== expectedActiveRef.current) return;
				const ps = Number(layout) || 2;
				const tp = Math.max(1, Math.ceil(bots.length / ps));
				const idx = bots.findIndex((b) => b.appId === activeAppId);
				if (idx >= 0) {
					const wantPage = Math.floor(idx / ps);
					if (wantPage !== pageRef.current && wantPage >= 0 && wantPage < tp) setPageSynced(wantPage, wantPage > pageRef.current ? 1 : -1, "fade");
				}
				else if (pageRef.current > tp - 1) setPageSynced(Math.max(0, tp - 1), -1, "fade");
			}, [activeAppId, layout, bots]);

			const selectSeqRef = (0, react.useRef)(0);
			const selectBot = (0, react.useCallback)(async (targetAppId) => {
				if (!targetAppId || targetAppId === activeRef.current) return true;
				// 并发令牌：快速连点/连续滚轮时以最后一次选择为准，过期响应不回写、不误回退页码
				expectedActiveRef.current = targetAppId;
				const seq = ++selectSeqRef.current;
				busyRef.current = true;
				setBusy(true);
				setNotice("");
				try {
					const body = await rpcCall(MANAGER_RPC_ENDPOINT, MANAGER_METHODS.select, { appId: targetAppId }, 1e4);
					if (body && body.ok === false) throw new Error(rpcBodyError(body, "切换机器人失败"));
					if (seq !== selectSeqRef.current) return true; // 已有更新的选择接管，视为不干扰
					await refreshActiveBot();
					return true;
				} catch (err) {
					if (seq !== selectSeqRef.current) return true; // 过期请求失败不影响最新选中
					const msg = err instanceof Error ? err.message : String(err);
					setNotice(`切换机器人未完成：${msg}（已保持原选中机器人）`);
					return false;
				} finally {
					if (seq === selectSeqRef.current) { expectedActiveRef.current = null; busyRef.current = false; setBusy(false); }
				}
			}, []);

			const flipPage = (0, react.useCallback)((dir) => {
				const list = botsRef.current;
				const ps = Number(layoutRef.current) || 2;
				const tp = Math.max(1, Math.ceil(list.length / ps));
				const cur = Math.min(Math.max(0, pageRef.current), tp - 1);
				const nextPage = Math.min(Math.max(0, cur + dir), tp - 1);
				if (nextPage === cur) return false; // 边界：不翻页（滚轮路径也不会被 preventDefault）
				const firstBot = list[nextPage * ps];
				setPageSynced(nextPage, dir, "slide");
				if (firstBot && firstBot.appId !== activeRef.current) {
					void selectBot(firstBot.appId).then((ok) => {
						if (!ok) {
							const idx = botsRef.current.findIndex((b) => b.appId === activeRef.current);
							if (idx >= 0) {
								const fallbackPage = Math.floor(idx / (Number(layoutRef.current) || 2));
								setPageSynced(fallbackPage, fallbackPage > pageRef.current ? 1 : -1, "fade");
							}
						}
					});
				}
				return true;
			}, [selectBot]);
			flipRef.current = flipPage;

			// 非 passive 原生 wheel：仅在可翻页且手势达到阈值时消费滚轮；首/末组边界直接放行给页面滚动
			(0, react.useEffect)(() => {
				const el = rootRef.current;
				if (!el) return;
				const onWheel = (event) => {
					if (!event.deltaY) return;
					const st = wheelRef.current;
					const unit = event.deltaMode === 1 ? 32 : 1;
					st.accum += event.deltaY * unit;
					const now = Date.now();
					const dir = event.deltaY > 0 ? 1 : -1;
					const ps = Number(layoutRef.current) || 2;
					const tp = Math.max(1, Math.ceil(botsRef.current.length / ps));
					const cur = Math.min(Math.max(0, pageRef.current), tp - 1);
					const canMove = dir > 0 ? cur < tp - 1 : cur > 0;
					if (!canMove) { st.accum = 0; return; }
					if (now - st.lastSwitchAt < 380) {
						event.preventDefault();
						event.stopPropagation();
						return;
					}
					if (Math.abs(st.accum) < 18) {
						clearTimeout(st.resetTimer);
						st.resetTimer = setTimeout(() => { st.accum = 0; }, 200);
						return;
					}
					event.preventDefault();
					event.stopPropagation();
					const moved = flipRef.current ? flipRef.current(dir) : false;
					st.accum = 0;
					if (moved) {
						st.lastSwitchAt = now;
						clearTimeout(st.resetTimer);
						st.resetTimer = setTimeout(() => { st.accum = 0; }, 200);
					}
				};
				el.addEventListener("wheel", onWheel, { passive: false });
				return () => { el.removeEventListener("wheel", onWheel); clearTimeout(wheelRef.current.resetTimer); };
			}, []);

			const changeLayout = (nextLayout) => {
				if (!BOT_GALLERY_LAYOUTS.includes(nextLayout) || nextLayout === layoutRef.current) return;
				layoutRef.current = nextLayout;
				setLayout(nextLayout);
				writeUiStoredValue(BOT_GALLERY_LAYOUT_KEY, nextLayout);
				const list = botsRef.current;
				const idx = list.findIndex((b) => b.appId === activeRef.current);
				const nextPs = Number(nextLayout);
				const wantPage = idx >= 0 ? Math.floor(idx / nextPs) : 0;
				setPageSynced(wantPage, 0, "fade");
			};

			const statusOf = (bot) => {
				const st = bot.status;
				if (st === "connected" || st === "online") return { tone: "connected", word: "在线" };
				if (st === "connecting" || st === "resuming" || st === "starting") return { tone: "connecting", word: "连接中" };
				return { tone: "disconnected", word: "离线" };
			};

			const visibleBots = bots.slice(safePage * pageSize, safePage * pageSize + pageSize);
			const gridClass = "imqb-botGalleryGrid " + (anim.dir === 1 ? "imqb-botGalleryGrid--next" : anim.dir === -1 ? "imqb-botGalleryGrid--prev" : "imqb-botGalleryGrid--fade");

			const renderCard = (bot) => {
				const isSel = bot.appId === activeAppId;
				const st = statusOf(bot);
				return (0, react.createElement)("button", {
					key: bot.appId, type: "button", role: "radio", "aria-checked": isSel,
					className: "imqb-botGalleryCard" + (isSel ? " is-selected" : ""),
					"data-app-id": bot.appId, "data-selected": isSel ? "1" : "0",
					title: `${bot.name || (bot.isPrimary ? "主机器人" : "QQ 机器人")}（AppID ${bot.appId}）${isSel ? " · 当前选中" : " · 点击切换到此机器人"}`,
					onClick: () => { if (!isSel) void selectBot(bot.appId); }
				},
					(0, react.createElement)("div", { className: "imqb-botGalleryCardTop" },
						(0, react.createElement)("span", { className: "imqb-botGalleryCardAvatar" }, modsBotAvatarUrl ? (0, react.createElement)("img", { src: modsBotAvatarUrl, alt: "", "data-mod-icon-slot": "bot-avatar" }) : (0, react.createElement)(QqBotSidebarIcon, { size: layout === "1" ? 20 : 17 })),
						(0, react.createElement)("div", { className: "imqb-botGalleryCardNameWrap" },
							(0, react.createElement)("div", { className: "imqb-botGalleryCardName" }, bot.name || (bot.isPrimary ? "主机器人" : "QQ 机器人")),
							(0, react.createElement)("div", { className: "imqb-botGalleryCardAppId" }, `AppID ${bot.appId}`))
					),
					(0, react.createElement)("div", { className: "imqb-botGalleryCardMeta" },
						(0, react.createElement)("span", { className: "imqb-botStatus imqb-botStatus--" + st.tone },
							(0, react.createElement)("span", { className: "imqb-botStatusDot" }), st.word),
						(0, react.createElement)("div", { className: "imqb-botGalleryCardBadges" },
							bot.isPrimary ? (0, react.createElement)("span", { className: "imqb-botGalleryBadge" }, "主号") : null,
							isSel ? (0, react.createElement)("span", { className: "imqb-botGalleryBadge imqb-botGalleryBadge--current" }, "当前选中") : null))
				);
			};

			return (0, react.createElement)(react.Fragment, null, (0, react.createElement)("div", {
				ref: rootRef,
				className: "imqb-botSwitcher imqb-botGallery",
				"data-gallery-layout": layout,
				"data-gallery-page": String(safePage),
				"data-gallery-total-pages": String(totalPages),
				"data-active-app-id": activeAppId || "",
				"aria-busy": busy ? "true" : "false"
			},
				(0, react.createElement)("div", { className: "imqb-botGalleryHead" },
					(0, react.createElement)("div", { className: "imqb-botGalleryHeadLeft" },
						(0, react.createElement)("span", { className: "imqb-botSwitcherIcon" }, modsBrandLogoUrl ? (0, react.createElement)("img", { src: modsBrandLogoUrl, alt: "", "data-mod-icon-slot": "sidebar-logo" }) : (0, react.createElement)(QqBotSidebarIcon, { size: 20 })),
						(0, react.createElement)("span", { className: "imqb-botSwitcherCopy" },
							(0, react.createElement)("span", { className: "imqb-botSwitcherLabel" }, "当前机器人"),
							(0, react.createElement)("span", { className: "imqb-botSwitcherName", title: activeName }, activeName))
					),
					(0, react.createElement)("div", { className: "imqb-botGalleryHeadRight" },
						(0, react.createElement)("span", { className: "imqb-botGalleryPagePill", "aria-live": "polite" },
							`${BOT_GALLERY_LAYOUT_NAMES[layout]} · 第 ${totalPages === 0 ? 0 : safePage + 1} / ${totalPages} 组`),
						(0, react.createElement)("button", {
							type: "button", className: "imqb-botGalleryIconBtn",
							"data-layout": layout, "data-testid": "bot-gallery-layout-toggle",
							"aria-label": `切换机器人排布（当前${BOT_GALLERY_LAYOUT_NAMES[layout]}）`,
							title: `${BOT_GALLERY_LAYOUT_NAMES[layout]} · 点击切换（一宫格 → 两宫格 → 四宫格）`,
							onClick: () => {
								const idx = BOT_GALLERY_LAYOUTS.indexOf(layout);
								changeLayout(BOT_GALLERY_LAYOUTS[(idx + 1) % BOT_GALLERY_LAYOUTS.length]);
							}
						}, (0, react.createElement)(BotGalleryLayoutIcon, { layout, size: 19 })),
						(0, react.createElement)("button", {
							type: "button", className: "imqb-botGalleryManageBtn",
							onClick: () => setOpen(true), title: "添加、重命名、删除或备份机器人"
						}, "切换机器人")
					)
				),
				(0, react.createElement)("div", { className: "imqb-botGalleryBody" },
					(0, react.createElement)("button", {
						type: "button", className: "imqb-botGalleryArrow imqb-botGalleryArrow--prev",
						"aria-label": "上一组机器人", title: "上一个 / 上一组",
						disabled: safePage <= 0 || totalPages <= 1,
						onClick: () => flipPage(-1)
					}, (0, react.createElement)(BotGalleryChevron, { dir: "prev" })),
					(0, react.createElement)("div", { className: "imqb-botGalleryViewport" },
						visibleBots.length === 0
							? (0, react.createElement)("div", { className: "imqb-botGalleryEmpty", role: "status" }, loading ? "正在读取机器人列表…" : "暂未发现可用机器人，可点击右上角「切换机器人」添加。")
							: (0, react.createElement)("div", {
								key: `${layout}-${safePage}-${anim.seq}`,
								className: gridClass, role: "radiogroup", "aria-label": "机器人选择画廊",
								"data-layout": layout, "data-page": String(safePage)
							}, ...visibleBots.map(renderCard))
					),
					(0, react.createElement)("button", {
						type: "button", className: "imqb-botGalleryArrow imqb-botGalleryArrow--next",
						"aria-label": "下一组机器人", title: "下一个 / 下一组",
						disabled: safePage >= totalPages - 1 || totalPages <= 1,
						onClick: () => flipPage(1)
					}, (0, react.createElement)(BotGalleryChevron, { dir: "next" }))
				),
				(0, react.createElement)("div", { className: "imqb-botGalleryFoot" },
					(0, react.createElement)("span", { className: "imqb-botGalleryHint" }, "悬停此处上下滚动滚轮可切换；到首/末组后滚轮自动交还页面。"),
					totalPages <= 8 && totalPages > 1
						? (0, react.createElement)("div", { className: "imqb-botGalleryDots", "aria-label": "机器人分页指示" },
							...Array.from({ length: totalPages }, (_, i) => (0, react.createElement)("button", {
								key: i, type: "button",
								className: "imqb-botGalleryDot" + (i === safePage ? " is-active" : ""),
								"aria-label": `第 ${i + 1} 组机器人`, "data-dot-page": String(i),
								onClick: () => {
									if (i === safePage) return;
									const dir = i > safePage ? 1 : -1;
									const targetFirst = bots[i * pageSize];
									setPageSynced(i, dir, "slide");
									if (targetFirst && targetFirst.appId !== activeRef.current) void selectBot(targetFirst.appId);
								}
							})))
						: (0, react.createElement)("span", { className: "imqb-botGalleryHint" }, `${bots.length} 台机器人`)
				),
				notice ? (0, react.createElement)("div", { className: "imqb-botGalleryNotice", role: "status" }, notice) : null
			), open ? (0, react.createElement)(BotManagerModal, { onClose: () => setOpen(false) }) : null);
		}
		/**
		 * v0.50.0：整机备份与恢复（全部机器人 + 凭据 JSON 导出 / 导入）。
		 * 设置页「备份和恢复」独立栏目使用；「切换机器人」弹窗内保留同名快捷入口。
		 */
		/** [v0.52-bugfix] 页面内确认弹窗：替代原生浏览器确认弹窗（原生弹窗在部分宿主 WebView 被拦截且无法与表单联动） */
		function useInlineConfirm() {
			const [req, setReq] = (0, react.useState)(null);
			const ask = (0, react.useCallback)((text) => new Promise((resolve) => setReq({ text, resolve })), []);
			const settle = (val) => { if (!req) return; const r = req.resolve; setReq(null); r(val); };
			const node = req ? (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
				open: true,
				onClose: () => settle(false),
				title: "请确认操作",
				closeLabel: "取消",
				description: req.text,
				footer: (0, react.createElement)("div", { className: "imqb-row" },
					(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { variant: "ghost", size: "sm", onClick: () => settle(false) }, "取消"),
					(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { variant: "primary", size: "sm", onClick: () => settle(true) }, "确认执行"))
			}) : null;
			return { ask, node };
		}
		function FullBackupPanel() {
			useBotManagerStyles();
			const [busy, setBusy] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)(null);
			const [notice, setNotice] = (0, react.useState)(null);
			const backupInputRef = (0, react.useRef)(null);
			const confirmDlg = useInlineConfirm();
			const exportBackup = (0, react.useCallback)(async () => {
				if (busy) return;
				setBusy(true); setError(null); setNotice(null);
				try {
					const backup = await rpcCall(MANAGER_RPC_ENDPOINT, MANAGER_METHODS.backupExport, {}, 3e4);
					const stamp = new Date().toISOString().replace(/[:.]/g, "-");
					const filename = `qqbot-ultra-backup-${stamp}.json`;
					const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json;charset=utf-8" });
					const url = URL.createObjectURL(blob);
					const link = document.createElement("a");
					link.href = url; link.download = filename; link.style.display = "none";
					document.body.appendChild(link); link.click(); link.remove();
					setTimeout(() => URL.revokeObjectURL(url), 1000);
					setNotice(`已导出整机备份：${filename}。文件包含全部机器人的 AppSecret，请只保存在可信的本机，不要上传或分享。`);
				} catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
				finally { setBusy(false); }
			}, [busy]);
			const importBackup = (0, react.useCallback)(async (event) => {
				const input = event.currentTarget;
				const file = input?.files && input.files[0];
				if (input) input.value = "";
				if (!file || busy) return;
				setBusy(true); setError(null); setNotice(null);
				try {
					if (file.size > 4 * 1024 * 1024) throw new Error("备份文件过大（上限 4 MB）");
					let backup;
					try { backup = JSON.parse(await file.text()); } catch { throw new Error("备份文件不是有效的 JSON"); }
					if (!backup || typeof backup !== "object" || backup.format !== "qqbot-ultra-backup") throw new Error("不是 QQBot Ultra 备份文件");
					if (backup.version !== 1) throw new Error(`不支持的备份版本：${String(backup.version)}`);
					const count = 1 + (Array.isArray(backup.bots) ? backup.bots.length : 0);
					// [v0.52-bugfix] 原生浏览器确认改为自定义确认弹窗
					const confirmed = await confirmDlg.ask(`将用备份覆盖当前全部机器人、凭据和设置（共 ${count} 台，含主机器人），恢复期间机器人会短暂重连。确定继续吗？`);
					if (!confirmed) return;
					const body = await rpcCall(MANAGER_RPC_ENDPOINT, MANAGER_METHODS.backupImport, { backup }, 3e4);
					await refreshActiveBot();
					const failed = Array.isArray(body?.failed) ? body.failed : [];
					if (failed.length > 0) setNotice(`已恢复 ${body?.total ?? count} 台机器人，其中 ${failed.length} 台未能连接：${failed.map((item) => `${item.name || item.appId}（${item.error || "未知错误"}）`).join("；")}`);
					else setNotice(`已恢复 ${body?.total ?? count} 台机器人及其配置，主机器人正在重连。`);
				} catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
				finally { setBusy(false); }
			}, [busy]);
			return (0, react.createElement)("div", { className: "imqb-botBackup imqb-fullBackup", style: { borderTop: "0", paddingTop: "0" } },
				(0, react.createElement)("p", { className: "imqb-botModalHint" }, "整机备份包含全部机器人（含主机器人）的配置、凭据 AppSecret 与设置，可完整恢复到另一台机器。请只保存在可信的本机，不要上传网盘或分享。导入会覆盖当前全部机器人、凭据和设置，机器人会短暂重连。"),
				(0, react.createElement)("div", { className: "imqb-botBackupActions" },
					(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { variant: "outline", size: "sm", disabled: busy, onClick: () => void exportBackup() }, "导出整机备份"),
					(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { variant: "outline", size: "sm", disabled: busy, onClick: () => backupInputRef.current?.click() }, "导入整机备份"),
					(0, react.createElement)("input", { ref: backupInputRef, type: "file", accept: ".json,application/json", "aria-label": "选择 QQBot Ultra 备份文件", style: { display: "none" }, onChange: importBackup })),
				error ? (0, react.createElement)("p", { className: "imqb-stk-notice imqb-stk-notice-err", role: "alert" }, `整机备份操作失败：${error}`) : null,
				notice ? (0, react.createElement)("p", { className: "imqb-stk-notice", role: "status" }, notice) : null,
				confirmDlg.node);
		}
		/** 机器人管理弹窗：列表（选择 / 删除）+ 添加并连接；所有动作后刷新列表。 */
		function BotManagerModal({ onClose }) {
			useBotManagerStyles();
			const { activeAppId, bots, loading } = useActiveBot();
			const [name, setName] = (0, react.useState)("");
			const [appId, setAppId] = (0, react.useState)("");
			const [appSecret, setAppSecret] = (0, react.useState)("");
			const [busy, setBusy] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)(null);
			const [notice, setNotice] = (0, react.useState)(null);
			const [renaming, setRenaming] = (0, react.useState)(null);
			const [pendingRemove, setPendingRemove] = (0, react.useState)(null);
			const [renameValue, setRenameValue] = (0, react.useState)("");
			const backupInputRef = (0, react.useRef)(null);
			const confirmDlg = useInlineConfirm();
			// 管理端点可能在插件热重载之后才就绪；打开弹窗时立即刷新，并在弹窗打开期间定期刷新。
			(0, react.useEffect)(() => {
				void refreshActiveBot();
				const timer = setInterval(() => { void refreshActiveBot(); }, 4000);
				return () => clearInterval(timer);
			}, []);
			const saveRename = (0, react.useCallback)(async (bot) => {
				const value = renameValue.trim();
				if (!value) {
					setError("名称不能为空");
					return;
				}
				setBusy(true);
				setError(null);
				try {
					const body = await rpcCall(MANAGER_RPC_ENDPOINT, MANAGER_METHODS.rename, {
						appId: bot.appId,
						name: value
					});
					if (body && body.ok === false) throw new Error(rpcBodyError(body, "重命名失败"));
					await refreshActiveBot();
					setRenaming(null);
					setRenameValue("");
				}
				catch (cause) {
					setError(cause instanceof Error ? cause.message : String(cause));
				}
				finally {
					setBusy(false);
				}
			}, [renameValue]);
			/** 下载完整备份（含全部机器人凭据，JS 内生成 Blob，不经服务端额外接口）。 */
			const exportBackup = (0, react.useCallback)(async () => {
				if (busy) return;
				setBusy(true);
				setError(null);
				setNotice(null);
				try {
					const backup = await rpcCall(MANAGER_RPC_ENDPOINT, MANAGER_METHODS.backupExport, {}, 3e4);
					const stamp = new Date().toISOString().replace(/[:.]/g, "-");
					const filename = `qqbot-ultra-backup-${stamp}.json`;
					const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json;charset=utf-8" });
					const url = URL.createObjectURL(blob);
					const link = document.createElement("a");
					link.href = url;
					link.download = filename;
					link.style.display = "none";
					document.body.appendChild(link);
					link.click();
					link.remove();
					setTimeout(() => URL.revokeObjectURL(url), 1000);
					setNotice(`已导出备份：${filename}。文件包含所有机器人的 AppSecret，请只保存在可信的本机，不要上传或分享。`);
				}
				catch (cause) {
					setError(cause instanceof Error ? cause.message : String(cause));
				}
				finally {
					setBusy(false);
				}
			}, [busy]);
			/** 读取用户选择的备份文件 → 预检格式 → 确认 → 覆盖导入 → 刷新列表。 */
			const importBackup = (0, react.useCallback)(async (event) => {
				const input = event.currentTarget;
				const file = input?.files && input.files[0];
				if (input) input.value = "";
				if (!file || busy) return;
				setBusy(true);
				setError(null);
				setNotice(null);
				try {
					if (file.size > 4 * 1024 * 1024) throw new Error("备份文件过大（上限 4 MB）");
					let backup;
					try {
						backup = JSON.parse(await file.text());
					}
					catch {
						throw new Error("备份文件不是有效的 JSON");
					}
					if (!backup || typeof backup !== "object" || backup.format !== "qqbot-ultra-backup") throw new Error("不是 QQBot Ultra 备份文件");
					if (backup.version !== 1) throw new Error(`不支持的备份版本：${String(backup.version)}`);
					const count = 1 + (Array.isArray(backup.bots) ? backup.bots.length : 0);
					// [v0.52-bugfix] 原生浏览器确认改为自定义确认弹窗
					const confirmed = await confirmDlg.ask(`将用备份覆盖当前全部机器人、凭据和设置（共 ${count} 台，含主机器人），恢复期间机器人会短暂重连。确定继续吗？`);
					if (!confirmed) return;
					const body = await rpcCall(MANAGER_RPC_ENDPOINT, MANAGER_METHODS.backupImport, { backup }, 3e4);
					await refreshActiveBot();
					const failed = Array.isArray(body?.failed) ? body.failed : [];
					if (failed.length > 0) setNotice(`已恢复 ${body?.total ?? count} 台机器人，其中 ${failed.length} 台未能连接：${failed.map((item) => `${item.name || item.appId}（${item.error || "未知错误"}）`).join("；")}`);
					else setNotice(`已恢复 ${body?.total ?? count} 台机器人及其配置，主机器人正在重连。`);
				}
				catch (cause) {
					setError(cause instanceof Error ? cause.message : String(cause));
				}
				finally {
					setBusy(false);
				}
			}, [busy]);
			/** 等待插件真的完成一次重载：对比服务端 generation，容忍重载期间的 RPC 错误。 */
			const waitForManagerReload = (0, react.useCallback)(async (previousGeneration) => {
				const deadline = Date.now() + 2e4;
				while (Date.now() < deadline) {
					try {
						const body = await rpcCall(MANAGER_RPC_ENDPOINT, MANAGER_METHODS.list, {}, 2000);
						if (body && body.ok === false) throw new Error(rpcBodyError(body, "读取机器人列表失败"));
						if (!previousGeneration || (body?.generation && body.generation !== previousGeneration))
							return body;
					}
					catch (cause) {
						const code = cause?.code;
						const retryable = code === RPC_ERROR_CODES.pluginReloading
							|| code === RPC_ERROR_CODES.routeMissing
							|| code === "transport/timeout"
							|| code === "transport/network"
							|| code === "client/no-connection";
						if (!retryable)
							throw cause;
					}
					await new Promise((resolve) => setTimeout(resolve, 500));
				}
				throw new Error("插件重载确认超时，请刷新页面核对机器人列表。");
			}, []);
			const run = (0, react.useCallback)((method, payload) => {
				setBusy(true);
				setError(null);
				return rpcCall(MANAGER_RPC_ENDPOINT, method, payload).then((body) => {
					if (body && body.ok === false) throw new Error(rpcBodyError(body, "操作失败"));
					return refreshActiveBot();
				}).then(() => {
					setName("");
					setAppId("");
					setAppSecret("");
				}).catch((cause) => {
					setError(cause instanceof Error ? cause.message : String(cause));
				}).finally(() => {
					setBusy(false);
				});
			}, []);
			const add = (0, react.useCallback)(async (event) => {
				event.preventDefault();
				if (busy || !appId.trim() || !appSecret.trim()) return;
				setBusy(true);
				setError(null);
				setNotice(null);
				try {
					const body = await rpcCall(MANAGER_RPC_ENDPOINT, MANAGER_METHODS.add, {
						appId: appId.trim(),
						appSecret: appSecret.trim(),
						name: name.trim()
					});
					if (body && body.ok === false) throw new Error(rpcBodyError(body, "添加机器人失败"));
					// 保存成功即反馈：不等待 fiber 级重载（HMR 语义不通过配置/注释触发运行中插件替换），只刷新列表。
					setName("");
					setAppId("");
					setAppSecret("");
					setNotice("已保存，机器人已连接，列表已刷新。");
					await refreshActiveBot();
				}
				catch (cause) {
					setError(cause instanceof Error ? cause.message : String(cause));
				}
				finally {
					setBusy(false);
				}
			}, [busy, appId, appSecret, name, waitForManagerReload]);
			const statusOf = (bot) => {
				const status = bot.status;
				if (status === "connected" || status === "online") return { tone: "connected", word: "在线" };
				if (status === "connecting" || status === "resuming" || status === "starting") return { tone: "connecting", word: "连接中" };
				return { tone: "disconnected", word: "离线" };
			};
			const rows = bots.map((bot) => {
				const status = statusOf(bot);
				const isActive = bot.appId === activeAppId;
				const isRenaming = renaming?.appId === bot.appId;
				return (0, react.createElement)("li", {
					key: bot.appId,
					className: `imqb-botRow${isActive ? " imqb-botRow--active" : ""}`
				}, (0, react.createElement)("span", { className: "imqb-botRowIcon" }, (0, react.createElement)(QqBotSidebarIcon, { size: 18 })), (0, react.createElement)("div", {
					className: "imqb-botRowMeta"
				}, (0, react.createElement)("div", { className: "imqb-botRowName" }, bot.name || (bot.isPrimary ? "主机器人" : "QQ 机器人"), bot.isPrimary ? (0, react.createElement)("span", { className: "imqb-botRowBadge" }, "主机器人") : null), (0, react.createElement)("span", {
					className: "imqb-botRowAppId"
				}, bot.appId)), (0, react.createElement)("span", {
					className: `imqb-botStatus imqb-botStatus--${status.tone}`
				}, (0, react.createElement)("span", { className: "imqb-botStatusDot" }), status.word), isRenaming ? (0, react.createElement)("div", {
					className: "imqb-botRename"
				}, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
					className: "imqb-botRenameInput",
					value: renameValue,
					disabled: busy,
					placeholder: "输入新名称",
					onChange: (event) => setRenameValue(event.currentTarget.value),
					onKeyDown: (event) => {
						if (event.key === "Enter") {
							event.preventDefault();
							void saveRename(bot);
						}
						if (event.key === "Escape") {
							setRenaming(null);
							setRenameValue("");
						}
					}
				}), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "primary",
					size: "sm",
					disabled: busy || !renameValue.trim(),
					onClick: () => void saveRename(bot)
				}, "保存"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "ghost",
					size: "sm",
					disabled: busy,
					onClick: () => {
						setRenaming(null);
						setRenameValue("");
					}
				}, "取消")) : (0, react.createElement)("div", {
					className: "imqb-botRowActions"
				}, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "ghost",
					size: "sm",
					disabled: busy,
					onClick: () => {
						setRenaming({ appId: bot.appId });
						setRenameValue(bot.name || "");
					}
				}, "重命名"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: isActive ? "ghost" : "outline",
					size: "sm",
					disabled: busy || isActive,
					onClick: () => run(MANAGER_METHODS.select, { appId: bot.appId })
				}, isActive ? "当前" : "选择"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "ghost",
					size: "sm",
					disabled: busy || bot.isPrimary === true,
					onClick: () => setPendingRemove(bot)
				}, "删除")));
			});
			const backupSection = (0, react.createElement)("div", { className: "imqb-botBackup" }, (0, react.createElement)("h4", { className: "imqb-botModalSectionTitle" }, "备份与导入"), (0, react.createElement)("p", { className: "imqb-botModalHint" }, "备份包含全部机器人（含主机器人）的配置和 AppSecret，可完整恢复多机器人设置。请只保存在可信的本机，不要上传网盘或分享给他人。导入会覆盖当前全部机器人、凭据和设置，机器人会短暂重连。"), (0, react.createElement)("div", { className: "imqb-botBackupActions" }, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "outline",
				size: "sm",
				disabled: busy,
				onClick: () => void exportBackup()
			}, "导出备份"), (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "outline",
				size: "sm",
				disabled: busy,
				onClick: () => backupInputRef.current?.click()
			}, "导入备份"), (0, react.createElement)("input", {
				ref: backupInputRef,
				type: "file",
				accept: ".json,application/json",
				"aria-label": "选择 QQBot Ultra 备份文件",
				style: { display: "none" },
				onChange: importBackup
			})));
			const body = (0, react.createElement)("div", {
				className: "imqb-botModalBody"
			}, (0, react.createElement)("h4", { className: "imqb-botModalSectionTitle" }, "机器人列表"), (0, react.createElement)("p", {
				className: "imqb-botModalHint"
			}, "所有机器人同时在线。选择其中一个，下面的设置面板即配置该机器人。"), loading ? (0, react.createElement)("p", {
				className: "imqb-botModalHint",
				role: "status"
			}, "正在刷新列表…") : null, bots.length === 0 ? (0, react.createElement)("p", {
				className: "imqb-botModalHint"
			}, "暂无机器人，可在下方添加。") : (0, react.createElement)("ul", { className: "imqb-botList" }, rows), error !== null ? (0, react.createElement)("p", {
				className: "imqb-botModalError",
				role: "alert"
			}, error) : null, notice !== null ? (0, react.createElement)("p", {
				className: "imqb-botModalHint",
				role: "status"
			}, notice) : null,
			// [v0.52-bugfix] 删除机器人原先无确认直接执行；改为列表内联确认条，避免与外层弹窗叠放遮挡
			pendingRemove ? (0, react.createElement)("div", { style: { margin: "8px 0", padding: "10px 12px", border: "1px solid rgba(220,38,38,0.35)", borderRadius: "8px" }, role: "alert" },
				(0, react.createElement)("p", { style: { margin: "0 0 8px", fontSize: "13px" } }, `确认删除机器人「${pendingRemove.name || pendingRemove.appId}」（${pendingRemove.appId}）？删除后本地保存的绑定配置将被移除。`),
				(0, react.createElement)("div", { className: "imqb-row" },
					(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { variant: "ghost", size: "sm", disabled: busy, onClick: () => setPendingRemove(null) }, "取消"),
					(0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, { variant: "primary", size: "sm", disabled: busy, onClick: () => { const target = pendingRemove; setPendingRemove(null); void run(MANAGER_METHODS.remove, { appId: target.appId }); } }, "确认删除"))) : null, (0, react.createElement)("form", {
				className: "imqb-botAddForm",
				onSubmit: add,
				noValidate: true,
				"aria-busy": busy
			}, (0, react.createElement)("h4", { className: "imqb-botModalSectionTitle" }, "添加机器人"), (0, react.createElement)("div", { className: "imqb-botAddRow" }, (0, react.createElement)("label", {
				className: "imqb-field"
			}, "名称", (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
				value: name,
				disabled: busy,
				placeholder: "例如：工作号",
				onChange: (event) => setName(event.currentTarget.value)
			})), (0, react.createElement)("label", {
				className: "imqb-field"
			}, "AppID", (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
				value: appId,
				disabled: busy,
				placeholder: "QQ 机器人 AppID",
				autoComplete: "off",
				spellCheck: false,
				onChange: (event) => setAppId(event.currentTarget.value)
			})), (0, react.createElement)("label", {
				className: "imqb-field"
			}, "AppSecret", (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Input, {
				type: "password",
				value: appSecret,
				disabled: busy,
				placeholder: "QQ 机器人 AppSecret",
				autoComplete: "new-password",
				onChange: (event) => setAppSecret(event.currentTarget.value)
			}))), (0, react.createElement)("div", null, (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				type: "submit",
				variant: "primary",
				size: "sm",
				disabled: busy || !appId.trim() || !appSecret.trim()
			}, busy ? "处理中…" : "添加并连接"))), backupSection);
			return (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Modal, {
				open: true,
				title: "管理 QQ 机器人",
				closeLabel: "关闭",
				className: "imqb-botModal",
				description: "添加多个机器人后它们会同时在线；选择其一作为当前设置对象。",
				onClose: () => {
					if (!busy) onClose();
				},
				children: (0, react.createElement)(react.Fragment, null, body, confirmDlg.node),
				footer: (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
					variant: "ghost",
					size: "sm",
					disabled: busy,
					onClick: onClose
				}, "完成")
			});
		}
		/** v0.46.0：主题与色彩设置（即时生效、本地记忆；默认经典 + 蓝绿）。 */
		function AppearancePanel({ uiTheme = "classic", uiAccent = "teal", onUiThemeChange, onUiAccentChange } = {}) {
			const isClassicTheme = uiTheme === "classic";
			const paletteItems = isClassicTheme ? UI_ACCENTS.filter((item) => UI_CLASSIC_ACCENT_IDS.includes(item.id)) : UI_ACCENTS;
			const themeCards = UI_THEMES.map((item) => (0, react.createElement)("button", {
				key: item.id,
				type: "button",
				role: "radio",
				"aria-checked": uiTheme === item.id,
				className: "imqb-appearance-theme" + (uiTheme === item.id ? " is-active" : ""),
				"data-ui-theme-option": item.id,
				onClick: () => { if (typeof onUiThemeChange === "function") onUiThemeChange(item.id); }
			}, (0, react.createElement)("span", { className: "imqb-appearance-theme-top" },
				(0, react.createElement)("span", { className: "imqb-appearance-theme-name" }, item.label),
				(0, react.createElement)("span", { className: "imqb-appearance-theme-badge" }, item.badge),
				(0, react.createElement)("span", { className: "imqb-appearance-radio", "aria-hidden": true })),
			(0, react.createElement)("span", { className: "imqb-appearance-theme-desc" }, item.desc),
			(0, react.createElement)("span", {
				className: "imqb-appearance-preview " + (item.id === "glow" ? "is-glow" : "is-classic"),
				"aria-hidden": true
			}, (0, react.createElement)("span", { className: "imqb-appearance-preview-tabs" },
				(0, react.createElement)("i"), (0, react.createElement)("i"), (0, react.createElement)("i")),
			(0, react.createElement)("span", { className: "imqb-appearance-preview-card" },
				(0, react.createElement)("i", { className: "imqb-appearance-preview-title" }),
				(0, react.createElement)("i", { className: "imqb-appearance-preview-line" }),
				(0, react.createElement)("i", { className: "imqb-appearance-preview-line is-short" }),
				(0, react.createElement)("span", { className: "imqb-appearance-preview-chips" },
					(0, react.createElement)("i"), (0, react.createElement)("i"), (0, react.createElement)("i"))))));
			const accentCards = paletteItems.map((item) => (0, react.createElement)("button", {
				key: item.id,
				type: "button",
				role: "radio",
				"aria-checked": uiAccent === item.id,
				className: "imqb-appearance-color" + (uiAccent === item.id ? " is-active" : ""),
				"data-ui-accent-option": item.id,
				onClick: () => { if (typeof onUiAccentChange === "function") onUiAccentChange(item.id); }
			}, (0, react.createElement)("span", {
				className: "imqb-appearance-swatch",
				style: { background: "linear-gradient(135deg," + (isClassicTheme ? (item.classicColors || item.colors) : item.colors).join(",") + ")" },
				"aria-hidden": true
			}), (0, react.createElement)("span", { className: "imqb-appearance-color-copy" },
				(0, react.createElement)("span", { className: "imqb-appearance-color-name" }, item.label),
				(0, react.createElement)("span", { className: "imqb-appearance-color-desc" }, item.desc)),
			(0, react.createElement)("span", { className: "imqb-appearance-radio", "aria-hidden": true })));
			return (0, react.createElement)("div", { className: "imqb-appearance" },
				(0, react.createElement)("div", { className: "imqb-subblock" },
					(0, react.createElement)("div", { className: "imqb-subblock-title" }, "界面主题"),
					(0, react.createElement)("div", { className: "imqb-appearance-themes", role: "radiogroup", "aria-label": "界面主题" }, ...themeCards),
					(0, react.createElement)("p", { className: "imqb-cfg-hint" }, "默认使用「经典」；选择「流光溢彩」后立即生效并自动记住，不改动机器人配置，也不需要点底部保存。")),
				(0, react.createElement)("div", { className: "imqb-subblock" },
					(0, react.createElement)("div", { className: "imqb-subblock-title" }, "主题色彩"),
					(0, react.createElement)("div", { className: "imqb-appearance-colors", role: "radiogroup", "aria-label": "主题色彩" }, ...accentCards),
					(0, react.createElement)("p", { className: "imqb-cfg-hint" }, isClassicTheme
						? "经典主题保留原有 4 套配色（蓝绿 / 海蓝 / 薄荷 / 冰川），界面样式与以前一致。"
						: "共 " + UI_ACCENTS.length + " 套完整色系，每套都包含主色、亮色、容器色、容器文字色、描边色与悬停光晕；选中栏目、开关、保存按钮、输入框聚焦和悬停柔光都会跟随当前色系。")));
		}
		function QQBotView({ uiTheme = "classic", uiAccent = "teal", onUiThemeChange, onUiAccentChange } = {}) {
			const { state } = useBindState();
			const appId = state?.phase === "bound" ? state.appId : null;
			// [v0.52-bugfix-P1] 记录当前选中的是否为副机器人：副机器人视图下不得展示/操作主号绑定面板，
			// 否则在副机器人页面点「解绑」会误删主机器人 profile 凭据。
			const activeBotSnap = useActiveBot();
			const managerAppId = managerAppIdOf(activeBotSnap);
			const activeKey = managerAppId ?? "primary";
			const [activeTheme, setActiveTheme] = (0, react.useState)("access");
			const rootRef = (0, react.useRef)(null);
			const selectTheme = (0, react.useCallback)((id) => {
				setActiveTheme(id);
				const scroller = rootRef.current?.closest(".imqb-pluginPage");
				if (scroller && typeof scroller.scrollTo === "function") scroller.scrollTo({ top: 0, behavior: "auto" });
			}, []);
			const jumpTo = (0, react.useCallback)((theme, section) => {
				setActiveTheme(theme);
				setTimeout(() => {
					const root = rootRef.current;
					if (!root) return;
					const targetRoot = root.querySelector(`[data-theme-id="imqb-theme-${theme}"], [data-theme-id="${theme}"]`);
					if (!targetRoot) return;
					let target = targetRoot;
					if (section) {
						const titles = Array.from(targetRoot.querySelectorAll(".imqb-subblock-title"));
						const el = titles.find((node) => (node.textContent || "").includes(section));
						if (el) target = el.closest(".imqb-subblock") || el;
					}
					if (typeof target.scrollIntoView === "function") target.scrollIntoView({ behavior: "smooth", block: "center" });
					target.classList.add("imqb-search-flash");
					setTimeout(() => target.classList.remove("imqb-search-flash"), 1900);
				}, 180);
			}, []);
			// v0.46.0：流光主题下，指针坐标实时写入卡片/栏目的 --mx/--my，驱动仅边缘的蓝绿流光
			// v0.47.0：切换栏目后把当前栏目滚到横向导航中间，避免选中项在滚动条外
			(0, react.useEffect)(() => {
				const nav = rootRef.current?.querySelector(".imqb-quicknav");
				const activeBtn = nav?.querySelector(".imqb-quicknav-btn.is-active");
				if (!nav || !activeBtn) return;
				const targetLeft = activeBtn.offsetLeft - (nav.clientWidth - activeBtn.clientWidth) / 2;
				nav.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
			}, [activeTheme]);
			(0, react.useEffect)(() => {
				if (uiTheme !== "glow") return;
				const root = rootRef.current;
				if (!root) return;
				const handleMove = (event) => {
					const target = event.target instanceof Element ? event.target.closest(".imqb-theme, .imqb-quicknav-btn") : null;
					if (!target || !root.contains(target)) return;
					const rect = target.getBoundingClientRect();
					target.style.setProperty("--mx", (event.clientX - rect.left) + "px");
					target.style.setProperty("--my", (event.clientY - rect.top) + "px");
				};
				root.addEventListener("pointermove", handleMove);
				return () => root.removeEventListener("pointermove", handleMove);
			}, [uiTheme]);
			return (0, react.createElement)("div", {
				className: "imqb-themes",
				ref: rootRef,
				"data-ui-theme": uiTheme,
				"data-ui-accent": uiAccent
			}, (0, react.createElement)("nav", {
				className: "imqb-quicknav imqb-section-tabs",
				"aria-label": "设置栏目"
			}, ...QQ_THEME_NAV.map((item) => (0, react.createElement)("button", {
				key: item.id,
				type: "button",
				className: "imqb-quicknav-btn" + (activeTheme === item.id ? " is-active" : ""),
				"aria-current": activeTheme === item.id ? "page" : void 0,
				"data-tab-theme": item.id,
				onClick: () => selectTheme(item.id)
			}, item.label)), (0, react.createElement)("span", { className: "imqb-theme-collapse-tools", key: "__collapse_tools" },
				(0, react.createElement)("button", {
					type: "button",
					className: "imqb-theme-collapse-all",
					"data-theme-collapse": "all",
					title: "折叠全部设置模块",
					onClick: () => {
						try {
							if (typeof window !== "undefined") {
								for (const themeId of QQ_THEME_IDS) window.localStorage.setItem("imqb-theme-collapsed:" + themeId, "1");
								window.dispatchEvent(new CustomEvent("imqb-theme-collapse", { detail: { all: true, collapsed: true } }));
							}
						} catch { /* ignore */ }
					}
				}, "全部折叠"), (0, react.createElement)("button", {
					type: "button",
					className: "imqb-theme-collapse-all",
					"data-theme-collapse": "none",
					title: "展开全部设置模块",
					onClick: () => {
						try {
							if (typeof window !== "undefined") {
								for (const themeId of QQ_THEME_IDS) window.localStorage.setItem("imqb-theme-collapsed:" + themeId, "0");
								window.dispatchEvent(new CustomEvent("imqb-theme-collapse", { detail: { all: true, collapsed: false } }));
							}
						} catch { /* ignore */ }
					}
				}, "全部展开"))), (0, react.createElement)(ModTabsBar, { activeTheme, onSelect: selectTheme }), (0, react.createElement)(SettingsSearch, {
				rootRef,
				onJumpTheme: jumpTo
			}), activeTheme === "deps" ? null : (0, react.createElement)(DependencyStatusBar, {
				key: "deps-status-bar",
				appId: appId ?? void 0,
				onOpen: selectTheme
			}), activeTheme === "access" ? (0, react.createElement)(ThemeSection, {
				key: "access",
				id: "imqb-theme-access",
				title: "接入与绑定",
				summary: "扫码或手动填写凭据、连接状态、更换凭据与解绑"
			}, managerAppId !== null ? (0, react.createElement)("div", {
				className: "imqb-cfg-hint",
				"data-bind-guard": "subbot",
				role: "note"
			}, "当前正在管理副机器人（AppID：" + managerAppId + "）。「接入与绑定」仅用于主机器人凭据的扫码 / 手动绑定与解绑，副机器人拥有自己独立的配置与凭据，不在此处显示也不会受此处解绑影响。如需修改主机器人凭据，请先切换到「主机器人」。") : (0, react.createElement)(BindPanelBody), (0, react.createElement)("p", {
				className: "imqb-cfg-hint"
			}, "多机器人：点击页面顶部「切换机器人」，可添加、选择、重命名或删除机器人；整机备份导出 / 导入（含凭据，请妥善保管）已集中到最后一个「备份和恢复」栏目。")) : null, activeTheme === "appearance" ? (0, react.createElement)(ThemeSection, {
				key: "appearance",
				id: "imqb-theme-appearance",
				title: "主题与色彩",
				summary: "界面主题（经典默认 / 流光溢彩）与 " + UI_ACCENTS.length + " 套完整主题色彩"
			}, (0, react.createElement)(AppearancePanel, {
				uiTheme,
				uiAccent,
				onUiThemeChange,
				onUiAccentChange
			})) : null, (0, react.createElement)(ConfigPanel, {
				key: activeKey + ":" + (appId === null ? "unbound" : "bound:" + appId),
				appId,
				bindPhase: state?.phase,
				activeTheme,
				onOpenTheme: selectTheme
			}));
		}
		/** 主面板页面：完整视图包一层滚动留白容器（plugins.detail.actions 的跳转目标） */
		function QQBotPage() {
			// v0.54.0：模组样式在页面挂载时即安装（供模组选项卡标题角标等公共界面使用），并订阅模组贡献以实时应用模组主题色
			useModsUiStyles();
			const activeBot = useActiveBot();
			const modsSnap = useModContributions();
			const modsThemeVars = modsSnap.effective.activeTheme && modsSnap.effective.activeTheme.vars ? modsSnap.effective.activeTheme.vars : null;
			const [uiTheme, setUiTheme] = (0, react.useState)(() => readUiStoredValue(UI_THEME_STORAGE_KEY, UI_THEMES.map((item) => item.id), "classic"));
			const [uiAccent, setUiAccent] = (0, react.useState)(() => readUiStoredValue(UI_ACCENT_STORAGE_KEY, UI_ACCENTS.map((item) => item.id), "teal"));
			(0, react.useEffect)(() => {
				writeUiStoredValue(UI_THEME_STORAGE_KEY, uiTheme);
			}, [uiTheme]);
			(0, react.useEffect)(() => {
				writeUiStoredValue(UI_ACCENT_STORAGE_KEY, uiAccent);
			}, [uiAccent]);
			const effectiveAccent = resolveUiAccent(uiTheme, uiAccent);
			const accentVars = uiTheme === "glow" ? uiAccentCssVars(effectiveAccent) : { "--imqb-halo-rgb": findUiAccent(effectiveAccent).tokens.haloRgb };
			return (0, react.createElement)("div", {
				className: "imqb-pluginPage",
				"data-ui-theme": uiTheme,
				"data-ui-accent": effectiveAccent,
				style: modsThemeVars ? { ...accentVars, ...modsThemeVars } : accentVars
			}, (0, react.createElement)("div", { className: "imqb-pluginPageContent" }, (0, react.createElement)(BotSwitcher), (0, react.createElement)(QQBotView, {
				key: activeBot.activeAppId ?? "primary",
				uiTheme,
				uiAccent: effectiveAccent,
				onUiThemeChange: setUiTheme,
				onUiAccentChange: setUiAccent
			})));
		}
		/** 左侧栏入口图标（宿主传入 size：展开 18 / 收起 16；currentColor 跟随侧栏配色与选中态） */
		function QqBotSidebarIcon({ size = 16 }) {
			return (0, react.createElement)("svg", {
				width: size,
				height: size,
				viewBox: "0 0 24 24",
				fill: "none",
				"aria-hidden": true
			}, (0, react.createElement)("path", {
				d: QQ_BOT_LOGO_PATH,
				fill: "currentColor"
			}));
		}
		/** 侧栏 Start 页引导图标（currentColor 跟随宿主容器配色，明暗主题自适应） */
		function BindGuideIcon() {
			return (0, react.createElement)("svg", {
				width: 24,
				height: 24,
				viewBox: "0 0 24 24",
				fill: "none",
				"aria-hidden": true
			}, (0, react.createElement)("path", {
				d: "M9.50039 11.1504C9.96983 11.1504 10.3504 11.5309 10.3504 12.0004V14.0004C10.3504 14.4698 9.96983 14.8504 9.50039 14.8504C9.03095 14.8504 8.65039 14.4698 8.65039 14.0004V12.0004C8.65039 11.5309 9.03095 11.1504 9.50039 11.1504Z",
				fill: "currentColor"
			}), (0, react.createElement)("path", {
				d: "M14.5004 11.1504C14.9698 11.1504 15.3504 11.5309 15.3504 12.0004V14.0004C15.3504 14.4698 14.9698 14.8504 14.5004 14.8504C14.0309 14.8504 13.6504 14.4698 13.6504 14.0004V12.0004C13.6504 11.5309 14.0309 11.1504 14.5004 11.1504Z",
				fill: "currentColor"
			}), (0, react.createElement)("path", {
				fillRule: "evenodd",
				clipRule: "evenodd",
				d: "M12.8504 5.3109C13.5299 4.99138 14.0004 4.30063 14.0004 3.5C14.0004 2.39543 13.1049 1.5 12.0004 1.5C10.8958 1.5 10.0004 2.39543 10.0004 3.5C10.0004 4.30065 10.4708 4.99141 11.1504 5.31092V6.18851C6.38487 6.61795 2.65039 10.6231 2.65039 15.5004V17.0004C2.65039 19.679 4.82181 21.8504 7.50039 21.8504H16.5004C19.179 21.8504 21.3504 19.679 21.3504 17.0004V15.5004C21.3504 10.6231 17.6159 6.61795 12.8504 6.18851V5.3109ZM12.0004 7.85039C7.77541 7.85039 4.35039 11.2754 4.35039 15.5004V17.0004C4.35039 18.7401 5.76069 20.1504 7.50039 20.1504H16.5004C18.2401 20.1504 19.6504 18.7401 19.6504 17.0004V15.5004C19.6504 11.2754 16.2254 7.85039 12.0004 7.85039Z",
				fill: "currentColor"
			}));
		}
		/** 插件详情「设置」按钮：仅在本包的 bundle / 组件行详情页渲染，其他插件不显示。
		*  样式走宿主统一 Button 原语（与详情页自身的更新/卸载按钮同规格）。 */
		function OpenQqBotAction({ subject, packageName, onOpen }) {
			if (subject?.kind !== "bundle" && subject?.kind !== "row") return null;
			if (subject.pkg?.name !== packageName) return null;
			if (subject.kind === "row" && subject.row?.moduleName !== packageName) return null;
			return (0, react.createElement)(_deepseek_ai_dsh_client_ui_primitives.Button, {
				variant: "outline",
				size: "sm",
				onClick: onOpen
			}, "设置");
		}
		//#endregion
		//#region src/client/seats.ts
		/** 侧栏 Tab 类型（ui-sidebar-right 契约的局部投影） */
		const TAB_KIND = "qqbot-bind";
		/** 席位注册 key（Tab 类型 id，席位按其分发；只需全局唯一，与包名解耦） */
		const TAB_ID = "im-qqbot/bind";
		/** 本插件包名（插件详情页按其匹配来源包，只在对应详情页渲染操作按钮） */
		const PACKAGE_NAME = "dsh-qqbot-ultra";
		/** 主面板 id（layout.selectPanel 导航目标；keyed main 席位按其分发） */
		const IM_MAIN_PANEL_ID = "im-qqbot";
		/**
		* 装配全部席位。幂等性由调用方保证（apply 每次调用恰好一次）。
		*
		* @param ctx - 插件上下文（slots / sidebarRightTabs 已由 inject 声明在场）
		* @param dispose - 席位清理链（layout 子 fiber 自清理，不入链）
		*/
		function wireSeats(ctx, dispose) {
			const { slots } = ctx;
			const { sidebarRightTabs: tabs } = ctx;
			dispose.add(slots.inject("settings.section", () => slots.register({
				name: "settings.section",
				id: "qqbot",
				order: 7,
				label: "QQBot Ultra"
			}, QQBotView)));
			dispose.add(trySeat(() => slots.inject("settings.section.icon", () => slots.register({
				name: "settings.section.icon",
				id: "qqbot"
			}, QqBotSidebarIcon))));
			dispose.add(tabs.register({
				id: TAB_ID,
				kind: TAB_KIND,
				title: () => "QQBot Ultra 绑定",
				guide: [{
					id: "bind",
					order: 90,
				title: () => "QQBot Ultra 绑定",
					description: () => "扫码或手动填写，绑定 QQ 机器人",
					icon: BindGuideIcon
				}]
			}));
			dispose.add(slots.inject("sidebar.right.pane.tab", () => slots.register({
				name: "sidebar.right.pane.tab",
				key: TAB_ID
			}, BindPanelBody)));
			ctx.inject(["layout"], (pageCtx) => {
				const pageSlots = pageCtx.slots;
				const layout = hostLayout(pageCtx);
				const stopMain = pageSlots.inject("main", () => pageSlots.register({
					name: "main",
					key: IM_MAIN_PANEL_ID
				}, QQBotPage));
				const stopActions = pageSlots.inject("plugins.detail.actions", () => pageSlots.register({
					name: "plugins.detail.actions",
					id: "im-qqbot-open",
					order: 20,
					inject: () => ({
						packageName: PACKAGE_NAME,
						onOpen: () => layout.selectPanel(IM_MAIN_PANEL_ID)
					})
				}, OpenQqBotAction));
				const stopSidebar = pageSlots.inject("sidebar.panellist", () => pageSlots.register({
					name: "sidebar.panellist",
					id: IM_MAIN_PANEL_ID,
					order: 10,
				label: "QQBot Ultra"
				}, QqBotSidebarIcon));
				return () => {
					stopActions();
					stopSidebar();
					stopMain();
				};
			});
		}
		//#endregion
		//#region src/client/index.ts
		const name = "im-qqbot-client";
		const inject = [
			"slots",
			"sidebarRightTabs",
			"connection"
		];
		function apply(ctx) {
			setClientConnection(ctx.connection);
			const dispose = chain();
			ctx.effect(() => {
				const retainStyles = installBindPanelStyles();
				wireSeats(ctx, dispose);
				return () => {
					retainStyles();
					dispose.run();
				};
			}, "im-qqbot-client.seats");
		}
		//#endregion
		exports.apply = apply;
		exports.inject = inject;
		exports.name = name;
		return module.exports;
	}
});

//# sourceMappingURL=client.js.map
