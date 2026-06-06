"""Source separation into instrument stems using Demucs."""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

STEMS = ("vocals", "drums", "bass", "other")


def separate_stems(audio_path: Path, out_dir: Path, model: str = "htdemucs") -> dict[str, Path]:
    """Split ``audio_path`` into stems with Demucs.

    Returns a mapping of stem name -> wav file path. Demucs is invoked as a
    subprocess to avoid importing its heavy API at module load time.
    """
    audio_path = Path(audio_path)
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    cmd = [
        sys.executable, "-m", "demucs",
        "-n", model,
        "--out", str(out_dir),
        str(audio_path),
    ]
    subprocess.run(cmd, check=True)

    stem_root = out_dir / model / audio_path.stem
    result: dict[str, Path] = {}
    for stem in STEMS:
        path = stem_root / f"{stem}.wav"
        if path.exists():
            result[stem] = path
    if not result:
        raise RuntimeError(f"Demucs produced no stems in {stem_root}")
    return result
