/**
 * Display formatting for the strings the UI already renders (times, dates).
 * Kept on the server so every screen keeps its existing shape: the API returns
 * ready-to-render Arabic labels instead of raw timestamps.
 */

const TIME_ZONE = 'Africa/Cairo';

const clockFormatter = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: TIME_ZONE,
});

const dateTimeFormatter = new Intl.DateTimeFormat('ar-EG', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: TIME_ZONE,
});

export function formatClock(value: Date | string | null | undefined): string {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return clockFormatter.format(date);
}

export function formatDateTimeLabel(
  value: Date | string | null | undefined
): string {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return dateTimeFormatter.format(date).replace('،', ' -');
}
