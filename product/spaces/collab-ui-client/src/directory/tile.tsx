import { Section } from '@platform/ui-semantic-client/semantic-section';
import { SpaceCardView } from './listing';
import type { Listing } from './space-card-types';

/**
 * A space as a desktop card in the lobby's grid: the phone row's anatomy on
 * its own panel, with room to name who is in it. Cards in a row share one
 * height, so a long name in one never shifts its neighbour.
 */
export function SpaceCardTileView(props: Listing) {
  return (
    <Section purpose="resource">
      <SpaceCardView directory={props.directory} space={props.space} roomy />
    </Section>
  );
}
