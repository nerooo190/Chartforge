# Andregmbh-project — ChartForge

An AI-powered **Clone Hero / YARG** song generator. Give it an audio file and it
produces a downloadable song folder (as a ZIP) containing `notes.chart`,
`notes.mid`, `song.ini` and the playable audio.

## How it works

The pipeline runs in stages (`src/chartforge/pipeline.py`):

1. **Tempo detection** (`audio/tempo.py`) — librosa estimates BPM, beat
   positions and the lead-in offset.
2. **Source separation** (`audio/separation.py`) — Demucs (`htdemucs`) splits
   the track into `vocals`, `drums`, `bass`, `other` stems.
3. **Transcription** (`audio/transcription.py`):
   - Drums: onset detection, spread across lanes via spectral centroid.
   - Guitar/Bass: monophonic pitch tracking (`pyin`).
4. **Mapping** (`charts/mapping.py`) — events are converted to ticks and
   mapped onto the 5 fret lanes / drum lanes.
5. **Export** (`charts/*`) — writes `notes.chart`, `notes.mid` and `song.ini`,
   copies the audio in, and packages everything as a ZIP.

## Supported instruments

- **Guitar** (lead) — from the `other` stem
- **Bass** — from the `bass` stem
- **Drums** (incl. coarse lane spread) — from the `drums` stem
- **Vocals** — pitch is extracted; full lyric transcription is out of scope
- **Keys** — placeholder hook only

## Installation

```bash
pip install -r requirements.txt
# or, as a package
pip install -e .
```

Demucs additionally requires PyTorch; install a build matching your platform
(CPU or CUDA) from https://pytorch.org if the default wheel is unsuitable.

## Usage

### CLI

```bash
chart-forge path/to/song.mp3 --name "My Song" --artist "Some Artist" -o output
# -> output/My Song.zip
```

### Web UI

```bash
python -m chartforge.web
# open http://localhost:5000, upload an audio file, download the ZIP
```

## Tests

```bash
pytest
```

The tests cover the deterministic export logic (`.chart`, `notes.mid`,
`song.ini`) without requiring the heavy audio/ML dependencies.

## Limitations

**Note accuracy is a best-effort approximation, not human-quality charting.**
The generated charts are intended as a starting point that you refine in a
chart editor (e.g. Moonscraper). Polyphonic instruments are reduced to a
monophonic approximation, drum lane assignment is heuristic, and vocals do not
include transcribed lyrics.

## Copyright

You are solely responsible for ensuring you have the rights to any audio you
process and to any charts you create or distribute. Many songs are protected
by copyright; distributing charts of commercial songs may be restricted.
