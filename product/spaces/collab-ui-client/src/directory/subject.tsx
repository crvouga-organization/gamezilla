import { MonogramTile } from '@platform/ui-client/monogram-tile';
import { GameEmblem, gameMotif } from '@product/game-ui-client/game-tile';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { SpaceCardData } from './space-card-types';

const SPACE_MARK_SIZE = { md: 'md', lg: 'xl', xl: '2xl' } as const;

/**
 * What stands for the space in a list: the picture of the game being
 * played in it, or the space's own mark while there is no known game.
 */
export function SpaceCardMark(props: {
  readonly space: SpaceCardData;
  readonly size: 'md' | 'lg' | 'xl';
}): JSX.Element {
  const motif = () => gameMotif(props.space.gameId ?? '');
  return (
    <Show
      when={motif()}
      fallback={
        <MonogramTile
          seed={props.space.spaceId}
          name={props.space.title}
          size={SPACE_MARK_SIZE[props.size]}
        />
      }
    >
      {(known) => <GameEmblem motif={known()} size={props.size} />}
    </Show>
  );
}

/** The game underway, or the space identity when no game is active. */
export function InvitationSubject(props: { space: SpaceCardData }) {
  return <SpaceCardMark space={props.space} size="xl" />;
}

export function GameReference(props: {
  gameId: string | null | undefined;
}): JSX.Element {
  return (
    <Show when={gameMotif(props.gameId ?? '')}>
      {(known) => <GameEmblem motif={known()} />}
    </Show>
  );
}
