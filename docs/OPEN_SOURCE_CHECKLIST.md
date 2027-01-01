# 开源发布清单（Open Source Checklist）

## 已具备

- [x] `LICENSE`（MIT，保留上游版权声明）
- [x] `README.md` / `README_EN.md`（功能、安装、FAQ、版本）
- [x] `CHANGELOG.md` / `CHANGELOG_EN.md`（Keep a Changelog）
- [x] `INSTALL_GITHUB.md`、`install.sh`、`cordis.yml`、`cordis.patch.yml`
- [x] `CONTRIBUTING.md`、`CODE_OF_CONDUCT.md`、`SECURITY.md`、`SUPPORT.md`
- [x] `ARCHITECTURE.md`、`DEVELOPMENT.md`
- [x] `.github/ISSUE_TEMPLATE/`、`.github/PULL_REQUEST_TEMPLATE.md`、`.github/workflows/ci.yml`
- [x] 主题与栏目布局配置：`docs/THEME_LAYOUT.md` + `config/theme-layout.json`
- [x] AI 形态改造提示词：`docs/AI_FORM_CHANGE_PROMPT.md` + `templates/form-plugin/`

## 发布前必须确认

- [ ] 仓库中不含任何真实凭据、授权码、token、个人 QQ 号/OpenID、私有路径
- [ ] `package.json` 的 `files` / `.npmignore` 不包含测试临时目录、`node_modules`、备份文件
- [ ] `npm pack --dry-run` 检查包内容与体积
- [ ] 全量测试通过（42/42）
- [ ] 设置页 25 个栏目可正常切换、依赖面板状态正确、悬停泛光生效
- [ ] 版本号三处一致：`package.json`、`lib/shared/plugin-version.js`、`lib/client.js`
- [ ] CHANGELOG 已记录本版本
- [ ] 经维护者明确同意后再执行 `git push` 与 `npm publish`
- [ ] 发布后核验 npm 版本号与 GitHub Release/标签

## 建议的仓库设置

- 开启 Private vulnerability reporting（Security 页）
- 开启 Dependabot 与 Secret scanning
- 保护 `main` 分支：要求 PR 与 CI 通过
- 添加 Topics：`deepseek-harness`、`dsh`、`dsh-plugin`、`qqbot`、`qq`
