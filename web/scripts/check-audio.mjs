import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, watch: null, ws: false } });
try {
  const { replayCues, nextCue, cueSample, DEFAULT_AUDIO, DEFAULT_MASTER_VOLUME, readAudioMix } = await vite.ssrLoadModule('/src/engine/ReplayAudio.ts');
  const { SoundEngine } = await vite.ssrLoadModule('/src/engine/SoundEngine.ts');
  const { loadSavedViewerSettings, saveViewerSettings } = await vite.ssrLoadModule('/src/engine/Storage.ts');
  assert.equal(DEFAULT_MASTER_VOLUME, 0.05);
  assert.equal(new SoundEngine().volume, DEFAULT_MASTER_VOLUME);
  let stored = null;
  globalThis.window = { localStorage: {
    getItem: () => stored,
    setItem: (_, value) => { stored = value; },
  }};
  try {
    assert.deepEqual(loadSavedViewerSettings(), {});
    for (const [level, expected] of [[0, 0], [0.02, 0.02], [0.4, 0.05], [0.63, 0.63]]) {
      stored = JSON.stringify({ soundMuted: true, soundVolume: level });
      assert.deepEqual(loadSavedViewerSettings(), { soundMuted: true, soundVolume: expected });
    }
    saveViewerSettings({ soundVolume: 0.4 });
    assert.equal(loadSavedViewerSettings().soundVolume, 0.4);
  } finally { delete globalThis.window; }
  console.log('Passed quiet startup, legacy defaults, mute and explicit volume preferences.');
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
