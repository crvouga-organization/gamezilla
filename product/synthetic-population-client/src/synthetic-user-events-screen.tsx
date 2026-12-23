import { DecisionGate } from '@product/permissions-client/decision-gate';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { POPULATION_EVENTS_LIMIT } from '@product/synthetic-population-shared/population-views';
import { useLocalSearchParams } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { SyntheticUserEventsScreenView } from './synthetic-user-events-screen-view';
import { useSyntheticUser, useSyntheticUserEvents } from './use-synthetic-user';

function EventsContent(): JSX.Element {
  const params = useLocalSearchParams();
  const id = () => params()['id'] ?? '';
  const user = useSyntheticUser(id);
  const events = useSyntheticUserEvents(id);
  return (
    <SyntheticUserEventsScreenView
      user={user.shown()}
      events={events.shown()}
      capped={events.shown()?.length === POPULATION_EVENTS_LIMIT}
      loading={events.loading()}
      failed={events.failed()}
      onRefresh={() => {
        void events.reread();
      }}
    />
  );
}

/** `/admin/observatory/synthetic-users/:id/events`: wires `SyntheticUserEventsScreenView`. */
export function SyntheticUserEventsScreen(): JSX.Element {
  const decision = useDecision(PERMISSION.syntheticPopulationInspect);
  return (
    <DecisionGate
      decision={decision()}
      testId="synthetic-population-inspect-denied"
      denied={(denial) => (
        <SyntheticUserEventsScreenView
          denial={denial}
          user={undefined}
          events={undefined}
          loading={false}
          failed={false}
          onRefresh={() => undefined}
        />
      )}
    >
      <EventsContent />
    </DecisionGate>
  );
}
