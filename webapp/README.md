# ChartForge – Browser App

A fully client-side Clone Hero / YARG chart generator. No Python, no server.
Open `index.html` in a browser, or use the deployed GitLab Pages site.

## Pipeline (all in-browser)

1. **Decode** the uploaded audio via the Web Audio API.
2. **Tempo** estimation (`analysis.js`) via onset-envelope autocorrelation.
3. **Stem separation** (`separation.js`) using an ONNX model through
   `onnxruntime-web`. Configure the model URL in `config.js`.
4. **Onset & pitch** analysis per stem.
5. **Chart export** (`chart.js`): `notes.chart` + `song.ini`, packaged with the
   audio into a downloadable ZIP via JSZip.

## Configuring the separation model

Edit `config.js` and set `MODEL_URL` to a hosted ONNX 4-stem model
(outputs `[vocals, drums, bass, other]`). The model must be served with CORS
enabled. If `MODEL_URL` is empty, the app falls back to analyzing the full mix
(a rougher approximation) so it still produces a chart.

## Limitations

Note accuracy is a best-effort approximation, not human-quality charting. In
browsers, separation quality and speed depend on the chosen model and the
user's hardware. Use the output as a starting point for manual editing.

## Copyright

You are responsible for ensuring you have the rights to any audio you process.
