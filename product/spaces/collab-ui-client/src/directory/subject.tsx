import { MonogramTile } from '@platform/ui-client/monogram-tile';
import { Portrait } from '@platform/ui-semantic-client/semantic-identity';
import { GameEmblem, gameMotif } from '@product/game-ui-client/game-tile';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { Listing, SpaceCardData } from './space-card-types';

/**
 * What stands for the space on its card: the picture of the game being
 * played in it, or its host's avatar while there is no known game.
 */
export function SpaceCardMark(props: Listing): JSX.Element {
  const motif = () => gameMotif(props.space.gameId ?? '');
  return (
    <Show
      when={motif()}
      fallback={
        <Show
          when={props.space.host}
          keyed
          fallback={<Portrait subject="unassigned" purpose="owner" />}
        >
          {(host) => props.directory.member(host, 'owner')}
        </Show>
      }
    >
      {(known) => <GameEmblem motif={known()} size="md" />}
    </Show>
  );
}

/**
 * The game underway, or the space identity when no game is active. The
 * invitation already shows its host's avatar beside their name.
 */
export function InvitationSubject(props: { space: SpaceCardData }) {
  const motif = () => gameMotif(props.space.gameId ?? '');
  return (
    <Show
      when={motif()}
      fallback={
        <MonogramTile
          seed={props.space.spaceId}
          name={props.space.title}
          size="2xl"
        />
      }
    >
      {(known) => <GameEmblem motif={known()} size="xl" />}
    </Show>
  );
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
