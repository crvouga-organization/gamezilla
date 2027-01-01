import { createMemo, createSignal } from 'solid-js';
import type { GameMoveListProps } from './index';
import type { createTurnWindow } from './turn-window';

type TurnWindow = ReturnType<typeof createTurnWindow>;

export function plainKey(event: KeyboardEvent) {
  return (
    !event.defaultPrevented &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.isComposing
  );
}

function destination(key: string, ply: number, first: number, last: number) {
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowUp':
      return Math.max(first, ply - 1);
    case 'ArrowRight':
    case 'ArrowDown':
      return Math.min(last, ply + 1);
    case 'Home':
      return first;
    case 'End':
      return last;
    default:
      return undefined;
  }
}

function createCursor(props: GameMoveListProps, record: TurnWindow) {
  const [cursor, setCursor] = createSignal<number>();
  const first = () => record.turns()[0]?.moves[0]?.ply;
  const last = () => record.turns().at(-1)?.moves.at(-1)?.ply;
  const tabStop = createMemo(() => {
    const start = first();
    const end = last();
    if (props.locked || start === undefined || end === undefined)
      return undefined;
    const at = cursor();
    if (at !== undefined && at >= start && at <= end) return at;
    return Math.max(start, Math.min(end, props.current));
  });
  const nextPly = (key: string, ply: number) =>
    props.layout === 'table'
      ? destination(key, ply, record.firstPly(), record.lastPly())
      : destination(key, ply, first() ?? ply, last() ?? ply);
  return { tabStop, setCursor, nextPly };
}

export function createMoveFocus(props: GameMoveListProps, record: TurnWindow) {
  const { tabStop, setCursor, nextPly } = createCursor(props, record);
  let focused: HTMLElement | undefined;
  const enter = (button: HTMLElement, ply: number) => {
    focused = button;
    setCursor(ply);
  };
  const leave = (event: FocusEvent) => {
    if (!focused) return;
    if (
      event.relatedTarget instanceof Node &&
      focused.closest('ol')?.contains(event.relatedTarget)
    )
      return;
    const previous = focused;
    const reset = () => {
      if (focused !== previous) return;
      focused = undefined;
      setCursor(undefined);
      if (previous.isConnected && !props.locked) record.reveal(props.current);
    };
    if (event.relatedTarget === null) queueMicrotask(reset);
    else reset();
  };
  const move = (event: KeyboardEvent, ply: number) => {
    if (props.locked || !plainKey(event)) return;
    const next = nextPly(event.key, ply);
    if (next === undefined) return;
    event.preventDefault();
    if (next === ply) return;
    record.reveal(next);
    setCursor(next);
  };
  const restore = (root: HTMLElement) => {
    if (!focused) return;
    const doc = root.ownerDocument;
    const moved = doc.activeElement === focused && focused.tabIndex === -1;
    const removed = !focused.isConnected && doc.activeElement === doc.body;
    if (!moved && !removed) return;
    root
      .querySelector<HTMLElement>('ol > li button[tabindex="0"]')
      ?.focus({ preventScroll: props.layout === 'table' });
  };
  return { tabStop, enter, leave, move, restore };
}
