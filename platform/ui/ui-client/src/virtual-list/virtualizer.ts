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
  onSettled,
  untrack,
} from 'solid-js';

export type { VirtualItem };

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

// Keep the active control mounted when a pointer scrolls the list away from it.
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

export function createListVirtualizer(
  options: Accessor<ListVirtualizerOptions>
): ListVirtualizer {
  const [reports, setReports] = createSignal(0);
  const [focused, focus] = createSignal<number | null>(null);
  // Focus changes must not invalidate the measurement cache for the full list.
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
        if (!deriving) setReports((count) => count + 1);
      },
    })
  );
  const instance = new Virtualizer<HTMLElement, HTMLDivElement>(
    untrack(resolved)
  );
  const items = createMemo(
    (): readonly VirtualItem[] => {
      reports();
      deriving = true;
      try {
        instance.setOptions(resolved());
        instance._willUpdate();
        return instance.getVirtualItems();
      } finally {
        deriving = false;
      }
    },
    { equals: false }
  );
  const totalSize = createMemo(() => {
    items();
    return instance.getTotalSize();
  });
  onSettled(() => {
    const unmount = instance._didMount();
    instance._willUpdate();
    setReports((count) => count + 1);
    return unmount;
  });
  return {
    items,
    totalSize,
    focus,
    measureElement: (element) => {
      instance.measureElement(element);
    },
  };
}
