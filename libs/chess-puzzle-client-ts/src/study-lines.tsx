import { t } from '@lingui/core/macro';
import { applyUci, isDrawnPosition } from '@pkgs/chess-rules-shared-ts/moves';
import { createTimedValue } from '@pkgs/clock-client-ts/solid';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { PracticeLine } from '@pkgs/turn-game-shared-ts/game-presentation';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import type { Entry, TrainingSide } from './study-book';
import type { Rehearsal, Session, StudyState } from './study-session';

export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function tactics(): readonly PracticeLine[] {
  return [
    {
      title: t`Royal fork`,
      position: '2q3k1/5ppp/8/3N4/8/8/5PPP/6K1 w - - 0 1',
      actions: ['d5e7', 'g8h8', 'e7c8'],
      explanation: t`The knight checks the king and attacks the queen. The king has to move first.`,
    },
    {
      title: t`Back rank`,
      position: '6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1',
      actions: ['e1e8'],
      explanation: t`The pawns block every escape square. The rook covers the entire back rank.`,
    },
    {
      title: t`Open the diagonal`,
      position:
        'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq g3 0 2',
      actions: ['d8h4'],
      explanation: t`Moving both kingside pawns left the diagonal to e1 undefended. The queen delivers mate.`,
    },
    {
      title: t`Remove the guard`,
      position: '4r1k1/5ppp/8/8/8/8/4QPPP/4R1K1 w - - 0 1',
      actions: ['e2e8'],
      explanation: t`Taking the rook with check removes the only defender of the back rank.`,
    },
    {
      title: t`Knight promotion`,
      position: '8/1P1k4/2q5/8/8/8/7K/8 w - - 0 1',
      actions: ['b7b8n', 'd7e8', 'b8c6'],
      explanation: t`Only a knight promotes with check here. After the king moves, the new knight takes the queen on c6.`,
    },
    {
      title: t`Smothered mate`,
      position: '5r1k/6pp/7N/8/2Q5/8/5PPP/6K1 w - - 0 1',
      actions: ['c4g8', 'f8g8', 'h6f7'],
      explanation: t`The queen draws the rook beside its own king. The knight jumps in where no other piece can block the check.`,
    },
  ];
}

export type StudyMove = {
  readonly fen: string;
  readonly san: string;
  readonly uci: string;
  readonly mate: boolean;
};

export function play(position: string, action: string): StudyMove | null {
  const result = applyUci(position, action);
  if (!result.ok) return null;
  return {
    fen: result.fen,
    san: result.san,
    uci: result.uci,
    mate: result.isCheckmate,
  };
}

export function trace(
  position: string,
  actions: readonly string[],
  mode: 'analysis' | 'rehearsal' = 'analysis'
): StudyMove[] {
  const moves: StudyMove[] = [];
  for (const action of actions) {
    const fen = moves.at(-1)?.fen ?? position;
    if (mode === 'rehearsal' && isDrawnPosition(fen)) return [];
    const next = play(fen, action);
    if (!next) return [];
    moves.push(next);
  }
  return moves;
}

type Open = (session: Session) => void;

function begin(open: Open, rehearsal: Rehearsal) {
  const first = rehearsal.remaining[0];
  if (!first) return;
  open({
    rehearsal,
    practice: true,
    line: {
      position: first.position,
      actions: first.actions,
      title: t`Practice saved variations`,
      explanation: '',
    },
  });
}

function NextReview(props: {
  due: number | null | undefined;
  side?: TrainingSide;
}): JSX.Element {
  const { i18n } = useLingui();
  const date = (due: number) =>
    i18n().date(new Date(due), {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  return (
    <Show when={props.due} keyed>
      {(due) => (
        <Narrative purpose="metadata">
          {props.side === 'white'
            ? t`White review · ${date(due)}`
            : props.side === 'black'
              ? t`Black review · ${date(due)}`
              : t`Next review · ${date(due)}`}
        </Narrative>
      )}
    </Show>
  );
}

export function LineResults(props: { entry: Entry }): JSX.Element {
  return (
    <>
      <Show when={props.entry.training}>
        {(training) => (
          <Narrative purpose="metadata">
            {[
              training().white &&
                (training().white === 'mastered'
                  ? t`Mastered as White`
                  : t`Needs review as White`),
              training().black &&
                (training().black === 'mastered'
                  ? t`Mastered as Black`
                  : t`Needs review as Black`),
            ]
              .filter(Boolean)
              .join(' · ')}
          </Narrative>
        )}
      </Show>
      <NextReview side="white" due={props.entry.schedule?.white?.due} />
      <NextReview side="black" due={props.entry.schedule?.black?.due} />
    </>
  );
}

function priority(entry: Entry, side: TrainingSide) {
  const status = entry.training?.[side];
  if (status === 'review') return -1;
  if (status === 'mastered') return entry.schedule?.[side]?.due ?? 0;
  return Infinity;
}

function queue(entries: readonly Entry[], side: TrainingSide, now: number) {
  const mastered = entries.filter(
    (line) => line.training?.[side] === 'mastered'
  );
  const due = entries.filter((line) => priority(line, side) <= now);
  due.sort((a, b) => priority(a, side) - priority(b, side));
  const dates = mastered
    .map((line) => priority(line, side))
    .filter((at) => at > now);
  return {
    mastered: mastered.length,
    due,
    next: dates.length ? Math.min(...dates) : null,
  };
}

function useReviewQueue(
  entries: () => readonly Entry[],
  side: () => TrainingSide
) {
  return createTimedValue(
    (now) => queue(entries(), side(), now),
    ({ next }, now) =>
      next === null ? null : Math.min(next, now + 7 * 86_400_000)
  );
}

function TrainingSummary(props: {
  entries: readonly Entry[];
  side: TrainingSide;
  review: (entries: readonly Entry[]) => void;
}): JSX.Element {
  const queue = useReviewQueue(
    () => props.entries,
    () => props.side
  );
  const name = () => (props.side === 'white' ? t`White` : t`Black`);
  return (
    <Show when={queue().mastered + queue().due.length}>
      <Section purpose="actions">
        <Narrative purpose="metadata">
          <Trans>
            {name()} · {queue().mastered} mastered · {queue().due.length} to
            review
          </Trans>
        </Narrative>
        <Show
          when={queue().due.length}
          fallback={<NextReview due={queue().next} />}
        >
          <Action
            scope="item"
            purpose="alternative"
            label={t`Review as ${name()}`}
            run={() => props.review(queue().due)}
          />
        </Show>
      </Section>
    </Show>
  );
}

export function firstSide(position: string): TrainingSide {
  return position.split(' ')[1] === 'b' ? 'black' : 'white';
}

function hasTurn(entry: Entry, side: TrainingSide) {
  return entry.actions.length > 1 || firstSide(entry.position) === side;
}

export type Progress = 'all' | 'unfinished' | 'due';

export function useTrainingFilter(
  found: () => readonly Entry[],
  progress: () => Progress,
  side: () => TrainingSide
) {
  const branches = createMemo(() =>
    found().filter(
      (entry) => entry.result === 'branch' && hasTurn(entry, side())
    )
  );
  const reviews = useReviewQueue(
    () => (progress() === 'due' ? branches() : []),
    side
  );
  return createMemo(() => {
    if (progress() === 'due') return reviews().due;
    if (progress() === 'unfinished')
      return branches().filter(
        (entry) => entry.training?.[side()] !== 'mastered'
      );
    return found();
  });
}

const sides = ['white', 'black'] as const;

type StartProps = {
  entries: readonly Entry[];
  open: Open;
  filtered?: boolean;
  side?: TrainingSide | undefined;
};

function useStart(props: StartProps) {
  const [unavailable, setUnavailable] = createSignal<readonly Entry[]>();
  const start = (side: TrainingSide, entries = props.entries) => {
    const remaining = entries.filter(
      (entry) =>
        hasTurn(entry, side) &&
        trace(entry.position, entry.actions, 'rehearsal').length > 0
    );
    if (!remaining.length) {
      setUnavailable(props.entries);
      return;
    }
    begin(props.open, { remaining, total: remaining.length, side });
  };
  const playable = () => {
    if (props.side) return [props.side];
    const order =
      firstSide(props.entries[0]?.position ?? '') === 'black'
        ? [...sides].reverse()
        : sides;
    return order.filter((side) =>
      props.entries.some((entry) => hasTurn(entry, side))
    );
  };
  return { unavailable, start, playable };
}

export function RehearsalStart(props: StartProps): JSX.Element {
  const { unavailable, start, playable } = useStart(props);
  return (
    <Show when={props.entries.length}>
      <Section purpose="actions">
        <Narrative purpose="label">
          {props.filtered
            ? t`Practice matching variations (${props.entries.length})`
            : t`Practice saved variations`}
        </Narrative>
        <Narrative purpose="metadata">
          <Trans>
            Finish without hints or mistakes to master a line. Review it after
            1, 3, 7, 14 and then 30 days. Missed lines return right away.
          </Trans>
        </Narrative>
        <Section purpose="tools">
          <For each={playable()}>
            {(side) => (
              <Action
                scope="item"
                label={side === 'black' ? t`Play as Black` : t`Play as White`}
                run={() => start(side)}
              />
            )}
          </For>
        </Section>
        <Show when={!props.side}>
          <For each={sides}>
            {(side) => (
              <TrainingSummary
                entries={props.entries}
                side={side}
                review={(entries) => start(side, entries)}
              />
            )}
          </For>
        </Show>
        <Show when={unavailable() === props.entries}>
          <Narrative purpose="instruction" update="event">
            <Trans>No playable variations for this side.</Trans>
          </Narrative>
        </Show>
      </Section>
    </Show>
  );
}

export function RehearsalProgress(props: {
  run: Rehearsal;
  state: StudyState;
}): JSX.Element {
  const { run, state } = props;
  const completed = () =>
    run.total -
    run.remaining.length +
    Number(state.done() && !state.assisted());
  return (
    <>
      <Narrative purpose="metadata" update="event">
        <Trans>
          {completed()} of {run.total} variations mastered
        </Trans>
      </Narrative>
      <Narrative purpose="metadata">
        {completed() === run.total
          ? t`All variations complete!`
          : state.assisted()
            ? t`Retry to count this line.`
            : state.done()
              ? t`Continue with a different variation.`
              : t`Play any remaining variation in this run.`}
      </Narrative>
      <NextReview due={state.nextReview()} />
    </>
  );
}

export function RehearsalResult(props: {
  run: Rehearsal;
  state: StudyState;
  open: Open;
}): JSX.Element {
  const { state, run } = props;
  const next = () => {
    const completed = state.matching();
    const remaining = run.remaining.filter((entry) => entry !== completed);
    begin(props.open, { ...run, remaining });
  };
  return (
    <Show
      when={!state.assisted()}
      fallback={<Action label={t`Retry line`} run={state.reset} />}
    >
      <Show when={run.remaining.length > 1}>
        <Action label={t`Next variation`} run={next} />
      </Show>
    </Show>
  );
}
