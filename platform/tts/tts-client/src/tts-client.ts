import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { ObjectStorePrefix } from '@platform/object-store-shared/prefixes';

import { normalizeTextForTts } from '@platform/tts-shared/normalize-text-for-tts';
import { ttsCacheKey } from '@platform/tts-shared/tts-cache-key';
import type {
  TtsAudioFormat,
  TtsSynthesizeRequest,
  TtsSynthesizeResponse,
} from '@platform/tts-shared/tts-types';
import { ttsContentTypeFor } from '@platform/tts-shared/tts-types';
import { ttsProviderIdForVoice } from '@platform/tts-shared/tts-voice';
import { type RecordingKind, recordingKeys } from './recording-keys';
import { extractSpeechEnvelope } from './speech-envelope';
import { TtsAudioCache, type TtsAudioCacheLimits } from './tts-audio-cache';
import { TtsClientError } from './tts-client-error';

type FetchFn = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

export type TtsClientOptions = {
  readonly apiUrl: string;
  readonly objectStore: ObjectStore;
  readonly fetch: FetchFn;
  readonly cacheLimits?: TtsAudioCacheLimits;
  readonly timers?: Timers | undefined;
};

export type RecordingRequest = TtsSynthesizeRequest & {
  readonly signal?: AbortSignal;
  readonly localOnly?: boolean;
  readonly available?: ReadonlySet<string> | undefined;
};

export type OpenRecording = () => Promise<TtsSynthesizeResponse>;

function trimBaseUrl(url: string): string {
  let end = url.length;
  for (let i = url.length - 1; i >= 0 && url[i] === '/'; i -= 1) {
    end = i;
  }
  return end === url.length ? url : url.slice(0, end);
}

export const TTS_LIVE_OBJECT_URLS = 16;

function revokeObjectUrl(url: string): void {
  if (!url.startsWith('blob:')) return;
  if (typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function')
    return;
  URL.revokeObjectURL(url);
}

export class TtsClient {
  private readonly base: string;
  private readonly fetchFn: FetchFn;
  private readonly cache: TtsAudioCache;
  private readonly liveUrls: string[] = [];
  private readonly envelopes = new Map<
    string,
    Promise<readonly number[] | null>
  >();
  private disposed = false;

  constructor(options: TtsClientOptions) {
    assert.string(options.apiUrl, 'TtsClient apiUrl must be a string');
    assert.defined(
      options.objectStore,
      'TtsClient objectStore must be defined'
    );
    assert.ok(
      typeof options.fetch === 'function',
      'TtsClient fetch must be a function'
    );
    this.base = trimBaseUrl(options.apiUrl);
    this.fetchFn = options.fetch;
    this.cache = new TtsAudioCache(
      options.objectStore.withPrefix(ObjectStorePrefix.ttsAudio),
      options.cacheLimits,
      options.timers
    );
  }

  get audioCache(): TtsAudioCache {
    return this.cache;
  }

  dispose(): void {
    this.disposed = true;
    this.cache.dispose();
    this.envelopes.clear();
    for (const url of this.liveUrls.splice(0)) revokeObjectUrl(url);
    assert.ok(
      this.disposed && this.envelopes.size === 0 && this.liveUrls.length === 0,
      'dispose must clear envelopes and live URLs'
    );
  }

  readEnvelope(hash: string): Promise<readonly number[] | null> {
    const hit = this.envelopes.get(hash);
    if (hit !== undefined) {
      this.envelopes.delete(hash);
      this.envelopes.set(hash, hit);
      return hit;
    }
    const task = this.decodeEnvelopeFromCache(hash);
    this.envelopes.set(hash, task);
    const overflow = this.envelopes.size - TTS_LIVE_OBJECT_URLS;
    for (let i = 0; i < overflow; i += 1) {
      const oldest = this.envelopes.keys().next().value;
      if (oldest === undefined) break;
      this.envelopes.delete(oldest);
    }
    return task;
  }

  private async decodeEnvelopeFromCache(
    hash: string
  ): Promise<readonly number[] | null> {
    if (this.disposed) return null;
    try {
      const stored = await this.cache.store.get(hash);
      if (!stored || this.disposed) return null;
      const bytes = await new Response(stored.body).arrayBuffer();
      return this.disposed ? null : extractSpeechEnvelope(bytes);
    } catch {
      return null;
    }
  }

  private async issueUri(key: string): Promise<string | null> {
    const url = await this.cache.store.getUri(key);
    if (url === null) return null;
    if (this.disposed) {
      revokeObjectUrl(url);
      throw new TtsClientError('Audio client disposed', 0);
    }
    this.liveUrls.push(url);
    const expired = this.liveUrls.splice(
      0,
      Math.max(0, this.liveUrls.length - TTS_LIVE_OBJECT_URLS)
    );
    for (const old of expired) revokeObjectUrl(old);
    return url;
  }

  async loadRecording(req: RecordingRequest): Promise<TtsSynthesizeResponse> {
    const open = await this.preloadRecording(req);
    return open();
  }

  async localRecordings(
    signal: AbortSignal
  ): Promise<ReadonlySet<string> | undefined> {
    if (
      !['localhost', '127.0.0.1', '[::1]'].includes(new URL(this.base).hostname)
    )
      return undefined;
    const res = await this.fetchFn(`${this.base}/api/tts/recordings`, {
      signal,
    });
    if (res.status === 404) return new Set<string>();
    if (!res.ok) return undefined;
    const files: unknown = await res.json();
    if (
      !Array.isArray(files) ||
      !files.every((file) => typeof file === 'string')
    )
      return undefined;
    return new Set(files);
  }

  async savedRecordings(
    texts: ReadonlySet<string>,
    kind: RecordingKind,
    pause: () => Promise<void>,
    signal: AbortSignal
  ): Promise<ReadonlyMap<string, OpenRecording>> {
    const found = new Map<string, OpenRecording>();
    const onDevice = await this.cache.saved();
    if (onDevice.size === 0 || signal.aborted) return found;
    const keys = await recordingKeys({
      store: this.cache.store,
      texts,
      kind,
      pause,
      signal,
    });
    if (signal.aborted) return found;
    const used: string[] = [];
    for (const [text, key] of keys) {
      if (!onDevice.has(key)) continue;
      used.push(key);
      found.set(text, () => this.openSaved(key, kind.format));
    }
    this.cache.touch(used);
    return found;
  }

  private async openSaved(
    hash: string,
    format: TtsAudioFormat
  ): Promise<TtsSynthesizeResponse> {
    const intact = await this.cache.intact(hash);
    if (this.disposed) throw new TtsClientError('Audio client disposed', 0);
    if (!intact) throw new TtsClientError('Recording unavailable locally', 0);
    return this.open(hash, format, true);
  }

  private async open(
    hash: string,
    format: TtsAudioFormat,
    cached: boolean
  ): Promise<TtsSynthesizeResponse> {
    const url = await this.issueUri(hash);
    if (!url) {
      this.cache.forget(hash);
      throw new TtsClientError('Recording unavailable locally', 0);
    }
    return { url, hash, contentType: ttsContentTypeFor(format), cached };
  }

  async preloadRecording(req: RecordingRequest): Promise<OpenRecording> {
    const hash = await ttsCacheKey({
      providerId: ttsProviderIdForVoice(req.voice),
      voice: req.voice,
      text: normalizeTextForTts(req.text),
      format: req.format,
    });
    const cached = await this.cache.contains(hash);
    if (this.disposed) throw new TtsClientError('Audio client disposed', 0);
    if (
      !cached &&
      (req.localOnly || req.available?.has(`${hash}.${req.format}`) === false)
    )
      throw new TtsClientError('Recording not downloaded', 0);
    if (!cached) await this.download(hash, req);
    return () => this.open(hash, req.format, cached);
  }

  private async download(key: string, req: RecordingRequest) {
    const url = `${this.base}/api/tts/audio/${key}.${req.format}`;
    const response = await this.fetchFn(
      url,
      req.signal ? { signal: req.signal } : {}
    );
    const contentType = ttsContentTypeFor(req.format);
    if (
      !response.ok ||
      response.headers.get('content-type')?.split(';')[0] !== contentType
    )
      throw new TtsClientError(
        'Companion recording unavailable',
        response.status
      );
    const buffer = await response.arrayBuffer();
    assert.nonNegativeInteger(
      buffer.byteLength,
      'downloaded audio buffer length must be a non-negative integer'
    );
    const bytes = new Uint8Array(buffer);
    const length = response.headers.get('content-length');
    if (
      length !== null &&
      !response.headers.has('content-encoding') &&
      Number(length) !== bytes.length
    )
      throw new TtsClientError('Incomplete recording', response.status);
    if (!bytes.length)
      throw new TtsClientError('Empty recording', response.status);
    await this.cache.write(key, bytes, contentType);
  }
}
