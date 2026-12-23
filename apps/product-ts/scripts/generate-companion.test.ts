import { expect, test } from 'bun:test';
import type { NormalizeCompanionSpeechOptions } from '@pkgs/tts-elevenlabs-server-ts/normalize-speech';
import { createCompanionNormalizer } from './generate-companion';

test('companion normalizer resolves ffmpeg lazily once and forwards its path', async () => {
  let resolveCalls = 0;
  const seenOptions: (NormalizeCompanionSpeechOptions | undefined)[] = [];
  const normalize = createCompanionNormalizer(
    () => {
      resolveCalls++;
      return '/bundled/ffmpeg-static/ffmpeg';
    },
    (bytes, options) => {
      seenOptions.push(options);
      return Promise.resolve(bytes);
    }
  );
  expect(resolveCalls).toBe(0);
  const first = new Uint8Array([1, 2, 3]);
  const second = new Uint8Array([4, 5, 6]);
  expect(await normalize(first)).toEqual(first);
  expect(await normalize(second)).toEqual(second);
  expect(resolveCalls).toBe(1);
  expect(seenOptions).toEqual([
    { ffmpegPath: '/bundled/ffmpeg-static/ffmpeg' },
    { ffmpegPath: '/bundled/ffmpeg-static/ffmpeg' },
  ]);
});
