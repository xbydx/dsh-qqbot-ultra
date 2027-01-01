# CONTRIBUTING.md — 参与 dsh-qqbot-ultra-skin 贡献指南

感谢你为 dsh-qqbot-ultra 模组生态做贡献！本仓库与主项目 **dsh-qqbot-ultra**（`github.com/xbydx/dsh-qqbot-ultra`）由同一 GitHub 账号 **`xbydx`** 维护，许可证统一为 **MIT**（见 `LICENSE`）。

## 1. 可以贡献什么

- **文档与规范修正**：`MOD_SPEC.md`、`ICON_SPEC.md`、`TABS_SPEC.md`、`PERMISSIONS.md`、`README.md` 的勘误、澄清、翻译与示例补充。
- **JSON Schema 维护**：`mod.schema.json` 的结构约束优化（必须与插件运行时校验器保持行为一致）。
- **示例与模板**：新增更有创意的示例模组或优化 `template/` 模板（要求符合声明式安全规范、可直接导入）。
- **新图标槽位 / 新扩展点提案**：涉及插件代码能力的改动，请先在主项目仓库提 Issue 讨论，再在两边同步提 PR。

## 2. 同源约束（非常重要！）

插件内置了本仓库规范文档与模板的离线副本，存放在主项目：

- `lib/extras/mods/bundled/spec/`（`README.md`、`MOD_SPEC.md`、`ICON_SPEC.md`、`TABS_SPEC.md`、`PERMISSIONS.md`、`CONTRIBUTING.md`、`mod.schema.json`）
- `lib/extras/mods/bundled/examples/` 与 `lib/extras/mods/bundled/template/`
- 需求单模板源文件：`lib/extras/mods/templates/MOD_REQUEST.md`

**如果你在 GitHub 上修改了本仓库的规范文档、示例、模板或 Schema，必须同步更新主项目中的 `lib/extras/mods/bundled/` 副本**，否则「文档同源」一致性测试会失败。

- 主项目内置同步脚本：`scripts/sync-skin-spec.mjs`（用法：在本地同时存在两个仓库目录时，运行 `node scripts/sync-skin-spec.mjs --repo ../dsh-qqbot-ultra-skin`）。
- 主项目测试 `test-mods-system.mjs` 会逐文件比对插件 `bundled/` 与规范仓库源文件的 SHA-256 哈希，确保两边完全同源。

## 3. 示例模组打包规范

本仓库 `examples/` 下每个示例包含：

1. 与模组目录同名的源码目录（如 `examples/starry-icon-pack/`）——方便阅读和直接修改；
2. 打包好的 `<模组id>-<版本>.zip`（如 `examples/starry-icon-pack-1.0.0.zip`）——**用户可直接在插件里选择该 zip 导入**。

修改示例源码目录后务必重新生成同名 `.zip`（**`mod.json` 必须在 zip 根目录第一层**），并运行主项目的模组测试确认两个 zip 都能通过 `parseModZip` 校验与 `jsonschema` 校验。

## 4. PR 提交流程

1. Fork `xbydx/dsh-qqbot-ultra-skin`（如涉及插件逻辑同时 Fork 主项目）。
2. 新建分支，分支名建议：`docs/...`、`example/...`、`feat/slot-...`、`fix/schema-...`。
3. 本地自检（建议在 Python 环境安装 `jsonschema` 后执行）：

   ```bash
   python3 - <<'PY'
   import json, glob, zipfile, io, jsonschema
   schema = json.load(open('mod.schema.json', encoding='utf-8'))
   validator = jsonschema.Draft202012Validator(schema)
   for z in sorted(glob.glob('examples/*.zip')):
       with zipfile.ZipFile(z) as f:
           names = f.namelist()
           assert 'mod.json' in names, f'{z} 缺少根目录 mod.json'
           m = json.loads(f.read('mod.json').decode('utf-8'))
           validator.validate(m)
           print(z, 'OK', m['id'], m['version'])
   template_m = json.load(open('template/mod.json', encoding='utf-8'))
   validator.validate(template_m)
   print('template/mod.json OK')
   PY
   ```

4. 提交 PR 时描述清楚：改了什么规范、是否与运行时校验行为一致、是否已同步插件 `bundled/` 副本、示例 zip 是否已重新打包并实测导入成功。
5. 遵循主项目发布节奏：未经维护者明确确认，不擅自修改版本号或发布 Release。

## 5. 安全红线（任何 PR 都不得违反）

- 不得让模组执行任意脚本或引入可执行文件扩展名白名单。
- 不得放宽 zip 路径穿越（`..`、绝对路径、反斜杠、符号链接）与压缩炸弹限制。
- 不得放宽 SVG 安全规则（禁止 `<script>`、`on*=`、`foreignObject`、外链引用）。
- 不得引入外部 CDN、在线图片、跟踪像素或远程字体引用。
- 不得让模组触碰核心 `cordis.patch.yml` 凭据字段或多机器人隔离数据目录。

## 6. 行为准则与许可证

请保持友善、建设性的交流氛围。你提交到本仓库的代码、文档、图标与示例默认按本仓库 **MIT 许可证**（与主项目一致）开源授权。
