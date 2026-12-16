import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createComponent,
  createContext,
  untrack,
  useContext,
} from 'solid-js';

const LocalDbReadyContext = createContext<Accessor<boolean>>(() => true);

export function LocalDbReadyProvider(props: {
  readonly value: Accessor<boolean>;
  readonly children: JSX.Element;
}): JSX.Element {
  const ready = untrack(() => props.value);
  return createComponent(LocalDbReadyContext, {
    value: ready,
    get children() {
      return props.children;
    },
  });
}

export function useLocalDbReady(): Accessor<boolean> {
  return useContext(LocalDbReadyContext);
}
