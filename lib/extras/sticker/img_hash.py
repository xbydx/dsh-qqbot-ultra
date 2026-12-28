#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
img_hash.py — 计算表情包图片的感知哈希（dHash + aHash），用于相似度去重。

用法：python img_hash.py <图片路径>
输出：单行 JSON
  {"ok": true, "dhash": "16位十六进制", "ahash": "16位十六进制", "w": 宽, "h": 高}
  或 {"ok": false, "error": "原因"}

说明：
- dHash：灰度缩到 9x8，逐行比较相邻像素大小，得 64 位；对缩放/重压缩/轻微裁切较稳。
- aHash：灰度缩到 8x8，与均值比较，得 64 位；互补校验整体明暗结构。
- 透明背景按白底合成后再算（与 QQ 里看表情包的实际观感一致）。
- GIF 取第一帧。
- 依赖 Pillow（pip install pillow）；没装时输出 ok:false，由插件跳过相似度检查（不影响其它功能）。
"""
import json
import sys


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "缺少图片路径参数"}, ensure_ascii=False))
        return
    path = sys.argv[1]
    try:
        from PIL import Image
    except Exception as exc:  # Pillow 未安装
        print(json.dumps({"ok": False, "error": "pillow 未安装：" + str(exc)}, ensure_ascii=False))
        return
    try:
        im = Image.open(path)
        try:
            im.seek(0)
        except Exception:
            pass
        w, h = im.size
        im = im.convert("RGBA")
        bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
        bg.alpha_composite(im)
        gray = bg.convert("RGB").convert("L")

        # dHash 9x8 -> 64bit
        small = gray.resize((9, 8), Image.LANCZOS)
        px = list(small.getdata())
        d = 0
        for row in range(8):
            base = row * 9
            for col in range(8):
                left = px[base + col]
                right = px[base + col + 1]
                d = (d << 1) | (1 if left > right else 0)

        # aHash 8x8 -> 64bit
        s8 = gray.resize((8, 8), Image.LANCZOS)
        p8 = list(s8.getdata())
        avg = sum(p8) / float(len(p8))
        a = 0
        for v in p8:
            a = (a << 1) | (1 if v >= avg else 0)

        print(json.dumps({
            "ok": True,
            "dhash": format(d, "016x"),
            "ahash": format(a, "016x"),
            "w": w,
            "h": h,
        }, ensure_ascii=False))
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))


if __name__ == "__main__":
    main()