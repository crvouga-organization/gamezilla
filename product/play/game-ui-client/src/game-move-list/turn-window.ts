import { createMemo, createSignal } from 'solid-js';
import type { GameMoveListEntry, GameMoveListProps } from './index';

export type Turn = {
  readonly number: number;
  readonly moves: readonly GameMoveListEntry[];
};

// Keep whole turns, including when the supplied record begins mid-turn.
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

/** Paging by scroll keeps the same row under the pointer, even for variable-width notation. */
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
  const first = () => turnOf(firstPly(), props.perTurn);
  const last = () => turnOf(firstPly() + props.moves.length - 1, props.perTurn);
  const latest = () => Math.max(first(), last() - TABLE_TURNS + 1);
  const clamp = (turn: number) => Math.max(first(), Math.min(latest(), turn));
  const [start, setStart] = createSignal(() => {
    const current = turnOf(props.current, props.perTurn);
    if (props.layout === 'turn') return current;
    // Keep the same range during nearby steps and most playback ticks.
    return clamp(current - ((current - 1) % TURN_BLOCK) - TURN_BLOCK);
  });
  const turns = createMemo(() => {
    const count = props.layout === 'table' ? TABLE_TURNS : 1;
    const offset = (start() - 1) * perTurn() + 1 - firstPly();
    return turnsOf(
      props,
      Math.max(0, offset),
      Math.min(props.moves.length, offset + count * perTurn())
    );
  });
  let anchor: Anchor | undefined;
  const shift = (
    scroller: HTMLElement,
    rows: HTMLElement,
    horizontal: boolean,
    direction: number
  ) => {
    if (direction === 0 || props.layout !== 'table' || latest() === first())
      return;
    const next = clamp(start() + (direction * TABLE_TURNS) / 2);
    if (next === start()) return;
    const row = direction < 0 ? rows.firstElementChild : rows.lastElementChild;
    if (!row) return;
    anchor = { row, scroller, horizontal, before: row.getBoundingClientRect() };
    setStart(next);
  };
  const scrolled = (root: HTMLElement, rows: HTMLElement) => {
    if (latest() === first()) return;
    const horizontal = getComputedStyle(root).flexDirection.startsWith('row');
    const scroller = horizontal ? root : rows;
    shift(scroller, rows, horizontal, edgeDirection(scroller, horizontal));
  };
  const restore = () => {
    const previous = anchor;
    anchor = undefined;
    if (!previous?.row.isConnected) return false;
    restoreAnchor(previous);
    return true;
  };
  return { turns, last, scrolled, restore };
}
