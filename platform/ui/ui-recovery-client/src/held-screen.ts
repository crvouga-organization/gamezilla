/// <reference lib="dom" />

const MARK = 'held-screen';
const READY = 'product-ready';
const QUIET_MS = 250;
const LOOK_AGAIN_MS = 50;
const SAME_TEXT = 0.9;
const MOST_TEXT = 0.5;
const OPENING = '[data-startup-shell]';
const LONGEST_HOLD_S = 5;

const OPT_IN = '@view-transition{navigation:auto}';
const HOLD_STYLES = [
  OPT_IN,
  '::view-transition-group(root),::view-transition-new(root){animation:none}',
  '::view-transition-new(root){opacity:0}',
  `::view-transition-old(root){animation:held-screen ${String(LONGEST_HOLD_S)}s linear both;mix-blend-mode:normal}`,
  '@keyframes held-screen{from,to{opacity:1}}',
].join('');

type Transition = {
  readonly ready: Promise<unknown>;
  readonly finished: Promise<unknown>;
  readonly skipTransition: () => void;
};

type HeldScreenText = {
  readonly mark: string;
  readonly ready: string;
  readonly styles: string;
  readonly quietMs: number;
  readonly lookAgainMs: number;
  readonly sameText: number;
  readonly mostText: number;
  readonly opening: string;
};

type ScreenContent = readonly [textLength: number, images: number];

export function contentOnScreen(): ScreenContent {
  const isSeen = (element: Element) => {
    const { top, bottom, left, right } = element.getBoundingClientRect();
    return (
      bottom > 0 &&
      right > 0 &&
      top < innerHeight &&
      left < innerWidth &&
      element.checkVisibility({ visibilityProperty: true }) &&
      element.closest('[inert],[aria-hidden=true]') === null
    );
  };
  let textLength = 0;
  for (const element of document.body.querySelectorAll('*'))
    for (const { nodeType, nodeValue } of element.childNodes)
      if (nodeType === 3 && nodeValue?.trim() && isSeen(element))
        textLength += nodeValue.trim().length;
  const images = [...document.querySelectorAll('img')].filter(
    (image) => image.complete && isSeen(image)
  );
  return [textLength, images.length];
}

export function showHeldScreen(
  text: HeldScreenText,
  content: () => ScreenContent
): void {
  function takeMark(): string | null {
    try {
      const mark = sessionStorage.getItem(text.mark);
      sessionStorage.removeItem(text.mark);
      return mark;
    } catch {
      return null;
    }
  }
  const mark = takeMark();
  if (mark === null) return;
  const [oldText = 0, oldImages = 0] = mark.split(' ').map(Number);
  const isBack = (isWanted: boolean) => {
    const [newText, newImages] = content();
    return (
      document.querySelector(text.opening) === null &&
      newText >= oldText * (isWanted ? text.mostText : text.sameText) &&
      (isWanted || newImages >= oldImages)
    );
  };
  const styles = document.createElement('style');
  styles.textContent = text.styles;
  document.head.appendChild(styles);

  function hold(transition: Transition): void {
    const listeners = new AbortController();
    const options = { capture: true, signal: listeners.signal };
    let isReady = false;
    let isWanted = false;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    let press: readonly [number, number] | undefined;
    const show = () => transition.skipTransition();
    const showWhenBack = () => {
      if (isBack(isWanted)) show();
      else quiet = setTimeout(showWhenBack, text.lookAgainMs);
    };
    const settle = () => {
      if (!isReady) return;
      clearTimeout(quiet);
      quiet = setTimeout(showWhenBack, isWanted ? 0 : text.quietMs);
    };
    const hurry = () => {
      isWanted = true;
      settle();
    };
    const changes = new MutationObserver(settle);
    changes.observe(document, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    const onReady = () => {
      isReady = true;
      settle();
    };
    document.addEventListener(text.ready, onReady, options);
    for (const type of ['keydown', 'wheel', 'touchmove'])
      addEventListener(type, hurry, { ...options, passive: true });
    const onClick = (event: MouseEvent) => {
      if (event.target === document.documentElement)
        press = [event.clientX, event.clientY];
      hurry();
    };
    document.addEventListener('click', onClick, options);
    const end = () => {
      listeners.abort();
      changes.disconnect();
      clearTimeout(quiet);
      styles.remove();
      const pressed = press && document.elementFromPoint(...press);
      if (pressed instanceof HTMLElement) pressed.click();
    };
    transition.ready.catch(() => undefined);
    transition.finished.then(end, end);
  }

  const onReveal = (event: Event) => {
    const transition: Transition | null | undefined = Reflect.get(
      event,
      'viewTransition'
    );
    if (transition) hold(transition);
    else styles.remove();
  };
  addEventListener('pagereveal', onReveal, { once: true });
}

const PAGE_TEXT: HeldScreenText = {
  mark: MARK,
  ready: READY,
  styles: HOLD_STYLES,
  quietMs: QUIET_MS,
  lookAgainMs: LOOK_AGAIN_MS,
  sameText: SAME_TEXT,
  mostText: MOST_TEXT,
  opening: OPENING,
};

export function heldScreenScript(): string {
  const [show, content] = [showHeldScreen, contentOnScreen].map((part) =>
    part.toString().replace(/\s+/g, ' ')
  );
  return `(${show})(${JSON.stringify(PAGE_TEXT)},${content})`;
}

export function canHoldScreen(window: object): boolean {
  return 'PageRevealEvent' in window && 'CSSViewTransitionRule' in window;
}

export type HeldRestartPage = {
  readonly window: object;
  readonly document: Document;
  readonly location: Pick<Location, 'href' | 'hash' | 'replace'>;
  readonly onSwap: (run: (event: Event) => void) => void;
  readonly storage: {
    readonly get: (key: string) => string | null | undefined;
    readonly set: (key: string, value: string) => void;
  };
};

export function restartBehindHeldScreen(page: HeldRestartPage): boolean {
  const { document, location, storage } = page;
  if (
    !canHoldScreen(page.window) ||
    document.visibilityState !== 'visible' ||
    location.hash !== '' ||
    location.href.endsWith('#')
  )
    return false;
  storage.set(MARK, contentOnScreen().join(' '));
  if (!storage.get(MARK)) return false;
  const styles = document.createElement('style');
  styles.textContent = OPT_IN;
  document.head.append(styles);
  page.onSwap((event) => {
    const leaving: Transition | null | undefined = Reflect.get(
      event,
      'viewTransition'
    );
    leaving?.ready.catch(() => undefined);
    leaving?.finished.catch(() => undefined);
  });
  location.replace(location.href);
  return true;
}
