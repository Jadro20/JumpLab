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
  />
);
