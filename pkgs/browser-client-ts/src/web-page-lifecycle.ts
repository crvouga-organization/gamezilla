// @io-wall-ok lifecycle
import type {
  ListenOptions,
  PageLifecycle,
} from '@pkgs/browser-root-shared-ts/page-lifecycle';
import { maybeMissing } from './maybe-missing';

type PageEvent = Event & { readonly persisted?: boolean };
type Listen = (
  type: string,
  listener: (event: PageEvent) => void,
  options?: AddEventListenerOptions
) => void;

export type LifecycleTarget = {
  readonly addEventListener: Listen;
  readonly removeEventListener: Listen;
};

export type LifecycleDocument = LifecycleTarget & {
  readonly visibilityState: string;
  readonly defaultView: LifecycleTarget | null;
};

function listenTo(
  target: LifecycleTarget | null | undefined,
  type: string,
  hear: (event: PageEvent) => void,
  { first = false, signal }: ListenOptions = {}
): () => void {
  const options = {
    capture: first,
    ...(signal === undefined ? {} : { signal }),
  };
  target?.addEventListener(type, hear, options);
  return () => target?.removeEventListener(type, hear, options);
}

export function webPageLifecycle(
  document = maybeMissing(globalThis.document)
): PageLifecycle {
  const window = document?.defaultView;
  const isHidden = (): boolean => document?.visibilityState === 'hidden';
  return {
    isHidden,
    announcesFreezing: () => document !== undefined && 'onfreeze' in document,
    onVisibility: (hear, options) =>
      listenTo(document, 'visibilitychange', () => hear(isHidden()), options),
    onLeave: (hear, options) =>
      listenTo(window, 'pagehide', (e) => hear(e.persisted === true), options),
    onReturn: (hear, options) =>
      listenTo(
        window,
        'pageshow',
        (e) => hear(e.persisted === true, e.timeStamp),
        options
      ),
    onFreeze: (hear, options) =>
      listenTo(document, 'freeze', () => hear(), options),
    onResume: (hear, options) =>
      listenTo(document, 'resume', () => hear(), options),
  };
}

export function askBeforeLeaving(mustAsk: () => boolean): () => void {
  const ask = (event: BeforeUnloadEvent): void => {
    if (mustAsk()) event.preventDefault();
  };
  globalThis.addEventListener('beforeunload', ask);
  return () => globalThis.removeEventListener('beforeunload', ask);
}
