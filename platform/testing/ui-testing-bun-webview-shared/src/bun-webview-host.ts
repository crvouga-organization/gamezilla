import type { Clock, Timers } from '@platform/clock-shared/types';

type SelectorClick = readonly [
  selector: string,
  options?: { readonly timeout?: number },
];

type PointClick = readonly [
  x: number,
  y: number,
  options?: { readonly button?: 'left' | 'right' | 'middle' },
];

export type BunWebViewClick = SelectorClick | PointClick;

export type BunWebView = {
  navigate(url: string): Promise<void>;
  click(...click: SelectorClick): Promise<void>;
  click(...click: PointClick): Promise<void>;
  press(key: string): Promise<void>;
  evaluate(script: string): Promise<unknown>;
  screenshot(): Promise<Blob | Uint8Array | Buffer>;
  close(): void;
};

export type BunWebviewHost = {
  readonly clock?: Clock;
  readonly timers: Timers;
  readonly drawnBoxes?: boolean;
  readonly nextPressId: () => number;
  readonly readVisibility?: (expression: string) => Promise<boolean>;
  resolveView(selector: string): Promise<BunWebView>;
};

function isSelectorClick(click: BunWebViewClick): click is SelectorClick {
  return typeof click[0] === 'string';
}

export function passClick(
  view: Pick<BunWebView, 'click'>,
  click: BunWebViewClick
): Promise<void> {
  return isSelectorClick(click) ? view.click(...click) : view.click(...click);
}
