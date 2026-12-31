import { createSteadyEffect } from '@platform/clock-client/steady';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import styles from './disc-drop-board.module.css';
import type { DiscDropBoardProps } from './index';

type RackViewportProps = {
  board: DiscDropBoardProps;
  enabled: boolean;
  preview: (column: number | null) => void;
  commit: (column: number) => void;
  children: JSX.Element;
};

function columnFromNode(frame: HTMLElement, target: EventTarget | null) {
  const node =
    target instanceof Element
      ? target.closest<HTMLElement>('[data-column]')
      : null;
  return node && frame.contains(node) ? Number(node.dataset['column']) : null;
}

function rackColumnAt(frame: HTMLElement, event: PointerEvent) {
  const node = frame.ownerDocument
    .elementFromPoint(event.clientX, event.clientY)
    ?.closest<HTMLElement>('[data-column]');
  return node && frame.contains(node) ? Number(node.dataset['column']) : null;
}

function verticalSwipe(start: PointerEvent, event: PointerEvent) {
  const dy = Math.abs(event.clientY - start.clientY);
  return dy > 12 && dy > 2 * Math.abs(event.clientX - start.clientX);
}

function setAiming(frame: HTMLElement, active: boolean): void {
  const board = frame.parentElement;
  if (active) {
    frame.dataset['aiming'] = 'true';
    if (board !== null) board.dataset['aiming'] = 'true';
  } else {
    delete frame.dataset['aiming'];
    if (board !== null) delete board.dataset['aiming'];
  }
}

function pointerDragged(start: PointerEvent, event: PointerEvent): boolean {
  return (
    Math.abs(event.clientX - start.clientX) > 4 ||
    Math.abs(event.clientY - start.clientY) > 4
  );
}

function captureColumn(frame: HTMLElement, start: PointerEvent): void {
  const target =
    start.target instanceof Element
      ? start.target.closest('[data-column]')
      : null;
  (target ?? frame).setPointerCapture(start.pointerId);
}

function releaseColumn(
  frame: HTMLElement,
  event: PointerEvent,
  column: number,
  moved: boolean
): number | null {
  return moved ? rackColumnAt(frame, event) : column;
}

function releaseAim(args: {
  readonly frame: HTMLElement;
  readonly props: RackViewportProps;
  readonly start: PointerEvent;
  readonly event: PointerEvent;
  readonly cells: readonly number[];
  readonly column: number;
  readonly isMouse: boolean;
  readonly moved: boolean;
  readonly abort: AbortController;
  readonly cancel: () => void;
  readonly onDeferClick: (column: number) => void;
}): void {
  const { frame, props, start, event, cells, column, isMouse, moved } = args;
  if (isMouse && !moved) {
    args.abort.abort();
    if (cells === props.board.cells && props.enabled) args.onDeferClick(column);
    return;
  }
  const final = releaseColumn(frame, event, column, moved);
  args.cancel();
  if (
    cells !== props.board.cells ||
    !props.enabled ||
    verticalSwipe(start, event) ||
    final === null
  )
    return;
  if (isMouse) props.preview(final);
  props.commit(final);
}

type AimSession = {
  readonly frame: HTMLElement;
  readonly props: RackViewportProps;
  readonly start: PointerEvent;
  readonly cells: readonly number[];
  readonly column: number;
  readonly isMouse: boolean;
  readonly abort: AbortController;
  readonly enterAim: (nextColumn: number) => void;
  readonly cancel: () => void;
  readonly onDeferClick: (column: number) => void;
};

function previewAim(session: AimSession) {
  const view = session.frame.ownerDocument.defaultView;
  let last: PointerEvent | undefined;
  let handle: number | undefined;
  function paint() {
    handle = undefined;
    if (!last || session.abort.signal.aborted) return;
    session.enterAim(rackColumnAt(session.frame, last) ?? -1);
    last = undefined;
  }
  session.abort.signal.addEventListener(
    'abort',
    () => {
      if (handle !== undefined) view?.cancelAnimationFrame(handle);
      last = undefined;
    },
    { once: true }
  );
  return (event: PointerEvent) => {
    last = event;
    if (view?.requestAnimationFrame)
      handle ??= view.requestAnimationFrame(paint);
    else paint();
  };
}

function bindAimSessionListeners(session: AimSession): void {
  const preview = previewAim(session);
  const options = { signal: session.abort.signal };
  const win = session.isMouse ? session.frame.ownerDocument.defaultView : null;
  let moved = false;
  const onMove = (event: PointerEvent) => {
    if (event.pointerId !== session.start.pointerId) return;
    if (!moved && pointerDragged(session.start, event)) moved = true;
    if (session.isMouse && !moved) return;
    if (verticalSwipe(session.start, event)) {
      session.cancel();
      return;
    }
    preview(event);
  };
  const onUp = (event: PointerEvent) => {
    if (event.pointerId !== session.start.pointerId) return;
    releaseAim({
      frame: session.frame,
      props: session.props,
      start: session.start,
      event,
      cells: session.cells,
      column: session.column,
      isMouse: session.isMouse,
      moved,
      abort: session.abort,
      cancel: session.cancel,
      onDeferClick: session.onDeferClick,
    });
  };
  if (win !== null) {
    win.addEventListener('pointermove', onMove, options);
    win.addEventListener('pointerup', onUp, options);
  } else {
    session.frame.addEventListener('pointermove', onMove, options);
    session.frame.addEventListener('pointerup', onUp, options);
  }
  bindCancellation(session.frame, session.cancel, options);
}

function startAim(
  frame: HTMLElement,
  props: RackViewportProps,
  start: PointerEvent,
  onDeferClick: (column: number) => void
) {
  const isMouse = start.pointerType === 'mouse';
  const column =
    columnFromNode(frame, start.target) ?? rackColumnAt(frame, start);
  if (column === null) return;
  const cells = props.board.cells;
  const abort = new AbortController();
  let aiming = false;
  const enterAim = (nextColumn: number) => {
    if (!aiming) {
      aiming = true;
      setAiming(frame, true);
    }
    props.preview(nextColumn);
  };
  const cancel = () => {
    abort.abort();
    if (!aiming) return;
    aiming = false;
    setAiming(frame, false);
    props.preview(null);
  };
  if (!isMouse) {
    enterAim(column);
    captureColumn(frame, start);
  }
  bindAimSessionListeners({
    frame,
    props,
    start,
    cells,
    column,
    isMouse,
    abort,
    enterAim,
    cancel,
    onDeferClick,
  });
  return cancel;
}

function bindCancellation(
  frame: HTMLElement,
  cancel: () => void,
  options: AddEventListenerOptions
) {
  const win = frame.ownerDocument.defaultView;
  frame.addEventListener('pointercancel', cancel, options);
  frame.addEventListener('lostpointercapture', cancel, options);
  win?.addEventListener('blur', cancel, options);
  win?.addEventListener('pointerdown', cancel, { ...options, capture: true });
  win?.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' || event.composedPath().includes(frame))
        cancel();
    },
    options
  );
}

function bindRack(frame: HTMLElement, props: RackViewportProps) {
  const abort = new AbortController();
  const { signal } = abort;
  let cancel: (() => void) | undefined;
  let deferredColumn: number | null = null;
  frame.addEventListener(
    'pointerdown',
    (event) => {
      deferredColumn = null;
      if (!event.isTrusted || !event.isPrimary || event.button !== 0) return;
      cancel = startAim(frame, props, event, (col) => {
        deferredColumn = col;
      });
    },
    { signal }
  );
  frame.addEventListener(
    'click',
    (event) => {
      if (event.isTrusted && event.detail > 0) {
        const pending = deferredColumn;
        deferredColumn = null;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (pending !== null && props.enabled) props.commit(pending);
      }
    },
    { signal, capture: true }
  );
  return () => {
    deferredColumn = null;
    cancel?.();
    abort.abort();
  };
}

/** The frame around the disc rack that turns a trusted drag into aiming and dropping a disc while enabled. */
export function RackViewport(props: RackViewportProps): JSX.Element {
  const [frame, setFrame] = createSignal<HTMLDivElement>();
  createSteadyEffect(
    () => (props.enabled ? frame() : undefined),
    (element) => (element ? bindRack(element, props) : undefined)
  );
  return (
    <div
      ref={setFrame}
      data-gestures={props.enabled ? 'true' : undefined}
      class={styles['viewport']}
    >
      {props.children}
    </div>
  );
}
