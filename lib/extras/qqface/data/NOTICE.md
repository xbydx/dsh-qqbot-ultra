# 数据来源与版权

- `index.json`、`img/*.png` 由 `scripts/build-qqface-data.mjs` 从 QFace 项目（https://github.com/koishijs/QFace）的 QQNT 系统表情库离线档案生成。
- 表情形象与素材版权归腾讯公司所有；本目录仅作个人学习、研究与离线使用，请勿用于商业用途或二次分发。
- 随插件打包的是每条表情的「首选预览图」静态 PNG（404 张）；动态 APNG / Lottie 动画（原档案约 169 MB）未随包分发，动画表情以静态预览图发送。
- `bot-emoji.json` 抄录自 QQ 机器人官方文档《表情对象 · Emoji 列表》（type=1 系统表情，共 116 条）：https://bot.q.qq.com/wiki/develop/api-v2/openapi/emoji/model.html 。官方 ID 仅用于 `<emoji:id>` 原生内嵌格式；官方说明该列表只含部分表情、可能随线上情况增减，与 QFace 档案的 QQ 表情编号不是同一套编号。