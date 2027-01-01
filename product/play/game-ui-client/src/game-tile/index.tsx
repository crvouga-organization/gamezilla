import { LayoutGridIcon } from '@platform/ui-client/icons';
import {
  type ComponentDataSet,
  dataAttrs,
} from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { type Accessor, createContext, Show, useContext } from 'solid-js';
import { emblems } from './emblems';
import styles from './game-tile.module.css';

export const GAME_TILE_MOTIFS = [
  'checkered',
  'discs',
  'fleet',
  'cards',
  'walls',
  'letters',
  'crates',
  'paths',
  'court',
  'trails',
] as const;

export type GameTileMotif = (typeof GAME_TILE_MOTIFS)[number];

export type GameTileSize = 'md' | 'lg' | 'xl' | 'hero' | 'cover';

const artByGame = new Map<string, GameTileMotif>([
  ['connect-four', 'discs'],
  ['battleship', 'fleet'],
  ['hearts', 'cards'],
  ['chess', 'checkered'],
  ['pong', 'court'],
  ['word-tiles', 'letters'],
  ['numberlink', 'paths'],
  ['light-cycles', 'trails'],
  ['sokoban', 'crates'],
  ['quoridor', 'walls'],
  ['quoridor-four', 'walls'],
  ['quoridor-hill', 'walls'],
  ['word-tiles-3', 'letters'],
  ['word-tiles-4', 'letters'],
  ['light-cycles-3', 'trails'],
  ['light-cycles-4', 'trails'],
]);
export function gameMotif(gameId: string) {
  return artByGame.get(gameId);
}

export type GameTileProps = {
  motif: GameTileMotif | undefined;
  /** Defaults to `md`. */
  size?: GameTileSize | undefined;
  dataSet?: ComponentDataSet | undefined;
};

/** Every game label uses the same inline emblem. Only its footprint changes. */
export function GameEmblem(props: GameTileProps): JSX.Element {
  return (
    <span
      class={styles['tile']}
      data-motif={props.motif ?? 'game'}
      data-size={props.size ?? 'md'}
      aria-hidden="true"
      {...dataAttrs({ component: 'GameTile', ...props.dataSet })}
    >
      <span class={styles['miniature']}>
        <Show
          when={props.motif && emblems[props.motif]}
          keyed
          fallback={
            <span class={styles['fallback']}>
              <LayoutGridIcon size="lg" color="icon" />
            </span>
          }
        >
          {(Emblem) => <Emblem />}
        </Show>
      </span>
    </span>
  );
}

export { GameEmblem as GameTile };

/** Resolve every mode and player count through its registered game family. */
export function GamePicture(props: {
  readonly game: string;
  readonly size?: GameTileSize | undefined;
}): JSX.Element {
  return <GameEmblem motif={gameMotif(props.game)} size={props.size} />;
}

/**
 * `GameTitleLockup` -- a game's name with its `GameTile` before it, for the
 * title that opens the game's own menu. Lives inside the heading, so the
 * heading still reads as the game's name alone (the tile is decorative).
 */
export function GameTitleLockup(props: {
  /** A `GameTile` (`size="lg"` beside a screen title). */
  tile: JSX.Element;
  children: JSX.Element;
}): JSX.Element {
  return (
    <span
      class={styles['lockup']}
      {...dataAttrs({ component: 'GameTitleLockup' })}
    >
      {props.tile}
      <span class={styles['lockupName']}>{props.children}</span>
    </span>
  );
}

export const CurrentGame = createContext<Accessor<string> | null>(null);
export function useGameMotif() {
  const game = useContext(CurrentGame);
  return () => (game ? gameMotif(game()) : undefined);
}
