const ACTIVITY = [
  'pointerdown',
  'pointermove',
  'touchstart',
  'touchmove',
  'wheel',
  'keydown',
  'input',
] as const;

const TYPED =
  'textarea, input:not([type]), input[type="text"], [contenteditable]';
const EDITABLE =
  'textarea, select, input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), [contenteditable]';
const OPEN_LAYER =
  'dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"]';

function wordsIn(element: Element): string {
  const value: unknown = Reflect.get(element, 'value');
  return typeof value === 'string' ? value : (element.textContent ?? '');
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
      target.matches(TYPED)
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
    isEditing: () => document.activeElement?.matches(EDITABLE) === true,
    hasOpenLayer: () => document.querySelector(OPEN_LAYER) !== null,
    stop: () => {
      for (const type of ACTIVITY)
        document.removeEventListener(type, note, options);
    },
  };
}

export function wouldAskBeforeLeaving(target: EventTarget): boolean {
  return !target.dispatchEvent(new Event('beforeunload', { cancelable: true }));
}
