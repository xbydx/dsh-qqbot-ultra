#!/usr/bin/env python3
"""Cheap visual QC over a rendered JPEG frame sequence.

Usage: video-qc.py <frames-dir> [fps]

Reports luminance means, frame-to-frame differences, and the runs of frames
that are (near) black or effectively frozen. Output is a single JSON object
on stdout.
"""
import glob
import json
import os
import sys

import numpy as np
from PIL import Image

SAMPLE_SIZE = (240, 135)
BLACK_MEAN_LIMIT = 2.0
FREEZE_DIFF_LIMIT = 0.06
MIN_BLACK_FRAMES = 2
MIN_FREEZE_FRAMES = 2


def load_frames(frames_dir):
    """Return sorted JPEG paths, or an empty list when the directory is bare."""
    return sorted(glob.glob(os.path.join(frames_dir, '*.jpg')))


def measure_series(files):
    """Luminance mean per frame, plus mean absolute difference to the previous frame."""
    means = []
    deltas = []
    previous = None
    for filename in files:
        grayscale = Image.open(filename).convert('L').resize(SAMPLE_SIZE)
        pixels = np.asarray(grayscale, dtype=np.float32)
        means.append(float(pixels.mean()))
        if previous is not None:
            deltas.append(float(np.abs(pixels - previous).mean()))
        previous = pixels
    return means, deltas


def runs_at_least(values, below_limit, minimum_length):
    """Find [first_index, last_index] spans where values stay under a limit."""
    spans = []
    span_start = None
    for index, value in enumerate(values):
        if value < below_limit:
            if span_start is None:
                span_start = index
            continue
        if span_start is not None:
            if index - span_start >= minimum_length:
                spans.append([span_start, index - 1])
            span_start = None
    if span_start is not None and len(values) - span_start >= minimum_length:
        spans.append([span_start, len(values) - 1])
    return spans


def span_seconds(spans, fps):
    """Convert inclusive frame spans into seconds."""
    return round(sum(last - first + 1 for first, last in spans) / fps, 2)


def analyze(frames_dir, fps):
    files = load_frames(frames_dir)
    if not files:
        return {'ok': False, 'error': 'no frames'}

    means, deltas = measure_series(files)
    black_runs = runs_at_least(means, BLACK_MEAN_LIMIT, max(MIN_BLACK_FRAMES, int(0.7 * fps)))
    freeze_runs = runs_at_least(deltas, FREEZE_DIFF_LIMIT, max(MIN_FREEZE_FRAMES, int(0.8 * fps)))

    return {
        'ok': True,
        'frames': len(files),
        'meanMin': round(min(means), 2),
        'meanMax': round(max(means), 2),
        'blackRuns': black_runs,
        'freezeRuns': freeze_runs,
        'blackSec': span_seconds(black_runs, fps),
        'freezeSec': span_seconds(freeze_runs, fps),
    }


def main():
    if len(sys.argv) < 2:
        print(json.dumps({'ok': False, 'error': 'frames dir required'}))
        return
    frames_dir = sys.argv[1]
    fps = float(sys.argv[2]) if len(sys.argv) > 2 else 30.0
    print(json.dumps(analyze(frames_dir, fps), ensure_ascii=False))


if __name__ == '__main__':
    main()
