import type { LayoutRect } from './portal-host-frame';

const DEFAULT_GAP = 6;
const EDGE_MARGIN = 8;

export type FloatingMenuInsets = {
  top: number;
  bottom: number;
};

type FloatingMenuViewport = {
  width: number;
  height: number;
};

export type FloatingMenuPlacement =
  | 'bottom-end'
  | 'bottom-start'
  | 'top-end'
  | 'top-start';

export type ComputeFloatingMenuPositionOptions = {
  anchor: LayoutRect;
  menuHeight: number;
  menuWidth: number;
  insets: FloatingMenuInsets;
  viewport: FloatingMenuViewport;
  placement?: FloatingMenuPlacement | undefined;
  gap?: number | undefined;
};

export type FloatingMenuPosition = { top: number; left: number };

export function floatingMenuBounds(opts: ComputeFloatingMenuPositionOptions) {
  const width = Math.min(
    opts.menuWidth,
    Math.max(0, opts.viewport.width - 2 * EDGE_MARGIN)
  );
  const placed = placeMenu({ ...opts, menuWidth: width });
  const gap = opts.gap ?? DEFAULT_GAP;
  const edge = placed.below
    ? opts.viewport.height - opts.insets.bottom - EDGE_MARGIN
    : opts.anchor.y - gap;
  return {
    top: placed.top,
    left: placed.left,
    width,
    maxHeight: Math.max(0, edge - placed.top),
  };
}

function opensBelow(
  opts: ComputeFloatingMenuPositionOptions,
  preferBelow: boolean,
  gap: number
): boolean {
  const { anchor, menuHeight, insets, viewport } = opts;
  const roomBelow =
    viewport.height -
    insets.bottom -
    EDGE_MARGIN -
    (anchor.y + anchor.height + gap);
  const roomAbove = anchor.y - gap - (insets.top + EDGE_MARGIN);
  const fitsBelow = roomBelow >= menuHeight;
  const fitsAbove = roomAbove >= menuHeight;
  if (!fitsBelow && !fitsAbove) return roomBelow >= roomAbove;
  return preferBelow ? fitsBelow || !fitsAbove : !fitsAbove && fitsBelow;
}

function placeMenu(opts: ComputeFloatingMenuPositionOptions) {
  const { anchor, menuHeight, menuWidth, insets, viewport } = opts;
  const gap = opts.gap ?? DEFAULT_GAP;
  const placement = opts.placement ?? 'bottom-end';
  const below = opensBelow(opts, placement.startsWith('bottom'), gap);
  const alignEnd = placement.endsWith('end');

  const top = below
    ? anchor.y + anchor.height + gap
    : Math.max(insets.top + EDGE_MARGIN, anchor.y - menuHeight - gap);

  let left = alignEnd ? anchor.x + anchor.width - menuWidth : anchor.x;
  left = Math.max(
    EDGE_MARGIN,
    Math.min(left, viewport.width - menuWidth - EDGE_MARGIN)
  );

  return { top, left, below };
}

export function computeFloatingMenuPosition(
  opts: ComputeFloatingMenuPositionOptions
): FloatingMenuPosition {
  const { top, left } = placeMenu(opts);
  return { top, left };
}
