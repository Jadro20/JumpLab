# TF2 Jump SyncView — Local 3D Viewer (`v0.9.0`)

A fast, self-contained local 3D Team Fortress 2 jump demo viewer built with **Rust** (`axum`, `tf-demo-parser`, `vbsp`, `vtf`, `rust-embed`) and **TypeScript + Three.js (WebGL2) + React + Tailwind CSS**.

## Key Features (`v0.9.0`)

- **1 WebGL Context, 1 Map in GPU Memory:** Side-by-side and stacked Dual-POV render both cameras from a single shared 3D world using scissor viewports.
- **Pre-Sliced `.syncrun` Tracks:** Parses huge Tempus STV demos once on the local Rust backend (early-exiting right after `end_tick + 200`) and caches compact typed-array `.syncrun` files for `<1 ms` scrubbing.
- **Zero-Drift Master Tick Clock:** Single `66.67 Hz` clock drives both POVs in lockstep with ±1 tick stepping, reverse playback, speed presets (`0.05×`–`4×`), A–B jump looping, and manual Run B tick offset (`±1` / `±10` ticks).
- **Multi-Runner Shared Race & Auto Drone v1/v2/v3:** Compare up to 40 runners simultaneously in Shared Race with predictive spline camera planning (`v1`/`v2`/`v3`), **Rocket POV** sync cues, and custom run sections.
- **Source Lightmapped Maps & Skybox Occlusion:** Compiles `.bsp` world brushes + displacements + `LUMP_LIGHTING` / `LUMP_LIGHTING_HDR` lightmap atlases, resolves textures from embedded BSP pakfiles and local Steam TF2 VPKs, falls back automatically to FastDL `.bsp.bz2` mirrors or drag-and-drop `.bsp` files, and renders `SKY`/`SKY2D` brushes with a world-direction cubemap depth shader so stacked rooms on layered maps like `jump_odyssey` stay cleanly hidden behind open skies.
- **Docked Safe-Area UI & Keyboard Shortcuts (`?`):** Non-overlapping side drawers for Settings and Audio Mixer, collapsible 40-slot Runner Roster, and built-in `?` hotkey cheatsheet.
- **Video & Studio Frame Export:** Live WebM recording and offline frame-by-frame capture (`1080p` / `1440p` / `4K`, `VP9` / `AV1`, optional `48 kHz` Opus TF2 audio) with optional corner badge and one-click YouTube attribution snippet.
- **Single-Binary Portable Release:** Building in release mode embeds the compiled web UI via `rust-embed` and automatically opens `http://localhost:47200`.

## First-Time Setup & Troubleshooting

- **Automatic Steam TF2 Detection:** On startup, the server inspects Steam's `libraryfolders.vdf` across standard install roots to locate your `Team Fortress 2/tf` folder for VPK textures, detailed weapon/player models, and authentic TF2 launch/explosion WAVs. If TF2 is installed in a custom directory, open **Settings → Steam TF2 & FastDL Mirrors**, enter your `tf/` path, and click **Save Server Config**.
- **Running Without a Local TF2 Install:** The viewer still works standalone without Steam or TF2 installed:
  - Maps download automatically from configured **FastDL `.bsp.bz2` mirrors** (or via drag-and-drop `.bsp` files).
  - Projectile audio automatically falls back to **synthesized sound effects**.
  - Runners and first-person views fall back to **lightweight geometric weapon models**.
- **Windows SmartScreen on Portable `.exe` Builds:** Because portable release executables are unsigned, Windows Defender SmartScreen may show a warning on first launch. Click **More info → Run anyway** to run the local viewer.
- **Ports & Launch Flags:** The server binds to `127.0.0.1:47200` by default (automatically trying `47201`–`47220` if `47200` is occupied by another process) and opens your browser automatically. Pass `--port <PORT>` to bind a specific port or `--no-open` to skip opening a browser tab, and press `Ctrl+C` in the terminal to stop the server cleanly.

## Quick Start (Development)

```bash
# Terminal 1: Start Rust local backend on http://localhost:47200
cargo run -p syncview-server

# Terminal 2: Start Vite frontend on http://localhost:5173 (proxies /api -> :47200)
npm --prefix web install
npm --prefix web run dev
```

Or on Windows PowerShell:

```powershell
.\scripts\dev.ps1
```

## Single-Binary Release Build

To build, test, and package a portable `v0.9.0` Windows zip (`dist/tf2-jump-syncview-v0.9.0-win64.zip` with `syncview-server.exe`, `README.md`, and `LICENSE`) using PowerShell:

```powershell
.\scripts\release.ps1
```

Or build manually on any platform:

```bash
npm --prefix web run build
cargo build --release -p syncview-server
```

Run `target/release/syncview-server` (or `.exe` on Windows) — it listens on `http://localhost:47200` and opens your browser automatically. Pass `--no-open` to disable auto-opening or `--port <PORT>` to override the port.

## POV weapons and replay appearance

In **Settings**, enable **Detailed TF2 POV weapons** to use the stock Soldier rocket launcher and Demoman grenade and sticky launcher first-person meshes, sleeves, hands, and idle/fire poses from your local TF2 files. Firing follows recorded projectile launches, including when scrubbing. The Original uses its centered textured launcher. The viewer approximates TF2 lighting and does not reconstruct reload animations. Disable the detailed option for the lightweight geometric weapons. A missing detailed model also falls back to lightweight geometry.

In **Settings**, **Enable weapon skins** switches between stock textures and your saved **Weapon finish**. Australium loads the matching TF2 gold texture for the stock rocket, grenade, and sticky launchers in both POV and third person. The Original and missing gold assets fall back to stock. Jungle and Desert use actual TF2 camo textures with viewer-selected placement. Brushed brass, Arctic camo, and Tiger stripe are the earlier stylized POV finishes. Lightweight POV models use a finish-colored accent.

**Killstreak sheen** adds a periodic highlight in any of the seven sheen colors. Team Shine follows the displayed runner's team color. **Weapon unusual** adds a Hot, Cool, or Isotope particle preview to the detailed weapon mesh. Both controls default to Off and work independently of skins. These effects follow the replay clock when paused or scrubbed. Select Standard TF2 player rendering to see the weapon colors without a runner tint.

These are saved viewer overrides shared by the runners. The cached replay format contains weapon types but does not retain an inventory item's War Paint recipe, seed, wear, kill count, or particle settings. Pattern placement, reflections, particle motion, and sheen timing are viewer approximations.

The **Trails** toolbar control sets the player movement ribbon. **Tracers** independently sets the window for aim lines, projectile paths, and impact marks. Each cycles through the last ten seconds, the full run, and off. For tracers alone, set Trails to Off and leave Tracers enabled. Settings also has individual switches for the three shot overlays. Existing saved settings initially use the old trail window for both.

Settings opens as a side panel so you can watch the current replay while adjusting player chams, unusuals, or trail colors. Use **Dock left** or **Dock right** to uncover the part of the scene you want to see. Unusual particles now use smaller alpha-blended sprites to reduce the bright halo where particles overlap.

Third-person Soldier and Demoman bodies render opaque uniform panels from both sides using the model's original lighting normals. This keeps a reversed triangle from showing the map through a sleeve or coat when the replay camera moves around the runner.

Under **Settings → TF2 Projectiles & JumpHUD FX**, two independent choices control rocket effects. Both are saved between sessions.

| Setting | Default | Original effect |
| --- | --- | --- |
| Rocket smoke style | **Dense plume** draws larger, more opaque puffs. The exhaust turns smoke-colored closer to the nozzle in Rocket POV. | **Classic smoke** restores the original particles. |
| Rocket explosion style | **Fire and smoke burst** draws a flash, sparks, and an expanding cloud at the recorded rocket impact. Its age follows the replay when you pause or scrub. | **Classic sphere** restores the original expanding impact sphere. |

Enable **Rocket POV** in the Drone dock to see **Rocket POV framing**. **Original** (default) uses the close shoulder shot aimed toward impact. **Wide** tries a farther shoulder position and aims near the rocket to show more of its exhaust. The framing choice is saved independently of smoke style.

## Replay audio

Open **Mix** beside the speaker in the toolbar, or open **Settings → Audio mixer**. **Preview jump** plays a launcher shot followed by an explosion and reports how many of the eight local TF2 samples decoded. The speaker button and **M** toggle mute. With **Local TF2 samples** selected, the viewer reads the WAVs from your configured TF2 installation. A missing individual sample uses a synthesized effect. You can also select synthesized effects explicitly.

| Preset | Launch / blast | Other runners | Sample tails | Distance falloff | Stereo width |
| --- | --- | --- | --- | --- | --- |
| Game playback (default) | 100% / 100% | 45% | 100% | 100% | 85% |
| Jump timing | 100% / 65% | 20% | 0% | 35% | 60% |
| Solo runner | 100% / 85% | 0% | 60% | 65% | 85% |

- **Master volume** controls the complete mix. **Launch volume** and **Blast volume** balance the two events independently. **Other runners** scales everyone except the focused runner. In split A/B, A is the primary runner.
- **Sample tails** sets how long effects ring. At 100%, the original sample plays in full at its native pitch. At 0%, launches play for up to 0.40 seconds and blasts for up to 0.65 seconds, with a fade. This makes rapid jumps easier to count.
- **Distance falloff** controls how quickly distant sounds get quieter. At 0%, distance has no effect. **Stereo width** places events left or right relative to the viewing camera. At 0%, there is no added positional pan. First-person launches are centered, and explosions sound from the recorded impact position.
- **Rocket launcher** defaults to **Recorded weapon**. The viewer checks the equipped weapon at launch and uses that identity for its explosion, even after a weapon switch. An unidentified rocket uses stock audio. **Stock** and **Original** let you override rocket sounds on older recordings.
- Adjusting a preset shows **Custom**. Selecting a named preset restores its mix values, including recorded-weapon selection. Master volume, mute and sound source are saved separately. Settings persist in this browser.

The viewer reconstructs launches and impacts from recorded projectile ticks. It supports rockets, pipes and stickies. A sticky explosion plays the blast at the bomb. The recording does not supply a separate button-press event. Playback speed changes the spacing of events while retaining sample pitch. Live recordings and Studio audio renders use the same effects, levels, panning and tail settings. This is a projectile soundtrack, so ambient sounds, footsteps and voice chat are outside its scope.

## Automatic drone camera

In **Shared Race**, select the drone button on the runner you want to follow. Choose **V2** in the Drone dock for predictive follow. The Cinematic, Tight and Wide presets adjust the preferred follow distance. V1 is available in the same dock for comparison.

### V3 Director

Select **v3** in the same dock, or **Drone v3 (Director)** under **Settings → Predictive Drone Camera**. V2 remains the initial selection for a fresh install. The chosen version is saved in the browser.

| V3 preset | Torso distance sweet spot at 1× | Preferred wall clearance | Preferred angle from behind |
| --- | ---: | ---: | ---: |
| Cinematic | 180–320 units | 120 units | 22° |
| Tight | 120–205 units | 80 units | 0° |
| Wide | 280–490 units | 160 units | 45° |

V3 first surveys the runner’s recorded route through the BSP. It measures passage width between opposing surfaces, finds candidate positions near the center of narrow passages, and estimates runner speed from distance traveled over a short time window. Each teleport starts a new survey. In an open room Cinematic prefers 120 units of wall clearance. In a 64-unit-high duct the preferred clearance settles at 32 units. A lone wall retains the full buffer. These distances are measured from the camera center.

Inside that buffer, the wall cost rises continuously. Halfway from the preferred clearance to the 24-unit hard radius, the cost is 0.625 times the wall weight. At the preferred clearance the cost is zero. The solver separately checks the camera sphere as it moves between viewpoints, so reducing the wall weight still preserves the collision check. The runner-distance cost is zero inside the sweet spot and grows with squared distance error outside it. Near passes receive an additional penalty, especially within 80 units of the torso.

V3 plans a connected flight for each continuous replay section. In open rooms it samples viewpoints farther from the nearest surface and applies a steeper penalty near the edge of the wall buffer. It also scores clearance in the middle of each connecting flight. In a bend or vent it can use positions along the runner’s recorded route, ahead or behind, or hold a reachable viewpoint. The search considers travel speed, changes in velocity, and the closest approach to the moving runner. It checks a 24-unit camera sphere along each connecting line and checks additional clearance before allowing a smoothed curve. The automatic camera follows this plan at playback. A bend can briefly obscure the runner. Only replay discontinuities such as teleports, life-state changes and recording gaps split the flight.

Orbital exposed another source of cuts. The compiled map includes moving brush doors at their closed positions. The server can now recover their exact triangles from a local BSP, including for existing cached bundles. If a continuous recorded torso movement crosses a door face, V3 treats that door as open in the plan and in the corresponding drone view. This approximates the door state for the whole selected run. Exact door animation timings are unavailable. A cached bundle without its source BSP uses the original static geometry.

On Umon, the visible rocket timing platform is a `func_brush` marked **Never Solid**. The old collision mesh treated it like a floor and trapped the drone above it. The viewer now reads the original BSP entity flags for that brush and for `func_illusionary` entities. Their surfaces stay visible and permit camera movement. Transparent solid glass still blocks movement. The same metadata works with existing cached bundles when the local BSP is available.

Open **Drone settings** directly below the **v1 / v2 / v3** selector. The dropdown starts collapsed. The preset tab includes follow distance, dynamic speed FOV, the distance band, wall buffer, penalty weights, and orbit angle. **Match runner speed** adjusts how strongly the planner favors camera motion at the runner’s local pace. **Apply to cinematic** (or the selected preset) saves the slider edits and replans. **Restore defaults** recovers that preset’s factory tuning. The previous route stays on screen while an edit is being calculated. **Show planned path** draws the route in cyan. Switch to **Freecam** in Shared Race to inspect it from the side.

To change one shot, open **Run sections**, scrub to the beginning and click **Mark in**, then scrub to the end and click **Mark out**. Set **Section follow distance** from 0.5× to 2× and click **Save section**. The multiplier adjusts the preferred distance band for this recording across V3 presets. It blends in and out over up to 0.35 replay seconds. The planner still accounts for bends, wall clearance, and the runner. To revise or remove a range, select it under **Edit camera section**. Sections are stored in this browser. Restoring a preset preserves those edits.

These measurements use Cinematic at 1× follow distance, with no section overrides. The audit evaluated four views per recorded interval in a 16:9 viewport, including lead-in and exit. All five recordings had zero camera-generated cuts, zero sampled views inside the 23.99-unit wall threshold, and the full player body inside the viewport at every check. A body inside the viewport can still be hidden behind a bend.

| Replay | Sampled views | Views within 48 units of geometry | Views with blocked torso sightline |
| --- | ---: | ---: | ---: |
| umonmaxxing · jump_umon_rc2 · 8331521 | 12,353 | 79 | 1 |
| vice · jump_apex_b1 · 8719789 | 17,257 | 87 | 5 |
| Zagrfige · jump_orbital_rc1_zip · 8631285 | 4,345 | 333 | 19 |
| jump_nepal_rc4 · 8030955 | 2,825 | 9 | 0 |
| jump_beefoween_b1 · 8836476 | 4,005 | 26 | 0 |

On Orbital, the longest blocked sightline dropped from 0.34 to 0.21 replay seconds compared with the prior V3. Peak camera speed in the low-ceiling crawl fell from 524 to 337 Source units per second. The camera spent more sampled views within 48 units of geometry (333 vs. 309), and its closest measured approach to the torso was 84.1 units. The crawl measurement used 328 crouched views with runner horizontal speed under 200 and a ceiling within 40 units above the torso.

On Umon record 8331521, the previous V3 stayed over 800 units from the runner continuously from 2:02.76 to 2:43.17 and reached a separation of 33,632 units. It picked up the runner again at a recorded section change. The corrected plan stays within 735 units throughout the replay. One sampled view had an obstructed torso sightline for about 0.01 seconds.

To repeat the audit with cached runs and local BSP geometry, start the packaged viewer and run the following from the project root.

```powershell
$env:SYNCVIEW_SERVER = 'http://127.0.0.1:47200'
npm --prefix web run check:drone -- --v3 tempus-8331521 tempus-8631285 tempus-8719789 tempus-8030955 tempus-8836476
```

### What caused the camera problems

The worker already used the future runner path and a collision mesh. It checked candidate shots and smoothed their positions. Playback then fitted another spline between recorded samples. A thin wall could intersect that spline even when both endpoints were clear. The renderer could also push the camera away from a face while retaining the aim from its old position. On `jump_cow`, the original HUD reported 100% in frame while a fractional-tick check found seven clipped views.

Framing used a fixed 16:9 projection, allowed some body points outside the image, and checked recorded samples. The runner and camera also used different rules for snapping across discontinuities, so they could take different routes through a teleport.

### How V2 follows a run

- After smoothing, the worker checks the flight between successive samples against the static BSP mesh with a 24-Source-unit camera radius. It tests torso sightlines along the route. Near an obstruction it searches a window extending about 0.32 seconds on each side, considering bridges between the entry and exit shots and shorter or sideways camera positions.
- The worker favors low travel speed and relaxes repaired corners only when both connecting segments still clear the geometry. Playback follows those checked segments. If the search cannot connect two shots safely, the camera cuts. The player and camera now snap together on teleports, life-state changes and recording gaps over 0.35 seconds.
- The camera fits a body box extending 16 units either side of the runner, from the feet to eight units above eye height. It keeps the planned lead until the box approaches the screen edge, then adjusts aim and can widen the lens in tight spaces. It spreads those corrections across neighboring samples. At playback it checks again using the current window aspect, camera roll and interpolated runner position.
- The automatic follow uses replay time, including when seeking or playing backward. Manual orbit and the optional Rocket POV overlay retain their own framing. The dock's FOV percentage measures full-body containment at sampled plan poses in a reference 16:9 viewport.

### Replay checks

These results cover four cached Tempus runs, including the recorded lead-in and exit. Each original sample interval was checked at its start and at 25%, 50% and 75%, plus the final pose. The comparison used V2 Cinematic at 1× distance, base FOV 90, dynamic FOV on, and a 16:9 viewport. Framing was checked by projecting all eight box corners with a Three.js camera. Wall proximity counts views within 23.99 units of a collidable triangle. The turn rate is the 99th percentile of sampled plan yaw/pitch speed in degrees per second.

| Map and record | Views | Body clipped, old → new | Torso occluded, old → new | Near wall, old → new | Turn rate, old → new |
| --- | ---: | ---: | ---: | ---: | ---: |
| `jump_nepal_rc4` · 8030955 | 2,489 | 0 → 0 | 6 → 0 | 0 → 0 | 254 → 183 |
| `jump_cow` · 8825212 | 3,305 | 7 → 0 | 1 → 0 | 0 → 0 | 241 → 186 |
| `jump_canyon_b1` · 6738717 | 4,193 | 0 → 0 | 0 → 0 | 6 → 0 | 152 → 116 |
| `jump_shimano_a3` · 7061052 | 14,253 | 139 → 0 | 13 → 1 | 0 → 0 | 158 → 157 |

The remaining blocked torso sightline occurs at demo tick 748628 on `jump_shimano_a3`. That recording also needed six camera cuts for disconnected shots. The other three completed with continuous flight between replay discontinuities. These measurements use the compiled static map geometry and the body box. Animated cosmetics, weapons and moving map entities can extend beyond those models.

A separate browser check loaded record 8825212 from the cache, selected its V2 drone in Shared Race, and sought to 0:02.00. The packaged worker completed its plan and the runner was in frame beside the wall at 2,315 units/second.

Run the synthetic wall, viewport and seek checks from the project root. Append cached run IDs to repeat the replay audit. Set `SYNCVIEW_CACHE` if the viewer uses a custom cache directory.

```powershell
npm --prefix web run check:drone
npm --prefix web run check:drone -- tempus-8030955 tempus-8825212 tempus-6738717 tempus-7061052
```

### Slow-motion follow

The earlier V2 playback moved at a constant velocity within each snapshot interval and switched velocity instantly at its boundary. A wall correction at one snapshot could make the camera surge and stall. V2 now relaxes the final positions in replay time and shares a tangent across adjacent safe curves. The collision check expands the straight-segment clearance by a conservative bound on the cubic curve’s deviation. Tight sections retain straight segments.

The replay audit measures changes in translational velocity immediately before and after a sample, in Source units per demo tick. On `jump_cow` record 8825212 the 99th percentile fell from 12.87 to 6.67. On `jump_nepal_rc4` record 8030955 it fell from 17.29 to 5.47. These checks measure camera position. Uneven motion recorded in an STV runner’s path can still be visible.

### Persistent stutter in V2

The original port 47200 executable used a cardinal spline tangent factor of 0.25 for V2. Even on a straight path with equally spaced positions, this gave 50% of nominal speed at each snapshot and 125% halfway through. Four demo ticks at 66.67 Hz take 1.2 seconds to play at 0.05×. The corrected interpolator reproduces constant motion on this fixture. The regression check measures the distance moved on each of 144 displayed frames.

V2 now smooths distance travelled along the checked camera path over a 0.24-second window on either side of the current time. The window shrinks to zero at cuts. In STV demos, snapshots can also cover uneven distances on an otherwise straight jump. For the followed model in V2, the viewer adjusts the presentation time of individual origin samples by up to one demo tick. The model follows the recorded polyline. Playback time, shot events and the other comparison views keep the original timestamps.

The replay audit samples the final automatic pose at 120 Hz and projects the runner's body center into a 1920 by 1080 viewport. On Spidda's `jump_apex_b1` record 7717943 the 95th-percentile change in screen displacement between successive frames fell from 2.71 to 1.64 pixels. Brief camera speed dips outside cuts fell from one to zero. The audit counts a dip when speed falls below half its value on both sides, 100 ms away, while those surrounding speeds exceed 200 units per second. Repeat with `npm --prefix web run check:drone -- tempus-7717943`.

## Keyboard Shortcuts

Press `?` anywhere in the viewer (or click the `?` button in the top bar) to open the full interactive cheatsheet.

| Key | Action |
| --- | --- |
| `?` | Open Keyboard Shortcuts cheatsheet |
| `Space` | Play / Pause (flies up while in pointer-locked Free-Cam) |
| `,` / `.` | Step −1 / +1 tick |
| `←` / `→` | Seek −0.5s / +0.5s (hold `Shift` for ±2s) |
| `R` | Return to Run Start (`t = 0`) |
| `I` / `O` | Set A–B Loop In / Out points |
| `C` | Cycle camera / view mode (`POV + Ghost` → `Drone` → `Chase` → `Free-Cam`) |
| `1`–`9` | Switch followed runner slot (or enter runner POV) |
| `S` | Sync runners to reference tick (outside Free-Cam) |
| `K` | Add camera keyframe (in Shared Race Free-Cam) |
| `M` | Mute / Unmute replay audio |
| `X` | Toggle X-Ray chams, trails, and tracers |
| `N` | Toggle floating runner nametags |
| `H` | Toggle HUD visibility |
| `B` | Toggle Bookmarks modal |

## License & Crediting TF2 Jump SyncView

TF2 Jump SyncView is released under the **[MIT License](LICENSE)** — free for personal and commercial use.

If you feature TF2 Jump SyncView (especially **Auto Drone** or **Dual POV** exports) in YouTube videos, streams, or montage edits, crediting the app in your description or end credits is warmly appreciated! You can copy a credit line directly via the **Copy YouTube credit** button in the **Export** modal, or paste:

```text
Rendered with TF2 Jump SyncView
```

> **Disclaimer:** TF2 Jump SyncView is a fan-made community tool and is not affiliated with or endorsed by Valve Corporation. *Team Fortress 2* and all related game assets, maps, models, textures, and sounds are the property of Valve Corporation.
