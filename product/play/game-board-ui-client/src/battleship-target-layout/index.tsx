import { createSteadyEffect } from '@platform/clock-client/steady';
import { SdkButton } from '@platform/ui-client/button-parts';
import {
  createFitObserver,
  scheduleFitSettle,
  settleBeforePaint,
} from '@platform/ui-client/observe-element-resize';
import { createScreenSlot } from '@platform/ui-client/screen-slot';
import { type UiCuePort, useUiCue } from '@platform/ui-client/theme-context';
import { ariaBoolean } from '@platform/ui-shared/aria-boolean';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createSignal,
  createUniqueId,
  For,
  type Setter,
  Show,
} from 'solid-js';
import navigatorStyles from './battleship-navigator.module.css';

import styles from './battleship-target-layout.module.css';

function chooseRegion(
  cue: UiCuePort,
  onRegion: (region: number) => void,
  region: number
): void {
  cue('choose');
  onRegion(region);
}

type RegionOverviewProps = {
  overview: JSX.Element;
  region: number;
  regions: readonly string[];
  /** Public outcomes in each region, available without opening its detail grid. */
  descriptions?: readonly string[];
  onRegion: (region: number) => void;
  testId: string;
  label: string;
  placement?: boolean;
  disabled?: boolean;
};

/** Visible spatial regions over a square ocean; only the enlarged cells commit input. */
export function BattleshipRegionOverview(
  props: RegionOverviewProps
): JSX.Element {
  const cue = useUiCue();
  const descriptionId = createUniqueId();
  return (
    <div
      data-placement={String(props.placement === true)}
      role="group"
      aria-label={props.label}
      class={navigatorStyles['navigator']}
      {...dataAttrs({ component: 'BattleshipRegionOverview' })}
    >
      <div class={navigatorStyles['map']}>
        <div class={navigatorStyles['overview']} inert>
          {props.overview}
        </div>
        <div
          class={navigatorStyles['regions']}
          data-testid={`${props.testId}-region`}
        >
          <For each={props.regions}>
            {(label, index) => (
              <SdkButton
                type="button"
                class={navigatorStyles['region']}
                aria-label={label}
                aria-describedby={
                  props.descriptions?.[index()]
                    ? `${descriptionId}-${index()}`
                    : undefined
                }
                title={label}
                aria-pressed={ariaBoolean(props.region === index())}
                disabled={props.disabled === true}
                data-testid={`${props.testId}-area-${index()}`}
                onClick={() => chooseRegion(cue, props.onRegion, index())}
              >
                <span class={navigatorStyles['regionName']}>{label}</span>
                <span
                  id={`${descriptionId}-${index()}`}
                  class={navigatorStyles['regionName']}
                >
                  {props.descriptions?.[index()]}
                </span>
              </SdkButton>
            )}
          </For>
        </div>
      </div>
    </div>
  );
}

/**
 * Square spatial context stays beside the working area when its column has
 * room. The optional header spans the whole layout directly above the map:
 * its instruction first, then anything that reads the map (its key).
 */
export function BattleshipTargetLayout(props: {
  header?: JSX.Element;
  overview: JSX.Element;
  working: JSX.Element;
  controls: JSX.Element;
}): JSX.Element {
  return (
    <div
      class={navigatorStyles['layout']}
      {...dataAttrs({ component: 'BattleshipTargetLayout' })}
    >
      <Show when={props.header}>
        <div class={navigatorStyles['header']}>{props.header}</div>
      </Show>
      {props.overview}
      <div class={navigatorStyles['workspace']}>
        <div class={navigatorStyles['working']}>{props.working}</div>
        <div class={navigatorStyles['controls']}>{props.controls}</div>
      </div>
    </div>
  );
}

/**
 * One row over a whole board: its instruction first, then whatever reads
 * the board (its key), wrapping under it where the row is narrow.
 */
export function BattleshipTargetHeader(props: {
  children: JSX.Element;
}): JSX.Element {
  return (
    <div
      class={navigatorStyles['header']}
      {...dataAttrs({ component: 'BattleshipTargetHeader' })}
    >
      {props.children}
    </div>
  );
}

/**
 * A whole 10×10 board no taller than its game stage leaves room for: its
 * key above, Fire, the switch and the person's own seat below. A fixed
 * stage's room is measured; anywhere else the window's height bounds it.
 */
export function BattleshipWholeBoard(props: {
  children: JSX.Element;
  /** A finished game also leaves room for its result above the boards. */
  finished?: boolean | undefined;
  /** On a page that scrolls, a phone's board spans it whatever its height. */
  scrolls?: boolean | undefined;
  /** During live seated play, marks whether this grid currently holds turn focus. */
  focus?: 'active' | 'resting' | undefined;
}): JSX.Element {
  const [board, setBoard] = createSignal<HTMLDivElement>();
  const fit = createWholeBoardFit(board);
  return (
    <div
      ref={setBoard}
      class={
        props.finished
          ? `${styles['whole']} ${navigatorStyles['review']}`
          : styles['whole']
      }
      data-board-fits="itself"
      data-finished={String(props.finished === true)}
      data-scrolls={String(props.scrolls === true)}
      data-focus={props.focus}
      style={{
        '--whole-board-fit': fit() === undefined ? undefined : `${fit()}px`,
      }}
      {...dataAttrs({ component: 'BattleshipWholeBoard' })}
    >
      {props.children}
    </div>
  );
}

const SMALLEST_WHOLE_BOARD = 160;

const COLUMNS = 10;

const SMALLEST_CELL = 32;
const COMPACT_CELL = 25;

export function smallestWholeBoard(measured: {
  boardWidth: number;
  cellWidth: number;
  compact?: boolean;
}): number {
  if (measured.cellWidth <= 0) return SMALLEST_WHOLE_BOARD;
  const edges = measured.boardWidth - COLUMNS * measured.cellWidth;
  return Math.max(
    SMALLEST_WHOLE_BOARD,
    Math.ceil(
      edges + COLUMNS * (measured.compact ? COMPACT_CELL : SMALLEST_CELL)
    ) + 1
  );
}

export function wholeBoardFit(measured: {
  boardWidth: number;
  contentHeight: number;
  roomHeight: number;
  smallest?: number | undefined;
  stacked?: number | undefined;
}): number | undefined {
  if (measured.boardWidth <= 0 || measured.roomHeight <= 0) return undefined;
  const rows = Math.max(1, measured.stacked ?? 1);
  const overflow =
    Math.ceil(measured.contentHeight) - Math.floor(measured.roomHeight);
  const fitted =
    rows === 1
      ? Math.floor(measured.boardWidth) - overflow
      : Math.floor((rows * measured.boardWidth - overflow) / rows);
  return Math.max(measured.smallest ?? SMALLEST_WHOLE_BOARD, fitted);
}

type StageRoomState =
  | {
      readonly kind: 'fixed';
      readonly region: HTMLElement;
      readonly content: HTMLElement;
    }
  | { readonly kind: 'unfixed' }
  | { readonly kind: 'unattached' };

function stageRoom(board: HTMLElement, view: Window): StageRoomState {
  const stage = board.closest<HTMLElement>('[data-game-board-stage]');
  const region = board.closest<HTMLElement>('[data-game-board]');
  const content = board.closest<HTMLElement>('[data-game-board-content]');
  const cell = stage?.parentElement;
  if (!board.isConnected || !cell || !region || !content)
    return { kind: 'unattached' };
  const fixed = view
    .getComputedStyle(cell)
    .getPropertyValue('--game-stage-room');
  return fixed.trim() === '1'
    ? { kind: 'fixed', region, content }
    : { kind: 'unfixed' };
}

type PairFit = {
  readonly pair: HTMLElement;
  readonly value: string;
};

export function createWholeBoardFit(
  board: Accessor<HTMLElement | undefined>
): Accessor<number | undefined> {
  const [fit, setFit] = createSignal<number>();
  const [pairFit, setPairFit] = createSignal<PairFit | null>(null);
  createSteadyEffect(pairFit, (next) => {
    if (next === null) return;
    if (next.value !== '') {
      if (next.pair.style.getPropertyValue('--whole-board-fit') !== next.value)
        next.pair.style.setProperty('--whole-board-fit', next.value);
    } else if (next.pair.style.getPropertyValue('--whole-board-fit') !== '') {
      next.pair.style.removeProperty('--whole-board-fit');
    }
  });
  createSteadyEffect(
    () => board(),
    (whole) => {
      const view = whole?.ownerDocument.defaultView;
      if (!whole || !view) return undefined;
      return watchWholeBoard(whole, view, setFit, setPairFit);
    }
  );
  return fit;
}

type StageRoom = Extract<StageRoomState, { readonly kind: 'fixed' }>;

type WholeBoardObserver = ReturnType<typeof createFitObserver>;

function observeStageRoom(
  observer: WholeBoardObserver,
  watched: Set<Element>,
  room: StageRoom
): void {
  for (const target of [room.region, room.content])
    if (!watched.has(target)) {
      watched.add(target);
      observer?.observe(target);
    }
}

type PanelArrangement = 'single' | 'side-by-side' | 'stacked';

type PanelLayout = {
  readonly panels: readonly HTMLElement[];
  readonly arrangement: PanelArrangement;
};

function panelLayout(whole: HTMLElement): PanelLayout {
  const panel = whole.closest<HTMLElement>('[data-panel]');
  const pair = panel?.parentElement;
  if (!panel || !pair) return { panels: [], arrangement: 'single' };
  const panels: HTMLElement[] = [];
  for (const candidate of pair.querySelectorAll<HTMLElement>(
    ':scope > [data-panel]'
  ))
    if (candidate.getBoundingClientRect().height > 0) panels.push(candidate);
  if (panels.length < 2) return { panels, arrangement: 'single' };
  const [first, second] = panels;
  if (!first || !second) return { panels, arrangement: 'single' };
  const arrangement =
    second.getBoundingClientRect().top >=
    first.getBoundingClientRect().bottom - 1
      ? 'stacked'
      : 'side-by-side';
  return { panels, arrangement };
}

function stackedBoardWidth(
  panels: readonly HTMLElement[],
  fallback: number
): number {
  let sum = 0;
  let count = 0;
  for (const panel of panels) {
    const board = panel.querySelector<HTMLElement>(
      '[data-board-fits="itself"]'
    );
    const width = board?.getBoundingClientRect().width ?? 0;
    if (width > 0) {
      sum += width;
      count += 1;
    }
  }
  return count > 0 ? sum / count : fallback;
}

function boardContentHeight(
  whole: HTMLElement,
  content: HTMLElement,
  arrangement: PanelArrangement
): number {
  if (arrangement === 'side-by-side')
    return Math.max(
      0,
      whole.getBoundingClientRect().bottom - content.getBoundingClientRect().top
    );
  let height = Math.max(
    content.getBoundingClientRect().height,
    content.scrollHeight
  );
  for (const child of content.children) {
    if (child instanceof HTMLElement)
      height = Math.max(height, child.scrollHeight);
  }
  return height;
}

function reviewFirstRowHeight(
  whole: HTMLElement,
  content: HTMLElement,
  layout: PanelLayout
): number | undefined {
  if (layout.arrangement !== 'stacked' || whole.dataset['finished'] !== 'true')
    return undefined;
  const actions = layout.panels[0]?.parentElement?.querySelector<HTMLElement>(
    ':scope > :not([data-panel])'
  );
  for (const button of actions?.querySelectorAll('button') ?? []) {
    const row = button.getBoundingClientRect();
    if (row.height > 0)
      return (
        row.bottom - content.getBoundingClientRect().top + content.scrollTop
      );
  }
  return undefined;
}

function fitInput(
  whole: HTMLElement,
  room: StageRoom,
  width: number,
  layout: PanelLayout
) {
  return {
    boardWidth:
      layout.arrangement === 'stacked'
        ? stackedBoardWidth(layout.panels, width)
        : width,
    contentHeight:
      reviewFirstRowHeight(whole, room.content, layout) ??
      boardContentHeight(whole, room.content, layout.arrangement),
    roomHeight: Math.min(
      room.region.clientHeight,
      room.region.getBoundingClientRect().height
    ),
    stacked: layout.arrangement === 'stacked' ? layout.panels.length : 1,
    smallest: smallestWholeBoard({
      compact:
        whole.dataset['finished'] === 'true' ||
        room.content.querySelector('[data-battleship-rounds]') !== null,
      boardWidth: width,
      cellWidth:
        whole.querySelector('[data-cell]')?.getBoundingClientRect().width ?? 0,
    }),
  };
}

function steadyFit(
  last: number | undefined,
  next: number | undefined
): number | undefined {
  return last !== undefined &&
    next !== undefined &&
    next >= last &&
    next - last <= 1
    ? last
    : next;
}

function resolveWholeBoardFit(args: {
  readonly last: number | undefined;
  readonly next: number | undefined;
  readonly pairCurrent: number;
  readonly sameRoom: boolean;
}): number | undefined {
  const { last, next, pairCurrent, sameRoom } = args;
  const hasPair = Number.isFinite(pairCurrent);
  const baseline = last ?? (hasPair ? pairCurrent : undefined);
  if (
    baseline !== undefined &&
    next !== undefined &&
    next > baseline &&
    (sameRoom || (last === undefined && hasPair))
  ) {
    return baseline;
  }
  return steadyFit(baseline, next);
}

function pairFitValue(
  pair: HTMLElement | null,
  arrangement: PanelArrangement
): number {
  if (pair === null || arrangement !== 'single') return Number.NaN;
  return Number.parseFloat(pair.style.getPropertyValue('--whole-board-fit'));
}

function sameStageRoom(
  lastRoomHeight: number | undefined,
  lastFinished: string | undefined,
  roomHeight: number,
  finished: string | undefined
): boolean {
  return (
    lastRoomHeight !== undefined &&
    Math.abs(roomHeight - lastRoomHeight) <= 1 &&
    finished === lastFinished
  );
}

function nextPairFit(
  fit: number | undefined,
  arrangement: PanelArrangement
): string {
  return fit !== undefined && arrangement !== 'side-by-side' ? `${fit}px` : '';
}

function watchWholeBoard(
  whole: HTMLElement,
  view: Window,
  setFit: Setter<number | undefined>,
  setPairFit: Setter<PairFit | null>
): () => void {
  const watched = new Set<Element>();
  const pair = whole.closest<HTMLElement>('[data-side-by-side="wide"]');
  let lastRoomHeight: number | undefined;
  let lastFinished: string | undefined;
  const read = () => {
    const room = stageRoom(whole, view);
    if (room.kind !== 'fixed') {
      lastRoomHeight = undefined;
      lastFinished = undefined;
      if (pair) setPairFit({ pair, value: '' });
      setFit(undefined);
      return room.kind === 'unfixed' ? 0 : undefined;
    }
    observeStageRoom(observer, watched, room);
    const width = whole.getBoundingClientRect().width;
    if (width <= 0) {
      return whole.closest('[data-panel][data-shown="false"]') !== null
        ? 0
        : undefined;
    }
    const layout = panelLayout(whole);
    const input = fitInput(whole, room, width, layout);
    const next = wholeBoardFit(input);
    const sameRoom = sameStageRoom(
      lastRoomHeight,
      lastFinished,
      input.roomHeight,
      whole.dataset['finished']
    );
    const pairCurrent = pairFitValue(pair, layout.arrangement);
    const fit = setFit((last) =>
      resolveWholeBoardFit({ last, next, pairCurrent, sameRoom })
    );
    lastRoomHeight = input.roomHeight;
    lastFinished = whole.dataset['finished'];
    if (pair) setPairFit({ pair, value: nextPairFit(fit, layout.arrangement) });
    return fit;
  };
  const observer = createFitObserver(view, read, { passes: 1 });
  observer?.observe(whole);
  const cancelSettle = settleBeforePaint(view, read, { passes: 1 });
  const onResize = (event: Event): void => {
    if (event.isTrusted && observer !== undefined) scheduleFitSettle(view);
    else read();
  };
  view.addEventListener('resize', onResize);
  return () => {
    cancelSettle();
    observer?.disconnect();
    view.removeEventListener('resize', onResize);
  };
}

/**
 * Reserves the shot-confirmation row height under a whole board so
 * switching turns never shifts or resizes the grids. The row lies over the
 * fleet roster; `quiet` content (a hint read by assistive technology only)
 * leaves the roster showing through.
 */
export function BattleshipConfirmationSlot(props: {
  children: JSX.Element;
  quiet?: boolean | undefined;
}): JSX.Element {
  const slot = createScreenSlot(() => props.children);
  return (
    <div
      class={styles['confirmationSlot']}
      data-empty={slot.present() ? undefined : 'true'}
      data-quiet={props.quiet === true ? 'true' : undefined}
      {...dataAttrs({ component: 'BattleshipConfirmationSlot' })}
    >
      {slot.content()}
    </div>
  );
}
