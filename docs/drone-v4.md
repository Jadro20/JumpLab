# Auto Drone V4

Open **Shared Race → Drone → v4**. V3 is still the default for new profiles. Existing version choices, V3 presets and run sections stay saved. V4 has its own tracking preferences and uses the stock Cinematic, Tight or Wide framing preset with your follow distance and dynamic FOV settings.

## Choose a subject

- **Follow player** plans for the selected runner alone. Other ghosts stay visible but have no influence on the flight. Click a runner's Drone icon or press their number key to pin them. The number keys work for slots 1–9.
- **First place** uses the loaded runs on the same map, zone type and zone number as the selected runner. It follows the estimated leader and considers nearby runners when planning clearance. A single eligible recording falls back to tracking that runner.
- **Frame two close runners** lets First place include a nearby rival. Turning it off keeps leader changes and avoidance enabled. The first name in the dock identifies the tracked runner. The second name marks a planned paired shot. The input, speed and shot displays follow the tracked runner.

Wait for **Planning** to finish before recording. The initial solve uses a live follow camera while the worker calculates the route. Edits to the same race keep the previous flight until the replacement is ready. Changing the roster or a Sync Lab offset triggers a new plan. For an uninterrupted drone shot, leave Rocket POV off and reset manual orbit nudges.

## Adjust the shot

Expand **Race settings & path** in the Drone dock or open **Settings → Camera → Drone**. Move the sliders and press **Apply**. **Restore race defaults** resets all three values and enables paired shots. It leaves First place selected.

| Control | Default | Range | Effect |
| --- | ---: | ---: | --- |
| Confirm lead | 0.30 s | 0–1.50 s | Raise to ignore more short overtakes. Lower for quicker handoffs. |
| Max pace gap | 0.35 s | 0.05–2.00 s | Largest estimated time difference along the course for a paired shot. |
| Max distance | 300 units | 64–640 units | Maximum 3D separation between the two runners in Source units. |

Both thresholds must pass for a paired shot. The camera checks sightlines and framing, then gives the leader priority in a tight bend. Use **Show planned path** and switch to **Free** to inspect the cyan flight line. V3 and V4 share the path visibility toggle. V3's custom shot weights and per-run section edits remain V3 features.

## How the planner works

1. **Align replays.** The worker samples each track at its start tick plus the shared playhead and that slot's Sync Lab offset. It uses the earliest aligned finisher as the reference route. The existing spatial comparison in `RunAnalytics.ts` estimates when that runner passed each competitor’s current position. This estimates course progress even when someone takes a longer line.
2. **Confirm handoffs.** A challenger needs a lead of at least 35 ms for the confirmation interval. The director checks the upcoming replay to see if the lead lasts. Normally it waits for the interval to finish and a shared sightline within 520 units. If the current leader falls away fast, it can start the handoff earlier and accept a wider view up to 800 units apart while the runners separate. The wider range is for switching subjects only. Your two-runner framing limits still apply. At the finish it favors the first aligned finisher without the confirmation delay. A tie keeps the current subject during the race. Very different routes, repeated rooms or incompatible recordings can make the estimate unreliable or delay a switch.
3. **Plan one continuous flight.** `DroneRace.ts` supplies the subject timeline, nearby moving bodies, selected partner and exact recording cuts. The route solver checks a 24-unit camera sphere against the BSP and penalizes close approaches to moving runners along the flight. Around an overtake it samples extra views around the midpoint of the two runners and disfavors looking in opposite directions. A pass cannot create a new cut. Recorded teleports, life changes and gaps can.
4. **Control speed and aim.** The worker checks both edges of smoothing edits, samples the flight at up to 24 subdivisions per knot interval and shortens the timing filter near other bodies. `DroneAim.ts` fits the view in replay time after the camera speed is adjusted. It anticipates wider framing and smooths both directions in time. The renderer checks the actual leader's body and viewport again at fractional ticks. Very narrow viewports, manual orbit and Rocket POV can change the final framing.
5. **Seek deterministically.** Focus, partner and camera poses are indexed by replay time. Rewinding or exporting the same tick uses the same solved flight. Collision and line-of-sight checks use the map mesh and inferred crossed doors. Tight geometry can still hide a runner briefly. A body inside the screen rectangle can be behind a wall.

## Replay checks

Measured from the start to the first finish at 120 samples per second, 16:9, Cinematic, 1× distance, 90° base FOV and default race settings. The tests project the eight corners of each body box and check torso sightlines independently. Distances are minimum sampled camera-center distances in Source units. These figures describe the tested replays only.

| Map | Handoffs | Recorded cuts | Leader in frame | Clear leader sightline | Both fit during paired shots | Nearest wall | Nearest runner |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| jump_orbital_rc1_zip | 6 | 0 | 6,504/6,504 | 6,455/6,504 | 5,448/5,448 | 25.2 | 86.1 |
| jump_beefoween_b1 | 2 | 4 | 5,282/5,282 | 5,282/5,282 | 149/149 | 26.1 | 83.7 |
| jump_odyssey | 2 | 2 | 17,900/17,900 | 17,899/17,900 | 2,669/2,670 | 28.9 | 94.3 |
| jump_apex_b1 | 0 | 1 | 29,749/29,749 | 29,740/29,749 | 27/27 | 28.0 | 94.4 |
| jump_apex_b1 (rubidus, Boshy, Shanks) | 8 | 2 | 31,106/31,106 | 31,083/31,106 | 1,746/1,747 | 26.7 | 93.6 |

On the three-runner Apex replay, Boshy lost the lead in a vertical shaft. Previously, the runners were already more than 520 units apart when the lead changed. The camera stayed on Boshy until his recorded reset at 106.22 seconds. The corrected shot follows Shanks at 91.96 seconds, then rubidus at 94.48 seconds, with no camera cut between 91 and 108 seconds. Follow player still shows a selected runner's own failed jumps and resets.

On Orbital the handoffs occurred around 0.72, 5.71, 20.56, 27.49, 41.58 and 46.62 seconds. Both sightlines were clear for 5,447 of the 5,448 paired samples. The largest camera step was 14.2 units, and the fastest turn at a handoff was 1.11° per sampled frame. The Beefoween test caught a view reversal when the camera flew between runners. Adding extra viewpoints around the pass reduced the largest handoff turn from about 106° to 0.81° per sampled frame.

To repeat the tests from PowerShell, start the viewer and cache the specified runs and maps first. Set the server address to the port your viewer is using. The first command runs the synthetic checks without a server, including ties across 100 synthetic slots, offsets, moving obstacles, seeking, thresholds and a recorded teleport.

```powershell
npm.cmd --prefix web run check:drone
$env:SYNCVIEW_SERVER = 'http://127.0.0.1:47200'
npm.cmd --prefix web run check:drone -- --race tempus-8631285 tempus-7801622
npm.cmd --prefix web run check:drone -- --race tempus-8834382 tempus-8834954 tempus-8835433
npm.cmd --prefix web run check:drone -- --race tempus-8882952 tempus-8880173 tempus-8881987
npm.cmd --prefix web run check:drone -- --race tempus-8719789 tempus-8642262
npm.cmd --prefix web run check:drone -- --race tempus-8679179 tempus-7760772 tempus-8770514
```

The synthetic 100-slot check covers subject selection and the nearby runner list. It does not measure rendering performance with 100 distinct demos.
