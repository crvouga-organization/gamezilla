import { type JSX, render } from '@solidjs/web';
import { getOwner } from 'solid-js';
export const PRIVATE_REGIONS = '[data-feedback-root], [data-feedback-private]';

export function contentHost() {
  const owner = getOwner();
  return (host: HTMLElement | ShadowRoot, content: () => JSX.Element) =>
    render(content, host, undefined, { owner });
}

export function createSessionHost(document: Document) {
  const element = document.createElement('div');
  element.style.width = '100%';
  element.style.height = '100%';
  return element;
}

export const EXCLUDED_SELECTOR =
  PRIVATE_REGIONS + ', noscript, iframe[id^="__SANDBOX__"]';

export function isMarkKey(event: KeyboardEvent, directions: object): boolean {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey
  )
    return false;
  return (
    event.key === 'Enter' ||
    event.key === ' ' ||
    Object.hasOwn(directions, event.key)
  );
}

export function submissionShortcuts(handlers: {
  readonly onSubmit: () => void;
  readonly onUndo?: (() => void) | undefined;
  readonly onRedo?: (() => void) | undefined;
}) {
  return (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.isComposing) return;
    if (!event.metaKey && !event.ctrlKey) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      handlers.onSubmit();
    } else if (handlers.onUndo && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) handlers.onRedo?.();
      else handlers.onUndo();
    }
  };
}
