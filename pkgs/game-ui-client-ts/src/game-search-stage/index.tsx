import styles from '@pkgs/game-ui-client-ts/game-search-stage/game-search-stage.module.css';
import { Avatar } from '@pkgs/ui-root-client-ts/avatar';
import { createScreenSlot } from '@pkgs/ui-root-client-ts/screen-slot';
import { Spinner } from '@pkgs/ui-root-client-ts/spinner';
import { SwapText } from '@pkgs/ui-root-client-ts/text';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { GameStat } from '../game-stat/index';
import { GameTile, type GameTileMotif } from '../game-tile';

export type GameSearchStageProps = {
  motif: GameTileMotif | undefined;
  /** What the search is doing, in a word or two (`Searching…`). */
  title: JSX.Element;
  /** What is being looked for. Announced politely as it changes. */
  description: JSX.Element;
  /** The elapsed time, already worded by the caller ("12 seconds"). */
  elapsed: JSX.Element;
  /** Quiet progress detail under the elapsed time (e.g. expanding rating range). */
  detail?: JSX.Element | undefined;
  /**
   * In place of the spinner while the search cannot run (no connection):
   * a still mark, so nothing seems to be looking.
   */
  mark?: JSX.Element | undefined;
  /**
   * Under the stage: who is searching and the clock they chose, as a seat
   * strip (a `GamePlayerBar`), where the game's own seat will be.
   */
  seat?: JSX.Element | undefined;
  dataSet?: ComponentDataSet | undefined;
};

const OPPONENT_FACE = 'lg';

function SearchBoard(props: {
  readonly motif: GameSearchStageProps['motif'];
  readonly active: boolean;
}): JSX.Element {
  return (
    <div class={styles['board']} data-game-slot="search-board">
      <div class={styles['tileFrame']} data-active={String(props.active)}>
        <Show when={props.active}>
          <span class={styles['pulse']} aria-hidden="true" />
        </Show>
        <GameTile motif={props.motif} size="xl" />
      </div>
      <Show when={props.active}>
        <Spinner size="md" />
      </Show>
    </div>
  );
}

/**
 * The game to come, laid out as it will be played: the opponent's place over
 * the board, still empty, with what is being looked for and for how long;
 * the game itself where the board will be; the player's own seat under it.
 * Stop stays in the screen dock.
 *
 * @example
 * ```tsx
 * <GameSearchStage
 *   motif="discs"
 *   title="Searching…"
 *   description="Looking for a 5+3 Connect Four opponent."
 *   elapsed="12 seconds"
 *   seat={<GamePlayerBar name="River" />}
 * />
 * ```
 */
export function GameSearchStage(props: GameSearchStageProps): JSX.Element {
  const seat = createScreenSlot(() => props.seat);
  const active = () => props.mark === undefined;
  return (
    <section
      class={styles['stage']}
      data-searching={String(active())}
      {...dataAttrs({ component: 'GameSearchStage', ...props.dataSet })}
    >
      <div class={styles['opponent']}>
        <span class={styles['opponentFace']} aria-hidden="true">
          <Show
            when={props.mark}
            fallback={<Avatar kind="emptySeat" size={OPPONENT_FACE} />}
          >
            {props.mark}
          </Show>
        </span>
        <div class={styles['words']}>
          <div class={styles['headline']}>
            <h2 class={`text textLabel ${styles['title']}`}>{props.title}</h2>
            <div
              class={`text textLabel textNumeral ${styles['elapsed']}`}
              role="timer"
              aria-live="off"
            >
              <SwapText>{props.elapsed}</SwapText>
            </div>
          </div>
          <div
            class={`text textCaption ${styles['line']}`}
            role="status"
            aria-live="polite"
          >
            {props.description}
          </div>
          <div class={`text textCaption ${styles['line']}`}>
            <SwapText>{props.detail}</SwapText>
          </div>
        </div>
      </div>
      <SearchBoard motif={props.motif} active={active()} />
      <Show when={seat.present()}>
        <div class={styles['seat']} data-game-slot="search-seat">
          {seat.content()}
        </div>
      </Show>
    </section>
  );
}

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

/** Dimmed board overlay shown over a game's initial board while matchmaking runs. */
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

/** Fallback loading board surface when no game board preview is mounted. */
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
 * Wraps the board of a search: a game's initial board, inert behind the
 * searching overlay, or a live one to practice on in the same place.
 */
export function GameSearchPreviewBoard(props: {
  readonly live?: boolean | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <div
      class={styles['previewBoard']}
      inert={props.live !== true}
      aria-hidden={props.live === true ? undefined : 'true'}
      data-live={String(props.live === true)}
      data-game-slot="search-board-preview"
    >
      {props.children}
    </div>
  );
}

/** Search status block at the head of the sidebar's information region. */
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
          class={`text textLabel textNumeral ${styles['statusElapsed']}`}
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

/** What the search is doing and why, in words, over its live numbers: a short screen cuts the numbers. */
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
      <div class={styles['copyGroup']}>
        <Show when={props.outlook}>
          <div class={`text textCaption ${styles['outlook']}`}>
            {props.outlook}
          </div>
        </Show>
        <div role="status" aria-live="polite">
          {props.description}
        </div>
      </div>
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
    </div>
  );
}
