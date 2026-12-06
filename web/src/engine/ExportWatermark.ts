const WATERMARK_KEY = 'syncview.exportWatermark.v1';

export const YOUTUBE_CREDIT_TEXT =
  'Rendered with TF2 Jump SyncView by Jadro — https://github.com/Jadro20/tf2-jump-syncview-local';

export function loadExportWatermarkPreference(): boolean {
  try {
    return window.localStorage.getItem(WATERMARK_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveExportWatermarkPreference(enabled: boolean): void {
  try {
    window.localStorage.setItem(WATERMARK_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors
  }
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Draws a subtle, resolution-scaled translucent "TF2 Jump SyncView" corner badge
 * onto the bottom-right corner of an exported video frame.
 */
export function drawSyncViewWatermark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  if (width < 200 || height < 120) return;

  const scale = Math.max(0.65, Math.min(2.2, height / 1080));
  const margin = Math.round(18 * scale);
  const pillH = Math.round(28 * scale);
  const padX = Math.round(8 * scale);
  const badgeSize = Math.round(18 * scale);
  const gap = Math.round(7 * scale);
  const fontSize = Math.round(13 * scale);
  const badgeFontSize = Math.round(9.5 * scale);

  ctx.save();

  ctx.font = `600 ${fontSize}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  const label = 'TF2 Jump SyncView · by Jadro';
  const textWidth = ctx.measureText(label).width;
  const pillW = Math.round(padX * 2 + badgeSize + gap + textWidth);

  const x = width - margin - pillW;
  const y = height - margin - pillH;

  // Translucent dark pill backing
  fillRoundedRect(ctx, x, y, pillW, pillH, Math.round(6 * scale));
  ctx.fillStyle = 'rgba(9, 9, 11, 0.52)';
  ctx.fill();
  ctx.lineWidth = Math.max(1, Math.round(scale));
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.stroke();

  // Amber SV monogram square
  const bx = x + padX;
  const by = y + Math.round((pillH - badgeSize) / 2);
  fillRoundedRect(ctx, bx, by, badgeSize, badgeSize, Math.round(4 * scale));
  ctx.fillStyle = 'rgba(245, 158, 11, 0.9)';
  ctx.fill();

  ctx.font = `900 ${badgeFontSize}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  ctx.fillStyle = '#09090b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SV', bx + badgeSize / 2, by + badgeSize / 2 + 0.5 * scale);

  // Label text
  ctx.font = `600 ${fontSize}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  ctx.fillStyle = 'rgba(244, 244, 245, 0.86)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, bx + badgeSize + gap, y + pillH / 2 + 0.5 * scale);

  ctx.restore();
}
