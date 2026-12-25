import { formatPuzzleClock } from '@libs/game-puzzle-shared-ts/puzzle-clock';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Signal } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

/** Elapsed solve time for the live attempt (`m:ss`), frozen once terminal. */
export function PuzzleClockLabel(props: {
  elapsedMs: number | null;
}): JSX.Element {
  return (
    <Show when={props.elapsedMs !== null}>
      <Section purpose="attribute" testId="chess-puzzle-clock">
        <Signal event="elapsed" />
        <Narrative purpose="clock">
          {formatPuzzleClock(props.elapsedMs ?? 0)}
        </Narrative>
      </Section>
    </Show>
  );
}
