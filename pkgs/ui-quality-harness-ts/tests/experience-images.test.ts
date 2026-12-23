import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Observation } from '@pkgs/experience-coverage-harness-ts/experience-capture';
import { compareImages } from '@pkgs/experience-coverage-harness-ts/experience-evidence';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import sharp from 'sharp';

async function frame(root: string, color: string): Promise<Observation> {
  const png = await sharp({
    create: { width: 4, height: 3, channels: 3, background: color },
  })
    .png()
    .toBuffer();
  const image = Bun.SHA256.hash(png, 'hex');
  mkdirSync(join(root, 'images'), { recursive: true });
  writeFileSync(join(root, 'images', image + '.png'), png);
  return {
    key: 'fixture',
    storyId: 'fixture',
    title: 'Fixture',
    storyName: 'Example',
    width: 4,
    height: 3,
    globals: {},
    status: 'pass',
    reason: 'Rendered',
    findings: [],
    metrics: { readyMs: 1, ink: 0.2 },
    image,
  };
}

test('pinned pixels require compatible verified evidence and report the changed area', async () => {
  const root = mkdtempSync(join(tmpdir(), 'experience-pixels-'));
  const baseline = join(root, 'trusted');
  try {
    const reference = await frame(baseline, '#ff0000');
    const same = await frame(root, '#ff0000');
    await compareImages(root, same, reference, baseline);
    expect(same.metrics['changedPixels']).toBe(0);
    const current = await frame(root, '#ff00ff');
    await compareImages(root, current, reference, baseline);
    expect(current.metrics['changedPixels']).toBe(12);
    expect(current.previousImage).toBe(reference.image);
    expect(current.status).toBe('fail');
    expect(current.findings[0]?.rule).toBe('pixel-change');
    for (const prior of [
      undefined,
      { ...reference, status: 'unverified' as const },
      { ...reference, globals: { theme: 'light' } },
    ])
      await expect(compareImages(root, same, prior, baseline)).rejects.toThrow(
        'baseline'
      );
    writeFileSync(
      join(baseline, 'images', `${reference.image ?? ''}.png`),
      'replaced'
    );
    await expect(
      compareImages(root, same, reference, baseline)
    ).rejects.toThrow('Invalid screenshot');
  } finally {
    removeTree(root);
  }
});
