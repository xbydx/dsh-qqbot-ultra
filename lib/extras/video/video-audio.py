#!/usr/bin/env python3
"""Synthesize a low, looping ambient bed for a code-animation video.

Usage: video-audio.py <duration-seconds> <cuts-json> <out.wav>

<duration-seconds>  total length in seconds (float)
<cuts-json>         JSON array of cut times in seconds; empty uses defaults
<out.wav>           destination path for 16-bit stereo 48 kHz PCM

The bed is deterministic: the same arguments always produce the same samples.
"""

import json
import sys
import wave

import numpy as np

SR = 48000
SEED = 20261110
TARGET_PEAK_DB = -1.5
DEFAULT_SHARES = (0.16, 0.34, 0.52, 0.70, 0.88)


def command_line(argv):
    seconds = float(argv[1]) if len(argv) > 1 else 12.0
    cuts = []
    if len(argv) > 2 and argv[2]:
        cuts = [float(x) for x in json.loads(argv[2])]
    if not cuts:
        cuts = [seconds * share for share in DEFAULT_SHARES]
    destination = argv[3] if len(argv) > 3 else "audio-bed.wav"
    return seconds, cuts, destination


def oscillator(t, hz, phase=0.0):
    return np.sin(2.0 * np.pi * hz * t + phase)


def bed_mix(t, cuts, count, rng):
    """Sum all sound layers into a mono float signal."""
    # 1. breathing pad: four partials around A1, amplitude-modulated at 0.05 Hz
    pad = (0.220 * oscillator(t, 55.00)
           + 0.110 * oscillator(t, 110.00, 0.40)
           + 0.055 * oscillator(t, 164.81, 1.10)
           + 0.022 * oscillator(t, 220.00, 2.00))
    pad *= 0.72 + 0.28 * oscillator(t, 0.05, -np.pi / 2.0)

    # 2. heartbeat: short thump every half second, deeper swell every 2 s
    thump = 0.26 * oscillator(t, 58.0) * np.exp(-15.0 * np.mod(t, 0.5))
    swell = 0.14 * oscillator(t, 41.0) * np.exp(-6.0 * np.mod(t, 2.0))

    # 3. cut hits: a falling sweep starting at each cut, decaying over ~1 s
    hits = np.zeros_like(t)
    for cut in cuts:
        delta = t - float(cut)
        live = delta >= 0
        age = np.where(live, delta, 0.0)
        frequency = 74.0 - 26.0 * np.minimum(age, 1.0)
        hits += 0.42 * np.exp(-3.2 * age) * live * np.sin(2.0 * np.pi * frequency * age)

    # 4. air: seeded white noise smoothed by a one-pole filter, slowly swelling
    white = rng.normal(0.0, 1.0, count)
    smoothed = np.empty(count, dtype=np.float64)
    smoothed[0] = 0.0
    alpha = 0.02
    for i in range(1, count):
        smoothed[i] = smoothed[i - 1] + alpha * (white[i] - smoothed[i - 1])
    air = 0.09 * smoothed * (0.5 + 0.5 * np.sin(2.0 * np.pi * 0.037 * t + 2.2))

    # 5. shimmer: faint 440 Hz tone pulsing at 0.11 Hz
    shimmer = 0.012 * oscillator(t, 440.0) * (0.5 + 0.5 * np.sin(2.0 * np.pi * 0.11 * t + 0.7))

    return pad + thump + swell + hits + air + shimmer


def stereo_pair(mono):
    """Spread the mono bed: right channel delayed 11 ms, both slightly widened."""
    lag = int(0.011 * SR)
    left = mono
    right = np.concatenate([np.zeros(lag), mono[:-lag]]) * 0.97
    middle = 0.5 * (left + right)
    return middle + 1.15 * (left - middle), middle + 1.15 * (right - middle)


def master(left, right, t, seconds):
    """Fade edges, normalise to TARGET_PEAK_DB, return channels and RMS in dBFS."""
    rise = np.clip(t / 0.9, 0.0, 1.0)
    fall = np.clip((seconds - t) / 1.4, 0.0, 1.0)
    shape = (rise * fall) ** 1.2
    left = left * shape
    right = right * shape

    peak = max(float(np.max(np.abs(left))), float(np.max(np.abs(right))), 1e-12)
    target = 10.0 ** (TARGET_PEAK_DB / 20.0)
    gain = target / peak
    left *= gain
    right *= gain
    residual = float(np.sqrt(np.mean((0.5 * (left + right)) ** 2)))
    return left, right, 20.0 * np.log10(residual if residual > 0 else 1e-12)


def save(left, right, destination):
    frames = np.column_stack((
        np.clip(left * 32767.0, -32768, 32767).astype(np.int16),
        np.clip(right * 32767.0, -32768, 32767).astype(np.int16),
    ))
    with wave.open(destination, "wb") as stream:
        stream.setnchannels(2)
        stream.setsampwidth(2)
        stream.setframerate(SR)
        stream.writeframes(frames.tobytes())


def main():
    seconds, cuts, destination = command_line(sys.argv)
    count = int(SR * seconds)
    t = np.arange(count, dtype=np.float64) / SR
    rng = np.random.default_rng(SEED)

    mono = bed_mix(t, cuts, count, rng)
    left, right = stereo_pair(mono)
    left, right, rms_db = master(left, right, t, seconds)
    save(left, right, destination)
    print("peak", round(TARGET_PEAK_DB, 2), "dBFS rms", round(rms_db, 2), "dBFS")
    print("wrote", destination)


if __name__ == "__main__":
    main()
