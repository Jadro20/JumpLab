import React from 'react';
import {
  DEFAULT_JUMP_HUD_CONFIG,
  type JumpHudConfig,
  type SpeedoColorMode,
} from '../engine/JumpHudConfig';
import type { SpeedoHeightoState } from '../engine/JumpTelemetry';

interface SpeedColorResolved {
  textColor: string;
  barColor: string;
  barShadow?: string;
}

function resolveSpeedColor(
  speedVal: number,
  mode: SpeedoColorMode,
  customHex: string,
): SpeedColorResolved {
  if (mode === 'white') return { textColor: '#fafafa', barColor: '#e4e4e7' };
  if (mode === 'amber') {
    return {
      textColor: '#fbbf24',
      barColor: '#f59e0b',
      barShadow: '0 0 8px rgba(245,158,11,0.45)',
    };
  }
  if (mode === 'cyan') {
    return {
      textColor: '#22d3ee',
      barColor: '#22d3ee',
      barShadow: '0 0 8px rgba(34,211,238,0.45)',
    };
  }
  if (mode === 'emerald') {
    return {
      textColor: '#34d399',
      barColor: '#34d399',
      barShadow: '0 0 8px rgba(52,211,153,0.4)',
    };
  }
  if (mode === 'custom') {
    return {
      textColor: customHex,
      barColor: customHex,
      barShadow: `0 0 8px ${customHex}66`,
    };
  }

  // Dynamic JumpHUD speed tiers
  const absVal = Math.abs(speedVal);
  if (absVal >= 2200) {
    return {
      textColor: '#e879f9',
      barColor: '#e879f9',
      barShadow: '0 0 10px rgba(232,121,249,0.55)',
    };
  }
  if (absVal >= 1600) {
    return {
      textColor: '#fb923c',
      barColor: '#fb923c',
      barShadow: '0 0 8px rgba(251,146,60,0.45)',
    };
  }
  if (absVal >= 1100) {
    return {
      textColor: '#fbbf24',
      barColor: '#fbbf24',
      barShadow: '0 0 8px rgba(251,191,36,0.4)',
    };
  }
  if (absVal >= 700) {
    return {
      textColor: '#22d3ee',
      barColor: '#22d3ee',
      barShadow: '0 0 8px rgba(34,211,238,0.4)',
    };
  }
  if (absVal >= 350) {
    return { textColor: '#34d399', barColor: '#34d399' };
  }
  return { textColor: '#fafafa', barColor: '#e4e4e7' };
}

function getHeightTone(heightDelta: number, vSpeed: number, airborne: boolean): {
  text: string;
  bar: string;
} {
  if (!airborne) {
    return { text: 'text-zinc-300', bar: 'bg-zinc-500' };
  }
  if (vSpeed > 45) {
    return { text: 'text-emerald-400', bar: 'bg-emerald-400' };
  }
  if (vSpeed < -45) {
    return { text: 'text-sky-400', bar: 'bg-sky-400' };
  }
  if (heightDelta > 20) {
    return { text: 'text-amber-300', bar: 'bg-amber-400' };
  }
  return { text: 'text-zinc-200', bar: 'bg-zinc-400' };
}

function formatSigned(val: number): string {
  const n = Math.round(val);
  return n >= 0 ? `+${n}` : `${n}`;
}

export interface SpeedoHeightoProps {
  speedo: SpeedoHeightoState;
  /** Optional horizontal speed delta vs opponent (Dual POV). */
  hDelta?: number | null;
  /** Visual density / placement variant. */
  variant?: 'pov' | 'dual' | 'pill';
  /** JumpHUD customization config. */
  config?: JumpHudConfig;
  /** Custom `data-hud-panel` attribute for 3D nametag occlusion avoidance. */
  hudPanelId?: string;
}

/**
 * JumpHUD (itsmmarc/jumphud v2.5.1) inspired Horizontal Speedo + Vertical Heighto.
 * Fully customizable (size, bars, colors, borderless mode, metric, independent toggles)
 * and works identically for Soldier, Demoman, and all classes.
 */
export const SpeedoHeighto: React.FC<SpeedoHeightoProps> = ({
  speedo,
  hDelta = null,
  variant = 'pov',
  config = DEFAULT_JUMP_HUD_CONFIG,
  hudPanelId = 'speedo-heighto',
}) => {
  if (!config.showSpeedo && !config.showHeighto) return null;

  const hSpeed = Math.round(speedo.hSpeed);
  const aSpeed = Math.round(speedo.absSpeed);
  const vSpeed = Math.round(speedo.vSpeed);
  const heightDelta = Math.round(speedo.heightDelta);
  const peakHeight = Math.round(speedo.peakHeightDelta);
  const peakHSpeed = Math.round(speedo.peakHSpeed);

  const primaryRaw =
    config.speedoMetric === 'abs'
      ? speedo.absSpeed
      : config.speedoMetric === 'vertical'
        ? speedo.vSpeed
        : speedo.hSpeed;
  const primaryDisplay =
    config.speedoMetric === 'vertical' ? formatSigned(primaryRaw) : `${Math.round(primaryRaw)}`;
  const primaryUnitLabel =
    config.speedoMetric === 'abs' ? '3D' : config.speedoMetric === 'vertical' ? 'V' : 'u/s';

  const speedColors = resolveSpeedColor(
    primaryRaw,
    config.speedoColorMode,
    config.speedoCustomColor,
  );
  const heightTone = getHeightTone(speedo.heightDelta, speedo.vSpeed, speedo.airborne);

  const speedBarMax = Math.max(400, config.speedoBarMax);
  const heightBarMax = Math.max(150, config.heightoBarMax);

  const speedFillPct = Math.max(0, Math.min(100, (Math.abs(primaryRaw) / speedBarMax) * 100));
  const speedPeakPct = Math.max(0, Math.min(100, (speedo.peakHSpeed / speedBarMax) * 100));
  const showSpeedPeakTick =
    config.speedoShowPeak &&
    config.speedoMetric === 'horizontal' &&
    speedo.peakHSpeed > 80 &&
    speedPeakPct > speedFillPct + 1;
  const showSpeedPeakLabel =
    config.speedoShowPeak &&
    config.speedoMetric === 'horizontal' &&
    peakHSpeed > 80 &&
    (!speedo.airborne || peakHSpeed > hSpeed + 35);

  const heightFillPct = Math.max(0, Math.min(100, (speedo.heightDelta / heightBarMax) * 100));
  const heightPeakPct = Math.max(0, Math.min(100, (speedo.peakHeightDelta / heightBarMax) * 100));
  const showHeightPeakTick =
    config.heightoShowPeak && speedo.peakHeightDelta > 16 && heightPeakPct > heightFillPct + 1;
  const showHeightPeakLabel = config.heightoShowPeak && peakHeight > 16;

  const isDual = variant === 'dual';
  const isPill = variant === 'pill';
  const bgAlpha = Math.max(0, Math.min(1, config.speedoBgOpacity));
  const isBorderless = bgAlpha <= 0.04;

  const containerStyle: React.CSSProperties = isBorderless
    ? {
        backgroundColor: 'transparent',
        borderColor: 'transparent',
        textShadow: '0 1px 4px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,0.95)',
      }
    : {
        backgroundColor: `rgba(9, 9, 11, ${bgAlpha.toFixed(2)})`,
        borderColor: `rgba(39, 39, 42, ${Math.min(0.95, bgAlpha + 0.1).toFixed(2)})`,
      };

  const trackBgStyle: React.CSSProperties = {
    backgroundColor: isBorderless ? 'rgba(9, 9, 11, 0.55)' : 'rgba(39, 39, 42, 0.9)',
  };

  if (isDual) {
    const dualScale = Math.max(0.7, Math.min(1.3, config.speedoScale));
    return (
      <div
        data-hud-panel={hudPanelId}
        style={{
          ...containerStyle,
          transform: dualScale !== 1 ? `scale(${dualScale.toFixed(2)})` : undefined,
          transformOrigin: 'bottom center',
        }}
        className={`pointer-events-none flex shrink-0 items-stretch gap-2 rounded-md border px-2 py-1 tabular-nums ${
          isBorderless ? '' : 'shadow-lg backdrop-blur-sm'
        }`}
      >
        {config.showSpeedo && (
          <div className={`flex flex-col justify-between ${config.speedoShowBar || config.speedoShowSubStats ? 'w-[122px]' : 'min-w-[64px]'}`}>
            <div className="flex items-baseline justify-between gap-1">
              <div className="flex items-baseline gap-1">
                <span
                  className="font-mono text-base font-black leading-none"
                  style={{ color: speedColors.textColor }}
                >
                  {primaryDisplay}
                </span>
                {hDelta !== null && config.speedoMetric === 'horizontal' && (
                  <span
                    className={`font-mono text-[10px] font-bold leading-none ${
                      hDelta > 5
                        ? 'text-emerald-400'
                        : hDelta < -5
                          ? 'text-rose-400'
                          : 'text-zinc-500'
                    }`}
                  >
                    {formatSigned(hDelta)}
                  </span>
                )}
              </div>
              {showSpeedPeakLabel ? (
                <span className="font-mono text-[9px] font-semibold text-amber-300/90">
                  PK {peakHSpeed}
                </span>
              ) : (
                <span className="font-mono text-[9px] text-zinc-400">{primaryUnitLabel}</span>
              )}
            </div>

            {config.speedoShowBar && (
              <div
                className="relative my-1 h-1.5 w-full overflow-hidden rounded-full"
                style={trackBgStyle}
              >
                <div
                  className="h-full rounded-full transition-[width] duration-75"
                  style={{
                    width: `${speedFillPct.toFixed(1)}%`,
                    backgroundColor: speedColors.barColor,
                    boxShadow: speedColors.barShadow,
                  }}
                />
                <div className="pointer-events-none absolute inset-y-0 left-1/4 w-px bg-zinc-950/60" />
                <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-zinc-950/60" />
                <div className="pointer-events-none absolute inset-y-0 left-3/4 w-px bg-zinc-950/60" />
                {showSpeedPeakTick && (
                  <div
                    className="pointer-events-none absolute inset-y-0 w-[2px] -translate-x-1/2 bg-white/90"
                    style={{ left: `${speedPeakPct.toFixed(1)}%` }}
                  />
                )}
              </div>
            )}

            {config.speedoShowSubStats && (
              <div className="flex items-center justify-between font-mono text-[9px] leading-none text-zinc-300">
                <span>{config.speedoMetric === 'abs' ? `H ${hSpeed}` : `A ${aSpeed}`}</span>
                <span>{config.speedoMetric === 'vertical' ? `H ${hSpeed}` : `V ${formatSigned(vSpeed)}`}</span>
              </div>
            )}
          </div>
        )}

        {config.showSpeedo && config.showHeighto && !isBorderless && (
          <div className="w-px self-stretch bg-zinc-800/90" />
        )}

        {config.showHeighto && (
          <div className="flex items-stretch gap-1.5">
            {config.heightoShowBar && (
              <div
                className="relative h-[40px] w-1.5 shrink-0 overflow-hidden rounded-full"
                style={trackBgStyle}
              >
                <div
                  className={`absolute inset-x-0 bottom-0 rounded-full transition-[height] duration-75 ${heightTone.bar}`}
                  style={{ height: `${heightFillPct.toFixed(1)}%` }}
                />
                {showHeightPeakTick && (
                  <div
                    className="pointer-events-none absolute inset-x-0 h-[2px] bg-amber-300"
                    style={{ bottom: `calc(${heightPeakPct.toFixed(1)}% - 1px)` }}
                  />
                )}
              </div>
            )}
            <div className="flex w-[44px] flex-col justify-between text-right font-mono leading-none">
              <span className="text-[8px] font-bold uppercase tracking-wider text-zinc-400">
                HGT
              </span>
              <span className={`text-[11px] font-bold ${heightTone.text}`}>
                {formatSigned(heightDelta)}
              </span>
              {config.heightoShowPeak && (
                <span className="text-[9px] text-amber-300/85">
                  {showHeightPeakLabel ? `^${peakHeight}` : '0u'}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      data-hud-panel={hudPanelId}
      style={containerStyle}
      className={`pointer-events-none flex shrink-0 items-stretch gap-2.5 rounded-lg border tabular-nums ${
        isBorderless ? '' : 'shadow-xl backdrop-blur-sm'
      } ${isPill ? 'px-2.5 py-1.5' : 'px-3 py-1.5'}`}
    >
      {config.showSpeedo && (
        <div
          className={`flex flex-col justify-between ${
            config.speedoShowBar || config.speedoShowSubStats
              ? isPill
                ? 'w-[138px]'
                : 'w-[158px]'
              : 'min-w-[78px]'
          }`}
        >
          <div className="flex items-baseline justify-between gap-1.5">
            <div className="flex items-baseline gap-1">
              <span
                className={`font-mono font-black leading-none ${
                  isPill ? 'text-lg' : 'text-xl'
                }`}
                style={{ color: speedColors.textColor }}
              >
                {primaryDisplay}
              </span>
              <span className="font-mono text-[10px] font-medium text-zinc-400">
                {primaryUnitLabel}
              </span>
            </div>
            {showSpeedPeakLabel && (
              <span
                className={`rounded px-1 py-[1px] font-mono text-[9px] font-bold text-amber-300 ${
                  isBorderless ? 'bg-zinc-950/45' : 'bg-amber-500/15'
                }`}
              >
                PK {peakHSpeed}
              </span>
            )}
          </div>

          {config.speedoShowBar && (
            <div
              className="relative my-1.5 h-1.5 w-full overflow-hidden rounded-full"
              style={trackBgStyle}
            >
              <div
                className="h-full rounded-full transition-[width] duration-75"
                style={{
                  width: `${speedFillPct.toFixed(1)}%`,
                  backgroundColor: speedColors.barColor,
                  boxShadow: speedColors.barShadow,
                }}
              />
              <div className="pointer-events-none absolute inset-y-0 left-1/4 w-px bg-zinc-950/65" />
              <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-zinc-950/65" />
              <div className="pointer-events-none absolute inset-y-0 left-3/4 w-px bg-zinc-950/65" />
              {showSpeedPeakTick && (
                <div
                  className="pointer-events-none absolute inset-y-0 w-[2px] -translate-x-1/2 bg-white/95"
                  style={{ left: `${speedPeakPct.toFixed(1)}%` }}
                />
              )}
            </div>
          )}

          {config.speedoShowSubStats && (
            <div className="flex items-center justify-between font-mono text-[10px] leading-none text-zinc-300">
              <span>
                <span className="text-zinc-500">
                  {config.speedoMetric === 'abs' ? 'H' : 'A'}
                </span>{' '}
                {config.speedoMetric === 'abs' ? hSpeed : aSpeed}
              </span>
              <span>
                <span className="text-zinc-500">
                  {config.speedoMetric === 'vertical' ? 'H' : 'V'}
                </span>{' '}
                {config.speedoMetric === 'vertical' ? hSpeed : formatSigned(vSpeed)}
              </span>
            </div>
          )}
        </div>
      )}

      {config.showSpeedo && config.showHeighto && !isBorderless && (
        <div className="w-px self-stretch bg-zinc-800/90" />
      )}

      {config.showHeighto && (
        <div className="flex items-stretch gap-2">
          {config.heightoShowBar && (
            <div
              className={`relative w-2 shrink-0 overflow-hidden rounded-full ${
                isPill ? 'h-[44px]' : 'h-[48px]'
              }`}
              style={trackBgStyle}
            >
              <div
                className={`absolute inset-x-0 bottom-0 rounded-full transition-[height] duration-75 ${heightTone.bar}`}
                style={{ height: `${heightFillPct.toFixed(1)}%` }}
              />
              <div className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-zinc-950/60" />
              <div className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-zinc-950/60" />
              {showHeightPeakTick && (
                <div
                  className="pointer-events-none absolute inset-x-0 h-[2px] bg-amber-300 shadow-[0_0_6px_rgba(251,191,36,0.75)]"
                  style={{ bottom: `calc(${heightPeakPct.toFixed(1)}% - 1px)` }}
                />
              )}
            </div>
          )}
          <div className="flex w-[56px] flex-col justify-between font-mono leading-none">
            <span className="text-[9px] font-bold uppercase tracking-wider text-zinc-400">
              HEIGHTO
            </span>
            <span className={`text-xs font-bold ${heightTone.text}`}>
              {formatSigned(heightDelta)}u
            </span>
            {config.heightoShowPeak && (
              <span className="text-[9px] font-semibold text-amber-300/90">
                {showHeightPeakLabel ? `PK +${peakHeight}u` : 'PK +0u'}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
