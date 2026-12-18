import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { PerspectiveCamera, Vector3 } from 'three';
import { createServer } from 'vite';
import { raceChecks } from './check-race.mjs';

// Load the same TS modules as the worker without starting a web or HMR listener.
const vite = await createServer({
  configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, watch: null, ws: false },
});
try {
  const { BspCollider, createClosestPointHit, createRayHit, TRI_COLLIDE } = await vite.ssrLoadModule('/src/engine/BspCollider.ts');
  const { RunTrack, createEmptySample, isReplayCut } = await vite.ssrLoadModule('/src/engine/RunTrack.ts');
  const { repairDroneFlight } = await vite.ssrLoadModule('/src/engine/DroneFlightPath.ts');
  const { frameDronePlayer } = await vite.ssrLoadModule('/src/engine/DroneFraming.ts');
  const { createDronePose, evaluateDroneTrack, extractDroneTrackInput, solveDroneTrack } =
    await vite.ssrLoadModule('/src/engine/DroneCamera.ts');
  const camera = new PerspectiveCamera(75, 1, 4, 28000);
  const corner = new Vector3();
  const nearest = createClosestPointHit();

  function inFrame(pose, aspect, x, foot, z, head) {
    camera.position.set(pose.x, pose.y, pose.z);
    camera.rotation.set(pose.pitch, pose.yaw, pose.roll, 'YXZ');
    camera.aspect = aspect;
    camera.fov = 360 / Math.PI * Math.atan(0.75 * Math.tan(pose.fov * Math.PI / 360));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    for (const dx of [-16, 16]) for (const dz of [-16, 16]) for (const y of [foot, head]) {
      corner.set(x + dx, y, z + dz).project(camera);
      if (![corner.x, corner.y, corner.z].every(v => Math.abs(v) <= 1)) return false;
    }
    return true;
  }

  for (const aspect of [9 / 16, 1, 16 / 9, 21 / 9]) {
    const pose = { ...createDronePose(), x: 0, y: 90, z: 96, yaw: -1.2, roll: 0.10 };
    assert.ok(!inFrame(pose, aspect, 0, 0, 0, 76));
    frameDronePlayer(pose, 0, 0, 0, 76, aspect);
    assert.ok(inFrame(pose, aspect, 0, 0, 0, 76));
  }

  // Both ends and the midpoint miss this thin wall. Its face crosses the first quarter.
  const wall = BspCollider.build({
    positions: Float32Array.from([-50, -50, -20, -50, 150, -20, -50, 150, 20, -50, -50, 20]),
    indices: Uint32Array.from([0, 1, 2, 0, 2, 3]),
    meshGroups: [{ materialId: 0, indexOffset: 0, indexCount: 6 }], materials: [],
    boundsMinThree: [-500, -500, -500], boundsMaxThree: [500, 500, 500],
  });
  const floats = (...v) => Float32Array.from(v);
  const x = floats(-100, 100), y = floats(50, 50), z = floats(0, 0);
  const cuts = new Uint8Array(2);
  repairDroneFlight(wall, 0, x, y, z, floats(-100, 100), floats(44, 44), floats(140, 140), floats(0, 0.06), cuts);
  assert.equal(cuts[1], 0, 'an open detour exists');
  for (let step = 0; step <= 100; step++) {
    const t = step / 100;
    const at = a => a[0] + (a[1] - a[0]) * t;
    assert.ok(!wall.closestPoint(at(x), at(y), at(z), 23.99, TRI_COLLIDE, nearest));
  }

  const input = {
    ticks: Int32Array.of(0, 4, 8), tickRate: 66, flags: Uint32Array.of(64, 64, 64),
    originX: floats(0, 10, 510), originY: floats(0, 0, 0), originZ: floats(0, 0, 0),
    velX: floats(165, 165, 165), velY: floats(0, 0, 0), velZ: floats(0, 0, 0),
    viewOffsetZ: floats(68, 68, 68), eyeYaw: floats(0, 0, 0),
  };
  const config = { version: 'v3', preset: 'cinematic', distanceScale: 1, baseFov: 90, dynamicFov: true };
  const plan = solveDroneTrack(input, null, config);
  const pose = createDronePose();
  // Unequally spaced snapshots with different incoming and outgoing speeds.
  const uneven = { ...plan, pacedTicks: undefined, ticks: Int32Array.of(0, 3, 8), segId: new Uint16Array(3),
    x: floats(0, 30, 50), smoothEdges: Uint8Array.of(0, 1, 1) };
  const sampleX = tick => { evaluateDroneTrack(uneven, tick, pose); return pose.x; };
  assert.equal(sampleX(3), 30);
  const epsilon = 0.001;
  const incoming = (30 - sampleX(3 - epsilon)) / epsilon;
  const outgoing = (sampleX(3 + epsilon) - 30) / epsilon;
  assert.ok(Math.abs(incoming - outgoing) < 0.01, 'camera velocity must match across safe joins');
  const straight = { ...uneven, ticks: Int32Array.of(0, 4, 8), x: floats(0, 60, 120) };
  let lastX = 0;
  for (let frame = 1; frame <= 144; frame++) {
    evaluateDroneTrack(straight, frame / 18, pose); // 66.67 Hz replay at 0.05x on a 60 Hz display
    assert.ok(Math.abs(pose.x - lastX - 60 / 72) < 1e-6, 'constant flight speed within every snapshot interval');
    lastX = pose.x;
  }
  assert.ok(isReplayCut(input, 66, 1, 2));
  for (const tick of [7.5, 4.5, 6, 5.9, 8, 4.5]) {
    evaluateDroneTrack(plan, tick, pose);
    assert.equal(pose.x, plan.x[tick < 6 ? 1 : 2]);
  }
  for (const version of ['v3', 'v4']) {
    for (const count of [0, 1, 3]) {
      const short = Object.fromEntries(Object.entries(input).map(([key, v]) =>
        [key, ArrayBuffer.isView(v) ? v.slice(0, count) : v]));
      const shortPlan = solveDroneTrack(short, null, { ...config, version });
      evaluateDroneTrack(shortPlan, 0.5, pose);
      assert.equal(pose.valid, count > 0);
      if (pose.valid) assert.ok([pose.x, pose.y, pose.z, pose.yaw, pose.pitch, pose.fov].every(Number.isFinite));
    }
  }
  const { resolveV3Tuning, distanceCost, wallCost, V3_PLAYER_CLEARANCE } = await vite.ssrLoadModule('/src/engine/DroneV3.ts');
  const tuning = resolveV3Tuning('cinematic');
  assert.equal(distanceCost(180, tuning), 0);
  assert.equal(distanceCost(320, tuning), 0);
  assert.ok(distanceCost(150, tuning) > 0 && distanceCost(400, tuning) > 0);
  assert.ok(wallCost(24, tuning) > wallCost(25, tuning) && wallCost(25, tuning) > wallCost(80, tuning));
  assert.equal(wallCost(120, tuning), 0);
  assert.equal(resolveV3Tuning('cinematic', { wallWeight: NaN, near: 600, far: 120 }).far, 620);
  const v3Config = { ...config, version: 'v3' };
  const v3Plan = solveDroneTrack(input, wall, v3Config);
  for (const tick of [4.5, 7.5, 5.99, 6, 8]) {
    evaluateDroneTrack(v3Plan, tick, pose);
    assert.equal(pose.x, v3Plan.x[tick < 6 ? 1 : 2], 'V3 cuts at the same tick as the runner');
  }
  const profileShot = angle => solveDroneTrack(input, null, { ...v3Config, v3Tuning: { ...tuning, angle } });
  assert.ok(Math.abs(profileShot(-75).z[0] - profileShot(75).z[0]) > 100, 'orbit preference changes actual flight');
  // Endpoints clear the runner but the straight route crosses their torso.
  const crossX = floats(-150, 150), crossY = floats(44, 44), crossZ = floats(180, 180);
  const runnerX = floats(0, 0), runnerY = floats(44, 44), runnerZ = floats(180, 180);
  const crossCuts = new Uint8Array(2);
  repairDroneFlight(wall, 0, crossX, crossY, crossZ, runnerX, runnerY, runnerZ, floats(0, 0.06), crossCuts, undefined, tuning);
  assert.equal(crossCuts[1], 0, 'reframing within a replay segment must stay continuous');
  for (let step = 0; step <= 100; step++) {
    const f = crossCuts[1] ? Number(step >= 50) : step / 100;
    const at = a => a[0] + (a[1] - a[0]) * f;
    assert.ok(Math.hypot(at(crossX), at(crossY) - 44, at(crossZ) - 180) >= V3_PLAYER_CLEARANCE);
  }
  // A 64-unit square duct with alternating desired shots on opposite sides of the runner.
  const vent = BspCollider.build({
    positions: floats(-600,0,-32, 600,0,-32, 600,64,-32, -600,64,-32, -600,0,32, 600,0,32, 600,64,32, -600,64,32),
    indices: Uint32Array.from([0,1,2,0,2,3,4,6,5,4,7,6,0,5,1,0,4,5,3,2,6,3,6,7]),
    meshGroups:[{materialId:0,indexOffset:0,indexCount:24}], materials:[],
    boundsMinThree:[-600,0,-32], boundsMaxThree:[600,64,32],
  });
  const crawl = Float32Array.from({length:100},(_,i)=>i*4-200);
  const level = new Float32Array(100).fill(32), center = new Float32Array(100);
  const { surveyDroneRoute } = await vite.ssrLoadModule('/src/engine/DroneRouteGuide.ts');
  const { readDroneSections } = await vite.ssrLoadModule('/src/engine/DroneV3.ts');
  const ticks = Int32Array.from(crawl,(_,i)=>i);
  const sections = readDroneSections({run:[{start:20,end:80,scale:1.5},{start:60,end:70,scale:0.5},{start:90,end:92,scale:null}]}).run;
  assert.equal(sections.length,1);
  const guide = surveyDroneRoute(vent,tuning,sections,ticks,20,0,99,crawl,level,center);
  assert.equal(guide.tuning[50].wallBuffer,32);
  assert.equal(guide.tuning[50].near,1.5*tuning.near);
  assert.equal(guide.tuning[80].near,tuning.near);
  assert.ok(guide.tuning[22].near > tuning.near && guide.tuning[22].near < guide.tuning[50].near);
  assert.equal(guide.speed[50],80);
  const openGuide = surveyDroneRoute(wall,tuning,[],ticks,20,0,99,crawl,level,center);
  assert.equal(openGuide.tuning[50].wallBuffer,tuning.wallBuffer);
  assert.ok(wallCost(29,guide.tuning[50]) < wallCost(29,tuning));
  const moving = {...input,tickRate:20,ticks,originX:crawl,originY:center,originZ:center,
    velX:new Float32Array(100).fill(80),velY:center,velZ:center,flags:new Uint32Array(100).fill(64),
    viewOffsetZ:new Float32Array(100).fill(68),eyeYaw:center};
  const normal = solveDroneTrack(moving,null,v3Config), wide = solveDroneTrack(moving,null,{...v3Config,sections});
  const standoff = (p,i)=>Math.hypot(p.x[i]-crawl[i],p.y[i]-44,p.z[i]);
  assert.ok(standoff(wide,50)>standoff(normal,50)*1.2,'section scale changes the solved shot');
  const vx = crawl.map((x,i)=>x+(i%2 ? 140 : -140)), vy = level.slice(), vz = center.slice();
  const ventCuts = new Uint8Array(100);
  repairDroneFlight(vent,0,vx,vy,vz,crawl,level,center,crawl.map((_,i)=>i/20),ventCuts,undefined,tuning,guide);
  assert.ok(ventCuts.every(v=>v===0));
  assert.ok(vx.at(-1)-vx[0] > 200, 'camera follows the crawl through the duct');
  for (let i=1;i<crawl.length;i++) {
    assert.ok(Math.hypot(vx[i]-vx[i-1],vy[i]-vy[i-1],vz[i]-vz[i-1]) <= 39);
    assert.ok(Math.abs(vx[i]-crawl[i]) >= 80);
    assert.ok(!vent.closestPoint(vx[i],vy[i],vz[i],23.99,TRI_COLLIDE,nearest));
  }
  const { identifyDroneBrushGroups, crossedDoors } = await vite.ssrLoadModule('/src/engine/ReplayDoors.ts');
  const doorSource = {
    positions: floats(5,-50,-50,5,150,-50,5,50,100, 400,-50,-50,400,150,-50,400,50,100),
    indices: Uint32Array.of(0,1,2,3,4,5), meshGroups:[{materialId:0,indexOffset:0,indexCount:6}], materials:[],
    boundsMinThree:[-1000,-1000,-1000], boundsMaxThree:[1000,1000,1000],
  };
  doorSource.meshGroups = identifyDroneBrushGroups(doorSource, [5,400].map((x,model)=>({
    model, triangles:[[x,50,-50],[x,50,150],[x,-100,50]],
  })));
  assert.deepEqual(crossedDoors(doorSource,input),[0], 'actual crossing opens a door, teleporting across one does not');
  const marker = {model:76, nonSolid:true, softSightline:true, triangles:[[5,50,-50],[5,50,150],[5,-100,50]]};
  const meshGroups = identifyDroneBrushGroups(doorSource,[marker]);
  const marked = BspCollider.build({...doorSource, meshGroups});
  assert.ok(!marked.anyHit(0,44,0,1,0,0,10,TRI_COLLIDE), 'a Never Solid marker permits flight');
  assert.ok(marked.hasLineOfSight(0,44,0,10,44,0), 'a translucent marker permits sight');
  const glass = BspCollider.build({...doorSource, meshGroups, materials:[{translucent:true,alphaTest:false}]});
  assert.ok(glass.anyHit(300,44,0,1,0,0,120,TRI_COLLIDE), 'solid glass using the same material still blocks flight');
  assert.equal(meshGroups.reduce((n,g)=>n+g.indexCount,0),6,'both triangles remain available to the renderer');
  const repeated = {...doorSource, indices:Uint32Array.of(0,1,2,0,1,2),
    meshGroups:[{materialId:0,indexOffset:0,indexCount:6}]};
  const copies = identifyDroneBrushGroups(repeated,[marker]);
  assert.deepEqual(copies.map(g=>g.nonSolid),[false,true],'a coincident world triangle is still solid');
  console.log('Passed V3 distance zones, tuning, orbit direction, swept player clearance and replay cuts.');
  console.log('Passed framing, thin-wall flight, teleport, seeking and short-run checks.');

  // Compare the incoming and outgoing camera velocity at each continuous sample join.
  function velocityJump(flight) {
    const jumps = [], probe = createDronePose(), epsilon = 0.01;
    for (let i = 1; i + 1 < flight.tickCount; i++) {
      if (flight.segId[i - 1] !== flight.segId[i + 1] || flight.flightCuts[i] || flight.flightCuts[i + 1]) continue;
      const t = flight.ticks[i];
      evaluateDroneTrack(flight, t - epsilon, probe);
      const { x, y, z } = probe;
      evaluateDroneTrack(flight, t, probe);
      const center = { ...probe };
      evaluateDroneTrack(flight, t + epsilon, probe);
      jumps.push(Math.hypot(x + probe.x - 2 * center.x, y + probe.y - 2 * center.y,
        z + probe.z - 2 * center.z) / epsilon);
    }
    jumps.sort((a, b) => a - b);
    return Number((jumps[Math.floor(0.99 * jumps.length)] || 0).toFixed(3));
  }

  // Guided Drone Pins & Section Angle Override verification (V3 & V4)
  {
    const N = 220, tickRate = 66.666667;
    const gTicks = new Int32Array(N), ox = new Float32Array(N), oy = new Float32Array(N), oz = new Float32Array(N);
    const vx = new Float32Array(N), vy = new Float32Array(N), vz = new Float32Array(N), yaw = new Float32Array(N);
    const viewZ = new Float32Array(N), flags = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      gTicks[i] = 1000 + i * 2;
      const u = i / N;
      ox[i] = i * 16; oy[i] = 0; oz[i] = Math.sin(u * Math.PI) * 320;
      vx[i] = 520; vy[i] = 0; vz[i] = Math.cos(u * Math.PI) * 300;
      viewZ[i] = 68;
    }
    const gInput = { ticks: gTicks, tickRate, originX: ox, originY: oy, originZ: oz, velX: vx, velY: vy, velZ: vz, eyeYaw: yaw, viewOffsetZ: viewZ, flags };
    const arenaFloor = BspCollider.build({
      positions: Float32Array.from([-5000, -200, -5000, 5000, -200, -5000, 5000, -200, 5000, -5000, -200, 5000]),
      indices: Uint32Array.from([0, 2, 1, 0, 3, 2]),
      meshGroups: [{ materialId: 0, indexOffset: 0, indexCount: 6 }],
      materials: ['dev/floor'],
      boundsMinThree: [-5000, -500, -5000],
      boundsMaxThree: [5000, 2000, 5000],
    });
    const baseCfg = { preset: 'cinematic', version: 'v4', motion: 'steady', distanceScale: 1, dynamicFov: true, baseFov: 90 };
    const basePlan = solveDroneTrack(gInput, arenaFloor, baseCfg);
    const midTick = gTicks[110];
    const targetPin = { id: 'p1', tick: midTick, x: ox[110] + 40, y: oz[110] + 240, z: -oy[110] + 220, windowSec: 2.0, strength: 'strict' };
    const guidePin = { ...targetPin, strength: 'guide' };
    const strictPlan = solveDroneTrack(gInput, arenaFloor, { ...baseCfg, pins: [targetPin] });
    const guidePlan = solveDroneTrack(gInput, arenaFloor, { ...baseCfg, pins: [guidePin] });
    const abovePlan = solveDroneTrack(gInput, arenaFloor, { ...baseCfg, sections: [{ start: gTicks[70], end: gTicks[150], scale: 1, angle: 'above' }] });
    const pBase = createDronePose(), pStrict = createDronePose(), pGuide = createDronePose(), pAbove = createDronePose();
    evaluateDroneTrack(basePlan, midTick, pBase);
    evaluateDroneTrack(strictPlan, midTick, pStrict);
    evaluateDroneTrack(guidePlan, midTick, pGuide);
    evaluateDroneTrack(abovePlan, midTick, pAbove);
    const dBase = Math.hypot(pBase.x - targetPin.x, pBase.y - targetPin.y, pBase.z - targetPin.z);
    const dStrict = Math.hypot(pStrict.x - targetPin.x, pStrict.y - targetPin.y, pStrict.z - targetPin.z);
    const dGuide = Math.hypot(pGuide.x - targetPin.x, pGuide.y - targetPin.y, pGuide.z - targetPin.z);
    // Verify smooth exit after passing pin (drone must flow forward, never park/hover at pin.pos!)
    const pExit = createDronePose();
    evaluateDroneTrack(strictPlan, midTick + Math.round(0.35 * tickRate), pExit);
    const exitMove = Math.hypot(pExit.x - pStrict.x, pExit.y - pStrict.y, pExit.z - pStrict.z);
    assert.ok(dStrict < 40, `Strict Drone Pin should route close to pinned spot (got ${dStrict.toFixed(1)} vs base ${dBase.toFixed(1)})`);
    assert.ok(dGuide < dBase * 0.65, `Guide Drone Pin should pull trajectory toward pinned spot (got ${dGuide.toFixed(1)} vs base ${dBase.toFixed(1)})`);
    assert.ok(exitMove > 65, `Drone should smoothly flow forward when exiting a pin without parking (moved only ${exitMove.toFixed(1)}u in 0.35s)`);
    assert.ok(pAbove.y > oz[110] + 140, `Above section angle should keep drone elevated above runner (got y=${pAbove.y.toFixed(1)} vs runner=${(oz[110]+44).toFixed(1)})`);
    console.log(`Passed Guided Drone Pins (base=${dBase.toFixed(1)}u -> guide=${dGuide.toFixed(1)}u -> strict=${dStrict.toFixed(1)}u, exitMove350ms=${exitMove.toFixed(1)}u, resolveMs=${strictPlan.metrics.solveMs.toFixed(1)}ms) & Above angle override (y=${pAbove.y.toFixed(1)} vs runner=${(oz[110]+44).toFixed(1)}).`);
  }

  // Optional read-only audit of local .syncrun files and their compiled BSP meshes.
  const cache = process.env.SYNCVIEW_CACHE || join(homedir(), '.tf2-syncview', 'cache');
  await raceChecks(vite, inFrame);
  const race = process.argv.includes('--race');
  const ids = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
  if (race) assert.ok(ids.length > 1, 'provide two or more cached runs from one course');
  for (const id of race ? ids.slice(0, 1) : ids) {
    const bytes = await readFile(join(cache, 'runs', id + '.syncrun'));
    const track = RunTrack.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
    const dir = join(cache, 'maps', track.metadata.mapName);
    const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
    const geometry = await readFile(join(dir, 'geometry.bin'));
    assert.equal(geometry.toString('ascii', 0, 4), 'SYNM');
    const vertices = geometry.readUInt32LE(8);
    const buffer = geometry.buffer.slice(geometry.byteOffset, geometry.byteOffset + geometry.length);
    const positions = new Float32Array(buffer, 16, vertices * 3);
    for (let i = 0; i < positions.length; i += 3) {
      const sourceY = positions[i + 1];
      positions[i + 1] = positions[i + 2];
      positions[i + 2] = -sourceY;
    }
    const { boundsMin: min, boundsMax: max } = manifest;
    const source = {
      ...manifest, positions, indices: new Uint32Array(buffer, 16 + 40 * vertices, geometry.readUInt32LE(12)),
      boundsMinThree: [min[0], min[2], -max[1]], boundsMaxThree: [max[0], max[2], -min[1]],
    };
    const tracks = [track];
    if (race) for (const other of ids.slice(1)) {
      const b = await readFile(join(cache, 'runs', other + '.syncrun'));
      const runner = RunTrack.decode(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
      assert.equal(runner.metadata.mapName, track.metadata.mapName);
      tracks.push(runner);
    }
    if (process.env.SYNCVIEW_SERVER) {
      const res = await fetch(process.env.SYNCVIEW_SERVER+'/api/maps/'+track.metadata.mapName+'/drone-brushes');
      assert.ok(res.ok, 'read BSP brush identities from the local viewer');
      const groups = identifyDroneBrushGroups(source,await res.json());
      const open = tracks.flatMap(t => crossedDoors({...source,meshGroups:groups},extractDroneTrackInput(t)));
      source.meshGroups = groups.filter(g=>!open.includes(g.door));
      console.log(track.metadata.mapName,'crossed door models',open);
    }
    if (race) {
      const { isV4Foliage } = await vite.ssrLoadModule('/src/engine/DroneMotion.ts');
      source.meshGroups = source.meshGroups.filter(g => !isV4Foliage(source.materials[g.materialId]));
    }
    const collider = BspCollider.build(source);
    if (race) {
      await raceChecks(vite, inFrame, { tracks, collider });
      continue;
    }
    const flight = solveDroneTrack(extractDroneTrackInput(track), collider, v3Config);
    const player = createEmptySample();
    function briefSlowdowns(candidate) {
      const speeds = [];
      const step = track.metadata.tickRate / 120;
      let previous, dips = 0, sampleIndex = 0;
      const cutFrames = [];
      const screenSteps = [];
      let previousScreen;
      for (let tick = track.ticks[0]; tick < track.ticks.at(-1); tick += step) {
        while (sampleIndex + 1 < track.tickCount && track.ticks[sampleIndex+1] <= tick) sampleIndex++;
        if (candidate.flightCuts[sampleIndex+1] || candidate.segId[sampleIndex] !== candidate.segId[sampleIndex+1]) {
          cutFrames.push(speeds.length);
        }
        evaluateDroneTrack(candidate, tick, pose);
        track.sampleAtDemoTick(tick, player);
        if (candidate.pacedTicks) track.stabilizeDroneOrigin(tick, player);
        const head = player.originZ + (player.viewOffsetZ || 64) + 8;
        frameDronePlayer(pose, player.originX, player.originZ, -player.originY, head, 16/9);
        inFrame(pose, 16/9, player.originX, player.originZ, -player.originY, head);
        corner.set(player.originX, (head + player.originZ)/2, -player.originY).project(camera);
        const sx = corner.x*960, sy = corner.y*540;
        if (previousScreen) screenSteps.push([sx-previousScreen[0],sy-previousScreen[1]]);
        previousScreen = [sx,sy];
        if (previous) speeds.push(120 * Math.hypot(pose.x-previous.x, pose.y-previous.y, pose.z-previous.z));
        previous = { ...pose };
      }
      // Count transient troughs between two moving frames 100 ms either side.
      let inDip = false;
      for (let k = 12; k + 12 < speeds.length; k++) {
        const surrounding = Math.min(speeds[k-12], speeds[k+12]);
        const dip = surrounding > 200 && speeds[k] < surrounding * 0.5 && !cutFrames.some(c => Math.abs(c-k) <= 12);
        if (dip && !inDip) dips++;
        inDip = dip;
      }
      const changes = screenSteps.slice(1).map(([x,y],i) => Math.hypot(x-screenSteps[i][0],y-screenSteps[i][1])).sort((a,b)=>a-b);
      return { dips, p95ScreenStepChangePx: Number(changes[Math.floor(changes.length*0.95)].toFixed(2)) };
    }
    // At 0.05x a 60 FPS display evaluates the pose every 1/1200 replay second.
    // Compare adjacent half-second windows on that display, retaining the worst dip
    // which recovers half a second later. Exclude hard cuts from the measurement.
    function slowMotionTrace(candidate) {
      const step = track.metadata.tickRate / 1200;
      const windows = [];
      let index = 0, prior, travel = 0, rawTravel = 0, rawPrior, frames = 0, continuous = true;
      for (let tick = track.metadata.runStartTick; tick < track.metadata.runEndTick; tick += step) {
        while (index + 1 < track.tickCount && track.ticks[index + 1] <= tick) index++;
        if (candidate.flightCuts[index+1] || candidate.segId[index] !== candidate.segId[index+1]) continuous = false;
        track.sampleAtDemoTick(tick, player);
        if (candidate.pacedTicks) track.stabilizeDroneOrigin(tick, player);
        evaluateDroneTrack(candidate, tick, pose);
        if (rawPrior) rawTravel += Math.hypot(pose.x-rawPrior.x, pose.y-rawPrior.y, pose.z-rawPrior.z);
        rawPrior = { ...pose };
        if (prior) {
          travel += Math.hypot(pose.x-prior.x, pose.y-prior.y, pose.z-prior.z);
          if (++frames === 30) {
            windows.push({ tick, speed: travel * 40, rawSpeed: rawTravel * 40, continuous });
            frames = 0; travel = 0; rawTravel = 0; continuous = true;
          }
        }
        prior = { ...pose };
      }
      return windows;
    }
    if (process.env.DRONE_SLOWMO) {
      const old = slowMotionTrace({ ...flight, pacedTicks: undefined }), updated = slowMotionTrace(flight);
      let worst = -1, lowest = 1;
      const ratios = [[], []];
      for (let i = 1; i+1 < old.length; i++) {
        if (![old[i-1], old[i], old[i+1]].every(w => w.continuous)) continue;
        const before = Math.min(old[i-1].speed, old[i+1].speed);
        if (before <= 400) continue;
        const ratio = old[i].speed / before;
        if (ratio < lowest) { lowest = ratio; worst = i; }
        ratios[0].push(Math.min(1,ratio));
        ratios[1].push(Math.min(1,updated[i].speed/Math.max(1,Math.min(updated[i-1].speed,updated[i+1].speed))));
      }
      if (worst >= 0) console.log('Slow-motion camera trace', {
        secondsIntoRun: ((old[worst].tick-track.metadata.runStartTick)/track.metadata.tickRate).toFixed(3),
        oldSpeed: old.slice(worst-1,worst+2).map(w=>Math.round(w.speed)),
        priorPlannedSpeed: old.slice(worst-1,worst+2).map(w=>Math.round(w.rawSpeed)),
        revisedPlannedSpeed: updated.slice(worst-1,worst+2).map(w=>Math.round(w.rawSpeed)),
        revisedSpeed: updated.slice(worst-1,worst+2).map(w=>Math.round(w.speed)),
        p01RetainedSpeed: ratios.map(r=>r.sort((a,b)=>a-b)[Math.floor(r.length*0.01)].toFixed(3)),
      });
    }
    let views = 0, blocked = 0, clipped = 0, nearWall = 0, minPlayerDistance = Infinity;
    let under48 = 0, under80 = 0, maxCameraSpeed = 0, liveMoves = 0, maxBlocked = 0, blockedTime = 0;
    let lastView, crawlViews = 0, crawlMaxSpeed = 0, crawlBlocked = 0;
    let maxSeparation = 0, lostStart, longestLost = 0, lostRange;
    const ceiling = createRayHit();
    for (let i = 0; i < track.ticks.length; i++) {
      const span = (track.ticks[i + 1] ?? track.ticks[i]) - track.ticks[i];
      for (let sub = 0; sub < (span ? 4 : 1); sub++) {
        const tick = track.ticks[i] + span * sub / 4;
        track.sampleAtDemoTick(tick, player);
        track.stabilizeDroneOrigin(tick, player);
        evaluateDroneTrack(flight, tick, pose);
        const px = player.originX, foot = player.originZ, pz = -player.originY;
        const torso = foot + (player.flags & 2 ? 32 : 44);
        const head = foot + (player.viewOffsetZ || 64) + 8;
        const planned = [pose.x, pose.y, pose.z];
        if (Math.hypot(pose.x-planned[0], pose.y-planned[1], pose.z-planned[2]) > 1) liveMoves++;
        const segment = flight.segId[i + Number(sub >= 2)];
        const dt = lastView ? (tick - lastView.tick) / track.metadata.tickRate : 0;
        const seconds = (tick - track.metadata.runStartTick) / track.metadata.tickRate;
        const separation = Math.hypot(pose.x - px, pose.y - torso, pose.z - pz);
        if (lastView?.segment !== segment) lostStart = undefined;
        maxSeparation = Math.max(maxSeparation, separation);
        if (separation > 800) {
          lostStart ??= seconds;
          if (seconds - lostStart > longestLost) {
            longestLost = seconds - lostStart;
            lostRange = [lostStart, seconds].map(s => Number(s.toFixed(2)));
          }
        } else lostStart = undefined;
        const crawl = (player.flags & 2) && player.horizontalSpeed < 200 && collider.raycast(px,torso,pz,0,1,0,40,TRI_COLLIDE,ceiling);
        if (crawl) crawlViews++;
        if (lastView && lastView.segment === segment && dt > 0) {
          const speed = Math.hypot(pose.x-lastView.x, pose.y-lastView.y, pose.z-lastView.z) / dt;
          maxCameraSpeed = Math.max(maxCameraSpeed, speed);
          if (crawl && lastView.crawl) crawlMaxSpeed = Math.max(crawlMaxSpeed,speed);
        }
        lastView = { x: pose.x, y: pose.y, z: pose.z, tick, segment, crawl };
        if (collider.closestPoint(pose.x, pose.y, pose.z, 80, TRI_COLLIDE, nearest)) {
          under80++;
          if (nearest.dist < 48) under48++;
        }
        minPlayerDistance = Math.min(minPlayerDistance, Math.hypot(pose.x - px, pose.y - torso, pose.z - pz));
        frameDronePlayer(pose, px, foot, pz, head, 16 / 9);
        views++;
        if (!inFrame(pose, 16 / 9, px, foot, pz, head)) clipped++;
        if (!collider.hasLineOfSight(pose.x, pose.y, pose.z, px, torso, pz)) {
          blocked++;
          if (crawl) crawlBlocked++;
          blockedTime += dt;
          maxBlocked = Math.max(maxBlocked, blockedTime);
        } else blockedTime = 0;
        if (collider.closestPoint(pose.x, pose.y, pose.z, 23.99, TRI_COLLIDE, nearest)) nearWall++;
      }
    }
    console.log(id, track.metadata.mapName, {
      maxSeparation: Math.round(maxSeparation), longestLost: Number(longestLost.toFixed(2)), lostRange,
      crawlViews, crawlBlocked, crawlMaxSpeed: Math.round(crawlMaxSpeed), under48, under80, liveMoves, maxCameraSpeed: Math.round(maxCameraSpeed), maxBlocked: maxBlocked.toFixed(2),
      views, clipped, blocked, nearWall, minPlayerDistance: minPlayerDistance.toFixed(1), cameraCuts: flight.flightCuts.reduce((sum, v) => sum + v, 0),
      previousDips: briefSlowdowns({ ...flight, pacedTicks: undefined }), pacedDips: briefSlowdowns(flight),
      smoothIntervals: flight.smoothEdges.reduce((sum, v) => sum + v, 0),
      p99VelocityJump: velocityJump(flight),
      linearVelocityJump: velocityJump({ ...flight, smoothEdges: undefined, pacedTicks: undefined }),
      p99TurnDegPerSec: Math.round(flight.metrics.p99AngularVelDeg),
    });
    if (process.env.SYNCVIEW_SERVER && id === 'tempus-8331521') {
      assert.ok(maxSeparation < 800, 'Umon camera must follow the runner through the non-solid platform');
      assert.equal(clipped, 0);
      assert.equal(nearWall, 0);
      assert.ok(flight.flightCuts.every(cut => !cut));
    }
  }
} finally {
  await vite.close();
}
