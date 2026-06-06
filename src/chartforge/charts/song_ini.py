"""Write the ``song.ini`` metadata file."""
from __future__ import annotations


def write_song_ini(name: str, artist: str, bpm: float, length_ms: int = 0) -> str:
    lines = [
        "[song]",
        f"name = {name}",
        f"artist = {artist}",
        "charter = AI Generated",
        "album = AI Generated Charts",
        "genre = Unknown",
        f"diff_guitar = 3",
        f"diff_bass = 3",
        f"diff_drums = 3",
        f"song_length = {length_ms}",
        f"delay = 0",
        f"; detected BPM: {bpm:.2f}",
    ]
    return "\n".join(lines) + "\n"
