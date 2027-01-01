import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { componentDataAttrs } from '@platform/ui-shared/component-id';
import type { VirtualListViewport } from '@platform/ui-shared/virtual-list-types';
import type { JSX } from '@solidjs/web';
import {
  observeElementOffset,
  observeElementRect,
} from '@tanstack/virtual-core';
import {
  type Accessor,
  createMemo,
  createSignal,
  Show,
  untrack,
} from 'solid-js';
import { focusedElement, moveFocus } from '../move-focus';
import { useTestViewport } from '../test-viewport/index';
import type { VirtualListPanelPlace } from '../virtual-list/index';
import { VirtualRows } from '../virtual-list/index';
import {
  createListVirtualizer,
  type ListVirtualizer,
  type ListVirtualizerOptions,
  useActiveList,
} from '../virtual-list/virtualizer';

export type InlineVirtualListProps<ItemT> = {
  readonly items: readonly ItemT[];
  /** Stable key per item (row identity + measurement cache). */
  readonly keyExtractor: (item: ItemT, index: number) => string;
  readonly renderItem: (item: ItemT, index: Accessor<number>) => JSX.Element;
  /** Estimated row height in px. Defaults to 56. */
  readonly estimateSize?: number | ((index: number) => number) | undefined;
  /** Rows rendered outside the viewport on each side. Defaults to 6. */
  readonly overscan?: number | undefined;
  /** Draw the rows as one `MenuList`-style panel. */
  readonly panel?: boolean | undefined;
  /** Draw the rows as one panel per group (see `VirtualList`). */
  readonly panelGroups?:
    | ((item: ItemT, index: number) => VirtualListPanelPlace)
    | undefined;
  readonly dataSet?: ComponentDataSet | undefined;
};

const DEFAULT_ESTIMATE = 56;
const DEFAULT_OVERSCAN = 6;
const UNBOUNDED_VIEWPORT: VirtualListViewport = {
  width: 1024,
  height: 1_000_000,
};

const MAX_SCROLLER_DEPTH = 256;

function scrollingAncestor(element: HTMLElement): HTMLElement | null {
  let at = element.parentElement;
  for (let depth = 0; depth < MAX_SCROLLER_DEPTH; depth++) {
    if (at === null) return null;
    const overflow = getComputedStyle(at).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') return at;
    at = at.parentElement;
  }
  return null;
}

function offsetWithin(element: HTMLElement, scroller: HTMLElement): number {
  const top =
    element.getBoundingClientRect().top -
    scroller.getBoundingClientRect().top +
    scroller.scrollTop;
  return Math.max(0, Math.round(top));
}

const FIRST_PASS_VIEWPORT: VirtualListViewport = { width: 414, height: 900 };

function initialViewport(
  testViewport: VirtualListViewport | null
): VirtualListViewport {
  return testViewport ?? FIRST_PASS_VIEWPORT;
}

type Host = {
  element: HTMLDivElement | undefined;
  scroller: HTMLElement | null;
  resolved: boolean;
};

function resolveScroller(host: Host): HTMLElement | null {
  if (host.resolved) return host.scroller;
  const element = host.element;
  if (element === undefined || !element.isConnected) return null;
  host.scroller = scrollingAncestor(element);
  host.resolved = true;
  return host.scroller;
}

function keepRowFocus(host: Host, event: FocusEvent): void {
  const { target, relatedTarget } = event;
  const before = host.scroller;
  if (
    before === null ||
    relatedTarget !== null ||
    !(target instanceof HTMLElement)
  )
    return;
  // Moving a retained subtree blurs its controls during the DOM update.
  queueMicrotask(() => {
    if (before.contains(target) || !host.element?.contains(target)) return;
    const doc = target.ownerDocument;
    const active = focusedElement(doc);
    if (active === doc.body || active === null)
      moveFocus(target, { preventScroll: true });
  });
}

function createPageViewport(host: Host, fallback: VirtualListViewport) {
  const [margin, setMargin] = createSignal(0, { equals: false });
  const observeRect: NonNullable<
    ListVirtualizerOptions['observeElementRect']
  > = (instance, cb) => {
    const { element, scroller } = host;
    if (!element || !scroller) {
      cb(fallback);
      return undefined;
    }
    const measure = () => {
      if (!element.isConnected || scroller !== host.scroller) return;
      if (!scroller.contains(element)) {
        // Drop recycled rows before the new viewport observes the cache.
        instance.measureElement(null);
        host.scroller = scrollingAncestor(element);
      }
      const next = host.scroller;
      const offset = next === null ? 0 : offsetWithin(element, next);
      // An equal margin still needs to move the virtualizer's subscriptions.
      if (scroller !== next || untrack(margin) !== offset) setMargin(offset);
    };
    // The old viewport can report zero before its content observer runs.
    const stop = observeElementRect(instance, (rect) => {
      if (scroller !== host.scroller || !element.isConnected) return;
      if (scroller.contains(element)) cb(rect);
      else measure();
    });
    const content =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(measure);
    content?.observe(scroller.firstElementChild ?? scroller);
    measure();
    return () => {
      stop?.();
      content?.disconnect();
      if (host.scroller === scroller) host.resolved = false;
    };
  };
  return { margin, observeRect };
}

function observePageOffset(
  host: Host,
  margin: Accessor<number>
): NonNullable<ListVirtualizerOptions['observeElementOffset']> {
  let owner: HTMLElement | null = null;
  let top = 0;
  let origin = 0;
  return (instance, cb) => {
    const { scroller } = host;
    if (scroller === null) {
      owner = null;
      top = 0;
      cb(0, false);
      return undefined;
    }
    const next = untrack(margin);
    if (owner !== scroller && top > 0) {
      const offset = top - origin;
      // Only a list at the top of the page or holding focus should move it.
      const focused = host.element?.contains(
        focusedElement(scroller.ownerDocument)
      );
      if (focused || (offset >= 0 && offset < instance.getTotalSize()))
        scroller.scrollTop = Math.max(0, next + offset);
      else if (scroller.scrollTop === 0) scroller.scrollTop = top;
    }
    owner = scroller;
    origin = next;
    top = scroller.scrollTop;
    cb(top, false);
    return observeElementOffset(instance, (position, scrolling) => {
      if (host.scroller !== scroller || !scroller.isConnected) return;
      // The outgoing header can reflow between a scroll and its idle report.
      if (position !== top) {
        top = position;
        origin = instance.options.scrollMargin;
      }
      cb(position, scrolling);
    });
  };
}

type InlineLocal<ItemT> = Pick<
  InlineVirtualListProps<ItemT>,
  'items' | 'keyExtractor' | 'estimateSize' | 'overscan'
>;

function createInlineVirtualizer<ItemT>(
  local: InlineLocal<ItemT>,
  host: Host,
  viewport: ReturnType<typeof createPageViewport>,
  testViewport: VirtualListViewport | null
): ListVirtualizer {
  // Keep the measurement cache when only the scrolling ancestor changes.
  const options = createMemo<ListVirtualizerOptions>(() => {
    const items = local.items;
    const keyOf = local.keyExtractor;
    const sized = local.estimateSize;
    return {
      count: items.length,
      overscan: local.overscan ?? DEFAULT_OVERSCAN,
      getScrollElement: () => {
        const scroller = resolveScroller(host);
        return scroller === null && host.resolved
          ? (host.element ?? null)
          : scroller;
      },
      estimateSize: (index: number): number =>
        typeof sized === 'function'
          ? sized(index)
          : (sized ?? DEFAULT_ESTIMATE),
      getItemKey: (index) => {
        const item = items[index];
        return item === undefined ? index : keyOf(item, index);
      },
      initialRect: untrack(() => initialViewport(testViewport)),
      observeElementRect: viewport.observeRect,
    };
  });
  const observeOffset = observePageOffset(host, viewport.margin);
  return createListVirtualizer(() => ({
    ...options(),
    scrollMargin: viewport.margin(),
    observeElementOffset: observeOffset,
  }));
}

/**
 * `InlineVirtualList` -- a windowed list that scrolls with the page it sits
 * in rather than in a box of its own, for long collections below other
 * content (a profile's activity or friends under its header).
 *
 * Only rows inside the page's viewport (plus overscan) touch the DOM; the
 * list reserves its full estimated height so the page scrollbar and the
 * content after the list stay put. Rows are measured as they appear, so pass
 * an `estimateSize` close to the real row height. Where nothing scrolls
 * (tests without layout) every row is drawn, unless a `TestViewportProvider`
 * fixes the viewport.
 */
export function InlineVirtualList<ItemT>(
  input: InlineVirtualListProps<ItemT>
): JSX.Element {
  const props = useActiveList(input);
  const host: Host = { element: undefined, scroller: null, resolved: false };
  const testViewport = useTestViewport();
  const viewport = createPageViewport(host, testViewport ?? UNBOUNDED_VIEWPORT);
  const virtualizer = createInlineVirtualizer(
    props,
    host,
    viewport,
    testViewport
  );
  return (
    <div
      ref={(el) => {
        host.element = el;
      }}
      onFocusOut={(event) => keepRowFocus(host, event)}
      class="box min-w-0"
      {...componentDataAttrs('InlineVirtualList', props.dataSet)}
    >
      <Show when={props.items.length > 0}>
        <VirtualRows
          virtualizer={virtualizer}
          items={props.items}
          renderItem={props.renderItem}
          panel={props.panel === true}
          panelGroups={props.panelGroups}
          origin={viewport.margin}
        />
      </Show>
    </div>
  );
}
