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

export async function loadGamePictures(): Promise<void> {
  await gamePictures.load();
}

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
      when={!picture.loading()}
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
      <picture.Tile motif={picture.motif()} size={props.size} />
    </Show>
  );
}
