#!/bin/sh
# QQBot Ultra（npm 包名 dsh-qqbot-ultra）一键安装脚本
#
# 走 dsh CLI 的 profile 插件机制：`add` 会安装 dsh-qqbot-ultra，并按包内
# dsh.bundle.patch 元数据启用本插件。无需 DSH 源码，无需 workspace 链接。
#
# 用法：
#   sh install.sh                                            # 安装 QQBot Ultra 最新版本
#   sh install.sh --version 0.6.0                            # 指定版本
#   sh install.sh --pkg dsh-qqbot-ultra                      # 显式指定包名
#   sh install.sh --registry https://registry.npmmirror.com  # 指定 npm registry
#   sh install.sh --profile myprofile                        # 指定 dsh profile
set -eu

# ── 默认值 ──
PACKAGE="dsh-qqbot-ultra"
VERSION=""
REGISTRY=""
PROFILE="qqbot"

# ── 参数解析 ──
while [ $# -gt 0 ]; do
  case "$1" in
    --pkg)
      shift; PACKAGE="$1" ;;
    --pkg=*)
      PACKAGE="${1#--pkg=}" ;;
    --version)
      shift; VERSION="$1" ;;
    --version=*)
      VERSION="${1#--version=}" ;;
    --registry)
      shift; REGISTRY="$1" ;;
    --registry=*)
      REGISTRY="${1#--registry=}" ;;
    --profile)
      shift; PROFILE="$1" ;;
    --profile=*)
      PROFILE="${1#--profile=}" ;;
    -h|--help)
      echo "用法: sh install.sh [选项]"
      echo
      echo "选项:"
      echo "  --pkg <name>        指定 npm 包名 (默认: dsh-qqbot-ultra)"
      echo "  --version <ver>     指定包版本 (默认: latest)"
      echo "  --registry <url>    指定 npm registry"
      echo "  --profile <name>    指定 dsh profile 名 (默认: qqbot)"
      echo "  -h, --help          显示帮助"
      exit 0
      ;;
    *)
      echo "未知参数: $1 (使用 --help 查看用法)" >&2
      exit 1
      ;;
  esac
  shift
done

# ── 预检 ──
if ! command -v dsh >/dev/null 2>&1; then
  echo "未检测到 dsh CLI。先安装：" >&2
  echo "  npm install -g @deepseek-ai/dsh" >&2
  exit 1
fi

if ! command -v pnpm >/dev/null 2>&1; then
  echo "未检测到 pnpm。dsh plugin 依赖 pnpm，请先安装：" >&2
  echo "  npm install -g pnpm" >&2
  exit 1
fi

# ── 构造安装标识 ──
INSTALL_SPEC="$PACKAGE"
if [ -n "$VERSION" ]; then
  INSTALL_SPEC="${PACKAGE}@${VERSION}"
fi

REGISTRY_ARG=""
if [ -n "$REGISTRY" ]; then
  REGISTRY_ARG="--registry ${REGISTRY}"
fi

# ── 安装 ──
echo "=================================================="
echo "  安装 QQBot Ultra 插件到 dsh"
echo "=================================================="
echo
echo "  包名:     ${INSTALL_SPEC}"
echo "  Profile:  ${PROFILE}"
[ -n "$REGISTRY" ] && echo "  Registry: ${REGISTRY}"
echo

dsh plugin --profile "$PROFILE" add "$INSTALL_SPEC" $REGISTRY_ARG

echo
echo "=================================================="
echo "  安装完成"
echo "=================================================="
echo
echo "配置环境变量（也可以在 QQBot Ultra 设置页里填写）："
echo "  export QQBOT_APPID=\"你的AppID\""
echo "  export QQBOT_SECRET=\"你的AppSecret\""
echo "  export DEEPSEEK_API_KEY=\"你的API Key\""
echo
echo "启动："
echo "  dsh --profile ${PROFILE}"
echo
