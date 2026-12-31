import { assert } from '@platform/assert-shared/singleton';

export type Transfer = { readonly path: string; readonly bytes: number };

function category(path: string) {
  if (/^\/sql-workers\/|\/sqlite[^/]*\.|\.wasm$/.test(path)) return 'database';
  if (/\.html$/.test(path)) return 'html';
  if (/\.js$/.test(path)) return 'js';
  if (/\.css$/.test(path)) return 'css';
  if (/\.(woff2?|ttf)$/.test(path)) return 'fonts';
  if (/\.(svg|png|webp|avif|jpe?g|ico)$/.test(path)) return 'images';
  if (/\.(mp3|ogg|wav|m4a)$/.test(path)) return 'audio';
  return 'other';
}

export function downloads(transfers: readonly Transfer[]) {
  const bytes = {
    html: 0,
    js: 0,
    css: 0,
    fonts: 0,
    images: 0,
    database: 0,
    audio: 0,
    other: 0,
    total: 0,
  };
  for (const transfer of transfers) {
    bytes[category(transfer.path)] += transfer.bytes;
    bytes.total += transfer.bytes;
  }
  return bytes;
}

export function median(values: readonly number[]): number {
  assert.ok(
    values.length > 0 && values.every(Number.isFinite),
    'Missing speed reading'
  );
  const sorted = values.toSorted((a, b) => a - b);
  const low = sorted[Math.floor((sorted.length - 1) / 2)];
  const high = sorted[Math.floor(sorted.length / 2)];
  assert.ok(low !== undefined && high !== undefined, 'Missing median');
  return (low + high) / 2;
}

export function budgetFailures(
  report: Readonly<Record<string, number>>,
  limits: Readonly<Record<string, number>>
): string[] {
  return Object.keys(limits).filter((key) => {
    const value = report[key];
    return (
      value === undefined ||
      !Number.isFinite(value) ||
      value > (limits[key] ?? 0)
    );
  });
}

export const profiles = [
  {
    name: 'phone',
    viewport: { width: 360, height: 800 },
    cpu: 6,
    mbps: 4,
    latency: 80,
    limits: {
      firstBoard: 18_500,
      returnBoard: 10_000,
      move: 590,
      games: 10_700,
      search: 1_100,
      inbox: 550,
      profile: 1_200,
      spaces: 680,
      fcp: 700,
      usable: 2_800,
      bytes: 3_750_000,
      installedBytes: 6_950_000,
    },
  },
  {
    name: 'desktop',
    viewport: { width: 1440, height: 900 },
    cpu: 1,
    mbps: 100,
    latency: 10,
    limits: {
      firstBoard: 4_000,
      returnBoard: 9_600,
      move: 165,
      games: 2_700,
      search: 145,
      inbox: 160,
      profile: 165,
      spaces: 115,
      fcp: 240,
      usable: 800,
      bytes: 3_750_000,
      installedBytes: 6_950_000,
    },
  },
] as const;
