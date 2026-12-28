import { Tooltip, type TooltipPlacement } from '@platform/ui-client/tooltip';
import { fireEvent, within } from '@solidjs/testing-library';
import { renderUi } from './render';

type PlacedTooltip = {
  readonly left: number;
  readonly top: number;
  readonly layer: HTMLElement;
  readonly [Symbol.dispose]: () => void;
};

export function placeTooltip(args: {
  readonly control: DOMRectInit;
  readonly bubble: DOMRectInit;
  readonly placement?: TooltipPlacement;
}): PlacedTooltip {
  const mounted = renderUi(() => (
    <Tooltip placement={args.placement} label="Attach">
      <button type="button">Attach</button>
    </Tooltip>
  ));
  const anchor = within(mounted.container).getByRole('group', {
    name: 'Attach',
  });
  const layer = document
    .getElementById(anchor.getAttribute('aria-describedby') ?? '')
    ?.closest<HTMLElement>('[data-component="FloatingTooltip"]');
  if (!layer) throw new Error('Tooltip layer missing');
  anchor.getBoundingClientRect = () => DOMRect.fromRect(args.control);
  layer.getBoundingClientRect = () => DOMRect.fromRect(args.bubble);
  fireEvent.mouseEnter(anchor);
  const [left = Number.NaN, top = Number.NaN] = layer.style
    .getPropertyValue('translate')
    .split(' ')
    .map((part) => Number.parseFloat(part));
  return { left, top, layer, [Symbol.dispose]: () => mounted.unmount() };
}
