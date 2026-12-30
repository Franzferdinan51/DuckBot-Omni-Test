# Testing and verification

Everything here was run on the Mac Studio (Apple M5 Max, 128 GB, macOS) with MiniCPM-o 5.5 Q4_K_M and the local `llama-omni-server` on **2026-12-30**.

## Summary

| Check | Command | Result |
| --- | --- | --- |
| Typecheck both workspaces | `npm run typecheck` | exit 0 |
| Production build | `npm run build` | exit 0 — web JS 1,078.70 kB raw / 282,032 B gzip via `gzip -c` (Vite reports 285.41 kB gzip), CSS 29.40 kB / 7,412 B gzip |
| Server unit tests | `npm --workspace=server test` | **40 tests, 12 suites, 40 pass, 0 fail** |
| Browser UI verification (local HTTP) | `npm run verify:ui` | **20 / 20 pass** |
| Browser UI verification (Tailscale HTTPS) | `DUCK_BOT_URL=https://<your-mac>.<your-tailnet>.ts.net:8450 npm run verify:ui` | **20 / 20 pass** |
| WebKit (Safari engine) verification | `npm run verify:webkit` | **21 / 21 pass** — desktop 1440×900 + phone 390×844: avatar, WebGL, manifest, service worker, settings, 0 console errors; offline reload restores app shell + 3D avatar (21 cached entries) |
| Avatar catalog + picker | `npm run verify:avatars` | **23 / 23 pass** — 6 avatars, 6 thumbnails, all VRMs load clean; picker lists all cards, selection saves to localStorage and survives reload; deep-link `?avatar=<id>` works |
| Real speech round-trip | `npm run verify:omni -- --audio /tmp/duckbot-test.f32 --timeout-ms 70000` | **pass** — full text + TTS audio; captured run returned 4 chunks (372,480 B); repeated runs returned 1–4 chunks depending on timing, with the full text each time |
| Live vision session | headless Chrome fake camera → camera on → start call | **pass** — Live for 4.5 s, preview visible, 0 console errors |

## 1. UI verification (`scripts/verify-ui.mjs`)

The script launches real Chrome via Playwright with fake media devices, opens the app against the live server and loaded engine, and asserts:

**Desktop (1440×900)**
1. Avatar VRM loaded (`window.__duckbotAvatarReady === true`, no error)
2. Brand rendered
3. Hero headline visible
4. Engine status pill reports Ready
5. Settings sheet opens
6. Settings shows the MiniCPM-o 5.5 runtime
7. Camera preview opens
8. Camera preview is receiving frames (`video.readyState >= 2`, not paused)
9. Camera preview closes
10. Live session established with `llama-omni-server` (pill shows Live)
11. Live call is active
12. Live session closes cleanly
13. No desktop console errors

**Phone (390×844 viewport)**
14. Avatar VRM loaded
15. Hero copy hidden for focus
16. Orb button is comfortably tappable (measured 84×86 px)
17. No horizontal overflow (0 px)
18. Settings button visible
19. Settings sheet opens and closes
20. No mobile console errors

Screenshots are written to `docs/screenshots/{desktop-hero,desktop-live,mobile-hero}.png`, and the per-check result JSON to `docs/screenshots/verify-results.json`. `verify-ui.mjs` opens the app with `?avatar=hair-male` by default so the repo screenshots show the Hair Male avatar; override with `DUCK_BOT_AVATAR=<id>` if needed (the result JSON records the avatar used).

### Tailscale HTTPS (phone access path)

After adding `tailscale serve --bg --https=8450 http://127.0.0.1:3456`, the exact same 20 checks pass against `https://<your-mac>.<your-tailnet>.ts.net:8450` (a tailnet-only HTTPS hostname). This test found and drove a real fix: browser module-script requests include an `Origin` header, which the initial CORS allowlist rejected (403) behind Tailscale Serve. `isSameOrigin()` in `server/src/origin.ts` now allows same-host origins while still rejecting cross-site origins; the test suite covers it.

### Vision live session

`docs/screenshots/desktop-vision.png` is the capture from a headless Chrome run with a fake camera:
- camera button → preview with frames
- tap orb → status pill `LIVE` (repo capture: Hair Male avatar, `LIVE 11:08 AM`)
- still Live after 4.5 s with video frames attached to `input.append` (`input_mode: omni`)
- 0 console errors, session closed cleanly

This proves the video/omni transport path works with the real engine; it does not prove model vision accuracy (the fake camera feed has no meaningful scene) or physical phone camera behavior.

## 2. Voice round-trip (`scripts/verify-omni.mjs`)

Fixture: macOS `say -v Samantha` → `/tmp/duckbot-test.aiff` → `ffmpeg -y -i /tmp/duckbot-test.aiff -f f32le -ac 1 -ar 16000 /tmp/duckbot-test.f32` (93,744 samples, 374,976 bytes ≈ 5.9 s; reproduced with the command in the README).

```
→ engine ready (http://127.0.0.1:19096); streaming 93744 samples (~5.9s)

=== RESULT ===
{
  "ok": true,
  "text": "Ducks can sleep with one eye open to stay alert for predators.",
  "audioChunks": 4,
  "audioBytes": 372480,
  "sessionCreated": true,
  "done": true,
  "listen": true,
  "errors": [],
  "timeline": [
    "0.0s ws open",
    "0.3s session created (…)",
    "0.3s listen event",
    …
    "6.4s text +\" Ducks can\"",
    "6.4s response.done (text=\"Ducks can\", audioChunks=0)",
    "7.4s text +\" sleep with one eye\"",
    "7.4s response.done (text=\"Ducks can sleep with one eye\", audioChunks=0)",
    "7.8s audio chunk 1 (96000B)",
    "8.4s text +\" open to stay\"",
    "8.4s response.done (text=\"Ducks can sleep with one eye open to stay\", audioChunks=1)",
    "8.8s audio chunk 2 (96000B)",
    "9.4s text +\" alert for predators.\"",
    "9.4s response.done (text=\"Ducks can sleep with one eye open to stay alert for predators.\", audioChunks=2)",
    "9.8s audio chunk 3 (96000B)",
    "10.4s response.done (text=\"Ducks can sleep with one eye open to stay alert for predators.\", audioChunks=3)",
    "11.4s listen event",
    …
  ]
}
```

Key findings:
- **Full duplex text + TTS audio both come back.** The earlier zero-audio run was a client artifact: the test stopped sending audio after the phrase, and the duplex engine only advances TTS while audio units keep arriving. Streaming 1 s silence units until a quiet window fixed it. The app's `OmniAudioCapture` always streams, and `App.tsx`'s turn scheduler waits for a quiet window.
- **`response.done` arrives after every text unit** (6.4 s, 7.4 s, 8.4 s, 9.4 s, 10.4 s), while audio chunks arrive starting at 7.8 s. The UI updates the active transcript turn in place and closes it only after quiet or `listen`; it does not create duplicate turns.
- Raw capture: `docs/voice-e2e.txt`.

## 3. Server tests

`npm --workspace=server test` runs Node's built-in test runner over 12 suites / 40 tests: settings/config, runtime args and `omni_init` payload, origin allowlist + same-origin, LAN auth (including pairing PIN lockout), bridge protocol, memory, tools, reflection, etc. All 40 pass.

## 4. Assets

- Vivi VRM: 18,089,136 B, SHA-256 `eaf902e041a7a810f1423599ae75682f61184ab6ef0206da9a8ed9caa8ec3a9d` (matches `avatar.json`).
- 11 motion clips: 87–349 KB each, all non-empty, checksums in `web/public/clips/duckbot-cc0/SHA256SUMS`.
- App icons: PNG 192×192, 512×512, 180×180 generated from `icon.svg`.

## Known gaps / next verification

- Physical iPhone and Android hardware (real mic, camera, audio unlock, PWA install) — not yet tested.
- Windows and Linux host builds — not yet exercised.
- Safari desktop/phone engine UI, WebGL, service worker and offline reload — verified in WebKit (`npm run verify:webkit`).
- Firefox — not yet exercised.
- Physical iPhone/Android microphone capture and audio playback unlock — wired (`prime()` inside the tap gesture for both), but not yet tested on hardware.
- Tailscale Serve URL must be reachable from the phone's tailnet; the public repo does not contain this machine's hostname as a requirement (docs use a placeholder).
- The LAN pairing mode (self-signed HTTPS + PIN) is implemented from My Marimo but untested on a second physical device here.
