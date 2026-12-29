import type { ObjectStore } from '@platform/object-store-shared/interface';
import { ObjectStorePrefix } from '@platform/object-store-shared/prefixes';
import {
  isRecordingFile,
  RECORDINGS_INDEX,
} from '@platform/tts-shared/recording-files';
import { Hono } from 'hono';

const audioPrefix = `shared/${ObjectStorePrefix.ttsAudio}elevenlabs/`;

export function createCompanionAudioApp(blob: ObjectStore, localIndex = false) {
  const app = new Hono();
  if (localIndex) {
    app.get(`/tts/audio/${RECORDINGS_INDEX}`, async (c) => {
      const keys = await blob.listKeys(audioPrefix);
      return c.json(
        keys.map((key) => key.slice(audioPrefix.length)).filter(isRecordingFile)
      );
    });
  }
  return app.get('/tts/audio/:file', async (c) => {
    const file = c.req.param('file');
    if (!isRecordingFile(file)) return c.notFound();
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
