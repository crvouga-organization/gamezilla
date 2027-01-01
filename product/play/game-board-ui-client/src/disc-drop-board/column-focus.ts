import { assert } from '@platform/assert-shared/singleton';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { createSignal } from 'solid-js';
import type { DiscDropBoardProps } from './index';

export function focusColumn(
  root: HTMLDivElement | undefined,
  column: number,
  options?: FocusOptions
): void {
  root
    ?.querySelector<HTMLButtonElement>(`[data-column="${column}"]`)
    ?.focus(options);
}

export function createRequestedFocus(
  board: DiscDropBoardProps,
  root: () => HTMLDivElement | undefined,
  thumbnail: () => boolean
) {
  createSteadyEffect(
    () => ({
      request: board.focusRequest,
      active: board.interactive && !thumbnail(),
    }),
    ({ request, active }, previous) => {
      if (!previous || !request || !active) return;
      if (request.sequence === previous.request?.sequence) return;
      focusColumn(root(), request.column, { preventScroll: true });
    }
  );
}

export function numberedColumn(
  event: KeyboardEvent,
  count: number
): number | null {
  if (
    !/^[1-9]$/.test(event.key) ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.isComposing
  )
    return null;
  const index = Number(event.key) - 1;
  return index < count ? index : null;
}

export function nextColumn(
  key: string,
  column: number,
  count: number
): number | null {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return null;
  assert.positiveInteger(count, 'column count must be a positive integer');
  return key === 'Home'
    ? 0
    : key === 'End'
      ? count - 1
      : (column + (key === 'ArrowRight' ? 1 : count - 1)) % count;
}

export function focusVisible(element: Element): boolean {
  try {
    return element.matches(':focus-visible');
  } catch {
    return false;
  }
}

export function createColumnFocus(clearPreview: () => void) {
  const [focused, setFocused] = createSignal<number | null>(null);
  const [tabStop, setTabStop] = createSignal(0);
  const [keyboard, setKeyboard] = createSignal(false);
  const focus = (column: number | null, fromKeyboard = false): void => {
    setFocused(column);
    setKeyboard(column !== null && fromKeyboard);
    if (column !== null) {
      clearPreview();
      setTabStop(column);
    }
  };
  return { focused, focus, tabStop, keyboard };
}
