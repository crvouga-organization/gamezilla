import { assert } from '@platform/assert-shared/singleton';
import { readUtf8 } from '@platform/object-store-shared/helpers';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { ttsCacheKey, ttsCacheScope } from '@platform/tts-shared/tts-cache-key';
import type { TtsAudioFormat } from '@platform/tts-shared/tts-types';
import {
  ttsProviderIdForVoice,
  type Voice,
} from '@platform/tts-shared/tts-voice';
import { AUDIO_BATCH } from './audio-maintenance';
import { TTS_AUDIO_KEYS_KEY } from './tts-audio-cache';

export type RecordingKind = {
  readonly voice: Voice;
  readonly format: TtsAudioFormat;
};

type KeyRequest = {
  readonly store: ObjectStore;
  readonly texts: ReadonlySet<string>;
  readonly kind: RecordingKind;
  readonly pause: () => Promise<void>;
  readonly signal: AbortSignal;
};

type KeyEntry = readonly [text: string, key: string];

function isKeyEntry(entry: unknown): entry is KeyEntry {
  return (
    Array.isArray(entry) &&
    entry.length === 2 &&
    typeof entry[0] === 'string' &&
    typeof entry[1] === 'string' &&
    /^[0-9a-f]{32}$/.test(entry[1])
  );
}

function parseKeys(text: string, scope: string): ReadonlyMap<string, string> {
  const stored: unknown = JSON.parse(text);
  if (typeof stored !== 'object' || stored === null) return new Map();
  if (!('scope' in stored && 'keys' in stored)) return new Map();
  if (stored.scope !== scope || !Array.isArray(stored.keys)) return new Map();
  return new Map(stored.keys.filter(isKeyEntry));
}

async function readKeys(store: ObjectStore, scope: string) {
  try {
    const text = await readUtf8(store, TTS_AUDIO_KEYS_KEY);
    return parseKeys(text ?? '{}', scope);
  } catch {
    return new Map<string, string>();
  }
}

export async function recordingKeys(
  request: KeyRequest
): Promise<ReadonlyMap<string, string>> {
  const { store, texts, kind, pause, signal } = request;
  const providerId = ttsProviderIdForVoice(kind.voice);
  const scope = ttsCacheScope({ ...kind, providerId });
  const remembered = await readKeys(store, scope);
  const keys = new Map<string, string>();
  let hashed = 0;
  for (const text of texts) {
    let key = remembered.get(text);
    if (key === undefined) {
      if (hashed++ % AUDIO_BATCH === 0) await pause();
      if (signal.aborted) return keys;
      key = await ttsCacheKey({ ...kind, providerId, text });
    }
    keys.set(text, key);
  }
  assert.equals(keys.size, texts.size, 'every text must have a recording key');
  if (hashed > 0) {
    const text = JSON.stringify({ scope, keys: [...keys] });
    await store
      .put(
        TTS_AUDIO_KEYS_KEY,
        new TextEncoder().encode(text),
        'application/json'
      )
      .catch(() => undefined);
  }
  return keys;
}
