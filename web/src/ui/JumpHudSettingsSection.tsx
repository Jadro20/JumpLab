import React from 'react';
import { Move, RotateCcw } from 'lucide-react';
import {
  CrosshairStyle,
  DEFAULT_JUMP_HUD_CONFIG,
  HudPositionPreset,
  JUMP_HUD_PRESETS,
  JumpHudConfig,
  KeysLayoutStyle,
  SpeedoColorMode,
  SpeedoMetricMode,
} from '../engine/JumpHudConfig';

interface JumpHudSettingsSectionProps {
  tab: HudTab;
  showSpeedoHeighto: boolean;
  showInputKeys: boolean;
  showShotCadenceHud: boolean;
  config: JumpHudConfig;
  dragMode: boolean;
  onToggleDragMode: (enabled: boolean) => void;
  onChangeShowSpeedoHeighto: (enabled: boolean) => void;
  onChangeShowInputKeys: (enabled: boolean) => void;
  onChangeShowShotCadenceHud: (enabled: boolean) => void;
  onChangeConfig: (patch: Partial<JumpHudConfig>) => void;
}

type HudTab = 'speedo' | 'keys' | 'crosshair';

const POSITION_OPTIONS: { value: HudPositionPreset; label: string }[] = [
  { value: 'default', label: 'Default (Auto)' },
  { value: 'below-crosshair', label: 'Below Crosshair' },
  { value: 'above-crosshair', label: 'Above Crosshair' },
  { value: 'bottom-center', label: 'Bottom Center' },
  { value: 'top-center', label: 'Top Center' },
  { value: 'bottom-left', label: 'Bottom Left' },
  { value: 'bottom-right', label: 'Bottom Right' },
  { value: 'mid-left', label: 'Mid Left' },
  { value: 'mid-right', label: 'Mid Right' },
];

export const JumpHudSettingsSection: React.FC<JumpHudSettingsSectionProps> = ({
  tab,
  showSpeedoHeighto,
  showInputKeys,
  showShotCadenceHud,
  config,
  dragMode,
  onToggleDragMode,
  onChangeShowSpeedoHeighto,
  onChangeShowInputKeys,
  onChangeShowShotCadenceHud,
  onChangeConfig,
}) => {

  return (
    <div className="space-y-3">
      {/* Header + Drag-to-move + Reset */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold uppercase tracking-wider text-amber-300/90">
          JumpHUD Studio
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onToggleDragMode(!dragMode)}
            title="Unlock dragging Speedo & Input Keys directly on the 3D viewport"
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold transition ${
              dragMode
                ? 'border-amber-400 bg-amber-500/25 text-amber-200 shadow-[0_0_8px_rgba(245,158,11,0.3)]'
                : 'border-zinc-700 bg-zinc-800/90 text-zinc-300 hover:border-amber-500/50 hover:text-amber-200'
            }`}
          >
            <Move className="h-3 w-3" />
            {dragMode ? 'Dragging ON' : 'Drag HUD'}
          </button>
          <button
            type="button"
            onClick={() => {
              onChangeShowSpeedoHeighto(true);
              onChangeShowInputKeys(true);
              onChangeConfig({ ...DEFAULT_JUMP_HUD_CONFIG });
            }}
            title="Reset JumpHUD layout & styling to defaults"
            className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/90 px-2 py-0.5 text-[10px] text-zinc-300 hover:text-zinc-100"
          >
            <RotateCcw className="h-2.5 w-2.5" />
            Reset
          </button>
        </div>
      </div>

      {/* Quick JumpHUD Presets */}
      <div className="flex flex-wrap items-center gap-1">
        {JUMP_HUD_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            title={preset.description}
            onClick={() => {
              onChangeShowSpeedoHeighto(true);
              onChangeShowInputKeys(true);
              onChangeConfig(preset.patch);
            }}
            className="rounded border border-zinc-700/80 bg-zinc-950/70 px-2 py-0.5 text-[10px] font-medium text-zinc-200 hover:border-amber-500/50 hover:bg-amber-500/10 hover:text-amber-200"
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* Master visibility switches */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-y border-zinc-800/70 py-2">
        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-200">
          <input
            type="checkbox"
            checked={showSpeedoHeighto}
            onChange={(e) => onChangeShowSpeedoHeighto(e.target.checked)}
          />
          Speedo &amp; Heighto
        </label>
        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-200">
          <input
            type="checkbox"
            checked={showInputKeys}
            onChange={(e) => onChangeShowInputKeys(e.target.checked)}
          />
          Input Keys
        </label>
        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-200">
          <input
            type="checkbox"
            checked={showShotCadenceHud}
            onChange={(e) => onChangeShowShotCadenceHud(e.target.checked)}
          />
          Shot Cadence HUD
        </label>
      </div>

      {/* TAB 1: Speedo & Heighto */}
      {tab === 'speedo' && (
        <div className="space-y-2.5 text-[11px]">
          <div className="grid grid-cols-2 gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 text-zinc-200">
              <input
                type="checkbox"
                checked={config.showSpeedo}
                onChange={(e) => onChangeConfig({ showSpeedo: e.target.checked })}
              />
              Show Speedo
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-zinc-200">
              <input
                type="checkbox"
                checked={config.showHeighto}
                onChange={(e) => onChangeConfig({ showHeighto: e.target.checked })}
              />
              Show Heighto
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-zinc-300">
              <input
                type="checkbox"
                checked={config.speedoShowBar}
                onChange={(e) => onChangeConfig({ speedoShowBar: e.target.checked })}
              />
              Horizontal Speed Bar
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-zinc-300">
              <input
                type="checkbox"
                checked={config.heightoShowBar}
                onChange={(e) => onChangeConfig({ heightoShowBar: e.target.checked })}
              />
              Vertical Heighto Bar
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-zinc-300">
              <input
                type="checkbox"
                checked={config.speedoShowSubStats}
                onChange={(e) => onChangeConfig({ speedoShowSubStats: e.target.checked })}
              />
              Sub-Stats (A / V)
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-zinc-300">
              <input
                type="checkbox"
                checked={config.speedoShowPeak && config.heightoShowPeak}
                onChange={(e) =>
                  onChangeConfig({
                    speedoShowPeak: e.target.checked,
                    heightoShowPeak: e.target.checked,
                  })
                }
              />
              Peak Hold (PK)
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[10px] text-zinc-400">Primary Metric</label>
              <select
                aria-label="Primary metric"
                value={config.speedoMetric}
                onChange={(e) =>
                  onChangeConfig({ speedoMetric: e.target.value as SpeedoMetricMode })
                }
                className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-zinc-100"
              >
                <option value="horizontal">Horizontal (H)</option>
                <option value="abs">Absolute 3D (A)</option>
                <option value="vertical">Vertical (V)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-zinc-400">Speed Color</label>
              <div className="flex items-center gap-1">
                <select
                  aria-label="Speed color"
                  value={config.speedoColorMode}
                  onChange={(e) =>
                    onChangeConfig({ speedoColorMode: e.target.value as SpeedoColorMode })
                  }
                  className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-zinc-100"
                >
                  <option value="dynamic">Dynamic Tiers</option>
                  <option value="white">Clean White</option>
                  <option value="amber">Amber</option>
                  <option value="cyan">Cyan</option>
                  <option value="emerald">Emerald</option>
                  <option value="custom">Custom Color</option>
                </select>
                {config.speedoColorMode === 'custom' && (
                  <input
                    type="color"
                    aria-label="Custom speed color"
                    value={config.speedoCustomColor}
                    onChange={(e) => onChangeConfig({ speedoCustomColor: e.target.value })}
                    className="h-6 w-7 shrink-0 cursor-pointer rounded border border-zinc-700 bg-transparent p-0"
                  />
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="mb-0.5 flex justify-between text-[10px] text-zinc-400">
                <span>Size</span>
                <span className="font-mono text-amber-300">{config.speedoScale.toFixed(2)}×</span>
              </div>
              <input
                type="range"
                min={0.6}
                max={2.0}
                step={0.05}
                aria-label="Speedo size"
                value={config.speedoScale}
                onChange={(e) => onChangeConfig({ speedoScale: Number(e.target.value) })}
                className="w-full"
              />
            </div>
            <div>
              <div className="mb-0.5 flex justify-between text-[10px] text-zinc-400">
                <span>Background</span>
                <span className="font-mono text-zinc-200">
                  {config.speedoBgOpacity <= 0.04
                    ? 'None'
                    : `${Math.round(config.speedoBgOpacity * 100)}%`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                aria-label="Speedo background opacity"
                value={config.speedoBgOpacity}
                onChange={(e) => onChangeConfig({ speedoBgOpacity: Number(e.target.value) })}
                className="w-full"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="mb-0.5 flex justify-between text-[10px] text-zinc-400">
                <span>Speed Bar Max</span>
                <span className="font-mono text-zinc-200">{config.speedoBarMax} u/s</span>
              </div>
              <input
                type="range"
                min={1000}
                max={3500}
                step={100}
                aria-label="Speed bar maximum"
                value={config.speedoBarMax}
                onChange={(e) => onChangeConfig({ speedoBarMax: Number(e.target.value) })}
                className="w-full"
              />
            </div>
            <div>
              <div className="mb-0.5 flex justify-between text-[10px] text-zinc-400">
                <span>Heighto Bar Max</span>
                <span className="font-mono text-zinc-200">{config.heightoBarMax}u</span>
              </div>
              <input
                type="range"
                min={250}
                max={1500}
                step={50}
                aria-label="Height bar maximum"
                value={config.heightoBarMax}
                onChange={(e) => onChangeConfig({ heightoBarMax: Number(e.target.value) })}
                className="w-full"
              />
            </div>
          </div>

          {/* Position & fine offsets */}
          <div className="space-y-2 rounded border border-zinc-800/80 bg-zinc-950/50 p-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[10px] text-zinc-400">Position</label>
              <select
                aria-label="Speedo position"
                value={config.speedoPosition}
                onChange={(e) =>
                  onChangeConfig({
                    speedoPosition: e.target.value as HudPositionPreset,
                    speedoOffsetX: 0,
                    speedoOffsetY: 0,
                  })
                }
                className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-100"
              >
                {POSITION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="mb-0.5 flex justify-between text-[10px] text-zinc-400">
                  <span>Offset X</span>
                  <span className="font-mono text-zinc-200">{config.speedoOffsetX}px</span>
                </div>
                <input
                  type="range"
                  min={-480}
                  max={480}
                  step={4}
                  aria-label="Speedo horizontal offset"
                  value={config.speedoOffsetX}
                  onChange={(e) => onChangeConfig({ speedoOffsetX: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
              <div>
                <div className="mb-0.5 flex justify-between text-[10px] text-zinc-400">
                  <span>Offset Y</span>
                  <span className="font-mono text-zinc-200">{config.speedoOffsetY}px</span>
                </div>
                <input
                  type="range"
                  min={-300}
                  max={300}
                  step={4}
                  aria-label="Speedo vertical offset"
                  value={config.speedoOffsetY}
                  onChange={(e) => onChangeConfig({ speedoOffsetY: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Input Keys Visualizer */}
      {tab === 'keys' && (
        <div className="space-y-2.5 text-[11px]">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[10px] text-zinc-400">Keycap Layout</label>
              <select
                aria-label="Key layout"
                value={config.keysLayout}
                onChange={(e) =>
                  onChangeConfig({ keysLayout: e.target.value as KeysLayoutStyle })
                }
                className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-zinc-100"
              >
                <option value="standard">Standard Cluster</option>
                <option value="compact">Compact Cluster</option>
                <option value="inline">Single-Row Strip</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-zinc-400">Active Key Color</label>
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Key color mode"
                  value={config.keysActiveColor === 'auto' ? 'auto' : 'custom'}
                  onChange={(e) =>
                    onChangeConfig({
                      keysActiveColor: e.target.value === 'auto' ? 'auto' : '#f59e0b',
                    })
                  }
                  className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-zinc-100"
                >
                  <option value="auto">Auto (JumpHUD)</option>
                  <option value="custom">Custom Accent</option>
                </select>
                {config.keysActiveColor !== 'auto' && (
                  <input
                    type="color"
                    aria-label="Active key color"
                    value={config.keysActiveColor}
                    onChange={(e) => onChangeConfig({ keysActiveColor: e.target.value })}
                    className="h-6 w-7 shrink-0 cursor-pointer rounded border border-zinc-700 bg-transparent p-0"
                  />
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <label className="flex cursor-pointer items-center gap-1.5 text-zinc-200">
              <input
                type="checkbox"
                checked={config.keysShowMouse}
                onChange={(e) => onChangeConfig({ keysShowMouse: e.target.checked })}
              />
              Show M1 / M2 Buttons
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-zinc-200">
              <input
                type="checkbox"
                checked={config.keysShowStickyPanel}
                onChange={(e) => onChangeConfig({ keysShowStickyPanel: e.target.checked })}
              />
              Demoman Charge &amp; Stickies
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="mb-0.5 flex justify-between text-[10px] text-zinc-400">
                <span>Size</span>
                <span className="font-mono text-amber-300">{config.keysScale.toFixed(2)}×</span>
              </div>
              <input
                type="range"
                min={0.6}
                max={2.0}
                step={0.05}
                aria-label="Key size"
                value={config.keysScale}
                onChange={(e) => onChangeConfig({ keysScale: Number(e.target.value) })}
                className="w-full"
              />
            </div>
            <div>
              <div className="mb-0.5 flex justify-between text-[10px] text-zinc-400">
                <span>Background</span>
                <span className="font-mono text-zinc-200">
                  {config.keysBgOpacity <= 0.04
                    ? 'None'
                    : `${Math.round(config.keysBgOpacity * 100)}%`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                aria-label="Key background opacity"
                value={config.keysBgOpacity}
                onChange={(e) => onChangeConfig({ keysBgOpacity: Number(e.target.value) })}
                className="w-full"
              />
            </div>
          </div>

          <div className="space-y-2 rounded border border-zinc-800/80 bg-zinc-950/50 p-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[10px] text-zinc-400">Position</label>
              <select
                aria-label="Key position"
                value={config.keysPosition}
                onChange={(e) =>
                  onChangeConfig({
                    keysPosition: e.target.value as HudPositionPreset,
                    keysOffsetX: 0,
                    keysOffsetY: 0,
                  })
                }
                className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-100"
              >
                {POSITION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="mb-0.5 flex justify-between text-[10px] text-zinc-400">
                  <span>Offset X</span>
                  <span className="font-mono text-zinc-200">{config.keysOffsetX}px</span>
                </div>
                <input
                  type="range"
                  min={-480}
                  max={480}
                  step={4}
                  aria-label="Keys horizontal offset"
                  value={config.keysOffsetX}
                  onChange={(e) => onChangeConfig({ keysOffsetX: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
              <div>
                <div className="mb-0.5 flex justify-between text-[10px] text-zinc-400">
                  <span>Offset Y</span>
                  <span className="font-mono text-zinc-200">{config.keysOffsetY}px</span>
                </div>
                <input
                  type="range"
                  min={-300}
                  max={300}
                  step={4}
                  aria-label="Keys vertical offset"
                  value={config.keysOffsetY}
                  onChange={(e) => onChangeConfig({ keysOffsetY: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Crosshair */}
      {tab === 'crosshair' && (
        <div className="space-y-2.5 text-[11px]">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[10px] text-zinc-400">Reticle Style</label>
              <select
                aria-label="Reticle style"
                value={config.crosshairStyle}
                onChange={(e) =>
                  onChangeConfig({ crosshairStyle: e.target.value as CrosshairStyle })
                }
                className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-zinc-100"
              >
                <option value="cross">Cross</option>
                <option value="cross-dot">Cross + Dot</option>
                <option value="dot">Dot</option>
                <option value="circle">Circle + Dot</option>
                <option value="none">Hidden</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10px] text-zinc-400">Color &amp; Outline</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Crosshair color"
                  value={config.crosshairColor}
                  onChange={(e) => onChangeConfig({ crosshairColor: e.target.value })}
                  className="h-6 w-8 cursor-pointer rounded border border-zinc-700 bg-transparent p-0"
                />
                {['#ffffff', '#4ade80', '#22d3ee', '#facc15', '#f43f5e'].map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    title={hex}
                    onClick={() => onChangeConfig({ crosshairColor: hex })}
                    style={{ backgroundColor: hex }}
                    className="h-4 w-4 rounded-full border border-zinc-700 hover:scale-110 transition"
                  />
                ))}
              </div>
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-1.5 text-zinc-200">
            <input
              type="checkbox"
              checked={config.crosshairOutline}
              onChange={(e) => onChangeConfig({ crosshairOutline: e.target.checked })}
            />
            Dark Contrast Outline
          </label>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <div className="mb-0.5 flex justify-between text-[10px] text-zinc-400">
                <span>Size</span>
                <span className="font-mono text-zinc-200">{config.crosshairSize}px</span>
              </div>
              <input
                type="range"
                min={7}
                max={35}
                step={2}
                aria-label="Crosshair size"
                value={config.crosshairSize}
                onChange={(e) => onChangeConfig({ crosshairSize: Number(e.target.value) })}
                className="w-full"
              />
            </div>
            <div>
              <div className="mb-0.5 flex justify-between text-[10px] text-zinc-400">
                <span>Thickness</span>
                <span className="font-mono text-zinc-200">{config.crosshairThickness}px</span>
              </div>
              <input
                type="range"
                min={1}
                max={4}
                step={1}
                aria-label="Crosshair thickness"
                value={config.crosshairThickness}
                onChange={(e) => onChangeConfig({ crosshairThickness: Number(e.target.value) })}
                className="w-full"
              />
            </div>
            <div>
              <div className="mb-0.5 flex justify-between text-[10px] text-zinc-400">
                <span>Gap</span>
                <span className="font-mono text-zinc-200">{config.crosshairGap}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={10}
                step={1}
                aria-label="Crosshair gap"
                value={config.crosshairGap}
                onChange={(e) => onChangeConfig({ crosshairGap: Number(e.target.value) })}
                className="w-full"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
