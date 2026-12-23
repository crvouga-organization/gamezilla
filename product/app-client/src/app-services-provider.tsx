import { useClientEnv } from '@product/app-env-client/client-env-context';
import { deferredModule } from '@platform/async-shared/deferred';
import type { createCompanionDialogue } from '@platform/game-companion-shared/companion-dialogue';
import { ObjectStoreProvider } from '@platform/object-store-client/solid';
import {
  createSpeak,
  TtsProvider,
  useTts,
} from '@platform/tts-client/solid';
import {
  type CompanionQuery,
  CompanionVoiceProvider,
} from '@platform/ui-semantic-client/semantic-identity';
import { useOpening } from '@platform/ui-shell-client/opening';
import type { JSX } from '@solidjs/web';
import { onCleanup } from 'solid-js';

const COMPANION_PRELOAD_IDLE_MS = 60_000;

function useCompanionDownloadGate() {
  const env = useClientEnv();
  const opening = useOpening();
  const waiting: (() => void)[] = [];
  let timer: unknown;
  let opened = false;
  let needed = false;
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    if (timer !== undefined) env.timers.clearTimeout(timer);
  });
  const open = () => {
    if (disposed) return;
    opened = true;
    for (const start of waiting.splice(0)) start();
  };
  opening.afterReveal(() => {
    if (disposed || opened) return;
    timer = env.timers.setTimeout(open, COMPANION_PRELOAD_IDLE_MS);
  });
  return {
    after: (start: () => void): void => {
      if (opened) start();
      else waiting.push(start);
    },
    openNow: (): void => {
      if (needed) return;
      needed = true;
      opening.afterReveal(open);
    },
  };
}

const dialogue = deferredModule(
  () => import('@platform/game-companion-shared/companion-dialogue')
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
        apiUrl={env.serverUrl}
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
