# 模组模板使用说明

1. 把整个 `template/` 目录复制一份重命名；
2. 修改 `mod.json` 的 `id`、`name`、`author`、`description`，按需删减扩展点与对应权限；
3. 把 `icons/bot-avatar.svg` 换成你的图标，或新增 `icons/*.png` 并在 `contributes.icons` 声明；
4. 将 `template/` **里面的文件**打包成 zip（`mod.json` 在 zip 根目录第一层）即可导入 dsh-qqbot-ultra。
