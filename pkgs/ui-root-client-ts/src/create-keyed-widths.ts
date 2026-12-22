import {
  type Accessor,
  createEffect,
  createSignal,
  onCleanup,
  onSettled,
} from 'solid-js';
import {
  createFrameResizeObserver,
  observeElementResize,
} from './observe-element-resize';

export type KeyedWidths = {
  track: (key: string) => (el: HTMLElement) => void;
  width: (key: string) => number | undefined;
};

function entryInlineWidth(el: Element, entry?: ResizeObserverEntry): number {
  const border = entry?.borderBoxSize[0]?.inlineSize;
  if (border !== undefined && border > 0) return border;
  const content = entry?.contentRect.width;
  if (content !== undefined && content > 0) return content;
  return el.getBoundingClientRect().width;
}

export function createKeyedWidths(): KeyedWidths {
  const [widths, setWidths] = createSignal<ReadonlyMap<string, number>>(
    new Map()
  );
  const keys = new Map<Element, string>();
  const record = (el: Element, entry?: ResizeObserverEntry): void => {
    const key = keys.get(el);
    if (key === undefined) return;
    const next = Math.ceil(entryInlineWidth(el, entry));
    if (next <= 0) return;
    setWidths((prev) => {
      if (prev.get(key) === next) return prev;
      const copy = new Map(prev);
      copy.set(key, next);
      return copy;
    });
  };
  let observer: ReturnType<typeof createFrameResizeObserver>;
  onCleanup(() => observer?.disconnect());
  return {
    track: (key) => {
      let tracked: HTMLElement | undefined;
      onSettled(() => {
        const el = tracked;
        if (el === undefined) return undefined;
        keys.set(el, key);
        const view = el.ownerDocument.defaultView;
        if (observer === undefined && view !== null) {
          observer = createFrameResizeObserver(view, (entries) => {
            for (const entry of entries) record(entry.target, entry);
          });
        }
        observer?.observe(el);
        record(el);
        return () => {
          observer?.unobserve(el);
          keys.delete(el);
        };
      });
      return (el) => {
        tracked = el;
      };
    },
    width: (key) => widths().get(key),
  };
}

export function createElementWidth(
  el: Accessor<HTMLElement | null>
): Accessor<number> {
  const [width, setWidth] = createSignal(0);
  createEffect(el, (node) => {
    if (node === null) return undefined;
    const apply = (entry?: ResizeObserverEntry): void => {
      setWidth(Math.floor(entryInlineWidth(node, entry)));
    };
    apply();
    return observeElementResize(node, apply);
  });
  return width;
}
