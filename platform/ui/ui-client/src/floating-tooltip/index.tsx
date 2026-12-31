import { createSteadyEffect } from '@platform/clock-client/steady';
import { type JSX, Portal } from '@solidjs/web';
import { createSignal } from 'solid-js';
import {
  cancelFrameBatch,
  observeElementResize,
  scheduleFrameBatch,
} from '../observe-element-resize';
import {
  useContainedPortalHost,
  useOverlayPortalHostFrame,
} from '../overlay-portal/index';
import { useThemeLayout } from '../theme-context/index';
import type { TooltipPlacement } from '../tooltip/index';
import styles from '../tooltip/tooltip.module.css';

const gap = 10;

function placeAbove(
  rect: DOMRect,
  size: DOMRect,
  boundsHeight: number,
  placement: TooltipPlacement
) {
  const roomAbove = rect.top - 8;
  const roomBelow = boundsHeight - rect.bottom - 8;
  return placement.startsWith('top')
    ? roomAbove >= size.height + gap || roomAbove > roomBelow
    : roomBelow < size.height + gap && roomAbove > roomBelow;
}

function relativeRect(rect: DOMRect, frame: { x: number; y: number }) {
  return new DOMRect(
    rect.left - frame.x,
    rect.top - frame.y,
    rect.width,
    rect.height
  );
}

function computeTooltipPosition(args: {
  readonly rect: DOMRect;
  readonly size: DOMRect;
  readonly placement: TooltipPlacement;
  readonly boundsWidth: number;
  readonly boundsHeight: number;
}) {
  const { rect, size, placement, boundsWidth, boundsHeight } = args;
  const above = placeAbove(rect, size, boundsHeight, placement);
  let side = above ? 'top' : 'bottom';
  let left = rect.left + (rect.width - size.width) / 2;
  if (placement.endsWith('-start')) left = rect.left;
  if (placement.endsWith('-end')) left = rect.right - size.width;
  let top = above ? rect.top - size.height - gap : rect.bottom + gap;
  if (
    placement === 'left' &&
    Math.max(rect.left, boundsWidth - rect.right) >= size.width + gap + 8
  ) {
    side = rect.left >= size.width + gap + 8 ? 'left' : 'right';
    left = side === 'left' ? rect.left - size.width - gap : rect.right + gap;
    top = rect.top + (rect.height - size.height) / 2;
  }
  const x = Math.max(8, Math.min(left, boundsWidth - size.width - 8));
  const y = Math.max(8, Math.min(top, boundsHeight - size.height - 8));
  return {
    side,
    style: {
      translate: `${x}px ${y}px`,
      '--tip-x': `${rect.left + rect.width / 2 - x}px`,
      '--tip-y': `${rect.top + rect.height / 2 - y}px`,
    },
  };
}

const ANCHOR_MOVES = ['scroll', 'transitionend', 'animationend'] as const;

function scheduleTooltipPosition(args: {
  readonly anchor: HTMLElement | undefined;
  readonly moves: ParentNode | undefined;
  readonly immediate: boolean;
  readonly bubble: HTMLElement | undefined;
  readonly update: () => void;
}): () => void {
  const { anchor, moves, immediate, update, bubble } = args;
  const view = anchor?.ownerDocument.defaultView ?? null;
  let scheduled = false;
  const flush = () => {
    scheduled = false;
    update();
  };
  const schedule = () => {
    if (view === null || typeof view.requestAnimationFrame !== 'function') {
      update();
      return;
    }
    if (scheduled) return;
    scheduled = true;
    scheduleFrameBatch(view, flush, 'read');
  };
  if (immediate) update();
  else schedule();
  const stops = [anchor, bubble].map((element) =>
    element ? observeElementResize(element, schedule) : undefined
  );
  for (const move of ANCHOR_MOVES)
    moves?.addEventListener(move, schedule, true);
  return () => {
    for (const stop of stops) stop?.();
    if (scheduled && view !== null) cancelFrameBatch(view, flush);
    scheduled = false;
    for (const move of ANCHOR_MOVES)
      moves?.removeEventListener(move, schedule, true);
  };
}

function useFloatingTooltipPosition(args: {
  readonly visible: () => boolean;
  readonly anchor: () => HTMLElement | undefined;
  readonly placement: () => TooltipPlacement;
  readonly bubble: () => HTMLDivElement | undefined;
}) {
  const containedPortalHost = useContainedPortalHost();
  const hostFrame = useOverlayPortalHostFrame();
  const { layout } = useThemeLayout();
  const [position, setPosition] =
    createSignal<ReturnType<typeof computeTooltipPosition>>();
  let positioned = false;
  const shown = () =>
    args.visible()
      ? {
          anchor: args.anchor(),
          placement: args.placement(),
          contained: containedPortalHost(),
          frame: hostFrame(),
          viewport: layout(),
        }
      : undefined;
  createSteadyEffect(shown, (tip) => {
    if (tip === undefined) {
      positioned = false;
      return undefined;
    }
    const { anchor, placement, contained, frame, viewport } = tip;
    const boundsWidth =
      contained !== undefined && frame.width > 0 ? frame.width : viewport.width;
    const boundsHeight =
      contained !== undefined && frame.height > 0
        ? frame.height
        : viewport.height;
    return scheduleTooltipPosition({
      anchor,
      moves: contained?.parentElement ?? anchor?.ownerDocument,
      immediate: !positioned,
      bubble: args.bubble(),
      update: () => {
        const rect = anchor?.getBoundingClientRect();
        const el = args.bubble();
        if (!rect || !el) return;
        positioned = true;
        setPosition(
          computeTooltipPosition({
            rect: contained ? relativeRect(rect, frame) : rect,
            size: el.getBoundingClientRect(),
            placement,
            boundsWidth,
            boundsHeight,
          })
        );
      },
    });
  });
  return position;
}

/**
 * Portal bubble anchored to a host element. Tooltip owns visibility and accessible association; position follows scrolling, resizing and ended motion of the host, and listeners are cleaned up on disposal.
 */
export function FloatingTooltip(props: {
  anchor: () => HTMLElement | undefined;
  visible: () => boolean;
  placement: () => TooltipPlacement;
  children: JSX.Element;
}) {
  const containedPortalHost = useContainedPortalHost();
  let bubble: HTMLDivElement | undefined;
  const position = useFloatingTooltipPosition({
    visible: () => props.visible(),
    anchor: () => props.anchor(),
    placement: () => props.placement(),
    bubble: () => bubble,
  });
  return (
    <Portal mount={containedPortalHost() ?? document.body}>
      <div
        ref={bubble}
        class={[
          'box fixed left-0 top-0 pointer-events-none w-max max-w-full',
          { [styles['floating-layer'] ?? '']: true },
        ]}
        data-side={position()?.side}
        style={position()?.style}
        data-component="FloatingTooltip"
      >
        {props.children}
      </div>
    </Portal>
  );
}
