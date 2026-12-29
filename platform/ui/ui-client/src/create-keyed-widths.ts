import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import { type Accessor, createEffect, createSignal } from 'solid-js';
import { whenInPage } from './element-handle';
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
  const active = useScreenActive();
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
  return {
    track: (key) => {
      let tracked: HTMLElement | undefined;
      createEffect(active, (visible) => {
        const el = tracked;
        if (!visible || el === undefined) return undefined;
        keys.set(el, key);
        const stop = whenInPage(el, (view) => {
          observer ??= createFrameResizeObserver(view, (entries) => {
            for (const entry of entries) record(entry.target, entry);
          });
          observer?.observe(el);
          record(el);
          return undefined;
        });
        return () => {
          stop();
          keys.delete(el);
          if (keys.size > 0) observer?.unobserve(el);
          else {
            observer?.disconnect();
            observer = undefined;
          }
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
  const active = useScreenActive();
  const [width, setWidth] = createSignal(0);
  createEffect(
    () => (active() ? el() : null),
    (node) => {
      if (node === null) return undefined;
      const apply = (entry?: ResizeObserverEntry): void => {
        setWidth(Math.floor(entryInlineWidth(node, entry)));
      };
      return whenInPage(node, () => {
        apply();
        return observeElementResize(node, apply);
      });
    }
  );
  return width;
}
