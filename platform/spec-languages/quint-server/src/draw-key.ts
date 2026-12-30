// @io-wall-ok process environment
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const DRAW_CACHE_VERSION = '1';

export type QuintDrawCache = {
  readonly source: string;
  readonly seed: string;
  readonly traces: number;
  readonly maxSteps: number;
  readonly produce: (dir: string) => void;
};

function cacheRoot(): string {
  const report = process.env['HARNESS_REPORT_DIR'];
  if (report !== undefined && report.length > 0)
    return join(dirname(dirname(report)), 'quint-draws');
  return join(tmpdir(), 'quint-draws');
}

function drawKey(draw: QuintDrawCache): string {
  return createHash('sha256')
    .update(DRAW_CACHE_VERSION)
    .update('\0')
    .update(draw.source)
    .update('\0')
    .update(draw.seed)
    .update('\0')
    .update(String(draw.traces))
    .update('\0')
    .update(String(draw.maxSteps))
    .digest('hex');
}

export function drawDirectory(draw: QuintDrawCache): string {
  return join(cacheRoot(), drawKey(draw));
}
