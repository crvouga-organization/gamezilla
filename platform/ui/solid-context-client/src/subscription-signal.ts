import { type Accessor, createMemo, createSignal, onCleanup } from 'solid-js';
import { observeWhileActive } from './screen-activity';

export type ExternalSubscription<T> = {
  readonly getSnapshot: () => T;
  readonly subscribe: (listener: () => void) => () => void;
};

export function createSubscriptionSignal<T>(
  source: ExternalSubscription<T>
): Accessor<T> {
  const [changes, setChanges] = createSignal(0, { ownedWrite: true });
  const unsubscribe = source.subscribe(() => {
    setChanges((count) => count + 1);
  });
  onCleanup(unsubscribe);
  return createMemo(() => {
    changes();
    return source.getSnapshot();
  });
}

export function createDisplaySubscription<T>(
  source: ExternalSubscription<T>
): Accessor<T> {
  return observeWhileActive(
    () => createSubscriptionSignal(source),
    source.getSnapshot
  );
}
