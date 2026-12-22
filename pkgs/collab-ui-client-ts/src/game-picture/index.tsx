import { deferredModule } from '@pkgs/async-root-client-ts/deferred-component';
import type {
  GameTileMotif,
  GameTileSize,
} from '@pkgs/game-ui-client-ts/game-tile';
import frame from '@pkgs/game-ui-client-ts/game-tile/game-tile.module.css';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, dynamicComponent, Show } from 'solid-js';

const gamePictures = deferredModule(
  () => import('@pkgs/game-ui-client-ts/game-tile')
);

/** Draw every picture whole on its first paint, as a printed page has to. */
export async function loadGamePictures(): Promise<void> {
  await gamePictures.load();
}

/** The boards that stand for games, downloaded once a game wants one. */
export function useGamePicture(game: () => string | null | undefined) {
  const [pictures, setPictures] = createSignal(gamePictures.peek());
  createEffect(game, (wanted) => {
    if (wanted == null) return;
    const ready = gamePictures.peek();
    if (ready !== undefined) {
      setPictures(ready);
      return;
    }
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

/** Show the same picture from another page while this one downloads its own. */
export type PictureMeanwhile = (game: string) => JSX.Element;

/**
 * The board that stands for a game beside its name. Its square is held from
 * the first paint, so the picture arrives without moving anything.
 */
export function GamePicture(props: {
  readonly game: string;
  readonly size?: GameTileSize | undefined;
  readonly meanwhile?: PictureMeanwhile | undefined;
}): JSX.Element {
  const picture = useGamePicture(() => props.game);
  return (
    <Show
      when={picture.motif()}
      fallback={
        props.meanwhile?.(props.game) ?? (
          <span
            class={`${frame['tile']} bg-surface-muted`}
            data-size={props.size ?? 'md'}
            aria-hidden="true"
          />
        )
      }
    >
      {(known) => <picture.Tile motif={known()} size={props.size} />}
    </Show>
  );
}
