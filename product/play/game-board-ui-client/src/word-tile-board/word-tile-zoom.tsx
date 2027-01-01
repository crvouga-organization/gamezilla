import { t } from '@lingui/core/macro';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { IconButton } from '@platform/ui-client/icon-button';
import { LayoutGridIcon, Maximize2Icon } from '@platform/ui-client/icons';
import { createMediaQuery } from '@platform/ui-client/media-query';
import { createFrameResizeObserver } from '@platform/ui-client/observe-element-resize';
import { P } from '@platform/ui-client/text';
import { VisuallyHidden } from '@platform/ui-client/visually-hidden';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, Show } from 'solid-js';
import type { WordTileBoardProps } from './index';
import styles from './word-tile-board.module.css';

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
    () =>
      sideways() && !board.readOnly
        ? {
            clip: viewport(),
            width: fittedEdge(board.columnLabels.length),
            height: fittedEdge(board.rowLabels.length) + SQUARE_DETAILS,
          }
        : undefined,
    (size) => {
      const slot = size?.clip?.closest<HTMLElement>(
        '[data-word-tile-workspace][data-task="match"] > *'
      );
      if (!slot || !size) {
        setNeeded(false);
        return undefined;
      }
      const measure = () =>
        setNeeded(
          slot.clientWidth < size.width || slot.clientHeight < size.height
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
  viewport: Accessor<HTMLDivElement | undefined>,
  beside: Accessor<boolean>
) {
  const compact = createMediaQuery('(max-width: 639px)');
  const adjustable = createTouchPrecision(board, viewport);
  const [open, setOpen] = createSignal(false);
  const overview = createMemo(() => adjustable() && open());
  const enlarged = createMemo(
    () =>
      !board.readOnly && !overview() && (compact() || beside() || adjustable())
  );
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
    return previous &&
      previous.width === clip?.clientWidth &&
      previous.height === clip.clientHeight
      ? previous
      : undefined;
  };
  return { enlarged, adjustable, overview, toggle, zoomHere, restore };
}

/** Shows square details or an overview hint and offers a zoom control when the board supports it. */
export function WordTileReadout(props: {
  zoom: ReturnType<typeof createWordTileZoom>;
  label: string;
  detail: string | undefined;
  testId: string;
}): JSX.Element {
  return (
    <div class={styles['readout']}>
      <WordTileSquareDetails
        testId={props.testId}
        label={
          props.zoom.overview()
            ? t`Choose a square to zoom in without placing a tile.`
            : props.label
        }
        detail={props.zoom.overview() ? t`Tap to zoom` : props.detail}
      />
      <Show when={props.zoom.adjustable()}>
        <IconButton
          label={props.zoom.overview() ? t`Enlarge board` : t`Show whole board`}
          size="lg"
          dataSet={{ testid: props.testId + '-zoom' }}
          onClick={props.zoom.toggle}
        >
          <Show when={props.zoom.overview()} fallback={<LayoutGridIcon />}>
            <Maximize2Icon />
          </Show>
        </IconButton>
      </Show>
    </div>
  );
}

/**
 * The chosen square's readout: a short visible line (`h8 · Start · Double
 * word`) when the cell gives one, with the square's whole name kept for
 * assistive technology; otherwise the whole name, shown.
 */
function WordTileSquareDetails(props: {
  testId: string;
  /** The square's whole name, as its button says it. */
  label: string;
  /** The short line shown in its place, when the cell gives one. */
  detail?: string | undefined;
}): JSX.Element {
  return (
    <P
      variant="caption"
      dataSet={{ 'square-details': 'true' }}
      testId={`${props.testId}-square-details`}
    >
      <Show when={props.detail} fallback={props.label}>
        {(detail) => (
          <>
            <span aria-hidden="true">{detail()}</span>
            <VisuallyHidden>{props.label}</VisuallyHidden>
          </>
        )}
      </Show>
    </P>
  );
}
