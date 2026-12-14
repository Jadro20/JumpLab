# Auto Drone V4

Open **Shared Race → Drone → v4**. V3 is the default for new profiles. Existing V3/V4 version choices, V3 presets and run sections stay saved. V4 has its own tracking preferences and uses the stock Cinematic, Tight or Wide framing preset with your follow distance and dynamic FOV settings.

## Choose a subject

- **Follow player** plans for the selected runner alone. Other ghosts stay visible but have no influence on the flight. Click a runner's Drone icon or press their number key to pin them. The number keys work for slots 1–9.
- **First place** uses the loaded runs on the same map, zone type and zone number as the selected runner. It follows the estimated leader and considers nearby runners when planning clearance. A single eligible recording falls back to tracking that runner.
- **Frame two close runners** lets First place include a nearby rival. Turning it off keeps leader changes and avoidance enabled. The first name in the dock identifies the tracked runner. The second name marks a planned paired shot. The input, speed and shot displays follow the tracked runner.

Wait for **Planning** to finish before recording. The initial solve uses a live follow camera while the worker calculates the route. Edits to the same race keep the previous flight until the replacement is ready. Changing the roster or a Sync Lab offset triggers a new plan. For an uninterrupted drone shot, leave Rocket POV off and reset manual orbit nudges.

## Adjust the shot

Choose **Motion** in the Drone dock or under **Settings → Camera → Drone**. This changes both Follow player and First place. The camera recalculates the flight immediately.

- **Steady** is the default. Start here for a mix of tight and open rooms.
- **Glide** starts turns and zoom changes earlier and eases them over a longer interval. Try it if quick passes feel busy.
- **Responsive** stays closer to quick direction changes. Try it if you want to see more of the runner's sudden turns.

In First place, expand **Race settings & path**. Move the sliders and press **Apply**. **Restore race defaults** resets all four sliders, selects Steady, enables paired shots and leaves First place selected.

| Control | Default | Range | Effect |
| --- | ---: | ---: | --- |
| Confirm lead | 0.30 s | 0–1.50 s | Raise to ignore more short overtakes. Lower for quicker handoffs. |
| Minimum shot | 1.25 s | 0–4 s | Hold a new leader before switching again. Zero removes this delay. Sudden separation, a reset or the finish can override it. |
| Max pace gap | 0.35 s | 0.05–2.00 s | Largest estimated time difference along the course for a paired shot. |
| Max distance | 300 units | 64–640 units | Maximum 3D separation between the two runners in Source units. |

Both the pace and distance thresholds must pass for a paired shot. The camera checks sightlines and framing, then gives the leader priority in a tight bend. If a pair fits for less than 0.18 seconds, the lens keeps the solo framing. Swapping the order of the same two runners during a pass preserves the paired shot. Use **Show planned path** and switch to **Free** to inspect the cyan flight line. V3 and V4 share the path visibility toggle. V3's custom shot weights and per-run section edits remain V3 features.

## How the planner works

1. **Check for stale snapshots.** Some recordings repeat an identical position several times and send the accumulated displacement in one tick. V4 distributes that movement across the held ticks when it lasts at most 0.26 seconds, covers 12–600 units, has plausible speed and agrees with adjacent travel. This is a heuristic. V4 uses the same inferred positions for the displayed runner and the camera. It leaves demo data, timings, events and V3 unchanged.
2. **Align replays.** The worker samples each track at its start tick plus the shared playhead and that slot's Sync Lab offset. It uses the earliest aligned finisher as the reference route. The existing spatial comparison in `RunAnalytics.ts` estimates when that runner passed each competitor’s current position. This estimates course progress even when someone takes a longer line.
3. **Confirm handoffs.** A challenger needs a lead of at least 35 ms for the confirmation interval. The director checks the upcoming replay to see if the lead lasts. Normally it waits for the interval to finish and a shared sightline within 520 units. If the current leader falls away fast, it can start the handoff earlier and accept a wider view up to 800 units apart while the runners separate. The wider range is for switching subjects only. Your two-runner framing limits still apply. At the finish it favors the first aligned finisher without the confirmation delay. A tie keeps the current subject during the race. Very different routes, repeated rooms or incompatible recordings can make the estimate unreliable or delay a switch.
4. **Plan one continuous flight.** `DroneRace.ts` supplies the subject timeline, nearby moving bodies, selected partner and exact recording cuts. The route solver checks a 24-unit camera sphere against the BSP and penalizes close approaches to moving runners along the flight. Around an overtake it samples extra views around the midpoint of the two runners and disfavors looking in opposite directions. A pass cannot create a new cut. Recorded teleports, life changes and gaps can.
5. **Control speed and aim.** The worker retries blocked path adjustments in smaller steps, checks both edges of smoothing edits, samples the flight at up to 24 subdivisions per knot interval and shortens the timing filter near other bodies. `DroneAim.ts` fits the view in replay time after the camera speed is adjusted. It samples five intermediate views per interval to plan for a second runner entering or leaving the frame. The lens widens ahead of the change and narrows gradually afterward. Motion sets the zoom budget between knots to 14°/s for Glide, 21°/s for Steady or 34°/s for Responsive. Cubic interpolation eases the angles and field of view between knots. These budgets apply to planning, and final framing corrections can exceed them. The renderer checks the actual leader's body and viewport again at fractional ticks. Very narrow viewports, manual orbit and Rocket POV can change the final framing.
6. **Seek deterministically.** Focus, partner and camera poses are indexed by replay time. Rewinding or exporting the same tick uses the same solved flight. Collision and line-of-sight checks use the map mesh and inferred crossed doors. V4 ignores transparent or alpha-tested foliage with recognized ivy, vine, foliage or leaf material names. Other surfaces keep their existing collision rules. Tight geometry can still hide a runner briefly. A body inside the screen rectangle can be behind a wall.

## Wall clearance and turns

V4 scores the proposed camera positions and the midpoints between them with an exponential penalty. The comfort distance is 120 Source units for Cinematic, 80 for Tight and 160 for Wide. The route survey reduces this distance between opposing surfaces. A 24-unit collision radius still applies. The comfort distance is a preference, so a narrow vent remains traversable.

For clearance `d` between 24 and the local buffer `b`, V4 sets `u = 4.5 × (b − d) / (b − 24)` and adds `0.24 × wallWeight × (exp(u) − 1 − u)`. The cost and slope reach zero at the buffer. At or below 24 the candidate receives a hard penalty. Final smoothing also pushes away from the nearest surface and rechecks the surrounding geometry, the runner and both connecting paths.

An overhead view can spin quickly when two runners pass under the lens. V4 prefers a lateral view where space allows, reserves lens width before a close pass and averages headings over a longer interval as the view approaches vertical. A separate timing filter stays closer to the collision-checked times when runners approach the camera. All these decisions use the recording and are independent of playback speed.

## Replay checks

Measured from the start to the first finish at 120 samples per second, 16:9, Cinematic, 1× distance, 90° base FOV and default race settings (Steady). Peak zoom is the largest change in field of view between consecutive samples within a shot. The tests project the eight corners of each body box and check torso sightlines independently. Distances are minimum sampled camera-center distances in Source units. Near-wall samples count camera centers within 48 units of collision geometry. These figures describe the tested replays only.

| Map | Handoffs | Recorded cuts | Leader in frame | Clear leader sightline | Both fit during paired shots | Nearest wall | Nearest leader | Peak zoom | Near-wall samples |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| jump_diamant_rc5 (six with saayoo) | 6 | 7 | 17,792/17,792 | 17,792/17,792 | 724/727 | 30.3 | 126.1 | 0.26° | 32 |
| jump_diamant_rc5 (six with riotbz) | 7 | 7 | 17,792/17,792 | 17,792/17,792 | 764/766 | 42.2 | 116.0 | 0.26° | 28 |
| jump_diamant_rc5 (Hass, bunny, dr samuil, müsli) | 6 | 7 | 17,792/17,792 | 17,790/17,792 | 723/727 | 31.5 | 123.8 | 0.26° | 27 |
| jump_diamant_rc5 (dr samuil, riotbz, newjuls) | 13 | 4 | 18,044/18,044 | 18,041/18,044 | 3,640/3,645 | 31.5 | 90.8 | 0.25° | 41 |
| jump_apex_b1 (rubidus, Boshy, Shanks) | 8 | 2 | 31,106/31,106 | 31,098/31,106 | 1,677/1,678 | 29.6 | 100.4 | 0.26° | 108 |
| jump_orbital_rc1_zip | 6 | 0 | 6,504/6,504 | 6,459/6,504 | 5,604/5,604 | 26.0 | 95.4 | 0.26° | 545 |
| jump_beefoween_b1 | 2 | 4 | 5,282/5,282 | 5,282/5,282 | 133/133 | 29.6 | 112.7 | 0.26° | 15 |
| jump_odyssey | 2 | 2 | 17,900/17,900 | 17,900/17,900 | 2,615/2,616 | 30.8 | 124.5 | 0.25° | 5 |
| jump_apex_b1 (two runners) | 0 | 1 | 29,749/29,749 | 29,735/29,749 | — | 29.8 | 96.8 | 0.25° | 65 |
| jump_diamant_rc5 (dr samuil first) | 6 | 7 | 17,792/17,792 | 17,790/17,792 | 718/722 | 31.5 | 123.8 | 0.26° | 29 |
| jump_pow | 4 | 2 | 25,089/25,089 | 25,084/25,089 | 2,938/2,939 | 28.9 | 98.5 | 0.26° | 405 |

### Diamant at 1:28.695

The first test uses Hass, bunny, müsli, newjuls, saayoo and dr samuil with zero offsets. V4 follows bunny at 1:25.73 and Hass at 1:27.66. At 1:28.695 Hass transfers between two corridors that look alike. The recorded positions are about 4,757 units apart. His recorded horizontal speed is 899 units/s before the transfer and 669 units/s after it. Bunny transfers about 0.21 seconds later and briefly disappears from this view.

Previously the replay held Hass still around the cut and each room got an independent camera angle. That produced a pause and a 96° yaw change. V4 continues short, aligned movements on each side using the recorded velocities. It checks for life changes, a significant speed loss and direction changes before estimating motion. The original recording stays intact.

`DroneTransition.ts` searches for a camera offset that works in both rooms. It checks each approach separately against the map and nearby runners, then blends the angles and field of view across the transfer. Position switches rooms at the original timestamp. If no safe match exists, V4 retains the separate shots. V3 is unchanged.

With the default Steady preset, the camera now moves about nine units from 1:28.68 to 1:28.69. The regression test samples immediately before and after the transfer and checks the runner-relative offset, pan, pitch, roll, zoom and reverse seeking. Both six-run lineups also check that the largest turn from 1:24 through 1:28.65 stays below 1° per 120 Hz sample.

### Other maps

On the three-runner Apex replay, Boshy lost the lead in a vertical shaft. Previously, the runners were already more than 520 units apart when the lead changed. The camera stayed on Boshy until his recorded reset at 106.22 seconds. The corrected shot follows Shanks at 91.96 seconds, then rubidus at 94.48 seconds, with no camera cut between 91 and 108 seconds. Follow player still shows a selected runner's own failed jumps and resets.

On Orbital the handoffs occurred around 0.72, 5.71, 20.56, 27.49, 41.58 and 46.62 seconds. Both sightlines were clear for 5,602 of the 5,604 paired samples. The largest camera step was 16.54 units, and the fastest turn at a handoff was 1.21° per sampled frame.

Compared with the previous V4, peak zoom dropped from 12.60° to 0.26° per sample on the Apex trio and from 7.38° to 0.26° on Orbital. On Pow, hanging ivy had trapped the camera for about 20 seconds. The greatest sampled distance to the leader fell from 11,678 to 658 units. In a separate Follow player check, Apex record 7376373 went from 15 cuts to one recorded transition at 161.70 seconds after accounting for stale snapshots.

To repeat the tests from PowerShell, start the viewer and cache the specified runs and maps first. Set the server address to the port your viewer is using. The first command runs the synthetic checks without a server, including ties across 100 synthetic slots, offsets, moving obstacles, seeking, thresholds and a recorded teleport.

```powershell
npm.cmd --prefix web run check:drone
$env:SYNCVIEW_SERVER = 'http://127.0.0.1:47200'
npm.cmd --prefix web run check:drone -- --race tempus-8901286 tempus-8901199 tempus-8900861 tempus-8900178 tempus-8900684 tempus-8899992
npm.cmd --prefix web run check:drone -- --race tempus-8901286 tempus-8901199 tempus-8899992 tempus-8900861 tempus-8899964 tempus-8900178
npm.cmd --prefix web run check:drone -- --race tempus-8901286 tempus-8901199 tempus-8899992 tempus-8900861
npm.cmd --prefix web run check:drone -- --race tempus-8899992 tempus-8899964 tempus-8900178
npm.cmd --prefix web run check:drone -- --race tempus-8631285 tempus-7801622
npm.cmd --prefix web run check:drone -- --race tempus-8834382 tempus-8834954 tempus-8835433
npm.cmd --prefix web run check:drone -- --race tempus-8882952 tempus-8880173 tempus-8881987
npm.cmd --prefix web run check:drone -- --race tempus-8719789 tempus-8642262
npm.cmd --prefix web run check:drone -- --race tempus-8679179 tempus-7760772 tempus-8770514
npm.cmd --prefix web run check:drone -- --race tempus-8899992 tempus-8900861 tempus-8901199 tempus-8901286
npm.cmd --prefix web run check:drone -- --race tempus-7915935 tempus-8407988 tempus-8437924 tempus-8655612 tempus-8846439
```

The synthetic 100-slot check covers subject selection and the nearby runner list. It does not measure rendering performance with 100 distinct demos.
