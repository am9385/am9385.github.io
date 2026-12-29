/* scribe-worker.js: writes what is said. The models are Cohere Transcribe 2 (2 billion numbers) and its small version Nano (450 million), both Apache 2.0.
   It runs on the graphics card of this computer with Transformers.js; the sound does not leave the computer. */
import { pipeline, env, TextStreamer } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.4.0/dist/transformers.min.js';
const MODELS = { fast: ['onnx-community/cohere-transcribe-2.0-nano-ONNX', 371e6], exact: ['onnx-community/cohere-transcribe-2.0-ONNX', 1614e6] }; let hear = null; const files = {};
env.allowLocalModels = false;
const jobs = {
  async load(kind) {
    const [name, size] = MODELS[kind];
    hear = await pipeline('automatic-speech-recognition', name, { device: 'webgpu', dtype: 'q4f16', progress_callback(p) {
      if (p.status !== 'progress' || !p.total) return; files[p.file] = [p.loaded, p.total]; const all = Object.values(files); postMessage({ loaded: all.reduce((s, f) => s + f[0], 0), total: Math.max(size, all.reduce((s, f) => s + f[1], 0)) }); } });
  },
  /* sound: 16,000 samples a second. words: [[text, from, to], ...] */
  async write({ sound, language }) {
    const streamer = new TextStreamer(hear.tokenizer, { skip_prompt: true, skip_special_tokens: true, callback_function: bit => postMessage({ bit }) }), r = await hear(sound, { ...(language && { language }), return_timestamps: 'word', streamer });
    return { text: r.text, words: (r.chunks || []).map(c => [c.text, ...c.timestamp]) };
  },
};
onmessage = async ({ data: { n, type, data } }) => { try { postMessage({ n, r: await jobs[type](data) }); } catch (e) { postMessage({ n, error: String(e?.message || e) }); } };
postMessage({ ready: true });
