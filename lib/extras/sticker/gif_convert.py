# -*- coding: utf-8 -*-
"""把一张静态图片转成 GIF（Pillow）。

用法: python gif_convert.py <src> <dst> [max_side]
- 保留透明通道（RGBA）；超过 max_side 时等比缩小，避免 GIF 体积过大。
- 失败时把原因写到 stderr 并以非 0 退出，由 Node 侧转成可读错误。
"""
import sys


def main():
    if len(sys.argv) < 3:
        print("usage: gif_convert.py <src> <dst> [max_side]", file=sys.stderr)
        return 2
    src, dst = sys.argv[1], sys.argv[2]
    max_side = int(sys.argv[3]) if len(sys.argv) > 3 else 512
    try:
        from PIL import Image
    except Exception as exc:  # noqa: BLE001
        print("Pillow 未安装（pip install pillow）：%s" % exc, file=sys.stderr)
        return 3
    try:
        img = Image.open(src)
        img.load()
        if img.mode not in ("RGB", "RGBA"):
            img = img.convert("RGBA")
        w, h = img.size
        longest = max(w, h)
        if longest > max_side:
            scale = max_side / float(longest)
            img = img.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.LANCZOS)
        if img.mode == "RGBA":
            img.save(dst, format="GIF", save_all=False, disposal=2)
        else:
            img = img.convert("P", palette=Image.ADAPTIVE, colors=255)
            img.save(dst, format="GIF")
        print("ok")
        return 0
    except Exception as exc:  # noqa: BLE001
        print("gif convert failed: %s" % exc, file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())