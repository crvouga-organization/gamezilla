import { useLocalSearchParams } from '@platform/ui-semantic-client/semantic-navigation';
import { useReturn } from '@platform/ui-semantic-client/semantic-page';
import { liveSessionIdSchema } from '@product/observatory-shared/live-session';
import { ONLINE_NOW_PATH } from '@product/observatory-shared/observatory-routes';
import { DecisionGate } from '@product/permissions-client/decision-gate';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { Show, untrack } from 'solid-js';
import { useWatchedPlace } from './live-report-client';
import { LiveWatchScreenView } from './live-watch-screen-view';
import { useLiveWatch } from './use-live-watch';

function WatchedSession(props: { readonly sessionId: string }): JSX.Element {
  const stopWatching = useReturn(ONLINE_NOW_PATH);
  const watch = useLiveWatch(() => props.sessionId);
  useWatchedPlace(untrack(() => props.sessionId));
  return (
    <LiveWatchScreenView
      state={watch.state()}
      onRetry={watch.retry}
      onBack={stopWatching}
    />
  );
}

function LiveWatchContent(): JSX.Element {
  const params = useLocalSearchParams();
  const goBack = useReturn(ONLINE_NOW_PATH);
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
          onRetry={() => Promise.resolve()}
          onBack={goBack}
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
          onRetry={() => Promise.resolve()}
          onBack={() => undefined}
        />
      )}
    >
      <LiveWatchContent />
    </DecisionGate>
  );
}
