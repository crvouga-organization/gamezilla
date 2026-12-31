import { t } from '@lingui/core/macro';
import { assert } from '@platform/assert-shared/singleton';
import { Trans } from '@platform/lingui-solid-client/macro';
import type {
  GameStudyProps,
  PracticeLine,
} from '@platform/turn-game-shared/game-presentation';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { StudyExplorer } from '@product/chess-study-client/opening-explorer';
import {
  MAX_PLIES,
  sameLine,
  useStudyBook,
} from '@product/chess-study-client/study-book';
import type { ComputerGame } from '@product/chess-study-client/study-computer';
import { START, tactics, trace } from '@product/chess-study-client/study-lines';
import {
  analysis,
  gameAnalysis,
  type Session,
  type StudyState,
  savedBranches,
  useStudySession,
} from '@product/chess-study-client/study-session';
import {
  GameActivity,
  GuidedPlay,
} from '@product/game-ui-client/game-activity';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show, untrack } from 'solid-js';
import {
  moveLabel,
  StudyAnnotation,
  StudyLoadFailure,
  StudySaveWarning,
} from './study-annotation';
import { ComputerPractice, StudyBoard, StudyStatus } from './study-board';
import { Challenge } from './study-challenge';
import { StudyEditor } from './study-editor';
import { StudyFen, StudyPgn } from './study-exchange';
import { Library, type StudyProps, useLibrary } from './study-library';
import { RehearsalResult, RehearsalStart } from './study-lines';
import {
  CastleControls,
  ComputerStart,
  StudyTools,
  variantName,
} from './study-tools';

type ActiveProps = StudyProps & { readonly state: StudyState };

function DrillControls(
  props: ActiveProps & { start: (config: ComputerGame) => void }
): JSX.Element {
  const s = props.state;
  const next = () => {
    if (props.deck.length === 0) return;
    assert.positiveInteger(
      props.deck.length,
      'study drill deck must be non-empty'
    );
    const index = props.deck.findIndex((line) => sameLine(line, s.line));
    const line = props.deck[(index + 1) % props.deck.length];
    if (line) props.open({ line, practice: true });
  };
  return (
    <>
      <Show
        when={s.done()}
        fallback={
          <Action
            purpose="alternative"
            label={t`Hint`}
            disabled={s.waiting() || !!s.arrow()}
            run={s.reveal}
          />
        }
      >
        <Show
          when={s.rehearsal}
          keyed
          fallback={
            <Action purpose="primary" label={t`Next tactic`} run={next} />
          }
        >
          {(run) => <RehearsalResult run={run} state={s} open={props.open} />}
        </Show>
      </Show>
      <Show when={!s.rehearsal}>
        <ComputerStart start={props.start} />
      </Show>
      <Action
        purpose="alternative"
        label={t`Analyze`}
        run={() => {
          const path = s.path();
          if (!s.rehearsal && path.actions.length)
            props.book.save({ ...path, result: 'branch' });
          props.open(analysis(path.position, path.actions));
        }}
      />
    </>
  );
}

function BranchControls(
  props: ActiveProps & { start: (config: ComputerGame) => void }
): JSX.Element {
  const s = props.state;
  if (s.variant)
    return (
      <>
        <CastleControls state={s} />
        <Action
          purpose="alternative"
          label={t`Undo move`}
          disabled={!s.moves().length}
          run={() => s.browse('back')}
        />
        <ComputerStart state={s} start={props.start} />
        <Action
          label={t`Standard study`}
          purpose="alternative"
          run={() => props.open(analysis(s.fen()))}
        />
      </>
    );
  const train = (replies: boolean) => props.open(s.practiceLine(replies));
  return (
    <>
      <StudyExplorer
        position={s.fen()}
        disabled={!s.interactive()}
        line={s
          .moves()
          .map((move) => move.san)
          .join(' ')}
        play={s.attempt}
        back={() => s.browse('back')}
      />
      <Action
        purpose="alternative"
        scope="item"
        label={t`Practice line`}
        disabled={!s.playable()}
        run={() => train(false)}
      />
      <ComputerStart state={s} start={props.start} />
      <StudyEditor fen={s.fen()} analyze={(fen) => props.open(analysis(fen))} />
      <Show when={s.moves().length >= 2}>
        <Action
          scope="item"
          purpose="alternative"
          label={t`Practice replies`}
          disabled={!s.playable()}
          run={() => train(true)}
        />
      </Show>
    </>
  );
}
function BranchHistory(props: { state: StudyState }): JSX.Element {
  const s = props.state;
  return (
    <Section purpose="sequence">
      <Show when={s.variation().length}>
        <Narrative purpose="label">
          <Show
            when={s.branch()?.lineName}
            fallback={<Trans>Jump to a move</Trans>}
          >
            {(name) => <Trans>Jump to a move in {name()}</Trans>}
          </Show>
        </Narrative>
        <Section purpose="tools">
          <Action
            scope="item"
            purpose="alternative"
            label={t`Start`}
            selected={!s.moves().length}
            run={() => s.jump(0)}
          />
          <For each={s.variation()}>
            {(move, index) => (
              <Action
                scope="item"
                purpose="alternative"
                label={moveLabel(
                  s.line.position,
                  index(),
                  move.san,
                  s.branch()?.notes?.[index() + 1]
                )}
                selected={s.moves().length === index() + 1}
                run={() => s.jump(index() + 1)}
              />
            )}
          </For>
        </Section>
      </Show>
      <Show when={s.choices().length > 1}>
        <Narrative purpose="label">
          <Trans>Saved continuations</Trans>
        </Narrative>
        <Section purpose="tools">
          <For each={s.choices()}>
            {(move) => (
              <Action
                scope="item"
                purpose="alternative"
                label={move.san}
                run={() => s.attempt(move.uci)}
              />
            )}
          </For>
        </Section>
      </Show>
    </Section>
  );
}

function StudyAside(props: ActiveProps): JSX.Element {
  const s = props.state;
  const library = useLibrary(props);
  const branches = createMemo(() =>
    savedBranches(props.book.entries(), s.line.position)
  );
  return (
    <Section purpose="workflow">
      <StudySaveWarning book={props.book} retry />
      <Show when={!s.practice}>
        <Show when={!s.variant}>
          <StudyTools
            state={s}
            load={(line) =>
              props.open(analysis(line.position, line.actions, line.variant))
            }
          />
          <Show when={!library.filtering()}>
            <RehearsalStart entries={branches()} open={props.open} />
          </Show>
        </Show>
        <BranchHistory state={s} />
        <Show when={s.branch() && s.moves().at(-1)} keyed>
          {(move) => (
            <StudyAnnotation
              state={s}
              move={moveLabel(s.line.position, s.moves().length - 1, move.san)}
            />
          )}
        </Show>
      </Show>
      <Show when={s.practice && s.moves().length > 0}>
        <Narrative purpose="identifier">
          {s
            .moves()
            .map((m) => m.san)
            .join('  ')}
        </Narrative>
      </Show>
      <StudyFen
        fen={s.fen()}
        outcome={s.outcome()}
        analyze={(fen, variant) => props.open(analysis(fen, [], variant))}
      />
      <StudyPgn book={props.book} open={props.open} state={s} />
      <Show when={!s.rehearsal}>
        <Library puzzle={props} library={library} />
      </Show>
    </Section>
  );
}

function Workspace(
  props: StudyProps & { session: Session; onExit: () => void; review: boolean }
): JSX.Element {
  if (props.session.run)
    return (
      <Challenge
        options={props}
        session={props.session}
        run={props.session.run}
        exit={props.onExit}
        board={(state, locked) => <StudyBoard state={state} locked={locked} />}
      />
    );
  const s = useStudySession(props.session, props.book);
  const [computer, start] = createSignal<ComputerGame>();
  return (
    <Show
      when={computer()}
      keyed
      fallback={
        <StudyWorkspace
          review={props.review}
          open={props.open}
          book={props.book}
          deck={props.deck}
          root={props.root}
          onExit={props.onExit}
          state={s}
          start={start}
        />
      }
    >
      {(config) => (
        <ComputerPractice
          start={start}
          config={config}
          back={() => start(undefined)}
          analyze={(actions) =>
            props.open({
              ...analysis(config.position, actions, config.variant),
              temporary: true,
            })
          }
        />
      )}
    </Show>
  );
}

type WorkspaceProps = ActiveProps & {
  review: boolean;
  onExit: () => void;
  start: (config: ComputerGame) => void;
};
function studyTitle(s: StudyState) {
  return s.variant
    ? variantName(s.variant)
    : (s.branch()?.lineName ?? s.line.title);
}

function reviewSession(line: PracticeLine): Session {
  return { line, practice: false, resume: true, temporary: true };
}

function ReplayControls(props: { state: StudyState }) {
  const s = props.state;
  const beginning = () => !s.moves().length;
  const end = () => s.moves().length === s.variation().length;
  return (
    <>
      <Action
        scope="item"
        purpose="alternative"
        label={t`First position`}
        disabled={beginning()}
        run={() => s.browse('start')}
      />
      <Action
        scope="item"
        purpose="alternative"
        label={t`Previous move`}
        disabled={beginning()}
        run={() => s.browse('back')}
      />
      <Action
        scope="item"
        purpose="alternative"
        label={t`Next move`}
        disabled={end()}
        run={() => s.browse('forward')}
      />
      <Action
        scope="item"
        purpose="alternative"
        label={t`Last position`}
        disabled={end()}
        run={() => s.browse('end')}
      />
    </>
  );
}

function ReplaySummary(props: { state: StudyState }) {
  const s = props.state;
  const recent = () => {
    const moves = s.moves();
    const start = Math.max(0, moves.length - 4);
    return moves
      .slice(start)
      .map((m, i) => moveLabel(s.line.position, start + i, m.san))
      .join('  ');
  };
  return (
    <>
      <Narrative purpose="label">{s.line.explanation}</Narrative>
      <Narrative purpose="identifier">{recent()}</Narrative>
    </>
  );
}

function studyCommands(props: WorkspaceProps) {
  if (props.review) return <ReplayControls state={props.state} />;
  if (props.state.practice)
    return (
      <DrillControls
        start={props.start}
        open={props.open}
        book={props.book}
        deck={props.deck}
        root={props.root}
        state={props.state}
      />
    );
  return (
    <BranchControls
      start={props.start}
      open={props.open}
      book={props.book}
      deck={props.deck}
      root={props.root}
      state={props.state}
    />
  );
}

function StudyWorkspace(props: WorkspaceProps) {
  const s = props.state;
  const [leaving, setLeaving] = createSignal(false);
  return (
    <GameActivity
      activity="study"
      name={props.review ? s.line.title : studyTitle(s)}
      finish={() => props.book.finish(props.onExit, () => setLeaving(true))}
    >
      <GuidedPlay
        task="study"
        objective={
          <>
            <Show when={props.review}>
              <ReplaySummary state={s} />
            </Show>
            <StudyStatus
              state={s}
              book={props.book}
              leave={leaving() ? props.onExit : undefined}
            />
          </>
        }
        commands={studyCommands(props)}
        explanation={
          <StudyAside
            open={props.open}
            book={props.book}
            deck={props.deck}
            root={props.root}
            state={props.state}
          />
        }
      >
        <StudyBoard state={s} />
      </GuidedPlay>
    </GameActivity>
  );
}

/** Guided chess study: the board, the lesson steps and the tools to browse and try lines. */
export function ChessStudy(
  props: GameStudyProps & { readonly review?: PracticeLine }
): JSX.Element {
  const book = useStudyBook();
  const builtIn = tactics();
  const deck = createMemo(() => [
    ...(props.exercises ?? []).filter(
      (line) =>
        line.actions.length <= MAX_PLIES &&
        trace(line.position, line.actions).length > 0
    ),
    ...builtIn,
  ]);
  const [session, setSession] = createSignal<Session>();
  const initial = (): Session => {
    if (props.review) return reviewSession(props.review);
    const first = deck().find((line) => !builtIn.includes(line));
    if (first) return { line: first, practice: true };
    const root = props.position ?? props.exercises?.[0]?.position;
    if (root) return gameAnalysis(root);
    const line =
      deck().find((item) => book.result(item) === 'retry') ??
      deck().find((item) => !book.result(item)) ??
      deck()[0];
    return line ? { line, practice: true } : analysis(START);
  };
  return (
    <Show
      when={book.ready()}
      fallback={<StudyLoadFailure book={book} onExit={props.onExit} />}
    >
      {(_ready) => {
        const start = untrack(initial);
        return (
          <Show when={session() ?? start} keyed>
            {(current) => (
              <Workspace
                session={current}
                review={current.line === props.review}
                open={setSession}
                book={book}
                deck={deck()}
                root={
                  props.review?.position ??
                  props.position ??
                  props.exercises?.[0]?.position ??
                  START
                }
                onExit={props.onExit}
              />
            )}
          </Show>
        );
      }}
    </Show>
  );
}
