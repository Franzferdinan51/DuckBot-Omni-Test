# Third-party notices

DuckBot Omni's original code is released under the MIT License (see `LICENSE`).
It builds on and includes work from these open-source projects and assets.

## Runtime and protocol

- **llama.cpp-omni** — OpenBMB — https://github.com/OpenBMB/llama.cpp-omni — MIT.
  The local inference engine used for MiniCPM-o 5.5 full-duplex omni sessions.
- **MiniCPM-o 5.5** — OpenBMB — https://huggingface.co/openbmb/MiniCPM-o-5_5-gguf — Apache-2.0.
  Model weights are not redistributed in this repository; they are downloaded separately.
- **CPM-o Desktop** — OpenBMB — https://github.com/OpenBMB/CPM-o-Desktop — Apache-2.0.
  Reference for the local MiniCPM-o 5.5 harness, semantic-v5 payloads, and desktop pet conventions.
- **My Marimo** — Franzferdinan51 — https://github.com/Franzferdinan51/my-marimo — MIT.
  The server bridge (WebSocket `/ws/omni`, managed runtime, audio unit handling, memory) is adapted from My Marimo for DuckBot Omni.

## Avatar and motion

- **three-vrm** — pixiv — https://github.com/pixiv/three-vrm — MIT.
  VRM loading, expression manager, look-at, humanoid normalized bones, and MToon rendering.
- **Vivi VRM avatar** — VRoid Project / open-annie — https://github.com/rehan-remade/open-annie/tree/main/assets/avatars/vivi — **CC0 1.0 Universal**.
  Bundled at `web/public/avatars/vivi/model.vrm`; manifest confirms CC0.
  SHA-256: see `web/public/avatars/vivi/SHA256SUMS`.
- **open-annie motion clips** — open-annie authors — https://github.com/rehan-remade/open-annie/tree/main/assets/clips — **CC0 1.0 Universal**.
  A subset of the `annie-blender` clips is bundled at `web/public/clips/duckbot-cc0/` for idle, listening, talking and greeting motion.
- **Open Annie** — https://github.com/rehan-remade/open-annie — Apache-2.0 (code).
  Reference for VRM 0.x/1.0 handling, lipsync-driven expressions, and motion clip format. No Open Annie code is bundled verbatim; the clip converter in `web/src/avatar/clipPlayer.ts` is original and follows the documented clip layout.

## Reference projects reviewed

- **Effigy** — Ayumi Research — https://github.com/ayumi-research/effigy — MIT.
  Reference for a browser VRM stage layout and avatar manifest approach.
- **AIRI** — Moeru AI — https://github.com/moeru-ai/airi — MIT.
  Reference for multi-platform companion architecture.
- **Open-LLM-VTuber** — https://github.com/Open-LLM-VTuber/Open-LLM-VTuber — MIT.
  Reference for real-time voice avatar interaction loops.

## Icons and fonts

- **Lucide** icons — https://lucide.dev — ISC.
- System fonts only; no web fonts are fetched at runtime.
