import { expect, test } from 'bun:test';
import { soundSourceKey } from '@product/test-world-harness/sound-source';

// regression: browser-puzzle-sound-asset-origin
test('the hosted Vite cue and its harness file name the same complete asset', () => {
  const browser =
    'http://127.0.0.1:42627/@fs/home/runner/work/source-core/source-core/platform/sounds/sounds-shared/assets/chess/move.mp3';
  const harness =
    'file:///home/chris-vouga/source-core/platform/sounds/sounds-shared/assets/chess/move.mp3';
  expect(soundSourceKey(browser)).toBe(soundSourceKey(harness));
  expect(soundSourceKey(browser)).not.toBe(
    soundSourceKey(
      'file:///home/chris-vouga/source-core/platform/db/other-shared/assets/chess/move.mp3'
    )
  );
  expect(soundSourceKey(browser)).not.toBe(
    soundSourceKey(
      'file:///home/chris-vouga/source-core/platform/sounds/sounds-shared/assets/gameplay/other/move-1.mp3'
    )
  );
  expect(soundSourceKey('move')).toBe('move');
});
