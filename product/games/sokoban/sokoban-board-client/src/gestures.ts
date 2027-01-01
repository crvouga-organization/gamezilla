import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import { createSteadyEffect } from '@platform/clock-client/steady';
import {
  type TileBoardDirection,
  tileBoardSwipe,
} from '@product/game-board-ui-client/tile-board';
import { createSignal } from 'solid-js';

type Play = {
  puzzle: () => object;
  revision?: () => number;
  columns: () => number;
  rows: () => number;
  step: (direction: TileBoardDirection) => void;
  drag?: (from: number, to: number) => boolean;
  tap: (index: number) => void;
};

type Contact = {
  id: number;
  x: number;
  y: number;
  dragged: boolean;
  square: number | null;
  insideBoard: boolean;
};

const INTERACTIVE_TARGET =
  'button, a[href], input, select, textarea, [role="button"], [role="link"], [role="dialog"], [tabindex]:not([tabindex="-1"])';

function pressedSquare(event: PointerEvent): number | null {
  const pressed = event.target;
  if (!(pressed instanceof Element)) return null;
  const square = pressed.closest('[data-square]')?.getAttribute('data-square');
  return square === undefined || square === null ? null : Number(square);
}

function squareUnder(
  board: HTMLElement,
  play: Play,
  point: { clientX: number; clientY: number }
) {
  const box = board.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) return null;
  const x = (point.clientX - box.left) / box.width;
  const y = (point.clientY - box.top) / box.height;
  if (!(x >= 0 && x < 1 && y >= 0 && y < 1)) return null;
  return (
    Math.floor(y * play.rows()) * play.columns() +
    Math.floor(x * play.columns())
  );
}
function draggedCrate(
  start: Contact,
  event: PointerEvent,
  board: HTMLElement,
  play: Play
) {
  if (!play.drag || !start.insideBoard) return false;
  const from = squareUnder(board, play, { clientX: start.x, clientY: start.y });
  const to = squareUnder(board, play, event);
  return from !== null && to !== null && from !== to && play.drag(from, to);
}

function isEmptyInfoAboveBoard(
  target: Element,
  stage: HTMLElement,
  region: HTMLElement
): boolean {
  const info = target.closest<HTMLElement>('[data-game-information]');
  if (!info || !stage.contains(info)) return false;
  if (
    info.hasAttribute('data-has-status') ||
    info.hasAttribute('data-has-history')
  )
    return false;
  const infoRect = info.getBoundingClientRect();
  const regionRect = region.getBoundingClientRect();
  if (infoRect.width === 0 || regionRect.width === 0) return true;
  return (
    infoRect.bottom <= regionRect.top + 2 &&
    infoRect.left < regionRect.right &&
    infoRect.right > regionRect.left
  );
}

type GestureSurface = {
  readonly board: HTMLElement;
  readonly surface: HTMLElement;
  readonly region: HTMLElement | null;
  readonly stage: HTMLElement | null;
};

function resolveSurface(board: HTMLElement): GestureSurface {
  const region = board.closest<HTMLElement>('[data-game-board]');
  const stage = region?.closest<HTMLElement>('[data-game-board-stage]') ?? null;
  return { board, surface: stage ?? region ?? board, region, stage };
}

function pointerZone(
  event: PointerEvent,
  host: GestureSurface
): 'board' | 'surround' | null {
  const target = event.target;
  if (!(target instanceof Element)) return null;
  if (host.board.contains(target)) return 'board';
  if (host.board.dataset['interactive'] !== 'true') return null;
  if (target.closest(INTERACTIVE_TARGET) !== null) return null;
  if (target.closest('[data-component="GameStageOverlayFrame"]') !== null)
    return null;
  if (host.region?.contains(target)) return 'surround';
  if (
    host.stage &&
    host.region &&
    isEmptyInfoAboveBoard(target, host.stage, host.region)
  )
    return 'surround';
  return null;
}

function finishGesture(
  start: Contact,
  event: PointerEvent,
  board: HTMLElement,
  play: Play
) {
  const dx = event.clientX - start.x;
  const dy = event.clientY - start.y;
  const direction = tileBoardSwipe(dx, dy);
  if (direction && draggedCrate(start, event, board, play)) return;
  if (direction) return play.step(direction);
  if (!start.insideBoard || start.dragged || Math.hypot(dx, dy) >= 8) return;
  const at = start.square ?? squareUnder(board, play, event);
  if (at !== null) play.tap(at);
}

function bindInput(host: GestureSurface, play: Play) {
  const pointers = new Set<number>();
  let contact: Contact | undefined;
  function abandon() {
    contact = undefined;
    delete host.board.dataset['swipe'];
  }
  function reset() {
    abandon();
    pointers.clear();
  }
  function register(event: PointerEvent) {
    pointers.add(event.pointerId);
    if (pointers.size > 1) abandon();
  }
  function unregister(event: PointerEvent) {
    pointers.delete(event.pointerId);
  }
  function down(event: PointerEvent) {
    if (event.button !== 0 || pointers.size > 1) return;
    const zone = pointerZone(event, host);
    if (zone === null) return;
    contact = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      dragged: false,
      square: zone === 'board' ? pressedSquare(event) : null,
      insideBoard: zone === 'board',
    };
    host.surface.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent) {
    if (!contact || contact.id !== event.pointerId) return;
    const dx = event.clientX - contact.x;
    const dy = event.clientY - contact.y;
    contact.dragged ||= Math.hypot(dx, dy) >= 8;
    const direction = tileBoardSwipe(dx, dy);
    if (!direction) delete host.board.dataset['swipe'];
    else if (direction !== host.board.dataset['swipe'])
      host.board.dataset['swipe'] = direction;
  }
  function release(event: PointerEvent) {
    const start = contact;
    if (!start || start.id !== event.pointerId) return;
    abandon();
    if (host.surface.hasPointerCapture(event.pointerId))
      host.surface.releasePointerCapture(event.pointerId);
    finishGesture(start, event, host.board, play);
  }
  function cancel(event: PointerEvent) {
    if (contact?.id === event.pointerId) abandon();
  }
  return { register, unregister, down, move, release, cancel, reset, abandon };
}

export function useWarehouseGestures(play: Play) {
  const [board, setBoard] = createSignal<HTMLElement>();
  let input: ReturnType<typeof bindInput> | undefined;
  if (play.revision) createSteadyEffect(play.revision, () => input?.abandon());
  createSteadyEffect(play.puzzle, () => input?.abandon());
  createSteadyEffect(
    () => [play.columns(), play.rows()] as const,
    () => input?.abandon()
  );
  createSteadyEffect(board, (element) => {
    if (!element) return;
    const host = resolveSurface(element);
    const active = bindInput(host, play);
    input = active;
    const abort = new AbortController();
    const options = { signal: abort.signal };
    const capture = { ...options, capture: true };
    const doc = element.ownerDocument;
    doc.addEventListener('pointerdown', active.register, capture);
    doc.addEventListener('pointerup', active.unregister, capture);
    doc.addEventListener('pointercancel', active.unregister, capture);
    webPageLifecycle(doc).onVisibility(() => active.reset(), options);
    doc.defaultView?.addEventListener('blur', active.reset, options);
    doc.defaultView?.addEventListener('resize', active.reset, options);
    host.surface.addEventListener('pointerdown', active.down, options);
    host.surface.addEventListener('pointermove', active.move, options);
    element.addEventListener(
      'touchmove',
      (event) => {
        if (
          event.cancelable &&
          event.touches.length === 1 &&
          element.dataset['interactive'] === 'true' &&
          element.hasAttribute('data-swipe')
        )
          event.preventDefault();
      },
      { ...options, passive: false }
    );
    host.surface.addEventListener('pointerup', active.release, options);
    host.surface.addEventListener('pointercancel', active.cancel, options);
    host.surface.addEventListener('lostpointercapture', active.cancel, options);
    host.surface.addEventListener('contextmenu', active.abandon, options);
    return () => {
      active.reset();
      abort.abort();
      if (input === active) input = undefined;
    };
  });
  return { bind: setBoard };
}
