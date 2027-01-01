import { createSteadyEffect } from '@platform/clock-client/steady';
import { createMediaQuery } from '@platform/ui-client/media-query';
import { createFrameResizeObserver } from '@platform/ui-client/observe-element-resize';
import { type Accessor, createMemo, createSignal } from 'solid-js';
import type { WordTileBoardProps } from './index';

const TILE_EDGE = 44;
const TILE_GAP = 1;
const FITTED_PADDING = 20;
const SQUARE_DETAILS = 20;

function fittedEdge(count: number): number {
  return count * TILE_EDGE + (count - 1) * TILE_GAP + FITTED_PADDING;
}

function createTouchPrecision(
  board: WordTileBoardProps,
  viewport: Accessor<HTMLDivElement | undefined>
) {
  const sideways = createMediaQuery(
    '(any-pointer: coarse) and (orientation: landscape)'
  );
  const [needed, setNeeded] = createSignal(false);
  createSteadyEffect(
    () => (sideways() && !board.readOnly ? viewport() : undefined),
    (clip) => {
      const slot = clip?.closest<HTMLElement>(
        '[data-word-tile-workspace][data-task="match"] > *'
      );
      if (!slot) {
        setNeeded(false);
        return undefined;
      }
      const measure = () =>
        setNeeded(
          slot.clientWidth < fittedEdge(board.columnLabels.length) ||
            slot.clientHeight < fittedEdge(board.rowLabels.length) + SQUARE_DETAILS
        );
      measure();
      const view = slot.ownerDocument.defaultView;
      if (!view) return undefined;
      const observer = createFrameResizeObserver(view, measure);
      observer?.observe(slot);
      return () => observer?.disconnect();
    }
  );
  return needed;
}

type Pan = {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
};

export function createWordTileZoom(
  board: WordTileBoardProps,
  viewport: Accessor<HTMLDivElement | undefined>
) {
  const adjustable = createTouchPrecision(board, viewport);
  const [open, setOpen] = createSignal(false);
  const overview = createMemo(() => adjustable() && open());
  let pan: Pan | undefined;
  const zoomHere = () => {
    pan = undefined;
    setOpen(false);
  };
  createSteadyEffect(adjustable, (enabled) => {
    if (!enabled) zoomHere();
  });
  const toggle = () => {
    const clip = viewport();
    if (!clip || !adjustable()) return;
    if (!overview())
      pan = {
        left: clip.scrollLeft,
        top: clip.scrollTop,
        width: clip.clientWidth,
        height: clip.clientHeight,
      };
    setOpen(!overview());
  };
  const restore = () => {
    const previous = pan;
    pan = undefined;
    const clip = viewport();
    return previous && previous.width === clip?.clientWidth &&
      previous.height === clip.clientHeight ? previous : undefined;
  };
  return { adjustable, overview, toggle, zoomHere, restore };
}
