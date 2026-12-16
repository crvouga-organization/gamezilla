import type { JSX } from '@solidjs/web';
import {
  type Component,
  createSignal,
  dynamicComponent,
} from 'solid-js';

function EmptyLazyComponent(): JSX.Element {
  return null;
}

export function lazyUiComponent<P extends object>(
  load: () => Promise<Component<P>>,
  fallback: Component<P> = EmptyLazyComponent
): Component<P> {
  let cached: Component<P> | undefined;
  let pending: Promise<Component<P>> | undefined;
  return function LazyUiComponent(props: P): JSX.Element {
    const [loaded, setLoaded] = createSignal<{
      readonly component: Component<P>;
    } | null>(cached === undefined ? null : { component: cached });
    if (cached === undefined) {
      pending ??= load().then((component) => {
        cached = component;
        return component;
      });
      void pending.then((component) => {
        setLoaded({ component });
      });
    }
    const Target = dynamicComponent(() => loaded()?.component ?? fallback);
    return <Target {...props} />;
  };
}
