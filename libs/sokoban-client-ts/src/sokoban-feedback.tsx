import type { SokobanDeadlockReason } from '@libs/sokoban-shared-ts/sokoban-push-solver';
import type { SokobanPosition } from '@libs/sokoban-shared-ts/sokoban-types';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import { useSokobanWords } from './use-sokoban-words';

export type SokobanFeedback =
  | { readonly kind: 'overflow' }
  | {
      readonly kind: 'refusal';
      readonly code: string;
      readonly message: string;
    }
  | null;

export function SokobanRefusal(props: {
  readonly feedback: SokobanFeedback;
}): JSX.Element {
  const words = useSokobanWords();
  return (
    <Switch>
      <Match when={props.feedback?.kind === 'overflow'}>
        <Narrative
          purpose="annotation"
          update="event"
          dataSet={{ testid: 'sokoban-saving', state: 'full' }}
        >
          <Trans>Not added: four moves waiting.</Trans>
        </Narrative>
      </Match>
      <Match when={props.feedback?.kind === 'refusal' && props.feedback}>
        {(refused) => (
          <Narrative
            purpose="refusedMove"
            update="event"
            dataSet={{
              testid: 'sokoban-refusal',
              code: refused().code,
            }}
          >
            {words.refusal(refused().code, refused().message)}
          </Narrative>
        )}
      </Match>
    </Switch>
  );
}

export function SokobanDeadlock(props: {
  readonly reason: SokobanDeadlockReason | null;
}): JSX.Element {
  return (
    <Show when={props.reason}>
      {(reason) => (
        <Narrative
          purpose="annotation"
          update="event"
          dataSet={{
            testid: 'sokoban-deadlock',
            reason: reason(),
          }}
        >
          <Switch
            fallback={<Trans>No path to goal — use Undo or Restart.</Trans>}
          >
            <Match when={reason() === 'dead-square'}>
              <Trans>Crate trapped — use Undo or Restart.</Trans>
            </Match>
            <Match when={reason() === 'frozen-block'}>
              <Trans>Crates locked — use Undo or Restart.</Trans>
            </Match>
          </Switch>
        </Narrative>
      )}
    </Show>
  );
}

/**
 * The announcement for assistive technology when the last crate lands on a
 * goal. It shows nothing and takes no room; the screen celebrates.
 */
export function SokobanLive(props: {
  readonly position: SokobanPosition;
  readonly complete: boolean;
}): JSX.Element {
  return (
    <Supplement
      purpose="announcement"
      testId="sokoban-counts"
      dataSet={{
        moves: String(props.position.moves),
        pushes: String(props.position.pushes),
        solved: String(props.complete),
      }}
    >
      <Show when={props.complete}>
        <Phrase purpose="citation" testId="sokoban-solved">
          <Trans>All crates are on goals</Trans>
        </Phrase>
      </Show>
    </Supplement>
  );
}
