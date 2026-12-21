import { syntheticPopulationOverview } from '@libs/synthetic-population-shared-ts/population-queries';
import type { SyntheticPopulationEventView } from '@libs/synthetic-population-shared-ts/population-views';
import { usePopulationRead } from './use-population-read';

export function useSyntheticPopulationOverview() {
  return usePopulationRead(syntheticPopulationOverview, () => ({}));
}

export function timelineEvents(
  events: readonly SyntheticPopulationEventView[]
): SyntheticPopulationEventView[] {
  return events.filter((event) => event.event !== 'UiDriverAction');
}
