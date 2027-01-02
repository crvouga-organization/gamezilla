import {
  createFrameResizeObserver,
  settleBeforePaint,
} from '@platform/ui-client/observe-element-resize';

function playingSurface(region: HTMLElement): HTMLElement | undefined {
  const surfaces = region.querySelectorAll<HTMLElement>('[data-game-surface]');
  return Array.from(surfaces).find((surface) => surface.offsetHeight > 0);
}

function turnRoom(information: HTMLElement, height: number) {
  const status = information.querySelector<HTMLElement>(
    ':scope > [data-stage-status]:not([data-has-result])'
  );
  if (
    !status ||
    information.hasAttribute('data-has-history') ||
    information.querySelector(
      'button, a[href], input, select, [role="button"], [role="alert"], [data-turn-pill-line="detail"], [data-turn-pill-trailing]'
    ) ||
    !status.querySelector(
      '[data-turn-pill][data-tone="neutral"][data-look="plain"][data-emphasis="yours"]'
    )
  )
    return undefined;
  const room = information.getBoundingClientRect();
  const prompt = status.getBoundingClientRect();
  if (!room.width || !room.height || !prompt.height) return undefined;
  const top = room.bottom - prompt.bottom >= height ? prompt.bottom : room.top;
  return { left: room.left, top, width: room.width, height: room.bottom - top };
}

function useTurnRoom(
  information: HTMLElement,
  frame: DOMRect,
  line: HTMLElement,
  height: number
): boolean {
  const room = turnRoom(information, height);
  if (!room) return false;
  line.style.setProperty('--turn-left', `${room.left - frame.left}px`);
  line.style.setProperty('--turn-top', `${room.top - frame.top}px`);
  line.style.setProperty('--turn-width', `${room.width}px`);
  line.style.setProperty('--turn-height', `${room.height}px`);
  line.dataset['edge'] = 'turn';
  if (line.scrollHeight > line.clientHeight + 1) line.tabIndex = 0;
  return true;
}

function preferTop(
  board: DOMRect,
  pressed: number | null,
  { above, below, height }: { above: number; below: number; height: number }
): boolean {
  const fitsAbove = height > 0 && above >= height;
  const fitsBelow = height > 0 && below >= height;
  if (fitsAbove !== fitsBelow) return fitsAbove;
  return (
    pressed !== null &&
    pressed > board.top + board.height / 2 &&
    pressed <= board.bottom
  );
}

function placeFeedback(
  region: HTMLElement,
  line: HTMLElement,
  pressed: number | null,
  information: HTMLElement | null
): void {
  if (line.dataset['edge'] === 'turn') {
    line.removeAttribute('data-edge');
    line.removeAttribute('tabindex');
  }
  const surface = playingSurface(region);
  if (!surface) return;
  const frame = region.getBoundingClientRect();
  const board = surface.getBoundingClientRect();
  const above = board.top - frame.top;
  const below = frame.bottom - board.bottom;
  const height = line.getBoundingClientRect().height;
  if (
    information &&
    height > 0 &&
    height > Math.max(above, below) &&
    useTurnRoom(information, frame, line, height)
  )
    return;
  const top = preferTop(board, pressed, { above, below, height });
  const inset = (top ? above : below) - height;
  line.dataset['edge'] = top ? 'top' : 'bottom';
  line.style.setProperty(
    '--feedback-inset',
    `${Math.max(0, Math.floor(inset))}px`
  );
}

export function followFeedback(line: HTMLElement, pressed: number | null) {
  const region = line.parentElement;
  const view = line.ownerDocument.defaultView;
  if (!region || !view) return undefined;
  const information = line.querySelector(':scope > [role="alert"]')
    ? (region.parentElement?.querySelector<HTMLElement>(
        ':scope > [data-game-information]'
      ) ?? null)
    : null;
  const place = () => placeFeedback(region, line, pressed, information);
  place();
  const cancelSettle = settleBeforePaint(
    view,
    () => {
      place();
      return 0;
    },
    { after: true, passes: 1 }
  );
  const observer = createFrameResizeObserver(view, place);
  observer?.observe(region);
  observer?.observe(line);
  if (region.firstElementChild) observer?.observe(region.firstElementChild);
  if (line.firstElementChild) observer?.observe(line.firstElementChild);
  const changes = information ? new MutationObserver(place) : undefined;
  if (information) {
    observer?.observe(information);
    changes?.observe(information, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        'data-emphasis',
        'data-look',
        'data-tone',
        'data-has-result',
        'data-has-history',
      ],
    });
  }
  return () => {
    cancelSettle();
    observer?.disconnect();
    changes?.disconnect();
  };
}
