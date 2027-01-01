# 开源库与许可证清单（v0.52.0，2027-01-01 更新：FFmpeg 改为外部安装）

本清单覆盖「格式转换与解码」「运行环境与依赖」以及办公、表情包、视频、OCR、语音合成所使用的新增依赖。随插件分发的库均为 MIT / BSD-2-Clause / Apache-2.0 / ISC 等宽松许可，允许商用、修改并随插件分发，均通过 `package.json` 的 `dependencies` 安装。**FFmpeg / FFprobe 已按要求改为用户自行外部安装，不再随插件 npm 包分发**，详见第二节。

## 一、随 npm 安装的内置依赖（跨平台：Windows / macOS / Linux，x64 / arm64 自动选包）

| 库 | 版本 | 许可证 | 用途 |
| --- | --- | --- | --- |
| jimp | 0.22.12 | MIT | 图片解码/编码、缩放、JPG 压缩（纯 JS） |
| webp-wasm | 1.0.6 | MIT（内含 Squoosh libwebp WASM，Apache-2.0） | WebP 编解码（WASM） |
| gifenc | 1.0.3 | MIT | 静态图转 GIF（表情包 / 解码器） |
| @napi-rs/canvas | 1.2.1 | MIT | 图片加字、PDF 页面渲染（PDF OCR 前置） |
| silk-wasm | 3.7.1 | MIT | SILK 语音编解码（另带 vendor 内置兜底） |
| mpg123-decoder | 1.0.3 | MIT | MP3 解码为 PCM/WAV（WASM） |
| marked | 12.0.2 | MIT | Markdown → HTML |
| turndown | 7.2.0 | MIT | HTML → Markdown |
| mammoth | 1.8.0 | BSD-2-Clause | DOCX → TXT / Markdown |
| docx | 9.24.0 | MIT | 生成 Word 文档 |
| exceljs | 4.4.0 | MIT | 生成/读取 Excel 表格 |
| pptxgenjs | 4.0.1 | MIT | 生成 PowerPoint 演示文稿 |
| pdf-lib | 1.17.1 | MIT | PDF 合并 / 拆分 / 压缩 |
| pdfjs-dist | 4.10.38 | Apache-2.0 | PDF 文本提取、PDF 页面渲染 |
| unpdf | 0.12.2 | MIT | PDF 文本提取备用实现 |
| tesseract.js | 7.0.0 | Apache-2.0 | OCR 引擎（WASM） |
| @tesseract.js-data/eng | 1.0.0 | MIT | OCR 英文语言包（离线） |
| @tesseract.js-data/chi_sim | 1.0.0 | MIT | OCR 简体中文语言包（离线） |
| msedge-tts | 2.1.1 | MIT | 微软 Edge 免费神经网络语音合成（纯 JS，替代 edge-tts CLI / Python） |
| fflate | 0.8.4 | MIT | ZIP 读写（DOCX/PPTX/XLSX 解析、rclone 解压） |
| tar | 7.4.3 | ISC | tar 归档解包（内置库导入） |
| js-yaml | 4.3.3 | MIT | YAML ↔ JSON |
| @puppeteer/browsers | 2.11.1 | Apache-2.0 | 自动下载 Chromium 到插件托管目录（视频渲染兜底） |
| puppeteer-core | 26.3.0 | Apache-2.0 | 驱动浏览器逐帧渲染（不下载浏览器） |
| qrcode | 1.5.4 | MIT | 扫码绑定二维码 |

## 二、FFmpeg / FFprobe（外部安装，不随插件分发）

- 自 2027-01-01 起，插件不再依赖 `@ffmpeg-installer/ffmpeg`、`@ffprobe-installer/ffprobe`，`package.json` 中已移除这两个包，插件包内也不携带任何 FFmpeg 二进制。
- 需要 FFmpeg 的能力：M4A/AAC/OGG/FLAC/AMR/WMA 等音频转码，视频转码/压缩/抽音轨/抽帧，以及 TTS/ASR/媒体摘要/视频合成等内部调用。纯 JS/WASM 能力（SILK、MP3、WAV/PCM、图片、文档、OCR、文本编解码）不依赖 FFmpeg。
- 探测顺序（`lib/shared/runtime-tools.js`）：设置页「格式转换与解码 → 自定义 ffmpeg 路径」或环境变量 `FFMPEG_BIN` / `FFPROBE_BIN` → 系统常见安装目录与 `PATH` → 旧版托管目录兼容副本。
- 安装方式（设置页「运行环境与依赖 → FFmpeg / FFprobe」也会按平台显示中文步骤）：
  - Windows：`winget install --id Gyan.FFmpeg -e`，或从 https://www.gyan.dev/ffmpeg/builds/ 下载 release 版并把 `bin` 目录加入 PATH；装好后重新打开 DSH。
  - macOS：`brew install ffmpeg`，或从 https://evermeet.cx/ffmpeg/ 下载；若从浏览器下载的二进制被 Gatekeeper 拦截，可执行 `xattr -dr com.apple.quarantine <解压目录>` 或改用 Homebrew 安装。
  - Linux：Ubuntu/Debian `sudo apt-get update && sudo apt-get install -y ffmpeg`；Fedora `sudo dnf install -y ffmpeg`；Arch `sudo pacman -S ffmpeg`。Alpine（musl）请使用发行版自带包或 musl 静态构建并通过自定义路径指定。
  - 若 `ffmpeg` 不在 PATH，可在「格式转换与解码 → 自定义 ffmpeg 路径」填写完整可执行文件路径。
- 许可证：由用户自行安装的 FFmpeg 版本/构建决定（常见为 GPL-3.0 或 LGPL-2.1）；插件仅以独立子进程调用系统 `ffmpeg`/`ffprobe`（不随包分发、不修改、不静态链接），相关许可证义务由该 FFmpeg 构建的提供方承担。上游源码与许可证见 https://ffmpeg.org/download.html 。
- 缺失时的提示：所有调用点均给中文可操作指引（按平台给出安装命令 + 自定义路径入口），不把原始 stderr 直接抛给用户，也不会静默失败；纯 JS/WASM 能力继续可用。
- Windows 长路径/中文路径：全部使用 `path.join` 与参数数组 `spawn/execFile` 调用，不拼 shell 字符串；中文与 emoji 文件名已在 Linux 实测。

## 三、其他外部兜底（Chromium / rclone 两项，插件确认后自动准备）

| 项 | 获取方式 | 许可证 | 说明 |
| --- | --- | --- | --- |
| Chromium（视频渲染） | 插件内置 `@puppeteer/browsers` 在用户确认后自动下载 Chrome for Testing 到插件托管目录 | BSD-3-Clause 等（Chromium 项目） | 检测到系统 Chromium/Chrome 时优先复用，不下载 |
| rclone（可选网盘） | 插件在用户确认后自动从 downloads.rclone.org 下载官方二进制到插件托管目录 | MIT | 仅使用 rclone 远程网盘时需要 |

中国移动云盘官方 Skill 的 CLI 脚本为 Python 实现：仅在用户使用中国移动云盘时需要 Python 3.10+（插件首次调用会自动 pip 安装 requests / pycryptodome / keyring 到插件托管目录）；其余全部格式转换、解码、办公、表情包、视频、OCR、语音能力均不再依赖 Python。

## 四、边界说明

- 图片：PNG/JPG/BMP/TIFF/GIF/WebP 全部内置 JS/WASM 完成。
- 音频：SILK/MP3/WAV/PCM 纯内置；M4A/AAC/OGG/FLAC 等转码需外部安装的 FFmpeg（缺失时给中文安装指引）。
- 视频：MP4/MOV 信息读取纯 JS；转码/压缩/抽音轨/抽帧需外部安装的 FFmpeg，渲染浏览器可一键自动下载。
- PDF：文本型用 pdfjs-dist；扫描件 OCR 用内置 tesseract.js + 中英文语言包 + @napi-rs/canvas 渲染，全部离线。
- 多机器人隔离：转换配置、临时目录与输出目录按 bot 独立；不覆盖用户原文件，输出写到独立目录并带时间戳/来源文件名。
- Token：转换均为本地计算，不额外消耗 Token；在 QQ 对话里调用工具会产生正常的该轮对话 Token。


## v0.52.0 追加内置库与 FFmpeg 外置边界说明（2027-01）

| 组件 | 版本 | 许可证 | 用途与分发说明 |
| --- | --- | --- | --- |
| jsqr | ^1.4.0（另含 vendor/jsqr 兜底） | Apache-2.0 | 二维码（QR Code）本地解码与入站图片自动扫码提示；不支持一维条形码。另随包附带 `lib/extras/decoder/vendor/jsqr/` 单文件与 LICENSE 兜底。Apache-2.0 允许商用与随包分发 |
| qrcode | 1.x（随依赖安装） | MIT | 文本 / 网址生成二维码 PNG |
| gifwrap / gifenc | ^0.10.1 / ^1.0.3（已显式声明） | MIT | GIF 多帧解码拆帧 / 多帧编码合成 |
| pdf-lib / docx / @napi-rs/canvas / gifenc | 见 package.json | MIT / MIT / MIT / MIT | PDF 合成、Word DOCX 导出、中文排版渲染、GIF 编码，均为可商用开源许可 |

- **FFmpeg / FFprobe 外部安装说明**：应用户要求，插件 `package.json` 与源码包内**不包含** FFmpeg 二进制（无 `@ffmpeg-installer` / `@ffprobe-installer` 或任何捆绑 ffmpeg 可执行文件）。音视频转码、SRT/VTT 烧录等外部 FFmpeg 功能由用户在系统中自行安装（Windows `winget install --id Gyan.FFmpeg -e`、macOS `brew install ffmpeg`、Linux `apt-get install ffmpeg` 等）或在「格式转换与解码 → 自定义 ffmpeg 路径」指定本机已有可执行文件。
- 用户自行安装的 FFmpeg 许可证由该具体构建决定（常见为 GPL-3.0 或 LGPL-2.1-or-later），对应源码与构建配置可从 https://ffmpeg.org/download.html 获取；插件仅通过命令行参数数组调用本机外部进程，不与 FFmpeg 静态/动态链接。
- 内置纯 JS / WASM 库（silk-wasm MIT、jimp MIT、pdf-lib MIT、docx MIT、jsqr Apache-2.0、qrcode MIT、gifenc MIT、gifwrap MIT、fflate MIT、pdfjs-dist Apache-2.0、tesseract.js Apache-2.0、js-yaml MIT、lamejs LGPL-3.0 等）均允许商用与随插件分发。
