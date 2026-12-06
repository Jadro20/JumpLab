# Changelog

All notable changes to **JumpLab** will be documented in this file.

## [0.9.0] - 2026-12-06

First public release candidate of **JumpLab** — a self-contained local 3D Team Fortress 2 jump demo viewer & cinematic drone studio built with Rust + Three.js (WebGL2) + React.

### Added
- **Source Open-Sky Skybox Occlusion (`MAP_BUNDLE_VERSION` 7)**: Emits `SKY` / `SKY2D` (`tools/toolsskybox*`) world faces into an isolated depth-writing cubemap occluder mesh so stacked rooms on layered maps like `jump_odyssey` stay cleanly hidden behind open skies (both with skybox cubemap enabled and disabled), while keeping `SKY` faces excluded from `BspCollider` for Auto Drone collision and line-of-sight.
- **Docked Safe-Area UI Architecture**: Dedicated non-overlapping side-drawer slots for Settings and Audio Mixer, single-row `44px` Top Bar & Transport Deck at `1280×720` and `1920×1080`, in-flow Auto Drone / Drone v3 Settings / Run Sections / Rocket POV Cues right rail, bounded 40-slot Runner Roster with in-flow Color/Model Picker, stacked non-overlapping toasts, and clamped HUD-aware 3D ghost nametags.
- **Keyboard Shortcuts Guide (`?`)**: Built-in `?` hotkey cheatsheet modal accessible from the keyboard or Top Bar.
- **Export Attribution & Optional Corner Badge**: Added a one-click **Copy YouTube credit** button and an opt-in subtle `JL JumpLab · by Jadro` corner badge across both Studio Render and Quick Live Record.
- **Error Recovery & Polish**: Top-level React Error Boundary, WebGL `webglcontextlost`/`webglcontextrestored` recovery overlay, crisp amber `JL` favicon, and embedded multi-resolution Windows `.exe` icon & version metadata (`jumplab.exe`).
- **Server Hardening & Packaging**: Localhost-only CORS (`localhost` / `127.0.0.1`), strict filename/ID/map path containment checks, properly URL-encoded Tempus proxy queries, real bound port reporting in `/api/health`, graceful `Ctrl+C` shutdown, `build.rs` auto-reembed of `web/dist`, Vite vendor chunk splitting, MIT `LICENSE`, updated `README.md`, and `scripts/release.ps1` portable win64 bundler.
