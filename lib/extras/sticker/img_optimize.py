"""表情包自动整理（v0.16.0，功能15）：裁掉纯色黑边/白边 + 缩到不超过 512px + 优化体积。GIF 动图保持不动。"""
import json
import sys

try:
    from PIL import Image, ImageChops
except Exception as e:
    print(json.dumps({"ok": False, "error": f"Pillow unavailable: {e}"}))
    sys.exit(0)


def main():
    src = sys.argv[1]
    before = None
    try:
        import os
        before = os.path.getsize(src)
        im = Image.open(src)
        if getattr(im, "is_animated", False):
            print(json.dumps({"ok": True, "changed": False, "reason": "animated"}))
            return
        changed = False
        fmt = im.format or "PNG"
        im = im.convert("RGBA") if fmt in ("PNG", "WEBP") else im.convert("RGB")
        w, h = im.size
        # 裁掉与四角近似的纯色边框
        rgb = im.convert("RGB")
        corners = [im.getpixel((0, 0)), im.getpixel((w - 1, 0)), im.getpixel((0, h - 1)), im.getpixel((w - 1, h - 1))]
        bg = min(corners, key=lambda c: sum(abs(a - b) for a, b in zip(c, corners[0])))
        bg_rgb = tuple(bg[:3])
        diff = ImageChops.difference(rgb, Image.new("RGB", im.size, bg_rgb))
        bbox = diff.getbbox()
        if bbox and (bbox[2] - bbox[0] >= 24) and (bbox[3] - bbox[1] >= 24) and bbox != (0, 0, w, h):
            im = im.crop(bbox)
            changed = True
        if max(im.size) > 512:
            im.thumbnail((512, 512), Image.LANCZOS)
            changed = True
        if not changed:
            print(json.dumps({"ok": True, "changed": False, "bytes": before}))
            return
        if fmt == "JPEG":
            im.convert("RGB").save(src, "JPEG", quality=85, optimize=True)
        elif fmt == "WEBP":
            im.save(src, "WEBP", quality=85, method=6)
        else:
            im.save(src, "PNG", optimize=True)
        after = os.path.getsize(src)
        print(json.dumps({"ok": True, "changed": True, "before": before, "after": after}))
    except Exception as e:
        print(json.dumps({"ok": False, "error": str(e)}))


if __name__ == "__main__":
    main()