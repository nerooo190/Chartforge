// Browser stem separation using an ONNX model via onnxruntime-web.
//
// Loads the model lazily and runs the waveform through it in chunks.
// If no model is configured, falls back to a naive single-stem passthrough so
// the rest of the pipeline still works (clearly an approximation).

(function () {
  let session = null;

  async function loadModel(onProgress) {
    const cfg = window.CHARTFORGE_CONFIG;
    if (!cfg.MODEL_URL) return null; // no model -> fallback
    if (session) return session;
    onProgress && onProgress("Lade Trennungsmodell…");
    session = await ort.InferenceSession.create(cfg.MODEL_URL, {
      executionProviders: ["wasm"],
    });
    return session;
  }

  // mono Float32Array -> { vocals, drums, bass, other } each Float32Array
  async function separate(mono, sampleRate, onProgress) {
    const cfg = window.CHARTFORGE_CONFIG;
    const sess = await loadModel(onProgress);

    if (!sess) {
      // Fallback: no real separation available.
      onProgress && onProgress("Kein Modell konfiguriert – nutze Gesamtsignal (Annäherung).");
      return { vocals: mono, drums: mono, bass: mono, other: mono, _fallback: true };
    }

    const chunk = Math.floor(cfg.CHUNK_SECONDS * sampleRate);
    const out = {};
    cfg.STEMS.forEach((s) => (out[s] = new Float32Array(mono.length)));

    for (let start = 0; start < mono.length; start += chunk) {
      const end = Math.min(start + chunk, mono.length);
      const slice = mono.subarray(start, end);
      const tensor = new ort.Tensor("float32", slice, [1, 1, slice.length]);
      const feeds = {};
      feeds[sess.inputNames[0]] = tensor;
      const result = await sess.run(feeds);
      const data = result[sess.outputNames[0]].data; // [stems, samples]
      const n = slice.length;
      cfg.STEMS.forEach((s, i) => {
        out[s].set(data.subarray(i * n, (i + 1) * n), start);
      });
      onProgress && onProgress(`Trenne Stems … ${Math.round((end / mono.length) * 100)}%`);
    }
    return out;
  }

  window.Separation = { separate };
})();
