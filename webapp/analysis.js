// Audio analysis in the browser: tempo, onset detection and pitch estimation.

(function () {
  // Estimate BPM via energy autocorrelation on an onset envelope.
  function estimateBPM(mono, sr) {
    const hop = 512;
    const frames = Math.floor(mono.length / hop);
    const env = new Float32Array(frames);
    let prev = 0;
    for (let i = 0; i < frames; i++) {
      let sum = 0;
      for (let j = 0; j < hop; j++) sum += Math.abs(mono[i * hop + j] || 0);
      const flux = Math.max(0, sum - prev);
      env[i] = flux;
      prev = sum;
    }
    const fps = sr / hop;
    let bestBpm = 120, bestScore = -Infinity;
    for (let bpm = 60; bpm <= 200; bpm++) {
      const lag = Math.round((60 / bpm) * fps);
      let score = 0;
      for (let i = lag; i < frames; i++) score += env[i] * env[i - lag];
      if (score > bestScore) { bestScore = score; bestBpm = bpm; }
    }
    return bestBpm;
  }

  // Onset times (seconds) via spectral-flux peak picking on the time-domain envelope.
  function detectOnsets(mono, sr, sensitivity) {
    const hop = 512;
    const frames = Math.floor(mono.length / hop);
    const env = new Float32Array(frames);
    let prev = 0;
    for (let i = 0; i < frames; i++) {
      let sum = 0;
      for (let j = 0; j < hop; j++) sum += Math.abs(mono[i * hop + j] || 0);
      env[i] = Math.max(0, sum - prev);
      prev = sum;
    }
    let mean = 0;
    for (let i = 0; i < frames; i++) mean += env[i];
    mean /= frames || 1;
    const thresh = mean * (1.5 / (sensitivity || 1));
    const onsets = [];
    for (let i = 1; i < frames - 1; i++) {
      if (env[i] > thresh && env[i] >= env[i - 1] && env[i] > env[i + 1]) {
        onsets.push((i * hop) / sr);
      }
    }
    return onsets;
  }

  // Coarse pitch (MIDI) around a given time using autocorrelation.
  function pitchAt(mono, sr, time) {
    const size = 2048;
    const start = Math.max(0, Math.floor(time * sr));
    const buf = mono.subarray(start, start + size);
    if (buf.length < size) return -1;
    let bestLag = -1, bestCorr = 0;
    const minLag = Math.floor(sr / 1000); // ~1000 Hz
    const maxLag = Math.floor(sr / 60);   // ~60 Hz
    for (let lag = minLag; lag < maxLag; lag++) {
      let corr = 0;
      for (let i = 0; i < size - lag; i++) corr += buf[i] * buf[i + lag];
      if (corr > bestCorr) { bestCorr = corr; bestLag = lag; }
    }
    if (bestLag <= 0) return -1;
    const freq = sr / bestLag;
    return Math.round(69 + 12 * Math.log2(freq / 440));
  }

  window.Analysis = { estimateBPM, detectOnsets, pitchAt };
})();
