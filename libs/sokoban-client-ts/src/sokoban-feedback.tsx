import type { SokobanDeadlockReport } from '@libs/sokoban-mechanics-shared-ts/sokoban-deadlock';
import {
  type SokobanPosition,
  squareName,
} from '@libs/sokoban-shared-ts/sokoban-types';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';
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

function DeadlockMessage(props: {
  readonly kind: SokobanDeadlockReport['kind'];
  readonly squares: string;
}): JSX.Element {
  return (
    <Switch
      fallback={<Trans>Deadlock: a crate can no longer reach a goal.</Trans>}
    >
      <Match when={props.kind === 'corner'}>
        <Trans>Deadlock at {props.squares}: crate trapped in a corner.</Trans>
      </Match>
      <Match when={props.kind === 'wall-trap'}>
        <Trans>Deadlock at {props.squares}: no goal along that wall.</Trans>
      </Match>
      <Match when={props.kind === 'freeze'}>
        <Trans>
          Freeze deadlock at {props.squares}: crates locked in place.
        </Trans>
      </Match>
      <Match when={props.kind === 'goal-conflict'}>
        <Trans>
          Deadlock at {props.squares}: too few reachable goals left.
        </Trans>
      </Match>
    </Switch>
  );
}

/**
 * Instant tactical deadlock warning shown whenever one or more crates can no
 * longer reach any goal, with a one-tap recovery action.
 */
export function SokobanDeadlockAlert(props: {
  readonly report: SokobanDeadlockReport;
  readonly disabled: boolean;
  readonly onUndo?: (() => void) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const squares = () =>
    props.report.crates.map((crate) => squareName(crate.cell)).join(', ');
  return (
    <Show when={props.report.deadlocked}>
      <Alert
        severity="warning"
        dataSet={{
          testid: 'sokoban-deadlock',
          kind: props.report.kind ?? 'unknown',
        }}
      >
        <Narrative purpose="body" update="event">
          <DeadlockMessage kind={props.report.kind} squares={squares()} />
        </Narrative>
        <Show when={props.disabled ? undefined : props.onUndo}>
          {(undo) => (
            <Action
              purpose="alternative"
              scope="item"
              label={t`Step back`}
              task="undo-move"
              run={() => {
                undo()();
              }}
              dataSet={{ testid: 'sokoban-deadlock-undo' }}
            />
          )}
        </Show>
      </Alert>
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
