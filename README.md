<div align="center">

<img src="web/public/favicon.svg" width="56" height="56" alt="JumpLab" />

# JumpLab

**A fast, self-contained local 3D Team Fortress 2 jump demo viewer & cinematic drone camera studio.**

![v1.4.0](https://img.shields.io/badge/v1.4.0-f59e0b?style=flat-square)
![License: MIT](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)
![Windows x64](https://img.shields.io/badge/Windows-x64-3b82f6?style=flat-square)
![Made by Jadro](https://img.shields.io/badge/made_by-Jadro-5865F2?style=flat-square&logo=discord&logoColor=white)

<br />

[![Download JumpLab v1.4.0 for Windows](docs/assets/download-windows.svg)](https://github.com/Jadro20/JumpLab/releases/latest)

<br />

![JumpLab Auto Drone v4 Race Coverage](docs/screenshots/hero-drone-v4.png)

*Multi-runner Shared Race with **Auto Drone v4**, live JumpHUD Speedo &amp; Heighto, Input Keys, Race Highlights, and Source open-sky skybox occlusion.*

</div>

---

## Quick Start (Windows — 30 Seconds)

> [!IMPORTANT]
> **Do not click the green `<> Code → Download ZIP` button** — that only downloads raw source code. Download the ready-to-run app from **[Releases (Latest)](https://github.com/Jadro20/JumpLab/releases/latest)** instead.

1. **Download** **`jumplab-v1.4.0-win64.zip`** under **Assets** on **[Releases (Latest)](https://github.com/Jadro20/JumpLab/releases/latest)**.
2. **Extract** the ZIP to any folder *(right-click → **Extract All...** — don't launch `.exe` from inside the ZIP preview)*.
3. **Double-click `jumplab.exe`** *(if Windows SmartScreen prompts, click **More info → Run anyway**)* — JumpLab opens automatically in your browser at `http://localhost:47200`. Keep the small black terminal window running in the background while using the viewer, and close it when finished.

Pick **Browse Tempus**, **Record ID**, or **Local file** (or drag-and-drop a `.dem` onto the window) to load your first run. Press **`Space`** to play, **`/`** to search settings, and **`?`** for shortcuts. See the full **[Viewer Guide](docs/viewer-guide.md)** and **[Auto Drone v4 Guide](docs/drone-v4.md)** for walkthroughs.

<details>
<summary><strong>Quick FAQ</strong> — Do I need TF2 installed? Custom Steam drive? Browser didn't open?</summary>

- **Do I need Team Fortress 2 installed?** **No.** If TF2 is installed via Steam, JumpLab auto-detects your `tf/` folder for authentic TF2 textures, weapon models, and rocket/sticky WAV sounds. Without TF2, it still works out of the box using FastDL maps, lightweight models, and synthesized audio.
- **TF2 is on another drive and wasn't detected?** Open **Settings → System → Game files**, paste your `...\Team Fortress 2\tf` path, and click **Save Server Config**.
- **Nothing opened in my browser?** Look at the black JumpLab window for the local URL (usually `http://localhost:47200`) and open it in Chrome, Edge, or Firefox.
- **Want smoother preview FPS on a lighter GPU?** Open **View → Performance** and switch to **Balanced** or **Low**. You can restore your last custom graphics mix anytime.

</details>

---

## Feature Showcase

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/drone-studio-pins.png" alt="Drone Studio with Guided Drone Pins, Customizable 3D Path Ribbon, and Live Race Standings Tower" />
      <br />
      <strong>Drone Studio, Guided Pins (<code>P</code>) &amp; Live Standings Tower</strong> — Press <code>P</code> while watching Drone to spawn Free Cam at the drone's exact pose, fly to any angle, and press <code>P</code> again to drop a pin &amp; auto-preview. Customize thick <strong>3D drone path ribbons</strong> (width, opacity, Solid / Speed / Height gradients, X-Ray, 3D pin beacons), set per-section <strong>Preferred Angles</strong>, and toggle the F1-style <strong>Live Race Standings Tower</strong>.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/pov-weapon-chams.png" alt="TF2-Accurate POV Viewmodels with Player Chams on Hands and Independent Weapon and Rocket Chams" />
      <br />
      <strong>TF2-Accurate POV Weapons, Loadouts &amp; Weapon/Rocket Chams</strong> — Authentic <code>c_soldier_arms</code> / <code>c_demo_arms</code> + bonemerged jump loadouts (<strong>Shotguns</strong>, <strong>Cow Mangler 5000</strong>, <strong>Rocket/Sticky Jumper</strong>, <strong>Beggar's</strong>, <strong>Iron Bomber</strong>, <strong>Loose Cannon</strong> &amp; VPK sounds), Viewmodel FOV (<code>54°–100°</code>), Minmode, Original high-FOV left-hand fix, <strong>Player Chams on POV hands</strong>, and independent <strong>Weapon &amp; Rocket Chams</strong> presets and sliders.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/export-studio.png" alt="1440p and 4K MP4 and WebM Export Studio with Burn-In HUD, Motion Blur, and 4K PNG Thumbnails" />
      <br />
      <strong>1440p / 4K MP4 &amp; WebM Export Studio + Burn-In HUD</strong> — Render zero-frame-drop BT.709 <strong>MP4 (H.264 + AAC)</strong> or <strong>VP9/AV1 WebM</strong> up to 4K 120fps with HLAE-style <strong>Shutter-Angle Motion Blur</strong> (<code>4×–16×</code>), selectable <strong>Burn-In Overlays</strong> (JumpHUD, Dual POV, 3D Nametags, Standings Tower), persisted settings, and one-click <strong>4K PNG Thumbnails</strong>.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/movie-sequencer.png" alt="Multi-Shot Jump Movie Sequencer and Auto-Build Highlight Reel" />
      <br />
      <strong>Multi-Shot Movie Sequencer &amp; Auto-Build Highlight Reel</strong> — Chain ordered camera cuts, playback speeds, and per-shot overrides on one visual timeline, click <strong>Auto-Build Highlight Reel</strong> to generate a multi-shot edit from detected race highlights, preview seamlessly, and export one stitched movie or batch clips.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/chams-studio.png" alt="Chams Studio 20 Stylized WebGL2 Player Shaders and Through-Walls X-Ray" />
      <br />
      <strong>Chams Studio (20 Live GLSL Shaders &amp; X-Ray)</strong> — Customize TF2 models, hats, POV hands, weapons, rockets, and silhouettes with 20 real-time shaders (<strong>Galaxy</strong>, <strong>Iridescent</strong>, <strong>Energy</strong>, <strong>Neon</strong>, <strong>Circuit</strong>, <strong>Water Flow</strong>, <strong>Plasma</strong>, <strong>Pearl</strong>, <strong>Latex</strong>, <strong>Toxic</strong>, <strong>Glitch</strong>, <strong>Scanline</strong>, and more), universal <strong>Through-Walls X-Ray</strong> (<code>X</code>), and per-runner overrides.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/tempus-recent-wrs.png" alt="Tempus Browser Live Recent WRs Feed and One-Click Top 5, 10, 20 Staging" />
      <br />
      <strong>Tempus Browser: Recent WRs Feed &amp; Top 5 / 10 / 20 Staging</strong> — Watch live Soldier &amp; Demo map, course, and bonus WRs from Tempus with one-click <strong>Open</strong> / <strong>Stage</strong>, grab the <strong>Top 5 / Top 10 / Top 20</strong> runs with demos in one click, paste Record IDs, or drop local <code>.dem</code> / <code>.bsp</code> files.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/sync-lab.png" alt="Sync Lab Multi-Runner Alignment and Route Split Verifier" />
      <br />
      <strong>Sync Lab &amp; Route Split Verifier</strong> — Align multi-runner starts down to the tick with centered offset sliders (<code>±2s</code> / <code>±5s</code> / <code>±15s</code> / <code>Full</code>), click any player in 3D or their nametag to focus them, nudge with <code>[</code> / <code>]</code>, lock aligned runners, pin a Strat Start (<code>T₀</code>), and click <strong>Measure Split</strong> to verify exact route deltas.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/highlights.png" alt="Automatic Race Highlights and Timeline Markers" />
      <br />
      <strong>Automatic Race Highlights &amp; Timeline Markers</strong> — Automatically indexes overtakes, close battles, sync jumps, speed peaks, and photo finishes. Filter colored timeline diamonds or the Highlights panel, tune lead-in (<code>0–5s</code>), and one-click loop any moment straight into Export or the Movie Sequencer.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/jumphud-studio.png" alt="JumpHUD Studio Speedo, Heighto, Soldier and Demoman Keys" />
      <br />
      <strong>JumpHUD Studio (Speedo, Heighto, Soldier &amp; Demoman Keys)</strong> — JumpHUD-inspired horizontal speedo &amp; vertical heighto with peak hold (<code>PK</code>), Soldier &amp; Demoman input keys (including sticky charge &amp; 8-pip active stickies), pixel-centered crosshairs, 4 presets, and direct viewport <strong>Drag HUD</strong>.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/dual-pov.png" alt="Side-by-Side and Stacked Dual POV Comparison" />
      <br />
      <strong>Side-by-Side &amp; Stacked Dual POV</strong> — Compare two runs in lockstep on one shared WebGL map with TF2-accurate POV viewmodels, weapon/hand chams, live speed &amp; time deltas, opponent ghosts, centered crosshairs, and Shot Cadence HUD.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/rocket-pov.png" alt="Auto Drone v3 and v4 with Rocket POV" />
      <br />
      <strong>Auto Drone v3/v4 &amp; Rocket POV</strong> — Predictive BSP-aware spline camera director (<strong>v3 Director</strong> &amp; <strong>v4 Race</strong>) with automatic sync-rocket shoulder cameras (<strong>Original</strong> &amp; <strong>Wide</strong>), dense smoke plumes, fire-and-smoke bursts, and clickable sync cues.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/workspace-settings.png" alt="Searchable 9-Category Settings, Performance Profiles, and Automatic Updates" />
      <br />
      <strong>Searchable Settings, Performance Profiles &amp; Auto-Updates</strong> — Press <code>/</code> to search across 9 categories and 21 pages, switch between <strong>Low / Balanced / High / Ultra</strong> graphics profiles, and receive automatic in-app GitHub Release update notifications with one-click ZIP downloads.
    </td>
  </tr>
</table>

---

## Core Capabilities

- **1 WebGL Context, 1 Map in GPU Memory:** Built with **Rust** (`axum`, `tf-demo-parser`, `vbsp`, `rust-embed`) and **TypeScript + Three.js (WebGL2) + React + Tailwind CSS**. Side-by-side and stacked Dual POV render both cameras from one shared 3D world using scissor viewports.
- **Pre-Sliced `.syncrun` Tracks & Zero-Drift 66.67 Hz Clock:** Parses Tempus STV `.dem` files once on the local Rust backend and caches compact binary tracks for `<1 ms` scrubbing, ±1 tick stepping, reverse playback, `0.05×–4×` speeds, A–B looping, and up to **100 runner slots**.
- **Source Lightmapped Maps & Open-Sky Occlusion:** Compiles `.bsp` brushes, displacements, and `LUMP_LIGHTING` / `LUMP_LIGHTING_HDR` lightmaps from embedded BSP pakfiles, local Steam TF2 VPKs, or FastDL `.bsp.bz2` mirrors, depth-occluding `SKY`/`SKY2D` brushes so stacked rooms on layered maps like `jump_odyssey` never bleed through.
- **Export Studio, Burn-In HUD & Auto-Updates:** Export zero-frame-drop **MP4 (H.264 + AAC)** or **WebM (VP9/AV1)** up to 4K 120fps with HLAE-style **Shutter-Angle Motion Blur**, optional **Burn-In HUD** overlays, **4K PNG Thumbnails**, and **Multi-Shot Movie Sequencing**. Non-blocking startup checks notify you inside the app whenever a new GitHub Release drops.
- **Recording Readiness & Performance Profiles:** Both **Studio Render** and **Quick Live Record** wait for scene assets, the requested drone flight, and enabled audio (with progress and cancellation). **View → Performance** switches between **Low**, **Balanced**, **High** *(default)*, and **Ultra** with preview resolution scaling (`50%–150%`) and **Restore custom mix**.

---

## Customization, FX & Audio

### Weapons, Skins, Trails & Rocket FX
Open **Settings** (dock left or right for live preview) or use **View** in the top bar for quick toggles:
- **TF2-Accurate POV & 3rd-Person Weapons, Animations & Chams:** Authentic `c_soldier_arms` / `c_demo_arms` bonemerged with full jump loadouts (**Rocket Launcher**, **Original** with high-FOV floating left-hand fix, **Rocket Jumper**, **Cow Mangler 5000**, **Beggar's Bazooka**, **Direct Hit**, **Black Box**, **Liberty Launcher**, **Air Strike**, **Stock Shotgun**, **Reserve Shooter**, **Panic Attack**, **Stickybomb Launcher**, **Sticky Jumper**, **Scottish Resistance**, **Quickiebomb**, **Grenade Launcher**, **Iron Bomber**, **Loose Cannon**, **Loch-n-Load**, and **Market Gardener**) plus draw/idle/fire/reload animations, **Viewmodel FOV (`54°–100°`)**, and **Minimal viewmodels**. Apply TF2 finishes, Killstreak sheens, and weapon unusuals — or customize **Player Chams** (including POV hands), **Weapon Chams**, and **Rocket & Projectile Chams** independently with their own presets, animation speed, pattern scale, tint, rim glow, and opacity.
- **Independent Trails & Tracers:** Toggle player movement ribbons (**Trails**) independently from aim lines, projectile arcs, and impact marks (**Tracers**) between `10s`, `Full`, and `Off`.
- **Rocket Smoke & Explosion Styles:**

| Setting | Default | Classic option |
| --- | --- | --- |
| Rocket smoke style | **Dense plume** — larger, richer puffs turning smoke-colored close to the nozzle in Rocket POV. | **Classic smoke** — original lightweight particles. |
| Rocket explosion style | **Fire and smoke burst** — flash, sparks, and expanding cloud synced to replay age when scrubbing. | **Classic sphere** — original expanding impact sphere. |

*(Enable **Rocket POV** in the Drone dock to toggle between **Original** close-shoulder framing and **Wide** exhaust-focused framing.)*

### Replay Audio Mixer
Master volume defaults to **5%**. Open **Mix** in the top bar (or press **`M`** to mute). Local TF2 WAVs are decoded directly from your TF2 install with automatic synthesized fallback for missing samples, and every mix setting carries over into Live Record and Studio Render exports.

| Preset | Launch / blast | Other runners | Sample tails | Distance falloff | Stereo width |
| --- | ---: | ---: | ---: | ---: | ---: |
| **Game playback** *(default)* | 100% / 100% | 45% | 100% | 100% | 85% |
| **Jump timing** | 100% / 65% | 20% | 0% | 35% | 60% |
| **Solo runner** | 100% / 85% | 0% | 60% | 65% | 85% |

- Supports rockets, pipes, and sticky detonations (matching **Recorded weapon** for Stock vs. Original, or manual override).
- **Sample tails** trims rapid-fire ring-out (`0.40s` launch / `0.65s` blast at `0%`) so fast syncs and pogos stay crisp and countable.

---

## Drone Studio & Automatic Drone Camera (`v3` Director & `v4` Race)

In **Shared Race**, switch to **Drone** (or open **Drone Studio** in the top-right bar) to direct or customize automated camera flights:

- **Guided Drone Pins (`P` hotkey):** Press **`P`** while watching Drone to pause, reveal the thick 3D path, and spawn Free Cam at the drone's exact pose. Fly to any vantage point and press **`P`** again to drop a pin, switch straight back to Drone, rewind 2.5s, and auto-preview — with **Guide / Strict** strength, adjustable lead-in windows, fast asymmetric exit release, and ~50 ms cached re-solves.
- **Section Angle Overrides & Customizable 3D Path:** Tag any time range with a **Preferred Angle** (`High / Above`, `Level`, `Side Left/Right`, `Front`, `Behind`), and style the 3D planned drone trajectory ribbon (width `2–18u`, opacity, **Solid / Speed / Height** color modes, X-Ray through walls, direction chevrons, and 3D pin beacons).
- **Keyframes, Speed-Ramping & Bake Drone:** Edit 3D spline keyframes (roll, Look-At runner tracking, FOV, easing), shape variable **Speed-Ramping** curves synced with audio and offline export, or click **Bake Auto Drone → Keyframes** to convert any V3/V4 segment into editable keyframes.
- **`v3` (Director — default):** Single-runner predictive spline planner with **Cinematic / Tight / Wide** framing, **Rocket POV** sync cues, custom shot tuning, Guided Pins, and per-section angle/distance overrides.
- **`v4` (Race):** Multi-runner race director with **First place** (automatic overtake confirmation, **Minimum shot** hold, seamless moving-teleport matching, and optional **Frame two close runners**) and **Follow player**, **Steady / Glide / Responsive** motion profiles, Guided Pins, adaptive exponential wall clearance, and Sync Lab offset awareness. See the **[Auto Drone v4 Guide & Replay Checks](docs/drone-v4.md)**.

| V3 preset | Torso distance sweet spot (1×) | Preferred wall clearance | Preferred angle from behind |
| --- | ---: | ---: | ---: |
| **Cinematic** | 180–320 units | 120 units | 22° |
| **Tight** | 120–205 units | 80 units | 0° |
| **Wide** | 280–490 units | 160 units | 45° |

<details>
<summary><strong>Technical details &amp; V3 Director replay audit benchmarks</strong></summary>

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

Re-run synthetic & cached replay regression checks anytime:
```powershell
npm.cmd --prefix web run check:drone
npm.cmd --prefix web run check:audio
```

</details>

---

## Keyboard Shortcuts

Press **`?`** outside a text field (or click **`?`** in the top bar) to open the in-app shortcut guide.

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| **`Space`** | Play / Pause *(fly up in Free-Cam)* | **`C`** | Cycle camera (`POV + Ghost` → `Drone` → `Chase` → `Free-Cam`) |
| **`,`** / **`.`** | Step −1 / +1 tick | **`1`–`9`** | Switch followed runner slot / POV |
| **`←`** / **`→`** | Seek −0.5s / +0.5s *(`Shift`: ±2.0s)* | **`S`** | Sync unlocked runners to current 3D position |
| **`R`** / **`Shift+R`** | Run start (`t = 0`) / Replay Strat Start (`T₀`) | **`Y`** | Toggle **Sync Lab** |
| **`I`** / **`O`** | Set A–B Loop In / Out points | **`[`** / **`]`** | Nudge selected Sync Lab runner −1 / +1 tick *(`Shift`: ±10t)* |
| **`/`** | Search settings (`↑` / `↓`, `Enter`) | **`P`** | Fly & Place **Drone Pin** / Drop & Auto-Preview in Drone |
| **`K`** | Add Free-Cam spline keyframe | **`M`** | Mute / Unmute replay audio |
| **`?`** / **`Esc`** | Shortcuts guide / Clear search or close panel | **`N`** / **`B`** | Toggle 3D Nametags / Bookmarks |
| **`H`** / **`X`** | Toggle Clean HUD / X-Ray | | |

---

<details>
<summary><strong>Advanced: Launch Flags &amp; Building From Source (For Developers)</strong></summary>

#### CLI Flags
- `--port <PORT>` — bind a specific local port (defaults to `47200`, automatically falling back to `47201`–`47220` if busy).
- `--no-open` — start the local server without automatically opening a browser tab.

#### Development (Hot Reload)
```bash
# Terminal 1: Local Rust backend on http://localhost:47200
cargo run -p syncview-server

# Terminal 2: Vite frontend on http://localhost:5173 (proxies /api -> :47200)
npm --prefix web install
npm --prefix web run dev
```
Or on Windows PowerShell: `.\scripts\dev.ps1`

#### Single-Binary Windows Release Build
Works on both Windows PowerShell 5.1 and PowerShell 7+:
```powershell
# Runs UI, release, drone, audio, and Rust checks, then packages the Windows x64 ZIP + SHA-256.
powershell -ExecutionPolicy Bypass -File .\scripts\release.ps1
```
The release script builds in `target/win64-package` so a running local viewer stays undisturbed, and outputs `dist/jumplab-v1.4.0-win64.zip` alongside its `.sha256` checksum. Move both files before repackaging the same version.

To build just the executable on any platform:
```bash
npm --prefix web run build
cargo build --release -p syncview-server
```

</details>

---

## License & Crediting JumpLab

JumpLab is made by **Jadro** (Discord: `Jadro`) and released under the **[MIT License](LICENSE)** — free for personal and commercial use.

If you use JumpLab (especially **Auto Drone** or **Dual POV** renders) in YouTube videos, streams, or jump movies, crediting the app in your description or end credits is warmly appreciated. Copy a credit line directly from **Export → Copy YouTube credit**, or paste:

```text
Rendered with JumpLab by Jadro — https://github.com/Jadro20/JumpLab
```

> **Disclaimer:** JumpLab is a fan-made community tool and is not affiliated with or endorsed by Valve Corporation. *Team Fortress 2* and all related game assets, maps, models, textures, and sounds are the property of Valve Corporation.
