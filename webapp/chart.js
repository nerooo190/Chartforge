// Build Clone Hero .chart text and song.ini from analyzed events.

(function () {
  const RESOLUTION = 192;

  // .chart section name per instrument and difficulty.
  const TRACK = {
    guitar: { Easy: "EasySingle", Medium: "MediumSingle", Hard: "HardSingle", Expert: "ExpertSingle" },
    bass: { Easy: "EasyDoubleBass", Medium: "MediumDoubleBass", Hard: "HardDoubleBass", Expert: "ExpertDoubleBass" },
    drums: { Easy: "EasyDrums", Medium: "MediumDrums", Hard: "HardDrums", Expert: "ExpertDrums" },
    keys: { Easy: "EasyKeyboard", Medium: "MediumKeyboard", Hard: "HardKeyboard", Expert: "ExpertKeyboard" },
  };

  const DIFFICULTIES = ["Easy", "Medium", "Hard", "Expert"];

  // Fraction of notes kept per difficulty, and max distinct frets allowed.
  const REDUCTION = {
    Easy: { keep: 0.35, maxFret: 3 },
    Medium: { keep: 0.55, maxFret: 4 },
    Hard: { keep: 0.8, maxFret: 5 },
    Expert: { keep: 1.0, maxFret: 5 },
  };

  function secToTick(sec, bpm) {
    return Math.max(0, Math.round((sec * bpm / 60) * RESOLUTION));
  }

  function pitchToFret(pitch, lo, hi) {
    if (hi <= lo) return 0;
    const pos = (pitch - lo) / (hi - lo);
    return Math.min(4, Math.max(0, Math.round(pos * 4)));
  }

  // events: array of {time, pitch} ; drums use pitch as lane band 0..4
  function mapPitched(events, bpm) {
    const pitches = events.map((e) => e.pitch).filter((p) => p >= 0);
    const lo = pitches.length ? Math.min(...pitches) : 40;
    const hi = pitches.length ? Math.max(...pitches) : 76;
    return events.map((e) => [secToTick(e.time, bpm), pitchToFret(e.pitch, lo, hi), 0]);
  }

  function mapDrums(events, bpm) {
    return events.map((e) => [secToTick(e.time, bpm), Math.min(4, Math.max(0, e.pitch | 0)), 0]);
  }

  // Reduce a full (Expert) note list to a lower difficulty by thinning notes
  // and clamping the number of distinct frets used.
  function reduce(notes, diff) {
    const r = REDUCTION[diff] || REDUCTION.Expert;
    const sorted = notes.slice().sort((a, b) => a[0] - b[0]);
    const step = 1 / r.keep;
    const out = [];
    let acc = 0;
    for (let i = 0; i < sorted.length; i++) {
      acc += 1;
      if (acc >= step) {
        acc -= step;
        const [t, f, l] = sorted[i];
        out.push([t, Math.min(f, r.maxFret - 1), l]);
      }
    }
    return out;
  }

  function section(name, notes) {
    const lines = [`[${name}]`, "{"];
    notes.slice().sort((a, b) => a[0] - b[0]).forEach(([t, f, l]) => lines.push(`  ${t} = N ${f} ${l}`));
    lines.push("}");
    return lines.join("\n");
  }

  // tracks: { guitar: [...], bass: [...], drums: [...] } at Expert level.
  // difficulties: array of difficulty names to include.
  function buildChart(name, artist, bpm, audioFile, tracks, difficulties) {
    const microBpm = Math.round(bpm * 1000);
    const diffs = (difficulties && difficulties.length) ? difficulties : ["Expert"];
    const parts = [
      ["[Song]", "{", `  Name = "${name}"`, `  Artist = "${artist}"`,
        '  Charter = "AI Generated"', `  Resolution = ${RESOLUTION}`,
        `  MusicStream = "${audioFile}"`, "}"].join("\n"),
      ["[SyncTrack]", "{", "  0 = TS 4", `  0 = B ${microBpm}`, "}"].join("\n"),
    ];
    Object.keys(tracks).forEach((inst) => {
      const map = TRACK[inst];
      if (!map) return;
      diffs.forEach((diff) => {
        if (!map[diff]) return;
        const notes = diff === "Expert" ? tracks[inst] : reduce(tracks[inst], diff);
        parts.push(section(map[diff], notes));
      });
    });
    return parts.join("\n") + "\n";
  }

  function buildIni(name, artist, bpm) {
    return [
      "[song]", `name = ${name}`, `artist = ${artist}`,
      "charter = AI Generated", "album = AI Generated Charts",
      "diff_guitar = 3", "diff_bass = 3", "diff_drums = 3", "diff_keys = 3", "diff_vocals = 3",
      `; detected BPM: ${bpm.toFixed(2)}`,
    ].join("\n") + "\n";
  }

  window.Chart = { RESOLUTION, DIFFICULTIES, secToTick, mapPitched, mapDrums, reduce, buildChart, buildIni };
})();
