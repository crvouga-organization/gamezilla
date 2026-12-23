import { syntheticUserPath } from '@product/observatory-shared/observatory-routes';
import { DecisionGate } from '@product/permissions-client/decision-gate';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { POPULATION_EVENTS_LIMIT } from '@product/synthetic-population-shared/population-views';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { SyntheticPopulationEventsScreenView } from './synthetic-population-events-screen-view';
import {
  timelineEvents,
  useSyntheticPopulationOverview,
} from './use-synthetic-population-overview';

function EventsContent(): JSX.Element {
  const population = useSyntheticPopulationOverview();
  const router = useRouter();
  const timeline = () => {
    const overview = population.shown();
    return overview === undefined ? undefined : timelineEvents(overview.events);
  };
  return (
    <SyntheticPopulationEventsScreenView
      events={timeline()}
      capped={population.shown()?.events.length === POPULATION_EVENTS_LIMIT}
      loading={population.loading()}
      failed={population.failed()}
      onRefresh={() => {
        void population.reread();
      }}
      onOpenUser={(id) => router.push(syntheticUserPath(id))}
    />
  );
}

/** `/admin/observatory/synthetic-users/events`: wires `SyntheticPopulationEventsScreenView`. */
export function SyntheticPopulationEventsScreen(): JSX.Element {
  const decision = useDecision(PERMISSION.syntheticPopulationView);
  return (
    <DecisionGate
      decision={decision()}
      testId="synthetic-population-denied"
      denied={(denial) => (
        <SyntheticPopulationEventsScreenView
          denial={denial}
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
