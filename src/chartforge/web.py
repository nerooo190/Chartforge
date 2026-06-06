"""Minimal Flask upload UI for generating and downloading charts."""
from __future__ import annotations

import tempfile
from pathlib import Path

from flask import Flask, request, send_file, render_template_string

from .pipeline import generate_song

app = Flask(__name__)

ALLOWED = {".mp3", ".wav", ".flac", ".ogg"}

PAGE = """
<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <title>ChartForge API Portal</title>
  <style>
    body { font-family: sans-serif; background: #121214; color: #e1e1e6; padding: 2rem; }
    h1 { color: #8257e5; }
    form { background: #202024; padding: 1.5rem; border-radius: 8px; max-width: 600px; }
    .row { margin-bottom: 1rem; }
    label { display: block; margin-bottom: 0.25rem; font-weight: bold; }
    input, textarea, select { width: 100%; padding: 0.5rem; border-radius: 4px; border: 1px solid #29292e; background: #121214; color: #fff; box-sizing: border-box; }
    button { background: #8257e5; border: 0; color: #fff; padding: 0.75rem 1.5rem; border-radius: 4px; cursor: pointer; font-weight: bold; }
    button:hover { background: #9466ff; }
  </style>
</head>
<body>
  <h1>ChartForge AI Song Generator</h1>
  <form method="post" enctype="multipart/form-data">
    <div class="row">
      <label>Songname:</label>
      <input type="text" name="name" placeholder="Mein Song">
    </div>
    <div class="row">
      <label>Künstler:</label>
      <input type="text" name="artist" placeholder="Unbekannt">
    </div>
    <div class="row">
      <label>Upload-Modus:</label>
      <select name="upload_mode" onchange="document.getElementById('single-file').style.display = this.value == 'single' ? 'block' : 'none'; document.getElementById('stems-files').style.display = this.value == 'stems' ? 'block' : 'none';">
        <option value="single">Kompletter Song (einzelne Datei)</option>
        <option value="stems">Einzelne Stems (Vocals, Keyboard, Drums, Bass, Guitar)</option>
      </select>
    </div>
    <div id="single-file" class="row">
      <label>Audiodatei:</label>
      <input type="file" name="audio">
    </div>
    <div id="stems-files" class="row" style="display:none;">
      <label>Vocals Stem:</label>
      <input type="file" name="stem_vocals"><br><br>
      <label>Keyboard Stem:</label>
      <input type="file" name="stem_keyboard"><br><br>
      <label>Drums Stem:</label>
      <input type="file" name="stem_drums"><br><br>
      <label>Bass Stem:</label>
      <input type="file" name="stem_bass"><br><br>
      <label>Guitar Stem:</label>
      <input type="file" name="stem_guitar">
    </div>
    <div class="row">
      <label>Vocals Modus:</label>
      <select name="vocals_mode" onchange="document.getElementById('lyrics-text').style.display = this.value == 'manual' ? 'block' : 'none'; document.getElementById('ultrasinger-file').style.display = this.value == 'ultrasinger' ? 'block' : 'none';">
        <option value="none">Keine Vocals</option>
        <option value="ai">AI Lyrics-Erkennung</option>
        <option value="manual">Manuelle Lyrics</option>
        <option value="ultrasinger">Ultrasinger (.txt) hochladen</option>
      </select>
    </div>
    <div id="lyrics-text" class="row" style="display:none;">
      <label>Manuelle Lyrics (Text):</label>
      <textarea name="vocals_lyrics" rows="5" placeholder="Zeile 1\nZeile 2"></textarea>
    </div>
    <div id="ultrasinger-file" class="row" style="display:none;">
      <label>Ultrasinger TXT-Datei:</label>
      <input type="file" name="vocals_file">
    </div>
    <div class="row">
      <h3 style="color:#8257e5;">Optionale MIDI-Overrides (Ersetzt Tonspuren)</h3>
      <label>Vocals MIDI:</label>
      <input type="file" name="midi_vocals"><br><br>
      <label>Keyboard MIDI:</label>
      <input type="file" name="midi_keys"><br><br>
      <label>Guitar MIDI:</label>
      <input type="file" name="midi_guitar"><br><br>
      <label>Bass MIDI:</label>
      <input type="file" name="midi_bass"><br><br>
      <label>Drums MIDI:</label>
      <input type="file" name="midi_drums">
    </div>
    <p><button type="submit">Generieren</button></p>
  </form>
</body>
</html>
"""


@app.route("/", methods=["GET", "POST"])
def index():
    if request.method == "GET":
        return render_template_string(PAGE)

    upload_mode = request.form.get("upload_mode", "single")
    tmp = Path(tempfile.mkdtemp())
    
    audio_path = None
    stems_paths = {}
    
    if upload_mode == "single":
        file = request.files.get("audio")
        if not file or not file.filename:
            return "No file uploaded", 400
        suffix = Path(file.filename).suffix.lower()
        if suffix not in ALLOWED:
            return f"Unsupported file type: {suffix}", 400
        audio_path = tmp / ("input" + suffix)
        file.save(audio_path)
    else:
        for stem_name in ("vocals", "keyboard", "drums", "bass", "guitar"):
            f = request.files.get(f"stem_{stem_name}")
            if f and f.filename:
                suffix = Path(f.filename).suffix.lower()
                if suffix in ALLOWED:
                    p = tmp / f"stem_{stem_name}{suffix}"
                    f.save(p)
                    stems_paths[stem_name] = p
        if not stems_paths:
            return "No stems uploaded", 400

    vocals_mode = request.form.get("vocals_mode", "none")
    vocals_lyrics = request.form.get("vocals_lyrics")
    
    vocals_file_path = None
    v_file = request.files.get("vocals_file")
    if vocals_mode == "ultrasinger" and v_file and v_file.filename:
        vocals_file_path = tmp / "ultrasinger.txt"
        v_file.save(vocals_file_path)
        
    midi_overrides = {}
    for inst in ("guitar", "bass", "drums", "keys", "vocals"):
        m_file = request.files.get(f"midi_{inst}")
        if m_file and m_file.filename:
            p = tmp / f"override_{inst}.mid"
            m_file.save(p)
            midi_overrides[inst] = p

    zip_path = generate_song(
        audio_path=audio_path,
        out_dir=tmp / "out",
        name=request.form.get("name") or None,
        artist=request.form.get("artist") or "Unknown",
        stems_paths=stems_paths if stems_paths else None,
        vocals_mode=vocals_mode,
        vocals_lyrics=vocals_lyrics,
        vocals_file=vocals_file_path,
        midi_overrides=midi_overrides if midi_overrides else None,
    )
    return send_file(zip_path, as_attachment=True, download_name=zip_path.name)


def main() -> None:
    app.run(host="0.0.0.0", port=5000)


if __name__ == "__main__":
    main()
