import { deferredModule } from '@pkgs/async-root-shared-ts/deferred';
import { DEFAULT_TTS_VOICE } from '@pkgs/tts-root-shared-ts/tts-voice';
import type { TtsClient } from './tts-client';

type OpenRecording = Awaited<ReturnType<TtsClient['preloadRecording']>>;
type Loader = Pick<TtsClient, 'preloadRecording' | 'localRecordings'>;
export type CompanionDownload = {
  readonly saved: number;
  readonly total: number;
  readonly busy: boolean;
};

function isAborted(signal: AbortSignal): boolean {
  return signal.aborted;
}

async function scan(
  runtime: Loader,
  lines: Iterable<string>,
  { signal, localOnly }: { signal: AbortSignal; localOnly: boolean },
  update: (text: string, open: OpenRecording | null) => void
) {
  const remaining = [...lines].values();
  const available = localOnly
    ? undefined
    : await runtime.localRecordings(signal).catch(() => undefined);
  async function worker() {
    for (const text of remaining) {
      if (signal.aborted) return;
      const open = await runtime
        .preloadRecording({
          text,
          voice: DEFAULT_TTS_VOICE,
          format: 'mp3',
          signal,
          localOnly,
          available,
        })
        .catch(() => null);
      if (!isAborted(signal)) update(text, open);
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
}

async function download(
  runtime: Loader,
  missing: readonly string[],
  { signal, opened }: { signal: AbortSignal; opened: () => Promise<void> },
  update: (text: string, open: OpenRecording | null) => void
) {
  if (!missing.length) return;
  await opened();
  if (!signal.aborted)
    await scan(runtime, missing, { signal, localOnly: false }, update);
}

const script = deferredModule(
  () => import('@pkgs/tts-root-shared-ts/companion-script')
);

export function createCompanionDownload(
  load: () => Promise<Loader>,
  report: (progress: CompanionDownload) => void,
  opened: () => Promise<void> = () => Promise.resolve()
) {
  let lines = new Set<string>();
  const ready = new Map<string, OpenRecording>();
  let current: AbortController | undefined;
  function publish() {
    report({ saved: ready.size, total: lines.size, busy: !!current });
  }
  function update(text: string, open: OpenRecording | null) {
    if (!open) ready.delete(text);
    else
      ready.set(text, () =>
        open().catch((error: unknown) => {
          ready.delete(text);
          publish();
          throw error;
        })
      );
    publish();
  }
  async function refresh(online: boolean) {
    current?.abort();
    const controller = new AbortController();
    current = controller;
    const { signal } = controller;
    const [runtime, catalogue] = await Promise.all([
      load().catch(() => null),
      script.load().catch(() => null),
    ]);
    if (signal.aborted) return;
    if (catalogue && !lines.size) lines = catalogue.companionRecordings();
    publish();
    if (runtime && catalogue) {
      await scan(runtime, lines, { signal, localOnly: true }, update);
      if (online && !isAborted(signal)) {
        const missing = [...lines].filter((text) => !ready.has(text));
        await download(runtime, missing, { signal, opened }, update);
      }
    }
    if (current === controller) {
      current = undefined;
      publish();
    }
  }
  return {
    ready,
    refresh,
    dispose() {
      current?.abort();
      current = undefined;
      ready.clear();
    },
  };
}
