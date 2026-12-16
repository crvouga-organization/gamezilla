import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { isSoundId, sounds } from '../src/sounds.generated';

describe('generated sound catalog', () => {
  test('every generated family has valid gain, non-empty variants, and URLs matching sounds.lock.json', async () => {
    const lockText = await readFile(
      path.resolve(import.meta.dir, '../sounds.lock.json'),
      'utf8'
    );
    const parsed: unknown = JSON.parse(lockText);
    const lockSounds =
      typeof parsed === 'object' &&
      parsed !== null &&
      'sounds' in parsed &&
      typeof parsed.sounds === 'object' &&
      parsed.sounds !== null
        ? parsed.sounds
        : {};
    expect<readonly string[]>([...sounds.ids].sort()).toEqual(
      Object.keys(lockSounds).sort()
    );

    for (const id of sounds.ids) {
      expect(isSoundId(id)).toBe(true);
      const family = sounds.get(id);
      expect(family.gain).toBeGreaterThan(0);
      expect(family.gain).toBeLessThanOrEqual(2);
      expect(family.variants.length).toBeGreaterThanOrEqual(1);
      const slug = id.replace(/[^a-z0-9-]/g, '-');
      for (const variant of family.variants) {
        expect(decodeURI(variant.url)).toEndWith(
          `/assets/${slug}/${String(variant.slot)}.mp3`
        );
      }
    }
    expect(isSoundId('not.a.sound')).toBe(false);
  });
});
