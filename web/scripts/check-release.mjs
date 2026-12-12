import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, watch: null, ws: false },
});
try {
  const { waitForCapture, beginRenderAsset, trackRenderAsset } = await vite.ssrLoadModule('/src/engine/ExportReadiness.ts');
  const statuses = [];
  let planned = false, audioReady = false, warmed = 0, loaded = false;
  const start = beginRenderAsset();
  const options = {
    camera: () => planned ? null : 'Planning',
    report: status => statuses.push(status),
    warmFrame() {
      assert.ok(planned && audioReady);
      if (++warmed === 1) {
        const finish = beginRenderAsset();
        setTimeout(() => { loaded = true; finish(); }, 5);
      }
    },
    audio: Promise.resolve().then(() => { audioReady = true; }),
  };
  setTimeout(() => { planned = true; start(); start(); }, 5);
  await waitForCapture(options);
  assert.equal(statuses[0], 'Planning');
  assert.equal(warmed, 2);
  assert.ok(loaded);
  await assert.rejects(trackRenderAsset(Promise.reject(new Error('missing optional asset'))), /missing/);
  const controller = new AbortController();
  const abort = waitForCapture({ ...options, signal: controller.signal, camera: () => 'Waiting' });
  controller.abort();
  await assert.rejects(abort, {name: 'AbortError'});
  await assert.rejects(waitForCapture({ ...options, camera: () => 'Waiting', timeoutMs: 1 }), /Timed out.*Waiting/);
  await assert.rejects(waitForCapture({ ...options, audio: Promise.reject(new Error()) }), /Audio preparation failed/);
  await waitForCapture({ ...options, timeoutMs: 1000 });
  assert.equal(warmed, 3);
  console.log('Passed camera, audio, nested asset loading, cancellation, timeout and retry.');

  const { DEFAULT_VIEWER_SETTINGS: defaults } = await vite.ssrLoadModule('/src/App.tsx');
  const { graphicsPresets: presets, matchGraphics, previewRatio, readGraphics } =
    await vite.ssrLoadModule('/src/engine/Performance.ts');
  const { saveViewerSettings, loadSavedViewerSettings } = await vite.ssrLoadModule('/src/engine/Storage.ts');
  assert.equal(matchGraphics(defaults), 'High');
  for (const [name, settings] of Object.entries(presets)) {
    assert.equal(matchGraphics(settings), name);
    assert.deepEqual(readGraphics(settings), settings);
  }
  assert.equal(presets.Low.showRocketSmoke, false);
  assert.equal(presets.Ultra.enhancedLighting, true);
  assert.equal(previewRatio(1, 0.75), 0.75);
  assert.equal(previewRatio(2, 1.25), 2);
  assert.equal(readGraphics({ ...defaults, previewScale: 9 }), undefined);
  assert.equal(readGraphics({ ...defaults, ghostModelStyle: 'invalid' }), undefined);
  let storage;
  globalThis.window = { localStorage: { getItem: () => storage, setItem: (_, value) => { storage = value; } } };
  const savedGraphics = readGraphics({ ...defaults, previewScale: 0.8 });
  assert.equal(matchGraphics(savedGraphics), 'Custom');
  saveViewerSettings({ ...defaults, ...presets.Low, savedGraphics, showHighlights: false });
  const restored = loadSavedViewerSettings();
  assert.deepEqual(restored.savedGraphics, savedGraphics);
  assert.equal(matchGraphics({ ...defaults, ...restored }), 'Low');
  assert.equal(restored.showHighlights, false);
  delete globalThis.window;
  console.log('Passed graphics defaults, profiles, custom restore, preview scale and storage.');

  const { collectHighlights, highlightRange } = await vite.ssrLoadModule('/src/engine/RaceHighlights.ts');
  const clock = { tickRate: 100, minRelativeTick: -50, maxRelativeTick: 1500 };
  const runner = (slot, x) => ({
    slot, offset: 0, comparison: null,
    stats: { playerName: 'Runner ' + slot, finishRelTick: 1000 + slot * 25,
      peakSpeedRelTick: 450, topHorizontalSpeed: 1234,
      syncCues: [{ kind: 'sync', detRelSec: 6, label: 'Sync #1' }, { kind: 'single', detRelSec: 7 }] },
    track: { metadata: { mapName: 'test', zoneType: 'map', zoneIndex: 1, runStartTick: 100 },
      sampleAtDemoTick(t, out) { Object.assign(out, { valid: true, originX: x, originY: t, originZ: 0 }); } },
  });
  const left = runner(0, 0), right = runner(1, 40);
  assert.deepEqual(collectHighlights([], 0, clock), []);
  assert.deepEqual(collectHighlights([left], 0, clock).map(e => e.kind), ['speed', 'sync']);
  const pair = [left, right];
  const flight = { ticks: [0, 390, 410, 1100, 1200], focus: [0, 0, 1, 1, 0] };
  const results = collectHighlights(pair, 0, clock, flight);
  assert.deepEqual(results.map(e => e.kind), ['battle', 'pass', 'speed', 'speed', 'sync', 'sync', 'finish']);
  assert.equal(results[1].tick, 400);
  const cut = { ...flight, segId: [0, 0, 1, 1, 1], cutTimes: [0, 0, 407, 0, 0] };
  assert.equal(collectHighlights(pair, 0, clock, cut)[1].tick, 407);
  assert.match(results[1].detail, /Runner 1 passes Runner 0/);
  assert.match(results.at(-1).detail, /0.250/);
  assert.deepEqual(highlightRange(clock, 100, 2), {start: -50, end: 300});
  assert.deepEqual(highlightRange(clock, 1450, 0), {start: 1450, end: 1500});
  assert.ok(!collectHighlights([left, runner(1, 500)], 0, clock).some(e => e.kind === 'battle'));
  right.offset = 90;
  const shifted = collectHighlights(pair, 0, clock);
  assert.ok(shifted.some(e => e.kind === 'sync' && e.tick === 510));
  assert.ok(shifted.some(e => e.kind === 'speed' && e.tick === 360));
  assert.ok(!shifted.some(e => e.kind === 'finish' || e.kind === 'battle'));
  right.offset = 0;
  right.comparison = { cmpRelTicks: [0, 290, 300, 1000], timeGapSec: [0.1, 0.1, -0.1, -0.1] };
  assert.deepEqual(collectHighlights(pair, 0, clock).filter(e => e.kind === 'pass').map(e => e.tick), [300]);
  right.track.metadata.zoneIndex = 2;
  assert.ok(collectHighlights(pair, 0, clock, flight).every(e => ['speed', 'sync'].includes(e.kind)));
  console.log('Passed race and solo highlights, handoffs, offsets, filters and clip bounds.');
} finally {
  await vite.close();
}
