"""Tempo, beat and sync-offset detection using librosa."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import librosa
import numpy as np


@dataclass
class TempoInfo:
    bpm: float
    beat_times: np.ndarray  # seconds
    offset: float           # seconds before the first detected beat


def detect_tempo(audio_path: Path) -> TempoInfo:
    """Estimate global BPM, beat positions and the lead-in offset."""
    y, sr = librosa.load(str(audio_path), mono=True)
    tempo, beats = librosa.beat.beat_track(y=y, sr=sr, units="time")
    bpm = float(np.atleast_1d(tempo)[0])
    beat_times = np.asarray(beats, dtype=float)
    offset = float(beat_times[0]) if beat_times.size else 0.0
    return TempoInfo(bpm=bpm, beat_times=beat_times, offset=offset)
