import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import { untrack } from 'solid-js';

type Focusable = HTMLElement | null | undefined;

type FocusRequest = {
  readonly element: HTMLElement;
  readonly waiting: AbortController;
};

const requests = new WeakMap<Document, FocusRequest>();

const TYPED_INTO =
  'input:not([type="button"], [type="checkbox"], [type="color"], [type="file"], [type="image"], [type="radio"], [type="range"], [type="reset"], [type="submit"]), textarea, [contenteditable]:not([contenteditable="false"])';

function canTakeFocus(element: HTMLElement): boolean {
  return element.isConnected && element.closest('[hidden], [inert]') === null;
}

function focusNow(element: HTMLElement, options?: FocusOptions): void {
  if (element.ownerDocument.activeElement === element) return;
  untrack(() => element.focus(options));
}

export function moveFocus(element: Focusable, options?: FocusOptions): void {
  if (element === null || element === undefined || !canTakeFocus(element))
    return;
  requests.get(element.ownerDocument)?.waiting.abort();
  focusNow(element, options);
}

export function dropFocus(element: Focusable): void {
  if (element === null || element === undefined) return;
  cancelFocusWithin(element);
  untrack(() => element.blur());
}

export function cancelFocusWithin(root: HTMLElement): void {
  const request = requests.get(root.ownerDocument);
  if (request !== undefined && root.contains(request.element))
    request.waiting.abort();
}

export function focusedElement(document: Document): Element | null {
  const request = requests.get(document);
  return request !== undefined && canTakeFocus(request.element)
    ? request.element
    : document.activeElement;
}

function requestFocus(
  element: HTMLElement,
  options: FocusOptions | undefined,
  schedule: (land: () => void) => () => void
): void {
  const doc = element.ownerDocument;
  requests.get(doc)?.waiting.abort();
  const from = doc.activeElement;
  if (from === element) return;
  const waiting = new AbortController();
  const { signal } = waiting;
  const land = (): void => {
    waiting.abort();
    if (canTakeFocus(element)) focusNow(element, options);
  };
  const yieldToNewFocus = (event: FocusEvent): void => {
    const windowReturned = event.target === from;
    if (!windowReturned) waiting.abort();
  };
  const landBeforeKey = (event: KeyboardEvent): void => {
    land();
    if (doc.activeElement !== element) return;
    event.stopImmediatePropagation();
    if (!element.dispatchEvent(new KeyboardEvent(event.type, event)))
      event.preventDefault();
  };
  requests.set(doc, { element, waiting });
  const listening = { capture: true, signal };
  doc.addEventListener('focusin', yieldToNewFocus, listening);
  doc.defaultView?.addEventListener('keydown', landBeforeKey, listening);
  const unschedule = schedule(land);
  signal.addEventListener('abort', () => {
    unschedule();
    requests.delete(doc);
  });
}

export function useMoveFocusAfterPaint(): typeof moveFocus {
  const frame = untrack(useOptionalFramePort);
  const timers = untrack(useOptionalTimers);
  return (element, options) => {
    if (element === null || element === undefined || !canTakeFocus(element))
      return;
    if (
      !frame?.synchronizedWithPaint ||
      timers === undefined ||
      element.matches(TYPED_INTO)
    ) {
      moveFocus(element, options);
      return;
    }
    requestFocus(element, options, (land) => afterPaint(frame, timers, land));
  };
}
