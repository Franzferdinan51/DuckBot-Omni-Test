#!/usr/bin/env node
/**
 * End-to-end voice smoke test for DuckBot Omni.
 *
 * Streams a 16 kHz mono Float32 PCM file (raw f32le) through the real
 * /ws/omni bridge and waits for MiniCPM-o 5.5 to answer with text and/or
 * speech. This verifies the whole local stack: server -> omni bridge ->
 * llama-omni-server -> model -> speech back.
 *
 * Usage:
 *   node scripts/verify-omni.mjs --audio /path/to/speech.f32 [--url http://127.0.0.1:3456]
 *
 * Generate speech on macOS:
 *   say -o /tmp/voice.aiff "Hey DuckBot, tell me a fun fact about ducks."
 *   ffmpeg -y -i /tmp/voice.aiff -f f32le -ac 1 -ar 16000 /tmp/voice.f32
 */
import { readFile } from 'node:fs/promises';
import WebSocket from 'ws';

const args = process.argv.slice(2);
function arg(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const baseUrl = arg('--url', process.env.DUCK_BOT_URL || 'http://127.0.0.1:3456').replace(/\/$/, '');
const audioPath = arg('--audio', process.env.DUCK_BOT_AUDIO || '');
const timeoutMs = Number(arg('--timeout-ms', '60000'));
if (!audioPath) {
  console.error('Missing --audio <raw 16kHz mono Float32 PCM file>. See header for how to generate one.');
  process.exit(2);
}

const statusResponse = await fetch(`${baseUrl}/api/omni/status`).then((r) => r.json());
if (!statusResponse.connected) {
  console.error(`Engine not ready: ${statusResponse.error || statusResponse.runtime?.lastError || 'unknown'}`);
  process.exit(2);
}

const raw = await readFile(audioPath);
const samples = Math.floor(raw.byteLength / 4);
const pcm = new Float32Array(raw.buffer, raw.byteOffset, samples);
console.log(`→ engine ready (${statusResponse.targetUrl}); streaming ${samples} samples (~${(samples / 16000).toFixed(1)}s)`);

const wsUrl = new URL(baseUrl);
wsUrl.protocol = wsUrl.protocol === 'https:' ? 'wss:' : 'ws:';
wsUrl.pathname = '/ws/omni';
wsUrl.search = '?mode=audio';

const ws = new WebSocket(wsUrl);
const result = {
  sessionCreated: false,
  text: '',
  audioChunks: 0,
  audioBytes: 0,
  done: false,
  listen: false,
  errors: [],
  timeline: []
};
const started = Date.now();
const stamp = () => `${((Date.now() - started) / 1000).toFixed(1)}s`;

const finish = (code) => {
  clearTimeout(hardTimeout);
  clearTimeout(doneTimer);
  clearTimeout(streamTimer);
  try {
    ws.close();
  } catch {
    // ignore
  }
  const ok = result.sessionCreated && result.done && (result.text.trim().length > 0 || result.audioChunks > 0);
  console.log('\n=== RESULT ===');
  console.log(JSON.stringify({ ok, text: result.text.trim(), audioChunks: result.audioChunks, audioBytes: result.audioBytes, sessionCreated: result.sessionCreated, done: result.done, listen: result.listen, errors: result.errors, timeline: result.timeline }, null, 2));
  process.exit(ok ? 0 : 1);
};

const hardTimeout = setTimeout(() => {
  result.errors.push(`timeout after ${timeoutMs}ms`);
  finish(1);
}, timeoutMs);

let streamTimer = null;
let doneTimer = null;
let sentUnits = 0;

function resetIdle(ms) {
  if (doneTimer) clearTimeout(doneTimer);
  doneTimer = setTimeout(() => finish(0), ms);
}

function startStreaming() {
  const unitSamples = 16000;
  const speechUnits = [];
  for (let offset = 0; offset < pcm.length; offset += unitSamples) {
    speechUnits.push(pcm.subarray(offset, Math.min(pcm.length, offset + unitSamples)));
  }
  // The duplex engine resolves the spoken turn while audio keeps arriving, so
  // after the phrase we keep sending 1s of silence until the reply finishes.
  const silence = new Float32Array(unitSamples);

  const sendNext = () => {
    if (ws.readyState !== WebSocket.OPEN) return;
    const unit = sentUnits < speechUnits.length ? speechUnits[sentUnits] : silence;
    const b64 = Buffer.from(unit.buffer, unit.byteOffset, unit.byteLength).toString('base64');
    // input.append expects a chunk id; the bridge accepts any monotonic id.
    const inputId = `verify_${String(sentUnits).padStart(4, '0')}`;
    ws.send(JSON.stringify({ type: 'input.append', input: { input_id: inputId, audio_base64: b64 } }));
    sentUnits += 1;
    streamTimer = setTimeout(sendNext, 1000);
  };
  sendNext();
}

ws.on('open', () => {
  result.timeline.push(`${stamp()} ws open`);
  ws.send(JSON.stringify({
    type: 'session.init',
    payload: { mode: 'full_duplex', input_mode: 'audio', use_tts: true }
  }));
});

ws.on('message', (data) => {
  let event;
  try {
    event = JSON.parse(String(data));
  } catch {
    return;
  }
  const type = String(event.type ?? '');
  if (type === 'session.created' || type === 'initialized') {
    if (!result.sessionCreated) {
      result.sessionCreated = true;
      result.timeline.push(`${stamp()} session created (${event.session_id ?? event.chat_id ?? 'id'})`);
      startStreaming();
    }
    return;
  }
  if (type === 'response.output.delta') {
    const delta = event.delta && typeof event.delta === 'object' ? event.delta : {};
    const kind = String(event.kind ?? delta.kind ?? '');
    if (kind === 'text') {
      const text = typeof event.text === 'string' ? event.text : typeof delta.text === 'string' ? delta.text : '';
      if (text) {
        result.text += text;
        result.timeline.push(`${stamp()} text +${JSON.stringify(text)}`);
        resetIdle(3500);
      }
    } else if (kind === 'audio') {
      const audio = typeof event.audio === 'string' ? event.audio : typeof event.audio_base64 === 'string' ? event.audio_base64 : typeof delta.audio === 'string' ? delta.audio : '';
      if (audio) {
        result.audioChunks += 1;
        result.audioBytes += Buffer.from(audio, 'base64').byteLength;
        if (result.audioChunks <= 3) result.timeline.push(`${stamp()} audio chunk ${result.audioChunks} (${Buffer.from(audio, 'base64').byteLength}B)`);
        resetIdle(3500);
      }
    } else if (kind === 'listen') {
      result.listen = true;
      result.timeline.push(`${stamp()} listen event`);
    }
    return;
  }
  if (type === 'response.done') {
    result.done = true;
    const finalText = typeof event.text === 'string' ? event.text : '';
    if (finalText && finalText.length > result.text.length) result.text = finalText;
    result.timeline.push(`${stamp()} response.done (text=${JSON.stringify(result.text.trim())}, audioChunks=${result.audioChunks})`);
    // The duplex engine emits response.done per text unit while more text and
    // TTS audio keep arriving. Keep streaming silence and finish only after a
    // quiet window with no new text or audio.
    resetIdle(3500);
    return;
  }
  if (type === 'error') {
    result.errors.push(JSON.stringify(event.error ?? event));
    result.timeline.push(`${stamp()} error ${JSON.stringify(event.error ?? event)}`);
    return;
  }
  if (type === 'session.closed') {
    result.timeline.push(`${stamp()} session.closed (${event.reason ?? ''})`);
  }
});

ws.on('error', (err) => {
  result.errors.push(err.message);
  finish(1);
});

ws.on('close', () => {
  if (!result.done && result.errors.length > 0) {
    finish(1);
  }
});
