import { expect, test } from 'bun:test';
import { ElevenLabsTtsProvider } from '@pkgs/tts-elevenlabs-shared-ts/elevenlabs-tts-provider';
import { Voices } from '@pkgs/tts-root-shared-ts/tts-voice';

function requestUrl(input: string | URL | Request): URL {
  if (input instanceof URL) return input;
  return new URL(typeof input === 'string' ? input : input.url);
}

test('requests mp3_44100_192 first and falls back to mp3_44100_128 on 403', async () => {
  const formats: string[] = [];
  const provider = new ElevenLabsTtsProvider({
    apiKey: 'test-key',
    fetch: (input) =>
      new Promise((resolve) => {
        const url = requestUrl(input);
        const format = url.searchParams.get('output_format') ?? '';
        formats.push(format);
        if (format === 'mp3_44100_192') {
          resolve(new Response('tier restricted', { status: 403 }));
          return;
        }
        resolve(
          new Response(new Uint8Array([255, 251, 144, 0]), {
            headers: { 'Content-Type': 'audio/mpeg' },
          })
        );
      }),
  });

  const output = await provider.synthesize({
    text: 'Clean opening.',
    voice: Voices.Companion,
    format: 'mp3',
  });

  expect(formats).toEqual(['mp3_44100_192', 'mp3_44100_128']);
  expect(output.contentType).toBe('audio/mpeg');
  expect(output.bytes).toEqual(new Uint8Array([255, 251, 144, 0]));
});

test('returns 192 kbps directly when permitted without retrying', async () => {
  const formats: string[] = [];
  const provider = new ElevenLabsTtsProvider({
    apiKey: 'test-key',
    fetch: (input) =>
      new Promise((resolve) => {
        formats.push(requestUrl(input).searchParams.get('output_format') ?? '');
        resolve(
          new Response(new Uint8Array([255, 251, 144, 1]), {
            headers: { 'Content-Type': 'audio/mpeg' },
          })
        );
      }),
  });

  const output = await provider.synthesize({
    text: 'Nice find.',
    voice: Voices.Companion,
    format: 'mp3',
  });

  expect(formats).toEqual(['mp3_44100_192']);
  expect(output.bytes).toEqual(new Uint8Array([255, 251, 144, 1]));
});

test('does not fall back on non-tier errors such as 429', async () => {
  const formats: string[] = [];
  const provider = new ElevenLabsTtsProvider({
    apiKey: 'test-key',
    fetch: (input) =>
      new Promise((resolve) => {
        formats.push(requestUrl(input).searchParams.get('output_format') ?? '');
        resolve(new Response('rate limit', { status: 429 }));
      }),
  });

  await expect(
    provider.synthesize({
      text: 'Hold on.',
      voice: Voices.Companion,
      format: 'mp3',
    })
  ).rejects.toThrow('429');
  expect(formats).toEqual(['mp3_44100_192']);
});
