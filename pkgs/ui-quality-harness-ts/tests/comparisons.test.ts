import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import sharp from 'sharp';
import { stageComparisons } from '../scripts/comparisons';

test('pairs changed captures at equal dimensions, deduplicates stories and includes a regression', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ui-pairs-'));
  try {
    mkdirSync(join(dir, 'screens'));
    const files = new Map<string, string>();
    const results = [];
    for (const [index, delta] of [0.5, 0.4, 0.3, 0.2, 0.1, -0.15].entries()) {
      const key = 'screen-' + index;
      const file = key + '.png';
      const after = join(dir, file);
      const image = (width: number, background: string) =>
        sharp({ create: { width, height: 8, channels: 3, background } }).png();
      await image(8, 'black').toFile(join(dir, 'screens', file));
      await image(index === 1 ? 9 : 8, index === 0 ? 'black' : 'white').toFile(
        after
      );
      files.set(file, after);
      results.push({
        key,
        storyId: index === 3 ? 'screen-2' : key,
        width: 8,
        height: 8,
        delta,
        score: 0.4 + delta,
        baselineScore: 0.4,
        rawScreenshot: file,
        violations: [],
      });
    }
    const out = join(dir, 'out');
    stageComparisons({ results, images: files, baseline: dir, output: out });
    const md = readFileSync(join(out, 'comparison.md'), 'utf8');
    expect(readdirSync(out)).toHaveLength(7);
    expect(md).toContain('screen-2');
    expect(md).toContain('screen-4');
    expect(md).toContain('screen-5');
    expect(md).toContain('-15.0 pp');
    expect(md).not.toMatch(/screen-[013]/);
    expect(readFileSync(join(out, 'after-1.png'))).toEqual(
      readFileSync(join(dir, 'screen-2.png'))
    );
  } finally {
    removeTree(dir, { whenLocked: 'leave' });
  }
});
