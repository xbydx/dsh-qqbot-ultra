# 开发指南（Development）

## 环境

- Node.js ≥ 18（建议 20 LTS）
- 无需构建：`lib/` 为纯 JavaScript ESM 运行时
- 运行完整功能需要 DeepSeek Harness 宿主；纯逻辑与协议测试可在无宿主环境运行

## 本地运行测试

```bash
cd dsh-qqbot-ultra-0.8.0
node test-v0520.mjs          # 单测：邮箱 mock / 安全防护 / 隔离 / 升级回滚
for f in test-*.mjs; do echo "== $f"; node "$f" || break; done   # 全量 42 个
```

## 版本发布流程

1. 同步版本号：`package.json`、`lib/shared/plugin-version.js`、`lib/client.js` 的 `PLUGIN_VERSION`。
2. 更新 `CHANGELOG.md` 与 `CHANGELOG_EN.md`。
3. 新增 `test-vXXXX.mjs` 并运行全量测试全部通过。
4. 设置页逐栏目截图自查（含悬停泛光、弹框确认）。
5. 征得维护者明确同意后：同步到 Git 仓库并 `git push`，再 `npm publish`（发布异步约 4 分钟可见）。
6. 校验 `npm view dsh-qqbot-ultra version` 与 GitHub Release。

## 邮箱联调

- 协议层已提供本地 mock IMAP/SMTP 测试（`test-v0520.mjs` 测试 4）。
- 真实账号：QQ 邮箱需开启 IMAP/SMTP 并使用授权码；163 需授权码（登录后客户端会自动发送 IMAP ID）；Outlook 建议 OAuth2 access token（基本认证可能被关闭）；Gmail 需应用专用密码或 OAuth2。
- 账号行格式：`provider|email|secret|备注名|auth|IMAP主机:端口|SMTP主机:端口`。

## 代码审查自查清单

- [ ] 新配置三处同步（Schema / WIRE_TREE / DEFAULT_EXTRAS）
- [ ] 新数据路径按 appId 隔离
- [ ] 凭据不回显、日志脱敏
- [ ] 破坏性操作有管理员校验与 `confirm=true`
- [ ] 历史测试断言同步，全部通过
