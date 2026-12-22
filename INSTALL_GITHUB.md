# QQBot Ultra 0.5.6（多机器人增强版）

这是 `dsh-qqbot-ultra` 0.5.6 的**编译后发布产物**（基于 `@tencent-connect/dsh-qqbot` 0.5.6，只有 `lib/` 下的运行时代码，不含 TypeScript 源码 `src/`），可直接作为 DSH 插件使用。

## 安全说明

- 仓库中**不包含任何真实 AppID / AppSecret**，也未包含 `qqbot-bots.json` 等运行时注册表。
- 包内的 `cordis.patch.yml` 是 bundle 模板，凭据字段使用 `__FROM_ENV__` 占位；真实凭据由你自己的 DSH profile 或环境变量提供。
- 安装后请勿把 `cordis.patch.yml`、`qqbot-bots.json` 或日志提交到公开仓库。

## 压缩包

- `dsh-qqbot-ultra-0.5.6-*.tgz` / `dsh-qqbot-ultra-0.5.6-*.zip`：解压后即为插件根目录，`package.json` 在根级。

## 相对上游 0.5.6 的本地改动

- 多机器人管理：侧边栏可切换、添加、删除、重命名多个机器人，各机器人同时在线。
- 修复重命名操作（`bots.rename`）在客户端请求里缺失导致“无效的请求信封”。
- 额外机器人访问控制隔离：不再拿主机器人的 profile 配置做 appId 校验，避免 `AccessConfigConflict` 内部错误发送到 QQ 群。
- 添加机器人保存后立即反馈并刷新列表，服务端尽力触发一次插件重载。
- 添加机器人表单的三个输入框（名称 / AppID / AppSecret）等宽对齐。
- 包名与界面显示名改为 **QQBot Ultra**（npm 包名 `dsh-qqbot-ultra`）。

## 安装到 DSH

1. 在 GitHub 建仓库并推送本目录（或在 Release 上传压缩包）。
2. 在 DSH 里通过插件市场“从 GitHub / 压缩包安装”，或命令行：

```bash
dsh plugin add <仓库地址或 release 附件 URL>
```

3. 安装后刷新 DSH，在侧边栏进入“QQBot Ultra”，用“更换凭据”或“切换机器人”完成绑定。

## 从源码自行构建

本仓库未包含 `src/` 与构建脚本；如需修改源码，请以上游 `@tencent-connect/dsh-qqbot` 项目为准，并将本目录 `lib/` 下的改动移植过去。
