# dsh-qqbot-ultra-skin

**dsh-qqbot-ultra 官方模组规范与生态开源仓库** — 模组格式（Mod Specification）、图标规范、新增选项卡规范、权限模型、JSON Schema、可直接导入的示例模组与模组模板。

> 主项目：[**xbydx/dsh-qqbot-ultra**](https://github.com/xbydx/dsh-qqbot-ultra) — 在 QQ 私聊和群聊里直接对话 DeepSeek Harness 的官方 Bot 插件。
> 本仓库与主项目同属 GitHub 账号 **`xbydx`**，LICENSE 与主项目一致（MIT）。

---

## 1. 模组生态介绍

`dsh-qqbot-ultra` 从 `v0.54.0` 起内置了完整的 **模组（Mod）体系 + 模组工坊（Workshop）**，让玩家不写插件代码也能安全地美化设置页、扩展主题色、增加轻量选项卡：

- **纯声明式模组**：以 `.zip` 压缩包分发，核心是根目录的 `mod.json` 和 `icons/`、`themes/`、`tabs/`、`assets/`、`docs/`、`locales/` 目录。**插件不会执行模组里的任何脚本**，压缩包内也禁止打包 `.js`、`.py`、`.sh`、`.exe` 或 HTML 文件。
- **完整的生命周期**：导入 zip → 预览模组信息与权限清单 → 用户确认安装并逐项授权 → 启用 / 停用 / 更新（同 ID）/ 历史版本回滚 / 卸载。
- **图标实时预览与自定义**：安装后在详情页可以看到模组图标预览，支持**替换本地图标文件**（带格式/尺寸/SVG 安全校验）、**单项开关**、**恢复模组原图/插件默认图标**，也可以一键「打开模组目录」手动改文件后点「重新读取目录文件」生效。
- **模组工坊（Workshop）**：玩家用大白话描述想要的模组 → 插件内置模板 `lib/extras/mods/templates/MOD_REQUEST.md` 离线生成标准《模组需求单》Markdown（含 mod.json 草案、权限与扩展点映射、图标规格、验收标准与给智能体的实现指令）→ 复制或下载 `.md` 发给编码智能体（或 QQ 对话框里的编码机器人）→ 拿回生成的 `.zip` 回插件导入！
- **不依赖联网与外部服务**：模组解析、校验、预览、安装、回滚与工坊需求单生成全部在本地完成，0 Token 消耗；插件设置页内置同源规范文档阅读器，还能一键导出本规范仓库 zip、示例模组 zip 和模板 zip。

---

## 2. 当前开源范围（Open-Source Scope）

以下范围**全部开源**，任何人都可以自由查看、修改、二次开发并参与贡献：

| 模块 | 开源位置 | 说明 |
| --- | --- | --- |
| 主项目 dsh-qqbot-ultra | `xbydx/dsh-qqbot-ultra`（已开源） | QQ 官方 Bot + DeepSeek Harness 插件完整源码 |
| 模组导入与扩展机制 | 主项目 `lib/extras/mods/` | zip 解析、安全校验、权限模型、安装/启停/更新/回滚/卸载、图标替换与单项开关、扩展点热生效 |
| 模组运行时 RPC 与设置页界面 | 主项目 `lib/extras/mods/rpc.js`、`lib/client.js` | `dsh-qqbot/mods` RPC 端点与「模组与工坊」独立设置页栏目 |
| 模组规范文档与 JSON Schema | 本仓库根目录（`MOD_SPEC.md`、`ICON_SPEC.md`、`TABS_SPEC.md`、`PERMISSIONS.md`、`mod.schema.json`） | 与插件内「模组规范」阅读器内嵌文档**同源** |
| 示例模组与模组模板 | 本仓库 `examples/`、`template/` | 2 个可直接导入的示例模组（源码目录 + 打包好的 `.zip`）及标准模板 |
| 模组需求单模板 | 主项目 `lib/extras/mods/templates/MOD_REQUEST.md` | 工坊生成《模组需求单》所用的 Markdown 模板 |

### 支持的扩展点（Extension Points）

| 扩展点（`contributes.*`） | 说明 | 必需权限 |
| --- | --- | --- |
| `icons` | 图标包：按槽位命名规范覆盖机器人头像、品牌图标、指定栏目角标、表情徽章；支持预览、单项开关、手动替换与恢复默认 | `icons.override` |
| `tabs` | 通过模组新增设置页选项卡（声明式 blocks：markdown / text / kv / notice / link(https) / setting） | `tabs.add` |
| `themes` | 新增/扩展主题色系（仅白名单 CSS 变量，点击「应用模组主题」后生效，可一键恢复默认） | `theme.extend` |
| `settings` | 模组自己的配置项（`string` / `number` / `boolean` / `select`，存储在模组独立 `settings.json`） | `settings.own` |
| `assets` | 静态资源包（图片、文本等资源，详情页可预览/导出） | `assets.read` |
| `storage.own`（目录配额权限） | 为模组分配专属独立存储目录 `mods-data/<id>/` | `storage.own` |

> **不在当前开源支持范围内**：执行任意 JavaScript/Python/Shell 代码的「代码模组」、修改插件核心配置（`cordis.patch.yml`）或跨机器人读写数据的能力。这是为了安全与可审计性刻意保留的设计边界。

---

## 3. 快速开始（3 分钟做出第一个模组）

### 方式 A：直接拿示例模组体验（最快）

1. 到本仓库 [`examples/`](./examples/) 下载两个打包好的 zip：
   - **`examples/starry-icon-pack-1.0.0.zip`** — 星光图标包示例：覆盖机器人头像、品牌图标、「模组与工坊」角标，并附赠一套主题色板；纯本地矢量图标，打开即见效果。
   - **`examples/hello-workshop-tab-1.0.0.zip`** — 新增选项卡示例：新增「星光手账」设置页选项卡，展示声明式文本/键值/提示块与 3 个可保存的模组独立配置项，同时扩展一套晨雾蓝主题。
2. 打开 dsh-qqbot-ultra 设置页 → 顶部栏目「**模组与工坊**」。
3. 点击「**导入模组**」，选择刚下载的 zip → 核对模组信息与权限勾选 → 点「**确认安装**」。
4. 效果立即可见：回到顶部机器人画廊能看到头像已替换；点顶部出现的模组选项卡按钮能进入模组新增页面。
5. 进入模组「**详情**」：可以尝试替换 `bot-avatar` 图标（选择本地 PNG/SVG/WebP）、关掉某一项覆盖开关、撤销某项权限、回滚版本或导出资源。

> 如果暂时没联网克隆本仓库也没关系：插件「模组与工坊」页面本身就内置了这两个示例模组和模板的离线下载按钮（与仓库同源），点击即可下载后直接导入！

### 方式 B：从模板复制改造成自己的模组

1. 复制本仓库的 [`template/`](./template/) 目录到你的工作目录，重命名为你的模组目录名。
2. 修改 `mod.json`：
   - 改 `id`（小写字母/数字/连字符，如 `mystar-pack`）、`name`、`author`、`description`；
   - 按需保留 `permissions` 与 `contributes`（模板展示了全部常用扩展点，不需要的部分连同对应权限一起删掉）；
   - 把你的 PNG/SVG/WebP 图标放进 `icons/` 并修改 `contributes.icons` 里的文件名。
3. 运行打包（确保 zip 根目录第一层就是 `mod.json`）：

   **Windows（PowerShell 7 / 自带 Compress-Archive）：**
   ```powershell
   # 进入 template 目录内部，把里面的文件打进 zip（不要只压缩外层文件夹）
   Compress-Archive -Path .\* -DestinationPath ..\my-mod-1.0.0.zip -Force
   ```

   **macOS / Linux：**
   ```bash
   (cd template && zip -r ../my-mod-1.0.0.zip mod.json icons themes tabs assets docs locales README.md)
   ```

   **Python 跨平台脚本（推荐，跨平台零依赖）：**
   ```python
   import os, zipfile
   src = 'template'
   out = 'my-mod-1.0.0.zip'
   with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
       for root, _, files in os.walk(src):
           for f in files:
               full = os.path.join(root, f)
               z.write(full, os.path.relpath(full, src).replace(os.sep, '/'))
   print('已生成', out)
   ```

4. 回到插件「模组与工坊 → 导入模组」选择该 zip 即可导入。

### 方式 C：让 AI 智能体帮你写模组（模组工坊）

在插件「模组与工坊 → 工坊」输入你的想法（例如「想要一套星空紫猫咪头像图标包，把机器人头像换成布偶猫，风格圆润可爱」）→ 点「生成模组需求单」→ 复制或下载 Markdown → 发给 Codex / Claude Code / 对话框里的编码智能体 → 让它产出 `.zip` 后回插件导入。

---

## 4. 安装方法与目录导航

### 环境要求
- 已安装并启用 **dsh-qqbot-ultra `>= 0.54.0`**（以 `mod.json` 中的 `minPluginVersion` 与实际插件版本校验为准）。

### 文档与目录导航

| 路径 | 内容 |
| --- | --- |
| `README.md` | 本文件：生态介绍、快速开始、安装与打包方法、开源范围与目录导航 |
| [`MOD_SPEC.md`](./MOD_SPEC.md) | 模组 zip 结构、`mod.json` 全字段规范、安全阈值、导入/更新/回滚生命周期 |
| [`mod.schema.json`](./mod.schema.json) | 机器可读的 JSON Schema（Draft 2020-12），用于 CI 或本地自动校验 `mod.json` |
| [`ICON_SPEC.md`](./ICON_SPEC.md) | 图标槽位、命名、尺寸、格式、SVG 安全规则、覆盖优先级与冲突处理 |
| [`TABS_SPEC.md`](./TABS_SPEC.md) | 新增选项卡 `contributes.tabs` 声明规范、6 种 blocks 类型与 `settings` 字段规范 |
| [`PERMISSIONS.md`](./PERMISSIONS.md) | 6 种权限含义与风险说明、扩展点-权限对应表、授权与撤销规则 |
| [`CONTRIBUTING.md`](./CONTRIBUTING.md) | 二次开发参与指南：如何提 Issue/PR、修改规范与插件内嵌文档同步要求、测试要求 |
| [`LICENSE`](./LICENSE) | MIT 许可证（与主项目一致） |
| `examples/starry-icon-pack/` + `.zip` | 示例 1：图标包模组（可直接导入） |
| `examples/hello-workshop-tab/` + `.zip` | 示例 2：新增选项卡 + 配置项 + 主题扩展模组（可直接导入） |
| `template/` | 模组模板目录（含 `mod.json`、示例图标与各标准子目录占位说明） |

---

## 5. 二次开发怎么参与？

欢迎从以下方向参与共建：

1. **制作并分享模组**：按 `MOD_SPEC.md` 制作原创图标包、主题、选项卡模组；在 Issue 区展示你的模组（附 zip 结构与截图），或提交到社区收录列表。
2. **完善规范与 Schema**：发现 `mod.schema.json` 与运行时校验行为不一致、文档歧义或缺少边界说明？直接修改对应文档/Schema 并提交 PR（注意同步要求见 `CONTRIBUTING.md`）。
3. **给插件贡献新扩展点/新槽位**：在主项目 `lib/extras/mods/constants.js` 扩展 `ICON_SLOTS` 或权限目录，同步更新本仓库规范文档与测试，跑通主项目全量回归测试后提交 PR。
4. **让工坊模板更好用**：改进主项目 `lib/extras/mods/templates/MOD_REQUEST.md`，让生成的《模组需求单》对各类编码智能体更友好、产出的模组一次通过率更高。

参与前请先阅读 [`CONTRIBUTING.md`](./CONTRIBUTING.md) 与 [`LICENSE`](./LICENSE)。
