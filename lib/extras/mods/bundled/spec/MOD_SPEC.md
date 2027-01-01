# MOD_SPEC.md — dsh-qqbot-ultra 模组格式完整规范（MOD_SPEC v1）

本文档定义 **dsh-qqbot-ultra** 模组（Mod）的分发格式 `.zip`、内部目录结构、`mod.json` 字段约束、大小/数量安全限制与生命周期规则。配套的机器可读 JSON Schema 为 [`mod.schema.json`](./mod.schema.json)（JSON Schema Draft 2020-12）。

---

## 1. 基本原则

1. **声明式模组（Declarative-only）**：模组只是一组声明数据、文本配置与静态资源文件的组合。插件不会执行模组中的任何脚本、命令或二进制代码。
2. **zip 根目录即模组根目录**：`mod.json` 必须直接位于 `.zip` 的第一层，不要多套一层文件夹（例如不要 `my-mod-1.0.0/mod.json`）。
3. **白名单目录**：压缩包内只允许 `mod.json`、可选的 `README.md` 以及 6 个允许的顶层目录，其他顶层文件或目录会在解压前被拒绝。
4. **完全离线自包含**：禁止依赖外部 CDN、在线图片、远程脚本或远程字体；所有运行所需的图标与资源都必须打包在 zip 内。
5. **与核心配置、多机器人数据隔离**：模组只写入插件自己的模组目录，不修改核心 `cordis.patch.yml`、机器人凭据、记忆或表情包数据目录。

---

## 2. 压缩包目录结构

```text
example-mod-1.0.0.zip        （zip 文件本身名字可自由命名，推荐 <id>-<version>.zip）
├── mod.json                 【必需】模组清单（JSON，UTF-8，≤ 256 KB）
├── README.md                【可选】模组说明（根目录唯一额外允许的文件）
├── icons/                   【可选】图标覆盖文件（png / svg / webp）
├── themes/                  【可选】主题色板 JSON 备份或说明（主题数据以 contributes.themes 为准）
├── tabs/                    【可选】选项卡文案说明文档（选项卡声明以 contributes.tabs 为准）
├── assets/                  【可选】静态资源文件（图片、文本、数据等，需在 contributes.assets 声明才能预览/导出）
├── docs/                    【可选】模组使用文档（.md 文件，可在详情页内查看）
└── locales/                 【可选】多语言文案（如 locales/zh-CN.json、locales/en-US.json）
```

### 2.1 允许的条目与忽略项

- **允许根文件**：`mod.json`、`README.md`。
- **允许根目录**：`icons/`、`themes/`、`tabs/`、`assets/`、`docs/`、`locales/`。
- **系统垃圾自动忽略（不解压、不报错）**：目录条目（以 `/` 结尾）、`__MACOSX/` 下的所有条目、任意位置的 `.DS_Store`。
- **严格拒绝的条目**：
  - 路径包含 `\`（反斜杠）、`\0`（空字节）、以 `/` 开头（绝对路径）、以盘符开头（如 `C:`）；
  - 任意路径段为 `..` 或 `.`，或包含空路径段（如 `icons//a.png`）；归一化后路径越界；
  - 符号链接条目（Unix external attrs 的 `S_IFLNK` 类型）；
  - 顶层不在白名单内的文件或目录（例如根目录下的 `index.js`、`script/`、`package.json`）；
  - 任意深度的黑名单扩展名：`.js` `.mjs` `.cjs` `.jsx` `.ts` `.tsx` `.mts` `.cts` `.py` `.pyc` `.pyo` `.pyw` `.rb` `.pl` `.php` `.lua` `.sh` `.bash` `.zsh` `.bat` `.cmd` `.ps1` `.psm1` `.vbs` `.vbe` `.wsf` `.hta` `.exe` `.msi` `.dll` `.so` `.dylib` `.wasm` `.com` `.scr` `.cpl` `.jar` `.class` `.apk` `.dmg` `.deb` `.rpm` `.zip` `.7z` `.rar` `.tar` `.gz` `.tgz` `.html` `.htm` `.xhtml` `.shtml`。

### 2.2 数量与体积安全阈值

| 限制项 | 上限值 | 超出后的行为 |
| --- | --- | --- |
| 上传的 zip 压缩包文件大小 | **40 MB**（`40 * 1024 * 1024` 字节） | 解压前直接拒绝 `ZIP_TOO_LARGE` |
| 解压后全部条目总未压缩体积 | **120 MB**（`120 * 1024 * 1024` 字节） | 在 `fflate` 解压过滤器阶段累加声明大小提前中断，并在解压后二次核验 `ZIP_BOMB` |
| 有效文件条目总数（不含目录与 macOS 垃圾文件） | **500 个** | 解压过滤器阶段拒绝 `TOO_MANY_FILES` |
| `mod.json` 大小 | **256 KB** | 拒绝 `MANIFEST_TOO_LARGE` |
| 单张图标大小 | **2 MB** | 拒绝 `ICON_TOO_LARGE` |
| 单个 asset 静态资源大小 | **20 MB** | 拒绝 `ASSET_TOO_LARGE` |
| 历史回滚快照保留数 | 每个模组最多 **3** 个最近版本快照 | 自动清理最旧快照，防止磁盘无限增长 |

---

## 3. `mod.json` 字段完整说明

`mod.json` 不允许出现本表与 `mod.schema.json` 以外的未知根字段（`additionalProperties: false`）。

| 字段 | 类型 | 必填 | 约束与说明 |
| --- | --- | --- | --- |
| `id` | string | 是 | 模组唯一标识。`^[a-z0-9][a-z0-9-]{1,62}$`（小写字母或数字开头，后跟小写字母/数字/连字符，总长 2~64 位）。同 id 再次导入视为**更新** |
| `name` | string | 是 | 模组显示名称，1~80 字 |
| `version` | string | 是 | 语义化版本 SemVer：`^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$`，例如 `1.0.0`、`1.2.0-beta.1` |
| `author` | string | 是 | 作者/组织名称，1~80 字 |
| `description` | string | 是 | 模组简介，1~500 字 |
| `minPluginVersion` | string | 是 | 要求的最低插件版本（SemVer）。若大于当前运行的 dsh-qqbot-ultra 版本（含插件版本），拒绝导入并提示 `MIN_PLUGIN_VERSION` |
| `permissions` | string[] | 是 | 申请的权限数组，只能取 `PERMISSIONS.md` 中的 6 个合法权限值，不允许重复元素；必须与 `contributes` 声明的扩展点保持一致 |
| `contributes` | object | 是 | 扩展点声明，至少包含 5 个可选扩展点（`icons`/`tabs`/`themes`/`settings`/`assets`）中的 **1 个非空项**；不能含这 5 个以外的键 |
| `license` | string | 否 | 许可证名称（如 `MIT`），≤40 字 |
| `keywords` | string[] | 否 | 关键词数组，最多 10 个，每个 ≤30 字 |
| `homepage` | string | 否 | 项目主页 URL，只允许 `https://` 开头，≤200 字 |

### 3.1 `contributes.icons`（图标包扩展）

对象结构：`{ "槽位名": "icons/文件名.扩展名" }`。槽位名与文件规范详见 [`ICON_SPEC.md`](./ICON_SPEC.md)。

```json
"icons": {
  "bot-avatar": "icons/bot-avatar.svg",
  "nav-mods": "icons/nav-mods.svg"
}
```

- 需要权限：`icons.override`。
- 路径必须在 `icons/` 目录下，扩展名为 `.png`、`.svg`、`.webp`。

### 3.2 `contributes.tabs`（新增设置页选项卡扩展）

数组，每项 `{ id, title, description?, blocks }`。完整声明格式、6 种内容块（`markdown`/`text`/`kv`/`notice`/`link`/`setting`）约束见 [`TABS_SPEC.md`](./TABS_SPEC.md)。

- 需要权限：`tabs.add`（若引用 `setting` 块还需 `settings.own`）。
- 安装并授权后，模组选项卡出现在设置页顶部「模组选项卡」栏中，点击可正常打开与交互。

### 3.3 `contributes.themes`（主题色系扩展）

数组，每项 `{ id, name, description?, vars }`。`vars` 只允许以下白名单 CSS 变量键：

| 变量名 | 值格式 | 说明 |
| --- | --- | --- |
| `--imqb-accent-1` | `#RRGGBB` 6 位十六进制 | 主题主色（如按钮、选中强调色） |
| `--imqb-accent-2` | `#RRGGBB` | 主题辅色 |
| `--imqb-accent-3` | `#RRGGBB` | 主题点缀色 |
| `--imqb-accent-container` | `#RRGGBB` | 选中态浅色容器底 |
| `--imqb-accent-on-container` | `#RRGGBB` | 选中态容器上的文字色 |
| `--imqb-halo-rgb` | `R, G, B`（三个 0~255 整数，逗号分隔） | 外圈悬停柔光颜色 RGB 分量 |

- 需要权限：`theme.extend`。
- 生效规则：模组启用且授权 `theme.extend` 后，玩家在模组详情页点击「应用模组主题」才会应用；点击「恢复默认主题」立即还原。若模组随后被停用或权限被撤销，主题自动回退为默认。

### 3.4 `contributes.settings`（模组自己的配置项扩展）

结构 `{ "title"?: "面板标题", "fields": [Field, ...] }`，`Field` 支持 `string` / `number` / `boolean` / `select` 四种类型，字段约束与默认值规则见 [`TABS_SPEC.md` 第 3 节](./TABS_SPEC.md#3-contributessettings-字段定义规范)。

- 需要权限：`settings.own`。
- 存储位置：`<模组根目录>/settings/<modId>.json`，不进入插件主配置表单，不触发核心配置的「保存」按钮，也不会随版本回滚丢失（除非卸载模组）。

### 3.5 `contributes.assets`（静态资源包扩展）

数组，每项为 `"assets/相对路径"` 字符串或 `{ "path": "assets/相对路径", "label": "显示名称" }` 对象。

- 需要权限：`assets.read`。
- 声明的文件必须真实存在于 zip 的 `assets/` 下且单文件 ≤ 20 MB。授权后可在模组详情页预览图片或下载该资源。

---

## 4. 导入、安装、更新与回滚流程

1. **选择 zip → 解析预览（`mods.inspectZip`）**：
   - 后端在临时内存/短期预览令牌（10 分钟有效）中解析 zip，**尚未写入正式模组目录**；
   - 返回模组信息（图标预览、名称、版本、作者、简介）、申请的权限逐项列表、体积与文件数摘要、风险提示；
   - 若是同 `id` 更新：返回当前已装版本 `currentVersion`、是否同版本/降级冲突 `versionConflict`、与其他已启用模组重叠的图标槽位 `iconConflicts`；
2. **用户确认安装（`mods.install`）**：
   - 弹窗列出逐项权限勾选框；用户确认时提交 `confirm: true` 与勾选的 `grantedPermissions`；
   - 后端做权限子集校验后原子写入 `mods/<id>/`，写入注册表并默认启用模组；首次安装即记录 `authorizedOnce: true`；
   - 若同 id 已存在：先将旧目录完整快照到 `.versions/<id>/`（用于回滚），然后原子替换目录（保留玩家手动替换的 `custom-icons/` 与模组配置 `settings/<id>.json`），返回 `previousVersion` 与未授予的 `pendingPermissions`。
3. **启用 / 停用（`mods.setEnabled`）**：立即更新注册表并刷新有效贡献快照，前端实时同步（无需刷新网页）。
4. **回滚（`mods.rollback`）**：要求 `confirm: true`，将最新一份历史快照恢复为当前目录，并重新校验快照里的 `mod.json`，将已授权权限收敛到新清单允许的权限子集；回滚失败自动还原到回滚前状态。
5. **卸载（`mods.uninstall`）**：要求 `confirm: true`，删除模组目录、历史快照与独立 `settings.json`；`keepData=true` 时保留 `mods-data/<id>/`。
6. **手动修改目录后重新加载**：玩家点击「打开模组目录」在系统文件管理器中手动修改 `mod.json` 或图标后，点击详情页「重新读取目录文件」（`mods.reload`），插件重新执行完整 `mod.json` 与图标存在性校验后热更新生效；手动修改引入的新增权限保持未授权状态直到玩家勾选授权。

---

## 5. 模组在磁盘上的存放位置

默认根目录：`<QQBOT_DATA_DIR 或用户主目录/.dsh-qqbot>` 下：

- `mods/`：模组体系私有根目录（`registry.json`、`settings/<id>.json`、`.versions/`、`<id>/`、`workshop-history.json`）；
- `mods-data/<id>/`：声明 `storage.own` 权限的模组专属独立数据目录。

以上目录与多机器人各自的 `bots/<appId>/` 数据目录完全分离，不修改也不依赖多机器人内部数据格式。

---

## 6. 常见校验错误码速查

| 错误码 | 含义 |
| --- | --- |
| `ZIP_TOO_LARGE` / `ZIP_BOMB` / `TOO_MANY_FILES` | zip 或解压后体积、文件数超限 |
| `UNSAFE_PATH` / `PATH_TRAVERSAL` / `SYMLINK_FORBIDDEN` | 包含绝对路径、`..` 路径穿越、反斜杠或符号链接 |
| `EXECUTABLE_FORBIDDEN` / `INVALID_STRUCTURE` | 含脚本/可执行文件/嵌套压缩包，或根目录/顶层目录不在白名单 |
| `MANIFEST_MISSING` / `MANIFEST_JSON` / `MANIFEST_FIELD` | 缺 `mod.json`、`mod.json` 非合法 JSON 或字段不合规 |
| `MIN_PLUGIN_VERSION` | 模组要求的最低插件版本高于当前插件版本 |
| `PERMISSION_UNKNOWN` / `PERMISSION_MISSING` / `PERMISSION_OVERGRANT` | 未知权限、扩展点缺对应权限声明、试图授予未申请的权限 |
| `ICON_SLOT_UNKNOWN` / `ICON_FORMAT` / `ICON_DIMENSION` / `SVG_UNSAFE` | 未知图标槽位、非白名单格式、尺寸越界或 SVG 含脚本/外链 |
| `CONFIRM_REQUIRED` | 安装、更新、回滚、卸载或替换敏感操作缺少 `confirm=true` 用户确认 |
