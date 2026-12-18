import React, { useState } from 'react';
import {
  CHAMS_ACCENT_SWATCHES,
  CHAMS_CATEGORIES,
  CHAMS_STYLE_CATALOG,
  type CanonicalChamsMode,
  type ChamsCategory,
  getChamsStyleDef,
  resolveCanonicalChamsMode,
} from '../render/ChamsStyles';
import {
  type ChamsLookPreset,
  ITEM_CHAMS_PRESETS,
} from '../render/WeaponChams';
import type { ViewerSettings } from '../modes/DualPovRenderer';

interface ChamsPickerProps {
  title: string;
  subtitle: string;
  ariaPrefix: string;
  enabled: boolean;
  onToggleEnabled: (enabled: boolean) => void;
  styleMode: ViewerSettings['weaponChamsStyle'];
  onChangeStyle: (mode: CanonicalChamsMode) => void;
  color: string;
  onChangeColor: (hex: string) => void;
  color2: string;
  onChangeColor2: (hex: string) => void;
  animSpeed: number;
  onChangeAnimSpeed: (v: number) => void;
  patternScale: number;
  onChangePatternScale: (v: number) => void;
  tintStrength: number;
  onChangeTintStrength: (v: number) => void;
  rimGlow: number;
  onChangeRimGlow: (v: number) => void;
  opacity: number;
  onChangeOpacity: (v: number) => void;
  onApplyPreset: (preset: ChamsLookPreset) => void;
  extraControls?: React.ReactNode;
}

const MiniChamsStudioPicker: React.FC<ChamsPickerProps> = ({
  title,
  subtitle,
  ariaPrefix,
  enabled,
  onToggleEnabled,
  styleMode,
  onChangeStyle,
  color,
  onChangeColor,
  color2,
  onChangeColor2,
  animSpeed,
  onChangeAnimSpeed,
  patternScale,
  onChangePatternScale,
  tintStrength,
  onChangeTintStrength,
  rimGlow,
  onChangeRimGlow,
  opacity,
  onChangeOpacity,
  onApplyPreset,
  extraControls,
}) => {
  const [filter, setFilter] = useState<'all' | ChamsCategory>('all');
  const canonical = resolveCanonicalChamsMode(styleMode);
  const activeDef = getChamsStyleDef(styleMode);
  const visible =
    filter === 'all'
      ? CHAMS_STYLE_CATALOG.filter((s) => s.id !== 'standard')
      : CHAMS_STYLE_CATALOG.filter((s) => s.id !== 'standard' && s.category === filter);

  return (
    <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[12px] font-semibold text-zinc-100">{title}</div>
          <div className="text-[11px] text-zinc-400">{subtitle}</div>
        </div>
        <label className="flex items-center gap-1.5 cursor-pointer text-[11px] font-medium text-amber-300 shrink-0">
          <input
            type="checkbox"
            aria-label={`Enable ${ariaPrefix}`}
            checked={enabled}
            onChange={(e) => onToggleEnabled(e.target.checked)}
          />
          {enabled ? 'On' : 'Off'}
        </label>
      </div>

      {enabled && (
        <div className="space-y-3 pt-1 border-t border-zinc-800/70">
          {extraControls}

          {/* Independent Quick Presets */}
          <div className="space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Quick Presets
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ITEM_CHAMS_PRESETS.map((preset) => {
                const isActive =
                  canonical === preset.style &&
                  color.toLowerCase() === preset.color.toLowerCase() &&
                  color2.toLowerCase() === preset.color2.toLowerCase();
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onApplyPreset(preset)}
                    className={
                      isActive
                        ? 'rounded-md border border-amber-500/60 bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-200'
                        : 'rounded-md border border-zinc-800 bg-zinc-900/90 px-2 py-0.5 text-[10px] text-zinc-300 hover:border-zinc-600 hover:text-zinc-100'
                    }
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>Primary color</span>
                <span className="font-mono text-[10px] text-zinc-300">
                  {color || 'Runner'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  aria-label={`${ariaPrefix} primary color`}
                  value={color || '#f59e0b'}
                  onChange={(e) => onChangeColor(e.target.value)}
                  className="h-6 w-8 cursor-pointer rounded border border-zinc-700 bg-zinc-900 p-0.5"
                />
                <div className="flex flex-wrap gap-1">
                  {CHAMS_ACCENT_SWATCHES.slice(0, 5).map((sw) => (
                    <button
                      key={sw.hex}
                      type="button"
                      title={sw.label}
                      aria-label={`${ariaPrefix} color ${sw.label}`}
                      onClick={() => onChangeColor(sw.hex)}
                      className="chams-accent-dot"
                      style={{
                        background: sw.hex,
                        outline:
                          color.toLowerCase() === sw.hex.toLowerCase()
                            ? '2px solid #f59e0b'
                            : undefined,
                      }}
                    />
                  ))}
                </div>
                {color && (
                  <button
                    type="button"
                    onClick={() => onChangeColor('')}
                    className="text-[10px] text-zinc-400 hover:text-amber-300 px-1"
                    title="Match runner color"
                  >
                    Auto
                  </button>
                )}
              </div>
            </div>

            {activeDef.usesSecondaryColor && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Secondary accent</span>
                  <span className="font-mono text-[10px] text-zinc-300">{color2}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    aria-label={`${ariaPrefix} secondary color`}
                    value={color2}
                    onChange={(e) => onChangeColor2(e.target.value)}
                    className="h-6 w-8 cursor-pointer rounded border border-zinc-700 bg-zinc-900 p-0.5"
                  />
                  <div className="flex flex-wrap gap-1">
                    {CHAMS_ACCENT_SWATCHES.slice(0, 5).map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        title={sw.label}
                        onClick={() => onChangeColor2(sw.hex)}
                        className="chams-accent-dot"
                        style={{
                          background: sw.hex,
                          outline:
                            color2.toLowerCase() === sw.hex.toLowerCase()
                              ? '2px solid #f59e0b'
                              : undefined,
                        }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="chams-filter-bar" role="group" aria-label={`${ariaPrefix} style filter`}>
            <button
              type="button"
              className="chams-filter-btn"
              aria-pressed={filter === 'all'}
              onClick={() => setFilter('all')}
            >
              All
            </button>
            {CHAMS_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className="chams-filter-btn"
                aria-pressed={filter === cat.id}
                onClick={() => setFilter(cat.id)}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="chams-gallery" role="radiogroup" aria-label={`${ariaPrefix} style`}>
            {visible.map((style) => {
              const selected = canonical === style.id;
              return (
                <button
                  key={style.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  title={style.description}
                  onClick={() => {
                    onChangeStyle(style.id);
                    if (style.usesSecondaryColor) {
                      onChangeColor2(style.defaultColor2);
                    }
                  }}
                  className="chams-card"
                  data-selected={selected ? 'true' : undefined}
                >
                  <span
                    className="chams-swatch"
                    style={{ background: style.previewGradient }}
                  >
                    {style.animated && (
                      <span className="chams-anim-dot" title="Animated shader" />
                    )}
                  </span>
                  <span className="chams-card-label">{style.label}</span>
                </button>
              );
            })}
          </div>

          {/* Independent Shader Tuning Sliders (separate from Player Chams!) */}
          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 pt-2 border-t border-zinc-800/70 text-[11px]">
            <div>
              <div className="mb-1 flex justify-between text-zinc-400">
                <span>Animation Speed</span>
                <span className="font-mono text-zinc-200">{animSpeed.toFixed(2)}×</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={3.0}
                step={0.05}
                aria-label={`${ariaPrefix} animation speed`}
                value={animSpeed}
                onChange={(e) => onChangeAnimSpeed(Number(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-zinc-400">
                <span>Pattern Scale</span>
                <span className="font-mono text-zinc-200">{patternScale.toFixed(2)}×</span>
              </div>
              <input
                type="range"
                min={0.3}
                max={3.0}
                step={0.05}
                aria-label={`${ariaPrefix} pattern scale`}
                value={patternScale}
                onChange={(e) => onChangePatternScale(Number(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-zinc-400">
                <span>Color Tint</span>
                <span className="font-mono text-zinc-200">{Math.round(tintStrength * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1.0}
                step={0.05}
                aria-label={`${ariaPrefix} color tint`}
                value={tintStrength}
                onChange={(e) => onChangeTintStrength(Number(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-zinc-400">
                <span>Rim Glow</span>
                <span className="font-mono text-zinc-200">{Math.round(rimGlow * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.05}
                aria-label={`${ariaPrefix} rim glow`}
                value={rimGlow}
                onChange={(e) => onChangeRimGlow(Number(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>

            <div className="col-span-2">
              <div className="mb-1 flex justify-between text-zinc-400">
                <span>Opacity</span>
                <span className="font-mono font-semibold text-sky-400">
                  {Math.round(opacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.2}
                max={1.0}
                step={0.05}
                aria-label={`${ariaPrefix} opacity`}
                value={opacity}
                onChange={(e) => onChangeOpacity(Number(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export interface WeaponViewmodelControlsProps {
  viewerSettings: ViewerSettings;
  onChangeViewerSettings: (patch: Partial<ViewerSettings>) => void;
}

/**
 * Viewmodel FOV slider + Minmode toggle rendered inside Settings → Weapons.
 */
export const ViewmodelTuningSection: React.FC<WeaponViewmodelControlsProps> = ({
  viewerSettings,
  onChangeViewerSettings,
}) => (
  <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/50 p-3 space-y-2.5">
    <div>
      <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-400">
        <span>Viewmodel FOV</span>
        <span className="font-mono text-amber-300">
          {Math.round(viewerSettings.viewmodelFov)}°
        </span>
      </div>
      <input
        type="range"
        aria-label="Viewmodel FOV"
        min={54}
        max={100}
        step={1}
        value={viewerSettings.viewmodelFov}
        onChange={(e) =>
          onChangeViewerSettings({ viewmodelFov: Number(e.target.value) })
        }
        className="w-full accent-amber-500"
      />
      <div className="mt-0.5 flex justify-between text-[10px] text-zinc-500">
        <span>54° (TF2 Default)</span>
        <span>70° (Jump)</span>
        <span>100° (Wide)</span>
      </div>
    </div>
    <label className="flex items-center gap-2 cursor-pointer text-[12px] text-zinc-300">
      <input
        type="checkbox"
        aria-label="Minimal viewmodels"
        checked={viewerSettings.viewmodelMinmode}
        onChange={(e) =>
          onChangeViewerSettings({ viewmodelMinmode: e.target.checked })
        }
      />
      Minimal viewmodels (tf_use_min_viewmodels)
    </label>
  </div>
);

/**
 * Modular Weapon Chams Studio section (POV + 3rd-person) rendered inside Settings → Weapons.
 */
export const WeaponChamsSection: React.FC<WeaponViewmodelControlsProps> = ({
  viewerSettings,
  onChangeViewerSettings,
}) => (
  <MiniChamsStudioPicker
    title="Weapon Chams Studio"
    subtitle="Apply any Chams shader style (Solid, Glow, Iridescent, Neon, Galaxy, Energy) to weapons."
    ariaPrefix="Weapon Chams"
    enabled={viewerSettings.weaponChamsEnabled}
    onToggleEnabled={(weaponChamsEnabled) =>
      onChangeViewerSettings({ weaponChamsEnabled })
    }
    styleMode={viewerSettings.weaponChamsStyle}
    onChangeStyle={(weaponChamsStyle) =>
      onChangeViewerSettings({ weaponChamsStyle })
    }
    color={viewerSettings.weaponChamsColor}
    onChangeColor={(weaponChamsColor) =>
      onChangeViewerSettings({ weaponChamsColor })
    }
    color2={viewerSettings.weaponChamsColor2}
    onChangeColor2={(weaponChamsColor2) =>
      onChangeViewerSettings({ weaponChamsColor2 })
    }
    animSpeed={viewerSettings.weaponChamsAnimSpeed}
    onChangeAnimSpeed={(weaponChamsAnimSpeed) =>
      onChangeViewerSettings({ weaponChamsAnimSpeed })
    }
    patternScale={viewerSettings.weaponChamsPatternScale}
    onChangePatternScale={(weaponChamsPatternScale) =>
      onChangeViewerSettings({ weaponChamsPatternScale })
    }
    tintStrength={viewerSettings.weaponChamsTintStrength}
    onChangeTintStrength={(weaponChamsTintStrength) =>
      onChangeViewerSettings({ weaponChamsTintStrength })
    }
    rimGlow={viewerSettings.weaponChamsRimGlow}
    onChangeRimGlow={(weaponChamsRimGlow) =>
      onChangeViewerSettings({ weaponChamsRimGlow })
    }
    opacity={viewerSettings.weaponChamsOpacity}
    onChangeOpacity={(weaponChamsOpacity) =>
      onChangeViewerSettings({ weaponChamsOpacity })
    }
    onApplyPreset={(p) =>
      onChangeViewerSettings({
        weaponChamsEnabled: true,
        weaponChamsStyle: p.style,
        weaponChamsColor: p.color,
        weaponChamsColor2: p.color2,
        weaponChamsAnimSpeed: p.animSpeed,
        weaponChamsPatternScale: p.patternScale,
        weaponChamsTintStrength: p.tintStrength,
        weaponChamsRimGlow: p.rimGlow,
        weaponChamsOpacity: p.opacity,
      })
    }
    extraControls={
      <div className="flex flex-wrap gap-3 text-[11px] text-zinc-300">
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={viewerSettings.weaponChamsApplyPov}
            onChange={(e) =>
              onChangeViewerSettings({ weaponChamsApplyPov: e.target.checked })
            }
          />
          POV viewmodel
        </label>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={viewerSettings.weaponChamsApplyThirdPerson}
            onChange={(e) =>
              onChangeViewerSettings({
                weaponChamsApplyThirdPerson: e.target.checked,
              })
            }
          />
          3rd-person weapons
        </label>
      </div>
    }
  />
);

/**
 * Modular Rocket & Projectile Chams Studio section rendered inside Settings → Projectiles.
 */
export const RocketChamsSection: React.FC<WeaponViewmodelControlsProps> = ({
  viewerSettings,
  onChangeViewerSettings,
}) => (
  <MiniChamsStudioPicker
    title="Rocket & Projectile Chams"
    subtitle="Customize flying rockets, pipes, and stickybombs with any Chams Studio shader."
    ariaPrefix="Rocket Chams"
    enabled={viewerSettings.rocketChamsEnabled}
    onToggleEnabled={(rocketChamsEnabled) =>
      onChangeViewerSettings({ rocketChamsEnabled })
    }
    styleMode={viewerSettings.rocketChamsStyle}
    onChangeStyle={(rocketChamsStyle) =>
      onChangeViewerSettings({ rocketChamsStyle })
    }
    color={viewerSettings.rocketChamsColor}
    onChangeColor={(rocketChamsColor) =>
      onChangeViewerSettings({ rocketChamsColor })
    }
    color2={viewerSettings.rocketChamsColor2}
    onChangeColor2={(rocketChamsColor2) =>
      onChangeViewerSettings({ rocketChamsColor2 })
    }
    animSpeed={viewerSettings.rocketChamsAnimSpeed}
    onChangeAnimSpeed={(rocketChamsAnimSpeed) =>
      onChangeViewerSettings({ rocketChamsAnimSpeed })
    }
    patternScale={viewerSettings.rocketChamsPatternScale}
    onChangePatternScale={(rocketChamsPatternScale) =>
      onChangeViewerSettings({ rocketChamsPatternScale })
    }
    tintStrength={viewerSettings.rocketChamsTintStrength}
    onChangeTintStrength={(rocketChamsTintStrength) =>
      onChangeViewerSettings({ rocketChamsTintStrength })
    }
    rimGlow={viewerSettings.rocketChamsRimGlow}
    onChangeRimGlow={(rocketChamsRimGlow) =>
      onChangeViewerSettings({ rocketChamsRimGlow })
    }
    opacity={viewerSettings.rocketChamsOpacity}
    onChangeOpacity={(rocketChamsOpacity) =>
      onChangeViewerSettings({ rocketChamsOpacity })
    }
    onApplyPreset={(p) =>
      onChangeViewerSettings({
        rocketChamsEnabled: true,
        rocketChamsStyle: p.style,
        rocketChamsColor: p.color,
        rocketChamsColor2: p.color2,
        rocketChamsAnimSpeed: p.animSpeed,
        rocketChamsPatternScale: p.patternScale,
        rocketChamsTintStrength: p.tintStrength,
        rocketChamsRimGlow: p.rimGlow,
        rocketChamsOpacity: p.opacity,
      })
    }
  />
);
