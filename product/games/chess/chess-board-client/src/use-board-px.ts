import { createSteadyEffect } from '@platform/clock-client/steady';
import {
  observeElementResize,
  settleBeforePaint,
} from '@platform/ui-client/observe-element-resize';
import { type Accessor, createSignal } from 'solid-js';

const ELEMENT_LAYOUT_EVENT = 'ui-testing:element-layout';

export function normalizeBoardSize(width: number): number {
  return Number.isFinite(width) && width > 0 ? width : 0;
}

export function useBoardPx(
  el: Accessor<HTMLElement | undefined>,
  sizeProp: Accessor<number | undefined>
): Accessor<number> {
  const [measured, setMeasured] = createSignal(0);
  createSteadyEffect(
    () => ({ fixed: sizeProp(), node: el() }),
    ({ fixed, node }) => {
      if (fixed !== undefined) {
        setMeasured(normalizeBoardSize(fixed));
        return;
      }
      if (node === undefined) return;
      const apply = (width: number): void => {
        setMeasured(normalizeBoardSize(width));
      };
      const measure = (): number | undefined => {
        const width = node.offsetWidth || node.getBoundingClientRect().width;
        apply(width);
        return width > 0 ? width : undefined;
      };
      const stopResize = observeElementResize(node, (entry) => {
        const raw =
          entry?.borderBoxSize[0]?.inlineSize ??
          (entry?.contentRect.width ?? 0) + 2 * node.clientLeft;
        if (raw > 0) apply(raw);
        else measure();
      });
      const view = node.ownerDocument.defaultView;
      const stopSettle =
        view === null
          ? undefined
          : settleBeforePaint(view, measure, { passes: 1, after: true });
      if (stopSettle === undefined) measure();
      node.addEventListener(ELEMENT_LAYOUT_EVENT, measure);
      return () => {
        stopSettle?.();
        stopResize();
        node.removeEventListener(ELEMENT_LAYOUT_EVENT, measure);
      };
    }
  );
  return () => {
    const fixed = sizeProp();
    if (fixed !== undefined) return normalizeBoardSize(fixed);
    return measured();
  };
}
