import { SpaceCardView } from './listing';
import type { Listing } from './space-card-types';

/**
 * A space preview card inside the browser-tab grid: uniform cell height,
 * live preview viewport, and direct tab close controls.
 */
export function SpaceCardTileView(props: Listing) {
  return (
    <SpaceCardView directory={props.directory} space={props.space} roomy />
  );
}
