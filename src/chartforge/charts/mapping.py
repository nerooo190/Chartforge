"""Map transcribed notes onto Clone Hero lanes.

Clone Hero .chart fret values for the 5-lane instruments:
    0=green 1=red 2=yellow 3=blue 4=orange

Drum lane values:
    0=kick 1=red(snare) 2=yellow 3=blue 4=green
"""
from __future__ import annotations

from ..audio.transcription import Note

RESOLUTION = 192  # ticks per quarter note (standard for .chart)


def seconds_to_tick(seconds: float, bpm: float) -> int:
    """Convert an absolute time in seconds to chart ticks at a fixed BPM."""
    quarter_notes = seconds * bpm / 60.0
    return max(0, int(round(quarter_notes * RESOLUTION)))


def pitch_to_fret(pitch: int, lo: int, hi: int) -> int:
    """Map a MIDI pitch into one of the 5 frets across the [lo, hi] range."""
    if hi <= lo:
        return 0
    pos = (pitch - lo) / (hi - lo)
    return int(min(4, max(0, round(pos * 4))))


def map_pitched(notes: list[Note], bpm: float) -> list[tuple[int, int, int]]:
    """Return (tick, fret, length_ticks) tuples for a pitched instrument."""
    if not notes:
        return []
    pitches = [n.pitch for n in notes if n.pitch >= 0]
    lo, hi = (min(pitches), max(pitches)) if pitches else (40, 76)
    events: list[tuple[int, int, int]] = []
    for n in notes:
        tick = seconds_to_tick(n.time, bpm)
        fret = pitch_to_fret(n.pitch, lo, hi)
        length = seconds_to_tick(n.time + n.duration, bpm) - tick
        events.append((tick, fret, max(0, length)))
    return events


DRUM_LANE = {0: 0, 1: 1, 2: 2, 3: 3, 4: 4}


def map_drums(notes: list[Note], bpm: float) -> list[tuple[int, int, int]]:
    """Return (tick, lane, 0) tuples for the drum track."""
    events: list[tuple[int, int, int]] = []
    for n in notes:
        tick = seconds_to_tick(n.time, bpm)
        lane = DRUM_LANE.get(int(n.pitch), 1)
        events.append((tick, lane, 0))
    return events
