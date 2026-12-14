import { deferredModule } from '@pkgs/async-root-client-ts/deferred-component';
import type { GameTileMotif } from '@pkgs/game-ui-client-ts/game-tile';
import { MonogramTile } from '@pkgs/ui-root-client-ts/monogram-tile';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, dynamicComponent, Show } from 'solid-js';
import type { SpaceCardData } from './space-card-types';

const gamePictures = deferredModule(
  () => import('@pkgs/game-ui-client-ts/game-tile')
);

const SPACE_MARK_SIZE = { md: 'md', lg: 'xl', xl: '2xl' } as const;

function useGamePicture(game: () => string | null | undefined) {
  const [pictures, setPictures] = createSignal(gamePictures.peek());
  createEffect(game, (wanted) => {
    if (wanted == null || gamePictures.peek() !== undefined) return;
    void gamePictures.load().then(
      (module) => setPictures(module),
      () => undefined
    );
  });
  return {
    loading: (): boolean => pictures() === undefined,
    motif: (): GameTileMotif | undefined => pictures()?.gameMotif(game() ?? ''),
    Tile: dynamicComponent(() => pictures()?.GameTile),
  };
}

/**
 * What stands for the space in a list: the picture of the game being
 * played in it, or the space's own mark while it is playing none or its
 * picture has not arrived.
 */
export function SpaceCardMark(props: {
  readonly space: SpaceCardData;
  readonly size: 'md' | 'lg' | 'xl';
}): JSX.Element {
  const picture = useGamePicture(() => props.space.gameId);
  return (
    <Show
      when={picture.motif()}
      fallback={
        <MonogramTile
          seed={props.space.spaceId}
          name={props.space.title}
          size={SPACE_MARK_SIZE[props.size]}
        />
      }
    >
      {(known) => <picture.Tile motif={known()} size={props.size} />}
    </Show>
  );
}

/** Identify a room when the name is already present. */
/** The game underway, or the space identity when no game is active. */
export function InvitationSubject(props: { space: SpaceCardData }) {
  return <SpaceCardMark space={props.space} size="xl" />;
}

export function GameReference(props: {
  gameId: string | null | undefined;
}): JSX.Element {
  const picture = useGamePicture(() => props.gameId);
  return (
    <Show
      when={picture.motif()}
      fallback={
        <Show when={props.gameId && picture.loading()}>
          <span
            class="inline-block shrink-0 w-10 h-10 rounded-lg bg-surface-muted"
            aria-hidden="true"
          />
        </Show>
      }
    >
      {(known) => <picture.Tile motif={known()} />}
    </Show>
  );
}
