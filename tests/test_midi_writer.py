from pathlib import Path

import mido

from chartforge.charts.midi_writer import write_midi
from chartforge.charts.mapping import RESOLUTION


def test_midi_file_is_valid(tmp_path: Path):
    path = tmp_path / "notes.mid"
    tracks = {"guitar": [(0, 0, 96), (192, 4, 96)], "drums": [(0, 1, 0)]}
    write_midi(path, 120.0, tracks)
    assert path.exists()

    mid = mido.MidiFile(str(path))
    assert mid.ticks_per_beat == RESOLUTION
    names = [
        msg.name
        for track in mid.tracks
        for msg in track
        if msg.type == "track_name"
    ]
    assert "PART GUITAR" in names
    assert "PART DRUMS" in names
