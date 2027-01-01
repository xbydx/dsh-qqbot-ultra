/**
 * dsh-qqbot-ultra 形态插件模板（客户端侧）
 *
 * 通过 <style id="qqfp-<id>"> 注入作用域 CSS，覆盖设置页外观；
 * 所有选择器必须以 .imqb- 或 [data-qqbot-] 开头，禁止使用全局标签选择器影响宿主其他界面。
 * 卸载/禁用本插件时移除 style 标签即可完全还原。
 */
const FORM_ID = 'compact-ops';
const STYLE_ID = `qqfp-${FORM_ID}`;

export const formCss = `
/* ── ${FORM_ID}：紧凑运维台（示例）── */
.imqb-settings-shell, .imqb-app { --qqfp-gap: 8px; }
.imqb-theme-card, .imqb-settings-card { border-radius: 12px; }
.imqb-theme { transition: box-shadow .18s ease, transform .18s ease; }
.imqb-theme:hover { transform: translateY(-1px); }

/* 强调指定栏目：通过 data 属性或按钮文本无法稳定匹配时，优先用 :has() 或运行时脚本标记 */
.imqb-quicknav-btn { letter-spacing: .01em; }

/* 紧凑密度：缩小卡片内边距（仅作用于设置页容器内的卡片） */
.imqb-settings-shell .imqb-theme-card { padding-top: 10px; padding-bottom: 10px; }
`;

function injectCss() {
  if (typeof document === 'undefined') return null;
  let el = document.getElementById(STYLE_ID);
  if (!el) {
    el = document.createElement('style');
    el.id = STYLE_ID;
    el.setAttribute('data-form-pack', FORM_ID);
    el.setAttribute('data-target', 'dsh-qqbot-ultra');
    document.head.appendChild(el);
  }
  el.textContent = formCss;
  return el;
}

function removeCss() {
  if (typeof document === 'undefined') return;
  document.getElementById(STYLE_ID)?.remove();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', injectCss, { once: true });
  else injectCss();
}

export function apply() { return injectCss(); }
export function uninstall() { removeCss(); }
export default { apply, uninstall, formCss, formId: FORM_ID };
