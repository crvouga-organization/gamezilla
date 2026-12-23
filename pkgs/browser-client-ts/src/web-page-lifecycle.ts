// @io-wall-ok lifecycle
import type {
  ListenOptions,
  PageLifecycle,
} from '@pkgs/browser-root-shared-ts/page-lifecycle';

type PageEvent = Event & { readonly persisted?: boolean };

export type LifecycleTarget = {
  readonly addEventListener: (
    type: string,
    listener: (event: PageEvent) => void,
    options?: AddEventListenerOptions
  ) => void;
  readonly removeEventListener: (
    type: string,
    listener: (event: PageEvent) => void,
    options?: AddEventListenerOptions
  ) => void;
};

export type LifecycleDocument = LifecycleTarget & {
  readonly visibilityState: string;
  readonly defaultView: LifecycleTarget | null;
};

function listenTo(
  target: LifecycleTarget | null,
  type: string,
  hear: (event: PageEvent) => void,
  { first = false, signal }: ListenOptions = {}
): () => void {
  const options = { capture: first, ...(signal === undefined ? {} : { signal }) };
  target?.addEventListener(type, hear, options);
  return () => target?.removeEventListener(type, hear, options);
}

export function webPageLifecycle(
  document: LifecycleDocument = globalThis.document
): PageLifecycle {
  const { defaultView: window } = document;
  const isHidden = (): boolean => document.visibilityState === 'hidden';
  return {
    isHidden,
    announcesFreezing: () => 'onfreeze' in document,
    onVisibility: (hear, options) =>
      listenTo(document, 'visibilitychange', () => hear(isHidden()), options),
    onLeave: (hear, options) =>
      listenTo(window, 'pagehide', (e) => hear(e.persisted === true), options),
    onReturn: (hear, options) =>
      listenTo(window, 'pageshow', (e) => hear(e.persisted === true), options),
    onFreeze: (hear, options) =>
      listenTo(document, 'freeze', () => hear(), options),
    onResume: (hear, options) =>
      listenTo(document, 'resume', () => hear(), options),
  };
}
