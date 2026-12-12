import { memo } from 'react';

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'always' });
const exact = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'long' });

/** Use elapsed time for short intervals and completed calendar months for older runs. */
export function formatRunAge(unixSeconds: number | null | undefined, nowMs: number): string | null {
  if (!unixSeconds || !Number.isFinite(unixSeconds) || unixSeconds < 0) return null;
  const thenMs = Math.floor(unixSeconds * 1000);
  const seconds = Math.floor((nowMs - thenMs) / 1000);
  if (seconds < -60) return null;
  if (seconds < 1) return 'just now';
  if (seconds < 60) return relative.format(-seconds, 'second');
  if (seconds < 3600) return relative.format(-Math.floor(seconds / 60), 'minute');
  if (seconds < 86400) return relative.format(-Math.floor(seconds / 3600), 'hour');
  const days = Math.floor(seconds / 86400);
  if (days < 7) return relative.format(-days, 'day');

  const then = new Date(thenMs);
  const now = new Date(nowMs);
  const year = now.getUTCFullYear(), month = now.getUTCMonth();
  let months = (year - then.getUTCFullYear()) * 12 + month - then.getUTCMonth();
  // Clamp the anniversary of a run on e.g. January 31 to the last day of February.
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const anniversary = then.setUTCFullYear(year, month, Math.min(then.getUTCDate(), lastDay));
  if (anniversary > nowMs) months--;
  if (months < 1) return relative.format(-Math.floor(days / 7), 'week');
  if (months < 12) return relative.format(-months, 'month');
  return relative.format(-Math.floor(months / 12), 'year');
}

export const RunAge = memo(function RunAge({ date, now }: { date?: number | null; now: number }) {
  const label = formatRunAge(date, now);
  if (!label || !date) return null;
  const instant = new Date(date * 1000);
  return (
    <time dateTime={instant.toISOString()} title={exact.format(instant)}
      className="whitespace-nowrap text-[11px] text-zinc-400 tabular-nums">
      {label}
    </time>
  );
});
