import { createSteadyEffect } from '@platform/clock-client/steady';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import {
  defaultRangeExtractor,
  elementScroll,
  measureElement as measureRow,
  observeElementOffset,
  observeElementRect,
  type Range,
  type VirtualItem,
  Virtualizer,
  type VirtualizerOptions,
} from '@tanstack/virtual-core';
import {
  type Accessor,
  createMemo,
  createSignal,
  merge,
  untrack,
} from 'solid-js';

export type { VirtualItem };

export function useActiveList<
  Props extends { readonly items: readonly unknown[] },
>(props: Props) {
  const active = useScreenActive();
  const items = createMemo<Props['items']>((previous) =>
    active() ? props.items : (previous ?? [])
  );
  return merge(props, {
    get items() {
      return items();
    },
  });
}

export type ListVirtualizerOptions = Pick<
  VirtualizerOptions<HTMLElement, HTMLDivElement>,
  'count' | 'estimateSize' | 'getScrollElement'
> &
  Partial<
    Pick<
      VirtualizerOptions<HTMLElement, HTMLDivElement>,
      | 'overscan'
      | 'gap'
      | 'getItemKey'
      | 'initialRect'
      | 'observeElementRect'
      | 'observeElementOffset'
      | 'scrollMargin'
    >
  >;

export type ListVirtualizer = {
  items: Accessor<readonly VirtualItem[]>;
  totalSize: Accessor<number>;
  measureElement: (element: HTMLDivElement) => void;
  focus: (index: number | null) => void;
};

const measureKeptRow: NonNullable<
  VirtualizerOptions<HTMLElement, HTMLDivElement>['measureElement']
> = (element, entry, instance) => {
  const size = measureRow(element, entry, instance);
  if (size > 0) return size;
  const index = instance.indexFromElement(element);
  const key = instance.options.getItemKey(index);
  return (
    instance.itemSizeCache.get(key) ?? instance.options.estimateSize(index)
  );
};

type FocusedRow = Pick<VirtualItem, 'index' | 'key'>;

function focusIndex(
  options: ListVirtualizerOptions,
  row: FocusedRow | null,
  previous: number | null | undefined
): number | null {
  if (row === null) return null;
  const { key, index } = row;
  const { count, getItemKey } = options;
  if (!getItemKey) return index < count ? index : null;
  const matches = (at: number) => at < count && getItemKey(at) === key;
  if (matches(index)) return index;
  if (previous != null && matches(previous)) return previous;
  for (let i = 0; i < count; i++) {
    if (getItemKey(i) === key) return i;
  }
  return null;
}

function useFocusedRow(options: Accessor<ListVirtualizerOptions>) {
  const [row, setRow] = createSignal<FocusedRow | null>(null);
  let revision = 0;
  const focus = (index: number | null): void => {
    const current = ++revision;
    if (index !== null) {
      setRow({ index, key: options().getItemKey?.(index) ?? index });
      return;
    }
    // A retained row blurs synchronously during a DOM move. Keep it mounted
    // until the handoff completes, including when it is outside overscan.
    queueMicrotask(() => {
      if (revision === current) setRow(null);
    });
  };
  const focused = createMemo<number | null>((previous) =>
    focusIndex(options(), row(), previous)
  );
  return { focused, focus };
}

function includeFocus(index: number | null) {
  return (range: Range) => {
    const visible = defaultRangeExtractor(range);
    if (index !== null && index < range.count && !visible.includes(index)) {
      if (index < range.startIndex) visible.unshift(index);
      else visible.push(index);
    }
    return visible;
  };
}

function measureBeforePaint(
  instance: Virtualizer<HTMLElement, HTMLDivElement>,
  element: HTMLDivElement
): void {
  instance.measureElement(element);
  if (!instance.isScrolling) return;
  const index = instance.indexFromElement(element);
  if (index < 0 || index >= instance.options.count) return;
  if (instance.itemSizeCache.has(instance.options.getItemKey(index))) return;
  instance.resizeItem(index, measureKeptRow(element, undefined, instance));
}

function useListMeasurements(
  instance: Virtualizer<HTMLElement, HTMLDivElement>,
  active: Accessor<boolean>,
  report: () => void
): ListVirtualizer['measureElement'] {
  const pending = new Set<HTMLDivElement>();
  createSteadyEffect(active, (visible) => {
    if (!visible) return undefined;
    const unmount = instance._didMount();
    const resuming = instance.elementsCache.size > 0;
    if (resuming) instance.measureElement(null);
    untrack(() => instance._willUpdate());
    for (const element of pending) {
      if (element.isConnected) instance.measureElement(element);
    }
    pending.clear();
    report();
    if (resuming) {
      queueMicrotask(() => {
        if (instance.scrollElement !== null) instance.measureElement(null);
      });
    }
    return unmount;
  });
  return (element) => {
    if (!element.isConnected) return;
    if (instance.scrollElement === null) pending.add(element);
    else measureBeforePaint(instance, element);
  };
}

const LIST_HABITS = {
  observeElementRect,
  observeElementOffset,
  scrollToFn: elementScroll,
  useAnimationFrameWithResizeObserver: true,
  measureElement: measureKeptRow,
} satisfies Partial<VirtualizerOptions<HTMLElement, HTMLDivElement>>;

function emptyVirtualizer(): Virtualizer<HTMLElement, HTMLDivElement> {
  return new Virtualizer({
    ...LIST_HABITS,
    count: 0,
    estimateSize: () => 0,
    getScrollElement: () => null,
  });
}

export function createListVirtualizer(
  options: Accessor<ListVirtualizerOptions>
): ListVirtualizer {
  const active = useScreenActive();
  const [reports, setReports] = createSignal(0);
  const report = () => setReports((count) => count + 1);
  const base = createMemo(options);
  const { focused, focus } = useFocusedRow(base);
  let deriving = false;
  const resolved = createMemo<VirtualizerOptions<HTMLElement, HTMLDivElement>>(
    () => ({
      ...LIST_HABITS,
      ...base(),
      rangeExtractor: includeFocus(focused()),
      onChange: () => {
        if (!deriving) report();
      },
    })
  );
  const instance = emptyVirtualizer();
  const items = createMemo<readonly VirtualItem[]>(
    (previous) => {
      if (!active()) return previous ?? [];
      reports();
      deriving = true;
      try {
        instance.setOptions(resolved());
        return instance.getVirtualItems();
      } finally {
        deriving = false;
      }
    },
    { equals: false }
  );
  const totalSize = createMemo<number>((previous) => {
    if (!active()) return previous ?? 0;
    items();
    return instance.getTotalSize();
  });
  createSteadyEffect(
    (derived?: number) => {
      items();
      return (derived ?? 0) + 1;
    },
    () => {
      if (instance.scrollElement !== null) instance._willUpdate();
    }
  );
  const measureElement = useListMeasurements(instance, active, report);
  return { items, totalSize, focus, measureElement };
}
