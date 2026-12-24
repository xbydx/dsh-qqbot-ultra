#!/usr/bin/env python3
"""QC pass over a directory of rendered frames.

Reads the JPEG sequence, reduces every frame to a 240x135 luminance thumbnail
and looks for two defects that make a finished video feel broken:
  * black runs  - frames whose average brightness is below 2.0
  * freeze runs - adjacent frames whose average delta is below 0.06
A run only counts when it lasts at least 0.7 s (black) or 0.8 s (freeze).

Usage: video-qc.py <frames-dir> [fps=30] [--json]
Stdout: one JSON document {ok, frames, meanMin, meanMax, blackRuns,
freezeRuns, blackSec, freezeSec} (runs list {start,end,seconds}).
"""
import glob
import json
import os
import sys

THUMB = (240, 135)
DARK_LEVEL = 2.0
STILL_DELTA = 0.06
BLACK_SECONDS = 0.7
FREEZE_SECONDS = 0.8


def load_grayscale(path):
    """Return a float32 luminance thumbnail, preferring Pillow and falling back to OpenCV."""
    try:
        from PIL import Image
        import numpy as np
        with Image.open(path) as image:
            small = image.convert("L").resize(THUMB)
            return np.asarray(small, dtype=np.float32)
    except ImportError:
        import cv2
        import numpy as np
        picture = cv2.imread(path, cv2.IMREAD_GRAYSCALE)
        if picture is None:
            raise
        return cv2.resize(picture, THUMB).astype(np.float32)


def scan(frames_dir, fps):
    files = sorted(
        name for name in glob.glob(os.path.join(frames_dir, "*"))
        if name.lower().endswith((".jpg", ".jpeg", ".png"))
    )
    import numpy as np

    levels = []
    deltas = []
    previous = None
    total = len(files)
    for path in files:
        gray = load_grayscale(path)
        levels.append(float(gray.mean()))
        if previous is not None:
            deltas.append(float(np.abs(gray - previous).mean()))
        previous = gray

    dark_floor = max(2, int(0.7 * fps))
    still_floor = max(2, int(0.8 * fps))

    def runs(flags, floor):
        """Return [first, last] index pairs (inclusive) for runs of at least `floor`."""
        collected = []
        begin = None
        for index, flag in enumerate(list(flags) + [False]):
            if flag and begin is None:
                begin = index
            elif not flag and begin is not None:
                if index - begin >= floor:
                    collected.append([begin, index - 1])
                begin = None
        return collected

    def seconds(pairs):
        return round(sum(end - start + 1 for start, end in pairs) / fps, 2)

    black = runs([level < DARK_LEVEL for level in levels], dark_floor)
    freeze = runs([delta < STILL_DELTA for delta in deltas], still_floor)
    return {
        "ok": True,
        "frames": total,
        "meanMin": round(min(levels), 2),
        "meanMax": round(max(levels), 2),
        "blackRuns": black,
        "freezeRuns": freeze,
        "blackSec": seconds(black),
        "freezeSec": seconds(freeze),
    }


def main(argv):
    if not argv:
        print(json.dumps({"ok": False, "error": "frames dir required"}))
        return 1
    frames_dir = argv[0]
    fps = 30.0
    if len(argv) > 1 and not argv[1].startswith("-"):
        try:
            fps = max(1.0, float(argv[1]))
        except ValueError:
            fps = 30.0
    if not os.path.isdir(frames_dir):
        print(json.dumps({"ok": False, "error": "frames dir not found"}))
        return 1
    report = scan(frames_dir, fps)
    if report["frames"] == 0:
        print(json.dumps({"ok": False, "error": "no frames"}))
        return 0
    print(json.dumps(report, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
