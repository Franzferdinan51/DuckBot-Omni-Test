# DuckBot Omni

**A real-time 3D omni companion powered by MiniCPM-o 5.5.** Hears you, sees you, and talks back — locally, from a desktop browser or your phone.

![DuckBot Omni desktop](docs/screenshots/desktop-hero.png)

DuckBot Omni pairs six selectable high-quality VRM avatars (VRoid Project sample models, CC0) and a browser/PWA front end with **MiniCPM-o 5.5**, a native full-duplex omni-modal model: audio and image/video in, text **and speech** out. It is built for the local model you already have — no cloud APIs, no accounts, no paid services.

The server is adapted from [My Marimo](https://github.com/Franzferdinan51/my-marimo) (MIT) and uses [llama.cpp-omni](https://github.com/OpenBMB/llama.cpp-omni) as its local runtime. [OpenBMB/CPM-o-Desktop](https://github.com/OpenBMB/CPM-o-Desktop) was the reference for the local MiniCPM-o 5.5 harness and desktop-companion conventions.

## Screenshots

| Desktop — home | Desktop — live call |
| --- | --- |
| ![Home](docs/screenshots/desktop-hero.png) | ![Live](docs/screenshots/desktop-live.png) |

| Phone (390 × 844) |
| --- |
| ![Phone](docs/screenshots/mobile-hero.png) |

## What it does

- **Real-time voice conversation** — speak naturally; MiniCPM-o 5.5 replies with text and synthesized speech through the avatar. Lip-sync visemes and idle/listen/think/talk motion are driven by the live audio level.
- **Full duplex** — the audio clock keeps streaming through silence so the model can listen, take its turn and keep speaking without the client stopping the stream (the rule CPM-o-Desktop calls out in its architecture guide). One session at a time; the microphone stream starts only after `session.created`.
- **Vision** — toggle the camera and DuckBot sees frames from the live call's video stream (front/rear camera flip on mobile).
- **3D avatar stage** — three.js + `@pixiv/three-vrm`, MToon, custom lighting, gentle orbital rings, pointer-reactive head/eye tracking, responsive portrait framing for phones. No post-processing wash: the look is tuned by hand and checked in real screenshots.
- **Six CC0 avatars to choose from** — open **Settings → Avatar** and pick Vivi, Shibu, Victoria, Shino, Dark Shibu, or Hair Male. Each has a rendered thumbnail; switching is one tap (disabled during a live call), remembered per device (`duckbot.avatar`), and deep-linkable with `?avatar=<id>`. Every model is bundled locally and verified to load with zero console errors.
- **Local-only runtime** — the server can build and manage `llama-omni-server` itself, check the model pack, download/monitor the managed engine, and expose a one-click start/stop in Settings.
- **Phone-ready PWA** — installable manifest with a dedicated maskable icon, service worker that precaches the app shell and hashed bundles, safe-area CSS, large orb and 44 px minimum controls on touch devices, HTTPS over Tailscale Serve so mic and camera permission work on a phone.
- **Bounded, sensible defaults** — Q4_K_M MiniCPM-o 5.5 by default; model weights are never bundled in this repo.

## Quick start

### Requirements

- Node.js 20+ (verified on Node 22)
- A working `llama-omni-server` build of [llama.cpp-omni](https://github.com/OpenBMB/llama.cpp-omni) (Metal on Mac; CUDA/Vulkan/CPU builds likewise)
- The **MiniCPM-o 5.5 Q4_K_M** GGUF pack from [openbmb/MiniCPM-o-5_5-gguf](https://huggingface.co/openbmb/MiniCPM-o-5_5-gguf) (~24.7 GB, 10 files)
- Chrome, Edge, or Safari with microphone/camera permission
- Optional: Tailscale for phone access over HTTPS

### 1. Install

```bash
git clone https://github.com/Franzferdinan51/DuckBot-Omni-Test.git
cd DuckBot-Omni-Test
npm install
```

If you do not already have `llama-omni-server` built, run:

```bash
npm run setup:engine
```

`setup:engine` clones `OpenBMB/llama.cpp-omni` into `~/llama.cpp-omni` if needed and builds `llama-omni-server` on macOS or Linux. Set `DUCK_BOT_OMNI_BIN` to point elsewhere. On Linux, pass flags such as `CMAKE_ARGS="-DGGML_CUDA=ON"` or `"-DGGML_VULKAN=ON"` as needed; Windows requires a manual CMake build (see [`docs/PLATFORMS.md`](docs/PLATFORMS.md)).

### 2. Model weights

Download the official Q4_K_M GGUF pack from
[openbmb/MiniCPM-o-5_5-gguf](https://huggingface.co/openbmb/MiniCPM-o-5_5-gguf) and keep the directory layout that `llama.cpp-omni` expects (main GGUF, `vision/`, `audio/`, `tts/`, `token2wav-gguf/`).

The verified local folder on this machine is `~/model-downloads/MiniCPM-o-5_5-Q4_K_M` — 10 files, 24.66 GB:

| File | Size |
| --- | --- |
| `MiniCPM-o-5_5-Q4_K_M.gguf` | 21,166,323,776 B |
| `vision/MiniCPM-o-5_5-vision-F16.gguf` | 1,106,898,496 B |
| `audio/MiniCPM-o-5_5-audio-F16.gguf` | 630,791,392 B |
| `tts/MiniCPM-o-5_5-tts-F16.gguf` | 837,197,888 B |
| `tts/MiniCPM-o-5_5-projector-F16.gguf` | 4,331,808 B |
| `token2wav-gguf/encoder.gguf` | 151,338,848 B |
| `token2wav-gguf/flow_matching.gguf` | 458,250,144 B |
| `token2wav-gguf/prompt_cache.gguf` | 211,612,928 B |
| `token2wav-gguf/causal_hift.gguf` | 83,079,104 B |
| `token2wav-gguf/flow_extra.gguf` | 13,663,232 B |

Point DuckBot Omni at a different folder with:

```bash
export DUCK_BOT_OMNI_MODEL_DIR="$HOME/model-downloads/MiniCPM-o-5_5-Q4_K_M"
```

Model weights are **not** redistributed in this repository (Apache-2.0, OpenBMB).

### 3. Run

```bash
npm run build
npm start
# → http://127.0.0.1:3456
```

Open `http://127.0.0.1:3456`, open **Settings**, and press **Start engine** if the runtime is idle. Once the status pill says **READY**, tap the orb, allow the microphone, and talk. Add the camera from the top bar if you want vision.

For development with hot reload:

```bash
npm run dev
# server: http://127.0.0.1:3456   web: http://127.0.0.1:5173 (Vite proxies /api and /ws)
```

### Use it from your phone

Browsers only allow microphone and camera access on HTTPS, so use Tailscale Serve (tailnet-only, no public funnel):

```bash
tailscale serve --bg --https=8450 http://127.0.0.1:3456
tailscale status --self=true --peers=false   # find your Mac's MagicDNS name
```

On the phone (Tailscale connected), open:

```
https://<your-mac>.<your-tailnet>.ts.net:8450
```

Allow microphone (and camera) when prompted, then **Share → Add to Home Screen** for a full-screen app. Use your own MagicDNS name from `tailscale status`; keep hostnames out of public forks.

The server also ships a LAN HTTPS mode with pairing PIN (Settings → LAN) for local Wi-Fi use without Tailscale; it is present in the code but was not tested against a physical phone in this build.

## Controls

| Control | What it does |
| --- | --- |
| **Orb** (tap/click) | Start or end a live omni session |
| **Camera button** | Toggle camera preview / vision (locked while a call is live) |
| **Flip camera** (mobile) | Front / rear camera |
| **Settings** (gear) | Engine start/stop, model status, camera facing, mute, volume, reduced motion |
| **Mute** | Silence microphone while keeping the session open |
| **Suggestion chips** | Ready-made prompts for the first turn |

Tip: keep the **audio clock running** when you test from scripts — the duplex engine advances TTS while audio (including silence) keeps arriving. Dropping the stream immediately after `response.done` cuts off speech.

## Verified status (honest)

Everything below was run on the Mac Studio (Apple M5 Max) on **2026-12-30**. Details and commands are in [`docs/TESTING.md`](docs/TESTING.md).

| Check | Result |
| --- | --- |
| Server unit tests (`npm --workspace=server test`) | **40 / 40 pass** |
| Typecheck + production build | **clean** (web JS 1,078.70 kB raw / 282,032 B gzip via `gzip -c`; CSS 29.40 kB / 7,412 B gzip) |
| UI verification (`scripts/verify-ui.mjs`, real Chrome + real server + real engine) | **20 / 20 pass** (desktop 1440×900, phone 390×844) |
| Same UI suite over Tailscale HTTPS | **20 / 20 pass** (after the same-origin origin fix) |
| WebKit (Safari engine) desktop + phone viewport + offline | **21 / 21 pass** (`npm run verify:webkit`: VRM, WebGL, manifest, service worker, settings, 0 console errors; app shell + 3D avatar reload offline from cache, 21 cached entries) |
| Avatar catalog + picker (`scripts/verify-avatars.mjs`) | **23 / 23 pass** (`npm run verify:avatars`: all 6 VRMs load with zero errors, all thumbnails 200, picker lists 6 cards, selection persists to `localStorage` and survives reload) |
| Voice round-trip (`scripts/verify-omni.mjs`, real speech fixture → `/ws/omni` → engine) | **pass** — full text `"Ducks can sleep with one eye open to stay alert for predators."`, plus TTS audio; captured run returned **4 chunks (372,480 B)**, repeated runs returned 1–4 chunks depending on timing while always returning the full text |
| Camera preview + live vision session | **pass** — preview opened with frames, live session with vision stayed Live and closed cleanly, zero console errors (headless Chrome fake camera) |
| Avatar/motion/clip assets | Six VRMs + 11 clips load; SHA-256 checksums committed in `SHA256SUMS` files |

### What is not yet verified

- A **physical iPhone / Android phone** with real mic and camera hardware (the Tailscale HTTPS phone viewport was verified in Chrome with fake media devices, not on a handset yet).
- **Windows and Linux** hosts (the web app is platform-neutral; only macOS has been exercised).
- Safari/Firefox real-device audio behavior (the UI/WebGL/service-worker/offline paths pass in WebKit; microphone capture and playback audio unlock are wired but not tested on hardware).
- A full offline PWA launch on a physical phone (offline app shell + 3D avatar reload passes in desktop/phone-viewport WebKit; phone install + offline cold start is not yet exercised on a handset).
- Low-latency tuning on other GPUs; the voice run above is the Q4_K_M model on Apple Silicon Metal.
- The LAN pairing/PIN flow on a real second device.

## Architecture

```
web (React 19 + Vite + three.js + three-vrm)
  ├─ VrmAvatarEngine.ts  — VRM stage, lighting, camera, lip-sync, pointer tracking
  ├─ clipPlayer.ts       — CC0 motion clip blending
  ├─ AvatarStage.tsx     — stage + loader + gestures
  ├─ SettingsSheet.tsx   — engine lifecycle, camera, volume, motion prefs
  └─ lib/                — REST client, OmniRealtimeClient (WS), audio capture/playback, video capture
        │  /api + /ws/omni
server (Express + TypeScript)
  ├─ runtime.ts          — builds/spawns/monitors llama-omni-server (Q4_K_M, port 19096)
  ├─ omni-bridge.ts      — full-duplex omni protocol bridge, tool calls, history
  ├─ config.ts           — settings, model paths, env overrides
  ├─ memory.ts / tools.ts / reflection.ts — DuckBot memory files + local tools
  ├─ lan.ts              — optional LAN HTTPS + pairing PIN
  └─ origin.ts           — origin allowlist + same-origin reverse-proxy support
        │  http://127.0.0.1:19096
llama.cpp-omni (llama-omni-server) — MiniCPM-o 5.5 Q4_K_M (text + speech + audio + vision)
```

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the wire protocol, the per-unit `response.done` handling, the audio-clock rule, ports, env vars, and security notes. Platform status is in [`docs/PLATFORMS.md`](docs/PLATFORMS.md).

## Verification scripts

```bash
# 1. Server unit tests + typecheck
npm run typecheck && npm test

# 2. Real browser UI checks (desktop + phone, screenshots → docs/screenshots/)
npm run build && npm start   # in another terminal, with engine ready
npm run verify:ui
# screenshots use the Hair Male avatar by default; override with DUCK_BOT_AVATAR=<id>
# optional: DUCK_BOT_URL='https://<your-tailnet-host>:8450' npm run verify:ui
# Safari-engine (WebKit) desktop + phone + offline check:
npm run verify:webkit
# All avatars, thumbnails and picker persistence:
npm run verify:avatars

# 3. Real speech-in → text + TTS-out through the live bridge
#    Fixture: 16 kHz mono f32le PCM (macOS example)
say -v Samantha -o /tmp/duckbot-test.aiff "Hey DuckBot, tell me one surprising fact about ducks in one short sentence."
ffmpeg -y -i /tmp/duckbot-test.aiff -f f32le -ac 1 -ar 16000 /tmp/duckbot-test.f32
# Verified fixture: 93,744 samples (374,976 bytes) ≈ 5.9 s
DUCK_BOT_URL='http://127.0.0.1:3456' npm run verify:omni -- --audio /tmp/duckbot-test.f32 --timeout-ms 70000
```

The captured voice run is in [`docs/voice-e2e.txt`](docs/voice-e2e.txt).

## Roadmap

- Native iOS/Android shells (Capacitor or equivalent) on top of the verified PWA
- Physical-phone QA for mic/camera, audio unlock, and Tailscale/LAN pairing
- Windows/Linux builds and CI smoke tests
- Voice picker / reference-voice conditioning UI
- Deeper memory + reminders panel already scaffolded in the server
- More avatar packs and motion clips

## Credits and license

- **DuckBot Omni code:** MIT — see [`LICENSE`](LICENSE)
- **MiniCPM-o 5.5 model:** Apache-2.0, OpenBMB (weights downloaded separately)
- **llama.cpp-omni:** MIT, OpenBMB
- **My Marimo server bridge (adapted):** MIT, Franzferdinan51 / Tarlow
- **CPM-o-Desktop:** Apache-2.0, OpenBMB — local harness + architecture reference
- **three-vrm:** MIT, pixiv
- **VRM avatars (six):** Vivi, Shibu, Victoria, Shino, Dark Shibu and Hair Male — VRoid Project (pixiv Inc.) sample models, **CC0 1.0**. License evidence and SHA-256 checksums live in each `web/public/avatars/<id>/avatar.json`, `SHA256SUMS` and `README.md`; catalog at `web/public/avatars/catalog.json`. The non-Vivi models were fetched from the `madjin/vrm-samples` mirror at commit `e16eb187100149a315ad92c3c9968f1d5baa6c7d`; embedded VRM metadata reports `licenseName: CC0` and the VRoid FAQ lists the beta sample models and HairSample models as CC0.
- **open-annie motion clips (subset):** CC0 1.0
- Full notices: [`NOTICE.md`](NOTICE.md)

No secrets, API keys, personal data, or model weights are committed to this repository. The local `data/` runtime folder is gitignored.
