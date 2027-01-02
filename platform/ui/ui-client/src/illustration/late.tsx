import { deferredModule } from '@platform/async-shared/deferred';
import { askAgainLater } from '@platform/async-shared/retry-pause';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { JSX } from '@solidjs/web';
import { createComponent, createSignal, Show } from 'solid-js';
import { ArtFrame, type ArtProps } from './frame';

type Drawings = typeof import('./index');
type Drawn = { readonly art: (props: ArtProps) => JSX.Element };

const DRAWINGS = deferredModule(() => import('./index'));

export const preloadIllustrations = (): Promise<unknown> => DRAWINGS.load();

/**
 * An illustration for code the opening screen loads, named so that its drawing
 * can come later. Its frame takes its full size at once, so nothing moves when
 * the drawing arrives. Later screens import the illustration itself.
 */
export function lateIllustration(name: keyof Drawings) {
  return function LateIllustration(props: ArtProps): JSX.Element {
    const drawn = (): Drawn | undefined => {
      const art = DRAWINGS.peek()?.[name];
      return art === undefined ? undefined : { art };
    };
    const ready = drawn();
    if (ready !== undefined) return createComponent(ready.art, props);
    const [arrived, setArrived] = createSignal<Drawn | undefined>(undefined);
    const [missing, setMissing] = createSignal(false);
    const bring = (): Promise<void> =>
      DRAWINGS.load().then(
        () => {
          setMissing(false);
          setArrived(drawn());
        },
        () => void setMissing(true)
      );
    void bring();
    createSteadyEffect(missing, (gone) =>
      gone ? askAgainLater(bring) : undefined
    );
    return (
      <Show when={arrived()} keyed fallback={<ArtFrame {...props} />}>
        {(loaded) => createComponent(loaded.art, props)}
      </Show>
    );
  };
}
