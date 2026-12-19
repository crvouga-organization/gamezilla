import { useKeyMapShortcuts } from '@pkgs/ui-root-client-ts/use-document-shortcuts';
import type { Accessor } from 'solid-js';

const navigationWidgets = [
  '[role="region"][tabindex="0"]',
  'ol[tabindex="0"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[role="radiogroup"]',
  '[role="tablist"]',
  '[role="slider"]',
  '[role="spinbutton"]',
  '[role="grid"]',
  '[role="textbox"]',
  '[role="combobox"]',
  '[role="tree"]',
  '[contenteditable="plaintext-only"]',
].join(',');

function plainKey(event: KeyboardEvent) {
  return (
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.isComposing
  );
}

function navigationKey(event: KeyboardEvent) {
  if (!plainKey(event)) return null;
  switch (event.key) {
    case 'Home':
    case 'End':
    case 'ArrowLeft':
    case 'ArrowRight':
      return event.key;
    default:
      return null;
  }
}

function widget(target: EventTarget | null) {
  return (
    target instanceof Element && target.closest(navigationWidgets) !== null
  );
}

export function useReplayNavigationKeys(
  enabled: Accessor<boolean>,
  navigate: (key: NonNullable<ReturnType<typeof navigationKey>>) => void
) {
  useKeyMapShortcuts({
    enabled,
    resolve: navigationKey,
    isTargetBlocked: widget,
    onTrigger: navigate,
  });
}

export function usePlaybackKey(enabled: Accessor<boolean>, toggle: () => void) {
  useKeyMapShortcuts({
    enabled,
    resolve: (event) =>
      event.key === ' ' && plainKey(event) ? 'toggle' : null,
    isTargetBlocked: (target) =>
      widget(target) ||
      (target instanceof Element &&
        target.closest(
          'button,a[href],summary,[role="button"],[role="switch"],[role="checkbox"],[role="radio"],[role="option"]'
        ) !== null),
    onTrigger: (_, repeat) => {
      if (!repeat) toggle();
    },
  });
}
