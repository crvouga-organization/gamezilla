import { t } from '@lingui/core/macro';
import { applyUci, isDrawnPosition } from '@pkgs/chess-rules-shared-ts/moves';
import { isSquare } from '@pkgs/chess-rules-shared-ts/squares';
import { parseUci } from '@pkgs/chess-rules-shared-ts/uci';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { PracticeLine } from '@pkgs/turn-game-shared-ts/game-presentation';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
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

export function squares(action: string) {
  const move = parseUci(action);
  if (!move || !isSquare(move.from) || !isSquare(move.to)) return null;
  return { from: move.from, to: move.to };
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

export function LineResults(props: { entry: Entry }): JSX.Element {
  return (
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
  );
}

function TrainingSummary(props: {
  entries: readonly Entry[];
  side: TrainingSide;
  review: () => void;
}): JSX.Element {
  const count = (status: 'mastered' | 'review') =>
    props.entries.filter((entry) => entry.training?.[props.side] === status)
      .length;
  const name = () => (props.side === 'white' ? t`White` : t`Black`);
  return (
    <Show when={count('mastered') + count('review')}>
      <Section purpose="pair">
        <Narrative purpose="metadata">
          <Trans>
            {name()} · {count('mastered')} mastered · {count('review')} to
            review
          </Trans>
        </Narrative>
        <Show when={count('review')}>
          <Action
            scope="item"
            purpose="alternative"
            label={t`Review as ${name()}`}
            run={props.review}
          />
        </Show>
      </Section>
    </Show>
  );
}

function trainingEntries(
  entries: readonly Entry[],
  replies: boolean,
  review?: TrainingSide
) {
  return entries.filter(
    (entry) =>
      (!review || entry.training?.[review] === 'review') &&
      entry.actions.length > Number(replies) &&
      trace(entry.position, entry.actions, 'rehearsal').length > 0
  );
}

export function RehearsalStart(props: {
  entries: readonly Entry[];
  position: string;
  open: Open;
}): JSX.Element {
  const black = () => props.position.split(' ')[1] === 'b';
  const [unavailable, setUnavailable] = createSignal(false);
  const start = (replies: boolean, review?: TrainingSide) => {
    const remaining = trainingEntries(props.entries, replies, review);
    setUnavailable(!remaining.length);
    begin(props.open, { remaining, total: remaining.length, replies });
  };
  return (
    <Show when={props.entries.length}>
      <Section purpose="actions">
        <Narrative purpose="label">
          <Trans>Practice saved variations</Trans>
        </Narrative>
        <Narrative purpose="metadata">
          <Trans>
            Finish a variation without hints or mistakes to master it. Review
            repeats lines that needed help, separately for each side.
          </Trans>
        </Narrative>
        <Section purpose="tools">
          <Action
            scope="item"
            label={black() ? t`Play as Black` : t`Play as White`}
            run={() => start(false)}
          />
          <Show when={props.entries.some((entry) => entry.actions.length > 1)}>
            <Action
              scope="item"
              label={black() ? t`Play as White` : t`Play as Black`}
              run={() => start(true)}
            />
          </Show>
        </Section>
        <TrainingSummary
          entries={props.entries}
          side="white"
          review={() => start(black(), 'white')}
        />
        <TrainingSummary
          entries={props.entries}
          side="black"
          review={() => start(!black(), 'black')}
        />
        <Show when={unavailable()}>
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
