import { deferredModule } from '@platform/async-client/deferred-component';
import { createArrival } from '@platform/async-client/live-read';
import type {
  GameTileMotif,
  GameTileSize,
} from '@product/game-ui-client/game-tile';
import frame from '@product/game-ui-client/game-tile/game-tile.module.css';
import type { JSX } from '@solidjs/web';
import { dynamicComponent, Show } from 'solid-js';

const gamePictures = deferredModule(
  () => import('@product/game-ui-client/game-tile')
);

export async function loadGamePictures(): Promise<void> {
  await gamePictures.load();
}

export function useGamePicture(game: () => string | null | undefined) {
  const pictures = createArrival(gamePictures, {
    wanted: () => game() != null,
  });
  return {
    loading: (): boolean => pictures() === undefined,
    motif: (): GameTileMotif | undefined => pictures()?.gameMotif(game() ?? ''),
    Tile: dynamicComponent(() => pictures()?.GameEmblem),
  };
}

/**
 * The board that stands for a game beside its name. Its square is held from
 * the first paint, so the picture arrives without moving anything.
 */
export function GamePicture(props: {
  readonly game: string;
  readonly size?: GameTileSize | undefined;
}): JSX.Element {
  const picture = useGamePicture(() => props.game);
  return (
    <Show
      when={!picture.loading()}
      fallback={
        <span
          class={`${frame['tile']} bg-surface-muted`}
          data-size={props.size ?? 'md'}
          aria-hidden="true"
        />
      }
    >
      <picture.Tile motif={picture.motif()} size={props.size} />
    </Show>
  );
}
