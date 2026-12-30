# Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│ Browser / PWA (Chrome, Safari, Edge; desktop + phone)               │
│                                                                     │
│  React 19 + Vite                                                    │
│   ├─ App.tsx            call state machine, transcript, controls     │
│   ├─ AvatarStage        VRM canvas, loader, gesture handle          │
│   ├─ VrmAvatarEngine     three.js + three-vrm, lights, camera,       │
│   │                     lip-sync (aa/ih/ou/ee/oh), pointer look-at   │
│   ├─ clipPlayer.ts      JSON motion clips (idle/listen/talk/…)      │
│   ├─ SettingsSheet      runtime start/stop, camera, volume, motion   │
│   └─ lib/               REST client, OmniRealtimeClient,            │
│                         OmniAudioCapture/Player, OmniVideoCapture    │
└──────────────────────────────┬──────────────────────────────────────┘
                               │  HTTP /api + WebSocket /ws/omni
                               │  (same origin; HTTPS via Tailscale Serve on phones)
┌──────────────────────────────▼──────────────────────────────────────┐
│ DuckBot Omni server — Express + TypeScript (127.0.0.1:3456)         │
│                                                                     │
│  index.ts          routes, static web/dist, WS upgrades, CORS checks │
│  runtime.ts        managed llama-omni-server: build/args/env/health │
│  omni-bridge.ts    duplex protocol translation, tools, history      │
│  config.ts         settings, model/bin paths, env overrides          │
│  memory.ts         SOUL/MEMORY/VOICE/REMINDERS files + chats         │
│  tools.ts          local file tools + MCP routing                   │
│  reflection.ts     post-session summaries / memory extraction        │
│  lan.ts            optional HTTPS LAN server + pairing PIN           │
│  origin.ts         CORS allowlist + same-origin proxy support        │
└──────────────────────────────┬──────────────────────────────────────┘
                               │  http://127.0.0.1:19096
┌──────────────────────────────▼──────────────────────────────────────┐
│ llama-omni-server (llama.cpp-omni, OpenBMB)                         │
│ MiniCPM-o 5.5 Q4_K_M: LLM + vision encoder + audio encoder +       │
│ TTS talker + Token2Wav decoder (full duplex)                        │
└─────────────────────────────────────────────────────────────────────┘
```

## Ports and data

| Thing | Location |
| --- | --- |
| DuckBot Omni web + API | `http://127.0.0.1:3456` |
| Managed `llama-omni-server` | `http://127.0.0.1:19096` (chosen by `runtime.ts`, configurable) |
| Vite dev web | `http://127.0.0.1:5173` (proxies `/api`, `/ws`) |
| Data folder (memory, chats, chats DB, settings, certs) | `data/` next to the repo root (gitignored; override with `DUCK_BOT_OMNI_DATA_DIR`) |
| Model pack | default `~/model-downloads/MiniCPM-o-5_5-Q4_K_M` (`DUCK_BOT_OMNI_MODEL_DIR`) |
| Engine binary | default `~/llama.cpp-omni/build/bin/llama-omni-server` (`DUCK_BOT_OMNI_BIN`) |

## The omni protocol

1. **Browser → server:** `OmniRealtimeClient.connect({ mode: 'audio' | 'omni', useTts })` opens `/ws/omni` and sends:
   ```json
   { "type": "session.init", "payload": { "mode": "full_duplex", "input_mode": "omni", "use_tts": true } }
   ```
2. **Server → engine:** the bridge normalizes the payload, always carrying `generateAudio` (`settings.omniUseTts && use_tts !== false && generate_audio !== false`), system prompt, and history. The engine answers with a `session.created` event.
3. **Browser streams 1-second units** (16 kHz mono Float32 PCM → base64; one capture callback per second) via `input.append`. When the camera is on, a JPEG frame is attached to each unit and the modality is `omni`.
   ```json
   { "type": "input.append", "input": { "input_id": "…", "audio_base64": "…", "video_frames": ["…"] } }
   ```
4. **Engine → browser events** as translated by the bridge:
   - `response.output.delta` with `kind: 'text'` — text deltas
   - `response.output.delta` with `kind: 'audio'` — `response.spoken.delta` audio slices (base64 PCM, 24 kHz mono Float32)
   - `listen` (`response.spoken.end` / listen status) — model is listening again
   - `response.done` — **per text unit**, not only once per turn
   - tool events (`marimo.tool_confirm_request`, `marimo.photo_request`, …) keep their historical wire names for compatibility with the adapted bridge
5. **Browser playback:** `OmniAudioPlayer` decodes base64 Float32 PCM into an AudioContext queue at 24 kHz; `prime()` runs on the click handler for iOS Safari; `onLevel` drives avatar lip-sync/energy.

### Two rules that matter (learned the hard way)

1. **Keep the audio clock running, including silence.** `llama-omni-server` advances its duplex rounds and TTS while 1-second audio units keep arriving. A test client that stopped sending after the spoken phrase received text but **zero audio chunks**; once it kept sending 1 s silence units after the phrase, the same request returned the full sentence and 4 TTS chunks. `OmniAudioCapture` in the app always streams; `scripts/verify-omni.mjs` keeps sending silence until a quiet window. CPM-o-Desktop's architecture guide states the same rule.
2. **`response.done` is emitted per text unit.** The app must not treat every `response.done` as the end of a turn. `App.tsx` keeps a single active turn id, updates its transcript text in place, resets a quiet-window timer on every text/audio/delta, and only closes the turn after 2.8 s of quiet or when `listen` arrives. Naively appending a turn per `response.done` duplicates captions and cuts off audio.

Other conventions:

- One live session at a time; the mic capture starts only after `session.created`.
- When the session closes, the browser sends `session.close`; the bridge tears down the engine session and calls `omni_prepare_for_reuse`, so the next call starts cleanly.
- Audio capture is 16 kHz mono; playback is 24 kHz mono. Both are Float32 little-endian.
- `input.append` carries an `input_id` per unit (monotonic ids like `verify_0000` are accepted).
- The engine emits legacy field names such as `marimo_fc_enabled`, `marimo_modality`, and `marimo.*` tool events; these are protocol identifiers and are intentionally kept so existing bridge logic keeps working.

## Managed runtime

`server/src/runtime.ts` owns the `llama-omni-server` lifecycle:

- Locates the engine binary (`DUCK_BOT_OMNI_BIN` or build default) and the Q4_K_M model pack.
- Spawns the engine on the managed port (19096), with the MLX/Metal-friendly llama.cpp-omni env flags and the O5 duplex flags used in this build.
- Exposes `GET /api/runtime/status`, `POST /api/runtime/start`, `POST /api/runtime/stop`, model pack inspection, and onboarding endpoints.
- Streams the last log lines into the status payload for the Settings sheet.

`scripts/setup-engine.sh` is the reproducible bootstrap: it checks the binary, clones `OpenBMB/llama.cpp-omni` if absent, builds `llama-omni-server` (macOS Metal by default; Linux with optional `CMAKE_ARGS`), and prints the model-folder hint. Windows builds manually with CMake.

## Avatar stage

- **VRM:** Vivi (VRM 0.x, 18 MB, CC0) loaded with `@pixiv/three-vrm`.
- **Renderer:** three.js `WebGLRenderer`, ACES tone mapping, exposure 0.98; hemisphere 0.72, key 1.22, rim 9, warm rim 6, fill 2.4; glow sprite 3.5 scale, opacity ≈ 0.2 modulated by audio.
- **No post-processing:** an earlier EffectComposer + UnrealBloomPass pipeline blew out the light clothing and washed the scene; it was removed. Atmosphere comes from the lights, orbital rings, and CSS background.
- **Camera:** FOV 28°, portrait framing height ≈ 1.04 m, target Y ≈ +0.05 (desktop target ≈ +0.11), distance clamp 1.9–4.4.
- **Lip-sync:** audio level from `OmniAudioPlayer.onLevel` drives VRM vowel visemes `aa`, `ih`, `ou`, `ee`, `oh` with smoothing; `AvatarState` (`idle`, `listening`, `thinking`, `speaking`) selects idle/listen/talk clip loops.
- **Clips:** compact JSON skeletons in `web/public/clips/duckbot-cc0/` played by `clipPlayer.ts`; idle variants cross-fade, listen/think/talk loops follow state, one-shot gestures (`wave`, `excited_bounce`, `dance`, `bow`) play over idle.
- **Vision toggle:** `OmniVideoCapture.start('camera', { facing })` renders a mirrored preview; frames are captured to JPEG and attached to `input.append` while the modality is `omni`.
- **PWA:** `manifest.webmanifest` (PNG 192/512 + maskable + SVG), `apple-touch-icon.png` 180, service worker registered in production builds.

## Security and origin handling

- The server is bound to `127.0.0.1` and is reached from the tailnet only through Tailscale Serve (which terminates TLS and proxies locally). No `tailscale funnel` is configured; exposure stays inside the tailnet.
- CORS / origin middleware allows localhost origins and configured LAN origins. It also accepts **same-origin** requests where `Origin`'s host equals the request `Host` — necessary because browsers send `Origin` on module-script `crossorigin` requests and API calls behind Tailscale Serve. Cross-origin requests from other sites are still rejected with 403 (`isSameOrigin` in `server/src/origin.ts`, covered by tests).
- LAN mode (if enabled) runs a separate HTTPS server with a generated self-signed certificate (`CN=DuckBot Omni Local`) and per-device pairing token; LAN APIs are token-gated.
- No model weights, tokens, keys, or personal data are in git. `data/` is gitignored.
