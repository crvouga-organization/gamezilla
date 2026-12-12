import {
  createFitObserver,
  settleBeforePaint,
} from '@pkgs/ui-root-client-ts/observe-element-resize';
import { type Accessor, createEffect } from 'solid-js';

type ElementRef = Accessor<HTMLElement | undefined>;

export function compositeScale(
  width: number,
  height: number,
  contentWidth: number,
  contentHeight: number
): number {
  if (width <= 0 || height <= 0) return 1;
  return Math.min(
    1,
    contentHeight > height ? (height - 1) / contentHeight : 1,
    contentWidth > width ? (width - 1) / contentWidth : 1
  );
}

function fitContents(box: HTMLElement, content: HTMLElement) {
  let width = 0;
  let height = 0;
  let scale = 1;
  return () => {
    if (width !== box.clientWidth || height !== box.clientHeight) {
      width = box.clientWidth;
      height = box.clientHeight;
      scale = 1;
      content.style.removeProperty('zoom');
      content.style.removeProperty('width');
    }
    if (box.scrollHeight <= height && box.scrollWidth <= width) return scale;
    const next = compositeScale(
      width,
      height,
      content.scrollWidth,
      content.scrollHeight
    );
    if (next > 0 && next < scale) {
      scale = next;
      content.style.width = `${width}px`;
      content.style.zoom = String(next);
    }
    return scale;
  };
}

export function createCompositeFit(region: ElementRef, board: ElementRef) {
  createEffect(
    () => [region(), board()] as const,
    ([box, content]) => {
      const view = box?.ownerDocument.defaultView;
      if (!view || !content || !box.closest('[data-game-fixed]'))
        return undefined;
      const read = fitContents(box, content);
      const stop = settleBeforePaint(view, read);
      const observer = createFitObserver(view, read);
      for (const element of [box, content, ...content.children])
        observer?.observe(element);
      return () => {
        stop();
        observer?.disconnect();
      };
    }
  );
}
