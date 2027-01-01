# dsh-qqbot-ultra 形态插件模板（form-plugin）

配套 [docs/AI_FORM_CHANGE_PROMPT.md](../../docs/AI_FORM_CHANGE_PROMPT.md) 使用：让 AI **不改 `dsh-qqbot-ultra` 核心源码**，而是生成并安装一个独立配套 DSH 插件来改变设置页形态（外观、栏目顺序、密度、强调重点、隐藏不常用栏目等）。

## 文件

| 文件 | 作用 |
|---|---|
| `package.json` | 插件清单；`name` 改为 `dsh-qqbot-ultra-form-<你的形态id>`；`dsh.formPack` 声明目标与可逆性 |
| `form.config.json` | 形态规格：id、标题、隐藏/优先栏目、密度、强调色等（AI 首先改这里） |
| `lib/index.js` | 宿主侧入口：只读形态配置并打日志，不写数据、不装依赖 |
| `lib/client.js` | 客户端侧入口：向 `<head>` 注入 `<style id="qqfp-<id>">` 作用域 CSS，卸载即还原 |

## 安装（由 AI 或用户执行）

1. 把本目录复制为独立目录（如 `dsh-qqbot-ultra-form-compact-ops/`），按需修改 `package.json` 的 `name`、`form.config.json` 与 `lib/client.js` 的 CSS。
2. 在 DSH 中按插件安装方式加载（本地目录或打包后的 tgz），启用后刷新设置页。
3. 在设置页逐栏目检查并截图；如样式异常，禁用/删除该配套插件即可完全恢复。
4. 如 DSH 版本不加载包内 `./client`，可退化为把 `lib/client.js` 的 `formCss` 交给支持自定义样式的 DSH 外观注入入口；核心原则不变：**只叠加样式，不改核心文件**。

## 安全边界

- 不读写 `~/.dsh-qqbot/bots/*`，不读取任何凭据。
- CSS 选择器限定在 `.imqb-*` / `[data-qqbot-*]` 作用域。
- 不覆盖 `dsh-qqbot-ultra` 的 RPC 名称，不注册可能冲突的工具名。
- 不引入未声明的新依赖，不执行静默安装。
