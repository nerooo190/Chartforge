"""Command line interface for the song generator."""
from __future__ import annotations

import argparse
from pathlib import Path

from .pipeline import generate_song


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Generate Clone Hero / YARG charts from an audio file."
    )
    parser.add_argument("audio", type=Path, help="Input audio file (mp3/wav/flac/ogg)")
    parser.add_argument("-o", "--out", type=Path, default=Path("output"), help="Output directory")
    parser.add_argument("-n", "--name", help="Song name (defaults to file name)")
    parser.add_argument("-a", "--artist", default="Unknown", help="Artist name")
    args = parser.parse_args(argv)

    zip_path = generate_song(args.audio, args.out, name=args.name, artist=args.artist)
    print(f"Created: {zip_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
