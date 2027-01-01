import { createSteadyEffect } from '@platform/clock-client/steady';
import { SdkButton } from '@platform/ui-client/button-parts';
import { createScrollStop } from '@platform/ui-client/scroll-frame';
import { useUiCue } from '@platform/ui-client/theme-context';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createSignal, For, onCleanup, Show } from 'solid-js';
import { type Participant, Side } from '../game-seat-swatch/index';
import { type MoveGrade, MoveGradeMark } from '../move-strip';
import styles from './game-move-list.module.css';
import { createMoveFocus } from './move-focus';
import {
  createFrameCallback,
  createTurnWindow,
  syncMarkedMoveView,
  type Turn,
  updateStripOnScroll,
} from './turn-window';

export type GameMoveListEntry = {
  readonly ply: number;
  readonly label: string;
  readonly participant?: Participant | undefined;
  readonly grade?: MoveGrade | undefined;
  readonly accessibleName: string;
  readonly testId?: string | undefined;
};

export type GameMoveListProps = {
  moves: Pick<readonly GameMoveListEntry[], 'length' | 'at'>;
  /**
   * Moves per numbered turn: the seats in rotation (2 for chess:
   * `1 e4 e5`); 1 numbers every move.
   */
  perTurn: number;
  /** The ply shown on the board; its move is marked. */
  current: number;
  locked?: boolean | undefined;
  onSelect: (ply: number) => void;
  /**
   * `turn`: only the turn holding the shown move, whole and centred (inside
   * a `MoveStrip`), so a phone never shows a cut-off move; `table`: a turn
   * per line, its moves in columns, scrolling down past the latest few.
   */
  layout: 'turn' | 'table';
  'aria-label': string;
  /** Before the first turn, inside the list: how many earlier moves are not listed. */
  leading?: JSX.Element | undefined;
  /**
   * The word that names every move once, when the game's notation alone
   * is a bare number (`Column`): the `table`'s heading over its move
   * columns, and after the `turn` strip's turn label. The moves stay bare
   * (`● 4`) wherever the record shows them, so the word never repeats.
   */
  heading?: string | undefined;
  /**
   * The key a `table` laid out as one line over a phone's board shows in
   * place of `heading` (`Moves`): the line holds whole moves, not columns.
   * Each move then says its word in its own name (`Move 9 · column 7`).
   */
  stripKey?: string | undefined;
  /**
   * `turn` only: the shown turn's number in words (`Move 4`), so a strip
   * under a phone's board never leaves a bare number beside the moves.
   */
  turnLabel?: ((turn: number) => JSX.Element) | undefined;
  /**
   * `turn` only: a turn too long for its line (`Move 4 ● G2 hit ● C4 miss`
   * on a phone) wraps between its moves onto a second line, every move
   * whole, instead of running past the strip's edge. For a `MoveStrip`
   * with `overflow="wrap"`.
   */
  wrap?: boolean | undefined;
  /**
   * The record takes no more moves (the game is over): a wrapping turn
   * keeps no room for moves still to come, so a finished game's last,
   * partial turn is one line, not a line and an empty one.
   */
  ended?: boolean | undefined;
  /**
   * `turn` only, with no moves yet: `label` (`No moves yet.`) shown over an
   * unseen, inert first turn of `sample` moves, so a wrapping strip already
   * has the height its first turn will take and nothing under it moves when
   * the first move lands.
   */
  emptyTurn?:
    | {
        readonly sample: readonly GameMoveListEntry[];
        readonly label: JSX.Element;
      }
    | undefined;
  dataSet?: ComponentDataSet | undefined;
};

function MoveButton(props: {
  readonly locked?: boolean | undefined;
  readonly move: GameMoveListEntry;
  readonly focus?: ReturnType<typeof createMoveFocus>;
  readonly perTurn: number;
  readonly current: boolean;
  readonly onSelect: (ply: number) => void;
}): JSX.Element {
  const cue = useUiCue();
  const column = (): number =>
    ((props.move.ply - 1) % Math.max(1, props.perTurn)) + 2;
  return (
    <span class={styles['move']} style={{ '--move-column': String(column()) }}>
      <Show when={props.move.participant}>
        {(look) => <Side player={look()} />}
      </Show>
      <SdkButton
        type="button"
        disabled={props.locked === true}
        tabindex={props.focus?.tabStop() === props.move.ply ? 0 : -1}
        onFocus={(event) =>
          props.focus?.enter(event.currentTarget, props.move.ply)
        }
        onKeyDown={(event) => props.focus?.move(event, props.move.ply)}
        class={`${styles['moveButton']} text textLabel`}
        data-current={String(props.current)}
        aria-current={props.current ? 'step' : undefined}
        aria-label={props.move.accessibleName}
        title={props.move.accessibleName}
        data-testid={props.move.testId}
        onClick={() => {
          cue('pick');
          props.onSelect(props.move.ply);
        }}
      >
        <span class={styles['moveLabel']}>{props.move.label}</span>
        <Show when={props.move.grade}>
          {(grade) => <MoveGradeMark grade={grade()} size="sm" />}
        </Show>
      </SdkButton>
    </span>
  );
}

/**
 * `GameMoveList` -- a game's record as numbered turns: each turn's number,
 * then every move in it behind the swatch of the seat that made it
 * (`1 ● e4 ◆ e5`), the move on the board marked (also `aria-current`). A
 * move is a button that shows its position. Tab enters on the shown move.
 * Arrows, Home and End browse without choosing. Enter or Space chooses.
 * `turn` shows only the turn holding the shown move, whole and centred,
 * for a `MoveStrip` under a phone's board. `table` gives every turn its
 * own line with the moves in columns, for the record beside a wide board
 * (one line that scrolls sideways over a phone's fixed board), and scrolls
 * the marked move into view, the latest while the game is live.
 *
 * @example
 * ```tsx
 * <GameMoveList
 *   layout="table"
 *   aria-label="Moves played"
 *   perTurn={2}
 *   current={3}
 *   moves={[{ ply: 1, label: 'e4', participant: {gameId:'chess',side:'white'}, accessibleName: 'Move 1, White: e4' }]}
 *   onSelect={seek}
 * />
 * ```
 */
export function GameMoveList(props: GameMoveListProps): JSX.Element {
  const empty = () =>
    props.layout === 'turn' && props.moves.length === 0
      ? props.emptyTurn
      : undefined;
  return (
    <Show when={empty()} fallback={<TurnList {...props} />}>
      {(turn) => (
        <div
          class={styles['empty']}
          {...dataAttrs({ component: 'GameMoveList', ...props.dataSet })}
        >
          <span class={styles['emptyLabel']}>{turn().label}</span>
          <span
            class={styles['emptyReserve']}
            aria-hidden="true"
            inert
            data-testid="game-move-list-empty-reserve"
          >
            <TurnList
              {...props}
              locked
              moves={turn().sample.map((move) => ({
                ...move,
                testId: undefined,
              }))}
              current={turn().sample.at(-1)?.ply ?? 0}
              onSelect={() => undefined}
              dataSet={undefined}
            />
          </span>
        </div>
      )}
    </Show>
  );
}

function TableHeading(props: GameMoveListProps): JSX.Element {
  return (
    <Show when={props.layout === 'table' && props.heading}>
      {(heading) => (
        <span
          class={`${styles['heading']} text textCaption`}
          aria-hidden="true"
        >
          <Show when={props.stripKey} fallback={heading()}>
            {(key) => (
              <>
                <span>{heading()}</span>
                <span class={styles['stripWord']}>{key()}</span>
              </>
            )}
          </Show>
        </span>
      )}
    </Show>
  );
}

function TurnItem(
  props: GameMoveListProps & {
    turn: Turn;
    last: number;
    focus: ReturnType<typeof createMoveFocus>;
  }
): JSX.Element {
  return (
    <li
      class={styles['turn']}
      aria-posinset={props.turn.number}
      aria-setsize={props.last}
      data-current-turn={
        props.turn.moves.some((m) => m.ply === props.current)
          ? 'true'
          : undefined
      }
    >
      <span class={`${styles['number']} text textCaption`} aria-hidden="true">
        <Show
          when={props.layout === 'turn' && props.turnLabel}
          fallback={props.turn.number}
        >
          {(label) => <>{label()(props.turn.number)}</>}
        </Show>
      </span>
      <Show when={props.layout === 'turn' && props.heading}>
        {(heading) => (
          <span
            class={`${styles['heading']} text textCaption`}
            aria-hidden="true"
          >
            {heading()}
          </span>
        )}
      </Show>
      <For keyed={false} each={props.turn.moves}>
        {(move) => (
          <MoveButton
            locked={props.locked}
            move={move()}
            focus={props.focus}
            perTurn={props.perTurn}
            current={props.current === move().ply}
            onSelect={(ply) => props.onSelect(ply)}
          />
        )}
      </For>
      <Show
        when={
          props.layout === 'turn' && props.wrap === true && props.ended !== true
        }
      >
        <TurnReserve moves={props.turn.moves} perTurn={props.perTurn} />
      </Show>
    </li>
  );
}

function turnKey(turn: Turn, layout: GameMoveListProps['layout']): number {
  return layout === 'table' ? turn.number : 0;
}

function watchMoveList(props: GameMoveListProps) {
  const record = createTurnWindow(props);
  const focus = createMoveFocus(props, record);
  let root: HTMLDivElement | undefined;
  const readRoot = () => root;
  const [direction, setDirection] = createSignal<'horizontal' | 'vertical'>();
  const sync = createFrameCallback(readRoot, (node) => {
    setDirection(syncMarkedMoveView(node, props.current === 0));
  });
  const scroll = createFrameCallback(readRoot, (node) => {
    const rows = node.querySelector('ol');
    if (rows) record.scrolled(node, rows);
    updateStripOnScroll(node);
  });
  onCleanup(() => {
    sync.cancel();
    scroll.cancel();
  });
  createSteadyEffect(
    () => ({
      layout: props.layout,
      current: props.current,
      turns: record.turns(),
      tabStop: focus.tabStop(),
    }),
    (view, previous) => {
      if (record.restore()) return;
      if (root) focus.restore(root);
      if (view.layout !== 'table') return;
      const recordChanged =
        !previous ||
        view.current !== previous.current ||
        view.turns !== previous.turns;
      if (
        recordChanged ||
        !root?.querySelector('li button:focus:not(:focus-visible)')
      )
        sync.schedule();
    }
  );
  const turnsStop = createScrollStop(
    undefined,
    () => props.locked === true && props.layout === 'table'
  );
  const stop = createScrollStop(() => {
    if (props.layout === 'table') sync.schedule();
  });
  const bind = (element: HTMLDivElement) => {
    root = element;
    stop.ref(element);
  };
  return { record, focus, scroll, bind, turnsStop, stop, direction };
}

function TurnList(props: GameMoveListProps): JSX.Element {
  const { record, focus, scroll, bind, turnsStop, stop, direction } =
    watchMoveList(props);
  const columns = (): number => Math.max(1, props.perTurn);
  const toolbar = () => focus.tabStop() !== undefined;
  const scrollStop = () => (props.locked ? stop.tabIndex() : -1);
  return (
    <div
      ref={bind}
      tabindex={scrollStop()}
      role={toolbar() ? 'toolbar' : scrollStop() === 0 ? 'region' : undefined}
      aria-orientation={
        toolbar() && props.layout === 'table' ? direction() : undefined
      }
      aria-label={
        toolbar() || scrollStop() === 0 ? props['aria-label'] : undefined
      }
      class={styles['list']}
      onScroll={() => {
        if (props.layout === 'table') scroll.schedule();
      }}
      data-layout={props.layout}
      data-many-seats={String(columns() > 2)}
      data-one-a-row={String(columns() === 1)}
      data-wrap={String(props.layout === 'turn' && props.wrap === true)}
      style={{ '--move-columns': String(columns()) }}
      {...dataAttrs({ component: 'GameMoveList', ...props.dataSet })}
    >
      {props.leading}
      <TableHeading {...props} />
      <ol
        ref={turnsStop.ref}
        onFocusOut={focus.leave}
        onScroll={scroll.schedule}
        tabindex={props.locked ? turnsStop.tabIndex() : -1}
        class={styles['turns']}
        aria-label={props['aria-label']}
      >
        <For
          keyed={(turn) => turnKey(turn, props.layout)}
          each={record.turns()}
        >
          {(turn) => (
            <TurnItem
              {...props}
              turn={turn()}
              last={record.last()}
              focus={focus}
            />
          )}
        </For>
      </ol>
    </div>
  );
}

function TurnReserve(props: {
  moves: readonly GameMoveListEntry[];
  perTurn: number;
}): JSX.Element {
  const last = (): GameMoveListEntry | undefined => props.moves.at(-1);
  const missing = (): number[] =>
    Array.from(
      { length: Math.max(0, props.perTurn - props.moves.length) },
      (_, n) => n
    );
  return (
    <Show when={last()}>
      {(move) => (
        <For each={missing()}>
          {() => (
            <span
              class={styles['reserve']}
              aria-hidden="true"
              inert
              data-testid="game-move-list-reserve"
            >
              <MoveButton
                move={{ ...move(), testId: undefined }}
                perTurn={props.perTurn}
                current={false}
                onSelect={() => undefined}
              />
            </span>
          )}
        </For>
      )}
    </Show>
  );
}
