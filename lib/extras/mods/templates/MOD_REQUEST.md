# 《模组需求单》：{{MOD_NAME}}

> 本需求单由 **dsh-qqbot-ultra · 模组工坊** 根据内置规范模板离线生成（不调用外部模型、不联网、0 Token 消耗），可直接整份复制给编码智能体（Codex / Claude Code / DeepSeek Harness 机器人 / 对话框 AI）按规范实现。

---

## 1. 模组基本信息

| 字段 | 值 |
| --- | --- |
| 模组 ID（`id`） | `{{MOD_ID}}` |
| 模组名称（`name`） | {{MOD_NAME}} |
| 初始版本（`version`） | `{{MOD_VERSION}}` |
| 作者（`author`） | {{AUTHOR}} |
| 最低插件版本（`minPluginVersion`） | `{{MIN_PLUGIN_VERSION}}`（即生成时 dsh-qqbot-ultra 当前版本） |
| 模组类型（`modType`） | {{MOD_TYPE_LABEL}} |
| 简介（`description`） | {{SUMMARY}} |

## 2. 需求描述与功能清单

### 2.1 玩家的原始想法（原话保留）

> {{USER_QUOTE}}

### 2.2 目标图标 / 目标功能说明

{{TARGETS_TEXT}}

### 2.3 拆解后的功能清单（必须逐项实现）

{{FEATURES_MD}}

## 3. 使用的扩展点与申请的权限

### 3.1 扩展点声明

{{EXTENSIONS_MD}}

### 3.2 权限申请清单（首次启用须由用户在设置页逐项授权，可随时撤销）

{{PERMISSIONS_MD}}

> 权限红线：只申请上表声明的权限，`mod.json` 的 `permissions` 字段与扩展点声明保持一一对应（例如声明了 `contributes.icons` 就必须申请 `icons.override`）；禁止申请清单以外的任何权限。

## 4. 目录结构、文件清单与 mod.json 草案

### 4.1 压缩包内目录结构（`mod.json` 必须在 zip 根目录第一层）

{{TREE_BLOCK}}

### 4.2 文件清单与要求

{{FILES_MD}}

### 4.3 `mod.json` 草案（请以此为基础补全细节后写入 zip 根目录）

```json
{{MOD_JSON_DRAFT}}
```

## 5. 图标 / 资源规格

{{ICON_SPECS_MD}}

通用硬性要求：

- 图标格式：`.png`、`.svg` 或 `.webp`；单张不超过 **2 MB**。
- PNG / WebP 尺寸允许 `16 ~ 1024 px`，推荐严格按上表推荐尺寸制作并使用透明背景。
- SVG 必须为**纯静态矢量 SVG**：禁止 `<script>`、`<foreignObject>`、任何 `on*=` 事件属性、`javascript:`、外部图片或外链字体引用（含 `http://` / `https://` 的 `href`）。
- 禁止在任何位置放入 `.js` / `.mjs` / `.cjs` / `.ts` / `.py` / `.sh` / `.bat` / `.ps1` / `.exe` / `.wasm` / `.html` 或嵌套 `.zip` 文件；模组压缩包内只允许声明式数据与静态资源。
- 不得引用外部 CDN 图片、在线字体或网络接口；所有素材随模组 zip 本地分发。

## 6. 验收标准

{{ACCEPTANCE_MD}}

## 7. 给智能体 / 开发者的实现指令（请严格执行）

{{AGENT_INSTRUCTIONS}}
