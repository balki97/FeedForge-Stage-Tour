"""Draft drum hits from an isolated drum stem. Requires numpy, scipy and soundfile."""
import argparse
import json
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.ndimage import median_filter
from scipy.signal import find_peaks


def estimate(filename):
    # Compare successive short-time spectra. A rolling floor avoids treating
    # sustained bass, ringing cymbals and stem bleed as fresh strikes.
    with sf.SoundFile(filename) as stream:
        rate = stream.samplerate
        size = round(rate * 0.046)
        hop = round(rate * 0.005)
        window = np.hanning(size)
        hz = np.fft.rfftfreq(size, 1/rate)
        bands = [(42, 120), (155, 380), (1100, 3200), (5200, 12000)]
        masks = [(hz >= lo) & (hz < hi) for lo, hi in bands]
        if any(not np.any(mask) for mask in masks):
            raise ValueError("Drum analysis requires an isolated stem sampled above 13 kHz.")
        features, previous = [], np.zeros(size//2 + 1)
        for block in stream.blocks(blocksize=size+255*hop, overlap=size-hop, always_2d=True):
            mono = block.mean(axis=1)
            if len(mono) < size:
                break
            frames = np.lib.stride_tricks.sliding_window_view(mono, size)[::hop]
            spec = np.log1p(4 * np.abs(np.fft.rfft(frames * window, axis=1)))
            rises = np.maximum(0, np.diff(spec, axis=0, prepend=previous[None,:]))
            features.append(np.stack([rises[:, mask].mean(axis=1) for mask in masks], axis=1))
            previous = spec[-1]
    if not features:
        return []
    features = np.concatenate(features)
    scale = np.maximum(np.quantile(features, 0.985, axis=0), [0.035, 0.025, 0.012, 0.004])
    energy = features / scale
    kick, body, crack, metal = energy.T
    voices = np.array([kick, 0.58*body+0.42*crack, metal])
    candidates = []
    for lane, strength in enumerate(voices):
        floor = median_filter(strength, size=101, mode="nearest")
        peaks, _ = find_peaks(strength-floor, height=[0.57,0.47,0.34][lane],
                              prominence=0.27, distance=15)
        for i in peaks:
            candidates.append((int(i), lane, float(strength[i])))
    hits = []
    candidates.sort()
    i = 0
    while i < len(candidates):
        start = candidates[i][0]
        strengths = {}
        while i < len(candidates) and candidates[i][0]-start <= 6:
            _, lane, value = candidates[i]
            strengths[lane] = max(value, strengths.get(lane, 0))
            i += 1
        # Broadband snare transients also excite the kick and cymbal bands.
        low, snare, high = (strengths.get(n,0) for n in range(3))
        chosen = []
        if low and low >= 0.82*snare:
            chosen.append(("kick",low))
        if snare and snare >= 0.76*low and snare >= 0.56*high:
            chosen.append(("snare",snare))
        if high and (not chosen or high > 0.98*snare and high > 0.50*low):
            chosen.append(("hihat_closed",high))
        for piece, value in chosen:
            hits.append({"t":round((start*hop+size*0.35)/rate,5),
                         "p":piece,"v":min(127,round(55+36*value))})
    return hits


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("isolated_stem", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    hits = estimate(args.isolated_stem)
    with args.output.open("x", encoding="utf-8") as out:
        json.dump({"version":1,"hits":hits},out,separators=(",",":"))
    print(f"{len(hits)} estimated drum hits")

