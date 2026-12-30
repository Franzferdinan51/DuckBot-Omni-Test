# Platform status

DuckBot Omni is a browser application plus an optional PWA shell, backed by a local Node server and `llama-omni-server`. One codebase targets every desktop OS and modern phone browser.

| Platform | Access | Status in this build (2026-12-30) | Notes |
| --- | --- | --- | --- |
| **macOS** | Browser at `http://127.0.0.1:3456` | **Verified** (Chrome, desktop + phone viewport, real engine; Tailscale HTTPS path) | Engine built with Metal; M5 Max |
| **Windows** | Browser at `http://127.0.0.1:3456` | Expected to work; **not yet run on Windows** | Build `llama-omni-server` for CUDA/Vulkan/CPU; Node 20+ |
| **Linux** | Browser at `http://127.0.0.1:3456` | Expected to work; **not yet run on Linux** | Build `llama-omni-server` for CUDA/ROCm/Vulkan/CPU |
| **Android** | PWA over HTTPS (Tailscale Serve or LAN HTTPS) | PWA code verified in 390×844 Chrome viewport; **physical device not yet tested** | Allow mic/camera; Add to Home Screen |
| **iOS** | Safari PWA over HTTPS | Safari-engine WebKit verified at desktop/phone viewports incl. offline reload; **physical device not yet tested** | Audio unlock `prime()` is wired for playback + capture on the orb tap; Add to Home Screen |
| **Native wrappers** | Not built yet | Planned (Capacitor or similar) | PWA first; native shell later |

## Why PWA first

- The same React/three.js avatar stage renders on every OS and both phone platforms without per-platform 3D stacks.
- Microphone and camera work in mobile browsers once the page is served over **HTTPS**. Tailscale Serve gives a trusted HTTPS hostname inside the tailnet with one command:
  ```bash
  tailscale serve --bg --https=8450 http://127.0.0.1:3456
  ```
- PWA manifest with a dedicated maskable icon, service worker that precaches the app shell and hashed bundles, safe-area CSS, an 84 px orb, and 44 px minimum controls on coarse pointers are in place (`web/public/manifest.webmanifest`, `icon-maskable-512.png`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`).
- Native shells mostly add background mic access, App Store distribution, and local-network mDNS; they can wrap the verified web app later.

## Running on another desktop OS

1. Install Node 20+ and build `llama.cpp-omni` for that OS:
   - macOS: default Metal build (`npm run setup:engine`).
   - Windows/Linux: follow `OpenBMB/llama.cpp-omni` build instructions for CUDA/Vulkan/CPU.
2. Download the same **MiniCPM-o 5.5 Q4_K_M** pack and keep the subfolder layout.
3. Clone this repo, `npm install`, `npm run build`, `npm start`.
4. Point to the binary/model with env vars if they are not in the macOS default locations:
   ```bash
   DUCK_BOT_OMNI_BIN=/path/to/llama-omni-server \
   DUCK_BOT_OMNI_MODEL_DIR=/path/to/MiniCPM-o-5_5-Q4_K_M \
   npm start
   ```
5. Open `http://127.0.0.1:3456`, Settings → Start engine → tap the orb.

`scripts/setup-engine.sh` supports macOS and Linux (`CMAKE_ARGS` passes optional CMake flags such as `-DGGML_CUDA=ON`). On Windows, build `llama.cpp-omni` manually with CMake and set `DUCK_BOT_OMNI_BIN`. On non-Apple hosts, set `DUCK_BOT_OMNI_VISION_BACKEND` only if your `llama-omni-server` build requires an explicit vision backend; otherwise it is left unset. Engine stop uses platform-appropriate termination but has not been run on Windows yet.

## Phone setup

1. On the host, enable Tailscale Serve on a free HTTPS port (verified on port 8450):
   ```bash
   tailscale serve --bg --https=8450 http://127.0.0.1:3456
   tailscale status --self=true --peers=false
   ```
2. On the phone, connect Tailscale and open `https://<mac-name>.<tailnet>.ts.net:8450`.
3. Allow microphone and camera.
4. Share → **Add to Home Screen**.
5. Keep the host's server and engine running; the phone talks to the host's model, it does not run MiniCPM-o locally.

If Tailscale is not an option, the server has an optional **LAN HTTPS** server with a self-signed certificate and a pairing PIN (`server/src/lan.ts`). It was inherited from My Marimo and is untested on a physical phone in this build; expect to accept a certificate warning on first visit.

## Resource notes

- Q4_K_M pack: ~24.7 GB disk, loads into unified memory on Apple Silicon; the engine logs model load time (~6 s in this session).
- Keep the audio clock running during calls; see `docs/ARCHITECTURE.md`.
