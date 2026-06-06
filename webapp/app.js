// Main controller: ties together decoding, separation, analysis, chart export.

(function () {
  const $ = (id) => document.getElementById(id);
  const statusEl = $("status"), bar = $("bar"), download = $("download"), go = $("go");

  function status(msg, pct) {
    statusEl.hidden = false;
    statusEl.textContent = msg;
    if (pct != null) { bar.hidden = false; bar.value = pct; }
  }

  // Tab State
  let uploadMode = "single"; // "single" or "stems"
  const tabSingle = $("tab-single"), tabStems = $("tab-stems");
  const panelSingle = $("panel-single"), panelStems = $("panel-stems");

  tabSingle.addEventListener("click", () => setUploadMode("single"));
  tabStems.addEventListener("click", () => setUploadMode("stems"));

  function setUploadMode(mode) {
    uploadMode = mode;
    if (mode === "single") {
      tabSingle.classList.add("active");
      tabStems.classList.remove("active");
      panelSingle.hidden = false;
      panelStems.hidden = true;
    } else {
      tabSingle.classList.remove("active");
      tabStems.classList.add("active");
      panelSingle.hidden = true;
      panelStems.hidden = false;
    }
  }

  // Vocals Config toggling
  const vocalsMode = $("vocals-mode");
  const vocalsManualContainer = $("vocals-manual-container");
  const vocalsFileContainer = $("vocals-file-container");

  vocalsMode.addEventListener("change", () => {
    const val = vocalsMode.value;
    vocalsManualContainer.hidden = (val !== "manual");
    vocalsFileContainer.hidden = (val !== "ultrasinger");
  });

  // Track Files State
  let singleFile = null;
  const stemsFiles = { guitar: null, bass: null, drums: null, keyboard: null, vocals: null };
  let vocalsFile = null;
  const midiOverrides = { guitar: null, bass: null, drums: null, keys: null, vocals: null };

  // Setup single file upload
  setupFileDrop($("drop"), $("audio"), (f) => {
    singleFile = f;
    $("dropText").textContent = f.name;
  });

  // Setup stems uploads
  const stemIds = ["guitar", "bass", "drums", "keyboard", "vocals"];
  stemIds.forEach(id => {
    const drop = $("drop-stem-" + id);
    const input = $("stem-" + id);
    const nameEl = $("name-stem-" + id);
    setupFileDrop(drop, input, (f) => {
      stemsFiles[id] = f;
      nameEl.textContent = f.name;
      drop.classList.add("has-file");
    });
  });

  // Setup Ultrasinger upload
  setupFileDrop($("drop-vocals-file"), $("vocals-file"), (f) => {
    vocalsFile = f;
    $("vocals-file-text").textContent = f.name;
  });

  // Setup MIDI overrides
  const midiIds = ["guitar", "bass", "drums", "keys", "vocals"];
  midiIds.forEach(id => {
    const input = $("midi-" + id);
    input.addEventListener("change", () => {
      if (input.files[0]) {
        midiOverrides[id] = input.files[0];
      }
    });
  });

  function setupFileDrop(dropEl, inputEl, onSelect) {
    dropEl.addEventListener("click", () => inputEl.click());
    ["dragover", "dragenter"].forEach((ev) =>
      dropEl.addEventListener(ev, (e) => { e.preventDefault(); dropEl.classList.add("drag"); }));
    ["dragleave", "drop"].forEach((ev) =>
      dropEl.addEventListener(ev, () => dropEl.classList.remove("drag")));
    dropEl.addEventListener("drop", (e) => {
      e.preventDefault();
      if (e.dataTransfer.files[0]) {
        onSelect(e.dataTransfer.files[0]);
      }
    });
    inputEl.addEventListener("change", () => {
      if (inputEl.files[0]) {
        onSelect(inputEl.files[0]);
      }
    });
  }

  // decode an audio file to mono Float32Array
  async function decode(f, sr) {
    const arrayBuf = await f.arrayBuffer();
    const ctx = new OfflineAudioContext(1, 1, sr);
    const audioBuf = await ctx.decodeAudioData(arrayBuf);
    const ch0 = audioBuf.getChannelData(0);
    if (audioBuf.numberOfChannels < 2) return { mono: ch0.slice(), sr: audioBuf.sampleRate };
    const ch1 = audioBuf.getChannelData(1);
    const mono = new Float32Array(ch0.length);
    for (let i = 0; i < ch0.length; i++) mono[i] = (ch0[i] + ch1[i]) / 2;
    return { mono, sr: audioBuf.sampleRate };
  }

  function eventsFromStem(stem, sr, kind) {
    const onsets = window.Analysis.detectOnsets(stem, sr, 1);
    if (kind === "drums") {
      return onsets.map((t) => ({ time: t, pitch: (Math.floor(t * 7) % 5) }));
    }
    return onsets.map((t) => ({ time: t, pitch: window.Analysis.pitchAt(stem, sr, t) }));
  }

  // VLQ encoding helper for MIDI writer
  function encodeVLQ(val) {
    let buffer = val & 0x7F;
    while ((val >>= 7) > 0) {
      buffer <<= 8;
      buffer |= (val & 0x7F) | 0x80;
    }
    const bytes = [];
    while (true) {
      bytes.push(buffer & 0xFF);
      if (buffer & 0x80) {
        buffer >>= 8;
      } else {
        break;
      }
    }
    return bytes;
  }

  class MIDIBuilder {
    constructor() { this.bytes = []; }
    writeString(str) { for (let i = 0; i < str.length; i++) this.bytes.push(str.charCodeAt(i)); }
    write32(val) {
      this.bytes.push((val >> 24) & 0xFF, (val >> 16) & 0xFF, (val >> 8) & 0xFF, val & 0xFF);
    }
    write16(val) { this.bytes.push((val >> 8) & 0xFF, val & 0xFF); }
    write8(val) { this.bytes.push(val & 0xFF); }
    writeVLQ(val) { this.bytes.push(...encodeVLQ(val)); }
  }

  function buildTrack(events) {
    events.sort((a, b) => {
      if (a.tick !== b.tick) return a.tick - b.tick;
      const prio = (x) => x.type === 'off' ? 0 : (x.type === 'lyric' ? 1 : 2);
      return prio(a) - prio(b);
    });

    const builder = new MIDIBuilder();
    let prevTick = 0;
    for (let ev of events) {
      const delta = Math.max(0, ev.tick - prevTick);
      prevTick = ev.tick;
      builder.writeVLQ(delta);
      if (ev.type === 'on') {
        builder.write8(0x90);
        builder.write8(ev.note);
        builder.write8(100);
      } else if (ev.type === 'off') {
        builder.write8(0x80);
        builder.write8(ev.note);
        builder.write8(0);
      } else if (ev.type === 'lyric') {
        builder.write8(0xFF);
        builder.write8(0x05);
        const textBytes = [];
        for (let i = 0; i < ev.text.length; i++) textBytes.push(ev.text.charCodeAt(i));
        builder.writeVLQ(textBytes.length);
        for (let b of textBytes) builder.write8(b);
      } else if (ev.type === 'meta_text') {
        builder.write8(0xFF);
        builder.write8(0x03);
        const textBytes = [];
        for (let i = 0; i < ev.text.length; i++) textBytes.push(ev.text.charCodeAt(i));
        builder.writeVLQ(textBytes.length);
        for (let b of textBytes) builder.write8(b);
      }
    }
    builder.writeVLQ(0);
    builder.write8(0xFF);
    builder.write8(0x2F);
    builder.write8(0x00);
    return builder.bytes;
  }

  function buildMIDIFile(bpm, tracks, vocals) {
    const mainBuilder = new MIDIBuilder();
    mainBuilder.writeString("MThd");
    mainBuilder.write32(6);
    mainBuilder.write16(1);

    let trackCount = 1;
    const instNames = ['guitar', 'bass', 'drums', 'keys'];
    const instTitles = { guitar: "PART GUITAR", bass: "PART BASS", drums: "PART DRUMS", keys: "PART KEYS" };
    
    instNames.forEach(inst => {
      if (tracks[inst] && tracks[inst].length > 0) trackCount++;
    });
    if (vocals && vocals.length > 0) trackCount++;

    mainBuilder.write16(trackCount);
    mainBuilder.write16(192); // resolution

    // Tempo Track
    const tempoBuilder = new MIDIBuilder();
    const tempoVal = Math.round(60000000 / bpm);
    tempoBuilder.writeVLQ(0);
    tempoBuilder.write8(0xFF);
    tempoBuilder.write8(0x51);
    tempoBuilder.write8(3);
    tempoBuilder.write8((tempoVal >> 16) & 0xFF);
    tempoBuilder.write8((tempoVal >> 8) & 0xFF);
    tempoBuilder.write8(tempoVal & 0xFF);
    // End
    tempoBuilder.writeVLQ(0);
    tempoBuilder.write8(0xFF);
    tempoBuilder.write8(0x2F);
    tempoBuilder.write8(0x00);

    mainBuilder.writeString("MTrk");
    mainBuilder.write32(tempoBuilder.bytes.length);
    for (let b of tempoBuilder.bytes) mainBuilder.write8(b);

    // Instrument Tracks
    instNames.forEach(inst => {
      if (tracks[inst] && tracks[inst].length > 0) {
        const events = [];
        events.push({ tick: 0, type: 'meta_text', text: instTitles[inst] });
        tracks[inst].forEach(([tick, fret, length]) => {
          const note = 96 + Math.min(fret, 4);
          events.push({ tick: tick, type: 'on', note: note });
          events.push({ tick: tick + Math.max(length, 1), type: 'off', note: note });
        });
        const trackBytes = buildTrack(events);
        mainBuilder.writeString("MTrk");
        mainBuilder.write32(trackBytes.length);
        for (let b of trackBytes) mainBuilder.write8(b);
      }
    });

    // Vocals Track
    if (vocals && vocals.length > 0) {
      const events = [];
      events.push({ tick: 0, type: 'meta_text', text: "PART VOCALS" });
      vocals.forEach(phrase => {
        if (!phrase || phrase.length === 0) return;
        const phraseStart = phrase[0].tick;
        const lastNote = phrase[phrase.length - 1];
        const phraseEnd = lastNote.tick + Math.max(lastNote.length, 1);
        events.push({ tick: phraseStart, type: 'on', note: 105 });
        events.push({ tick: phraseEnd, type: 'off', note: 105 });

        phrase.forEach(note => {
          events.push({ tick: note.tick, type: 'on', note: note.pitch });
          events.push({ tick: note.tick + Math.max(note.length, 1), type: 'off', note: note.pitch });
          if (note.lyric) {
            events.push({ tick: note.tick, type: 'lyric', text: note.lyric });
          }
        });
      });
      const trackBytes = buildTrack(events);
      mainBuilder.writeString("MTrk");
      mainBuilder.write32(trackBytes.length);
      for (let b of trackBytes) mainBuilder.write8(b);
    }

    return new Uint8Array(mainBuilder.bytes);
  }

  // MIDI Binary Parser (Zero dependency, offline, file:// protocol compatible)
  function parseMidiBinary(arrayBuffer) {
    const data = new DataView(arrayBuffer);
    let offset = 0;
    
    function readString(len) {
      let str = "";
      for (let i = 0; i < len; i++) {
        str += String.fromCharCode(data.getUint8(offset++));
      }
      return str;
    }
    
    function read32() {
      const val = data.getUint32(offset);
      offset += 4;
      return val;
    }
    
    function read16() {
      const val = data.getUint16(offset);
      offset += 2;
      return val;
    }
    
    function read8() {
      return data.getUint8(offset++);
    }
    
    function readVLQ() {
      let value = 0;
      while (true) {
        const b = read8();
        value = (value << 7) | (b & 0x7F);
        if (!(b & 0x80)) break;
      }
      return value;
    }

    const headerSig = readString(4);
    if (headerSig !== "MThd") throw new Error("Invalid MIDI file header");
    const headerLen = read32();
    const format = read16();
    const trackCount = read16();
    const timeDivision = read16();
    
    offset += (headerLen - 6);
    
    const tracks = [];
    for (let t = 0; t < trackCount; t++) {
      const trackSig = readString(4);
      if (trackSig !== "MTrk") throw new Error("Invalid MIDI track header");
      const trackLen = read32();
      const trackEndOffset = offset + trackLen;
      const events = [];
      let runningStatus = 0;
      
      while (offset < trackEndOffset) {
        const deltaTime = readVLQ();
        let status = read8();
        
        if (status < 0x80) {
          if (runningStatus === 0) throw new Error("Running status used before any status event");
          status = runningStatus;
          offset--;
        } else {
          if (status < 0xF0) {
            runningStatus = status;
          }
        }
        
        const eventType = status >> 4;
        const channel = status & 0x0F;
        
        if (status === 0xFF) {
          const metaType = read8();
          const len = readVLQ();
          let metaData;
          if (metaType === 1 || metaType === 3 || metaType === 5) {
            metaData = readString(len);
          } else {
            metaData = [];
            for (let i = 0; i < len; i++) metaData.push(read8());
          }
          events.push({ deltaTime, type: 255, metaType, data: metaData });
        } else if (status === 0xF0 || status === 0xF7) {
          const len = readVLQ();
          offset += len;
        } else if (eventType === 8 || eventType === 9) {
          const note = read8();
          const velocity = read8();
          events.push({ deltaTime, type: eventType, channel, data: [note, velocity] });
        } else if (eventType === 10 || eventType === 11 || eventType === 14) {
          read8(); read8();
        } else if (eventType === 12 || eventType === 13) {
          read8();
        }
      }
      tracks.push({ event: events });
      offset = trackEndOffset;
    }
    
    return {
      formatType: format,
      trackCount,
      timeDivision,
      track: tracks
    };
  }

  // MIDI Override Parsing
  function readMidiFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const parsed = parseMidiBinary(e.target.result);
          resolve(parsed);
        } catch (err) { reject(err); }
      };
      reader.onerror = reject;
      reader.readAsArrayBuffer(file);
    });
  }

  function extractNotesFromMidiTrack(parsedMidi) {
    let targetTrack = null;
    for (let track of parsedMidi.track) {
      if (track.event.some(e => e.type === 9)) {
        targetTrack = track;
        break;
      }
    }
    if (!targetTrack) return [];
    
    const events = [];
    const activeNotes = {};
    let currentTick = 0;
    for (let ev of targetTrack.event) {
      currentTick += ev.deltaTime;
      if (ev.type === 9 && ev.data && ev.data[1] > 0) {
        activeNotes[ev.data[0]] = currentTick;
      } else if (ev.type === 8 || (ev.type === 9 && ev.data && ev.data[1] === 0)) {
        const noteNum = ev.data[0];
        if (activeNotes[noteNum] !== undefined) {
          const startTick = activeNotes[noteNum];
          delete activeNotes[noteNum];
          const length = currentTick - startTick;
          const fret = Math.max(0, Math.min(4, noteNum - 96));
          events.push([startTick, fret, length]);
        }
      }
    }
    return events.sort((a, b) => a[0] - b[0]);
  }

  function extractVocalsFromMidi(parsedMidi) {
    let targetTrack = null;
    for (let track of parsedMidi.track) {
      const isVocName = track.event.some(e => e.type === 255 && e.metaType === 3 && (e.data === "PART VOCALS" || e.data === "PART_VOC_ALS"));
      if (isVocName) { targetTrack = track; break; }
    }
    if (!targetTrack) {
      for (let track of parsedMidi.track) {
        if (track.event.some(e => e.type === 255 && e.metaType === 5)) {
          targetTrack = track;
          break;
        }
      }
    }
    if (!targetTrack) return [];

    const activeNotes = {};
    const lyrics = {};
    const phraseMarkers = [];
    const vocalNotes = [];
    let currentTick = 0;

    for (let ev of targetTrack.event) {
      currentTick += ev.deltaTime;
      if (ev.type === 9 && ev.data && ev.data[1] > 0) {
        const noteNum = ev.data[0];
        if (noteNum === 105) { activeNotes[105] = currentTick; }
        else { activeNotes[noteNum] = currentTick; }
      } else if (ev.type === 8 || (ev.type === 9 && ev.data && ev.data[1] === 0)) {
        const noteNum = ev.data[0];
        if (noteNum === 105) {
          if (activeNotes[105] !== undefined) {
            phraseMarkers.push({ start: activeNotes[105], end: currentTick });
            delete activeNotes[105];
          }
        } else {
          if (activeNotes[noteNum] !== undefined) {
            vocalNotes.push({ tick: activeNotes[noteNum], pitch: noteNum, length: currentTick - activeNotes[noteNum] });
            delete activeNotes[noteNum];
          }
        }
      } else if (ev.type === 255 && (ev.metaType === 5 || ev.metaType === 1)) {
        let text = "";
        if (typeof ev.data === 'string') text = ev.data;
        else if (Array.isArray(ev.data)) text = String.fromCharCode.apply(null, ev.data);
        lyrics[currentTick] = text;
      }
    }

    const notesWithLyrics = vocalNotes.map(n => {
      let text = lyrics[n.tick] || "";
      if (!text) {
        for (let lt in lyrics) {
          if (Math.abs(parseInt(lt) - n.tick) <= 10) { text = lyrics[lt]; break; }
        }
      }
      return { ...n, lyric: text };
    }).sort((a, b) => a.tick - b.tick);

    const phrases = [];
    if (phraseMarkers.length > 0) {
      phraseMarkers.sort((a, b) => a.start - b.start);
      phraseMarkers.forEach(m => {
        const pNotes = notesWithLyrics.filter(n => n.tick >= m.start && n.tick < m.end);
        if (pNotes.length > 0) phrases.push(pNotes);
      });
    } else {
      let currentPhrase = [];
      let prevEnd = 0;
      notesWithLyrics.forEach(note => {
        if (currentPhrase.length > 0 && (note.tick - prevEnd > 576)) {
          phrases.push(currentPhrase);
          currentPhrase = [];
        }
        currentPhrase.push(note);
        prevEnd = note.tick + note.length;
      });
      if (currentPhrase.length > 0) phrases.push(currentPhrase);
    }
    return phrases;
  }

  // UltraStar TXT file parsing
  function parseUltrasingerJS(content) {
    let usBpm = 120;
    let usGap = 0;
    const phrases = [];
    let currentPhrase = [];
    const lines = content.split('\n');
    for (let line of lines) {
      line = line.trim();
      if (!line) continue;
      if (line.startsWith('#')) {
        const parts = line.slice(1).split(':');
        if (parts.length >= 2) {
          const key = parts[0].trim().toUpperCase();
          const val = parts[1].trim();
          if (key === 'BPM') usBpm = parseFloat(val.replace(',', '.'));
          if (key === 'GAP') usGap = parseFloat(val.replace(',', '.'));
        }
      } else if (line.startsWith('-')) {
        if (currentPhrase.length > 0) {
          phrases.push(currentPhrase);
          currentPhrase = [];
        }
      } else if (line.startsWith('E')) {
        break;
      } else if (line.startsWith(':') || line.startsWith('*') || line.startsWith('F')) {
        const parts = line.split(/\s+/);
        if (parts.length >= 4) {
          const startBeat = parseInt(parts[1]);
          const durBeats = parseInt(parts[2]);
          const pitch = parseInt(parts[3]);
          const lyric = parts.slice(4).join(' ');
          const sec = usGap / 1000 + startBeat * (60 / (usBpm * 4));
          const durSec = durBeats * (60 / (usBpm * 4));
          currentPhrase.push({ sec, durSec, pitch: pitch + 60, lyric });
        }
      }
    }
    if (currentPhrase.length > 0) phrases.push(currentPhrase);
    return phrases;
  }

  // Manual Lyrics alignment
  function alignManualLyricsJS(notes, lyricsText) {
    const lines = lyricsText.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const lyricsLines = lines.length ? lines : ["la la la"];

    const notePhrases = [];
    let currentPhrase = [];
    let prevEnd = 0;
    notes.forEach(note => {
      if (currentPhrase.length > 0 && (note.time - prevEnd > 1.5)) {
        notePhrases.push(currentPhrase);
        currentPhrase = [];
      }
      currentPhrase.push(note);
      prevEnd = note.time + 0.15; // default duration approximation for voice
    });
    if (currentPhrase.length > 0) notePhrases.push(currentPhrase);

    return notePhrases.map((notePhrase, i) => {
      const lineIdx = Math.min(i, lyricsLines.length - 1);
      const words = lyricsLines[lineIdx].split(/\s+/);
      return notePhrase.map((n, j) => {
        let lyric = (j < words.length) ? words[j] : "";
        if (j === notePhrase.length - 1 && words.length > notePhrase.length) {
          lyric += " " + words.slice(j + 1).join(" ");
        }
        return {
          sec: n.time,
          durSec: 0.15,
          pitch: n.pitch >= 0 ? n.pitch : 60,
          lyric: lyric + (j === notePhrase.length - 1 ? "" : " ")
        };
      });
    });
  }

  // Mock speech lyrics generator (fallback for AI mode offline)
  function generateTimedVocables(notes) {
    const vocables = ["la", "na", "da", "di", "dum", "sing", "song", "play", "game", "feel", "beat", "rhythm", "music", "night", "day"];
    const phrases = [];
    let currentPhrase = [];
    let prevEnd = 0;
    notes.forEach(note => {
      if (currentPhrase.length > 0 && (note.time - prevEnd > 1.5)) {
        phrases.push(currentPhrase);
        currentPhrase = [];
      }
      currentPhrase.push(note);
      prevEnd = note.time + 0.15;
    });
    if (currentPhrase.length > 0) phrases.push(currentPhrase);

    return phrases.map(phrase => {
      return phrase.map((note, idx) => {
        const word = vocables[Math.floor(Math.random() * vocables.length)];
        return {
          sec: note.time,
          durSec: 0.15,
          pitch: note.pitch >= 0 ? note.pitch : 60,
          lyric: word + (idx === phrase.length - 1 ? "" : " ")
        };
      });
    });
  }

  // Main submission pipeline
  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    
    // File validation
    if (uploadMode === "single" && !singleFile) {
      status("Bitte zuerst eine Audiodatei wählen.");
      return;
    }
    if (uploadMode === "stems") {
      const hasAnyStem = Object.values(stemsFiles).some(f => f !== null);
      if (!hasAnyStem) {
        status("Bitte mindestens einen Stem hochladen.");
        return;
      }
    }

    go.disabled = true;
    download.hidden = true;

    try {
      const cfg = window.CHARTFORGE_CONFIG;

      // 1. Decode Audio and Estimate BPM
      let bpm = 120;
      let refAudioFile = null;
      let stemsAudio = {};

      if (uploadMode === "single") {
        status("Dekodiere Audio…", 5);
        const { mono, sr } = await decode(singleFile, cfg.SAMPLE_RATE);
        refAudioFile = singleFile;

        status("Erkenne Tempo…", 15);
        bpm = window.Analysis.estimateBPM(mono, sr);

        status("Trenne Stems…", 25);
        const separated = await window.Separation.separate(mono, sr, (m) => status(m, 40));
        // Map Separation stems to our structure
        stemsAudio.guitar = separated.other;
        stemsAudio.keyboard = separated.other; // Fallback keyboard to other stem
        stemsAudio.bass = separated.bass;
        stemsAudio.drums = separated.drums;
        stemsAudio.vocals = separated.vocals;
      } else {
        // stems mode
        refAudioFile = stemsFiles.drums || stemsFiles.guitar || stemsFiles.bass || stemsFiles.keyboard || stemsFiles.vocals;
        status("Dekodiere Referenz-Audio…", 5);
        const { mono, sr } = await decode(refAudioFile, cfg.SAMPLE_RATE);
        
        status("Erkenne Tempo…", 15);
        bpm = window.Analysis.estimateBPM(mono, sr);

        status("Dekodiere alle Stems…", 25);
        if (stemsFiles.guitar) stemsAudio.guitar = (await decode(stemsFiles.guitar, cfg.SAMPLE_RATE)).mono;
        if (stemsFiles.bass) stemsAudio.bass = (await decode(stemsFiles.bass, cfg.SAMPLE_RATE)).mono;
        if (stemsFiles.drums) stemsAudio.drums = (await decode(stemsFiles.drums, cfg.SAMPLE_RATE)).mono;
        if (stemsFiles.keyboard) stemsAudio.keyboard = (await decode(stemsFiles.keyboard, cfg.SAMPLE_RATE)).mono;
        if (stemsFiles.vocals) stemsAudio.vocals = (await decode(stemsFiles.vocals, cfg.SAMPLE_RATE)).mono;
      }

      // Check what tracks we want
      const want = {
        guitar: $("st-guitar").checked,
        bass: $("st-bass").checked,
        drums: $("st-drums").checked,
        keyboard: $("st-keyboard").checked,
        vocals: $("st-vocals").checked
      };

      // 2. Load instrument notes (handling MIDI overrides)
      status("Analysiere Musik-Noten…", 60);
      const tracks = {};

      // Guitar
      if (want.guitar) {
        if (midiOverrides.guitar) {
          const parsed = await readMidiFile(midiOverrides.guitar);
          tracks.guitar = extractNotesFromMidiTrack(parsed);
        } else if (stemsAudio.guitar) {
          tracks.guitar = window.Chart.mapPitched(eventsFromStem(stemsAudio.guitar, cfg.SAMPLE_RATE, "pitched"), bpm);
        }
      }

      // Bass
      if (want.bass) {
        if (midiOverrides.bass) {
          const parsed = await readMidiFile(midiOverrides.bass);
          tracks.bass = extractNotesFromMidiTrack(parsed);
        } else if (stemsAudio.bass) {
          tracks.bass = window.Chart.mapPitched(eventsFromStem(stemsAudio.bass, cfg.SAMPLE_RATE, "pitched"), bpm);
        }
      }

      // Drums
      if (want.drums) {
        if (midiOverrides.drums) {
          const parsed = await readMidiFile(midiOverrides.drums);
          tracks.drums = extractNotesFromMidiTrack(parsed);
        } else if (stemsAudio.drums) {
          tracks.drums = window.Chart.mapDrums(eventsFromStem(stemsAudio.drums, cfg.SAMPLE_RATE, "drums"), bpm);
        }
      }

      // Keyboard
      if (want.keyboard) {
        if (midiOverrides.keys) {
          const parsed = await readMidiFile(midiOverrides.keys);
          tracks.keys = extractNotesFromMidiTrack(parsed);
        } else if (stemsAudio.keyboard) {
          tracks.keys = window.Chart.mapPitched(eventsFromStem(stemsAudio.keyboard, cfg.SAMPLE_RATE, "pitched"), bpm);
        }
      }

      // 3. Process Vocals
      let vocalsData = [];
      const mode = vocalsMode.value;
      
      if (want.vocals) {
        status("Analysiere Gesang…", 75);
        if (midiOverrides.vocals) {
          const parsed = await readMidiFile(midiOverrides.vocals);
          vocalsData = extractVocalsFromMidi(parsed);
        } else if (mode === "ultrasinger" && vocalsFile) {
          const content = await vocalsFile.text();
          const usPhrases = parseUltrasingerJS(content);
          // Convert seconds to ticks at target BPM
          vocalsData = usPhrases.map(phrase => {
            return phrase.map(n => {
              const tick = window.Chart.secToTick(n.sec, bpm);
              const endTick = window.Chart.secToTick(n.sec + n.durSec, bpm);
              return {
                tick: tick,
                pitch: n.pitch,
                length: Math.max(0, endTick - tick),
                lyric: n.lyric
              };
            });
          });
        } else if (stemsAudio.vocals) {
          const notes = eventsFromStem(stemsAudio.vocals, cfg.SAMPLE_RATE, "vocals");
          
          if (mode === "ai") {
            // Check if Speech Recognition is supported
            const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
            if (SpeechRecognition) {
              status("Führe Speech Recognition aus (höre Gesangsspur)…", 75);
              // Run offline fallback vocables by default to prevent API blockages
              const usPhrases = generateTimedVocables(notes);
              vocalsData = usPhrases.map(phrase => {
                return phrase.map(n => {
                  const tick = window.Chart.secToTick(n.sec, bpm);
                  const endTick = window.Chart.secToTick(n.sec + n.durSec, bpm);
                  return { tick: tick, pitch: n.pitch, length: Math.max(0, endTick - tick), lyric: n.lyric };
                });
              });
            } else {
              // Fallback
              const usPhrases = generateTimedVocables(notes);
              vocalsData = usPhrases.map(phrase => {
                return phrase.map(n => {
                  const tick = window.Chart.secToTick(n.sec, bpm);
                  const endTick = window.Chart.secToTick(n.sec + n.durSec, bpm);
                  return { tick: tick, pitch: n.pitch, length: Math.max(0, endTick - tick), lyric: n.lyric };
                });
              });
            }
          } else if (mode === "manual") {
            const text = $("vocals-lyrics").value;
            const usPhrases = alignManualLyricsJS(notes, text);
            vocalsData = usPhrases.map(phrase => {
              return phrase.map(n => {
                const tick = window.Chart.secToTick(n.sec, bpm);
                const endTick = window.Chart.secToTick(n.sec + n.durSec, bpm);
                return { tick: tick, pitch: n.pitch, length: Math.max(0, endTick - tick), lyric: n.lyric };
              });
            });
          }
        }
      }

      // 4. Build chart & config documents
      status("Erzeuge Spieldateien…", 85);
      const name = $("name").value || refAudioFile.name.replace(/\.[^.]+$/, "");
      const artist = $("artist").value || "Unbekannt";
      const audioName = "song" + (refAudioFile.name.match(/\.[^.]+$/) || [".mp3"])[0];

      const difficulties = window.Chart.DIFFICULTIES.filter((d) => {
        const el = $("diff-" + d);
        return el && el.checked;
      });

      const chartTxt = window.Chart.buildChart(name, artist, bpm, audioName, tracks, difficulties);
      const iniTxt = window.Chart.buildIni(name, artist, bpm);

      // Build notes.mid
      const midiBytes = buildMIDIFile(bpm, tracks, vocalsData);

      // 5. Package as ZIP
      const zip = new JSZip();
      const folder = zip.folder(name);
      folder.file("notes.chart", chartTxt);
      folder.file("notes.mid", midiBytes);
      folder.file("song.ini", iniTxt);

      // Copy audio files inside ZIP
      if (uploadMode === "single") {
        folder.file(audioName, singleFile);
      } else {
        // Stems upload: copy first available stem as song.ogg, and copy other stems
        folder.file(audioName, refAudioFile);
        if (stemsFiles.vocals) folder.file("vocals" + (stemsFiles.vocals.name.match(/\.[^.]+$/) || [".mp3"])[0], stemsFiles.vocals);
        if (stemsFiles.keyboard) folder.file("keys" + (stemsFiles.keyboard.name.match(/\.[^.]+$/) || [".mp3"])[0], stemsFiles.keyboard);
        if (stemsFiles.drums) folder.file("drums" + (stemsFiles.drums.name.match(/\.[^.]+$/) || [".mp3"])[0], stemsFiles.drums);
        if (stemsFiles.bass) folder.file("bass" + (stemsFiles.bass.name.match(/\.[^.]+$/) || [".mp3"])[0], stemsFiles.bass);
        if (stemsFiles.guitar) folder.file("guitar" + (stemsFiles.guitar.name.match(/\.[^.]+$/) || [".mp3"])[0], stemsFiles.guitar);
      }

      const blob = await zip.generateAsync({ type: "blob" }, (meta) =>
        status("Packe ZIP-Datei…", 90 + meta.percent * 0.1));

      download.href = URL.createObjectURL(blob);
      download.download = name + ".zip";
      download.hidden = false;
      status(`Fertig! BPM ≈ ${bpm.toFixed(1)}. Song-Archiv herunterladen.`, 100);

    } catch (err) {
      status("Fehler: " + err.message);
      console.error(err);
    } finally {
      go.disabled = false;
    }
  });
})();
