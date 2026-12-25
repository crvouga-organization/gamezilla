import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Signal } from '@platform/ui-semantic-client/semantic-status';
import { formatPuzzleClock } from '@product/game-puzzle-shared/puzzle-clock';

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
