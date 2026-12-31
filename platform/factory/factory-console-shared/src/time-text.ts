const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;
const NONE = '—';

const two = (value: number): string => String(value).padStart(2, '0');

function agoText(seconds: number, iso: string): string {
  if (seconds < 45) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days < 30 ? `${days}d ago` : iso.slice(0, 10);
}

export function relativeTime(iso: string | undefined, now: number): string {
  if (!iso) return NONE;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return iso;
  return agoText(Math.max(0, Math.floor((now - at) / 1000)), iso);
}

function spanText(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes < 60) return rest > 0 ? `${minutes}m ${rest}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const left = minutes % 60;
  return left > 0 ? `${hours}h ${left}m` : `${hours}h`;
}

function between(start: number, end: number): string {
  if (Number.isNaN(start) || Number.isNaN(end)) return NONE;
  return spanText(Math.max(0, Math.floor((end - start) / 1000)));
}

export function duration(
  startIso: string | undefined,
  endIso: string | undefined
): string {
  return between(Date.parse(startIso ?? ''), Date.parse(endIso ?? ''));
}

export function elapsed(startIso: string | undefined, now: number): string {
  return between(Date.parse(startIso ?? ''), now);
}

export function utcTime(iso: string | undefined): string {
  if (!iso) return NONE;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return iso;
  const date = new Date(at);
  const day = `${MONTHS[date.getUTCMonth()] ?? ''} ${date.getUTCDate()}`;
  return `${day}, ${two(date.getUTCHours())}:${two(date.getUTCMinutes())} UTC`;
}

export function clockTime(now: number): string {
  return new Date(now).toISOString().slice(11, 19);
}
