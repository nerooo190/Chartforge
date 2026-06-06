from pathlib import Path
import mido
import pytest

from chartforge.charts.midi_writer import write_midi
from chartforge.charts.mapping import RESOLUTION
from chartforge.pipeline import parse_ultrasinger, align_manual_lyrics, parse_midi_track, parse_midi_vocals, Note


def test_parse_ultrasinger():
    txt_content = """#TITLE:Test Song
#ARTIST:Test Artist
#BPM:120,0
#GAP:1000
: 10 4 12 Hello
: 14 4 14  world
- 18
: 20 4 16 test
E
"""
    bpm, gap, phrases = parse_ultrasinger(txt_content)
    assert bpm == 120.0
    assert gap == 1000.0
    assert len(phrases) == 2
    # Phrase 1: Hello, world
    assert len(phrases[0]) == 2
    assert phrases[0][0][3] == "Hello"
    assert phrases[0][0][2] == 72  # 12 + 60
    # Phrase 2: test
    assert len(phrases[1]) == 1
    assert phrases[1][0][3] == "test"
    assert phrases[1][0][2] == 76  # 16 + 60


def test_align_manual_lyrics():
    notes = [
        Note(time=1.0, duration=0.2, pitch=60),
        Note(time=1.5, duration=0.2, pitch=62),
        Note(time=3.5, duration=0.2, pitch=64),
    ]
    lyrics = "Hello world\nagain"
    # Note 1.0 and 1.5 should be phrase 1, Note 3.5 should be phrase 2 due to >1.5s gap
    phrases = align_manual_lyrics(notes, lyrics)
    assert len(phrases) == 2
    assert len(phrases[0]) == 2
    assert phrases[0][0][3] == "Hello"
    assert phrases[0][1][3] == "world"
    assert len(phrases[1]) == 1
    assert phrases[1][0][3] == "again"


def test_write_midi_keys_and_vocals(tmp_path: Path):
    path = tmp_path / "test_notes.mid"
    tracks = {
        "guitar": [(0, 0, 96)],
        "keys": [(0, 1, 96)]
    }
    vocals = [
        [(0, 60, 48, "Hello"), (96, 62, 48, "world")]
    ]
    
    write_midi(path, 120.0, tracks, vocals)
    assert path.exists()

    mid = mido.MidiFile(str(path))
    track_names = [
        msg.name
        for track in mid.tracks
        for msg in track
        if msg.type == "track_name"
    ]
    assert "PART GUITAR" in track_names
    assert "PART KEYS" in track_names
    assert "PART VOCALS" in track_names

    # Check that lyrics and note 105 phrase marker exist in PART VOCALS track
    vocals_track = None
    for track in mid.tracks:
        is_vocals = any(msg.type == "track_name" and msg.name == "PART VOCALS" for msg in track)
        if is_vocals:
            vocals_track = track
            break
            
    assert vocals_track is not None
    
    # Check for Note 105 (phrase) and Note 60, 62, and lyrics
    note_ons = [msg.note for msg in vocals_track if msg.type == "note_on"]
    lyrics = [msg.text for msg in vocals_track if msg.type == "lyrics"]
    
    assert 105 in note_ons
    assert 60 in note_ons
    assert 62 in note_ons
    assert "Hello" in lyrics
    assert "world" in lyrics
