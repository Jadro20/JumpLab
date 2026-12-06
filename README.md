<div align="center">

# TF2 Jump SyncView

**A fast, self-contained local 3D Team Fortress 2 jump demo viewer & cinematic drone camera studio.**

Built with **Rust** (`axum`, `tf-demo-parser`, `vbsp`, `rust-embed`) and **TypeScript + Three.js (WebGL2) + React + Tailwind CSS**.

![Version](https://img.shields.io/badge/version-0.9.0-f59e0b?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)
![Stack](https://img.shields.io/badge/Rust_+_Three.js-WebGL2-3b82f6?style=flat-square)
![Made by Jadro](https://img.shields.io/badge/made_by-Jadro-5865F2?style=flat-square&logo=discord&logoColor=white)

*Made by **Jadro** (Discord: `Jadro`)*

<br />

![Shared Race with Auto Drone v3 on jump_odyssey](docs/screenshots/shared-race-drone.png)

*Shared Race with **Auto Drone v3**, 3 concurrent runners (`bunny.`, `Jadro`, `garf`), live movement trails, Shot Cadence HUD, and Source open-sky skybox occlusion on `jump_odyssey`.*

</div>

---

## Feature Showcase

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/dual-pov.png" alt="Side-by-Side Dual POV Comparison" />
      <br />
      <strong>Side-by-Side &amp; Stacked Dual POV</strong> — Compare two runs in lockstep on one shared WebGL map with detailed TF2 viewmodels, live speed/time deltas, opponent ghosts, and Shot Cadence HUD.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/rocket-pov.png" alt="Auto Drone v3 Rocket POV with Dense Smoke Plume" />
      <br />
      <strong>Auto Drone v3 &amp; Rocket POV</strong> — Predictive spline director with automatic sync-rocket shoulder cameras, dense smoke plumes, fire-and-smoke explosions, and clickable sync cues.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/player-customization.png" alt="Live Player, Weapon Skin, and Unusual Customization" />
      <br />
      <strong>Live Model, Skin &amp; Unusual Customization</strong> — Docked side panel lets you preview Australium/camo weapon finishes, Killstreak sheens, Weapon &amp; Player Unusuals, and X-Ray chams live in 3D.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/export-studio.png" alt="1440p and 4K Render Studio Export Modal" />
      <br />
      <strong>1440p / 4K Render Studio &amp; TF2 Audio</strong> — Export zero-frame-drop BT.709 VP9/AV1 videos with 48 kHz Opus TF2 rocket audio, optional corner badge, and one-click YouTube credit copy.
    </td>
  </tr>
</table>

---

## Key Features

- **1 WebGL Context, 1 Map in GPU Memory:** Side-by-side and stacked Dual POV render both cameras from one shared 3D world using scissor viewports.
- **Pre-Sliced `.syncrun` Tracks:** Parses huge Tempus STV demos once on the local Rust backend (early-exiting right after `end_tick + 200`) and caches compact binary tracks for `<1 ms` scrubbing.
- **Zero-Drift 66.67 Hz Master Clock:** Lockstep playback with ±1 tick stepping, reverse playback, `0.05×`–`4×` speed presets, A–B jump looping, and manual Run B tick offset (`±1` / `±10` ticks).
- **Multi-Runner Shared Race & Auto Drone (`v1` / `v2` / `v3`):** Race up to 40 runners simultaneously with predictive spline camera planning, **Rocket POV** sync cues, and per-section follow distance overrides.
- **Source Lightmapped Maps & Open-Sky Occlusion:** Compiles `.bsp` brushes, displacements, and `LUMP_LIGHTING` / `LUMP_LIGHTING_HDR` lightmaps, pulls textures from embedded BSP pakfiles, local Steam TF2 VPKs, or FastDL `.bsp.bz2` mirrors, and depth-occludes `SKY`/`SKY2D` brushes so stacked rooms on layered maps like `jump_odyssey` never bleed through open skies.
- **Authentic TF2 Audio Mixer:** Spatialized launch & blast soundtracks decoded straight from local TF2 WAVs (or synthesized fallback) with presets (`Game playback`, `Jump timing`, `Solo runner`), distance falloff, stereo width, and tail trimming.
- **Docked Safe-Area UI & Single-Binary Portable Release:** Non-overlapping side drawers for Settings and Audio Mixer, collapsible 40-slot Runner Roster, built-in `?` hotkey guide, and a standalone executable (`syncview-server.exe`) that embeds the entire web UI.

---

## Getting Started

### Running a Portable Release
Download and unzip the latest release (`tf2-jump-syncview-v0.9.0-win64.zip`) and launch `syncview-server.exe`. It starts a local server on `http://localhost:47200` and opens your browser automatically.

- **Automatic Steam TF2 Detection:** Scans Steam's `libraryfolders.vdf` to locate `Team Fortress 2/tf` for VPK textures, detailed weapons/models, and TF2 WAV sounds. For a custom install directory, open **Settings → Steam TF2 & FastDL Mirrors** and save your `tf/` path.
- **Works Without TF2 Installed:** Maps download automatically from configured **FastDL `.bsp.bz2` mirrors** (or drag-and-drop `.bsp` files), audio falls back to **synthesized effects**, and models fall back to **lightweight geometry**.
- **Windows SmartScreen:** Because portable builds are unsigned, Windows Defender SmartScreen may prompt on first run — click **More info → Run anyway**.
- **CLI Flags:** Pass `--port <PORT>` to bind a specific port (defaults to `47200`, auto-trying `47201`–`47220` if busy) or `--no-open` to skip auto-opening the browser. Press `Ctrl+C` in the terminal to stop cleanly.

### Building From Source

**Development (hot reload):**
```bash
# Terminal 1: Local Rust backend on http://localhost:47200
cargo run -p syncview-server

# Terminal 2: Vite frontend on http://localhost:5173 (proxies /api -> :47200)
npm --prefix web install
npm --prefix web run dev
```
Or on Windows PowerShell: `.\scripts\dev.ps1`

**Single-Binary Release Build:**
```powershell
# Builds web UI, runs drone/audio/Rust tests, compiles release exe, and zips dist/tf2-jump-syncview-v0.9.0-win64.zip
powershell -ExecutionPolicy Bypass -File .\scripts\release.ps1
```
Or manually on any platform:
```bash
npm --prefix web run build
cargo build --release -p syncview-server
```

---

## Customization, FX & Audio

### POV Weapons, Skins & Rocket FX
Open **Settings** (dock left or right so you can watch the 3D scene update live):
- **Detailed TF2 POV Weapons:** Uses stock Soldier rocket launcher, Original, and Demoman grenade/sticky launcher meshes, hands, and firing poses from local TF2 files (with lightweight geometric fallback).
- **Weapon Finishes, Sheens & Unusuals:** Apply **Australium**, **Jungle**, **Desert**, **Brushed brass**, **Arctic camo**, or **Tiger stripe** finishes, any of the 7 **Killstreak sheens** (including **Team Shine**), and **Hot / Cool / Isotope** weapon unusuals — all synced to the replay clock even when paused or scrubbed. *(Select Standard TF2 player rendering to inspect skins without a runner cham tint.)*
- **Independent Trails & Tracers:** Toggle player movement ribbons (**Trails**) independently from aim lines, projectile arcs, and impact marks (**Tracers**) between `10s`, `Full`, and `Off`.
- **Rocket Smoke & Explosion Styles:**

| Setting | Default | Classic option |
| --- | --- | --- |
| Rocket smoke style | **Dense plume** — larger, more opaque puffs turning smoke-colored close to the nozzle in Rocket POV. | **Classic smoke** — original lightweight particles. |
| Rocket explosion style | **Fire and smoke burst** — flash, sparks, and expanding cloud synced to replay age when scrubbing. | **Classic sphere** — original expanding impact sphere. |

*(Enable **Rocket POV** in the Drone dock to toggle between **Original** close-shoulder framing and **Wide** exhaust-focused framing.)*

### Replay Audio Mixer
Open **Mix** in the top bar (or press **M** to mute). Local TF2 WAVs are read directly from your TF2 install with automatic synthesized fallback for missing samples, and every setting carries over into Live Record and Studio Render exports.

| Preset | Launch / blast | Other runners | Sample tails | Distance falloff | Stereo width |
| --- | ---: | ---: | ---: | ---: | ---: |
| **Game playback** *(default)* | 100% / 100% | 45% | 100% | 100% | 85% |
| **Jump timing** | 100% / 65% | 20% | 0% | 35% | 60% |
| **Solo runner** | 100% / 85% | 0% | 60% | 65% | 85% |

- Supports rockets, pipes, and sticky detonations (matching **Recorded weapon** for Stock vs. Original, or manual override).
- **Sample tails** trims rapid-fire ring-out (`0.40s` launch / `0.65s` blast at `0%`) so fast syncs and pogos are easy to count.

---

## Automatic Drone Camera (`v1` / `v2` / `v3`)

In **Shared Race**, click the drone icon on any runner to follow them automatically. Choose between **v1**, **v2**, and **v3 (Director)** in the Drone dock, pick **Cinematic / Tight / Wide**, enable **Rocket POV** sync cues, or expand **Drone settings** to tune preset sliders, preview the planned cyan camera path in Free-Cam, and add per-section follow-distance overrides (**Run sections**).

| V3 preset | Torso distance sweet spot (1×) | Preferred wall clearance | Preferred angle from behind |
| --- | ---: | ---: | ---: |
| **Cinematic** | 180–320 units | 120 units | 22° |
| **Tight** | 120–205 units | 80 units | 0° |
| **Wide** | 280–490 units | 160 units | 45° |

<details>
<summary><strong>Technical details &amp; replay audit benchmarks (V3 Director &amp; V2 Spline Planner)</strong></summary>

#### How V3 Director Plans a Flight
- Surveys the runner's recorded route through the compiled BSP, adapting preferred wall clearance to local corridor width (e.g., `120u` in open rooms down to `32u` inside a `64u` duct) while enforcing a `24u` hard camera sphere along connecting flights and curves.
- Recovers moving brush doors and `func_brush` (*Never Solid*) / `func_illusionary` entity flags from the local BSP so open doors and non-solid platforms (e.g. `jump_orbital`, `jump_umon_rc2`) don't trap the camera or force unnecessary cuts.
- Splits flights only on real replay discontinuities (teleports, life-state changes, and recording gaps).

#### V3 Cinematic 1× Audit (16:9, zero camera-generated cuts, zero `<24u` wall clips)

| Replay | Sampled views | Views within 48u of geometry | Blocked torso sightlines |
| --- | ---: | ---: | ---: |
| `umonmaxxing · jump_umon_rc2 · 8331521` | 12,353 | 79 | 1 |
| `vice · jump_apex_b1 · 8719789` | 17,257 | 87 | 5 |
| `Zagrfige · jump_orbital_rc1_zip · 8631285` | 4,345 | 333 | 19 |
| `jump_nepal_rc4 · 8030955` | 2,825 | 9 | 0 |
| `jump_beefoween_b1 · 8836476` | 4,005 | 26 | 0 |

#### V2 Spline Planner Audit (16:9, `check:drone`)

| Map and record | Views | Body clipped (old → new) | Torso occluded (old → new) | Near wall (old → new) | Turn rate °/s (old → new) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `jump_nepal_rc4 · 8030955` | 2,489 | 0 → 0 | 6 → 0 | 0 → 0 | 254 → 183 |
| `jump_cow · 8825212` | 3,305 | 7 → 0 | 1 → 0 | 0 → 0 | 241 → 186 |
| `jump_canyon_b1 · 6738717` | 4,193 | 0 → 0 | 0 → 0 | 6 → 0 | 152 → 116 |
| `jump_shimano_a3 · 7061052` | 14,253 | 139 → 0 | 13 → 1 | 0 → 0 | 158 → 157 |

Re-run synthetic & cached replay regression checks anytime:
```powershell
npm --prefix web run check:drone
npm --prefix web run check:audio
```

</details>

---

## Keyboard Shortcuts

Press **`?`** anywhere in the viewer (or click **`?`** in the top bar) to open the full interactive cheatsheet.

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| **`?`** | Open Keyboard Shortcuts guide | **`C`** | Cycle camera (`POV + Ghost` → `Drone` → `Chase` → `Free-Cam`) |
| **`Space`** | Play / Pause *(fly up in Free-Cam)* | **`1`–`9`** | Switch followed runner slot / enter POV |
| **`,`** / **`.`** | Step −1 / +1 tick | **`S`** | Sync runners to reference tick |
| **`←`** / **`→`** | Seek −0.5s / +0.5s *(hold `Shift` for ±2s)* | **`K`** | Drop camera keyframe *(Shared Race Free-Cam)* |
| **`R`** | Return to Run Start (`t = 0`) | **`M`** | Mute / Unmute replay audio |
| **`I`** / **`O`** | Set A–B Loop In / Out points | **`X`** / **`N`** / **`H`** / **`B`** | Toggle X-Ray / Nametags / HUD / Bookmarks |

---

## License & Crediting TF2 Jump SyncView

TF2 Jump SyncView is made by **Jadro** (Discord: `Jadro`) and released under the **[MIT License](LICENSE)** — free for personal and commercial use.

If you use TF2 Jump SyncView (especially **Auto Drone** or **Dual POV** renders) in YouTube videos, streams, or jump movies, crediting the app in your description or end credits is warmly appreciated! You can copy a credit line directly from the **Export** modal (**Copy YouTube credit**), or paste:

```text
Rendered with TF2 Jump SyncView by Jadro — https://github.com/Jadro20/tf2-jump-syncview-local
```

> **Disclaimer:** TF2 Jump SyncView is a fan-made community tool and is not affiliated with or endorsed by Valve Corporation. *Team Fortress 2* and all related game assets, maps, models, textures, and sounds are the property of Valve Corporation.
