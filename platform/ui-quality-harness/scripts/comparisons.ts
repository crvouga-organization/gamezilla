// @io-wall-ok filesystem
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { RankedScreen } from '@platform/experience-coverage-harness/report';

export type Candidate = Pick<
  RankedScreen,
  | 'key'
  | 'storyId'
  | 'width'
  | 'height'
  | 'score'
  | 'baselineScore'
  | 'delta'
  | 'rawScreenshot'
  | 'violations'
>;

function matched(before: string, after: string, item: Candidate): boolean {
  if (!existsSync(before) || !existsSync(after)) return false;
  const a = readFileSync(before);
  const b = readFileSync(after);
  return (
    [a, b].every(
      (png) =>
        png.length >= 24 &&
        png.readUInt32BE(0) === 0x89504e47 &&
        png.readUInt32BE(16) === item.width &&
        png.readUInt32BE(20) === item.height
    ) && !a.equals(b)
  );
}

function rankedCandidates(results: readonly Candidate[]) {
  const ranked = results
    .filter(
      (item) =>
        item.delta !== undefined &&
        item.baselineScore !== undefined &&
        item.rawScreenshot &&
        /^[a-zA-Z0-9_-]+$/.test(item.key) &&
        item.rawScreenshot === item.key + '.png'
    )
    .sort((a, b) => (b.delta ?? 0) - (a.delta ?? 0));
  return [
    ...ranked.filter(
      (item) => (item.delta ?? 0) > 0 && !item.violations.length
    ),
    ...ranked
      .slice()
      .reverse()
      .filter((item) => (item.delta ?? 0) < 0),
  ];
}

function comparisonRows(item: Candidate, n: number): string[] {
  const delta = item.delta ?? 0;
  const pct = (score: number) => (score * 100).toFixed(1) + '%';
  const change = (delta > 0 ? '+' : '') + (delta * 100).toFixed(1) + ' pp';
  return [
    `**\`${item.key}\`** · ${item.width} × ${item.height} · ${change}`,
    '',
    `| Before · ${pct(item.baselineScore ?? 0)} | After · ${pct(item.score)} |`,
    '| --- | --- |',
    `| ![Before ${item.key}](./before-${n}.png) | ![After ${item.key}](./after-${n}.png) |`,
    '',
  ];
}

function comparisonHeader(sha?: string): string[] {
  return [
    '### Before and after',
    '',
    'Before uses the saved baseline' +
      (sha && /^[a-f0-9]{40}$/.test(sha)
        ? ' at `' + sha.slice(0, 10) + '`'
        : '') +
      '. After uses this run. Scores are UIClip estimates.',
    '',
  ];
}

function comparisonPair(
  item: Candidate,
  images: ReadonlyMap<string, string>,
  baseline: string
) {
  const file = item.rawScreenshot;
  if (!file) return undefined;
  const before = join(baseline, 'screens', file);
  const after = images.get(file);
  if (!after || !matched(before, after, item)) return undefined;
  return { before, after };
}

export function stageComparisons(options: {
  results: readonly Candidate[];
  images: ReadonlyMap<string, string>;
  baseline: string;
  output: string;
  sha?: string | undefined;
}): void {
  const { results, images, baseline, output, sha } = options;
  const selected = new Set<string>();
  const lines = comparisonHeader(sha);
  const remaining = { gain: 3, loss: 1 };
  for (const item of rankedCandidates(results)) {
    if (selected.size >= 4) break;
    const direction = (item.delta ?? 0) > 0 ? 'gain' : 'loss';
    const screen = item.storyId.split('--')[0] ?? item.storyId;
    if (selected.has(screen) || remaining[direction] === 0) continue;
    const pair = comparisonPair(item, images, baseline);
    if (!pair) continue;
    const { before, after } = pair;
    const n = selected.size + 1;
    selected.add(screen);
    remaining[direction]--;
    mkdirSync(output, { recursive: true });
    copyFileSync(before, join(output, 'before-' + n + '.png'));
    copyFileSync(after, join(output, 'after-' + n + '.png'));
    lines.push(...comparisonRows(item, n));
  }
  if (selected.size)
    writeFileSync(join(output, 'comparison.md'), lines.join('\n'));
}
