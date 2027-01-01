# TABS_SPEC.md — 通过模组新增设置页选项卡的声明规范

模组通过 `contributes.tabs` 新增设置页选项卡。新增选项卡需要申请 `tabs.add` 权限；如果选项卡内包含 `setting` 引用块，还需要同时声明 `contributes.settings` 并申请 `settings.own` 权限。

## 1. 顶层声明结构

`contributes.tabs` 是一个数组，每个元素结构如下：

| 字段 | 类型 | 必填 | 约束与说明 |
| --- | --- | --- | --- |
| `id` | string | 是 | 小写字母/数字/连字符，以字母或数字开头，长度 1~41 位（`^[a-z0-9][a-z0-9-]{0,40}$`），同一模组内不可重复 |
| `title` | string | 是 | 选项卡标题，1~20 个字符（显示在顶部导航栏） |
| `description` | string | 否 | 选项卡副标题/摘要说明，最多 200 字 |
| `blocks` | array | 是 | 声明式内容块数组，1~40 个元素，按顺序从上到下渲染 |

完整示例：

```json
{
  "id": "daily-note",
  "name": "每日便签",
  "version": "1.0.0",
  "author": "you",
  "description": "在设置页新增一个每日灵感与便签选项卡",
  "minPluginVersion": "0.54.0",
  "permissions": ["tabs.add", "settings.own"],
  "contributes": {
    "tabs": [
      {
        "id": "inspiration",
        "title": "每日便签",
        "description": "随手记录灵感的轻量卡片",
        "blocks": [
          { "type": "markdown", "content": "## 欢迎使用每日便签\n\n在这里调整你的便签展示偏好。" },
          { "type": "setting", "key": "titleText" },
          { "type": "setting", "key": "showFooter" },
          { "type": "kv", "items": [{ "label": "数据保存位置", "value": "模组独立 settings.json" }] }
        ]
      }
    ],
    "settings": {
      "title": "便签偏好",
      "fields": [
        { "key": "titleText", "label": "便签标题", "type": "string", "default": "今天也要加油鸭" },
        { "key": "showFooter", "label": "显示底部说明", "type": "boolean", "default": true }
      ]
    }
  }
}
```

模组导入并启用后，「每日便签」会作为一个独立的模组选项卡按钮出现在设置页顶部导航栏下方的「模组选项卡」栏中（点击进入该选项卡，带有与其他栏目一致的选中态、大圆角卡片与折叠支持，窄屏自动横向滚动不溢出）。

## 2. `blocks` 内容块类型（仅允许以下 6 种）

### 2.1 `markdown` — 富文本文案块

```json
{ "type": "markdown", "content": "## 标题\n\n- 要点一\n- 要点二\n\n**加粗重点**" }
```

- `content`：字符串，最长 8000 字。
- 渲染方式：插件**不使用 `dangerouslySetInnerHTML`**，只做纯文本段落与基础 Markdown 语法（标题、列表、粗体、行内代码）的 React 节点渲染，从机制上杜绝 XSS。

### 2.2 `text` — 纯文本段落

```json
{ "type": "text", "content": "这是一段普通说明文字，按换行分段显示。" }
```

### 2.3 `notice` — 提示条

```json
{ "type": "notice", "text": "小提示：所有修改即时保存到模组独立配置文件中。" }
```

### 2.4 `kv` — 键值信息表

```json
{ "type": "kv", "items": [{ "label": "作者", "value": "小明" }, { "label": "版本", "value": "1.0.0" }] }
```

- `items`：1~30 项，`label` 1~60 字，`value` 0~300 字。

### 2.5 `link` — 外部链接按钮

```json
{ "type": "link", "label": "查看规范文档", "url": "https://github.com/xbydx/dsh-qqbot-ultra-skin" }
```

- `url` **必须以 `https://` 开头**，其他协议（`http:`、`javascript:`、`data:`、`file:` 等）一律在导入校验时拒绝。
- 点击后以 `target="_blank"`、`rel="noopener noreferrer"` 在新窗口打开。

### 2.6 `setting` — 引用模组自有配置项

```json
{ "type": "setting", "key": "titleText" }
```

- `key` 必须在该模组 `contributes.settings.fields` 中真实存在，否则导入时报 `BLOCK_SETTING_REF`。
- 渲染控件取决于 `fields` 中对应字段的 `type`：
  - `boolean` → 开关行（Switch）
  - `string` → 单行文本输入框
  - `number` → 数字输入框（支持 `min` / `max` 边界校验）
  - `select` → 自定义下拉框（显示 `options[].label`，保存 `options[].value`）
- 修改后通过 `mods.setSetting` 保存到模组自己的 `<mods>/settings/<modId>.json`，绝不写入插件核心配置。若模组未启用或 `settings.own` 权限未授予，保存会被后端拒绝并提示原因。

## 3. `contributes.settings` 字段定义规范

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `key` | string | 是 | 配置键名，`^[a-zA-Z][a-zA-Z0-9]{0,40}$`，同一模组内不可重复 |
| `label` | string | 是 | 中文标签（1~60 字） |
| `type` | string | 是 | `string` / `number` / `boolean` / `select` 之一 |
| `default` | any | 否 | 默认值，类型必须与 `type` 匹配（未填时取各类型默认值） |
| `help` | string | 否 | 字段下方灰色说明文字（≤200 字） |
| `min` / `max` | number | 否 | 仅 `number` 类型有效的取值范围 |
| `options` | array | `select` 必填 | `{ "value": "...", "label": "..." }` 数组，非空 |

## 4. `themes/` 与 `tabs/` 目录的角色

- 声明式选项卡的数据**写在 `mod.json` 的 `contributes.tabs` 中**，不需要额外代码文件。
- zip 内可以额外放 `tabs/README.md`（该选项卡的设计说明）作为文档归档；规范允许 `tabs/` 目录存放 Markdown 文档，但运行时不读取执行 `tabs/` 下任何脚本。
- `themes/` 目录同理：主题色板以 `contributes.themes` 为准，`themes/*.json` 可作为可视化编辑备份存档。

## 5. 与主项目的多机器人隔离及安全边界

- 模组选项卡展示的是**设置页公共声明式界面**，其中的配置项属于模组自身（存于模组独立目录），不属于某个 QQ 机器人的聊天参数，因此不会、也不允许通过模组选项卡读写各机器人凭据、记忆、提示词或权限名单。
- 若需为某个机器人设置模型参数，请在主项目自带栏目中配置；模组机制只扩展外观、说明卡片与模组自治的小工具配置。
