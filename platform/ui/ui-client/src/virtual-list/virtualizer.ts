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
  createEffect,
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
  createEffect(active, (visible) => {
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

export function createListVirtualizer(
  options: Accessor<ListVirtualizerOptions>
): ListVirtualizer {
  const active = useScreenActive();
  const [reports, setReports] = createSignal(0);
  const report = () => setReports((count) => count + 1);
  const [focused, focus] = createSignal<number | null>(null);
  const base = createMemo(options);
  let deriving = false;
  const resolved = createMemo<VirtualizerOptions<HTMLElement, HTMLDivElement>>(
    () => ({
      observeElementRect,
      observeElementOffset,
      scrollToFn: elementScroll,
      useAnimationFrameWithResizeObserver: true,
      measureElement: measureKeptRow,
      ...base(),
      rangeExtractor: includeFocus(focused()),
      onChange: () => {
        if (!deriving) report();
      },
    })
  );
  const instance = new Virtualizer<HTMLElement, HTMLDivElement>(
    untrack(resolved)
  );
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
  createEffect(items, () => {
    if (instance.scrollElement !== null) instance._willUpdate();
  });
  const measureElement = useListMeasurements(instance, active, report);
  return { items, totalSize, focus, measureElement };
}
