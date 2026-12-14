import { type Accessor, createMemo, createSignal, onCleanup } from 'solid-js';
import { observeElementResize } from './observe-element-resize';

export type PortalHostFrame = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export const ZERO_PORTAL_HOST_FRAME: PortalHostFrame = Object.freeze({
  x: 0,
  y: 0,
  width: 0,
  height: 0,
});

export type LayoutRect = PortalHostFrame;

export function subtractHostOrigin(
  x: number,
  y: number,
  host: PortalHostFrame
): { x: number; y: number } {
  return { x: x - host.x, y: y - host.y };
}

export function windowRectToHostLocal(
  rect: LayoutRect,
  host: PortalHostFrame
): LayoutRect {
  return {
    x: rect.x - host.x,
    y: rect.y - host.y,
    width: rect.width,
    height: rect.height,
  };
}

export function portalHostFramesEqual(
  a: PortalHostFrame,
  b: PortalHostFrame
): boolean {
  return (
    a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
  );
}

export function measureHostFrame(el: Element): PortalHostFrame {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
}

export function createHostFrame(
  host: Accessor<HTMLElement | undefined>
): Accessor<PortalHostFrame> {
  const observe = createMemo(
    () => {
      const el = host();
      if (el === undefined) return undefined;
      const [frame, setFrame] = createSignal(measureHostFrame(el), {
        equals: portalHostFramesEqual,
      });
      onCleanup(observeElementResize(el, () => setFrame(measureHostFrame(el))));
      return frame;
    },
    { lazy: true }
  );
  return () => observe()?.() ?? ZERO_PORTAL_HOST_FRAME;
}
