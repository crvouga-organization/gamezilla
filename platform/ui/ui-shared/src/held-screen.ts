/// <reference lib="dom" />

import {
  contentOnScreen,
  HELD_SCREEN_MARK,
  HELD_SCREEN_OPT_IN,
  type Transition,
} from './held-screen-page.ts';

export type HeldRestartPage = {
  readonly window: object;
  readonly document: Document;
  readonly isVisible: boolean;
  readonly location: Pick<Location, 'href' | 'replace'>;
  readonly onSwap: (run: (event: Event) => void) => void;
  readonly storage: {
    readonly get: (key: string) => string | null | undefined;
    readonly set: (key: string, value: string) => void;
  };
};

export function canHoldScreen(window: object): boolean {
  return 'PageRevealEvent' in window && 'CSSViewTransitionRule' in window;
}

function ignoreSkippedTransition(event: Event): void {
  const leaving: Transition | null | undefined = Reflect.get(
    event,
    'viewTransition'
  );
  leaving?.ready.catch(() => undefined);
  leaving?.finished.catch(() => undefined);
}

export function restartBehindHeldScreen(page: HeldRestartPage): boolean {
  const { document, location, storage } = page;
  if (
    !page.isVisible ||
    !canHoldScreen(page.window) ||
    location.href.includes('#')
  )
    return false;
  storage.set(HELD_SCREEN_MARK, contentOnScreen().join(' '));
  if (!storage.get(HELD_SCREEN_MARK)) return false;
  const styles = document.createElement('style');
  styles.textContent = HELD_SCREEN_OPT_IN;
  document.head.append(styles);
  page.onSwap(ignoreSkippedTransition);
  location.replace(location.href);
  return true;
}
