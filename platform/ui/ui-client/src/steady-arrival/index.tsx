import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { LoadingState } from '../loading-state/index';
import { ArrivalScope, createArrival } from './arrival-scope';
import styles from './steady-arrival.module.css';

export { useArrivalHold, useCoverAgain } from './arrival-scope';

/**
 * `SteadyArrival` -- a screen shown once, finished.
 *
 * Opening a screen can take several steps: its code, its data, a choice made
 * on the person's behalf, a board drawn after its controls. Shown as they
 * happen they flash past. Under this cover the screen builds out of sight, and
 * the person sees one still spinner if it takes long, then the screen. Page
 * waits and staged boards inside hold the cover by themselves; anything else
 * uses {@link useArrivalHold}. A screen with nothing to wait for shows at once.
 */
export function SteadyArrival(props: { children: JSX.Element }): JSX.Element {
  const arrival = createArrival();
  return (
    <div class={`box flex-1 min-h-0 ${styles['arrival']}`}>
      <div
        class={`box flex-1 min-h-0 ${styles['screen']}`}
        data-component="SteadyArrival"
        data-arrived={String(arrival.shown())}
        aria-busy={arrival.shown() ? undefined : 'true'}
      >
        <ArrivalScope value={arrival.hold}>{props.children}</ArrivalScope>
      </div>
      <Show when={arrival.covered()}>
        <div class={`box ${styles['cover']}`}>
          <ArrivalScope value={null}>
            <LoadingState />
          </ArrivalScope>
        </div>
      </Show>
    </div>
  );
}
