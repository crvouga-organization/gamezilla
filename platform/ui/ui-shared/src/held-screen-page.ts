/// <reference lib="dom" />

import { scriptLiteral } from './document-palette.ts';

export const HELD_SCREEN_MARK = 'held-screen';
export const HELD_SCREEN_OPT_IN = '@view-transition{navigation:auto}';

const LONGEST_HOLD_S = 5;

const HOLD_STYLES = [
  HELD_SCREEN_OPT_IN,
  '::view-transition-group(root),::view-transition-new(root){animation:none}',
  '::view-transition-new(root){opacity:0}',
  `::view-transition-old(root){animation:held-screen ${String(LONGEST_HOLD_S)}s linear both;mix-blend-mode:normal}`,
  '@keyframes held-screen{from,to{opacity:1}}',
].join('');

const HELD_SCREEN = {
  mark: HELD_SCREEN_MARK,
  ready: 'product-ready',
  opening: '[data-startup-shell]',
  styles: HOLD_STYLES,
  tickMs: 50,
  quietTicks: 5,
  sameText: 0.9,
  mostText: 0.5,
} as const;

type HeldScreen = typeof HELD_SCREEN;

export type Transition = {
  readonly ready: Promise<unknown>;
  readonly finished: Promise<unknown>;
  readonly skipTransition: () => void;
};

function isTransition(value: unknown): value is Transition {
  return (
    typeof value === 'object' &&
    value !== null &&
    'ready' in value &&
    'finished' in value &&
    'skipTransition' in value
  );
}

export function transitionOf(event: Event): Transition | null {
  const value: unknown = Reflect.get(event, 'viewTransition');
  return isTransition(value) ? value : null;
}

type PagePorts = {
  readonly storage: () => Pick<Storage, 'getItem' | 'removeItem'>;
  readonly timers: {
    readonly setInterval: (run: () => void, ms: number) => unknown;
    readonly clearInterval: (handle: unknown) => void;
  };
};

type Hold = {
  readonly timers: PagePorts['timers'];
  readonly settings: HeldScreen;
  readonly mark: string;
  readonly listeners: AbortController;
  isReady: boolean;
  isWanted: boolean;
  quietTicks: number;
  press: readonly [number, number] | undefined;
};

function isSeen(element: Element): boolean {
  const { top, bottom, left, right } = element.getBoundingClientRect();
  const { clientHeight, clientWidth } = document.documentElement;
  return (
    bottom > 0 &&
    right > 0 &&
    top < clientHeight &&
    left < clientWidth &&
    element.checkVisibility({ visibilityProperty: true }) &&
    element.closest('[inert],[aria-hidden=true]') === null
  );
}

export function contentOnScreen(): readonly [text: number, images: number] {
  let text = 0;
  for (const element of document.body.querySelectorAll('*'))
    for (const { nodeType, nodeValue } of element.childNodes)
      if (nodeType === 3 && nodeValue?.trim() && isSeen(element))
        text += nodeValue.trim().length;
  const images = [...document.querySelectorAll('img')].filter(
    (image) => image.complete && isSeen(image)
  );
  return [text, images.length];
}

function takeHeldScreenMark(
  storage: PagePorts['storage'],
  key: string
): string | null {
  try {
    const mark = storage().getItem(key);
    storage().removeItem(key);
    return mark;
  } catch {
    return null;
  }
}

function isContentBack({ settings, mark, isWanted }: Hold): boolean {
  if (document.querySelector(settings.opening) !== null) return false;
  const [oldText = 0, oldImages = 0] = mark.split(' ').map(Number);
  const [text, images] = contentOnScreen();
  return isWanted
    ? text >= oldText * settings.mostText
    : text >= oldText * settings.sameText && images >= oldImages;
}

function watchHeldInput(hold: Hold): void {
  const options = {
    capture: true,
    passive: true,
    signal: hold.listeners.signal,
  };
  const hurry = () => {
    hold.isWanted = true;
  };
  const press = (event: MouseEvent) => {
    hurry();
    if (event.target === document.documentElement)
      hold.press = [event.clientX, event.clientY];
  };
  for (const type of ['keydown', 'wheel', 'touchmove'])
    addEventListener(type, hurry, options);
  document.addEventListener('click', press, options);
  const onReady = () => {
    hold.isReady = true;
  };
  document.addEventListener(hold.settings.ready, onReady, options);
}

function pressBelow(press: Hold['press']): void {
  const pressed = press && document.elementFromPoint(...press);
  if (pressed instanceof HTMLElement) pressed.click();
}

function holdUntilBack(
  hold: Hold,
  transition: Transition,
  styles: Element
): void {
  watchHeldInput(hold);
  const changes = new MutationObserver(() => {
    hold.quietTicks = 0;
  });
  changes.observe(document, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  const ticking = hold.timers.setInterval(() => {
    if (!hold.isReady) return;
    hold.quietTicks += 1;
    const isQuiet =
      hold.isWanted || hold.quietTicks >= hold.settings.quietTicks;
    if (isQuiet && isContentBack(hold)) transition.skipTransition();
  }, hold.settings.tickMs);
  const end = () => {
    hold.timers.clearInterval(ticking);
    hold.listeners.abort();
    changes.disconnect();
    styles.remove();
    pressBelow(hold.press);
  };
  transition.ready.catch(() => undefined);
  transition.finished.then(end, end);
}

function showHeldScreen(settings: HeldScreen, ports: PagePorts): void {
  const mark = takeHeldScreenMark(ports.storage, settings.mark);
  if (mark === null) return;
  const styles = document.createElement('style');
  styles.textContent = settings.styles;
  document.head.appendChild(styles);
  const onReveal = (event: Event) => {
    const transition = transitionOf(event);
    if (transition === null) {
      styles.remove();
      return;
    }
    const hold: Hold = {
      timers: ports.timers,
      settings,
      mark,
      listeners: new AbortController(),
      isReady: false,
      isWanted: false,
      quietTicks: 0,
      press: undefined,
    };
    holdUntilBack(hold, transition, styles);
  };
  addEventListener('pagereveal', onReveal, { once: true });
}

const IN_PAGE = [
  isSeen,
  contentOnScreen,
  takeHeldScreenMark,
  isContentBack,
  watchHeldInput,
  pressBelow,
  isTransition,
  transitionOf,
  holdUntilBack,
  showHeldScreen,
];

export function heldScreenScript(): string {
  const parts = IN_PAGE.map((part) => part.toString().replace(/\s+/g, ' '));
  return `(()=>{${parts.join('\n')}\n${showHeldScreen.name}(${scriptLiteral(HELD_SCREEN)},{storage:()=>sessionStorage,timers:window})})()`;
}
