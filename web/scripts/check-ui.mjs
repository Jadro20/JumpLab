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
  const { CHAMS_OVERLAY_PRESETS } = await vite.ssrLoadModule('/src/render/ChamsStyles.ts');
  for (const id of ['far-overview', 'xray-chams', 'cyber-neon', 'cosmic-galaxy', 'iridescent-pearl', 'energy-shield']) {
    const preset = CHAMS_OVERLAY_PRESETS.find((p) => p.id === id);
    assert.ok(preset && preset.refStandardModel === false, `preset ${id} should apply to all runners (refStandardModel=false)`);
  }
  assert.equal(CHAMS_OVERLAY_PRESETS.find((p) => p.id === 'ghost-tint')?.refStandardModel, true);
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
    // Chams Studio persistence, validation, clamping & legacy migration
    stored = JSON.stringify({
      ghostChamsMode: 'galaxy',
      ghostChamsXRay: true,
      ghostChamsColor2: '#ec4899',
      ghostChamsAnimSpeed: 1.75,
      ghostChamsPatternScale: 1.4,
      ghostChamsXRayOpacity: 0.7,
      ghostChamsXRayColor: '#f43f5e',
      slotModelOverrides: ['standard', 'galaxy', 'neon', 'iridescent', 'bogus-style'],
    });
    const loadedChams = loadSavedViewerSettings();
    assert.equal(loadedChams.ghostChamsMode, 'galaxy');
    assert.equal(loadedChams.ghostChamsXRay, true);
    assert.equal(loadedChams.ghostChamsColor2, '#ec4899');
    assert.equal(loadedChams.ghostChamsAnimSpeed, 1.75);
    assert.equal(loadedChams.ghostChamsPatternScale, 1.4);
    assert.equal(loadedChams.ghostChamsXRayOpacity, 0.7);
    assert.equal(loadedChams.ghostChamsXRayColor, '#f43f5e');
    assert.deepEqual(loadedChams.slotModelOverrides.slice(0, 5), ['standard', 'galaxy', 'neon', 'iridescent', 'global']);

    stored = JSON.stringify({
      ghostChamsMode: 'xray-glow',
      ghostChamsAnimSpeed: 99,
      ghostChamsPatternScale: 0.1,
      ghostChamsXRayOpacity: 0.01,
      ghostChamsColor2: 'not-a-hex',
      ghostChamsXRayColor: '',
    });
    const migratedChams = loadSavedViewerSettings();
    assert.equal(migratedChams.ghostChamsMode, 'glow');
    assert.equal(migratedChams.ghostChamsXRay, true);
    assert.equal(migratedChams.ghostChamsAnimSpeed, 3);
    assert.equal(migratedChams.ghostChamsPatternScale, 0.5);
    assert.equal(migratedChams.ghostChamsXRayOpacity, 0.15);
    assert.equal(migratedChams.ghostChamsColor2, undefined);
    assert.equal(migratedChams.ghostChamsXRayColor, '');

    stored = JSON.stringify({ ghostChamsMode: 'xray' });
    const legacyXray = loadSavedViewerSettings();
    assert.equal(legacyXray.ghostChamsMode, 'normal');
    assert.equal(legacyXray.ghostChamsXRay, true);
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
  const race = renderToStaticMarkup(createElement(SettingsModal, {
    open: true, page: 'drone', viewerSettings: { ...DEFAULT_VIEWER_SETTINGS, droneVersion: 'v4',
      droneV4: { ...DEFAULT_VIEWER_SETTINGS.droneV4, mode: 'leader' } },
  }));
  for (const label of ['Drone v3 (Director)', 'Drone v4 (Race)', 'First place', 'Follow player', 'Frame two close runners', 'Max pace gap', 'Restore race defaults', 'Minimum shot', 'Drone motion', 'Glide']) {
    assert.ok(race.includes(label), label);
  }
  assert.ok(!race.includes('Drone v1') && !race.includes('Drone v2'));

  // Chams Studio search keywords, gallery UI & per-runner chams overrides
  for (const term of [
    'galaxy', 'iridescent', 'pearl', 'neon', 'plasma', 'circuit', 'toxic',
    'glitch', 'scanline', 'water flow', 'latex', 'glossy', 'energy',
    'rainbow', 'outline', 'chams', 'xray',
  ]) {
    assert.ok(searchSettings(term).includes('models'), `search "${term}" should match models`);
  }
  const chamsDefault = renderToStaticMarkup(createElement(SettingsModal, {
    open: true, page: 'models', viewerSettings: DEFAULT_VIEWER_SETTINGS,
  }));
  for (const token of [
    'role="radiogroup"', 'aria-label="Chams style"', 'Visual Presets', 'Chams Studio',
    'Cinematic TF2', 'Ghost Tint', 'Far Overview', 'X-Ray Chams',
    'Cyber Neon', 'Cosmic Galaxy', 'Iridescent Pearl', 'Energy Shield',
    'Classic', 'Material', 'Luminous', 'Animated',
    'Water Flow', 'Glow Outline', 'Galaxy', 'Iridescent', 'Circuit', 'Toxic', 'Glitch', 'Energy',
    'Through-Walls X-Ray', 'runner as Standard TF2',
  ]) {
    assert.ok(chamsDefault.includes(token), `models page missing ${token}`);
  }
  const chamsGalaxy = renderToStaticMarkup(createElement(SettingsModal, {
    open: true, page: 'models',
    viewerSettings: { ...DEFAULT_VIEWER_SETTINGS, ghostChamsMode: 'galaxy', ghostChamsXRay: true },
  }));
  for (const token of [
    'aria-label="X-Ray opacity"', 'aria-label="X-Ray color"',
    'aria-label="Secondary chams color"', 'aria-label="Chams animation speed"',
    'aria-label="Chams pattern scale"', 'Apply to all',
  ]) {
    assert.ok(chamsGalaxy.includes(token), `galaxy+xray models page missing ${token}`);
  }
  const runnersCustom = renderToStaticMarkup(createElement(SettingsModal, {
    open: true, page: 'runners',
    viewerSettings: {
      ...DEFAULT_VIEWER_SETTINGS,
      slotModelOverrides: ['standard', 'galaxy', 'neon', ...DEFAULT_VIEWER_SETTINGS.slotModelOverrides.slice(3)],
    },
  }));
  for (const token of ['3 custom', '<optgroup label="Animated">', 'Galaxy', 'Iridescent', 'Water Flow']) {
    assert.ok(runnersCustom.includes(token), `runners page missing ${token}`);
  }

  // Update notification banner, popup, modal & Settings -> System search/controls
  assert.ok(searchSettings('update').includes('files'), 'search "update" should match files');
  assert.ok(searchSettings('version').includes('files'), 'search "version" should match files');
  const { UpdateMenuBanner, UpdateToastPopup, UpdateDetailsModal } = await vite.ssrLoadModule('/src/ui/UpdateNotifier.tsx');
  const sampleUpdate = {
    currentVersion: '1.3.0',
    latestVersion: '1.4.0',
    updateAvailable: true,
    releaseName: 'JumpLab v1.4.0',
    releaseUrl: 'https://github.com/Jadro20/JumpLab/releases/tag/v1.4.0',
    downloadUrl: 'https://github.com/Jadro20/JumpLab/releases/download/v1.4.0/jumplab-v1.4.0-win64.zip',
    assetName: 'jumplab-v1.4.0-win64.zip',
    assetSizeBytes: 9040000,
    publishedAt: '2026-12-18T18:00:00Z',
    highlights: ['Automatic update notifications with direct ZIP download.'],
    checkedAt: 1797618600,
    status: 'update-available',
  };
  const bannerHtml = renderToStaticMarkup(createElement(UpdateMenuBanner, {
    info: sampleUpdate, onDetails: () => {}, onDismiss: () => {},
  }));
  for (const token of ['New version available', 'v1.3.0', 'v1.4.0', 'Download ZIP', 'jumplab-v1.4.0-win64.zip']) {
    assert.ok(bannerHtml.includes(token), `UpdateMenuBanner missing ${token}`);
  }
  const popupHtml = renderToStaticMarkup(createElement(UpdateToastPopup, {
    info: sampleUpdate, onDetails: () => {}, onSnooze: () => {}, onDismiss: () => {},
  }));
  assert.ok(popupHtml.includes('JumpLab v1.4.0 is out!') && popupHtml.includes('Skip v1.4.0'));
  const modalHtml = renderToStaticMarkup(createElement(UpdateDetailsModal, {
    open: true, info: sampleUpdate, onClose: () => {}, onDismiss: () => {},
  }));
  assert.ok(modalHtml.includes('Update Available') && modalHtml.includes('How to update:') && modalHtml.includes('GitHub Release'));
  const filesWithUpdate = renderToStaticMarkup(createElement(SettingsModal, {
    open: true, page: 'files', viewerSettings: DEFAULT_VIEWER_SETTINGS, updateInfo: sampleUpdate,
  }));
  assert.ok(filesWithUpdate.includes('JumpLab Updates') && filesWithUpdate.includes('v1.4.0 available') && filesWithUpdate.includes('Check for updates'));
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
