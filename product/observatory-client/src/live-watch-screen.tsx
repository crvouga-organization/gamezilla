import { liveSessionIdSchema } from '@product/observatory-shared/live-session';
import {
  ONLINE_NOW_PATH,
  syntheticUserPath,
} from '@product/observatory-shared/observatory-routes';
import { DecisionGate } from '@product/permissions-client/decision-gate';
import { useCan, useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  useLocalSearchParams,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { LiveWatchScreenView } from './live-watch-screen-view';
import { useLiveWatch } from './use-live-watch';

function WatchedSession(props: { readonly sessionId: string }): JSX.Element {
  const router = useRouter();
  const control = useCan(PERMISSION.syntheticPopulationControl);
  const watch = useLiveWatch(() => props.sessionId);
  return (
    <LiveWatchScreenView
      state={watch.state()}
      canControl={control()}
      onControlPanel={(id) => router.push(syntheticUserPath(id))}
      onRetry={watch.retry}
      onBack={() => router.push(ONLINE_NOW_PATH)}
    />
  );
}

function LiveWatchContent(): JSX.Element {
  const params = useLocalSearchParams();
  const router = useRouter();
  const sessionId = () => params()['sessionId'] ?? '';
  return (
    <Show
      when={
        liveSessionIdSchema.safeParse(sessionId()).success ? sessionId() : null
      }
      keyed
      fallback={
        <LiveWatchScreenView
          state={{ kind: 'offline', username: null }}
          canControl={false}
          onControlPanel={() => undefined}
          onRetry={() => undefined}
          onBack={() => router.push(ONLINE_NOW_PATH)}
        />
      }
    >
      {(id) => <WatchedSession sessionId={id} />}
    </Show>
  );
}

/** `/admin/observatory/live/:sessionId`: wires `LiveWatchScreenView`. */
export function LiveWatchScreen(): JSX.Element {
  const decision = useDecision(PERMISSION.observatoryWatch);
  return (
    <DecisionGate
      decision={decision()}
      testId="observatory-watch-denied"
      denied={(denial) => (
        <LiveWatchScreenView
          denial={denial}
          state={{ kind: 'loading' }}
          canControl={false}
          onControlPanel={() => undefined}
          onRetry={() => undefined}
          onBack={() => undefined}
        />
      )}
    >
      <LiveWatchContent />
    </DecisionGate>
  );
}
