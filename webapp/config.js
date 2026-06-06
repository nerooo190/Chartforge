// Configuration for the browser app.
//
// MODEL_URL must point to an ONNX stem-separation model compatible with the
// loader in separation.js. By default we expect a 4-stem model that takes a
// stereo (or mono) waveform tensor and outputs [vocals, drums, bass, other].
//
// Provide your own hosted model URL here. Large models should be served with
// CORS enabled and HTTP range support for faster loading.
window.CHARTFORGE_CONFIG = {
  // Example placeholder. Replace with a real hosted ONNX model URL.
  MODEL_URL: "",
  // Sample rate the model expects.
  SAMPLE_RATE: 44100,
  // Process audio in chunks (seconds) to limit memory use.
  CHUNK_SECONDS: 10,
  // Stems produced by the model, in output order.
  STEMS: ["vocals", "drums", "bass", "other"],
};
