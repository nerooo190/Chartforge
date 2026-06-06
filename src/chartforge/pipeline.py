"""End-to-end pipeline: audio in -> Clone Hero / YARG song folder out."""
from __future__ import annotations

import shutil
import zipfile
from pathlib import Path

import mido

from .audio.separation import separate_stems
from .audio.tempo import detect_tempo
from .audio.transcription import transcribe_drums, transcribe_pitched, Note
from .charts.chart_writer import write_chart
from .charts.mapping import map_drums, map_pitched, seconds_to_tick
from .charts.midi_writer import write_midi
from .charts.song_ini import write_song_ini


def transcribe_lyrics_ai(vocals_path: Path) -> str:
    """Try to transcribe vocals audio using SpeechRecognition."""
    try:
        import speech_recognition as sr
        r = sr.Recognizer()
        with sr.AudioFile(str(vocals_path)) as source:
            audio_data = r.record(source)
        return r.recognize_google(audio_data)
    except Exception as e:
        print(f"Speech recognition error: {e}")
        return ""


def parse_ultrasinger(txt_content: str) -> tuple[float, float, list[list[tuple[float, float, int, str]]]]:
    """Parse UltraStar txt content and return (bpm, gap, phrases) with raw timings (seconds)."""
    bpm = 120.0
    gap = 0.0
    phrases: list[list[tuple[float, float, int, str]]] = []
    current_phrase: list[tuple[float, float, int, str]] = []
    
    for line in txt_content.splitlines():
        line = line.strip()
        if not line:
            continue
        if line.startswith("#"):
            parts = line[1:].split(":", 1)
            if len(parts) == 2:
                key = parts[0].upper()
                val = parts[1].strip()
                if key == "BPM":
                    bpm = float(val.replace(",", "."))
                elif key == "GAP":
                    gap = float(val.replace(",", "."))
        elif line.startswith("-"):
            if current_phrase:
                phrases.append(current_phrase)
                current_phrase = []
        elif line.startswith("E"):
            break
        elif line[0] in (":", "*", "F"):
            parts = line.split(None, 4)
            if len(parts) >= 4:
                start_beat = int(parts[1])
                duration_beats = int(parts[2])
                pitch = int(parts[3])
                lyric = parts[4] if len(parts) == 5 else ""
                
                # UltraStar: beat duration is 60 / (BPM * 4)
                sec = gap / 1000.0 + start_beat * (60.0 / (bpm * 4.0))
                dur_sec = duration_beats * (60.0 / (bpm * 4.0))
                midi_note = pitch + 60
                
                current_phrase.append((sec, dur_sec, midi_note, lyric))
                
    if current_phrase:
        phrases.append(current_phrase)
        
    return bpm, gap, phrases


def align_manual_lyrics(notes: list[Note], lyrics_text: str) -> list[list[tuple[float, float, int, str]]]:
    """Align manual lyrics (word by word) to detected vocal notes and group them into phrases by newline."""
    lines = [line.strip() for line in lyrics_text.splitlines() if line.strip()]
    if not lines:
        lines = ["la la la"]

    # Group detected notes into phrases based on silence threshold (> 1.5 seconds)
    note_phrases: list[list[Note]] = []
    current_phrase: list[Note] = []
    prev_end = 0.0
    for n in notes:
        if current_phrase and (n.time - prev_end > 1.5):
            note_phrases.append(current_phrase)
            current_phrase = []
        current_phrase.append(n)
        prev_end = n.time + n.duration
    if current_phrase:
        note_phrases.append(current_phrase)

    # Match lines of text to note phrases
    phrases: list[list[tuple[float, float, int, str]]] = []
    for i, note_phrase in enumerate(note_phrases):
        line_idx = min(i, len(lines) - 1)
        words = lines[line_idx].split()
        if not words:
            words = ["la"]
            
        phrase_events: list[tuple[float, float, int, str]] = []
        for j, n in enumerate(note_phrase):
            if j < len(words):
                lyric = words[j]
            else:
                lyric = "" # No more words for this note
                
            # If it's the last note of the phrase, append any remaining words
            if j == len(note_phrase) - 1 and len(words) > len(note_phrase):
                extra_words = " " + " ".join(words[j+1:])
                lyric += extra_words
                
            phrase_events.append((n.time, n.duration, n.pitch if n.pitch >= 0 else 60, lyric))
        phrases.append(phrase_events)
        
    return phrases


def parse_midi_track(midi_path: Path, track_name: str) -> list[tuple[int, int, int]]:
    """Parse a single MIDI file track and map to (tick, fret, length)."""
    try:
        mid = mido.MidiFile(str(midi_path))
        target_track = None
        for track in mid.tracks:
            for msg in track:
                if msg.is_meta and msg.type == "track_name" and msg.name == track_name:
                    target_track = track
                    break
            if target_track:
                break
                
        if target_track is None:
            # Fallback to first track with note_ons
            for track in mid.tracks:
                if any(msg.type == "note_on" for msg in track):
                    target_track = track
                    break
                    
        if not target_track:
            return []
            
        events: list[tuple[int, int, int]] = []
        active_notes: dict[int, int] = {}
        current_tick = 0
        for msg in target_track:
            current_tick += msg.time
            if msg.type == "note_on" and msg.velocity > 0:
                active_notes[msg.note] = current_tick
            elif msg.type in ("note_off", "note_on"):
                if msg.note in active_notes:
                    start_tick = active_notes.pop(msg.note)
                    length = current_tick - start_tick
                    fret = max(0, min(4, msg.note - 96))
                    events.append((start_tick, fret, length))
        return sorted(events)
    except Exception as e:
        print(f"Error parsing MIDI track {track_name}: {e}")
        return []


def parse_midi_vocals(midi_path: Path) -> list[list[tuple[int, int, int, str]]]:
    """Parse vocal track with lyrics from MIDI file."""
    try:
        mid = mido.MidiFile(str(midi_path))
        target_track = None
        for track in mid.tracks:
            for msg in track:
                if msg.is_meta and msg.type == "track_name" and msg.name in ("PART VOCALS", "PART_VOCALS"):
                    target_track = track
                    break
            if target_track:
                break
                
        if not target_track:
            for track in mid.tracks:
                if any(msg.type == "lyrics" for msg in track):
                    target_track = track
                    break
                    
        if not target_track:
            return []
            
        active_notes: dict[int, int] = {}
        lyrics: dict[int, str] = {}
        phrase_markers: list[tuple[int, int]] = []
        vocal_notes: list[tuple[int, int, int]] = []
        
        current_tick = 0
        for msg in target_track:
            current_tick += msg.time
            if msg.type == "note_on" and msg.velocity > 0:
                if msg.note == 105:
                    active_notes[105] = current_tick
                else:
                    active_notes[msg.note] = current_tick
            elif msg.type in ("note_off", "note_on"):
                if msg.note == 105:
                    if 105 in active_notes:
                        start_tick = active_notes.pop(105)
                        phrase_markers.append((start_tick, current_tick))
                else:
                    if msg.note in active_notes:
                        start_tick = active_notes.pop(msg.note)
                        length = current_tick - start_tick
                        vocal_notes.append((start_tick, msg.note, length))
            elif msg.type in ("lyrics", "text"):
                lyrics[current_tick] = msg.text
                
        notes_with_lyrics = []
        for tick, note, length in vocal_notes:
            lyric_text = lyrics.get(tick, "")
            if not lyric_text:
                for lt, text in lyrics.items():
                    if abs(lt - tick) <= 10:
                        lyric_text = text
                        break
            notes_with_lyrics.append((tick, note, length, lyric_text))
            
        notes_with_lyrics.sort(key=lambda n: n[0])
        
        phrases = []
        if phrase_markers:
            phrase_markers.sort(key=lambda p: p[0])
            for start, end in phrase_markers:
                phrase_notes = [n for n in notes_with_lyrics if start <= n[0] < end]
                if phrase_notes:
                    phrases.append(phrase_notes)
        else:
            current_phrase = []
            prev_end = 0
            for note in notes_with_lyrics:
                if current_phrase and (note[0] - prev_end > 576):
                    phrases.append(current_phrase)
                    current_phrase = []
                current_phrase.append(note)
                prev_end = note[0] + note[2]
            if current_phrase:
                phrases.append(current_phrase)
                
        return phrases
    except Exception as e:
        print(f"Error parsing MIDI vocals: {e}")
        return []


def generate_song(
    audio_path: Path | None,
    out_dir: Path,
    name: str | None = None,
    artist: str = "Unknown",
    stems_paths: dict[str, Path] | None = None,
    vocals_mode: str = "none",
    vocals_lyrics: str | None = None,
    vocals_file: Path | None = None,
    midi_overrides: dict[str, Path] | None = None,
) -> Path:
    """Run the full pipeline and return the path to the packaged ZIP."""
    out_dir = Path(out_dir)
    
    # 1. Determine tempo source and detect BPM
    if audio_path:
        audio_path = Path(audio_path)
        name = name or audio_path.stem
        tempo_ref = audio_path
    elif stems_paths:
        name = name or "StemsSong"
        # Find any available stem for tempo reference
        tempo_ref = next(iter(stems_paths.values()))
    else:
        raise ValueError("Either audio_path or stems_paths must be provided.")
        
    work = out_dir / name
    work.mkdir(parents=True, exist_ok=True)
    tempo = detect_tempo(tempo_ref)

    # 2. Get stems (either from separation or from uploaded stems)
    stems: dict[str, Path] = {}
    if stems_paths:
        # direct stems copied to _stems directory
        stems_dir = out_dir / "_stems"
        stems_dir.mkdir(parents=True, exist_ok=True)
        for key, src_path in stems_paths.items():
            dest = stems_dir / f"{key}{src_path.suffix}"
            shutil.copy(src_path, dest)
            stems[key] = dest
    else:
        stems = separate_stems(audio_path, out_dir / "_stems")

    # 3. Process instrument tracks
    tracks: dict[str, list[tuple[int, int, int]]] = {}
    
    # Guitar
    if midi_overrides and "guitar" in midi_overrides:
        tracks["guitar"] = parse_midi_track(midi_overrides["guitar"], "PART GUITAR")
    elif stems.get("guitar") or stems.get("other"):
        g_stem = stems.get("guitar") or stems.get("other")
        tracks["guitar"] = map_pitched(transcribe_pitched(g_stem), tempo.bpm)
        
    # Bass
    if midi_overrides and "bass" in midi_overrides:
        tracks["bass"] = parse_midi_track(midi_overrides["bass"], "PART BASS")
    elif stems.get("bass"):
        tracks["bass"] = map_pitched(transcribe_pitched(stems["bass"]), tempo.bpm)
        
    # Drums
    if midi_overrides and "drums" in midi_overrides:
        tracks["drums"] = parse_midi_track(midi_overrides["drums"], "PART DRUMS")
    elif stems.get("drums"):
        tracks["drums"] = map_drums(transcribe_drums(stems["drums"]), tempo.bpm)
        
    # Keyboard
    if midi_overrides and "keys" in midi_overrides:
        tracks["keys"] = parse_midi_track(midi_overrides["keys"], "PART KEYS")
    elif stems.get("keyboard") or stems.get("other"):
        k_stem = stems.get("keyboard") or stems.get("other")
        tracks["keys"] = map_pitched(transcribe_pitched(k_stem), tempo.bpm)

    # 4. Process vocals
    vocals_data: list[list[tuple[int, int, int, str]]] = []
    
    if midi_overrides and "vocals" in midi_overrides:
        vocals_data = parse_midi_vocals(midi_overrides["vocals"])
    elif vocals_mode == "ultrasinger" and vocals_file and vocals_file.exists():
        raw_txt = vocals_file.read_text(encoding="utf-8", errors="ignore")
        us_bpm, us_gap, us_phrases = parse_ultrasinger(raw_txt)
        # Convert seconds to ticks at target BPM
        for phrase in us_phrases:
            phrase_ticks = []
            for sec, dur_sec, note_num, lyric in phrase:
                tick = seconds_to_tick(sec, tempo.bpm)
                length = seconds_to_tick(sec + dur_sec, tempo.bpm) - tick
                phrase_ticks.append((tick, note_num, max(0, length), lyric))
            vocals_data.append(phrase_ticks)
    elif vocals_mode in ("ai", "manual") and stems.get("vocals"):
        vocal_notes = transcribe_pitched(stems["vocals"])
        lyrics_str = ""
        if vocals_mode == "ai":
            lyrics_str = transcribe_lyrics_ai(stems["vocals"])
        else: # manual
            lyrics_str = vocals_lyrics or ""
            
        aligned_sec = align_manual_lyrics(vocal_notes, lyrics_str)
        # Convert seconds to ticks at target BPM
        for phrase in aligned_sec:
            phrase_ticks = []
            for sec, dur_sec, note_num, lyric in phrase:
                tick = seconds_to_tick(sec, tempo.bpm)
                length = seconds_to_tick(sec + dur_sec, tempo.bpm) - tick
                phrase_ticks.append((tick, note_num, max(0, length), lyric))
            vocals_data.append(phrase_ticks)

    # 5. Pack chart and midi files
    # Check what playable audio file we copy inside
    if audio_path:
        audio_out_name = "song" + audio_path.suffix
        shutil.copy(audio_path, work / audio_out_name)
    else:
        # If stems are uploaded, copy the first available stem as backing track song.ogg
        first_stem = next(iter(stems.values()))
        audio_out_name = "song" + first_stem.suffix
        shutil.copy(first_stem, work / audio_out_name)
        
        # Copy other stems so they play together
        for k, p in stems.items():
            shutil.copy(p, work / f"{k}{p.suffix}")

    chart = write_chart(name, artist, tempo.bpm, audio_out_name, tracks)
    (work / "notes.chart").write_text(chart, encoding="utf-8")
    
    write_midi(work / "notes.mid", tempo.bpm, tracks, vocals_data)

    (work / "song.ini").write_text(
        write_song_ini(name, artist, tempo.bpm), encoding="utf-8"
    )

    # 6. Package as ZIP
    zip_path = out_dir / f"{name}.zip"
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
        for file in work.iterdir():
            zf.write(file, arcname=f"{name}/{file.name}")
            
    return zip_path

