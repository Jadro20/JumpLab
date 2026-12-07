import React from 'react';
import { DEFAULT_JUMP_HUD_CONFIG, type JumpHudConfig } from '../engine/JumpHudConfig';
import type { SampledTelemetry } from '../engine/JumpTelemetry';

const MAX_STICKIES = 8;

export interface JumpInputKeysProps {
  telemetry: SampledTelemetry;
  /** Compact density for Dual POV panes & Shared Race bottom bar. */
  compact?: boolean;
  /** Optional water-state indicator (replaces legacy WTR badge in Dual POV). */
  inWater?: boolean;
  /** JumpHUD customization config. */
  config?: JumpHudConfig;
  /** Custom `data-hud-panel` attribute for 3D nametag occlusion avoidance. */
  hudPanelId?: string;
}

const KeyCap: React.FC<{
  label: string;
  active: boolean;
  tone?: 'move' | 'mod' | 'm1' | 'm1-charge' | 'm2';
  sizeClass: string;
  borderless?: boolean;
  customActiveColor?: string | null;
}> = ({
  label,
  active,
  tone = 'move',
  sizeClass,
  borderless = false,
  customActiveColor = null,
}) => {
  let styleClass = borderless
    ? 'border-zinc-500/45 bg-zinc-950/35 text-zinc-300/70'
    : 'border-zinc-800/90 bg-zinc-900/75 text-zinc-500';
  let inlineStyle: React.CSSProperties | undefined;

  if (active) {
    if (customActiveColor) {
      styleClass = 'text-zinc-950';
      inlineStyle = {
        backgroundColor: customActiveColor,
        borderColor: customActiveColor,
        boxShadow: `0 0 9px ${customActiveColor}80`,
      };
    } else {
      switch (tone) {
        case 'm1':
          styleClass =
            'border-rose-400/80 bg-rose-500/35 text-rose-100 shadow-[0_0_8px_rgba(244,63,94,0.45)]';
          break;
        case 'm1-charge':
          styleClass =
            'border-orange-400/90 bg-amber-500/40 text-amber-100 shadow-[0_0_9px_rgba(251,146,60,0.55)]';
          break;
        case 'm2':
          styleClass =
            'border-cyan-400/85 bg-cyan-500/35 text-cyan-100 shadow-[0_0_9px_rgba(34,211,238,0.5)]';
          break;
        case 'mod':
          styleClass =
            'border-amber-400/75 bg-amber-500/30 text-amber-100 shadow-[0_0_7px_rgba(245,158,11,0.35)]';
          break;
        default:
          styleClass =
            'border-emerald-400/75 bg-emerald-500/25 text-emerald-100 shadow-[0_0_7px_rgba(52,211,153,0.3)]';
          break;
      }
    }
  }

  return (
    <span
      style={inlineStyle}
      className={`inline-flex select-none items-center justify-center rounded border font-mono font-bold uppercase leading-none transition-colors duration-75 ${sizeClass} ${styleClass}`}
    >
      {label}
    </span>
  );
};

/**
 * JumpHUD-inspired WASD / DUCK / JUMP / M1 / M2 Input Keys widget
 * with customizable layout, scale, transparency, active color, and
 * automatic Demoman Sticky Charge Meter & Active Stickies counter/pips.
 */
export const JumpInputKeys: React.FC<JumpInputKeysProps> = ({
  telemetry,
  compact = false,
  inWater = false,
  config = DEFAULT_JUMP_HUD_CONFIG,
  hudPanelId = 'input-keys',
}) => {
  const { keys, isDemoman, stickyCharge, activeStickies } = telemetry;
  const charging = isDemoman && stickyCharge > 0.015;
  const chargePct = Math.max(0, Math.min(100, Math.round(stickyCharge * 100)));
  const clampedStickies = Math.max(0, Math.min(MAX_STICKIES, Math.round(activeStickies)));

  const effectiveCompact = compact || config.keysLayout === 'compact';
  const isInline = !compact && config.keysLayout === 'inline';
  const bgAlpha = Math.max(0, Math.min(1, config.keysBgOpacity));
  const isBorderless = bgAlpha <= 0.04;
  const customActive = config.keysActiveColor !== 'auto' ? config.keysActiveColor : null;
  const showStickyPanel = isDemoman && config.keysShowStickyPanel;

  const containerStyle: React.CSSProperties = isBorderless
    ? { backgroundColor: 'transparent', borderColor: 'transparent' }
    : {
        backgroundColor: `rgba(9, 9, 11, ${bgAlpha.toFixed(2)})`,
        borderColor: `rgba(39, 39, 42, ${Math.min(0.95, bgAlpha + 0.1).toFixed(2)})`,
      };

  if (isInline) {
    const kSize = 'h-[20px] min-w-[22px] px-1 text-[9px]';
    return (
      <div
        data-hud-panel={hudPanelId}
        style={containerStyle}
        className={`pointer-events-none flex shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1.5 tabular-nums ${
          isBorderless ? '' : 'shadow-xl backdrop-blur-sm'
        }`}
      >
        <div className="flex items-center gap-0.5">
          <KeyCap label="W" active={keys.w} sizeClass={kSize} borderless={isBorderless} customActiveColor={customActive} />
          <KeyCap label="A" active={keys.a} sizeClass={kSize} borderless={isBorderless} customActiveColor={customActive} />
          <KeyCap label="S" active={keys.s} sizeClass={kSize} borderless={isBorderless} customActiveColor={customActive} />
          <KeyCap label="D" active={keys.d} sizeClass={kSize} borderless={isBorderless} customActiveColor={customActive} />
        </div>
        <div className="flex items-center gap-0.5">
          <KeyCap label="DUCK" active={keys.duck} tone="mod" sizeClass={kSize} borderless={isBorderless} customActiveColor={customActive} />
          <KeyCap label="JMP" active={keys.jump} tone="mod" sizeClass={kSize} borderless={isBorderless} customActiveColor={customActive} />
        </div>
        {config.keysShowMouse && (
          <div className="flex items-center gap-0.5">
            <KeyCap
              label="M1"
              active={keys.m1 || charging}
              tone={charging ? 'm1-charge' : 'm1'}
              sizeClass={kSize}
              borderless={isBorderless}
              customActiveColor={customActive}
            />
            <KeyCap
              label="M2"
              active={keys.m2}
              tone="m2"
              sizeClass={kSize}
              borderless={isBorderless}
              customActiveColor={customActive}
            />
          </div>
        )}
        {showStickyPanel && (
          <div className="flex items-center gap-2 border-l border-zinc-800/80 pl-2 font-mono text-[9px]">
            <div className="flex items-center gap-1">
              <span className={charging ? 'font-bold text-amber-300' : 'text-zinc-400'}>
                {chargePct}%
              </span>
              <div className="h-1.5 w-10 overflow-hidden rounded-full bg-zinc-800/90">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-400"
                  style={{ width: `${chargePct}%` }}
                />
              </div>
            </div>
            <span className={clampedStickies > 0 ? 'font-bold text-cyan-300' : 'text-zinc-400'}>
              {clampedStickies}/{MAX_STICKIES}
            </span>
          </div>
        )}
        {inWater && (
          <span className="rounded border border-sky-500/50 bg-sky-500/25 px-1 py-0.5 font-mono text-[8px] font-bold text-sky-300">
            WTR
          </span>
        )}
      </div>
    );
  }

  const moveSize = effectiveCompact
    ? 'h-[18px] w-[22px] text-[9px]'
    : 'h-[22px] w-[26px] text-[10px]';
  const wideSize = effectiveCompact
    ? 'h-[17px] flex-1 text-[8px] px-1'
    : 'h-[20px] flex-1 text-[9px] px-1.5';

  return (
    <div
      data-hud-panel={hudPanelId}
      style={containerStyle}
      className={`pointer-events-none flex shrink-0 items-stretch gap-2 rounded-lg border tabular-nums ${
        isBorderless ? '' : 'shadow-xl backdrop-blur-sm'
      } ${effectiveCompact ? 'px-2 py-1.5' : 'px-2.5 py-2'}`}
    >
      {/* Left: WASD + DUCK/JUMP + M1/M2 cluster */}
      <div className={`flex flex-col ${effectiveCompact ? 'w-[72px] gap-0.5' : 'w-[86px] gap-1'}`}>
        <div className="flex items-center justify-center">
          <KeyCap label="W" active={keys.w} sizeClass={moveSize} borderless={isBorderless} customActiveColor={customActive} />
        </div>
        <div className="flex items-center justify-between gap-0.5">
          <KeyCap label="A" active={keys.a} sizeClass={moveSize} borderless={isBorderless} customActiveColor={customActive} />
          <KeyCap label="S" active={keys.s} sizeClass={moveSize} borderless={isBorderless} customActiveColor={customActive} />
          <KeyCap label="D" active={keys.d} sizeClass={moveSize} borderless={isBorderless} customActiveColor={customActive} />
        </div>
        <div className="flex items-center gap-0.5">
          <KeyCap label="DUCK" active={keys.duck} tone="mod" sizeClass={wideSize} borderless={isBorderless} customActiveColor={customActive} />
          <KeyCap label="JUMP" active={keys.jump} tone="mod" sizeClass={wideSize} borderless={isBorderless} customActiveColor={customActive} />
        </div>
        {config.keysShowMouse && (
          <div className="flex items-center gap-0.5">
            <KeyCap
              label="M1"
              active={keys.m1 || charging}
              tone={charging ? 'm1-charge' : 'm1'}
              sizeClass={wideSize}
              borderless={isBorderless}
              customActiveColor={customActive}
            />
            <KeyCap
              label="M2"
              active={keys.m2}
              tone="m2"
              sizeClass={`${wideSize} ${
                isDemoman && !keys.m2 && !customActive ? 'border-cyan-900/60 text-cyan-500/70' : ''
              }`}
              borderless={isBorderless}
              customActiveColor={customActive}
            />
          </div>
        )}
      </div>

      {/* Right (Demoman sticky panel or water badge) */}
      {(showStickyPanel || inWater) && (
        <div
          className={`flex flex-col justify-between pl-2 ${
            isBorderless ? '' : 'border-l border-zinc-800/90'
          } ${effectiveCompact ? 'w-[66px]' : 'w-[84px]'}`}
        >
          {showStickyPanel && (
            <>
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between font-mono leading-none">
                  <span className="text-[8px] font-bold uppercase tracking-wider text-zinc-400">
                    CHARGE
                  </span>
                  <span
                    className={`text-[9px] font-bold ${
                      charging ? 'text-amber-300' : 'text-zinc-500'
                    }`}
                  >
                    {chargePct}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800/95">
                  <div
                    className={`h-full rounded-full transition-[width] duration-75 ${
                      chargePct >= 75
                        ? 'bg-gradient-to-r from-amber-400 via-orange-400 to-rose-500 shadow-[0_0_8px_rgba(251,146,60,0.65)]'
                        : 'bg-gradient-to-r from-amber-400 to-orange-400'
                    }`}
                    style={{ width: `${chargePct}%` }}
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between font-mono leading-none">
                  <span className="text-[8px] font-bold uppercase tracking-wider text-zinc-400">
                    STICKIES
                  </span>
                  <span
                    className={`text-[9px] font-bold ${
                      clampedStickies > 0 ? 'text-cyan-300' : 'text-zinc-500'
                    }`}
                  >
                    {clampedStickies}/{MAX_STICKIES}
                  </span>
                </div>
                <div className="grid grid-cols-8 gap-[2px]">
                  {Array.from({ length: MAX_STICKIES }, (_, idx) => {
                    const lit = idx < clampedStickies;
                    return (
                      <span
                        key={idx}
                        className={`h-2 rounded-[1px] transition-colors duration-75 ${
                          lit
                            ? keys.m2
                              ? 'bg-cyan-300 shadow-[0_0_5px_rgba(34,211,238,0.85)]'
                              : 'bg-amber-400 shadow-[0_0_4px_rgba(251,191,36,0.5)]'
                            : 'bg-zinc-800/90'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {inWater && (
            <span className="mt-auto self-start rounded border border-sky-500/50 bg-sky-500/25 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-sky-300">
              WTR
            </span>
          )}
        </div>
      )}
    </div>
  );
};
