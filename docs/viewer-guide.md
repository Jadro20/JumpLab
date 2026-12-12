# JumpLab viewer guide

This guide covers the JumpLab v1.2.0 workspace. Some older showcase screenshots in the README use the previous layout.

## Watch a run

![First launch with the three replay modes](screenshots/workspace-start.png)

1. Pick **Browse Tempus** to search maps or players, **Record ID** to paste one or two record numbers or URLs, or **Local file** to inspect a recording. You can also drop a file on the viewer.
2. For a local `.dem`, select the player, start tick, end tick and destination, then **Slice & Load**. Repeat to add another player or segment from the same file. JumpLab uses your selected range. A `.bsp` or `.bsp.bz2` supplies map geometry.
3. Press **Space** to play. Drag the timeline to seek. Use **,** and **.** for single ticks, **←** and **→** for half seconds, or hold **Shift** for two seconds. Type `1:12.5` or `72.5` into the jump field and press **Enter** to go straight to that time.
4. Choose **0.05×** through **4×** on the playback bar. In smaller windows, the same choices appear in a speed selector. **REV** plays backwards. **In** and **Out** (`I` and `O`) set loop boundaries. The repeat button toggles or clears the loop.

**Load Runs** remains available during playback. Its four tabs are **Tempus Browser**, **Record IDs**, **Local files** and **Cached**. The first screen shows six matching cached runs. Search by map, player, class or record ID, or combine terms such as `soldier apex`. Click a row to load it or **View all matching runs** for the full selection.

Tempus leaderboard rows, personal bests and player lookups show the age of the run beside the finish time. Hover over the age to see the exact date and time locally. The labels update while the browser is open. If Tempus supplies no usable run date, the age stays blank.

## Compare runs

On the start screen, click **Compare**, choose Run A, then choose Run B. The second list only shows other runs on the same map. **Change A** starts the selection over. **Cancel** returns to single-run loading.

During playback, use **Load Runs → Cached** to replace A or B, or **+ Ghost** to add another runner. Loading a run on a different map removes incompatible runners from the current view. Cached files stay on disk. JumpLab supports up to 100 slots.

| Choose | What you see | Where to go next |
| --- | --- | --- |
| **Dual POV** | Two first-person views on a shared timeline | **View** offers side by side, stacked, A only, B only and opponent ghosts. |
| **POV + Ghost** | One runner's view with other runners in the world | Select a runner or use keys **1–9**. Set ghost appearance under **Players**. |
| **Shared Race** | An external view of the runners | Choose **Drone**, **Chase** or **Free** on the replay. Use **K** in Free to add a camera keyframe. |

Use **Set REF** to choose the reference for time comparisons. With two or more runs, **Sync Here** (`S`) aligns unlocked runners to the current position. The checkpoint selector jumps to matching checkpoints where available. **Sync Lab** (`Y`) gives you per-runner offsets, locks, a start marker, replay, looping and split measurement. **Recap** in the top bar shows timing and time loss.

## Find a highlight

Choose **Highlights** beside the timeline. Select a type to filter both the colored diamonds and the list. Only markers with room for a click target appear above the scrubber. Every event remains in the list. Use **Settings → Trails → Timeline** to hide just the diamonds.

- **Overtake** marks a change of first place. In V4 First place it follows the planned camera handoff. Other views estimate the lead from progress along the reference route. Alternate routes, resets and very tight passes can affect these estimates.
- **Close battle** marks the beginning of a stretch where the leading two runners stay within 300 map units and roughly 0.35 seconds of progress for at least 0.65 seconds. Brief gaps are merged.
- **Speed peak** marks each runner’s fastest horizontal sample. **Sync jump** uses detected sync cues. These two types work with a single run.
- **Photo finish** marks the first finish when the next runner finishes within half a second. Race events compare the same map and zone. Sync Lab offsets move the highlights and can change the finishing order.

Click a diamond or a list row to seek forward from two seconds before the event. You can change that lead-in from zero to five seconds. Paused playback stays paused. A jump outside an active loop disables looping and keeps the existing A and B markers. The loop icon replaces both markers, starts playback and repeats through two seconds after the event, limited to available footage. Open **Export → A–B Loop** to render it.

## Choose a graphics preset

Open **View → Performance** or **Settings → System → Performance**. A preset applies immediately. Existing profiles keep their settings on upgrade.

| Preset | Preview scale | Appearance |
| --- | ---: | --- |
| Low | 75% | Silhouettes, simple POV and projectile models, classic explosions. Disables cosmetics, unusuals and smoke. |
| Balanced | 90% | TF2 players and POV, cosmetics, simple projectiles, classic smoke and explosions. Disables unusuals. |
| High | 100% | Default TF2 models and effects, including unusuals, plume smoke and burst explosions. |
| Ultra | 125% | High plus enhanced lighting, dynamic lights and atmospheric fog. |

Fine-tune **Preview resolution** from 50% to 150% or edit individual controls. An unmatched combination reads **Custom**. Choosing a preset saves one custom mix. **Restore custom mix** brings it back, even after switching between several presets. Choosing a preset from a new custom mix replaces the saved mix. Per-runner model overrides still apply.

Preview scale multiplies the device pixel ratio, capped at 2× the viewer dimensions. Studio and fixed-size recordings use their own resolution. Model and effect choices carry into recordings.

## Record a clip

**Export → Studio Render** produces frames offline at a fixed rate. Select the full run, an A–B loop or a custom range. **Quick Live Record** captures real-time playback, including manual camera moves. With A and B set, live capture starts at the earlier marker and stops at the later one. Clear both markers to record freely.

Both modes prepare the requested drone flight, pending textures and models, projectile models for the loaded runs and enabled sound. A test frame gives the scene a chance to request more assets. Missing optional game assets still use their usual fallbacks. Preparation can be cancelled. A timeout after 90 seconds shows what was still loading. Allow the map or drone plan to finish and retry, or change the camera if planning fails.

For performance problems, try Balanced and a short 720p VP9 Studio clip at 30 FPS. Real-time capture depends on the browser and the rate at which the viewer draws frames. Window capture locks the current preview to even pixel dimensions. Very short live captures can end before the encoder returns data, especially at low playback frame rates. JumpLab warns if there is no video to save. For precise short clips use Studio. Check the result for **Opus Audio** or **Video only**. Very high output sizes and long clips can use substantial memory.

## Find a setting

![JumpHUD settings docked beside a replay](screenshots/workspace-settings.png)

Press **/** outside a text field or open **Settings** and use the search box. Try `rocket smoke`, `wall buffer`, `WASD`, `sheen` or `steam`. Choose a result with **↑** and **↓**, then **Enter**, or click it. Search also gives directions to playback tools such as Export and Sync Lab. **Esc** clears the search first. Press it again to close the drawer.

The category list stays in place while you scroll the controls. **Dock left / Dock right** moves the drawer so you can keep the part of the replay you are adjusting in view. The toolbar's **View** menu offers quick toggles and links into these same settings.

| Category | Pages and controls |
| --- | --- |
| **Camera** | **View** has replay mode, field of view, Dual POV layout, aspect and opponent ghosts. **Drone** has versions 1–4, presets, distance, dynamic FOV, advanced V3 tuning and V4 race tracking. **Rocket POV** enables sync and prespeed shots and selects Original or Wide framing. |
| **Players** | **Models** has TF2 or silhouette models, visual presets, chams, team skin, opacity, scale, glow, cosmetics and unusuals. **Runners** has nametags, reference rendering and a color swatch and model selector for each runner. **All 100** exposes inactive slots. |
| **Weapons** | Choose hand position or hide the viewmodel. Turn off detailed TF2 weapons for lightweight models. Toggle skins, choose a finish, and set sheen and weapon unusuals independently. |
| **Projectiles** | **Models** sets projectile visibility, detail, size and effect presets. **Rockets** sets smoke, color, opacity, size and explosion style, including both classic effects. **Stickies** controls outlines, color, width and X-ray. |
| **Trails** | **Movement** controls ribbons, duration, color, width, opacity, X-ray and distance visibility. **Shots** controls tracers, aim lines, flight paths and impact marks. **Timeline** toggles highlight markers and the gain/loss heatmap. |
| **World** | **Lighting** has lighting presets, exposure, ambient lift, dynamic lights, fog, skybox and fullbright. **Overlays** has triggers, playerclips and checkpoints. |
| **JumpHUD** | **Speed & height**, **Input keys** and **Crosshair** have the display, sizing, color, layout and reticle controls. The shared controls include presets, shot cadence and **Drag HUD**. Leaving JumpHUD exits drag mode. |
| **Audio** | Set the sound source, volume, presets and individual mix levels. Preview the sound. **Mix** opens the same mixer from the toolbar. **M** mutes it. |
| **System** | **Performance** controls graphics presets and preview resolution. **Game files** sets your Steam TF2 directory and FastDL mirrors. **Cache** shows disk usage and lets you delete raw demos, compiled maps or the entire cache after confirmation. |

### Common tasks

- **Show just shot paths.** Open **View**, set **Trails** to **Off** and **Tracers** to **10s** or **Full**. For individual line types, open **Trails → Shots**.
- **Edit a drone shot.** Open **View → Drone settings → Switch to Drone** if needed. The replay's Drone dock holds the sync picker and **Drone settings → Run sections** for V3. Select a runner before editing sections. The advanced preset editor includes the planned path preview.
- **Cover a race.** Choose **Shared Race → Drone → v4 → First place**. The first name is the tracked runner. A second name appears for a planned two-runner shot. Use **Race settings & path** to adjust the thresholds or restore the defaults. Clicking a runner’s Drone icon pins them in **Follow player**. See [V4 race tracking](drone-v4.md).
- **Record a clean view.** Press **H** or use **View → Show HUD**. **Export** opens Studio Render and Quick Live Record. During recording the same button stops the capture.
- **Keep a moment.** Press **B** for jump and camera bookmarks and share links. Press **?** for the full shortcut list.

## Saving and recovery

Viewer preferences use the existing browser storage on the same viewer address. Most edits apply immediately. Advanced drone slider changes need **Apply to** the selected preset. Use **Restore** on that preset to undo tuning. Changes to paths and mirrors need **Save Server Config**.

**Mix → Master volume** starts at 5%. Older profiles used 40% as the default and also saved it on unrelated edits. Those profiles switch from 40% to 5%, even if you previously chose exactly 40% yourself. Other saved levels and mute settings stay intact. Choosing 40% again saves that choice. Audio presets keep your master volume.

**Reset colors** only restores the slot palette. **Use global models** clears model overrides. **Reset defaults → Reset all** restores viewer preferences including custom drone tuning, run sections and HUD settings. It keeps the viewing mode, runner targets and reference. It leaves loaded runs, bookmarks, server paths and cached files alone. Cache deletion is a separate action under **System → Cache**.

## Regression checks

Run `npm --prefix web run check:ui` from the project root. It renders all 21 pages with default settings, checks a visible control and a search query for each, and tests the library filters. Run `npm --prefix web run check:release` to test capture preparation and recovery, highlight timing and saved graphics settings. Use `npm --prefix web run build` before rebuilding the executable.

For a browser check, open two cached runs on one map, switch through all three modes, change Trails and Tracers independently, then dock JumpHUD on each side. Check **/**, search results and **Esc**. Resize with Dual POV active, open Sync Lab, and verify Recap, Bookmarks and Export each close before opening the next. Test deletion prompts with **Cancel** to preserve the cache.
