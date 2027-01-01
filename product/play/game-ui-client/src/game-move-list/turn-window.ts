import { createSteadySignal } from '@platform/clock-client/steady';
import {
  cancelFrameBatch,
  scheduleFrameBatch,
} from '@platform/ui-client/observe-element-resize';
import { createMemo } from 'solid-js';
import styles from './game-move-list.module.css';
import type { GameMoveListEntry, GameMoveListProps } from './index';

export type Turn = {
  readonly number: number;
  readonly moves: readonly GameMoveListEntry[];
};

const TURN_BLOCK = 20;
const TABLE_TURNS = TURN_BLOCK * 4;

function turnOf(ply: number, perTurn: number) {
  return Math.ceil(Math.max(1, ply) / Math.max(1, perTurn));
}

function turnsOf(
  props: GameMoveListProps,
  start: number,
  end: number
): readonly Turn[] {
  const turns: { number: number; moves: GameMoveListEntry[] }[] = [];
  for (let i = start; i < end; i++) {
    const move = props.moves.at(i);
    if (move === undefined) continue;
    const number = turnOf(move.ply, props.perTurn);
    const last = turns.at(-1);
    if (last?.number === number) last.moves.push(move);
    else turns.push({ number, moves: [move] });
  }
  return turns;
}

type Anchor = {
  readonly row: Element;
  readonly scroller: HTMLElement;
  readonly horizontal: boolean;
  readonly before: DOMRect;
};

function restoreAnchor(anchor: Anchor): void {
  const { row, scroller, horizontal, before } = anchor;
  const after = row.getBoundingClientRect();
  if (horizontal) scroller.scrollLeft += after.left - before.left;
  else scroller.scrollTop += after.top - before.top;
}

function edgeDirection(element: HTMLElement, horizontal: boolean): number {
  if (!horizontal) {
    if (element.scrollHeight <= element.clientHeight) return 0;
    if (element.scrollTop <= 1) return -1;
    return element.scrollHeight - element.clientHeight - element.scrollTop <= 1
      ? 1
      : 0;
  }
  const room = element.scrollWidth - element.clientWidth;
  if (room <= 0) return 0;
  const reversed = getComputedStyle(element).flexDirection === 'row-reverse';
  const offset = element.scrollLeft + (reversed ? room : 0);
  return offset <= 1 ? -1 : room - offset <= 1 ? 1 : 0;
}

export function createTurnWindow(props: GameMoveListProps) {
  const perTurn = () => Math.max(1, props.perTurn);
  const firstPly = createMemo(() => props.moves.at(0)?.ply ?? 1);
  const lastPly = () => firstPly() + props.moves.length - 1;
  const first = () => turnOf(firstPly(), props.perTurn);
  const last = () => turnOf(lastPly(), props.perTurn);
  const latest = () => Math.max(first(), last() - TABLE_TURNS + 1);
  const clamp = (turn: number) => Math.max(first(), Math.min(latest(), turn));
  const startFor = (current: number): number =>
    props.layout === 'turn'
      ? current
      : clamp(current - ((current - 1) % TURN_BLOCK) - TURN_BLOCK);
  const [start, setStart] = createSteadySignal(
    () => ({
      shown: props.current,
      start: startFor(turnOf(props.current, props.perTurn)),
    }),
    (place) => place.start
  );
  const turns = createMemo(() => {
    const count = props.layout === 'table' ? TABLE_TURNS : 1;
    const offset = (start() - 1) * perTurn() + 1 - firstPly();
    return turnsOf(
      props,
      Math.max(0, offset),
      Math.min(props.moves.length, offset + count * perTurn())
    );
  });
  const reveal = (ply: number) => {
    if (props.layout !== 'table') return;
    const turn = turnOf(ply, props.perTurn);
    if (turn < start() || turn >= start() + TABLE_TURNS)
      setStart(startFor(turn));
  };
  let anchor: Anchor | undefined;
  const scrolled = (root: HTMLElement, rows: HTMLElement) => {
    if (props.layout !== 'table' || latest() === first()) return;
    const horizontal = getComputedStyle(root).flexDirection.startsWith('row');
    const scroller = horizontal ? root : rows;
    const direction = edgeDirection(scroller, horizontal);
    if (direction === 0) return;
    const next = clamp(start() + (direction * TABLE_TURNS) / 2);
    if (next === start()) return;
    const row = direction < 0 ? rows.firstElementChild : rows.lastElementChild;
    if (!row) return;
    anchor = { row, scroller, horizontal, before: row.getBoundingClientRect() };
    setStart(next);
  };
  const restore = () => {
    const previous = anchor;
    anchor = undefined;
    if (!previous?.row.isConnected) return false;
    restoreAnchor(previous);
    return true;
  };
  return { turns, last, firstPly, lastPly, reveal, scrolled, restore };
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
  let clipped = false;
  let next: HTMLElement | undefined;
  for (const row of rows.children) {
    if (!(row instanceof HTMLElement)) continue;
    const box = row.getBoundingClientRect();
    if (box.bottom <= top + 0.5) continue;
    if (box.top < top - 0.5) {
      clipped = true;
      continue;
    }
    next = row;
    break;
  }
  if (!clipped || next === undefined) return;
  const past = Math.ceil(next.getBoundingClientRect().top - top);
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
  const marked =
    root.querySelector<HTMLElement>('li button:focus-visible') ??
    root.querySelector<HTMLElement>(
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

export function updateStripOnScroll(root: HTMLElement): void {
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

export function syncMarkedMoveView(root: HTMLElement, opening: boolean) {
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
  return strip.flexDirection.startsWith('row') ? 'horizontal' : 'vertical';
}

export function createFrameCallback(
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
