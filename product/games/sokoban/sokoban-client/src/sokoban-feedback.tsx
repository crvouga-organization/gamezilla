import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert, Alerts } from '@platform/ui-semantic-client/semantic-state';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { WarehouseWarning } from '@product/sokoban-board-client/warehouse';
import type {
  SokobanDeadlockKind,
  SokobanDeadlockReport,
} from '@product/sokoban-mechanics-shared/sokoban-deadlock';
import type { SokobanDeadlockReview } from '@product/sokoban-shared/sokoban-cues';
import { squareName } from '@product/sokoban-shared/sokoban-notation';
import type {
  SokobanDirection,
  SokobanPosition,
} from '@product/sokoban-shared/sokoban-types';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Match, Show, Switch } from 'solid-js';
import {
  type pushPractice,
  type Replay,
  shorterWalk,
} from './sokoban-board-view';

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
    count: cells.length,
  }));
}

function useGoalConflict() {
  const { t } = useLingui();
  return (count: number, squares: string) => {
    if (count === 1)
      return t`Every goal within reach of ${squares} already has a crate.`;
    if (count === 2)
      return t`Two crates (${squares}) can reach at most one open goal.`;
    return t`Too few open goals within reach of ${squares}.`;
  };
}

function DeadlockMessage(props: {
  readonly kind: SokobanDeadlockKind;
  readonly squares: string;
  readonly count: number;
  readonly expanded: boolean;
}): JSX.Element {
  const goalConflict = useGoalConflict();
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
          {goalConflict(props.count, props.squares)}
          <Show when={props.expanded}>
            {' '}
            <Trans>
              Each crate needs its own goal. If a crate has only one option,
              save that goal for it.
            </Trans>
          </Show>
        </Match>
      </Switch>
    </Narrative>
  );
}

type Advice = {
  readonly report: SokobanDeadlockReport;
  readonly push: SokobanDeadlockReview['push'];
  readonly onUndo: (() => void) | undefined;
};

function DeadlockAdvice(props: Advice & { readonly details?: boolean }) {
  const { t } = useLingui();
  const [showMore, setExpanded] = createSignal(false);
  const expanded = () => props.details === true || showMore();
  const groups = createMemo(() => deadlockGroups(props.report));
  return (
    <>
      <For each={groups()}>
        {(group) => (
          <DeadlockMessage
            kind={group.kind}
            squares={group.squares}
            count={group.count}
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
        <Show when={!props.details}>
          <Action
            scope="item"
            purpose="alternative"
            label={expanded() ? t`Hide explanation` : t`Why am I stuck?`}
            expanded={expanded()}
            run={() => setExpanded(!expanded())}
            dataSet={{ testid: 'sokoban-deadlock-explain' }}
          />
        </Show>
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

function WarningControls(props: Advice) {
  const { t } = useLingui();
  const [open, setOpen] = createSignal(false);
  const close = () => setOpen(false);
  const recover = () => {
    close();
    props.onUndo?.();
  };
  return (
    <>
      <Action
        scope="item"
        purpose="alternative"
        opens="dialog"
        label={t`Why am I stuck?`}
        run={() => setOpen(true)}
        dataSet={{ testid: 'sokoban-deadlock-explain' }}
      />
      <Show when={!open() && props.onUndo}>
        {(undo) => <StepBack undo={() => undo()()} />}
      </Show>
      <Surface
        purpose="details"
        visible={open()}
        title={t`Why am I stuck?`}
        onClose={close}
        closeDataSet={{ testid: 'sokoban-deadlock-close' }}
      >
        <Show when={open()}>
          <DeadlockAdvice
            details
            report={props.report}
            push={props.push}
            onUndo={props.onUndo && recover}
          />
        </Show>
      </Surface>
    </>
  );
}

function shortWarning(report: SokobanDeadlockReport) {
  const { t } = useLingui();
  const crates = report.crates;
  const first = crates[0];
  if (!first) return t`No route to a goal`;
  const squares = crates
    .slice(0, 3)
    .map(({ cell }) => squareName(cell))
    .join(', ');
  if (crates.length > 3)
    return t`${crates.length} crates stuck, including ${squareName(first.cell)}`;
  if (first.kind === 'wall-trap' && crates.length === 1)
    return t`Marked crate ${squares} can’t reach a goal.`;
  if (crates.every(({ kind }) => kind === 'corner'))
    return t`Corner trap at ${squares}.`;
  return t`Stuck at ${squares}.`;
}

function WarehouseNotice(props: Advice) {
  const kind = () => props.report.kind ?? 'unknown';
  return (
    <WarehouseWarning
      kind={kind()}
      message={shortWarning(props.report)}
      fallback={
        <Alerts scope="turn" lifetime="condition">
          <Alert
            severity="warning"
            dataSet={{ testid: 'sokoban-deadlock', kind: kind() }}
          >
            <DeadlockAdvice
              report={props.report}
              push={props.push}
              onUndo={props.onUndo}
            />
          </Alert>
        </Alerts>
      }
    >
      {(focusBoard) => (
        <WarningControls
          report={props.report}
          push={props.push}
          onUndo={
            props.onUndo &&
            (() => {
              focusBoard();
              props.onUndo?.();
            })
          }
        />
      )}
    </WarehouseWarning>
  );
}

export function SokobanDeadlockAlert(props: {
  readonly report: SokobanDeadlockReport;
  readonly push: SokobanDeadlockReview['push'];
  readonly disabled: boolean;
  readonly onUndo?: (() => void) | undefined;
}): JSX.Element {
  return (
    <Show when={props.report.deadlocked}>
      <WarehouseNotice
        report={props.report}
        push={props.push}
        onUndo={props.disabled ? undefined : props.onUndo}
      />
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

type Walk = NonNullable<ReturnType<typeof shorterWalk>>;
type Practice = NonNullable<ReturnType<typeof pushPractice>>;

export function PracticeStatus(props: {
  drill: Practice;
  attempt: ReturnType<Practice['move']>;
}) {
  const { t } = useLingui();
  const description = () => {
    const {
      push: { from, to },
      shortest,
      saved,
    } = props.drill;
    const moves = props.attempt?.position.moves ?? 0;
    if (props.attempt?.kind === 'other') {
      return t`That push goes elsewhere. Push ${from} to ${to}.`;
    }
    if (props.attempt?.kind === 'complete') {
      if (moves > shortest)
        return t`Reached ${to} in ${moves} moves. Try it in ${shortest}.`;
      if (moves < saved)
        return t`Shortest route! Down from ${saved} moves to ${moves}.`;
      if (moves === 1) return t`Shortest route! Just one push.`;
      return t`Shortest route! ${moves} moves.`;
    }
    if (shortest === 1 && moves === 0)
      return t`Push ${from} to ${to} in one move.`;
    return t`Push ${from} to ${to} · Moves ${moves} · Shortest ${shortest}`;
  };
  return (
    <Narrative
      purpose="instruction"
      update="event"
      dataSet={{ testid: 'sokoban-practice-status' }}
    >
      {description()}
    </Narrative>
  );
}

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
        {props.walk.difference === 1
          ? t`Save 1 step before push ${props.walk.number}`
          : t`Save ${props.walk.difference} steps before push ${props.walk.number}`}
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
