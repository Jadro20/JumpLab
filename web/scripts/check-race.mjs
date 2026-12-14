import assert from 'node:assert/strict';

export async function raceChecks(vite, inFrame, args) {
  const { directRace, raceFrameAt, crowdClearance, DEFAULT_DRONE_V4, readDroneV4 } = await vite.ssrLoadModule('/src/engine/DroneRace.ts');
  const { RunTrack, createEmptySample } = await vite.ssrLoadModule('/src/engine/RunTrack.ts');
  const { isV4Foliage, movingTeleport, sampleV4Motion, v4MotionTrack, v4WallCost } = await vite.ssrLoadModule('/src/engine/DroneMotion.ts');
  const { BspCollider, TRI_COLLIDE, createClosestPointHit } = await vite.ssrLoadModule('/src/engine/BspCollider.ts');
  const { frameDronePlayer, widenForPartner } = await vite.ssrLoadModule('/src/engine/DroneFraming.ts');
  const { solveDroneTrack, extractDroneTrackInput, evaluateDroneTrack, createDronePose } = await vite.ssrLoadModule('/src/engine/DroneCamera.ts');
  const { matchRoomShots } = await vite.ssrLoadModule('/src/engine/DroneTransition.ts');
  const { solveV4Aim, v4Angle } = await vite.ssrLoadModule('/src/engine/DroneAim.ts');
  const { repairDroneFlight } = await vite.ssrLoadModule('/src/engine/DroneFlightPath.ts');
  const { resolveV3Tuning } = await vite.ssrLoadModule('/src/engine/DroneV3.ts');
  const config = { version: 'v4', preset: 'cinematic', distanceScale: 1, baseFov: 90, dynamicFov: true };
  const options = { ...DEFAULT_DRONE_V4, mode: 'leader' };
  const pose = createDronePose();
  const nearest = createClosestPointHit();
  if (!args) {
    const make = (slot, end, position) => {
      const col = fn => Float32Array.from({ length: 241 }, (_, i) => fn(i));
      return {
        slot, offset: 0,
        metadata: { runId: String(slot), runStartTick: 0, runEndTick: end, tickRate: 20, durationSeconds: end / 20 },
        track: {
          tickRate: 20, ticks: Int32Array.from({ length: 241 }, (_, i) => i),
          flags: new Uint32Array(241).fill(64), originX: col(position), originY: col(() => slot * 14),
          originZ: col(() => 0), velX: col(() => 300), velY: col(() => 0), velZ: col(() => 0),
          viewOffsetZ: col(() => 68), eyeYaw: col(() => 0),
        },
      };
    };
    const a = make(0, 200, i => 15 * i);
    // Frozen STV positions followed by a large catch-up step shouldn't split the shot.
    const frozen = make(0, 200, i => 105 * (i - i % 3));
    frozen.track.velX.fill(0);
    const original = frozen.track.originX.slice();
    const repaired = v4MotionTrack(frozen.track);
    assert.equal(repaired.originX[1], 105);
    const ghost = createEmptySample();
    sampleV4Motion(frozen.track, 1.5, ghost);
    assert.equal(ghost.originX, 157.5);
    assert.equal(solveDroneTrack(frozen.track, null, config).metrics.segmentCount, 1);
    assert.equal(directRace([frozen, { ...frozen, slot: 1 }], options, null).cuts.some(Boolean), false);
    assert.deepEqual(frozen.track.originX, original, 'recorded positions are immutable');
    const death = make(0, 200, i => 105 * (i - i % 3));
    death.track.flags[2] = 0;
    assert.equal(v4MotionTrack(death.track).originX[1], 0);
    assert.ok(isV4Foliage({name: 'ivy01elandi', translucent: true}));
    assert.ok(!isV4Foliage({name: 'glass', translucent: true}));
    assert.ok(!isV4Foliage({name: 'ivy01elandi', translucent: false}));
    assert.equal(readDroneV4({motion: 'unknown'}).motion, 'steady');
    assert.equal(readDroneV4({minShotSec: 8}).minShotSec, 4);
    const wall = d => v4WallCost(d, { wallWeight: 450, wallBuffer: 120 });
    assert.equal(wall(121), 0);
    assert.equal(wall(120), 0);
    assert.ok(wall(32) - wall(48) > 3 * (wall(64) - wall(80)), 'steeper penalty near a wall');
    assert.ok(wall(24) > 100 * wall(25), 'contact retains a hard penalty');
    assert.equal(v4WallCost(34, { wallWeight: 450, wallBuffer: 32 }), 0, 'duct relaxes the buffer');
    const b = make(1, 210, i => 15 * i + (i < 25 ? i * 4 : i < 80 ? 100 : Math.max(-150, 100 - 5 * (i - 80))));
    const race = directRace([a, b], options, null);
    const flight = solveDroneTrack(race.input, null, config, race);
    const solo = solveDroneTrack(a.track, null, config);
    assert.equal(solo.focus, undefined);
    assert.equal(solo.partner, undefined);
    assert.equal(flight.focus[raceFrameAt(flight, 43)], 1);
    assert.equal(flight.focus[raceFrameAt(flight, 175)], 0);
    assert.equal(flight.focus.at(-1), 0);
    assert.equal(flight.metrics.segmentCount, 1);
    assert.equal(flight.partner[43], 0);
    for (const tick of [43.25, 115, 98.45, 28.5]) {
      evaluateDroneTrack(flight, tick, pose);
      for (const r of [a, b]) {
        const {originX} = r.track;
        const x = originX[Math.floor(tick)] + (tick % 1) * (originX[Math.ceil(tick)] - originX[Math.floor(tick)]);
        assert.ok(inFrame(pose, 16 / 9, x, 0, -r.slot * 14, 76), 'both bodies fit around the handoff');
      }
    }
    const disabled = directRace([a, b], { ...options, pair: false }, null);
    assert.ok(disabled.frames.every(f => !f.partner));
    assert.deepEqual(disabled.focus, race.focus);
    assert.ok(disabled.frames[43].others.length, 'single-subject leader still avoids the pack');
    const sprint = make(1, 210, i => 15 * i + (i >= 20 && i < 31 ? 60 : -30));
    const brief = directRace([a, sprint], { ...options, holdSec: 1.5 }, null);
    assert.ok(brief.focus.every(slot => slot === 0), 'ignore a brief lead');
    const held = directRace([a, sprint], { ...options, holdSec: 0 }, null);
    const quick = directRace([a, sprint], { ...options, holdSec: 0, minShotSec: 0 }, null);
    assert.ok(held.focus.includes(1));
    assert.equal(quick.focus[35], 0, 'allow a quick return when the shot delay is off');
    assert.equal(held.focus[35], 1, 'keep the new subject during the minimum shot');
    assert.equal(held.focus[50], 0, 'return to the leader after the minimum shot');
    // Two lines up a shaft. The first runner falls away before the normal
    // confirmation delay expires, then resets while the leader continues.
    const fall = make(0, 215, i => i < 60 ? 15 * i + 120 : i < 84 ? 1020 - 60 * (i - 60) : 15 * i - 700);
    fall.track.originY.fill(570);
    const pass = make(1, 200, i => 15 * i);
    const shaft = directRace([fall, pass], options, null);
    assert.equal(shaft.focus[56], 0);
    assert.equal(shaft.focus[70], 1, 'leave the falling runner before the reset');
    assert.equal(shaft.cuts[84], 0, 'a trailing reset must not cut the camera');
    const pack = directRace(Array.from({ length: 100 }, (_, slot) => ({ ...a, slot })), options, null);
    assert.ok(pack.focus.every(i => i === 0), 'ties keep the same leader');
    assert.equal(pack.frames[42].others.length, 99);
    const narrow = directRace([a, b], { ...options, separation: 64 }, null);
    assert.ok(!narrow.frames[43].partner);
    const gap = directRace([a, b], { ...options, gapSec: 0.1 }, null);
    assert.ok(!gap.frames[43].partner);
    const shifted = directRace([a, { ...b, offset: 22 }], options, null);
    assert.equal(shifted.focus.at(-1), 1);
    const teleport = make(0, 200, i => i * 15 + (i >= 95 ? 1850 : 0));
    assert.ok(movingTeleport(teleport.track, 94, 95));
    sampleV4Motion(teleport.track, 94.25, ghost);
    assert.equal(ghost.originX, 94.25 * 15, 'keep moving in first room');
    sampleV4Motion(teleport.track, 94.75, ghost);
    assert.equal(ghost.originX, 1850 + 94.75 * 15, 'keep moving in second room');
    const reset = make(0, 200, i => i * 15 + (i >= 95 ? 1850 : 0));
    reset.track.velX[95] = 0;
    assert.ok(!movingTeleport(reset.track, 94, 95), 'stopped runner is not a moving transfer');
    reset.track.velX[95] = -300;
    assert.ok(!movingTeleport(reset.track, 94, 95), 'reversed motion');
    reset.track.velX[95] = 300;
    reset.track.flags[95] = 0;
    assert.ok(!movingTeleport(reset.track, 94, 95), 'life boundary');
    const cut = directRace([teleport, { ...teleport, slot: 1 }], options, null);
    assert.equal(cut.cuts.reduce((x, y) => x + y), 1);
    assert.equal(cut.cuts[95], 1);
    const staggered = directRace([{ ...teleport, offset: 0.5 }, { ...teleport, slot: 1, offset: 0.5 }], options, null);
    const split = solveDroneTrack(staggered.input, null, config, staggered);
    evaluateDroneTrack(split, 93.9, pose);
    const before = pose.x;
    evaluateDroneTrack(split, 94, pose);
    assert.ok(pose.x - before > 1000, 'cut at the exact recorded transition');
    assert.equal(crowdClearance({ others: [{ from: [0, -20, 0], to: [0, 20, 0] }] }, [-50,0,0], [50,0,0]), 0);
    assert.deepEqual(readDroneV4({ mode: 'unknown', pair: null, gapSec: NaN }), DEFAULT_DRONE_V4);

    // Helper to build a real RunTrack via SYNR binary decode.
    const encodeRunTrack = (metadata, cols) => {
      const n = cols.ticks.length;
      const rate = metadata.tickRate || 200 / 3;
      const json = new TextEncoder().encode(JSON.stringify({
        runId: 'test', source: 'test', recordId: null, demoId: null, playerName: 'test', steamId: '',
        playerClass: 'soldier', mapName: 'test', zoneType: 'map', zoneIndex: 1, tickRate: rate,
        startTick: cols.ticks[0], endTick: cols.ticks[n - 1], runStartTick: cols.ticks[0], runEndTick: cols.ticks[n - 1],
        durationSeconds: (cols.ticks[n - 1] - cols.ticks[0]) / rate,
        isPovDemo: false, tickCount: n, projectileCount: 0, ...metadata,
      }));
      const pad4 = k => (4 - (k % 4)) % 4;
      const u16Bytes = n * 2 + pad4(n * 2);
      const total = 32 + json.length + pad4(json.length) + 11 * n * 4 + 3 * u16Bytes;
      const buf = new ArrayBuffer(total);
      const view = new DataView(buf);
      for (let i = 0; i < 4; i++) view.setUint8(i, 'SYNR'.charCodeAt(i));
      view.setUint32(4, 1, true);
      view.setUint32(8, json.length, true);
      view.setUint32(12, n, true);
      new Uint8Array(buf, 32, json.length).set(json);
      let off = 32 + json.length + pad4(json.length);
      const putI32 = arr => { new Int32Array(buf, off, n).set(arr); off += n * 4; };
      const putF32 = arr => { new Float32Array(buf, off, n).set(arr); off += n * 4; };
      const putU32 = arr => { new Uint32Array(buf, off, n).set(arr); off += n * 4; };
      const putU16 = val => { new Uint16Array(buf, off, n).fill(val); off += u16Bytes; };
      putI32(cols.ticks);
      putF32(cols.originX); putF32(cols.originY); putF32(cols.originZ);
      putF32(new Float32Array(n)); putF32(cols.eyeYaw);
      putF32(cols.velX); putF32(cols.velY); putF32(cols.velZ);
      putF32(cols.viewOffsetZ);
      putU32(cols.flags);
      putU16(200); putU16(4); putU16(1);
      return RunTrack.decode(buf);
    };

    // 1. No backwards ghost snap across ticks[b] after a repaired stale STV burst (800 u/s, 3 held snapshots).
    {
      const rate = 200 / 3, n = 20;
      const ticks = Int32Array.from({ length: n }, (_, i) => i * 3); // 0.045s STV steps -> 36u/step at 800 u/s
      const originX = Float32Array.from({ length: n }, (_, i) => (i >= 6 && i <= 8 ? 6 : i) * 36);
      const zeros = new Float32Array(n);
      const burstTrack = encodeRunTrack({ tickRate: rate, isPovDemo: false }, {
        ticks, originX, originY: zeros, originZ: zeros,
        velX: new Float32Array(n).fill(800), velY: zeros, velZ: zeros,
        viewOffsetZ: new Float32Array(n).fill(68), eyeYaw: zeros, flags: new Uint32Array(n).fill(64),
      });
      // Memoization check: extractDroneTrackInput returns the exact same cached wrapper per RunTrack.
      const burstInput = extractDroneTrackInput(burstTrack);
      assert.strictEqual(extractDroneTrackInput(burstTrack), burstInput, 'extractDroneTrackInput is memoized');
      // Confirm raw stabilizeDroneOrigin alone would shift ticks[9] forward and snap backwards.
      const rawAtPlus = createEmptySample();
      burstTrack.sampleAtDemoTick(ticks[9] + 0.01, rawAtPlus);
      burstTrack.stabilizeDroneOrigin(ticks[9] + 0.01, rawAtPlus);
      assert.ok(rawAtPlus.originX < originX[9] - 10, 'raw stabilizeDroneOrigin shifts catch-up knot forward');
      // Full V4 pipeline: sampleAtDemoTick -> stabilizeDroneOrigin -> sampleV4Motion must be strictly forward.
      const sampleAt = t => {
        const s = createEmptySample();
        burstTrack.sampleAtDemoTick(t, s);
        burstTrack.stabilizeDroneOrigin(t, s);
        sampleV4Motion(burstInput, t, s);
        return s.originX;
      };
      const beforeEnd = sampleAt(ticks[9] - 0.01);
      const atEnd = sampleAt(ticks[9]);
      const afterEnd = sampleAt(ticks[9] + 0.01);
      assert.ok(atEnd > beforeEnd && afterEnd > atEnd, 'zero backwards ghost snap across ticks[b]');
      assert.ok(Math.abs(beforeEnd - (originX[9] - 800 * 0.01 / rate)) < 0.2);
      assert.ok(Math.abs(afterEnd - (originX[9] + 800 * 0.01 / rate)) < 0.2);
      let prevX = -Infinity;
      for (let t = ticks[5]; t <= ticks[12]; t += 0.25) {
        const x = sampleAt(t);
        assert.ok(x >= prevX - 1e-6, `monotonic ghost motion at tick ${t}`);
        prevX = x;
      }
    }

    // 2. movingTeleport consistency across raw 20 Hz STV (>1,920 u/s) and bracketed RacePlan.
    {
      const rate = 200 / 3, n = 80;
      const ticks = Int32Array.from({ length: n }, (_, i) => i * 3); // 0.045s (~22 Hz STV)
      const originX = Float32Array.from({ length: n }, (_, i) => i * 108 + (i >= 40 ? 2400 : 0)); // 2,400 u/s
      const zeros = new Float32Array(n);
      const fastTrack = {
        tickRate: rate, ticks, originX, originY: zeros, originZ: zeros,
        velX: new Float32Array(n).fill(2400), velY: zeros, velZ: zeros,
        viewOffsetZ: new Float32Array(n).fill(68), eyeYaw: zeros, flags: new Uint32Array(n).fill(64),
      };
      assert.ok(movingTeleport(fastTrack, 39, 40), '2,400 u/s on 20 Hz STV is a moving teleport');
      const g = createEmptySample();
      sampleV4Motion(fastTrack, ticks[39] + 1, g);
      assert.ok(Math.abs(g.originX - (originX[39] + 2400 / rate)) < 0.1, 'pre-teleport extrapolates at 2,400 u/s');
      sampleV4Motion(fastTrack, ticks[40] - 1, g);
      assert.ok(Math.abs(g.originX - (originX[40] - 2400 / rate)) < 0.1, 'post-teleport extrapolates at 2,400 u/s');
      const fastEntry = {
        slot: 0, offset: 0,
        metadata: { runId: 'fast', runStartTick: 0, runEndTick: ticks[n - 1], tickRate: rate, durationSeconds: ticks[n - 1] / rate },
        track: fastTrack,
      };
      const fastRace = directRace([fastEntry, { ...fastEntry, slot: 1 }], options, null);
      const cutIdx = fastRace.cuts.findIndex(Boolean);
      assert.ok(cutIdx > 0 && fastRace.movingCuts[cutIdx] === 1, 'RacePlan marks 2,400 u/s STV cut as moving');
      // Wide gap where raw movingTeleport is false (>0.1s) must stay false in RacePlan and DroneTransition.
      const wideTicks = ticks.slice();
      for (let i = 40; i < n; i++) wideTicks[i] += 6; // gap at (39, 40) becomes 9 ticks = 0.135s > 0.1s
      const wideTrack = { ...fastTrack, ticks: wideTicks };
      assert.ok(!movingTeleport(wideTrack, 39, 40), '0.135s gap is not a moving teleport');
      const wideEntry = { ...fastEntry, track: wideTrack, metadata: { ...fastEntry.metadata, runEndTick: wideTicks[n - 1] } };
      const wideRace = directRace([wideEntry, { ...wideEntry, slot: 1 }], options, null);
      const wideCutIdx = wideRace.cuts.findIndex(Boolean);
      assert.ok(wideCutIdx > 0 && wideRace.movingCuts[wideCutIdx] === 0, 'RacePlan agrees when raw movingTeleport is false');
      // Verify matchRoomShots honours race.movingCuts (matches fastRace, skips wideRace).
      const roomBox = BspCollider.build({
        positions: Float32Array.from([-50000, -5000, -50000, 50000, -5000, -50000, 50000, -5000, 50000, -50000, -5000, 50000]),
        indices: Uint32Array.from([0, 1, 2, 0, 2, 3]),
        meshGroups: [{ materialId: 0, indexOffset: 0, indexCount: 6 }], materials: [],
        boundsMinThree: [-50000, -5000, -50000], boundsMaxThree: [50000, 5000, 50000],
      });
      const fastPlan = solveDroneTrack(fastRace.input, roomBox, config, fastRace);
      assert.ok(fastPlan.roomVelocity?.[cutIdx - 1] && fastPlan.roomVelocity?.[cutIdx], 'matchRoomShots matches 2,400 u/s STV teleport');
      const widePlan = solveDroneTrack(wideRace.input, roomBox, config, wideRace);
      assert.ok(!widePlan.roomVelocity?.[wideCutIdx], 'matchRoomShots skips wide-gap cut rejected by raw movingTeleport');
    }

    // 3. sampleV4Motion extrapolates using repaired data.track (not raw input) on movingTeleport.
    {
      const rate = 20, n = 30;
      const ticks = Int32Array.from({ length: n }, (_, i) => i);
      const originX = Float32Array.from({ length: n }, (_, i) => {
        if (i < 15) return i * 30; // 600 u/s
        if (i < 18) return 2450; // post-teleport stale STV hold for 3 snapshots (15, 16, 17)
        return 2450 + (i - 15) * 30; // catches up to 2540 at i=18, then 600 u/s
      });
      const velX = new Float32Array(n).fill(600);
      velX[15] = 0; velX[16] = 0; velX[17] = 0; // raw velocity is stale zero right after teleport
      const zeros = new Float32Array(n);
      const tr = {
        tickRate: rate, ticks, originX, originY: zeros, originZ: zeros,
        velX, velY: zeros, velZ: zeros,
        viewOffsetZ: new Float32Array(n).fill(68), eyeYaw: zeros, flags: new Uint32Array(n).fill(64),
      };
      assert.ok(!movingTeleport(tr, 14, 15), 'raw post-teleport velocity is zero');
      const rep = v4MotionTrack(tr);
      assert.ok(movingTeleport(rep, 14, 15), 'repaired post-teleport velocity restores movingTeleport');
      const g = createEmptySample();
      sampleV4Motion(tr, 14.75, g);
      assert.ok(Math.abs(g.originX - (2450 - 0.25 * 30)) < 0.01, 'sampleV4Motion uses repaired data.track velocity on movingTeleport');
    }

    // 4. Genuine 0.18s stand-still pause on a platform before launching 12+ units is NOT smeared.
    {
      const rate = 200 / 3, n = 20;
      const ticks = Int32Array.from({ length: n }, (_, i) => i * 3); // 0.045s per step -> 4 steps = 0.18s
      const zeros = new Float32Array(n);
      // 4a: Stand still 0.18s (indices 0..4 at x=0), then step/launch 18u at i=5 and continue at 400 u/s.
      const walkOffX = Float32Array.from({ length: n }, (_, i) => i <= 4 ? 0 : (i - 4) * 18);
      const walkOff = {
        tickRate: rate, ticks: ticks.slice(), originX: walkOffX, originY: zeros, originZ: zeros,
        velX: Float32Array.from({ length: n }, (_, i) => i <= 4 ? 0 : 400), velY: zeros, velZ: zeros,
        viewOffsetZ: new Float32Array(n).fill(68), eyeYaw: zeros, flags: new Uint32Array(n).fill(64),
      };
      const walkRepaired = v4MotionTrack(walkOff);
      assert.deepEqual(walkRepaired.originX.slice(0, 5), Float32Array.of(0, 0, 0, 0, 0), '0.18s standstill before walk-off is not smeared');
      // 4b: Stand still 0.18s then rocket-jump launch (16u launch step -> 120u/step flight).
      const rjX = Float32Array.from({ length: n }, (_, i) => i <= 4 ? 0 : i === 5 ? 16 : 16 + (i - 5) * 120);
      const rj = { ...walkOff, ticks: ticks.slice(), originX: rjX };
      assert.deepEqual(v4MotionTrack(rj).originX.slice(0, 5), Float32Array.of(0, 0, 0, 0, 0), '0.18s standstill before rocket launch is not smeared');
      // 4c: Walk -> genuine 0.18s pause -> resume walking in same direction.
      const midPauseX = Float32Array.from({ length: n }, (_, i) => i < 4 ? i * 18 : i <= 8 ? 54 : 54 + (i - 8) * 18);
      const midPause = { ...walkOff, ticks: ticks.slice(), originX: midPauseX };
      assert.deepEqual(v4MotionTrack(midPause).originX.slice(4, 9), Float32Array.of(54, 54, 54, 54, 54), '0.18s mid-run pause is not smeared');
    }

    // 5. directRace() respects negative and positive Sync Lab offsets in start and end.
    {
      const negOffset = directRace([a, { ...b, offset: -40 }], options, null);
      assert.ok(negOffset.input.ticks.at(-1) >= 280, 'negative offset extends race end instead of truncating');
      const posOffset = directRace([a, { ...b, offset: 40 }], options, null);
      assert.ok(posOffset.input.ticks[0] <= -40, 'positive offset extends race start instead of truncating');
    }

    // 6. DroneTransition back-to-back moving teleports never overwrite the first outer join.
    {
      const rate = 200 / 3;
      // Mixed 3/4-tick STV grid so ticks[a2] - 0.85*rate > previousEnd while stepping back hits <= previousEnd.
      const ticksArr = [0];
      for (let i = 1; i < 120; i++) ticksArr.push(ticksArr[i - 1] + (i % 2 ? 3 : 4));
      const n = ticksArr.length;
      const ticks = Int32Array.from(ticksArr);
      const tp1 = 30, tp2 = 65; // tp1 at tick 105, post1 (0.85s = 56.67t) ends at index 47 (tick 164); tp2 a2=64 (tick 224): 224 - 56.67 = 167.33 > 164, yet discrete step lands on tick 164 <= previousEnd!
      const originX = Float32Array.from({ length: n }, (_, i) => ticks[i] * 12 + (i >= tp1 ? 2000 : 0) + (i >= tp2 ? 2000 : 0));
      const zeros = new Float32Array(n);
      const tr = {
        tickRate: rate, ticks, originX, originY: zeros, originZ: zeros,
        velX: new Float32Array(n).fill(800), velY: zeros, velZ: zeros,
        viewOffsetZ: new Float32Array(n).fill(68), eyeYaw: zeros, flags: new Uint32Array(n).fill(64),
      };
      const segId = Uint16Array.from({ length: n }, (_, i) => i < tp1 ? 0 : i < tp2 ? 1 : 2);
      const x = Float32Array.from({ length: n }, (_, i) => originX[i] - 200);
      const y = Float32Array.from({ length: n }, (_, i) => i < tp1 ? 90 : i < tp2 ? 130 : 90);
      const z = Float32Array.from({ length: n }, (_, i) => i < tp1 ? 40 : i < tp2 ? -60 : 40);
      const planStub = {
        startTick: ticks[0], tickCount: n, ticks, x, y, z,
        yaw: new Float32Array(n), pitch: new Float32Array(n), roll: new Float32Array(n),
        fov: new Float32Array(n).fill(90), segId, smoothEdges: new Uint8Array(n).fill(1),
        metrics: { openPct: 100, losPct: 100, inFovPct: 100, outOfFovCount: 0, maxOcclusionSec: 0,
          maxAngularVelDeg: 0, p99AngularVelDeg: 0, wallclimbTicks: 0, segmentCount: 3, solveMs: 0 },
      };
      const openFloor = BspCollider.build({
        positions: Float32Array.from([-50000, -5000, -50000, 50000, -5000, -50000, 50000, -5000, 50000, -50000, -5000, 50000]),
        indices: Uint32Array.from([0, 1, 2, 0, 2, 3]),
        meshGroups: [{ materialId: 0, indexOffset: 0, indexCount: 6 }], materials: [],
        boundsMinThree: [-50000, -5000, -50000], boundsMaxThree: [50000, 5000, 50000],
      });
      // First run with only tp1 to capture tp1's post-cut path and outer join knot.
      const singlePlan = { ...planStub, x: x.slice(), y: y.slice(), z: z.slice(),
        yaw: planStub.yaw.slice(), pitch: planStub.pitch.slice(), roll: planStub.roll.slice(),
        smoothEdges: planStub.smoothEdges.slice(), segId: Uint16Array.from({ length: n }, (_, i) => i < tp1 ? 0 : 1) };
      const singleTr = { ...tr, originX: Float32Array.from({ length: n }, (_, i) => ticks[i] * 12 + (i >= tp1 ? 2000 : 0)) };
      singlePlan.x = Float32Array.from({ length: n }, (_, i) => singleTr.originX[i] - 200);
      const m1 = matchRoomShots(singlePlan, singleTr, openFloor);
      assert.equal(m1[tp1], 1, 'first teleport matches');
      let outer1 = tp1;
      while (outer1 + 1 < n && ticks[outer1] - ticks[tp1] < 0.85 * rate) outer1++;
      // Now run with BOTH tp1 and tp2: tp1's edited knots & outer join must remain completely untouched.
      const m2 = matchRoomShots(planStub, tr, openFloor);
      assert.equal(m2[tp1], 1);
      assert.equal(m2[tp2], 1, 'second teleport still matches by stepping down duration');
      for (let i = tp1; i <= outer1 + 1; i++) {
        assert.ok(Math.abs(planStub.x[i] - singlePlan.x[i]) < 1e-4 &&
          Math.abs(planStub.y[i] - singlePlan.y[i]) < 1e-4 &&
          Math.abs(planStub.z[i] - singlePlan.z[i]) < 1e-4, `tp2 must not overwrite tp1 post or outer join at ${i}`);
      }
    }

    // 7. DroneAim & DroneCamera guards: v4Angle zero-span, boundary matched cut, and 2*pi unwrap across matched cut.
    {
      const dupTicks = Int32Array.of(10, 10, 20, 20);
      const vals = Float32Array.of(0, 1, 2, 3);
      const ang = v4Angle(vals, dupTicks, 0, 1, 2, 3, 0.5);
      assert.ok(Number.isFinite(ang) && Math.abs(ang - 1.5) < 1e-6, 'v4Angle guards zero tick span');
      // Boundary matched cut at i1=0, i2=1 must not read out-of-bounds indices (-1 or N).
      const edgePlan = {
        startTick: 0, tickCount: 2, ticks: Int32Array.of(0, 4),
        x: Float32Array.of(0, 2000), y: Float32Array.of(80, 80), z: Float32Array.of(200, 200),
        yaw: Float32Array.of(0.1, 0.2), pitch: Float32Array.of(-0.1, -0.1), roll: Float32Array.of(0, 0),
        fov: Float32Array.of(90, 90), segId: Uint16Array.of(0, 1),
        roomVelocity: { 0: [10, 0, 0], 1: [10, 0, 0] },
        metrics: { openPct: 100, losPct: 100, inFovPct: 100, outOfFovCount: 0, maxOcclusionSec: 0,
          maxAngularVelDeg: 0, p99AngularVelDeg: 0, wallclimbTicks: 0, segmentCount: 2, solveMs: 0 },
      };
      evaluateDroneTrack(edgePlan, 1, pose);
      assert.ok(Number.isFinite(pose.yaw) && Number.isFinite(pose.pitch), 'boundary matched cut clamps i1-1 / i2+1');
      // Unwrap 2*pi wrap across a matched cut before fitLens() samples across the seam.
      const mN = 20, mCut = 10;
      const mTicks = Int32Array.from({ length: mN }, (_, i) => i * 3);
      const mOrigX = Float32Array.from({ length: mN }, (_, i) => i * 24 + (i >= mCut ? 1200 : 0));
      const mZeros = new Float32Array(mN);
      const mInput = {
        tickRate: 200 / 3, ticks: mTicks, originX: mOrigX, originY: mZeros, originZ: mZeros,
        velX: new Float32Array(mN).fill(533), velY: mZeros, velZ: mZeros,
        viewOffsetZ: new Float32Array(mN).fill(68), eyeYaw: mZeros, flags: new Uint32Array(mN).fill(64),
      };
      const mPlan = {
        startTick: 0, tickCount: mN, ticks: mTicks,
        x: Float32Array.from({ length: mN }, (_, i) => mOrigX[i]),
        y: new Float32Array(mN).fill(60),
        z: new Float32Array(mN).fill(260),
        yaw: Float32Array.from({ length: mN }, (_, i) => i < mCut ? 0 : 2 * Math.PI),
        pitch: new Float32Array(mN).fill(-0.08),
        roll: new Float32Array(mN),
        fov: new Float32Array(mN).fill(90),
        segId: Uint16Array.from({ length: mN }, (_, i) => i < mCut ? 0 : 1),
        paceSteps: 4,
        roomVelocity: { [mCut - 1]: [8, 0, 0], [mCut]: [8, 0, 0] },
        metrics: edgePlan.metrics,
      };
      const matchedMask = new Uint8Array(mN);
      matchedMask[mCut] = 1;
      const samplePose = createDronePose();
      solveV4Aim(mPlan, mInput, null, undefined, t => { evaluateDroneTrack(mPlan, t, samplePose); return samplePose; }, 'steady', matchedMask);
      assert.ok(Math.abs(mPlan.yaw[mCut] - mPlan.yaw[mCut - 1]) < 0.2, 'matched cut unwraps 2*pi yaw jump');
      assert.ok(mPlan.fov[mCut - 1] < 95 && mPlan.fov[mCut] < 95, 'fitLens sees no bogus 2*pi spin across matched cut');
    }

    // 8. checkedBend recursive midpoint clearance pruning accepts safe wall-parallel bends and rejects contacts.
    {
      const sideWall = BspCollider.build({
        positions: Float32Array.from([-500, -200, 0, 500, -200, 0, 500, 400, 0, -500, 400, 0]),
        indices: Uint32Array.from([0, 1, 2, 0, 2, 3]),
        meshGroups: [{ materialId: 0, indexOffset: 0, indexCount: 6 }], materials: [],
        boundsMinThree: [-600, -300, -600], boundsMaxThree: [600, 500, 600],
      });
      const v3 = resolveV3Tuning('cinematic');
      // 8a: Arc in Y parallel to wall z=0 at z=26 (chord bound > 13 rejects fast path, forcing checkedBend to certify).
      const bx = Float32Array.of(-120, -40, 40, 120), by = Float32Array.of(0, 80, 80, 0), bz = Float32Array.of(26, 26, 26, 26);
      const tx = Float32Array.of(-120, -40, 40, 120), ty = Float32Array.of(44, 44, 44, 44), tz = Float32Array.of(220, 220, 220, 220);
      const bTime = Float32Array.of(0, 0.05, 0.10, 0.15);
      const bCuts = new Uint8Array(4), bSmooth = new Uint8Array(4);
      repairDroneFlight(sideWall, 0, bx, by, bz, tx, ty, tz, bTime, bCuts, bSmooth, v3, undefined, true);
      assert.equal(bSmooth[2], 1, 'safe bend parallel to wall passes recursive checkedBend');
      // 8b: Straight chord at z=25 is clear, but Hermite cubic bows below z=24 toward wall z=0 -> checkedBend must reject.
      const cx = Float32Array.of(-120, -40, 40, 120), cy = Float32Array.of(60, 60, 60, 60), cz = Float32Array.of(60, 25, 25, 60);
      const cCuts = new Uint8Array(4), cSmooth = new Uint8Array(4);
      // Use direct v3=undefined path or check smoothEdges with no prior smoothing by testing a bend whose chord stays at 25.
      // With v3=tuning and v4=true, verify every smooth-marked edge stays >= 24u from the wall at all fractional t.
      repairDroneFlight(sideWall, 0, cx, cy, cz, tx, ty, tz, bTime, cCuts, cSmooth, v3, undefined, true);
      for (let e = 1; e < 4; e++) {
        if (!cSmooth[e]) continue;
        const a = e - 1, before = a > 0 ? a - 1 : a, after = e + 1 < 4 ? e + 1 : e;
        const span = bTime[e] - bTime[a];
        const u = span / (3 * (bTime[e] - bTime[before])), v = span / (3 * (bTime[after] - bTime[a]));
        const p0 = cz[a], p3 = cz[e], p1 = p0 + u * (p3 - cz[before]), p2 = p3 - v * (cz[after] - p0);
        for (let s = 0; s <= 40; s++) {
          const t = s / 40, r = 1 - t;
          const zAt = r*r*r*p0 + 3*r*t*(r*p1 + t*p2) + t*t*t*p3;
          assert.ok(zAt >= 24, `checkedBend smooth edge ${e} stayed >= 24u from wall (got ${zAt})`);
        }
      }
    }

    console.log('V4 solo, overtakes, reverse seeking, pair thresholds, offsets, moving bodies and teleport checks passed.');
    return;
  }
  const { tracks, collider } = args;
  const entries = tracks.map((track, slot) => ({ slot, track: extractDroneTrackInput(track), metadata: track.metadata, offset: 0 }));
  const race = directRace(entries, options, collider);
  const plan = solveDroneTrack(race.input, collider, config, race);
  if (entries.map(e => e.metadata.recordId).join(',') === '8679179,7760772,8770514') {
    const at = seconds => raceFrameAt(plan, seconds * race.input.tickRate);
    assert.equal(plan.focus[at(91)], 1, 'Boshy leads before the failed jump');
    assert.equal(plan.focus[at(92.5)], 2, 'Shanks passes Boshy');
    assert.ok(plan.focus.slice(at(95), at(108)).every(slot => slot === 0), 'stay with rubidus');
    assert.equal(plan.segId[at(91)], plan.segId[at(108)], 'no cut on the two trailing resets');
  }
  const winner = entries.reduce((a, b) => a.metadata.durationSeconds <= b.metadata.durationSeconds ? a : b);
  const result = { map: entries[0].metadata.mapName, samples: 0, switches: [], cuts: 0, pairs: 0, bothFit: 0,
    bothVisible: 0, leaderFit: 0, leaderVisible: 0, minWall: Infinity, minRunner: Infinity, minOther: Infinity,
    maxStep: 0, maxDelta: 0, maxTurn: 0, maxSwitchTurn: 0, maxZoomStep: 0, maxDistance: 0,
    nearWall: 0, approachTurn: 0 };
  const diamant = ['8899964,8899992,8900178,8900861,8901199,8901286', '8899992,8900178,8900684,8900861,8901199,8901286']
    .includes(entries.map(e => e.metadata.recordId).sort().join(','));
  if (diamant) {
    const at = seconds => raceFrameAt(plan, seconds * race.input.tickRate);
    const record = seconds => entries[plan.focus[at(seconds)]].metadata.recordId;
    assert.equal(record(85.73), 8901199, 'follow bunny through the bend');
    assert.equal(record(87.8), 8901286, 'hand off to Hass');
    assert.equal(plan.segId[at(84)], plan.segId[at(88.65)], 'one shot through the pass');
    assert.notEqual(plan.segId[at(88.65)], plan.segId[at(88.8)], 'preserve the recorded teleport');
    // The usual per-frame statistics skip discontinuities. Check both rooms
    // explicitly, including the fractional interval that used to hold still.
    const cut = plan.cutTimes[at(88.695)];
    assert.ok(Math.abs(cut / race.input.tickRate - 88.695) < 0.00001);
    const view = tick => {
      const i = raceFrameAt(plan, tick), index = plan.focus[i], entry = entries[index];
      const local = entry.metadata.runStartTick + tick, s = createEmptySample();
      tracks[index].sampleAtDemoTick(local, s);
      tracks[index].stabilizeDroneOrigin(local, s);
      sampleV4Motion(entry.track, local, s);
      const p = createDronePose();
      evaluateDroneTrack(plan, tick, p);
      frameDronePlayer(p, s.originX, s.originZ, -s.originY, s.originZ + (s.viewOffsetZ || 64) + 8, 16/9);
      return { ...p, dx: p.x - s.originX, dy: p.y - s.originZ, dz: p.z + s.originY };
    };
    const before = view(cut - 0.0001), after = view(cut + 0.0001);
    assert.ok(Math.abs(before.y - after.y) > 3000, 'stay in the recorded rooms');
    assert.ok(Math.hypot(before.dx - after.dx, before.dy - after.dy, before.dz - after.dz) < 0.1, 'same boom');
    assert.ok(Math.abs(before.yaw - after.yaw) + Math.abs(before.pitch - after.pitch) < 0.001, 'continuous aim');
    assert.ok(Math.abs(before.roll - after.roll) + Math.abs(before.fov - after.fov) < 0.01, 'continuous bank and zoom');
    const from = view(88.68 * race.input.tickRate), to = view(88.69 * race.input.tickRate);
    assert.ok(to.x - from.x > 8 && to.x - from.x < 10, 'no camera stall in the last 10 ms');
    assert.deepEqual(view(cut - 0.0001), before, 'seek backwards through the transition');
  }
  const samples = tracks.map(() => createEmptySample());
  let last, lastSpeed, lastView;
  for (let frame = 0; frame < 120 * winner.metadata.durationSeconds; frame++) {
    const tick = frame * race.input.tickRate / 120;
    const i = raceFrameAt(plan, tick), leader = plan.focus[i], second = plan.partner[i];
    evaluateDroneTrack(plan, tick, pose);
    assert.ok(pose.valid && Number.isFinite(pose.x + pose.y + pose.z + pose.yaw + pose.pitch));
    if (last && last.leader !== leader) result.switches.push([+(frame / 120).toFixed(2), leader]);
    if (last && last.seg === plan.segId[i]) {
      const step = Math.hypot(pose.x - last.x, pose.y - last.y, pose.z - last.z);
      result.maxStep = Math.max(step, result.maxStep);
      if (lastSpeed != null && Math.abs(step * 120 - lastSpeed) > result.maxDelta) {
        result.maxDelta = Math.abs(step * 120 - lastSpeed);
        result.deltaTime = frame / 120;
      }
      lastSpeed = step * 120;
    } else {
      if (last) result.cuts++;
      lastView = null;
      lastSpeed = null;
    }
    last = { leader, seg: plan.segId[i], x: pose.x, y: pose.y, z: pose.z };
    if (collider.closestPoint(pose.x, pose.y, pose.z, 256, TRI_COLLIDE, nearest)) {
      result.minWall = Math.min(result.minWall, nearest.dist);
      if (nearest.dist < 48) result.nearWall++;
    }
    for (const { slot, metadata } of entries) {
      const t = metadata.runStartTick + tick;
      const s = samples[slot];
      tracks[slot].sampleAtDemoTick(t, s);
      tracks[slot].stabilizeDroneOrigin(t, s);
      sampleV4Motion(entries[slot].track, t, s);
      const d = Math.hypot(pose.x-s.originX, pose.y-s.originZ-(s.flags & 2 ? 32 : 44), pose.z+s.originY);
      if (slot === leader) {
        result.minRunner = Math.min(result.minRunner, d);
        result.maxDistance = Math.max(result.maxDistance, d);
      }
      else if (result.minOther > d) { result.minOther = d; result.nearestTime = frame / 120; }
    }
    const s = samples[leader];
    frameDronePlayer(pose, s.originX, s.originZ, -s.originY, s.originZ + (s.viewOffsetZ || 64) + 8, 16/9);
    if (second >= 0) widenForPartner(pose, samples[second], 16/9);
    if (lastView) {
      const dy = pose.yaw - lastView.yaw;
      const turn = Math.hypot(Math.atan2(Math.sin(dy), Math.cos(dy)), pose.pitch - lastView.pitch) * 180 / Math.PI * 120;
      if (process.env.RACE_TRACE && (turn > 800 || leader !== lastView.leader)) console.log('turn', frame/120, turn.toFixed(), leader, second,
        samples.map(s => [s.originX,s.originY,s.originZ].map(Math.round)), [pose.x,-pose.z,pose.y].map(Math.round), pose.fov.toFixed());
      result.maxTurn = Math.max(turn, result.maxTurn);
      if (diamant && frame >= 84 * 120 && frame <= 88.65 * 120) {
        result.approachTurn = Math.max(result.approachTurn, turn / 120);
      }
      result.maxZoomStep = Math.max(result.maxZoomStep, Math.abs(pose.fov - lastView.fov));
      if (leader !== lastView.leader) result.maxSwitchTurn = Math.max(turn, result.maxSwitchTurn);
    }
    lastView = { yaw: pose.yaw, pitch: pose.pitch, fov: pose.fov, leader };
    const fits = s => inFrame(pose, 16/9, s.originX, s.originZ, -s.originY, s.originZ + (s.viewOffsetZ || 64) + 8);
    const visible = s => collider.hasLineOfSight(pose.x, pose.y, pose.z, s.originX, s.originZ + (s.flags & 2 ? 32 : 44), -s.originY);
    result.samples++;
    if (fits(s)) result.leaderFit++;
    if (visible(s)) result.leaderVisible++;
    if (second >= 0) {
      result.pairs++;
      if (fits(s) && fits(samples[second])) result.bothFit++;
      if (visible(s) && visible(samples[second])) result.bothVisible++;
    }
  }
  console.log(JSON.stringify(result));
  assert.equal(plan.focus.at(-1), winner.slot, 'hold first finisher');
  assert.ok(result.minWall >= 23.9, 'wall clearance');
  assert.ok(result.maxStep < 55, 'no invented cuts or instant movement');
  assert.ok(!plan.flightCuts.some(Boolean));
  assert.equal(plan.metrics.segmentCount, 1 + race.cuts.reduce((a,b) => a+b, 0));
  assert.equal(result.leaderFit, result.samples);
  if (diamant) {
    assert.ok(result.approachTurn < 1, 'ease the pan on the approach and handoff');
    assert.ok(result.nearWall < 100, 'avoid grazing the walls on Diamant');
    assert.ok(result.pairs > 0 && result.maxZoomStep < 1, 'retain smooth paired shots');
  }
  if (result.map === 'jump_pow') assert.ok(result.maxDistance < 1000, 'follow the runners past the ivy');
  if (['jump_apex_b1', 'jump_orbital_rc1_zip'].includes(result.map)) {
    assert.ok(result.maxZoomStep < 1, 'no abrupt zoom on partner changes');
  }
  assert.ok(result.bothFit >= 0.99 * result.pairs, 'both bodies fit during paired shots');
  assert.ok(result.maxSwitchTurn < 720, 'avoid abrupt aim reversals during a handoff');
}
