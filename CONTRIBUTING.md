# 贡献指南（Contributing）

感谢你愿意改进 **dsh-qqbot-ultra**！项目基于 DeepSeek Harness（DSH）与 `@tencent-connect/dsh-qqbot`，请遵守以下约定。

## 提交前

1. 先搜索 [Issues](https://github.com/xbydx/dsh-qqbot-ultra/issues) 与已有 PR，避免重复。
2. 新功能请先开 Issue 描述场景与设计，确认方向后再写代码。
3. 安全漏洞不要公开提交 Issue，请按 [SECURITY.md](./SECURITY.md) 私下报告。

## 开发约定

- 运行时为纯 JavaScript ESM（`lib/` 为已编译产物，仓库不含 TypeScript `src/`）；改动请保持 Node.js 18+ 可直接运行。
- 不引入未经确认的外部服务或静默安装依赖；需要外部依赖时沿用「确认弹框 → 用户确认后安装」的机制。
- 所有机器人数据必须按 `appId` 隔离：新增持久化数据使用 `resolveBotDataDir(<name>, appId)`，禁止写入全局共享目录（跨机器人显式交接除外，且必须审查权限）。
- 设置页新增配置必须同时更新：`lib/config.js` Schema、`lib/runtime/config-routes.js` 的 `EXTRAS_WIRE_TREE`、`lib/client.js` 的 `DEFAULT_EXTRAS` / 主题面板 / 搜索索引、对应测试。
- 设置项统一入口、不跨栏目重复；独立模块独立成栏并可折叠。
- 不在日志、错误信息、RPC 返回中回显 AppSecret、邮箱授权码、OAuth token 等凭据。
- 涉及对外发送、删除、升级、回滚等破坏性操作必须要求明确确认（`confirm=true`）并校验管理员权限。

## 测试

```bash
# 在仓库根目录运行全部回归测试
for f in test-*.mjs; do node "$f" || exit 1; done
```

新增功能请附带 `test-vXXXX.mjs`（新版本号命名），覆盖正常路径、失败路径、权限门禁与多机器人隔离。

## Pull Request

- 标题清晰说明模块与目的；描述中写明变更内容、测试结果、是否影响配置/数据结构。
- 不提交 `node_modules/`、临时文件、真实凭据或个人数据。
- 版本号变更请同步 `package.json`、`lib/shared/plugin-version.js`、`lib/client.js` 的 `PLUGIN_VERSION` 与 `CHANGELOG.md` / `CHANGELOG_EN.md`。

## 许可证

提交贡献即表示你同意以 [MIT License](./LICENSE) 授权你的贡献。
