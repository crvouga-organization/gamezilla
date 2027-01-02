const ACTIVITY = [
  'pointerdown',
  'pointermove',
  'touchstart',
  'touchmove',
  'wheel',
  'keydown',
  'input',
] as const;

const WITHOUT_WORDS = [
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'range',
  'color',
]
  .map((type) => `:not([type="${type}"])`)
  .join('');
const EDITABLE = `textarea, input${WITHOUT_WORDS}, [contenteditable]`;
const SEARCH = 'input[type="search"]';
const OPEN_LAYER =
  'dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"]';

function wordsIn(element: Element): string {
  const value: unknown = Reflect.get(element, 'value');
  return typeof value === 'string' ? value : (element.textContent ?? '');
}

function isSounding(media: Element): boolean {
  return media instanceof HTMLMediaElement && !media.paused && !media.muted;
}

const FORGOTTEN_MS = 60_000;

function isTypingIn(document: Document, idleMs: number): boolean {
  const field = document.activeElement;
  if (!field?.matches(`select, ${EDITABLE}`)) return false;
  const isLeftAlone =
    document.visibilityState === 'hidden' || idleMs >= FORGOTTEN_MS;
  return (
    !isLeftAlone || field.matches('select') || wordsIn(field).trim() !== ''
  );
}

export function watchQuietMoment(document: Document, now: () => number) {
  let lastActivity = now();
  const drafts = new Set<Element>();
  const note = (event: Event): void => {
    lastActivity = now();
    const { target } = event;
    if (
      event.type === 'input' &&
      target instanceof Element &&
      target.matches(EDITABLE) &&
      !target.matches(SEARCH)
    )
      drafts.add(target);
  };
  const options = { capture: true, passive: true };
  for (const type of ACTIVITY) document.addEventListener(type, note, options);
  return {
    idleMs: () => now() - lastActivity,
    hasDraft: () => {
      for (const element of drafts) {
        if (element.isConnected && wordsIn(element).trim() !== '') return true;
        drafts.delete(element);
      }
      return false;
    },
    isInUse: () =>
      isTypingIn(document, now() - lastActivity) ||
      document.querySelector(OPEN_LAYER) !== null ||
      Boolean(document.fullscreenElement) ||
      [...document.querySelectorAll(SEARCH)].some(
        (field) => wordsIn(field).trim() !== ''
      ) ||
      [...document.querySelectorAll('audio, video')].some(isSounding),
    stop: () => {
      for (const type of ACTIVITY)
        document.removeEventListener(type, note, options);
    },
  };
}

export function wouldAskBeforeLeaving(target: EventTarget): boolean {
  return !target.dispatchEvent(new Event('beforeunload', { cancelable: true }));
}
