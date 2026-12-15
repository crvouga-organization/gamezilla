import { describe, expect, test } from 'bun:test';
import { isSonicLayer } from '../src/sonic-identity';
import { isSoundId, sounds } from '../src/sounds.generated';

describe('sound layers', () => {
  // regression: sound-manifest-in-startup-chunk
  test('the generated client embeds preset layers without shipping manifest json', () => {
    expect(sounds.ids.length).toBeGreaterThan(0);
    for (const id of sounds.ids) {
      const family = sounds.get(id);
      expect(isSonicLayer(family.layer)).toBe(true);
      expect(family.variants.length).toBeGreaterThanOrEqual(1);
    }
  });

  test('an unknown sound is rejected by isSoundId', () => {
    expect(isSoundId('not.a.sound')).toBe(false);
  });
});
