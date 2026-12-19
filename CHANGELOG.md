# Changelog

All notable changes to **JumpLab** will be documented in this file.

## v1.4.0 — 2026-12-19

### TF2-Accurate POV & 3rd-Person Weapons, Animations, Loadouts & Chams

- Overhauled first-person POV viewmodels to use authentic TF2 `c_soldier_arms` / `c_demo_arms` bonemerged with `c_*` weapon models, full draw/idle/fire/reload animations (including hitscan shotgun & melee fire anims), **Viewmodel FOV (`54°–100°`)**, **Minimal viewmodels** (`tf_use_min_viewmodels`), and clean left-hand mirroring.
- Added full jump loadout detection, POV & 3rd-person models, poses, and VPK firing/explosion sounds for **Shotguns** (Stock, Reserve Shooter, Panic Attack), **Cow Mangler 5000**, **Rocket Jumper**, **Beggar's Bazooka**, **Direct Hit**, **Black Box**, **Liberty Launcher**, **Air Strike**, **Sticky Jumper**, **Scottish Resistance**, **Quickiebomb Launcher**, **Iron Bomber**, **Loose Cannon**, **Loch-n-Load**, and **Market Gardener**.
- Fixed Valve's high-FOV floating left hand bug on **The Original** by collapsing left-arm skin bones cleanly on `orig` animations.
- POV hands (`c_soldier_arms` / `c_demo_arms`) now match the POV runner's **Player Chams**, and **Weapon Chams** + **Rocket & Projectile Chams** each have their own independent **Quick Presets**, **Animation Speed**, **Pattern Scale**, **Color Tint**, **Rim Glow**, and **Opacity** controls across all 20 Chams Studio styles. Removed the unused Model Scale setting.

### Drone Studio: Guided Drone Pins, Section Angles & Customizable 3D Path

- Added **Guided Auto Drone Pins** (`P` hotkey) for both V3 and V4: press **`P`** while watching Drone to spawn Free Cam at the drone's exact pose, fly to any vantage point, and press **`P`** again to drop a pin, switch straight back to Drone, rewind 2.5s, and auto-preview.
- Added **Guide vs Strict** pin strength, configurable lead-in windows, fast asymmetric pin-exit release (no hovering/sticking), per-segment pre-flight caching (~50 ms pin re-solves), per-section **Preferred Angle** overrides (`High / Above`, `Level`, `Side Left/Right`, `Front`, `Behind`), and a default open-air under-shot fix for big long jumps.
- Replaced the 1px drone path line with a customizable **3D cylindrical tube ribbon** (Thickness, Opacity, Solid / Speed / Height color modes, X-Ray through walls, direction chevrons, and 3D pin beacons).
- Promoted Pins, Angles, and 3D Path controls to the unified persistent **Drone Studio** drawer alongside editable 3D **Keyframes**, **Speed-Ramping Curves**, and one-click **Bake Auto Drone → Keyframes**. Fixed Free Cam transitions from Drone, Chase, POV + Ghost, and Dual POV so the camera always stays right where you were looking.

### Export Studio, Render Engine 2.0, Tempus Power-Ups & Update Notifier

- Added pure-TS **MP4 (H.264 + AAC)** export with automatic VP9 WebM fallback, one-click **4K PNG Thumbnail** capture, persisted export preferences, resolution-scaled **Burn-In HUD & 3D Nametags**, and a toggleable F1-style **Live Race Standings Tower**.
- Added **Render Engine 2.0** post-processing (**Selective Bloom**, **Depth of Field** with auto-focus, and HLAE-style multi-subframe **Shutter-Angle Motion Blur**) plus the **Multi-Shot Jump Movie Sequencer** with one-click **Auto-Build Highlight Reel**.
- Added a live **Recent WRs** feed (`/api/tempus/activity`) and one-click **Top 5 / Top 10 / Top 20** demo staging to the **Tempus Browser**.
- Added non-blocking **Automatic GitHub Release Update Notifications** (Main Menu banner, replay toast, toolbar badge, What's New modal, and Settings → System controls).

## v1.3.0 — 2026-12-14

### Chams Studio & Player Customizations

- Added **Chams Studio** with **20 live procedural WebGL2 GLSL styles** across TF2 Soldier/Demoman models, weapons, hats/cosmetics, and Classic Silhouettes: **Standard TF2**, **Ghost Tint**, **Solid**, **Shaded**, **Glossy**, **Latex**, **Pearl**, **Iridescent**, **Glow**, **Glow Outline**, **Neon**, **Scanline**, **Water Flow**, **Rainbow**, **Plasma**, **Galaxy** *(3D parallax nebula + stars)*, **Circuit** *(Truchet PCB traces)*, **Toxic** *(Voronoi acid veins)*, **Glitch** *(RGB chromatic split)*, and **Energy** *(hexagonal force-field shield)*.
- Added universal **Through-Walls X-Ray** (`X` hotkey) that combines with any Chams style without overwriting it, with adjustable behind-wall opacity and custom X-Ray color.
- Added a visual swatch gallery (`All / Classic / Material / Luminous / Animated`), 8 curated one-click presets (`Cinematic TF2`, `Ghost Tint`, `Far Overview`, `X-Ray Chams`, `Cyber Neon`, `Cosmic Galaxy`, `Iridescent Pearl`, `Energy Shield`), secondary accent swatches, animation speed & pattern scale controls, and **per-runner Chams overrides** in both Settings and the live HUD.
- Restored **Keep REF runner as Standard TF2** onto `Players → Models`, added an inline **Apply to all** banner whenever custom overrides or REF-Standard are active, fixed stylized presets & Chams cards to immediately apply to all runners, and restored bounded scrolling for `All 100` on `Players → Runners`.

### Auto Drone V4 Upgrades & Fixes

- Added **Steady**, **Glide**, and **Responsive** motion profiles for both Follow player and First place, plus a configurable **Minimum shot** duration.
- Fixed the V4 pause and angle snap at `1:28.695` on `jump_diamant_rc5` by matching views across moving room teleports while preserving exact transfer times.
- Added adaptive exponential wall-clearance penalties, stale STV snapshot filtering (without smearing genuine brief stand-still pauses), hanging ivy pass-through on `jump_pow`, and BVH collider caching for instant V4 replans.
- Fixed backwards ghost snaps after repaired STV bursts, `movingTeleport` speed asymmetry above 1,920 u/s on 20 Hz STV demos, Sync Lab offset truncation in `directRace`, back-to-back moving teleport overlap, matched-cut yaw unwrapping, and unapplied V4 slider draft retention. See [Auto Drone V4](docs/drone-v4.md).

## v1.2.1 — 2026-12-12

### Camera & documentation

- Removed legacy Auto Drone v1 & v2, streamlining the Drone camera picker and engine to **v3 (Director)** and **v4 (Race)** with automatic migration of older saved profiles to **v3**.
- Overhauled the GitHub front page with a custom dark-amber SVG Windows download button and refreshed v1.2.1 feature screenshots (`Auto Drone V4`, `Sync Lab`, `Race Highlights`, `Export Studio`, `JumpHUD Studio`, `Dual POV`, `Start Screen`, and `Settings & Performance`).

### Fixes & packaging

- Fixed Settings `<select>` dropdown chevron alignment (`display: revert`).
- Fixed Sync Lab hotkeys (`Y`, `[`, `]`) working immediately after scrubbing offset sliders.
- Made `scripts/release.ps1` compatible with Windows PowerShell 5.1.

## v1.2.0 — 2026-12-12

### Recording and race review

- Studio Render and Quick Live Record now wait for the requested drone plan, pending assets and audio. Preparation shows progress, can be cancelled and times out after 90 seconds.
- Added a searchable settings entry for timeline markers and a filterable Highlights list with adjustable lead-in and one-click A–B loops. The index includes lead changes, close battles, individual speed peaks, sync jumps and photo finishes.
- Added Low, Balanced, High and Ultra graphics profiles, preview resolution control and recovery of the last custom mix. Existing choices carry over.
- Windows packages now include the viewer and V4 guides with screenshots. The release script runs UI and feature checks and writes a SHA-256 checksum beside the ZIP.

### Camera, audio and leaderboards

- Added optional [Auto Drone V4](docs/drone-v4.md) with single-player and first-place modes, two-runner framing, moving runner clearance, Sync Lab offsets, adjustable handoffs and a planned path preview. V3 remains the default.
- Fixed V4 First place following a falling runner until their reset on jump_apex. The planner checks future samples to confirm the overtake while the runners still share a shot.

- Lowered starting master volume from 40% to 5%. Older profiles saved at 40% adopt the quieter default. Other levels and mute preferences carry over.
- Added live relative run ages to Tempus leaderboard rows, player lookups and personal bests. Hover over the age to see the exact local date and time.

### Viewer interface

- Added a start screen for Tempus browsing, record IDs, local files and searchable cached runs. Compare filters the second selection by the first run's map.
- Grouped detailed controls into nine categories and 21 pages. Press **/** to search. **View**, **JumpHUD** and **Mix** give quick access during playback. Existing viewer preferences and presets carry over.
- Placed each runner's color beside their model override. Added confirmation before resetting all preferences or deleting cache files.
- Kept the timeline and sync tools together. Small windows have a compact speed selector. The replay and HUD resize together beside docked panels, and Dual POV readouts rearrange in narrow panes.
- Fixed dropped demos losing their file on the way to player selection. Escape closes Recap and Bookmarks, and dialog input no longer triggers playback shortcuts.
- Added the [viewer guide](docs/viewer-guide.md) and `npm --prefix web run check:ui` for settings navigation, controls and library filters.

## [1.1.0] - 2026-12-09

Introduces **Sync Lab** — JumpLab's opt-in multi-runner strat alignment & route speed verifier — along with responsive container-aware viewport resizing and refreshed showcase documentation.

### Added
- **Sync Lab (`Y` / `Sync Lab` button next to `Sync Here`)**:
  - **Per-Runner Centered Fine-Tune Sliders**: Expandable bottom drawer giving every loaded runner their own offset slider with selectable precision windows (`±2s`, `±5s`, `±15s`, `Full`), anchor baseline ticks, **`Center`** recentering, mouse-wheel scrubbing, `-10 / -1 / +1 / +10` nudgers, and inline exact-tick editing.
  - **3D Click-to-Select Players & Focus Dimming**: Click directly on any runner's 3D body (across Shared Race, POV + Ghost, and Dual POV) or their floating 3D nametag to select and auto-scroll to their lane, with a glowing cyan highlight ring and optional **`Dim Others`** focus mode.
  - **Per-Runner Lock, Solo Sync & Camera Focus**: Lock aligned runners so subsequent `Sync Here` / `Checkpoint Sync` / `Reset Sync` actions leave them untouched; spatially sync a single runner or jump the camera to inspect them up close.
  - **Keyboard Nudging**: Tap `[` / `]` (`±1t`) or `Shift+[` / `Shift+]` (`±10t`) while watching the 3D scene to dial in exact takeoffs and prespeeds.
  - **Strat Start (`T₀`) & Route Split Verifier**: Automatically pins `T₀` (cyan timeline marker) on `Sync Here` / `Checkpoint Sync` (or manually via **`Pin Start (T₀)`**), with **`Replay T₀`** (`Shift+R`), **`Loop Strat`** (`T₀ → Now`), and **`Measure Split`** showing exact per-runner elapsed times and tick/ms deltas vs `REF` (`-0.03s (-2t)` faster / `+0.82s (+55t)` slower).
- **Updated Feature Showcase**: Refreshed `README.md` with 6 widescreen v1.1.0 screenshots spotlighting Sync Lab, 1440p/4K Video Export Studio, Auto Drone v3 & Rocket POV, JumpHUD Studio, Dual POV, and Multi-Runner Shared Race.

### Fixed
- **Container-Aware WebGL Resizing (`ResizeObserver`)**: Added `ResizeObserver` + same-frame backing-buffer sync in `DualPovRenderer` and `GhostBadges3DLayer` so opening/closing Sync Lab (or any docked panel height change) keeps 1:1 undistorted proportions instead of stretching the canvas vertically.

## [1.0.0] - 2026-12-07

First full **1.0.0** release of **JumpLab** — featuring JumpHUD-inspired Speedo & Heighto telemetry, Demoman input keys, full HUD customization with live viewport dragging, pixel-centered crosshairs, and Cow Mangler / projectile orientation fixes.

### Added
- **JumpHUD Studio (Full HUD Customization)**:
  - **Speedo & Heighto (Soldier & Demoman)**: JumpHUD-inspired horizontal speedo (`u/s`) + vertical heighto (`+u` from takeoff) with live peak hold (`PK`), optional `A`/`V` sub-stats, horizontal/vertical bars, switchable primary metric (`H` / `A` / `V`), custom max bar scales, dynamic speed-tier or custom colors, size (`0.60×–1.80×`), and `0–100%` background opacity (including borderless drop-shadow mode).
  - **Input Keys Visualizer**: Reconstructed `WASD`, `DUCK`, `JUMP`, `M1`, and `M2` keycaps for both Soldier and Demoman, plus a live Demoman stickybomb **Charge %** bar and **8-pip active stickies** indicator. Choose between `Standard Cluster`, `Compact`, and `Inline Strip` layouts, toggle M1/M2 or Demoman charge panels, and pick `Auto (JumpHUD)` or custom active key colors.
  - **Direct Viewport Dragging (`Drag HUD`) & 4 Presets**: Toggle `Drag HUD` to grab and move Speedo/Heighto and Input Keys directly on the 3D viewport with live `Offset X` / `Offset Y` updates, or pick from 4 presets (`JumpLab Default`, `JumpHUD Classic`, `Minimal Speedo`, `Stream / Coaching`).
  - **Pixel-Centered Customizable Crosshair**: Choose `Cross`, `Cross + Dot`, `Dot`, `Circle`, or `None` with customizable size, thickness, gap, color, and outline — independently centered to `0.00px` error across `POV + Ghost` and `Dual POV`, with crosshair-anchored Speedo staying centered even while Settings is open.
- **Demoman Sticky Charge & Detonation Capture**: Demo slicer now reads `m_flChargeBeginTime` on `CTFPipebombLauncher`, captures `PLAYERANIMEVENT_ATTACK_SECONDARY`, and pulses `M2` on sticky detonations (with backward-compatible reconstruction in `RunTrack` for already-cached `.syncrun` demos).

### Fixed
- **Sideways / Misaligned Rockets Across Map Switches**:
  - Classified Cow Mangler 5000 (`CTFProjectile_EnergyBall` / `CTFParticleCannon`) as `PROJ_KIND_ROCKET` / `WEAPON_ROCKET_LAUNCHER` and Loose Cannon (`CTFProjectile_Cannonball` / `CTFCannon`) as `PROJ_KIND_PIPE` / `WEAPON_GRENADE_LAUNCHER` in the demo slicer, with automatic upgrade of Soldier `PROJ_KIND_OTHER` entries in already-cached `.syncrun` files.
  - Fixed `ProjectileRenderer` `PROJ_KIND_OTHER` fallback skipping `lookAt()`, fixed zero-velocity direction gaps on spawn/end boundary ticks and single-sample point-blank rockets, flushed reused projectile entity IDs on `UpdateType::Enter`, and reset pooled projectile quaternions when switching tracks or maps.

## [0.9.0] - 2026-12-06

First public release candidate of **JumpLab** — a self-contained local 3D Team Fortress 2 jump demo viewer & cinematic drone studio built with Rust + Three.js (WebGL2) + React.

### Added
- **Source Open-Sky Skybox Occlusion (`MAP_BUNDLE_VERSION` 7)**: Emits `SKY` / `SKY2D` (`tools/toolsskybox*`) world faces into an isolated depth-writing cubemap occluder mesh so stacked rooms on layered maps like `jump_odyssey` stay cleanly hidden behind open skies (both with skybox cubemap enabled and disabled), while keeping `SKY` faces excluded from `BspCollider` for Auto Drone collision and line-of-sight.
- **Docked Safe-Area UI Architecture**: Dedicated non-overlapping side-drawer slots for Settings and Audio Mixer, single-row `44px` Top Bar & Transport Deck at `1280×720` and `1920×1080`, in-flow Auto Drone / Drone v3 Settings / Run Sections / Rocket POV Cues right rail, bounded 40-slot Runner Roster with in-flow Color/Model Picker, stacked non-overlapping toasts, and clamped HUD-aware 3D ghost nametags.
- **Keyboard Shortcuts Guide (`?`)**: Built-in `?` hotkey cheatsheet modal accessible from the keyboard or Top Bar.
- **Export Attribution & Optional Corner Badge**: Added a one-click **Copy YouTube credit** button and an opt-in subtle `JL JumpLab · by Jadro` corner badge across both Studio Render and Quick Live Record.
- **Error Recovery & Polish**: Top-level React Error Boundary, WebGL `webglcontextlost`/`webglcontextrestored` recovery overlay, crisp amber `JL` favicon, and embedded multi-resolution Windows `.exe` icon & version metadata (`jumplab.exe`).
- **Server Hardening & Packaging**: Localhost-only CORS (`localhost` / `127.0.0.1`), strict filename/ID/map path containment checks, properly URL-encoded Tempus proxy queries, real bound port reporting in `/api/health`, graceful `Ctrl+C` shutdown, `build.rs` auto-reembed of `web/dist`, Vite vendor chunk splitting, MIT `LICENSE`, updated `README.md`, and `scripts/release.ps1` portable win64 bundler.
