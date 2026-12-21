import { useClientEnv } from '@libs/app-env-client-ts/client-env-context';
import { deferredModule } from '@pkgs/async-root-shared-ts/deferred';
import type { createCompanionDialogue } from '@pkgs/game-companion-shared-ts/companion-dialogue';
import { ObjectStoreProvider } from '@pkgs/object-store-root-client-ts/solid';
import {
  createSpeak,
  TtsProvider,
  useTts,
} from '@pkgs/tts-root-client-ts/solid';
import {
  type CompanionQuery,
  CompanionVoiceProvider,
} from '@pkgs/ui-semantic-client-ts/semantic-identity';
import { useOpening } from '@pkgs/ui-shell-client-ts/opening';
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
  () => import('@pkgs/game-companion-shared-ts/companion-dialogue')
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
