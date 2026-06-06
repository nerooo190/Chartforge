"""Best-effort transcription of stems into timed musical events.

Note accuracy is an approximation, not human-quality charting.
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import librosa
import numpy as np


@dataclass
class Note:
    time: float       # onset time in seconds
    duration: float   # seconds (0 for instantaneous hits)
    pitch: int        # MIDI note number; -1 when pitch is irrelevant (drums)


def transcribe_pitched(audio_path: Path) -> list[Note]:
    """Approximate monophonic notes for a pitched stem (guitar/bass/vocals)."""
    y, sr = librosa.load(str(audio_path), mono=True)
    f0, voiced, _ = librosa.pyin(
        y,
        fmin=float(librosa.note_to_hz("C2")),
        fmax=float(librosa.note_to_hz("C7")),
        sr=sr,
    )
    times = librosa.times_like(f0, sr=sr)
    notes: list[Note] = []
    start: float | None = None
    last_midi: int | None = None
    for t, hz, is_voiced in zip(times, f0, voiced):
        midi = int(round(librosa.hz_to_midi(hz))) if (is_voiced and hz and not np.isnan(hz)) else None
        if midi != last_midi:
            if start is not None and last_midi is not None:
                notes.append(Note(time=start, duration=max(t - start, 0.0), pitch=last_midi))
            start = t if midi is not None else None
            last_midi = midi
    if start is not None and last_midi is not None:
        notes.append(Note(time=start, duration=0.05, pitch=last_midi))
    return notes


def transcribe_drums(audio_path: Path) -> list[Note]:
    """Approximate drum hits via onset detection on the drums stem.

    Spectral centroid at each onset is used as a coarse proxy to spread hits
    across drum lanes (low -> kick, high -> cymbals).
    """
    y, sr = librosa.load(str(audio_path), mono=True)
    onsets = librosa.onset.onset_detect(y=y, sr=sr, units="time", backtrack=True)
    centroid = librosa.feature.spectral_centroid(y=y, sr=sr)[0]
    c_times = librosa.times_like(centroid, sr=sr)
    notes: list[Note] = []
    for t in onsets:
        idx = int(np.argmin(np.abs(c_times - t)))
        # encode the centroid band into the pitch field for later lane mapping
        band = int(np.clip(centroid[idx] / 1000.0, 0, 4))
        notes.append(Note(time=float(t), duration=0.0, pitch=band))
    return notes
