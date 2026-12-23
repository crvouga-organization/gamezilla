import { syntheticPopulationOverview } from '@product/synthetic-population-shared/population-queries';
import type { SyntheticPopulationEventView } from '@product/synthetic-population-shared/population-views';
import { usePopulationRead } from './use-population-read';

export function useSyntheticPopulationOverview() {
  return usePopulationRead(syntheticPopulationOverview, () => ({}));
}

export function timelineEvents(
  events: readonly SyntheticPopulationEventView[]
): SyntheticPopulationEventView[] {
  return events.filter((event) => event.event !== 'UiDriverAction');
}
