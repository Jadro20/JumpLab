import assert from 'node:assert/strict';

export async function raceChecks(vite, inFrame, args) {
  const { directRace, raceFrameAt, crowdClearance, DEFAULT_DRONE_V4, readDroneV4 } = await vite.ssrLoadModule('/src/engine/DroneRace.ts');
  const { createEmptySample } = await vite.ssrLoadModule('/src/engine/RunTrack.ts');
  const { TRI_COLLIDE, createClosestPointHit } = await vite.ssrLoadModule('/src/engine/BspCollider.ts');
  const { frameDronePlayer, widenForPartner } = await vite.ssrLoadModule('/src/engine/DroneFraming.ts');
  const { solveDroneTrack, extractDroneTrackInput, evaluateDroneTrack, createDronePose } = await vite.ssrLoadModule('/src/engine/DroneCamera.ts');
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
    assert.ok(directRace([a, sprint], { ...options, holdSec: 0 }, null).focus.includes(1));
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
    maxStep: 0, maxDelta: 0, maxTurn: 0, maxSwitchTurn: 0 };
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
    if (collider.closestPoint(pose.x, pose.y, pose.z, 256, TRI_COLLIDE, nearest)) result.minWall = Math.min(result.minWall, nearest.dist);
    for (const { slot, metadata } of entries) {
      const t = metadata.runStartTick + tick;
      const s = samples[slot];
      tracks[slot].sampleAtDemoTick(t, s);
      tracks[slot].stabilizeDroneOrigin(t, s);
      const d = Math.hypot(pose.x-s.originX, pose.y-s.originZ-(s.flags & 2 ? 32 : 44), pose.z+s.originY);
      if (slot === leader) result.minRunner = Math.min(result.minRunner, d);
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
      if (leader !== lastView.leader) result.maxSwitchTurn = Math.max(turn, result.maxSwitchTurn);
    }
    lastView = { yaw: pose.yaw, pitch: pose.pitch, leader };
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
  assert.ok(result.bothFit >= 0.99 * result.pairs, 'both bodies fit during paired shots');
  assert.ok(result.maxSwitchTurn < 720, 'avoid abrupt aim reversals during a handoff');
}
