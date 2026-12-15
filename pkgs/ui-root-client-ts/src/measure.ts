import { type Accessor, createEffect, createSignal } from 'solid-js';
import type { ElementHandle } from './element-handle';
import { createElementHandle } from './element-handle';
import { observeElementResize } from './observe-element-resize';

export type MeasureTarget = ElementHandle<'measure'>;

export type Measure = {
  readonly target: MeasureTarget;
  readonly width: Accessor<number>;
  readonly height: Accessor<number>;
};

export const ELEMENT_LAYOUT_EVENT = 'ui-testing:element-layout';

function readEntryBox(
  element: HTMLElement,
  entry?: ResizeObserverEntry
): { readonly width: number; readonly height: number } {
  const border = entry?.borderBoxSize[0];
  if (border !== undefined && (border.inlineSize > 0 || border.blockSize > 0)) {
    return {
      width: Math.floor(border.inlineSize),
      height: Math.floor(border.blockSize),
    };
  }
  const rect = element.getBoundingClientRect();
  return {
    width: Math.floor(rect.width),
    height: Math.floor(rect.height),
  };
}

export function createMeasure(
  initial: 'immediate' | 'resize' = 'immediate'
): Measure {
  const source = createElementHandle<'measure'>();
  const [width, setWidth] = createSignal(0);
  const [height, setHeight] = createSignal(0);
  createEffect(source.element, (element) => {
    if (element === undefined) return undefined;
    const apply = (entry?: ResizeObserverEntry): void => {
      const box = readEntryBox(element, entry);
      setWidth(box.width);
      setHeight(box.height);
    };
    const onLayout = (): void => apply();
    if (initial === 'immediate' || typeof ResizeObserver === 'undefined')
      apply();
    element.addEventListener(ELEMENT_LAYOUT_EVENT, onLayout);
    const stop = observeElementResize(element, apply);
    return () => {
      element.removeEventListener(ELEMENT_LAYOUT_EVENT, onLayout);
      stop();
    };
  });
  return { target: source.handle, width, height };
}
