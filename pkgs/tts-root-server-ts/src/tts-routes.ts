import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import { ObjectStorePrefix } from '@pkgs/object-store-root-shared-ts/prefixes';
import { Hono } from 'hono';

const audioPrefix = `shared/${ObjectStorePrefix.ttsAudio}elevenlabs/`;
const recording = /^[0-9a-f]{32}\.mp3$/;

export function createCompanionAudioApp(blob: ObjectStore, localIndex = false) {
  const app = new Hono();
  if (localIndex) {
    app.get('/tts/recordings', async (c) => {
      const keys = await blob.listKeys(audioPrefix);
      return c.json(
        keys
          .map((key) => key.slice(audioPrefix.length))
          .filter((file) => recording.test(file))
      );
    });
  }
  return app.get('/tts/audio/:file', async (c) => {
    const file = c.req.param('file');
    if (!recording.test(file)) return c.notFound();
    const stored = await blob.get(audioPrefix + file);
    if (!stored) return c.notFound();
    return new Response(stored.body, {
      headers: {
        'Content-Type': 'audio/mpeg',
        'Content-Length': String(stored.size),
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      },
    });
  });
}
