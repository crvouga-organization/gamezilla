import { Spinner } from '@pkgs/ui-root-client-ts/spinner';
import { SwapText } from '@pkgs/ui-root-client-ts/text';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { GameStat } from '../game-stat/index';
import { GameTile, type GameTileMotif } from '../game-tile/index';
import styles from './play-search-stage.module.css';

export type GameSearchStatItem = {
  readonly label: JSX.Element;
  readonly value: JSX.Element;
  readonly testId?: string | undefined;
};

function SearchFocalBadge(props: {
  readonly motif: GameTileMotif | undefined;
  readonly active: boolean;
  readonly label: JSX.Element;
  readonly mark?: JSX.Element | undefined;
}): JSX.Element {
  return (
    <div
      class={styles['badge']}
      data-component="GameSearchBoardState"
      data-searching={String(props.active)}
    >
      <div class={styles['tileFrame']} data-active={String(props.active)}>
        <Show when={props.active}>
          <span class={styles['pulse']} aria-hidden="true" />
        </Show>
        <GameTile motif={props.motif} size="xl" />
      </div>
      <div class={`text textLabel ${styles['badgeState']}`}>
        <Show when={props.active} fallback={props.mark}>
          <Spinner size="sm" />
        </Show>
        <span>{props.label}</span>
      </div>
    </div>
  );
}

/**
 * The dimmed board overlay shown over a game's initial board while
 * matchmaking is in progress.
 */
export function GameSearchBoardOverlay(props: {
  readonly motif: GameTileMotif | undefined;
  readonly active: boolean;
  readonly label: JSX.Element;
  readonly mark?: JSX.Element | undefined;
}): JSX.Element {
  return (
    <div class={styles['boardOverlay']} data-game-slot="search-board-overlay">
      <div class={styles['scrim']} aria-hidden="true" />
      <SearchFocalBadge
        motif={props.motif}
        active={props.active}
        label={props.label}
        mark={props.mark}
      />
    </div>
  );
}

/**
 * The fallback loading board surface when no game board preview is mounted.
 */
export function GameSearchFallbackBoard(props: {
  readonly motif: GameTileMotif | undefined;
  readonly active: boolean;
  readonly label: JSX.Element;
  readonly mark?: JSX.Element | undefined;
}): JSX.Element {
  return (
    <div
      class={styles['fallbackBoard']}
      data-game-surface=""
      data-game-slot="search-board"
      data-searching={String(props.active)}
    >
      <SearchFocalBadge
        motif={props.motif}
        active={props.active}
        label={props.label}
        mark={props.mark}
      />
    </div>
  );
}

/**
 * Wraps a game's real initial board so it sits inert behind the searching
 * loading overlay, matching the play screen's exact geometry.
 */
export function GameSearchPreviewBoard(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <div
      class={styles['previewBoard']}
      inert
      aria-hidden="true"
      data-game-slot="search-board-preview"
    >
      {props.children}
    </div>
  );
}

/**
 * Search status block at the head of the sidebar's information region:
 * live state (`Searching…` / `Offline`), elapsed timer, and rating range.
 */
export function GameSearchStatusPanel(props: {
  readonly title: JSX.Element;
  readonly elapsed: JSX.Element;
  readonly detail?: JSX.Element | undefined;
  readonly active: boolean;
  readonly dataSet?: ComponentDataSet | undefined;
}): JSX.Element {
  return (
    <div
      class={styles['statusPanel']}
      data-searching={String(props.active)}
      {...dataAttrs({ component: 'GameSearchStatus', ...props.dataSet })}
    >
      <div class={styles['statusHead']}>
        <h2 class={`text textLabel ${styles['statusTitle']}`}>{props.title}</h2>
        <div
          class={`text textLabel textNumeral ${styles['elapsed']}`}
          role="timer"
          aria-live="off"
        >
          <SwapText>{props.elapsed}</SwapText>
        </div>
      </div>
      <Show when={props.detail}>
        <div class={`text textCaption ${styles['detailLine']}`}>
          <SwapText>{props.detail}</SwapText>
        </div>
      </Show>
    </div>
  );
}

/**
 * Live matchmaking queue stats and search details in the sidebar panel
 * (the same scrollable region where moves live during play).
 */
export function GameSearchDetailsPanel(props: {
  readonly stats?: readonly GameSearchStatItem[] | undefined;
  readonly description: JSX.Element;
  readonly outlook?: JSX.Element | undefined;
  readonly dataSet?: ComponentDataSet | undefined;
}): JSX.Element {
  return (
    <div
      class={styles['detailsPanel']}
      {...dataAttrs({ component: 'GameSearchDetails', ...props.dataSet })}
    >
      <Show when={(props.stats?.length ?? 0) > 0}>
        <div class={styles['statsGrid']} data-testid="multiplayer-search-stats">
          <For each={props.stats}>
            {(stat) => (
              <GameStat
                size="compact"
                label={stat.label}
                value={stat.value}
                dataSet={stat.testId ? { testid: stat.testId } : undefined}
              />
            )}
          </For>
        </div>
      </Show>
      <div class={styles['copyGroup']}>
        <div role="status" aria-live="polite">
          {props.description}
        </div>
        <Show when={props.outlook}>{props.outlook}</Show>
      </div>
    </div>
  );
}
