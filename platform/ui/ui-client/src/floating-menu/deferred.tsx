import { deferredModule } from '@platform/async-shared/deferred';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { JSX } from '@solidjs/web';
import { createComponent, createSignal, Show } from 'solid-js';
import type { FloatingMenuProps } from './index';

type Loaded = {
  readonly menu: (props: FloatingMenuProps) => JSX.Element;
};

const FLOATING_MENU = deferredModule(() => import('./index'));

/** Loads the floating menu ahead of its first open (tests, warm-up). */
export const preloadFloatingMenu = (): Promise<unknown> => FLOATING_MENU.load();

/**
 * The {@link FloatingMenu} a menu trigger mounts. A menu only shows after a
 * tap, so its panel code stays off the opening screen: it starts loading as
 * soon as a trigger mounts and is ready long before anyone opens it. A failed
 * download is asked again the next time the menu opens.
 */
export function DeferredFloatingMenu(props: FloatingMenuProps): JSX.Element {
  // Held in a box: a signal given a function would run it as a computation.
  const loadedMenu = (): Loaded | undefined => {
    const loaded = FLOATING_MENU.peek();
    return loaded === undefined ? undefined : { menu: loaded.FloatingMenu };
  };
  const [menu, setMenu] = createSignal<Loaded | undefined>(loadedMenu());
  const request = (): void => {
    FLOATING_MENU.load().then(
      () => setMenu(loadedMenu()),
      () => undefined
    );
  };
  if (FLOATING_MENU.peek() === undefined) request();
  createSteadyEffect(
    () => props.open && menu() === undefined,
    (missing) => {
      if (missing) request();
    }
  );
  return Show<Loaded, (loaded: Loaded) => JSX.Element>({
    keyed: true,
    get when() {
      return menu();
    },
    children: (loaded) => createComponent(loaded.menu, props),
  });
}
