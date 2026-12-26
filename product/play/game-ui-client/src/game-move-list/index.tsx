import {
  cancelFrameBatch,
  scheduleFrameBatch,
} from '@platform/ui-client/observe-element-resize';
import { createScrollStop } from '@platform/ui-client/scroll-frame';
import { useUiCue } from '@platform/ui-client/theme-context';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';
import { createEffect, For, onCleanup, Show } from 'solid-js';
import { type Participant, Side } from '../game-seat-swatch/index';
import { type MoveGrade, MoveGradeMark } from '../move-strip';
import styles from './game-move-list.module.css';
import { createTurnWindow, type Turn } from './turn-window';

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
  readonly layout: GameMoveListProps['layout'];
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

type MoveStripMetrics = {
  readonly flexDirection: string;
  readonly reversed: boolean;
  readonly key: HTMLElement | null;
  readonly keyRight: number;
  readonly keyEdge: number;
};

function measureStrip(root: HTMLElement): MoveStripMetrics {
  const rootStyle = getComputedStyle(root);
  const flexDirection = rootStyle.flexDirection;
  const reversed = flexDirection === 'row-reverse';
  const heading = root.querySelector<HTMLElement>(
    `:scope > .${styles['heading']}`
  );
  if (
    heading === null ||
    !flexDirection.startsWith('row') ||
    getComputedStyle(heading).position !== 'sticky'
  ) {
    return {
      flexDirection,
      reversed,
      key: null,
      keyRight: 0,
      keyEdge: 0,
    };
  }
  const keyRight = heading.getBoundingClientRect().right;
  const fade = Number.parseFloat(getComputedStyle(heading, '::after').width);
  return {
    flexDirection,
    reversed,
    key: heading,
    keyRight,
    keyEdge: keyRight + (Number.isNaN(fade) ? 0 : fade),
  };
}

function setDataFlag(element: HTMLElement, key: string, value: boolean): void {
  const next = String(value);
  if (element.dataset[key] !== next) element.dataset[key] = next;
}

function clearCustomProperty(element: HTMLElement, name: string): void {
  if (element.style.getPropertyValue(name) !== '') {
    element.style.removeProperty(name);
  }
}

function wholeTopRow(rows: HTMLElement): void {
  const top = rows.getBoundingClientRect().top;
  const boxes = [...rows.querySelectorAll<HTMLElement>(':scope > li')].map(
    (row) => row.getBoundingClientRect()
  );
  if (!boxes.some((box) => box.top < top - 0.5 && box.bottom > top)) return;
  const next = boxes.find((box) => box.top >= top - 0.5);
  if (next === undefined) return;
  const past = Math.ceil(next.top - top);
  const room = rows.scrollHeight - rows.clientHeight - rows.scrollTop;
  if (room < past) rows.style.setProperty('--rows-end', `${past - room}px`);
  rows.scrollTop += past;
}

function scrollAxisIntoView(
  scrollDelta: (delta: number) => void,
  bounds: {
    readonly itemStart: number;
    readonly itemEnd: number;
    readonly frameStart: number;
    readonly frameEnd: number;
  }
): void {
  if (bounds.itemEnd > bounds.frameEnd) {
    scrollDelta(Math.ceil(bounds.itemEnd - bounds.frameEnd));
  } else if (bounds.itemStart < bounds.frameStart) {
    scrollDelta(-Math.ceil(bounds.frameStart - bounds.itemStart));
  }
}

function scrollMarkedIntoView(
  root: HTMLElement,
  rows: HTMLElement | null,
  strip: MoveStripMetrics,
  opening: boolean
): void {
  const marked = root.querySelector<HTMLElement>(
    opening ? 'li button' : '[aria-current="step"]'
  );
  if (marked === null) return;
  const box = root.getBoundingClientRect();
  const move = (marked.closest('li') ?? marked).getBoundingClientRect();
  const column =
    rows !== null && /(auto|scroll)/.test(getComputedStyle(rows).overflowY)
      ? rows
      : root;
  const frame = column === root ? box : column.getBoundingClientRect();
  scrollAxisIntoView(
    (delta) => {
      column.scrollTop += delta;
    },
    {
      itemStart: move.top,
      itemEnd: move.bottom,
      frameStart: frame.top,
      frameEnd: frame.bottom,
    }
  );
  if (column !== root) wholeTopRow(column);
  const leftEdge = strip.key === null ? box.left : strip.keyEdge;
  scrollAxisIntoView(
    (delta) => {
      root.scrollLeft += delta;
    },
    {
      itemStart: move.left,
      itemEnd: move.right,
      frameStart: leftEdge,
      frameEnd: box.right,
    }
  );
}

function stripScrollNeeded(
  boxes: readonly DOMRect[],
  strip: MoveStripMetrics
): number {
  const at = boxes.findIndex(
    (box) => box.left < strip.keyEdge - 1 && box.right > strip.keyRight
  );
  const cut = at >= 0 ? boxes[at] : undefined;
  if (cut === undefined) return 0;
  const next = boxes[at + 1];
  const distance =
    next === undefined ? cut.right - strip.keyRight : next.left - strip.keyEdge;
  return Math.max(0, Math.ceil(distance));
}

function alignAndMarkStrip(root: HTMLElement, strip: MoveStripMetrics): void {
  if (strip.key === null) return;
  const turns = [...root.querySelectorAll<HTMLElement>('li')];
  if (turns.length === 0) return;
  let boxes = turns.map((turn) => turn.getBoundingClientRect());
  const needed = stripScrollNeeded(boxes, strip);
  if (needed > 0) {
    const room = strip.reversed
      ? -root.scrollLeft
      : root.scrollWidth - root.clientWidth - root.scrollLeft;
    if (room < needed)
      root.style.setProperty('--strip-end', `${needed - room}px`);
    root.scrollLeft += needed;
    boxes = turns.map((turn) => turn.getBoundingClientRect());
  }
  turns.forEach((turn, index) => {
    const box = boxes[index];
    if (box !== undefined)
      setDataFlag(turn, 'underKey', box.left < strip.keyRight);
  });
}

function markMoreAfter(root: HTMLElement, reversed: boolean): void {
  const after = reversed
    ? -root.scrollLeft
    : root.scrollWidth - root.clientWidth - root.scrollLeft;
  const before = reversed
    ? root.scrollWidth - root.clientWidth + root.scrollLeft
    : root.scrollLeft;
  setDataFlag(root, 'moreAfter', after > 1);
  setDataFlag(root, 'moreBefore', before > 1);
}

function updateStripOnScroll(root: HTMLElement): void {
  const strip = measureStrip(root);
  if (strip.key !== null) {
    const turns = [...root.querySelectorAll<HTMLElement>('li')];
    const cut = turns.map(
      (turn) => turn.getBoundingClientRect().left < strip.keyRight
    );
    turns.forEach((turn, index) => {
      setDataFlag(turn, 'underKey', cut[index] === true);
    });
  }
  markMoreAfter(root, strip.reversed);
}

function syncMarkedMoveView(root: HTMLElement, opening: boolean): void {
  clearCustomProperty(root, '--strip-end');
  const rows = root.querySelector<HTMLElement>(`:scope > .${styles['turns']}`);
  if (rows !== null) clearCustomProperty(rows, '--rows-end');
  if (rows === null || rows.childElementCount === 0) {
    setDataFlag(root, 'moreAfter', false);
    setDataFlag(root, 'moreBefore', false);
    return;
  }
  const strip = measureStrip(root);
  scrollMarkedIntoView(root, rows, strip, opening);
  alignAndMarkStrip(root, strip);
  markMoreAfter(root, strip.reversed);
}

/**
 * `GameMoveList` -- a game's record as numbered turns: each turn's number,
 * then every move in it behind the swatch of the seat that made it
 * (`1 ● e4 ◆ e5`), the move on the board marked (also `aria-current`). A
 * move is a button that shows its position. `turn` shows only the turn
 * holding the shown move, whole and centred, for a `MoveStrip` under a
 * phone's board (stepping moves it along); `table` gives every turn its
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
  props: GameMoveListProps & { turn: Turn; last: number }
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
            layout={props.layout}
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
        <TurnReserve
          moves={props.turn.moves}
          perTurn={props.perTurn}
          layout={props.layout}
        />
      </Show>
    </li>
  );
}

function turnKey(turn: Turn, layout: GameMoveListProps['layout']): number {
  return layout === 'table' ? turn.number : 0;
}

function createFrameCallback(
  readRoot: () => HTMLDivElement | undefined,
  run: (node: HTMLDivElement) => void
): { readonly schedule: () => void; readonly cancel: () => void } {
  let scheduled = false;
  const flush = (): void => {
    scheduled = false;
    const node = readRoot();
    if (node?.isConnected) run(node);
  };
  const cancel = (): void => {
    if (!scheduled) return;
    scheduled = false;
    const view = readRoot()?.ownerDocument.defaultView;
    if (view !== null && view !== undefined) cancelFrameBatch(view, flush);
  };
  const schedule = (): void => {
    const node = readRoot();
    if (node === undefined) return;
    const view = node.ownerDocument.defaultView;
    if (view === null || typeof view.requestAnimationFrame !== 'function') {
      run(node);
      return;
    }
    if (scheduled) return;
    scheduled = true;
    scheduleFrameBatch(view, flush, 'write');
  };
  return { schedule, cancel };
}

function watchMoveList(
  props: GameMoveListProps,
  record: ReturnType<typeof createTurnWindow>,
  readRoot: () => HTMLDivElement | undefined
) {
  let focused: Element | null = null;
  const rememberFocus = () => {
    focused = readRoot()?.ownerDocument.activeElement ?? null;
  };
  const sync = createFrameCallback(readRoot, (node) =>
    syncMarkedMoveView(node, props.current === 0)
  );
  const scroll = createFrameCallback(readRoot, (node) => {
    const rows = node.querySelector('ol');
    if (rows) record.scrolled(node, rows);
    updateStripOnScroll(node);
  });
  onCleanup(() => {
    sync.cancel();
    scroll.cancel();
  });
  createEffect(
    () => [props.layout, props.current, record.turns()] as const,
    ([layout, current]) => {
      if (layout !== 'table' || record.restore()) return;
      const root = readRoot();
      if (
        root &&
        focused &&
        !focused.isConnected &&
        root.ownerDocument.activeElement === root.ownerDocument.body
      ) {
        focused = null;
        root
          .querySelector<HTMLElement>(
            current === 0 ? 'li button' : '[aria-current="step"]'
          )
          ?.focus({ preventScroll: true });
      }
      sync.schedule();
    }
  );
  return { sync, scroll, rememberFocus };
}

function TurnList(props: GameMoveListProps): JSX.Element {
  const record = createTurnWindow(props);
  let root: HTMLDivElement | undefined;
  const { sync, scroll, rememberFocus } = watchMoveList(
    props,
    record,
    () => root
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
  const columns = (): number => Math.max(1, props.perTurn);
  return (
    <div
      ref={bind}
      tabindex={stop.tabIndex()}
      role={stop.tabIndex() === 0 ? 'region' : undefined}
      aria-label={stop.tabIndex() === 0 ? props['aria-label'] : undefined}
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
        onFocusIn={rememberFocus}
        onFocusOut={rememberFocus}
        onScroll={scroll.schedule}
        tabindex={props.locked ? turnsStop.tabIndex() : undefined}
        class={styles['turns']}
        aria-label={props['aria-label']}
      >
        <For
          keyed={(turn) => turnKey(turn, props.layout)}
          each={record.turns()}
        >
          {(turn) => <TurnItem {...props} turn={turn()} last={record.last()} />}
        </For>
      </ol>
    </div>
  );
}

function TurnReserve(props: {
  moves: readonly GameMoveListEntry[];
  perTurn: number;
  layout: 'turn' | 'table';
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
                layout={props.layout}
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
