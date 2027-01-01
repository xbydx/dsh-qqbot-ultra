# 架构说明（Architecture）

## 总览

```
QQ 开放平台 ──WebSocket/HTTP──▶ gateway/（连接、BotManager、消息路由）
                                      │
                                      ▼
                                runtime/（配置、会话、权限、任务）
                                      │
                    ┌─────────────────┼──────────────────┐
                    ▼                 ▼                  ▼
              extras/（功能扩展）  host/（宿主能力）  rpc（设置页通道）
                    │                 │                  │
                    ▼                 ▼                  ▼
              tools / 服务       dependency-manager     lib/client.js（设置页 UI）
```

## 目录结构

| 路径 | 职责 |
|---|---|
| `lib/index.js` | Cordis 插件入口：注入 `agents`，启动 gateway、注册 RPC 与工具 |
| `lib/client.js` | 设置页前端（单文件 React 运行时），25 个顶部栏目、主题与悬停光效、全局搜索 |
| `lib/gateway/` | QQ 连接、BotManager、多机器人实例、消息收发 |
| `lib/runtime/` | 配置解析、配置路由白名单（`config-routes.js`）、权限、会话、任务 |
| `lib/extras/core.js` | 扩展装配：按功能计划加载各 extras 模块并注入依赖 |
| `lib/extras/plus/` | 事件规则引擎、群报告、模型守卫、日历、收集、习惯等专业增强 |
| `lib/extras/hub/` | **v0.52.0** 邮箱（`mail.js`）、外源内容防护（`guard.js`）、升级回滚（`updater.js`）与统一工具注册（`index.js`） |
| `lib/host/` | 宿主侧能力：依赖探测与安装、诊断、备份、RPC handler |
| `lib/media/` | 视觉理解、TTS、ASR、代码动画视频等 |
| `lib/shared/` | 公共工具、版本常量、RPC 协议 |
| `config/theme-layout.json` | 主题与栏目布局配置样例 |
| `docs/` | 主题布局说明、AI 形态改造提示词、开源发布清单 |
| `templates/form-plugin/` | 配套「形态改造」DSH 插件模板 |
| `.github/` | Issue / PR 模板与 CI |

## 数据隔离模型

- 主机器人与额外机器人各自拥有数据根：`~/.dsh-qqbot/bots/<appId>/`（由 `resolveBotDataDir(name, appId)` 解析）。
- 各扩展子目录（`hub/`、`email/`、`knowledge/`、`todo/`、`plus/`、`ops/` 等）全部位于各自机器人数据根内。
- 唯一共享目录为 `pluginHome/collab/`，仅存放**显式交接**的消息（`inboxes/<appId>.json`、`outboxes/<appId>.json`），读取时只返回发给当前机器人的条目。
- 设置页 RPC 按 `payload.appId` 定位对应机器人配置，不存在跨机器人读写。

## 配置链路

`lib/config.js`（Schema）↔ `lib/runtime/config-routes.js`（`EXTRAS_WIRE_TREE` 可写白名单）↔ `lib/client.js`（`DEFAULT_EXTRAS`、主题面板）三者字段必须一致；新增字段需同步更新测试。

## 扩展点

- **新增工具**：在对应 extras 模块中通过 `services.tools` 注册，并在 `lib/extras/core.js` 的 `llmModules` / 依赖表中声明。
- **新增设置栏目**：见 `docs/THEME_LAYOUT.md` 第 1 节步骤。
- **改变界面形态**：不改核心源码，新建配套 DSH 插件注入样式/布局，见 `templates/form-plugin/`。
