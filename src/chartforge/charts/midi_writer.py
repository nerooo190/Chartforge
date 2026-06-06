"""Write a ``notes.mid`` file in the format YARG / Clone Hero understands."""
from __future__ import annotations

from pathlib import Path

import mido

from .mapping import RESOLUTION

# Expert difficulty base note numbers per instrument track in the MIDI spec.
EXPERT_BASE = {
    "guitar": 96,
    "bass": 96,
    "drums": 96,
    "keys": 96,
}
TRACK_TITLE = {
    "guitar": "PART GUITAR",
    "bass": "PART BASS",
    "drums": "PART DRUMS",
    "keys": "PART KEYS",
}


def write_midi(
    path: Path,
    bpm: float,
    tracks: dict[str, list[tuple[int, int, int]]],
    vocals: list[list[tuple[int, int, int, str]]] | None = None,
) -> None:
    mid = mido.MidiFile(ticks_per_beat=RESOLUTION)

    tempo_track = mido.MidiTrack()
    tempo_track.append(mido.MetaMessage("set_tempo", tempo=mido.bpm2tempo(bpm), time=0))
    mid.tracks.append(tempo_track)

    for instrument, events in tracks.items():
        base = EXPERT_BASE.get(instrument)
        title = TRACK_TITLE.get(instrument)
        if base is None or title is None:
            continue
        track = mido.MidiTrack()
        track.append(mido.MetaMessage("track_name", name=title, time=0))
        # Build absolute (tick, type, note) then convert to delta time.
        timeline: list[tuple[int, str, int]] = []
        for tick, fret, length in events:
            note = base + min(fret, 4)
            timeline.append((tick, "on", note))
            timeline.append((tick + max(length, 1), "off", note))
        timeline.sort(key=lambda e: (e[0], e[1] == "on"))
        prev = 0
        for tick, kind, note in timeline:
            delta = max(0, tick - prev)
            prev = tick
            msg = "note_on" if kind == "on" else "note_off"
            vel = 100 if kind == "on" else 0
            track.append(mido.Message(msg, note=note, velocity=vel, time=delta))
        mid.tracks.append(track)

    # Write PART VOCALS track if vocals are present
    if vocals:
        track = mido.MidiTrack()
        track.append(mido.MetaMessage("track_name", name="PART VOCALS", time=0))
        
        timeline: list[tuple[int, str, any]] = []
        for phrase in vocals:
            if not phrase:
                continue
            phrase_start = phrase[0][0]
            phrase_end = phrase[-1][0] + max(phrase[-1][2], 1)
            # Add phrase marker
            timeline.append((phrase_start, "on", 105))
            timeline.append((phrase_end, "off", 105))
            for tick, note_num, length, lyric in phrase:
                timeline.append((tick, "on", note_num))
                timeline.append((tick + max(length, 1), "off", note_num))
                if lyric:
                    timeline.append((tick, "lyric", lyric))
        
        # Sort key: tick first, then off events, then lyrics, then on events
        def sort_key(e):
            tick, kind, val = e
            prio = 0
            if kind == "off":
                prio = 0
            elif kind == "lyric":
                prio = 1
            elif kind == "on":
                prio = 2
            return (tick, prio)
            
        timeline.sort(key=sort_key)
        
        prev = 0
        for tick, kind, val in timeline:
            delta = max(0, tick - prev)
            prev = tick
            if kind == "on":
                track.append(mido.Message("note_on", note=val, velocity=100, time=delta))
            elif kind == "off":
                track.append(mido.Message("note_off", note=val, velocity=0, time=delta))
            elif kind == "lyric":
                track.append(mido.MetaMessage("lyrics", text=val, time=delta))
        mid.tracks.append(track)

    mid.save(str(path))
