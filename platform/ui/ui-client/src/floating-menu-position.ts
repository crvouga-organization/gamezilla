import type { FloatingMenuContent } from './floating-menu-content';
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
  const { top, left, edge } = placeMenu({ ...opts, menuWidth: width });
  return { top, left, width, maxHeight: Math.max(0, edge - top) };
}

function placeMenu(opts: ComputeFloatingMenuPositionOptions) {
  const { anchor, menuHeight, menuWidth, insets, viewport } = opts;
  const gap = opts.gap ?? DEFAULT_GAP;
  const placement = opts.placement ?? 'bottom-end';
  const floor = viewport.height - insets.bottom - EDGE_MARGIN;
  const ceiling = insets.top + EDGE_MARGIN;
  const belowTop = anchor.y + anchor.height + gap;
  const aboveEdge = anchor.y - gap;
  const fitsBelow = floor - belowTop >= menuHeight;
  const fitsAbove = aboveEdge - ceiling >= menuHeight;
  const below =
    fitsBelow === fitsAbove
      ? fitsBelow
        ? placement.startsWith('bottom')
        : floor - belowTop >= aboveEdge - ceiling
      : fitsBelow;

  const anchored = placement.endsWith('end')
    ? anchor.x + anchor.width - menuWidth
    : anchor.x;
  const left = Math.max(
    EDGE_MARGIN,
    Math.min(anchored, viewport.width - menuWidth - EDGE_MARGIN)
  );
  return below
    ? { top: belowTop, left, edge: floor }
    : { top: Math.max(ceiling, aboveEdge - menuHeight), left, edge: aboveEdge };
}

type MeasuredPanel = {
  readonly offsetHeight: number;
  readonly clientHeight: number;
  readonly scrollHeight: number;
};

export function naturalPanelHeight(panel: MeasuredPanel): number {
  const borders = Math.max(0, panel.offsetHeight - panel.clientHeight);
  return Math.max(panel.offsetHeight, panel.scrollHeight + borders);
}

export function computeFloatingMenuPosition(
  opts: ComputeFloatingMenuPositionOptions
): FloatingMenuPosition {
  const { top, left } = placeMenu(opts);
  return { top, left };
}

const PANEL_VERTICAL_INSET = 16;
const HEADER_BLOCK_HEIGHT = 64;
const HEADER_WITH_AVATAR_BLOCK_HEIGHT = 72;
const ITEM_ROW_HEIGHT = 44;
const DIVIDER_ROW_HEIGHT = 10;

export function estimateFloatingMenuHeight(
  content: FloatingMenuContent
): number {
  let h = PANEL_VERTICAL_INSET;
  if (content.header !== undefined) {
    h +=
      content.header.avatar !== undefined
        ? HEADER_WITH_AVATAR_BLOCK_HEIGHT
        : HEADER_BLOCK_HEIGHT;
  }
  for (const row of content.rows) {
    if (row.type === 'divider') {
      h += DIVIDER_ROW_HEIGHT;
      continue;
    }
    h += ITEM_ROW_HEIGHT;
  }
  return h;
}
