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

SAMPLE_RATE = 48000
PEAK_DBFS = -1.5
NOISE_SEED = 20261110


def parse_args(argv):
    """Read duration, cuts and output path from the positional CLI arguments."""
    seconds = float(argv[1]) if len(argv) > 1 else 12.0
    cuts = []
    if len(argv) > 2 and argv[2]:
        cuts = [float(value) for value in json.loads(argv[2])]
    if not cuts:
        cuts = [seconds * fraction for fraction in (0.16, 0.34, 0.52, 0.70, 0.88)]
    destination = argv[3] if len(argv) > 3 else 'audio-bed.wav'
    return seconds, cuts, destination


def drone_layer(clock):
    """Slow, breathing harmonic pad around A1."""
    pad = (
        0.220 * np.sin(2 * np.pi * 55.00 * clock)
        + 0.110 * np.sin(2 * np.pi * 110.00 * clock + 0.40)
        + 0.055 * np.sin(2 * np.pi * 164.81 * clock + 1.10)
        + 0.022 * np.sin(2 * np.pi * 220.00 * clock + 2.00)
    )
    breath = 0.72 + 0.28 * np.sin(2 * np.pi * 0.05 * clock - np.pi / 2)
    return pad * breath


def pulse_layers(clock):
    """Short heartbeat thump every 0.5 s plus a deeper two-second sub swell."""
    thump_phase = np.mod(clock, 0.5)
    thump = 0.26 * np.sin(2 * np.pi * 58.0 * clock) * np.exp(-15.0 * thump_phase)
    swell_phase = np.mod(clock, 2.0)
    swell = 0.14 * np.sin(2 * np.pi * 41.0 * clock) * np.exp(-6.0 * swell_phase)
    return thump + swell


def impact_layer(clock, cut_times):
    """Downward-sweeping hit decaying away from every cut point."""
    total = np.zeros_like(clock)
    for moment in cut_times:
        since = clock - float(moment)
        active = since >= 0
        elapsed = np.where(active, since, 0.0)
        decay = np.exp(-3.2 * elapsed) * active
        sweep = 74.0 - 26.0 * np.minimum(elapsed, 1.0)
        total += 0.42 * decay * np.sin(2 * np.pi * sweep * elapsed)
    return total


def air_layer(clock, rng, count):
    """Band-limited noise with a slow swell, built with a one-pole low-pass."""
    raw = rng.normal(0.0, 1.0, count)
    smoothed = np.empty_like(raw)
    smoothed[0] = 0.0
    alpha = 0.02
    for index in range(1, count):
        smoothed[index] = smoothed[index - 1] + alpha * (raw[index] - smoothed[index - 1])
    swell = 0.5 + 0.5 * np.sin(2 * np.pi * 0.037 * clock + 2.2)
    return 0.09 * smoothed * swell


def shimmer_layer(clock):
    """Faint high sine that rises and falls on its own slow cycle."""
    swell = 0.5 + 0.5 * np.sin(2 * np.pi * 0.11 * clock + 0.7)
    return 0.012 * np.sin(2 * np.pi * 440.0 * clock) * swell


def widen_stereo(mono):
    """Create a slightly widened stereo pair with an 11 ms right-channel delay."""
    delay_samples = int(0.011 * SAMPLE_RATE)
    left = mono.copy()
    right = np.concatenate([np.zeros(delay_samples), mono[:-delay_samples]]) * 0.97
    center = (left + right) / 2
    left = center + (left - center) * 1.15
    right = center + (right - center) * 1.15
    return left, right


def apply_fades(left, right, clock, total_seconds):
    """Smooth fade-in over 0.9 s and fade-out over the final 1.4 s."""
    fade_in = np.clip(clock / 0.9, 0.0, 1.0)
    fade_out = np.clip((total_seconds - clock) / 1.4, 0.0, 1.0)
    envelope = (fade_in * fade_out) ** 1.2
    return left * envelope, right * envelope


def normalize(left, right):
    """Scale both channels so the loudest sample sits at PEAK_DBFS."""
    peak = max(float(np.max(np.abs(left))), float(np.max(np.abs(right))), 1e-12)
    target = 10 ** (PEAK_DBFS / 20)
    gain = target / peak
    return left * gain, right * gain, peak


def write_wav(destination, left, right):
    """Interleave two float channels as little-endian 16-bit PCM and write WAV."""
    frames = np.empty((left.size, 2), dtype=np.int16)
    frames[:, 0] = np.clip(left * 32767.0, -32768, 32767).astype(np.int16)
    frames[:, 1] = np.clip(right * 32767.0, -32768, 32767).astype(np.int16)
    with wave.open(destination, 'wb') as handle:
        handle.setnchannels(2)
        handle.setsampwidth(2)
        handle.setframerate(SAMPLE_RATE)
        handle.writeframes(frames.tobytes())


def main():
    duration, cuts, destination = parse_args(sys.argv)
    sample_count = int(SAMPLE_RATE * duration)
    clock = np.arange(sample_count) / SAMPLE_RATE
    rng = np.random.default_rng(NOISE_SEED)

    mono = (
        drone_layer(clock)
        + pulse_layers(clock)
        + impact_layer(clock, cuts)
        + air_layer(clock, rng, sample_count)
        + shimmer_layer(clock)
    )

    left, right = widen_stereo(mono)
    left, right = apply_fades(left, right, clock, duration)
    left, right, raw_peak = normalize(left, right)

    rms = np.sqrt(np.mean(((left + right) / 2) ** 2))
    peak_db = 20 * np.log10(raw_peak * (10 ** (PEAK_DBFS / 20) / raw_peak))
    rms_db = 20 * np.log10(rms)
    print('peak', round(peak_db, 2), 'dBFS rms', round(rms_db, 2), 'dBFS')

    write_wav(destination, left, right)
    print('wrote', destination)


if __name__ == '__main__':
    main()
