import { useOptionalTimers } from '@platform/clock-client/solid';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, For, Show } from 'solid-js';
import stageStyles from './game-stage-overlay.module.css';
export type VersusRound = {
  readonly id: string;
  readonly names: readonly string[];
};
export function Versus(props: { round: VersusRound | undefined }): JSX.Element {
  const timers = useOptionalTimers();
  const [visible, show] = createSignal(false);
  let last: string | undefined;
  createEffect(
    () => props.round?.id,
    (id) => {
      if (!id || id === last || !timers) {
        show(false);
        return;
      }
      last = id;
      show(true);
      const handle = timers.setTimeout(() => show(false), 1350);
      return () => timers.clearTimeout(handle);
    }
  );
  return (
    <Show when={visible() && props.round}>
      {(round) => (
        <div
          class={stageStyles['versus']}
          data-testid="game-versus"
          data-seats-3plus={round().names.length >= 3 ? 'true' : undefined}
          aria-hidden="true"
        >
          <For each={round().names}>
            {(name, index) => (
              <>
                <Show when={index() > 0}>
                  <strong>VS</strong>
                </Show>
                <span>{name}</span>
              </>
            )}
          </For>
        </div>
      )}
    </Show>
  );
}
