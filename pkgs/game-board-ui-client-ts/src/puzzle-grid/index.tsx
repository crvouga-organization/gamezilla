import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { CheckIcon } from '@pkgs/ui-root-client-ts/icons';
import { useUiCue } from '@pkgs/ui-root-client-ts/theme-context';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';
import { For, Show } from 'solid-js';
import styles from './puzzle-grid.module.css';
import { StarRow } from './stars';

export type PuzzleGridTileState = 'solved' | 'current' | 'started' | 'open';

export type PuzzleGridTile = {
  readonly key: string;
  readonly stars?: 1 | 2 | 3 | undefined;
  readonly number: number;
  readonly label: string;
  readonly state: PuzzleGridTileState;
  readonly capstone?: boolean | undefined;
  readonly onPress: () => void;
  readonly dataSet?: ComponentDataSet | undefined;
};

export type PuzzleGridProps = {
  /** Names the grid for assistive technology (`Puzzles in Warehouse basics`). */
  readonly label: string;
  /** In sequence order; the grid keeps it left to right, then down. */
  readonly tiles: readonly PuzzleGridTile[];
  readonly dataSet?: ComponentDataSet | undefined;
};

function useTileTag() {
  const { t } = useLingui();
  return (tile: PuzzleGridTile): string | undefined => {
    if (tile.state === 'current') return t`Next`;
    if (tile.state === 'started') return t`Started`;
    if (tile.state === 'open' && tile.capstone === true) return t`Final`;
    return undefined;
  };
}

function TileFace(props: {
  readonly tile: PuzzleGridTile;
  readonly tag: string | undefined;
}): JSX.Element {
  return (
    <>
      <Show when={props.tile.state === 'solved' && !props.tile.stars}>
        <span class={styles['check']} aria-hidden="true">
          <CheckIcon size="xs" tone="inherit" bold />
        </span>
      </Show>
      <span class={styles['number']} aria-hidden="true">
        {props.tile.number}
      </span>
      <Show when={props.tile.stars}>
        {(stars) => (
          <span class={styles['award']}>
            <StarRow count={stars()} />
          </span>
        )}
      </Show>
      <Show when={props.tag}>
        {(word) => (
          <span class={styles['tag']} data-label={word()} aria-hidden="true" />
        )}
      </Show>
    </>
  );
}

/**
 * `PuzzleGrid` -- the puzzles of an ordered pack as numbered tiles, many to
 * a row, so a long pack reads at a glance instead of down one tall list. A
 * solved puzzle shows its stars or a completion check, the next one to play is
 * filled, a started one is outlined and says so, and the pack's final puzzle
 * says it is the final one, in words as well as colour. Each tile is one
 * button named by its `label` (plus "final puzzle" on the capstone); tiles
 * wrap to the width they have.
 */
export function PuzzleGrid(props: PuzzleGridProps): JSX.Element {
  const { t } = useLingui();
  const cue = useUiCue();
  const tag = useTileTag();
  return (
    <ul
      class={styles['grid']}
      aria-label={props.label}
      {...dataAttrs({ component: 'PuzzleGrid', ...props.dataSet })}
    >
      <For keyed={false} each={props.tiles}>
        {(tile) => (
          <li class={styles['item']}>
            <SdkButton
              type="button"
              class={`clickable clickableTint ${styles['tile']}`}
              aria-label={
                tile().capstone === true
                  ? t`${tile().label}, final puzzle`
                  : tile().label
              }
              aria-current={tile().state === 'current' ? 'true' : undefined}
              onClick={() => {
                cue('forward');
                tile().onPress();
              }}
              {...dataAttrs({
                component: 'PuzzleGridTile',
                state: tile().state,
                ...(tile().capstone === true ? { capstone: 'true' } : {}),
                ...tile().dataSet,
              })}
            >
              <TileFace tile={tile()} tag={tag(tile())} />
            </SdkButton>
          </li>
        )}
      </For>
    </ul>
  );
}
