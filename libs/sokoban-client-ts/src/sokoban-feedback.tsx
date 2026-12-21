import type {
  SokobanDeadlockKind,
  SokobanDeadlockReport,
} from '@libs/sokoban-mechanics-shared-ts/sokoban-deadlock';
import type { SokobanDeadlockReview } from '@libs/sokoban-shared-ts/sokoban-cues';
import {
  type SokobanDirection,
  type SokobanPosition,
  squareName,
} from '@libs/sokoban-shared-ts/sokoban-types';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Alert, Alerts } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Match, Show, Switch } from 'solid-js';
import { type Replay, shorterWalk } from './sokoban-board-view';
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

function deadlockGroups(report: SokobanDeadlockReport) {
  const groups = new Map<SokobanDeadlockKind, string[]>();
  for (const { kind, cell } of report.crates) {
    const cells = groups.get(kind) ?? [];
    cells.push(squareName(cell));
    groups.set(kind, cells);
  }
  return [...groups].map(([kind, cells]) => ({
    kind,
    squares: cells.join(', '),
  }));
}

function DeadlockMessage(props: {
  readonly kind: SokobanDeadlockKind;
  readonly squares: string;
  readonly expanded: boolean;
}): JSX.Element {
  return (
    <Narrative purpose="body" update="event">
      <Switch>
        <Match when={props.kind === 'corner'}>
          <Trans>Corner trap at {props.squares}.</Trans>
          <Show when={props.expanded}>
            {' '}
            <Trans>
              You need room behind a crate to push it out. Only push into a
              corner if there’s a goal there.
            </Trans>
          </Show>
        </Match>
        <Match when={props.kind === 'wall-trap'}>
          <Trans>No route to a goal from {props.squares}.</Trans>
          <Show when={props.expanded}>
            {' '}
            <Trans>
              Even with the other crates removed, no sequence of pushes reaches
              a goal. Turn the crate earlier while you can still get behind it.
            </Trans>
          </Show>
        </Match>
        <Match when={props.kind === 'freeze'}>
          <Trans>Freeze at {props.squares}.</Trans>
          <Show when={props.expanded}>
            {' '}
            <Trans>
              These crates block each other. Leave room for the worker and the
              next push before bringing crates together.
            </Trans>
          </Show>
        </Match>
        <Match when={props.kind === 'goal-conflict'}>
          <Trans>Too few reachable goals for all the crates.</Trans>
          <Show when={props.expanded}>
            {' '}
            <Trans>
              Each crate needs its own goal. Try a different route so the crates
              can still reach separate goals.
            </Trans>
          </Show>
        </Match>
      </Switch>
    </Narrative>
  );
}

function DeadlockAdvice(props: {
  readonly report: SokobanDeadlockReport;
  readonly push: SokobanDeadlockReview['push'];
  readonly onUndo: (() => void) | undefined;
}) {
  const { t } = useLingui();
  const [expanded, setExpanded] = createSignal(false);
  const groups = createMemo(() => deadlockGroups(props.report));
  return (
    <>
      <For each={groups()}>
        {(group) => (
          <DeadlockMessage
            kind={group.kind}
            squares={group.squares}
            expanded={expanded()}
          />
        )}
      </For>
      <Show when={expanded() && props.onUndo !== undefined}>
        <Narrative
          purpose="instruction"
          update="event"
          dataSet={{ testid: 'sokoban-deadlock-recovery' }}
        >
          <Show
            when={props.push}
            fallback={
              <Trans>
                Step back until the warning clears, then try a different push.
              </Trans>
            }
          >
            {(push) => (
              <Trans>
                Step back until you undo move {push().move}, the push from{' '}
                {push().from} to {push().to}.
              </Trans>
            )}
          </Show>
        </Narrative>
      </Show>
      <Section purpose="commands">
        <Action
          scope="item"
          purpose="alternative"
          label={expanded() ? t`Hide explanation` : t`Why am I stuck?`}
          expanded={expanded()}
          run={() => setExpanded(!expanded())}
          dataSet={{ testid: 'sokoban-deadlock-explain' }}
        />
        <Show when={props.onUndo}>
          {(undo) => <StepBack undo={() => undo()()} />}
        </Show>
      </Section>
    </>
  );
}

function StepBack(props: { undo: () => void }) {
  const { t } = useLingui();
  return (
    <Action
      purpose="alternative"
      scope="item"
      label={t`Step back`}
      task="undo-move"
      run={props.undo}
      dataSet={{ testid: 'sokoban-deadlock-undo' }}
    />
  );
}

export function SokobanDeadlockAlert(props: {
  readonly report: SokobanDeadlockReport;
  readonly push: SokobanDeadlockReview['push'];
  readonly disabled: boolean;
  readonly onUndo?: (() => void) | undefined;
}): JSX.Element {
  return (
    <Alerts scope="turn" lifetime="condition">
      <Show when={props.report.deadlocked}>
        <Alert
          severity="warning"
          dataSet={{
            testid: 'sokoban-deadlock',
            kind: props.report.kind ?? 'unknown',
          }}
        >
          <DeadlockAdvice
            report={props.report}
            push={props.push}
            onUndo={props.disabled ? undefined : props.onUndo}
          />
        </Alert>
      </Show>
    </Alerts>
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

type Walk = NonNullable<ReturnType<typeof shorterWalk>>;

function WalkDetails(props: { walk: Walk }) {
  const { t } = useLingui();
  const describe = (steps: readonly SokobanDirection[]) => {
    const names = { up: t`up`, down: t`down`, left: t`left`, right: t`right` };
    return steps.map((step) => names[step]).join(', ');
  };
  const original = () => describe(props.walk.saved);
  return (
    <Section purpose="sequence">
      <Narrative purpose="instruction">
        {t`Save ${props.walk.difference} steps before push ${props.walk.number}`}
      </Narrative>
      <Narrative purpose="body">
        {props.walk.length === props.walk.saved.length
          ? t`Your walk · ${original()}`
          : t`Your walk · ${original()}… (${props.walk.length} steps)`}
      </Narrative>
      <Narrative purpose="body">
        {props.walk.shorter.length
          ? t`Shorter walk from ${props.walk.from} to ${props.walk.to} · ${describe(props.walk.shorter)}`
          : t`No walk needed. You’re already in position at ${props.walk.from}.`}
      </Narrative>
      <Narrative purpose="metadata">
        {t`Keep the same push from ${props.walk.push.from} to ${props.walk.push.to}. The rest of your solution stays the same.`}
      </Narrative>
    </Section>
  );
}

export function WalkReview(props: {
  replay: Replay;
  step: number;
  seek: (step: number) => void;
}) {
  const { t } = useLingui();
  const walk = createMemo(() => shorterWalk(props.replay));
  return (
    <Show when={walk()}>
      {(route) => (
        <>
          <WalkDetails walk={route()} />
          <Section purpose="navigation">
            <Action
              purpose="alternative"
              label={t`Show walk start`}
              disabled={props.step === route().start}
              run={() => props.seek(route().start)}
            />
            <Action
              purpose="alternative"
              label={t`Show push ${route().number}`}
              disabled={props.step === route().pushMove}
              run={() => props.seek(route().pushMove)}
            />
          </Section>
        </>
      )}
    </Show>
  );
}
