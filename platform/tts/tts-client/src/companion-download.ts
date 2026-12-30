import { deferredModule } from '@platform/async-shared/deferred';
import { whenForegroundIdle } from '@platform/clock-shared/foreground-work';
import { DEFAULT_TTS_VOICE } from '@platform/tts-shared/tts-voice';
import type { OpenRecording, TtsClient } from './tts-client';

type Loader = Pick<
  TtsClient,
  'availableRecordings' | 'preloadRecording' | 'savedRecordings'
>;
export type CompanionDownload = {
  readonly saved: number;
  readonly total: number;
  readonly busy: boolean;
};

const KIND = { voice: DEFAULT_TTS_VOICE, format: 'mp3' } as const;
const REPORT_EVERY = 8;

async function download(
  runtime: Loader,
  missing: readonly string[],
  signal: AbortSignal,
  update: (text: string, open: OpenRecording | null) => void
) {
  const available = await runtime
    .availableRecordings(signal)
    .catch(() => undefined);
  if (!available?.size) return;
  const remaining = missing.values();
  async function worker() {
    for (const text of remaining) {
      if (signal.aborted) return;
      const open = await runtime
        .preloadRecording({ ...KIND, text, signal, available })
        .catch(() => null);
      if (!signal.aborted) update(text, open);
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
}

function quiet(signal: AbortSignal, needed: Promise<void>): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const waiting = new AbortController();
    function done() {
      waiting.abort();
      resolve();
    }
    signal.addEventListener('abort', done, { signal: waiting.signal });
    waiting.signal.addEventListener('abort', whenForegroundIdle(done));
    void needed.then(done);
  });
}

const script = deferredModule(
  () => import('@platform/tts-shared/companion-script')
);

export type CompanionGates = {
  readonly started: () => Promise<void>;
  readonly opened: () => Promise<void>;
};

const OPEN: CompanionGates = {
  started: () => Promise.resolve(),
  opened: () => Promise.resolve(),
};

function createShelf(report: (saved: number) => void) {
  const ready = new Map<string, OpenRecording>();
  let unreported = 0;
  function publish() {
    unreported = 0;
    report(ready.size);
  }
  function keep(text: string, open: OpenRecording) {
    ready.set(text, () =>
      open().catch((error: unknown) => {
        ready.delete(text);
        publish();
        throw error;
      })
    );
  }
  return {
    ready,
    publish,
    replace(saved: ReadonlyMap<string, OpenRecording>) {
      ready.clear();
      for (const [text, open] of saved) keep(text, open);
    },
    add(text: string, open: OpenRecording | null) {
      if (!open) return;
      keep(text, open);
      if (++unreported === REPORT_EVERY) publish();
    },
  };
}

async function check(
  runtime: Loader,
  lines: ReadonlySet<string>,
  signal: AbortSignal,
  gates: CompanionGates
) {
  const pause = () => quiet(signal, gates.opened());
  try {
    await pause();
    if (signal.aborted) return undefined;
    return await runtime.savedRecordings(lines, KIND, pause, signal);
  } catch {
    return undefined;
  }
}

async function findLocal(
  load: () => Promise<Loader>,
  text: string,
  signal: AbortSignal
): Promise<OpenRecording | undefined> {
  try {
    const runtime = await load();
    const request = { ...KIND, text, signal, localOnly: true };
    return await runtime.preloadRecording(request);
  } catch {
    return undefined;
  }
}

export function createCompanionDownload(
  load: () => Promise<Loader>,
  report: (progress: CompanionDownload) => void,
  gates: CompanionGates = OPEN
) {
  let lines: ReadonlySet<string> = new Set();
  let current: AbortController | undefined;
  let checked = false;
  const { ready, publish, replace, add } = createShelf((saved) =>
    report({ saved, total: lines.size, busy: !!current })
  );
  async function update(runtime: Loader, signal: AbortSignal, online: boolean) {
    const saved = await check(runtime, lines, signal, gates);
    if (signal.aborted) return;
    if (saved) {
      replace(saved);
      checked = true;
    }
    const missing = [...lines].filter((text) => !ready.has(text));
    if (!online || missing.length === 0) return;
    publish();
    await gates.opened();
    if (!signal.aborted) await download(runtime, missing, signal, add);
  }
  async function refresh(online: boolean) {
    current?.abort();
    const controller = new AbortController();
    current = controller;
    const { signal } = controller;
    await gates.started();
    await quiet(signal, gates.opened());
    if (signal.aborted) return;
    const [runtime, catalogue] = await Promise.all([
      load().catch(() => null),
      script.load().catch(() => null),
    ]);
    if (signal.aborted) return;
    if (catalogue && !lines.size) lines = catalogue.companionRecordings();
    publish();
    if (runtime && catalogue) await update(runtime, signal, online);
    if (current === controller) {
      current = undefined;
      publish();
    }
  }
  return {
    ready,
    refresh,
    async find(text: string, signal: AbortSignal) {
      return (
        ready.get(text) ?? (checked ? undefined : findLocal(load, text, signal))
      );
    },
    dispose() {
      current?.abort();
      current = undefined;
      ready.clear();
    },
  };
}
