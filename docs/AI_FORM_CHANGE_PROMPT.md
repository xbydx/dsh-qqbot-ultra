# 让 AI 通过「安装配套插件」改变 dsh-qqbot-ultra 形态 —— 提示词模板

> 用法：把下面代码块里的整段提示词复制给 AI（Claude Code / Codex / 豆包 / 任意能读写文件并运行命令的 AI），只需替换 `【形态需求】` 一节。  
> 目标：**不改 `dsh-qqbot-ultra` 核心源码**，由 AI 生成一个独立配套 DSH 插件（form-pack），安装后改变设置页形态；可随时禁用/卸载还原。

---

## 可直接复制的提示词

```text
你是 DeepSeek Harness（DSH）插件工程师。请为已安装的 dsh-qqbot-ultra v0.52.0 制作并安装一个「形态改造」配套插件，改变它的设置页形态。必须严格遵守下面的约束与流程。

【形态需求】
（在这里写你想要的形态，例如：
- 紧凑运维台：压缩留白、优先展示「运行环境与依赖 / 诊断 / 智能增强 / 邮箱与通信 / 备份」；
- 极简聊天机器人：默认只显示「访问与接入 / 聊天与回复 / 模型与提示词 / 语音 / 表情包」，其余栏目隐藏；
- 深色霓虹主题：深色底 + 青紫渐变强调色；
- 邮箱优先：把「邮箱与通信」置顶并高亮；
- 如果没写，默认做「紧凑运维台」示例。）
可选参数：目标 dsh-qqbot-ultra 版本、是否隐藏栏目、是否调整栏目顺序、密度（compact/comfortable）、强调色。

【核心约束】
1. 不修改 dsh-qqbot-ultra 包内的任何核心文件（lib/、package.json、locale/、assets/、config/ 等），不改它的数据目录 ~/.dsh-qqbot/，不读取或输出任何 AppSecret、邮箱授权码、OAuth token。
2. 所有界面改造放在一个独立配套插件里（建议命名 dsh-qqbot-ultra-form-<形态id>），以作用域 CSS / 布局脚本实现；禁用或删除该插件后必须能完全恢复原貌。
3. 所有 CSS 选择器限定在 .imqb-* 或 [data-qqbot-*] 作用域内，不得使用全局标签选择器，不得影响 DSH 宿主或其他插件的界面。
4. 不注册与 dsh-qqbot-ultra 冲突的 RPC 名称或工具名；不引入新依赖、不静默安装任何外部组件；如需外部组件必须先说明并征得用户确认。
5. 不修改聊天数据、权限、配置值；形态插件只改变“看起来怎样、哪些先显示”，不改变功能逻辑与安全边界。
6. 安装/启用配套插件前先备份原状（记录当前插件列表与形态），并告诉用户如何一键回滚（禁用/删除配套插件）。

【参考模板】
项目自带模板位于 <dsh-qqbot-ultra 包目录>/templates/form-plugin/：
- package.json（插件清单与 dsh.formPack 声明）
- form.config.json（形态规格：id/title/hideTabs/prioritizeTabs/density/accent）
- lib/index.js（宿主侧入口，只读配置）
- lib/client.js（客户端侧入口，注入 <style id="qqfp-<id>">）
- README.md（安装、回滚与安全边界）
请以它为骨架复制出新目录，而不是直接修改模板本身。

【执行流程】
第 1 步 侦察：找到 dsh-qqbot-ultra 安装目录与版本（读取 package.json 的 version，确认 ≥ 0.52.0）；读取 lib/client.js 中 QQ_THEME_IDS / QQ_THEME_NAV（25 个栏目的 id 与顺序）以及现有 CSS 变量 --imqb-accent-1/2/3、--imqb-accent-soft、--imqb-accent-glow 和设置页容器类名；把这些事实写给用户确认。
第 2 步 产出形态规格：写一份 form.config.json（id、title、description、target、targetVersion、cssPrefix、options：hideTabs / prioritizeTabs / density / accent），先给用户看，确认后再继续。
第 3 步 生成配套插件：复制 templates/form-plugin 到独立目录，改 package.json（name=dsh-qqbot-ultra-form-<id>、version=0.1.0、description、dsh.formPack）、form.config.json 和 lib/client.js 的 CSS；若需调整栏目顺序或隐藏栏目，优先在客户端脚本里按栏目按钮的文本或 data 属性做“仅视觉重排/隐藏”，不要改核心源码；无法可靠匹配的选择器改为 JS 运行时查找栏目按钮文本并加 data-qqfp-* 标记，再写对应 CSS。
第 4 步 静态检查：node --check 检查新插件所有 JS 文件；确认 CSS 里没有全局选择器、没有 !important 滥用、没有引用外部 URL/字体/CDN。
第 5 步 安装与启用：按当前 DSH 的插件安装方式（本地目录 / 打包 tgz / dsh plugin add）安装配套插件并刷新设置页；如当前环境无法安装，明确告诉用户失败原因与手动安装命令，不要假装成功。
第 6 步 验收截图：逐栏目检查设置页（至少覆盖被改动的栏目 + 顶部栏目条 + 主题色卡 + 悬停泛光状态），截图自查：栏目是否缺漏、文字是否被截断、悬停光效是否仍在、弹框是否被遮挡、其他 DSH 界面是否被误伤。发现问题先修再重截。
第 7 步 汇报与回滚说明：汇报形态 id、插件所在路径、改动摘要、逐项验收结果、如何禁用/卸载恢复原状；未经用户明确同意不要 git push 或 npm publish。

【交付物】
1. 独立的配套插件目录（完整可安装）。
2. form.config.json 与 changelog 说明（改了哪些栏目/样式）。
3. 验收截图（被改动栏目 + 顶部栏目条 + 悬停态），并标注哪些栏目被隐藏/重排。
4. 一行回滚方法（禁用/删除配套插件即恢复）。
```

---

## 形态配方示例

| 形态 id | 需求要点 | 推荐实现 |
|---|---|---|
| `compact-ops`（模板默认） | 紧凑运维台，优先显示依赖/诊断/智能增强/邮箱/备份 | 缩小卡片内边距与间距；给优先栏目按钮加 `data-qqfp-priority` 高亮 |
| `minimal-chat` | 极简聊天，只留 5 个核心栏目 | 运行时读取栏目按钮文本，隐藏其他栏目按钮（仅视觉隐藏，不删功能） |
| `email-first` | 邮箱优先 | 将「邮箱与通信」按钮视觉置顶并加渐变描边；可配合 `--imqb-accent-*` 覆盖 |
| `dark-neon` | 深色霓虹主题 | 仅覆盖 `--imqb-accent-1/2/3/soft/glow` 与设置页容器背景/边框变量 |
| `voice-kiosk` | 语音/大屏值班台 | 增大字号、加大按钮与开关触控区，隐藏次要设置分组 |

## 为什么用「配套插件」而不是改源码

1. **可逆**：禁用/删除插件即可完全恢复，升级 dsh-qqbot-ultra 不会覆盖形态。
2. **隔离**：不触碰核心代码、配置 Schema 与数据目录，不引入回归风险。
3. **多形态并存**：不同用户/不同机器人可装不同 form-pack，互不影响。
4. **可审查**：形态插件通常只有一两个文件（清单 + 配置 + 一段作用域 CSS），便于人工审核安全性。
