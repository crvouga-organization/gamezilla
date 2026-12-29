import { deferredModule } from '@platform/async-shared/deferred';
import { ObjectStoreProvider } from '@platform/object-store-client/solid';
import { createSpeak, TtsProvider, useTts } from '@platform/tts-client/solid';
import {
  type CompanionQuery,
  CompanionVoiceProvider,
} from '@platform/ui-semantic-client/semantic-identity';
import { useClientEnv } from '@product/app-env-client/client-env-context';
import type { createCompanionDialogue } from '@product/game-companion-shared/companion-dialogue';
import { useOpening } from '@product/ui-shell-client/opening';
import type { JSX } from '@solidjs/web';
import { onCleanup } from 'solid-js';
import { companionRecordingsUrl } from './release-files-url';

const COMPANION_CHECK_DELAY_MS = 3_000;
const COMPANION_PRELOAD_IDLE_MS = 60_000;

function createStartGate() {
  const waiting: (() => void)[] = [];
  let opened = false;
  return {
    after: (start: () => void): void => {
      if (opened) start();
      else waiting.push(start);
    },
    open: (): void => {
      opened = true;
      for (const start of waiting.splice(0)) start();
    },
  };
}

function useCompanionDownloadGate() {
  const env = useClientEnv();
  const opening = useOpening();
  const check = createStartGate();
  const download = createStartGate();
  const timers: unknown[] = [];
  let needed = false;
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    for (const timer of timers) env.timers.clearTimeout(timer);
  });
  const open = () => {
    if (disposed) return;
    check.open();
    download.open();
  };
  opening.afterReveal(() => {
    if (disposed) return;
    timers.push(
      env.timers.setTimeout(check.open, COMPANION_CHECK_DELAY_MS),
      env.timers.setTimeout(open, COMPANION_PRELOAD_IDLE_MS)
    );
  });
  return {
    check: check.after,
    after: download.after,
    openNow: (): void => {
      if (needed) return;
      needed = true;
      opening.afterReveal(open);
    },
  };
}

const dialogue = deferredModule(
  () => import('@product/game-companion-shared/companion-dialogue')
);

function useDialogue(downloads: ReturnType<typeof useCompanionDownloadGate>) {
  const tts = useTts();
  const preload = () => void dialogue.load().catch(() => undefined);
  downloads.after(preload);
  let choose: ReturnType<typeof createCompanionDialogue> | undefined;
  return (
    query: CompanionQuery,
    now: number,
    preferredText?: string,
    exactOnly?: boolean
  ) => {
    downloads.openNow();
    choose ??= dialogue.peek()?.createCompanionDialogue(tts.hasRecording);
    if (choose) {
      const result = choose(query, now, preferredText, exactOnly);
      return result.pending && tts.progress()?.busy === false
        ? { text: null }
        : result;
    }
    preload();
    return { text: null, pending: true };
  };
}

export function AppServicesProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const env = useClientEnv();
  const downloads = useCompanionDownloadGate();
  return (
    <ObjectStoreProvider value={env.objectStore}>
      <TtsProvider
        recordingsUrl={companionRecordingsUrl(env.serverUrl, env.origin())}
        checkCompanionAfter={downloads.check}
        preloadCompanionAfter={downloads.after}
      >
        <CompanionVoiceProvider
          createDialogue={() => useDialogue(downloads)}
          value={createSpeak}
        >
          {props.children}
        </CompanionVoiceProvider>
      </TtsProvider>
    </ObjectStoreProvider>
  );
}
