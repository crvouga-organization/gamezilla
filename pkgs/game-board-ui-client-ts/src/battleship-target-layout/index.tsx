import {
  createFitObserver,
  settleBeforePaint,
} from '@pkgs/ui-root-client-ts/observe-element-resize';
import {
  type UiCuePort,
  useUiCue,
} from '@pkgs/ui-root-client-ts/theme-context';
import { ariaBoolean } from '@pkgs/ui-root-shared-ts/aria-boolean';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';
import {
  type Accessor,
  createEffect,
  createSignal,
  createUniqueId,
  For,
  type Setter,
  Show,
} from 'solid-js';
import styles from './battleship-target-layout.module.css';

export { BattleshipConfirmationSlot } from './confirmation-slot';

function chooseRegion(
  cue: UiCuePort,
  onRegion: (region: number) => void,
  region: number
): void {
  cue('choose');
  onRegion(region);
}

/** Visible spatial regions over a square ocean; only the enlarged cells commit input. */
export function BattleshipRegionOverview(props: {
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
}): JSX.Element {
  const cue = useUiCue();
  const descriptionId = createUniqueId();
  return (
    <div
      data-placement={String(props.placement === true)}
      role="group"
      aria-label={props.label}
      class={styles['navigator']}
      {...dataAttrs({ component: 'BattleshipRegionOverview' })}
    >
      <div class={styles['map']}>
        <div class={styles['overview']} inert>
          {props.overview}
        </div>
        <div class={styles['regions']} data-testid={`${props.testId}-region`}>
          <For each={props.regions}>
            {(label, index) => (
              <SdkButton
                type="button"
                class={styles['region']}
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
                <span class={styles['regionName']}>{label}</span>
                <span
                  id={`${descriptionId}-${index()}`}
                  class={styles['regionName']}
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
      class={styles['layout']}
      {...dataAttrs({ component: 'BattleshipTargetLayout' })}
    >
      <Show when={props.header}>
        <div class={styles['header']}>{props.header}</div>
      </Show>
      {props.overview}
      <div class={styles['workspace']}>
        <div class={styles['working']}>{props.working}</div>
        <div class={styles['controls']}>{props.controls}</div>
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
      class={styles['header']}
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
}): JSX.Element {
  const [board, setBoard] = createSignal<HTMLDivElement>();
  const fit = createWholeBoardFit(board);
  return (
    <div
      ref={setBoard}
      class={styles['whole']}
      data-board-fits="itself"
      data-finished={String(props.finished === true)}
      data-scrolls={String(props.scrolls === true)}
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
const COMPACT_CELL = 24;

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
}): number | undefined {
  if (measured.boardWidth <= 0 || measured.roomHeight <= 0) return undefined;
  const overflow =
    Math.ceil(measured.contentHeight) - Math.floor(measured.roomHeight);
  return Math.max(
    measured.smallest ?? SMALLEST_WHOLE_BOARD,
    Math.floor(measured.boardWidth) - overflow
  );
}

function stageRoom(
  board: HTMLElement,
  view: Window
): { region: HTMLElement; content: HTMLElement } | undefined {
  const stage = board.closest<HTMLElement>('[data-game-board-stage]');
  const region = board.closest<HTMLElement>('[data-game-board]');
  const content = board.closest<HTMLElement>('[data-game-board-content]');
  const cell = stage?.parentElement;
  if (!cell || !region || !content) return undefined;
  const fixed = view
    .getComputedStyle(cell)
    .getPropertyValue('--game-stage-room');
  return fixed.trim() === '1' ? { region, content } : undefined;
}

export function createWholeBoardFit(
  board: Accessor<HTMLElement | undefined>
): Accessor<number | undefined> {
  const [fit, setFit] = createSignal<number>();
  createEffect(
    () => board(),
    (whole) => {
      const view = whole?.ownerDocument.defaultView;
      if (!whole || !view) return undefined;
      return watchWholeBoard(whole, view, setFit);
    }
  );
  return fit;
}

type StageRoom = NonNullable<ReturnType<typeof stageRoom>>;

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

function isSideBySide(whole: HTMLElement): boolean {
  const panel = whole.closest<HTMLElement>('[data-panel]');
  const pair = panel?.parentElement;
  if (!panel || !pair) return false;
  let visible = 0;
  for (const candidate of pair.querySelectorAll<HTMLElement>(
    ':scope > [data-panel]'
  ))
    if (candidate.getBoundingClientRect().height > 0) visible += 1;
  return visible > 1;
}

function boardContentHeight(whole: HTMLElement, content: HTMLElement): number {
  if (isSideBySide(whole))
    return Math.max(
      0,
      whole.getBoundingClientRect().bottom - content.getBoundingClientRect().top
    );
  return Math.max(content.getBoundingClientRect().height, content.scrollHeight);
}

function fitInput(whole: HTMLElement, room: StageRoom, width: number) {
  return {
    boardWidth: width,
    contentHeight: boardContentHeight(whole, room.content),
    roomHeight: Math.min(
      room.region.clientHeight,
      room.region.getBoundingClientRect().height
    ),
    smallest: smallestWholeBoard({
      compact: room.content.querySelector('[data-battleship-rounds]') !== null,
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

function watchWholeBoard(
  whole: HTMLElement,
  view: Window,
  setFit: Setter<number | undefined>
): () => void {
  const watched = new Set<Element>();
  const pair = whole.closest<HTMLElement>('[data-side-by-side="wide"]');
  const read = () => {
    const room = stageRoom(whole, view);
    if (room === undefined) {
      pair?.style.removeProperty('--whole-board-fit');
      setFit(undefined);
      return undefined;
    }
    observeStageRoom(observer, watched, room);
    const width = whole.getBoundingClientRect().width;
    if (width <= 0) {
      setFit(undefined);
      return undefined;
    }
    const next = wholeBoardFit(fitInput(whole, room, width));
    const fit = setFit((last) => steadyFit(last, next));
    if (pair && fit !== undefined && !isSideBySide(whole))
      pair.style.setProperty('--whole-board-fit', `${fit}px`);
    else pair?.style.removeProperty('--whole-board-fit');
    return next;
  };
  const observer = createFitObserver(view, read);
  const rec: string[] = [];
  let lastKey = '';
  const h = (el: Element | null | undefined): string => el ? String(Math.round(el.getBoundingClientRect().height * 10) / 10) : '-';
  const lowest = (root: Element | null): string => {
    if (!root) return '';
    const top = root.getBoundingClientRect().top;
    let best = 0;
    let name = '';
    for (const el of Array.from(root.querySelectorAll('*'))) {
      const b = el.getBoundingClientRect();
      if (b.height === 0 && b.width === 0) continue;
      if (b.bottom - top > best) {
        best = b.bottom - top;
        name = el.tagName + '#' + (el.getAttribute('data-testid') ?? el.getAttribute('data-component') ?? el.className.toString().slice(0, 20));
      }
    }
    return Math.round(best) + ' ' + name;
  };
  const sampler = view.setInterval(() => {
    const frame = whole.closest('[data-paired-panels]');
    const seq = frame?.parentElement;
    const panels = Array.from(frame?.querySelectorAll(':scope > div > [data-panel]') ?? []);
    const sw = frame?.querySelector(':scope > div > div');
    const slot = whole.querySelector('[data-component="BattleshipConfirmationSlot"]');
    const key = [seq?.children.length, h(seq), h(frame), panels.map((p) => p.getAttribute('data-shown') + ':' + h(p)).join('/'), 'sw' + h(sw), 'whole' + h(whole), 'w' + Math.round(whole.getBoundingClientRect().width), 'slot' + h(slot), 'conf' + h(slot?.firstElementChild), 'room' + h(whole.closest('[data-game-board]')), 'ct' + h(whole.closest('[data-game-board-content]')), 'scroll' + (whole.closest('[data-game-board-content]')?.scrollHeight ?? '') + ' low:' + lowest(whole.closest('[data-game-board-content]')) + ' roomvar:' + (whole.closest('[data-game-board-stage]') as HTMLElement | null)?.style.getPropertyValue('--game-board-room') + ' fitvar:' + whole.style.getPropertyValue('--whole-board-fit') + ' pairfit:' + (whole.closest('[data-side-by-side]') as HTMLElement | null)?.style.getPropertyValue('--whole-board-fit') + ' narrowed:' + whole.closest('[data-game-board-stage]')?.getAttribute('data-board-narrowed') + ' tid' + (slot?.firstElementChild?.firstElementChild?.getAttribute('data-testid') ?? '')].join(' ');
    if (key !== lastKey) {
      lastKey = key;
      rec.push(Math.round(view.performance.now()) + ' ' + key);
      view.document.documentElement.setAttribute('data-fd-' + whole.closest('[data-testid]')?.getAttribute('data-testid'), rec.slice(-40).join('\n'));
    }
  }, 16);
  observer?.observe(whole);
  const cancelSettle = settleBeforePaint(view, read);
  view.addEventListener('resize', read);
  return () => {
    view.clearInterval(sampler);
    cancelSettle();
    observer?.disconnect();
    view.removeEventListener('resize', read);
  };
}
