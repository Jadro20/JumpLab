import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

// Render the real controls with the same initial values as a clean browser profile.
const vite = await createServer({
  configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, watch: null, ws: false },
});
try {
  const { searchSettings } = await vite.ssrLoadModule('/src/ui/SettingsNavigator.tsx');
  const { SettingsModal } = await vite.ssrLoadModule('/src/ui/SettingsModal.tsx');
  const { filterRuns } = await vite.ssrLoadModule('/src/ui/RunLibrary.tsx');
  const { DEFAULT_VIEWER_SETTINGS } = await vite.ssrLoadModule('/src/App.tsx');
  const { loadSavedViewerSettings } = await vite.ssrLoadModule('/src/engine/Storage.ts');
  assert.equal(DEFAULT_VIEWER_SETTINGS.soundVolume, 0.05);
  assert.equal(DEFAULT_VIEWER_SETTINGS.droneVersion, 'v3');
  assert.ok(searchSettings('first place').includes('drone'));
  assert.ok(searchSettings('v3').includes('drone') && searchSettings('v4').includes('drone'));
  assert.ok(!searchSettings('v1').includes('drone') && !searchSettings('v2').includes('drone'));
  const prevWindow = globalThis.window;
  try {
    let stored = null;
    globalThis.window = { localStorage: { getItem: () => stored } };
    for (const [saved, expected] of [['v1', 'v3'], ['v2', 'v3'], ['v3', 'v3'], ['v4', 'v4'], ['legacy', undefined]]) {
      stored = JSON.stringify({ droneVersion: saved });
      assert.equal(loadSavedViewerSettings().droneVersion, expected, `migrate droneVersion=${saved}`);
    }
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
  const race = renderToStaticMarkup(createElement(SettingsModal, {
    open: true, page: 'drone', viewerSettings: { ...DEFAULT_VIEWER_SETTINGS, droneVersion: 'v4',
      droneV4: { ...DEFAULT_VIEWER_SETTINGS.droneV4, mode: 'leader' } },
  }));
  for (const label of ['Drone v3 (Director)', 'Drone v4 (Race)', 'First place', 'Follow player', 'Frame two close runners', 'Max pace gap', 'Restore race defaults']) {
    assert.ok(race.includes(label), label);
  }
  assert.ok(!race.includes('Drone v1') && !race.includes('Drone v2'));
  const { formatRunAge, RunAge } = await vite.ssrLoadModule('/src/ui/RunAge.tsx');
  const now = Date.parse('2026-03-31T12:00:00Z');
  const second = now / 1000;
  for (const [age, label] of [
    [0, 'just now'], [1, '1 second ago'], [59, '59 seconds ago'],
    [60, '1 minute ago'], [3599, '59 minutes ago'], [3600, '1 hour ago'],
    [86399, '23 hours ago'], [86400, '1 day ago'], [6 * 86400, '6 days ago'],
    [7 * 86400, '1 week ago'], [21 * 86400, '3 weeks ago'],
    [31 * 86400, '1 month ago'], [365 * 86400, '1 year ago'],
  ]) assert.equal(formatRunAge(second - age, now), label);
  for (const invalid of [null, undefined, NaN, 0, -1, Infinity, second + 3600]) {
    assert.equal(formatRunAge(invalid, now), null);
  }
  const jan31 = Date.parse('2026-01-31T12:00:00Z') / 1000;
  assert.equal(formatRunAge(jan31, Date.parse('2026-02-28T12:00:00Z')), '1 month ago');
  assert.equal(formatRunAge(jan31, now), '2 months ago');
  const date = 1708615111.0363512;
  const stamp = renderToStaticMarkup(createElement(RunAge, { date, now }));
  assert.ok(stamp.includes(new Date(date * 1000).toISOString()) && stamp.includes('title=') && stamp.includes('2 years ago'));
  console.log('Passed run ages from seconds to years, month ends, missing dates and exact timestamps.');
  const cases = {
    view: ['FOV', 'Field of view'],
    drone: ['wall buffer', 'Follow distance'],
    rocket: ['rocket pov', 'Rocket POV framing'],
    models: ['chams', 'Ghost player model'],
    runners: ['nametags', 'Slot 1 color'],
    weapons: ['killstreak', 'Enable weapon skins'],
    projectiles: ['projectile size', 'Rocket and sticky size'],
    smoke: ['rocket smoke', 'Smoke size'],
    stickies: ['sticky x-ray', 'Sticky outline width'],
    trails: ['trail colour', 'Movement trails'],
    tracers: ['tracers', 'Shot tracers and marks'],
    timeline: ['heat map', 'Heatmap'],
    lighting: ['fullbright', 'Exposure'],
    map: ['playerclips', 'Playerclips'],
    speedo: ['speedometer', 'Primary metric'],
    keys: ['WASD', 'Key layout'],
    crosshair: ['reticle', 'Crosshair gap'],
    audio: ['volume', 'Volume'],
    performance: ['graphics', 'Preview resolution'],
    files: ['steam', 'Steam TF2 directory'],
    cache: ['storage', 'Loading cache usage'],
  };
  assert.deepEqual(searchSettings(''), Object.keys(cases));
  assert.deepEqual(searchSettings('unrecognized option'), []);
  for (const [page, [query, label]] of Object.entries(cases)) {
    assert.ok(searchSettings(query).includes(page), query);
    const markup = renderToStaticMarkup(createElement(SettingsModal, {
      open: true, page, viewerSettings: DEFAULT_VIEWER_SETTINGS,
    }));
    const visible = markup.replace(/<section hidden="">[\s\S]*?<\/section>/g, '');
    assert.ok(visible.toLowerCase().includes(label.toLowerCase()), page + ' missing ' + label);
    assert.equal((visible.match(/aria-current="page"/g) ?? []).length, 1);
  }
  const runs = [
    { playerName: 'First', mapName: 'jump_test', playerClass: 'soldier', recordId: 321 },
    { playerName: 'Second', mapName: 'jump_test', playerClass: 'demoman' },
  ];
  assert.deepEqual(filterRuns(runs, 'FIRST   jump_test 321'), [runs[0]]);
  assert.deepEqual(filterRuns(runs, 'demo'), [runs[1]]);
  assert.deepEqual(filterRuns(runs, 'first demo'), []);
  assert.deepEqual(filterRuns(runs, ''), runs);
  console.log('Passed settings search, all 21 pages and cached run filters.');
} finally {
  await vite.close();
}
