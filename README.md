<div align="center">

# JumpLab

**A fast, self-contained local 3D Team Fortress 2 jump demo viewer & cinematic drone camera studio.**

Built with **Rust** (`axum`, `tf-demo-parser`, `vbsp`, `rust-embed`) and **TypeScript + Three.js (WebGL2) + React + Tailwind CSS**.

![Version](https://img.shields.io/badge/version-1.2.0-f59e0b?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)
![Stack](https://img.shields.io/badge/Rust_+_Three.js-WebGL2-3b82f6?style=flat-square)
![Made by Jadro](https://img.shields.io/badge/made_by-Jadro-5865F2?style=flat-square&logo=discord&logoColor=white)

*Made by **Jadro** (Discord: `Jadro`)*

<br />

[![Download JumpLab for Windows](https://img.shields.io/badge/⬇_Download_JumpLab_v1.2.0_(Windows_x64)-f59e0b?style=for-the-badge)](https://github.com/Jadro20/jumplab/releases/latest)

<br />

![Shared Race with Auto Drone v3 on jump_odyssey](docs/screenshots/shared-race-drone.png)

*Shared Race with **Auto Drone v3**, 3 concurrent runners (`bunny.`, `Jadro`, `garf`), JumpHUD Speedo & Heighto, Input Keys, Shot Cadence HUD, and Source open-sky skybox occlusion on `jump_odyssey`.*

</div>

---

## How to Download & Launch (Windows — No Coding Needed!)

> [!IMPORTANT]
> **Do not click the green `<> Code → Download ZIP` button** — that only downloads the raw source code. Download the ready-to-run app from the **[Releases page](https://github.com/Jadro20/jumplab/releases/latest)** instead.

1. **Download the app**
   - Go to **[Releases (Latest)](https://github.com/Jadro20/jumplab/releases/latest)** and under **Assets** click **`jumplab-v1.2.0-win64.zip`**.
2. **Unzip the folder**
   - Right-click `jumplab-v1.2.0-win64.zip` → **Extract All...** and pick any folder (for example, your Desktop or Documents).
   - *(Don't double-click the `.exe` from inside the zip preview window — extract it first!)*
3. **Launch `jumplab.exe`**
   - Open the extracted folder and double-click **`jumplab.exe`**.
   - **If Windows shows *"Windows protected your PC"* (SmartScreen):** click **More info** → **Run anyway**. *(This warning appears on all free unsigned indie apps — the full source code is open right here in this repository.)*
   - JumpLab will automatically open in your web browser (`http://localhost:47200`).
   - **Keep the small black terminal window open in the background** while using JumpLab (that's the local engine powering the viewer). When you're finished, simply close that window!
4. **Watch your first jump run**
   - Click **Load Runs** to browse Tempus or open a local `.dem` file. Press **Space** to play and **?** for shortcuts.

### Using the redesigned viewer

JumpLab v1.2.0 includes a [viewer guide with screenshots, graphics profiles and highlight controls](docs/viewer-guide.md). Some showcase images below use an earlier layout.

- **Open a replay** from Tempus, a record ID or a local file. To compare cached runs, select **Compare** and pick two runners on the same map.
- **Tempus Browser** shows how long ago each run happened beside the finish time. Hover over the age for the exact date and time in your time zone.
- **View** gives quick access to layout, ghosts, trails, tracers, HUD visibility and world overlays. **JumpHUD** and **Mix** open their editors directly.
- Press **/** to search by task, such as `wall buffer`, `rocket smoke` or `crosshair`. Choose a result with the arrow keys and press **Enter**.
- **Settings** groups detailed controls under Camera, Players, Weapons, Projectiles, Trails, World, JumpHUD, Audio and System. Changes use the existing saved preferences.

### Quick FAQ
- **Do I need Team Fortress 2 installed?** **No!** If TF2 is installed via Steam, JumpLab automatically finds your `tf/` folder for authentic TF2 textures, weapon models, and rocket sounds. If you don't have TF2 installed, JumpLab still works out of the box using FastDL maps, lightweight models, and synthesized rocket sounds.
- **TF2 is installed on another drive and wasn't detected?** Open **Settings → System → Game files**, paste your `...\Team Fortress 2\tf` path, and click **Save Server Config**.
- **Nothing opened in my browser?** Look at the black JumpLab window for the link (usually `http://localhost:47200`) and open it in Chrome, Edge, or Firefox.

---

## Feature Showcase

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/sync-lab.png" alt="Sync Lab Multi-Runner Alignment and Route Split Verifier" />
      <br />
      <strong>Sync Lab &amp; Route Split Verifier</strong> — Fine-tune each runner's exact start with centered offset sliders (<code>±2s</code> / <code>±5s</code> / <code>±15s</code> / <code>Full</code>), click any player in 3D or their nametag to focus them, lock aligned runners, pin a Strat Start (<code>T₀</code>), and click <strong>Measure Split</strong> to prove which route is faster down to the tick.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/export-studio.png" alt="1440p and 4K Render Studio Export Modal" />
      <br />
      <strong>1440p / 4K Video Export Studio &amp; TF2 Audio</strong> — Render zero-frame-drop BT.709 VP9/AV1 videos up to 4K 120fps with 48 kHz Opus TF2 rocket/sticky audio, or use Quick Live Record and one-click YouTube credit copy.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/rocket-pov.png" alt="Auto Drone v3 Predictive Camera and Rocket POV" />
      <br />
      <strong>Auto Drone v3 &amp; Rocket POV</strong> — Predictive spline camera director with obstacle avoidance, automatic sync-rocket shoulder cameras, dense smoke plumes, fire-and-smoke explosions, and clickable sync cues.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/jumphud-studio.png" alt="JumpHUD Studio Speedo, Heighto, Demoman Input Keys and Crosshair" />
      <br />
      <strong>JumpHUD Studio (Speedo, Heighto, Keys &amp; Crosshair)</strong> — JumpHUD-inspired horizontal speedo + heighto with peak hold, Soldier &amp; Demoman input visualizer (including sticky charge &amp; active stickies), pixel-centered crosshair, 4 presets, and live <strong>Drag HUD</strong> placement.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/dual-pov.png" alt="Side-by-Side Dual POV Comparison" />
      <br />
      <strong>Side-by-Side &amp; Stacked Dual POV</strong> — Compare two runs in lockstep on one shared WebGL map with detailed TF2 viewmodels, live speed/time deltas, opponent ghosts, centered crosshairs, and Shot Cadence HUD.
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/shared-race-drone.png" alt="Multi-Runner Shared Race with Auto Drone v3" />
      <br />
      <strong>Multi-Runner Shared Race</strong> — Race dozens of Tempus runs side-by-side in one shared 3D world with REF standard TF2 models vs ghost opponents, per-runner customization, and live 3D nametags.
    </td>
  </tr>
</table>

---

## Key Features

- **Automatic highlights** mark overtakes, close battles, sync jumps, speed peaks and photo finishes. Use **Highlights** next to the timeline to filter, seek or loop a moment and take it straight into Export.
- **View → Performance** switches between Low, Balanced, High and Ultra. The last custom graphics mix can be restored. High matches the default viewer.
- Both recording modes wait for scene assets, the requested drone flight and enabled audio. You can cancel preparation and retry.

- **Sync Lab & Strat Split Verifier (`Y`):** Coarse-align everyone with 1-click **Sync Here (`S`)** or **Checkpoint Sync**, then open **Sync Lab** to click any player in 3D, scrub per-runner centered offset sliders (`±2s`–`Full`), tap `[` / `]` to nudge by `1t` while watching them in 3D, lock runners, pin a Strat Start (`T₀`), loop the strat, and **Measure Split** to verify exact tick & millisecond route deltas.
- **1440p / 4K Video Export Studio:** Frame-accurate offline **Studio Render** (720p–4K, 30/60/120fps, VP9/AV1, BT.709 exact color, 48 kHz Opus TF2 audio mix) plus **Quick Live Record** with optional corner badge and one-click YouTube credit copy.
- **Multi-Runner Shared Race & Auto Drone** supports 100 runner slots, predictive planning, **Rocket POV** sync cues, V3 section overrides and [V4 race tracking](docs/drone-v4.md).
- **JumpHUD Studio (Soldier & Demoman):** Customizable horizontal speedo & vertical heighto with peak hold, WASD / DUCK / JUMP / M1 / M2 input keys (plus Demoman sticky charge & 8-pip stickies), pixel-centered crosshairs, 4 presets, and direct viewport **Drag HUD**.
- **1 WebGL Context, 1 Map in GPU Memory:** Side-by-side and stacked Dual POV render both cameras from one shared 3D world using scissor viewports.
- **Pre-Sliced `.syncrun` Tracks & Zero-Drift 66.67 Hz Clock:** Parses Tempus STV demos once on the local Rust backend and caches compact binary tracks for `<1 ms` scrubbing, ±1 tick stepping, reverse playback, `0.05×`–`4×` speeds, and A–B looping.
- **Source Lightmapped Maps & Open-Sky Occlusion:** Compiles `.bsp` brushes, displacements, and `LUMP_LIGHTING` / `LUMP_LIGHTING_HDR` lightmaps, pulls textures from embedded BSP pakfiles, local Steam TF2 VPKs, or FastDL `.bsp.bz2` mirrors, and depth-occludes `SKY`/`SKY2D` brushes so stacked rooms on layered maps like `jump_odyssey` never bleed through open skies.
- **Authentic TF2 Audio Mixer:** Spatialized launch & blast soundtracks decoded straight from local TF2 WAVs (or synthesized fallback) with presets (`Game playback`, `Jump timing`, `Solo runner`), distance falloff, stereo width, and tail trimming.

---

<details>
<summary><strong>Advanced: Launch Flags &amp; Building From Source (For Developers)</strong></summary>

#### CLI Flags
- `--port <PORT>` — bind a specific local port (defaults to `47200`, automatically falling back to `47201`–`47220` if busy).
- `--no-open` — start the local server without automatically opening a browser tab.

#### Development (hot reload)
```bash
# Terminal 1: Local Rust backend on http://localhost:47200
cargo run -p syncview-server

# Terminal 2: Vite frontend on http://localhost:5173 (proxies /api -> :47200)
npm --prefix web install
npm --prefix web run dev
```
Or on Windows PowerShell: `.\scripts\dev.ps1`

#### Single-Binary Release Build
```powershell
# Run the UI, capture, highlights, graphics, drone, audio and Rust checks, then package the Windows build.
pwsh -File .\scripts\release.ps1
```
The release script builds separately in `target/win64-package` so the local viewer can stay open. It writes `dist/jumplab-v1.2.0-win64.zip` and the matching `.sha256` file. Move both files before rebuilding the same version.

To build just the executable on any platform, run the following commands.
```bash
npm --prefix web run build
cargo build --release -p syncview-server
```

</details>

---

## Customization, FX & Audio

### POV Weapons, Skins, JumpHUD Studio & Rocket FX
Open **Settings** and dock it left or right to see changes live. Look under **JumpHUD** for overlays, **Weapons** for viewmodels and finishes, **Trails** for paths and marks, and **Projectiles → Rockets** for smoke and blasts.
- **JumpHUD Studio (Speedo, Heighto, Input Keys & Crosshair):** JumpHUD-inspired horizontal speedo + vertical heighto with peak hold (`PK`) for both Soldier and Demoman, live WASD / DUCK / JUMP / M1 / M2 input visualizer (with Demoman sticky charge meter & active sticky pips), 4 one-click presets, direct **Drag HUD** positioning on the viewport, borderless transparency, custom scales/colors, and a pixel-centered customizable crosshair.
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
Master volume starts at **5%**. The first time an older profile loads, the previous 40% default becomes 5%. Other volumes and mute preferences carry over. Adjust **Mix → Master volume** to save any level, including 40%.

Open **Mix** in the top bar (or press **M** to mute). Local TF2 WAVs are read directly from your TF2 install with automatic synthesized fallback for missing samples, and every setting carries over into Live Record and Studio Render exports.

| Preset | Launch / blast | Other runners | Sample tails | Distance falloff | Stereo width |
| --- | ---: | ---: | ---: | ---: | ---: |
| **Game playback** *(default)* | 100% / 100% | 45% | 100% | 100% | 85% |
| **Jump timing** | 100% / 65% | 20% | 0% | 35% | 60% |
| **Solo runner** | 100% / 85% | 0% | 60% | 65% | 85% |

- Supports rockets, pipes, and sticky detonations (matching **Recorded weapon** for Stock vs. Original, or manual override).
- **Sample tails** trims rapid-fire ring-out (`0.40s` launch / `0.65s` blast at `0%`) so fast syncs and pogos are easy to count.

---

## Automatic Drone Camera (`v1` / `v2` / `v3` / `v4`)

In **Shared Race**, click the Drone icon on a runner to follow them. Pick **Cinematic / Tight / Wide** in the Drone dock or enable **Rocket POV** sync cues. V3 remains the default. Its **Drone settings** include tuning, path preview and per-section distance overrides.

For race coverage choose **Drone → v4 → First place**. Enable **Frame two close runners** and expand **Race settings & path** to adjust how long a lead must last, the pace gap and the distance between runners. Choose **Follow player** to lock the camera to one recording. See the [V4 guide and replay tests](docs/drone-v4.md).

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

Press **`?`** outside a text field or click **`?`** in the top bar to open the shortcut guide.

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| **`?`** | Open Keyboard Shortcuts guide | **`C`** | Cycle camera (`POV + Ghost` → `Drone` → `Chase` → `Free-Cam`) |
| **`/`** | Search settings | **`Esc`** | Clear search or close the active panel |
| **`Space`** | Play / Pause *(fly up in Free-Cam)* | **`1`–`9`** | Switch followed runner slot / enter POV |
| **`,`** / **`.`** | Step −1 / +1 tick | **`S`** | Sync runners to reference tick |
| **`←`** / **`→`** | Seek −0.5s / +0.5s *(hold `Shift` for ±2s)* | **`K`** | Drop camera keyframe *(Shared Race Free-Cam)* |
| **`R`** | Return to Run Start (`t = 0`) | **`M`** | Mute / Unmute replay audio |
| **`I`** / **`O`** | Set A–B Loop In / Out points | **`X`** / **`N`** / **`H`** / **`B`** | Toggle X-Ray / Nametags / HUD / Bookmarks |

---

## License & Crediting JumpLab

JumpLab is made by **Jadro** (Discord: `Jadro`) and released under the **[MIT License](LICENSE)** — free for personal and commercial use.

If you use JumpLab (especially **Auto Drone** or **Dual POV** renders) in YouTube videos, streams, or jump movies, crediting the app in your description or end credits is warmly appreciated! You can copy a credit line directly from the **Export** modal (**Copy YouTube credit**), or paste:

```text
Rendered with JumpLab by Jadro — https://github.com/Jadro20/jumplab
```

> **Disclaimer:** JumpLab is a fan-made community tool and is not affiliated with or endorsed by Valve Corporation. *Team Fortress 2* and all related game assets, maps, models, textures, and sounds are the property of Valve Corporation.
