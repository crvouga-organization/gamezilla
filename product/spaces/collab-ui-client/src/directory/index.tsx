import { Related } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import type { Directory } from './space-card-types';
import { SpaceCardTileView } from './tile';

export {
  type SpaceTabItem,
  SpaceTabStrip,
  type SpaceTabStripProps,
} from '../tab-strip';
export {
  InvitationHost,
  spaceCardOthers,
} from './listing';
export type {
  SpaceCardControlState,
  SpaceCardData,
  SpaceCardModeKind,
  SpaceCardQuickActions,
  SpaceCardStatusKind,
} from './space-card-types';

export { GameReference, InvitationSubject } from './subject';

/**
 * Browse spaces in an ephemeral browser-tab grid across every viewport:
 * each card previews who is inside, what mode and game are active, and
 * upgrades to live realtime updates on hover or subscribe.
 */
export function SpaceDirectory(props: Directory): JSX.Element {
  return (
    <Related relationship="spaces">
      <For each={props.spaces} keyed={(space) => space.spaceId}>
        {(space) => <SpaceCardTileView space={space()} directory={props} />}
      </For>
    </Related>
  );
}
