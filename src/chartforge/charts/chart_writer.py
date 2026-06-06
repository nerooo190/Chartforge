"""Write the classic Clone Hero ``notes.chart`` text format."""
from __future__ import annotations

from .mapping import RESOLUTION

# .chart track section names per instrument (Expert difficulty).
TRACK_NAMES = {
    "guitar": "ExpertSingle",
    "bass": "ExpertDoubleBass",
    "drums": "ExpertDrums",
    "keys": "ExpertKeyboard",
}


def _song_section(name: str, artist: str, bpm: float, audio_file: str) -> str:
    lines = [
        "[Song]",
        "{",
        f'  Name = "{name}"',
        f'  Artist = "{artist}"',
        '  Charter = "AI Generated"',
        f"  Resolution = {RESOLUTION}",
        f'  MusicStream = "{audio_file}"',
        "}",
    ]
    return "\n".join(lines)


def _sync_section(bpm: float) -> str:
    micro_bpm = int(round(bpm * 1000))
    return "\n".join([
        "[SyncTrack]",
        "{",
        "  0 = TS 4",
        f"  0 = B {micro_bpm}",
        "}",
    ])


def _note_section(section: str, events: list[tuple[int, int, int]]) -> str:
    lines = [f"[{section}]", "{"]
    for tick, fret, length in sorted(events):
        lines.append(f"  {tick} = N {fret} {length}")
    lines.append("}")
    return "\n".join(lines)


def write_chart(
    name: str,
    artist: str,
    bpm: float,
    audio_file: str,
    tracks: dict[str, list[tuple[int, int, int]]],
) -> str:
    """Build the full .chart document as a string."""
    parts = [_song_section(name, artist, bpm, audio_file), _sync_section(bpm)]
    for instrument, events in tracks.items():
        section = TRACK_NAMES.get(instrument)
        if section:
            parts.append(_note_section(section, events))
    return "\n".join(parts) + "\n"
