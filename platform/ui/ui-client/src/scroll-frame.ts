import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import type { SurfaceTone } from '@platform/ui-shared/token-names';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal } from 'solid-js';
import type { ContentEdgePadding } from './content-edge-padding/index';
import { resolveFlushEdgeStyles } from './content-edge-padding/index';
import { whenInPage } from './element-handle';
import {
  flexItemClass,
  type RegionKind,
  regionClass,
  spaced,
} from './layout-classes';
import type { FlexItemProps } from './layout-props';
import { createFrameResizeObserver } from './observe-element-resize';
import type { ScreenRefreshHandler } from './pull-to-refresh/index';

export type ScrollMaxHeight = 'sm' | 'md' | 'lg';

type ScrollRole = 'region' | 'group' | 'list' | 'listbox' | 'tablist' | 'tree';

export type ScrollFrameProps = FlexItemProps & {
  /** Cap the scroller height; it scrolls past it. */
  maxHeight?: ScrollMaxHeight | undefined;
  /**
   * Keep the `maxHeight` cap as the height however little the scroller holds,
   * so rows that arrive or leave never move what follows it.
   */
  holdHeight?: boolean | undefined;
  /** What the scroller is: the `canvas` it sits on, a `panel` or a `well`. Default transparent. */
  kind?: RegionKind | undefined;
  /** Fill role. Design-system internals only; screens choose a `kind`. */
  tone?: SurfaceTone | undefined;
  /**
   * When inside a padded shell, cancel edge padding so the scrollbar is flush.
   * Default `true`.
   */
  flushEdge?: boolean | undefined;
  /**
   * With `flushEdge`, re-apply the shell's side padding inside the scroller.
   * `false` lets the rows run edge to edge. Default `true`.
   */
  edgeInset?: boolean | undefined;
  id?: string | undefined;
  role?: ScrollRole | undefined;
  'aria-label'?: string | undefined;
  'aria-labelledby'?: string | undefined;
  /** `0` makes a scroll region reachable by keyboard. */
  tabIndex?: number | undefined;
  onScroll?: JSX.EventHandler<HTMLDivElement, Event> | undefined;
  onKeyDown?: JSX.EventHandler<HTMLDivElement, KeyboardEvent> | undefined;
  /** Pull-to-refresh handler for vertical scrollers. Omit to disable. */
  onRefresh?: ScreenRefreshHandler | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-testid`, …). */
  dataSet?: ComponentDataSet | undefined;
  /** Scroller element ref (call `scrollTo` / read `scrollTop`). */
  ref?: ((el: HTMLDivElement) => void) | undefined;
};

const MAX_HEIGHT: Readonly<Record<ScrollMaxHeight, string>> = {
  sm: 'max-h-48',
  md: 'max-h-90',
  lg: 'max-h-120',
};

const HELD_HEIGHT: Readonly<Record<ScrollMaxHeight, string>> = {
  sm: 'h-48 shrink-0',
  md: 'h-90 shrink-0',
  lg: 'h-120 shrink-0',
};

function heightClass(frame: ScrollFrameProps): string | undefined {
  if (frame.maxHeight === undefined) return undefined;
  const heights = frame.holdHeight === true ? HELD_HEIGHT : MAX_HEIGHT;
  return heights[frame.maxHeight];
}

export function scrollFrameClass(frame: ScrollFrameProps): string {
  return spaced([
    flexItemClass(frame),
    heightClass(frame),
    regionClass(frame.kind, frame.tone),
  ]);
}

export function scrollFlush(
  edge: ContentEdgePadding | null,
  frame: ScrollFrameProps
): {
  contentClass: string | undefined;
  wrapperClass: string | undefined;
  wrapperStyle: JSX.CSSProperties | undefined;
} {
  const flush = resolveFlushEdgeStyles(edge, {
    flushEdge: frame.flushEdge ?? true,
    inset: frame.edgeInset ?? true,
  });
  return {
    contentClass: flush.contentClass,
    wrapperClass:
      flush.wrapperClass === undefined
        ? undefined
        : spaced([
            flush.wrapperClass,
            frame.grow === true ? 'flex-1 min-h-0' : undefined,
          ]),
    wrapperStyle: flush.contentStyle,
  };
}

export function scrollHandlers(frame: ScrollFrameProps): {
  onScroll: JSX.EventHandler<HTMLDivElement, Event>;
  onKeyDown: JSX.EventHandler<HTMLDivElement, KeyboardEvent>;
} {
  return {
    onScroll: (event) => frame.onScroll?.(event),
    onKeyDown: (event) => frame.onKeyDown?.(event),
  };
}

function overflowing(element: HTMLElement, view: Window) {
  const x = element.scrollWidth > element.clientWidth;
  const y = element.scrollHeight > element.clientHeight;
  if (!x && !y) return false;
  const style = view.getComputedStyle(element);
  return (
    (x && /^(auto|scroll)$/.test(style.overflowX)) ||
    (y && /^(auto|scroll)$/.test(style.overflowY))
  );
}

function watchOverflow(
  element: HTMLElement,
  view: Window,
  apply: (scrolls: boolean) => void,
  onResize: (() => void) | undefined
): (() => void) | undefined {
  const observer = createFrameResizeObserver(view, (entries) => {
    if (onResize && entries.some((entry) => entry.target === element))
      onResize();
    apply(overflowing(element, view));
  });
  if (!observer) {
    apply(true);
    return undefined;
  }
  observer.observe(element);
  for (const item of element.children) observer.observe(item);
  return () => observer.disconnect();
}

export function createScrollStop(
  onResize?: () => void,
  enabled?: () => boolean
) {
  const active = useScreenActive();
  const [target, ref] = createSignal<HTMLElement>();
  const [tabIndex, setTabIndex] = createSignal<0>();
  createEffect(
    () => (active() && (enabled?.() ?? true) ? target() : undefined),
    (element) => {
      if (!element) return undefined;
      return whenInPage(element, (view) =>
        watchOverflow(
          element,
          view,
          (scrolls) => setTabIndex(scrolls ? 0 : undefined),
          onResize
        )
      );
    }
  );
  return { ref, tabIndex };
}
