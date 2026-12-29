import { whenInPage } from '@platform/ui-client/element-handle';
import {
  cancelFrameBatch,
  scheduleFrameBatch,
} from '@platform/ui-client/observe-element-resize';
import { onInputInterrupted } from '@platform/ui-client/use-document-shortcuts';

export type Contact = { x: number; y: number };
type Interaction = {
  tap?: (point: Contact) => void;
  move: (point: Contact) => void;
  release: (point: Contact) => void;
  cancel: () => void;
};

const point = (e: PointerEvent): Contact => ({ x: e.clientX, y: e.clientY });

function framePreview(view: Window | null, drag: Interaction): Interaction {
  if (!view?.requestAnimationFrame) return drag;
  let latest: Contact | undefined;
  const paint = () => {
    const next = latest;
    latest = undefined;
    if (next) drag.move(next);
  };
  const clear = () => {
    if (latest) cancelFrameBatch(view, paint);
    latest = undefined;
  };
  return {
    ...drag,
    move(next) {
      if (!latest) scheduleFrameBatch(view, paint, 'write');
      latest = next;
    },
    release(at) {
      clear();
      drag.release(at);
    },
    cancel() {
      clear();
      drag.cancel();
    },
  };
}

type ContactState = {
  readonly contacts: Set<number>;
  readonly consumed: Set<number>;
  active: Interaction | undefined;
  origin: Contact;
  moved: boolean;
};

function insideHost(host: HTMLElement, target: EventTarget | null): boolean {
  return target instanceof Node && host.contains(target);
}

function cancelContacts(state: ContactState): void {
  for (const id of state.contacts) state.consumed.add(id);
  state.active?.cancel();
  state.active = undefined;
}

function beginGesture(
  host: HTMLElement,
  state: ContactState,
  start: (event: PointerEvent) => Interaction | undefined,
  e: PointerEvent
): boolean {
  if (!e.isPrimary || e.button !== 0 || !insideHost(host, e.target))
    return false;
  const drag = start(e);
  if (!drag) return false;
  state.active = framePreview(host.ownerDocument.defaultView, drag);
  state.origin = point(e);
  state.moved = false;
  return true;
}

function pointerDownOn(
  host: HTMLElement,
  state: ContactState,
  start: (event: PointerEvent) => Interaction | undefined,
  e: PointerEvent
): void {
  if (state.contacts.size === 0) state.consumed.clear();
  state.consumed.delete(e.pointerId);
  if (!state.active && state.contacts.size === 0) {
    if (!beginGesture(host, state, start, e)) return;
  } else {
    state.moved = true;
    cancelContacts(state);
  }
  if (state.active && e.target instanceof Element && e.isTrusted)
    e.target.setPointerCapture(e.pointerId);
  state.contacts.add(e.pointerId);
  if (state.moved) for (const id of state.contacts) state.consumed.add(id);
}

function pointerMoveOn(state: ContactState, e: PointerEvent): void {
  if (!state.contacts.has(e.pointerId) || !state.active) return;
  const next = point(e);
  if (
    !state.moved &&
    Math.hypot(next.x - state.origin.x, next.y - state.origin.y) < 6
  )
    return;
  state.moved = true;
  state.consumed.add(e.pointerId);
  state.active.move(next);
}

function pointerEndOn(state: ContactState, e: PointerEvent): void {
  if (!state.contacts.has(e.pointerId)) return;
  if (e.type !== 'pointerup') cancelContacts(state);
  state.contacts.delete(e.pointerId);
  if (state.contacts.size === 0) {
    if (state.moved) state.active?.release(point(e));
    else if (e.pointerType === 'touch' && state.active?.tap) {
      state.consumed.add(e.pointerId);
      state.active.tap(point(e));
    }
    state.active = undefined;
  }
}

function wordContacts(
  host: HTMLElement,
  start: (event: PointerEvent) => Interaction | undefined
) {
  const state: ContactState = {
    contacts: new Set<number>(),
    consumed: new Set<number>(),
    active: undefined,
    origin: { x: 0, y: 0 },
    moved: false,
  };
  return {
    down: (e: PointerEvent) => pointerDownOn(host, state, start, e),
    move: (e: PointerEvent) => pointerMoveOn(state, e),
    end: (e: PointerEvent) => pointerEndOn(state, e),
    interrupt: () => {
      cancelContacts(state);
      state.contacts.clear();
    },
    consumed: state.consumed,
  };
}

function listenForContacts(
  doc: Document,
  contacts: ReturnType<typeof wordContacts>
): () => void {
  const { down, move, end, interrupt, consumed } = contacts;
  const abort = new AbortController();
  const options = { capture: true, signal: abort.signal };
  doc.addEventListener('pointerdown', down, options);
  doc.addEventListener('pointermove', move, options);
  doc.addEventListener('pointerup', end, options);
  doc.addEventListener('pointercancel', end, options);
  doc.addEventListener('lostpointercapture', end, options);
  doc.addEventListener(
    'click',
    (e) => {
      if (e.detail === 0 || !consumed.has(e.pointerId)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    options
  );
  onInputInterrupted(doc, interrupt, { signal: abort.signal });
  doc.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') interrupt();
    },
    options
  );
  return () => {
    interrupt();
    abort.abort();
  };
}

export function bindWordPointers(
  host: HTMLElement,
  start: (event: PointerEvent) => Interaction | undefined
): () => void {
  return whenInPage(host, (view) =>
    listenForContacts(view.document, wordContacts(host, start))
  );
}
