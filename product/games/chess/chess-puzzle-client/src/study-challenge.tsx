import { t } from '@lingui/core/macro';
import { assert } from '@platform/assert-shared/singleton';
import { createTimedValue, useClock } from '@platform/clock-client/solid';
import { UTC_DAY_MS } from '@platform/turn-game-shared/daily-puzzles';
import type { PracticeLine } from '@platform/turn-game-shared/game-presentation';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  ended,
  type Mode,
  type Run,
  runIndex,
  scoreRun,
  startRun,
} from '@product/chess-puzzle-shared/study-run';
import { sideToMoveOf } from '@product/chess-rules-shared/fen';
import type { StudyBook } from '@product/chess-study-client/study-book';
import {
  type Session,
  type StudyState,
  useStudySession,
} from '@product/chess-study-client/study-session';
import {
  GameActivity,
  GuidedPlay,
} from '@product/game-ui-client/game-activity';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show, untrack } from 'solid-js';

type Options = {
  book: StudyBook;
  deck: readonly PracticeLine[];
  open: (next: Session) => void;
};
function title(mode: Mode) {
  if (mode === 'daily') return t`Daily tactic`;
  return mode === 'timed' ? t`Three-minute rush` : t`Survival`;
}
function begin(options: Options, run: Run) {
  const line = options.deck[runIndex(run, options.deck.length)];
  if (line) options.open({ practice: true, line, run });
}

export function Challenges(props: { options: Options }) {
  const clock = useClock();
  const today = createTimedValue(
    (now) => startRun('daily', now).day,
    (day) => (day + 1) * UTC_DAY_MS
  );
  const best = props.options.book.runs.best;
  const start = (mode: Mode) =>
    begin(props.options, startRun(mode, clock.now()));
  return (
    <Section purpose="actions">
      <Narrative purpose="label">{t`Practice challenges`}</Narrative>
      <Section purpose="tools">
        <For each={['daily', 'timed', 'survival'] as const}>
          {(mode) => (
            <Action
              purpose="alternative"
              scope="item"
              label={title(mode)}
              run={() => start(mode)}
            />
          )}
        </For>
      </Section>
      <ProgressList options={props.options} />
      <Narrative purpose="metadata">{t`Best scores · Rush ${best().timed} · Survival ${best().survival} · Streak ${best().streak}`}</Narrative>
      <Show when={best().daily === today()}>
        <Narrative purpose="metadata">{t`Daily tactic solved`}</Narrative>
      </Show>
    </Section>
  );
}

function useChallenge(options: Options, first: Run, session: Session) {
  const clock = useClock();
  const [run, setRun] = createSignal(first);
  const size = untrack(() => options.deck.length);
  const deadline = first.deadline;
  const remaining = createTimedValue(
    (now) =>
      deadline === null
        ? null
        : Math.max(0, Math.ceil((deadline - now) / 1000)),
    (left, now) =>
      left && deadline !== null && !ended(run(), size, now)
        ? deadline - (left - 1) * 1000
        : null
  );
  const finished = () => remaining() === 0 || ended(run(), size, clock.now());
  const scored = () => run().count > first.count;
  const state = useStudySession(session, {
    ...options.book,
    recordAttempt: (entry) => {
      const next = scoreRun(run(), first.count, size, {
        correct: entry.result === 'solved',
        now: clock.now(),
      });
      if (next === run()) return;
      setRun(next);
      options.book.recordAttempt(entry);
      options.book.runs.record(next);
    },
  });
  const locked = () => scored() || finished();
  return { state, run, finished, scored, locked, remaining };
}

type Round = ReturnType<typeof useChallenge>;
function RunStatus(props: { round: Round }) {
  const r = props.round;
  const score = r.run;
  const message = () => {
    if (r.remaining() === 0) return t`Time’s up`;
    if (r.scored()) return score().streak ? t`Solved` : t`Missed`;
    if (r.state.waiting()) return t`Opponent replying…`;
    return sideToMoveOf(r.state.fen()) === 'w'
      ? t`White to move`
      : t`Black to move`;
  };
  const timer = () => {
    const seconds = r.remaining() ?? 0;
    return (
      Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
    );
  };
  return (
    <Section purpose="workflow">
      <Show when={r.remaining() !== null}>
        <Narrative purpose="identifier">{t`${timer()} remaining`}</Narrative>
      </Show>
      <Section purpose="announcement">
        <Narrative purpose="instruction">{message()}</Narrative>
        <Narrative purpose="label">{t`Solved ${score().correct} · Streak ${score().streak} · Misses ${score().mistakes}`}</Narrative>
        <Narrative purpose="metadata">
          {r.finished()
            ? t`Challenge complete`
            : score().mode === 'daily'
              ? t`One tactic per round. A new one each day.`
              : t`Solve the set before three misses. No hints.`}
        </Narrative>
      </Section>
    </Section>
  );
}

export function Challenge(props: {
  options: Options;
  session: Session;
  run: Run;
  board: (s: StudyState, locked: () => boolean) => JSX.Element;
  exit: () => void;
}) {
  const round = useChallenge(props.options, props.run, props.session);
  const clock = useClock();
  const back = () =>
    props.options.open({ line: props.session.line, practice: true });
  const next = () => {
    if (round.finished())
      begin(props.options, startRun(props.run.mode, clock.now()));
    else if (round.scored()) begin(props.options, round.run());
  };
  return (
    <GameActivity
      activity="study"
      name={title(props.run.mode)}
      finish={props.exit}
    >
      <GuidedPlay
        task="study"
        objective={<RunStatus round={round} />}
        commands={
          <>
            <Show when={round.locked()}>
              <Action
                purpose="primary"
                label={round.finished() ? t`Play again` : t`Next tactic`}
                run={next}
              />
            </Show>
            <Action
              purpose="alternative"
              label={t`Back to practice`}
              run={back}
            />
          </>
        }
        explanation={
          <Narrative purpose="instruction">{t`Each correct line scores one point. A wrong move ends the tactic and breaks your streak. Leaving ends the run. Best scores are saved separately from ratings.`}</Narrative>
        }
      >
        {props.board(round.state, round.locked)}
      </GuidedPlay>
    </GameActivity>
  );
}

function ProgressList(props: { options: Options }) {
  const [open, toggle] = createSignal(false);
  const ranked = createMemo(() =>
    props.options.deck
      .flatMap((line) => {
        const score = props.options.book.progress(line);
        return score
          ? [{ line, clean: score.clean, attempts: score.attempts }]
          : [];
      })
      .sort((a, b) => {
        assert.positiveInteger(a.attempts, 'tactic attempts must be positive');
        assert.positiveInteger(b.attempts, 'tactic attempts must be positive');
        return a.clean / a.attempts - b.clean / b.attempts;
      })
  );
  return (
    <Show when={ranked().length > 0}>
      <Action
        purpose="alternative"
        expanded={open()}
        label={open() ? t`Hide tactic results` : t`Tactic results`}
        run={() => toggle((v) => !v)}
      />
      <Show when={open()}>
        <Narrative purpose="label">{t`First-try solves · weakest first`}</Narrative>
        <Narrative purpose="metadata">{t`A hint or a wrong move counts once. Select a tactic to practise it again.`}</Narrative>
        <For each={ranked()}>
          {(row) => {
            assert.positiveInteger(
              row.attempts,
              'tactic row attempts must be positive'
            );
            return (
              <Action
                scope="item"
                purpose="alternative"
                label={t`${row.line.title} · ${row.clean}/${row.attempts} · ${Math.round((row.clean * 100) / row.attempts)}%`}
                run={() =>
                  props.options.open({ line: row.line, practice: true })
                }
              />
            );
          }}
        </For>
      </Show>
    </Show>
  );
}
