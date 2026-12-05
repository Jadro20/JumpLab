import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, watch: null, ws: false } });
try {
  const { replayCues, nextCue, cueSample, DEFAULT_AUDIO, readAudioMix } = await vite.ssrLoadModule('/src/engine/ReplayAudio.ts');
  const { WEAPON_ORIGINAL, WEAPON_ROCKET_LAUNCHER } = await vite.ssrLoadModule('/src/engine/RunTrack.ts');
  const track = {
    projectiles: [
      { kind: 1, spawnTick: 12, endTick: 16, hasDetonation: true, entityId: 1, detX: 8, detY: 9, detZ: 10 },
      { kind: 3, spawnTick: 14, endTick: 14, hasDetonation: true, entityId: 2, detX: 1, detY: 2, detZ: 3 },
      { kind: 4, spawnTick: 15, hasDetonation: true },
    ],
    sampleAtDemoTick(tick, out) {
      Object.assign(out, { activeWeaponId: tick === 12 ? WEAPON_ORIGINAL : WEAPON_ROCKET_LAUNCHER,
        originX: 20, originY: 30, originZ: 40, viewOffsetZ: 64 });
    },
  };
  const cues = replayCues(track);
  assert.strictEqual(replayCues(track), cues);
  assert.deepEqual(cues.map(c => c.tick), [12,14,14,16]);
  assert.deepEqual(cues[0], {kind:'launch',tick:12,projKind:1,original:true,variant:1,x:20,y:104,z:-30});
  assert.deepEqual(cues.map(c => cueSample(c, DEFAULT_AUDIO)), ['original','sticky','explode2','quake_explode']);
  assert.equal(cueSample(cues[0], {...DEFAULT_AUDIO, rocket:'stock'}), 'rocket');
  assert.equal(cueSample(cues[1], {...DEFAULT_AUDIO, rocket:'original'}), 'sticky');
  assert.equal(nextCue(cues, 11), 0);
  assert.equal(nextCue(cues, 14), 3);
  assert.equal(nextCue(cues, 50), 4);
  assert.deepEqual(readAudioMix({ launch: NaN, blast: 3, width: -2, rocket: 'bad' }), {...DEFAULT_AUDIO, width: 0});
  console.log('Passed weapon identity, event order, sticky blasts, source positions, seek boundaries, and mixer defaults.');
} finally { await vite.close(); }
