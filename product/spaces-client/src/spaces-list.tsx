import { Handles } from '@product/test-ids-shared/handles';
import {
  type SpaceCardData,
  type SpaceCardQuickActions,
  SpaceDirectory,
} from '@platform/collab-ui-client/space-directory';
import type { JSX } from '@solidjs/web';
import { SpacePersonAvatar } from './space-person-view';

export function SpacesList(props: {
  readonly spaces: readonly SpaceCardData[];
  readonly onOpenSpace: (spaceId: string) => void;
  readonly cardActions?: SpaceCardQuickActions | undefined;
}): JSX.Element {
  return (
    <SpaceDirectory
      spaces={props.spaces}
      onOpenSpace={props.onOpenSpace}
      cardActions={props.cardActions}
      access={(space) =>
        space.active || space.hostedByViewer ? 'open' : 'join'
      }
      identify={(space) =>
        space.hostUsername !== null
          ? Handles.spaceCard(space.hostUsername)
          : undefined
      }
      recordId={Handles.spaceLobbyCard}
      member={(person, purpose) => (
        <SpacePersonAvatar person={person} purpose={purpose} />
      )}
    />
  );
}
