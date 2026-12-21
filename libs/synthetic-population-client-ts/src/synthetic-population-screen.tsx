import {
  SYNTHETIC_POPULATION_EVENTS_PATH,
  SYNTHETIC_POPULATION_SETTINGS_PATH,
  SYNTHETIC_POPULATION_WORKERS_PATH,
  SYNTHETIC_USER_DIRECTORY_PATH,
} from '@libs/observatory-shared-ts/observatory-routes';
import { DecisionGate } from '@libs/permissions-client-ts/decision-gate';
import { useCan, useDecision } from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import type { JSX } from '@solidjs/web';
import {
  type SyntheticPopulationDestination,
  SyntheticPopulationScreenView,
} from './synthetic-population-screen-view';
import {
  timelineEvents,
  useSyntheticPopulationOverview,
} from './use-synthetic-population-overview';

const DESTINATIONS: Readonly<Record<SyntheticPopulationDestination, string>> = {
  directory: SYNTHETIC_USER_DIRECTORY_PATH,
  workers: SYNTHETIC_POPULATION_WORKERS_PATH,
  events: SYNTHETIC_POPULATION_EVENTS_PATH,
  settings: SYNTHETIC_POPULATION_SETTINGS_PATH,
};

function SyntheticPopulationContent(): JSX.Element {
  const router = useRouter();
  const configure = useCan(PERMISSION.syntheticPopulationConfigure);
  const population = useSyntheticPopulationOverview();
  const overview = () => {
    const shown = population.shown();
    return shown === undefined
      ? undefined
      : { ...shown, events: timelineEvents(shown.events) };
  };
  return (
    <SyntheticPopulationScreenView
      overview={overview()}
      loading={population.loading()}
      failed={population.failed()}
      onRefresh={() => {
        void population.reread();
      }}
      canConfigure={configure()}
      onOpen={(destination) => router.push(DESTINATIONS[destination])}
    />
  );
}

/** `/admin/observatory/synthetic-users`: wires `SyntheticPopulationScreenView`. */
export function SyntheticPopulationScreen(): JSX.Element {
  const decision = useDecision(PERMISSION.syntheticPopulationView);
  return (
    <DecisionGate
      decision={decision()}
      testId="synthetic-population-denied"
      denied={(denial) => (
        <SyntheticPopulationScreenView
          denial={denial}
          overview={undefined}
          loading={false}
          failed={false}
          onRefresh={() => undefined}
          canConfigure={false}
          onOpen={() => undefined}
        />
      )}
    >
      <SyntheticPopulationContent />
    </DecisionGate>
  );
}
