# -*- coding: utf-8 -*-
"""图片小工具（Pillow）：给图片加字（做表情包）、静态图转 GIF。

子命令：
  add_text <src> <dst> <text> [--position bottom|top|center] [--font-size N]
           [--color FFFFFF] [--stroke 000000] [--font /path/to/font.ttf]
  to_gif   <src> <dst> [max_side]

失败时把原因写到 stderr 并以非 0 退出，由 Node 侧转成可读错误。
"""
import argparse
import os
import sys

FONT_CANDIDATES = [
    # Windows
    r"C:\Windows\Fonts\msyhbd.ttc", r"C:\Windows\Fonts\msyh.ttc", r"C:\Windows\Fonts\simhei.ttf",
    r"C:\Windows\Fonts\simsun.ttc", r"C:\Windows\Fonts\Dengb.ttf",
    # macOS
    "/System/Library/Fonts/PingFang.ttc", "/System/Library/Fonts/STHeiti Medium.ttc",
    "/Library/Fonts/Arial Unicode.ttf",
    # Linux
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
]


def parse_color(text, default):
    s = (text or default).strip().lstrip("#")
    if len(s) == 6:
        return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))
    if len(s) == 8:
        return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16), int(s[6:8], 16))
    return (255, 255, 255) if s.upper().startswith("FFF") else (0, 0, 0)


def find_font(explicit):
    if explicit and os.path.isfile(explicit):
        return explicit
    for path in FONT_CANDIDATES:
        if os.path.isfile(path):
            return path
    return None


def wrap(draw, text, font, max_w):
    lines = []
    cur = ""
    for ch in text:
        if ch == "\n":
            lines.append(cur)
            cur = ""
            continue
        trial = cur + ch
        box = draw.textbbox((0, 0), trial, font=font)
        if cur and (box[2] - box[0]) > max_w:
            lines.append(cur)
            cur = ch
        else:
            cur = trial
    if cur:
        lines.append(cur)
    return lines or [""]


def cmd_add_text(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument("src"); ap.add_argument("dst"); ap.add_argument("text")
    ap.add_argument("--position", default="bottom", choices=["bottom", "top", "center"])
    ap.add_argument("--font-size", type=int, default=0)
    ap.add_argument("--color", default="FFFFFF")
    ap.add_argument("--stroke", default="000000")
    ap.add_argument("--font", default="")
    ap.add_argument("--stroke-width", type=int, default=0)
    a = ap.parse_args(argv)

    from PIL import Image, ImageDraw, ImageFont
    img = Image.open(a.src).convert("RGBA")
    w, h = img.size
    font_path = find_font(a.font)
    size = a.font_size if a.font_size > 0 else max(20, int(min(w, h) * 0.10))
    font = ImageFont.truetype(font_path, size) if font_path else ImageFont.load_default()
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    lines = wrap(draw, a.text, font, int(w * 0.92))
    # 行高
    sample = draw.textbbox((0, 0), "国Ag", font=font)
    line_h = int((sample[3] - sample[1]) * 1.25)
    total_h = line_h * len(lines)
    margin = max(8, int(min(w, h) * 0.04))
    if a.position == "top":
        y = margin
    elif a.position == "center":
        y = max(0, (h - total_h) // 2)
    else:
        y = max(0, h - total_h - margin)
    fill = parse_color(a.color, "FFFFFF")
    stroke_fill = parse_color(a.stroke, "000000")
    sw = a.stroke_width if a.stroke_width > 0 else max(1, size // 14)
    for line in lines:
        box = draw.textbbox((0, 0), line, font=font)
        tw = box[2] - box[0]
        x = max(0, (w - tw) // 2)
        draw.text((x, y), line, font=font, fill=fill, stroke_width=sw, stroke_fill=stroke_fill)
        y += line_h
    out = Image.alpha_composite(img, layer).convert("RGB")
    out.save(a.dst)
    print("ok")
    return 0


def cmd_to_gif(argv):
    if len(argv) < 2:
        print("usage: imgtool.py to_gif <src> <dst> [max_side]", file=sys.stderr)
        return 2
    src, dst = argv[0], argv[1]
    max_side = int(argv[2]) if len(argv) > 2 else 512
    from PIL import Image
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


def main():
    if len(sys.argv) < 2:
        print(__doc__, file=sys.stderr)
        return 2
    cmd, rest = sys.argv[1], sys.argv[2:]
    try:
        from PIL import Image  # noqa: F401
    except Exception as exc:  # noqa: BLE001
        print("Pillow 未安装（pip install pillow）：%s" % exc, file=sys.stderr)
        return 3
    try:
        if cmd == "add_text":
            return cmd_add_text(rest)
        if cmd == "to_gif":
            return cmd_to_gif(rest)
        print("unknown command: %s" % cmd, file=sys.stderr)
        return 2
    except SystemExit as exc:  # argparse 参数错误
        return int(exc.code or 2)
    except Exception as exc:  # noqa: BLE001
        print("imgtool failed: %s" % exc, file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())