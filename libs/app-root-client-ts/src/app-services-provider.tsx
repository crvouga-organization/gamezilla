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
} from '@pkgs/ui-semantic-client-ts/semantic-surface';
import { useOpening } from '@pkgs/ui-shell-client-ts/opening';
import type { JSX } from '@solidjs/web';
import { onCleanup } from 'solid-js';

const COMPANION_PRELOAD_IDLE_MS = 60_000;

function usePostRevealIdle(): (start: () => void) => void {
  const env = useClientEnv();
  const opening = useOpening();
  let timer: unknown;
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    if (timer !== undefined) env.timers.clearTimeout(timer);
  });
  return (start: () => void) => {
    opening.afterReveal(() => {
      if (disposed) return;
      timer = env.timers.setTimeout(start, COMPANION_PRELOAD_IDLE_MS);
    });
  };
}

const dialogue = deferredModule(
  () => import('@pkgs/game-companion-shared-ts/companion-dialogue')
);

function preloadDialogue() {
  const env = useClientEnv();
  const tts = useTts();
  const opening = useOpening();
  const preload = () => void dialogue.load().catch(() => undefined);
  let timer: unknown;
  onCleanup(() => {
    if (timer !== undefined) env.timers.clearTimeout(timer);
  });
  opening.afterReveal(() => {
    timer = env.timers.setTimeout(preload, COMPANION_PRELOAD_IDLE_MS);
  });
  let choose: ReturnType<typeof createCompanionDialogue> | undefined;
  return (
    query: CompanionQuery,
    now: number,
    preferredText?: string,
    exactOnly?: boolean
  ) => {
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
  const afterRevealIdle = usePostRevealIdle();
  return (
    <ObjectStoreProvider value={env.objectStore}>
      <TtsProvider
        apiUrl={env.serverUrl}
        preloadCompanionAfter={afterRevealIdle}
      >
        <CompanionVoiceProvider
          createDialogue={preloadDialogue}
          value={createSpeak}
        >
          {props.children}
        </CompanionVoiceProvider>
      </TtsProvider>
    </ObjectStoreProvider>
  );
}
