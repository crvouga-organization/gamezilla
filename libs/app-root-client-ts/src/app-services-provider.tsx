import { useClientEnv } from '@libs/app-env-client-ts/client-env-context';
import { deferredModule } from '@pkgs/async-root-shared-ts/deferred';
import type { createCoachDialogue } from '@pkgs/game-coach-shared-ts/coach-dialogue';
import { ObjectStoreProvider } from '@pkgs/object-store-root-client-ts/solid';
import {
  createSpeak,
  TtsProvider,
  useTts,
} from '@pkgs/tts-root-client-ts/solid';
import {
  type CoachQuery,
  CoachVoiceProvider,
} from '@pkgs/ui-semantic-client-ts/semantic-identity';
import type { JSX } from '@solidjs/web';

const dialogue = deferredModule(
  () => import('@pkgs/game-coach-shared-ts/coach-dialogue')
);

function preloadDialogue() {
  const tts = useTts();
  const preload = () => void dialogue.load().catch(() => undefined);
  preload();
  let choose: ReturnType<typeof createCoachDialogue> | undefined;
  return (query: CoachQuery, now: number) => {
    choose ??= dialogue.peek()?.createCoachDialogue(tts.hasRecording);
    if (choose) {
      const result = choose(query, now);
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
  return (
    <ObjectStoreProvider value={env.objectStore}>
      <TtsProvider apiUrl={env.serverUrl} preloadCoach>
        <CoachVoiceProvider
          createDialogue={preloadDialogue}
          value={createSpeak}
        >
          {props.children}
        </CoachVoiceProvider>
      </TtsProvider>
    </ObjectStoreProvider>
  );
}
