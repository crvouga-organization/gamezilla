import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import { Collection } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Related } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { SpaceCardView } from './listing';
import type { Directory } from './space-card-types';
import { SpaceCardTileView } from './tile';

export {
  InvitationHost,
  spaceCardOthers,
} from './listing';
export { useSpaceCardsComplete } from './space-card-details';
export type { SpaceCardData, SpaceCardQuickActions } from './space-card-types';

export { GameReference, InvitationSubject } from './subject';

function listings(
  directory: Directory,
  Entry: typeof SpaceCardView
): JSX.Element {
  return (
    <For each={directory.spaces} keyed={(space) => space.spaceId}>
      {(space) => <Entry space={space()} directory={directory} />}
    </For>
  );
}
/** Browse available spaces and manage membership using the permitted actions. */
export function SpaceDirectory(props: Directory): JSX.Element {
  const mode = useLayoutMode();
  return (
    <Show
      when={mode() === 'wide'}
      fallback={
        <Collection scope="topic">{listings(props, SpaceCardView)}</Collection>
      }
    >
      <Related relationship="spaces">
        {listings(props, SpaceCardTileView)}
      </Related>
    </Show>
  );
}
