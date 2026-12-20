import { t } from '@lingui/core/macro';
import { ChessPosition } from '@pkgs/chess-board-root-client-ts/position';
import { formatUci } from '@pkgs/chess-rules-shared-ts/uci';
import {
  GameActivity,
  GuidedPlay,
} from '@pkgs/game-ui-client-ts/game-activity';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type {
  GameStudyProps,
  PracticeLine,
} from '@pkgs/turn-game-shared-ts/game-presentation';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { ResponseField } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show, untrack } from 'solid-js';
import { useChessBoardLook } from './chess-board-preferences';
import {
  moveLabel,
  SavedFilters,
  SavedRow,
  StudyAnnotation,
  StudyCopy,
  StudyImport,
  StudyLoadFailure,
  StudySaveWarning,
  UndoRemoval,
  useGamePicker,
} from './study-annotation';
import {
  type Entry,
  LIMIT,
  MAX_PLIES,
  type StudyBook,
  sameLine,
  useStudyBook,
} from './study-book';
import { StudyEditor, StudyFen } from './study-editor';
import {
  RehearsalProgress,
  RehearsalResult,
  RehearsalStart,
  START,
  tactics,
  trace,
} from './study-lines';
import { COMMENT_LIMIT, NAG_LIMIT } from './study-notes';
import {
  exportLine,
  exportStudy,
  exportVariations,
  MAX_MOVES,
  PGN_LIMIT,
  savedBranches,
} from './study-pgn';
import {
  type LibraryState,
  type Session,
  type StudyState,
  squares,
  useLibrary,
  useStudySession,
} from './study-session';

type StudyProps = {
  readonly open: (session: Session) => void;
  readonly book: StudyBook;
  readonly deck: readonly PracticeLine[];
  readonly root: string;
};

function analysis(position: string, actions: readonly string[] = []): Session {
  return {
    practice: false,
    resume: true,
    line: { position, actions, title: t`Analysis board`, explanation: '' },
  };
}

function StudyBoard(props: { state: StudyState }): JSX.Element {
  const s = props.state;
  const look = useChessBoardLook();
  const candidates = createMemo(() => {
    const arrow = s.arrow();
    return arrow
      ? [arrow]
      : s.choices().flatMap((move) => squares(move.uci) ?? []);
  });
  return (
    <ChessPosition
      activity={s.practice ? 'practice' : 'study'}
      preferences={look}
      fen={s.fen()}
      fenSyncKey={s.revision()}
      orientation={s.flipped() ? 'black' : 'white'}
      interactive={s.interactive()}
      onBrowse={s.waiting() || (s.rehearsal && s.done()) ? undefined : s.browse}
      candidates={candidates()}
      lastMove={squares(s.moves().at(-1)?.uci ?? '')}
      onMove={(move) => s.attempt(formatUci(move))}
      testId={'chess-study-board'}
    />
  );
}

function StudyStatus(props: {
  state: StudyState;
  book: StudyBook;
  leave: (() => void) | undefined;
}): JSX.Element {
  const s = props.state;
  const turn = () =>
    s.fen().split(' ')[1] === 'w' ? t`White to move` : t`Black to move`;
  const message = () => {
    if (s.feedback()) return s.feedback();
    if (s.waiting()) return t`Opponent replying…`;
    if (s.moves().length === MAX_PLIES)
      return t`Line limit reached. Step back to branch.`;
    if (s.status()) return s.status();
    return turn();
  };
  return (
    <Section purpose="announcement">
      <StudySaveWarning book={props.book} leave={props.leave} />
      <Narrative purpose="instruction">{message()}</Narrative>
      <Show
        when={s.rehearsal}
        keyed
        fallback={
          <>
            <Narrative purpose="metadata">
              {s.practice
                ? s.done()
                  ? s.line.explanation
                  : t`Find the continuation. Swipe right from empty space to retry.`
                : t`Tap the last move’s empty origin to undo. Swipe right to rewind or left to follow a line.`}
            </Narrative>
            <Narrative purpose="metadata">
              {s.done()
                ? t`Tap the left half to retry.`
                : t`Swipe vertically from an empty square to flip.`}
            </Narrative>
          </>
        }
      >
        {(run) => <RehearsalProgress run={run} state={s} />}
      </Show>
    </Section>
  );
}

type ActiveProps = StudyProps & { readonly state: StudyState };

function DrillControls(props: ActiveProps): JSX.Element {
  const s = props.state;
  const next = () => {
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
            label={t`Hint`}
            disabled={s.waiting() || !!s.arrow()}
            run={s.reveal}
          />
        }
      >
        <Show
          when={s.rehearsal}
          keyed
          fallback={<Action label={t`Next tactic`} run={next} />}
        >
          {(run) => <RehearsalResult run={run} state={s} open={props.open} />}
        </Show>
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

function BranchControls(props: ActiveProps): JSX.Element {
  const s = props.state;
  const train = (replies: boolean) => props.open(s.practiceLine(replies));
  return (
    <>
      <Action
        scope="item"
        label={t`Practice line`}
        disabled={!s.playable()}
        run={() => train(false)}
      />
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

function PracticeSet(props: { readonly puzzle: StudyProps }): JSX.Element {
  const completed = () =>
    props.puzzle.deck.filter(
      (line) => props.puzzle.book.result(line) === 'solved'
    ).length;
  return (
    <Section purpose="actions">
      <Section purpose="pair">
        <Narrative purpose="label">
          <Trans>Practice set</Trans>
        </Narrative>
        <Narrative purpose="annotation">
          <Trans>
            {completed()} of {props.puzzle.deck.length} mastered
          </Trans>
        </Narrative>
      </Section>
      <Section purpose="tools">
        <For each={[...props.puzzle.deck]}>
          {(line) => (
            <Action
              scope="item"
              purpose="alternative"
              label={
                props.puzzle.book.result(line) === 'solved'
                  ? t`✓ ${line.title}`
                  : props.puzzle.book.result(line) === 'retry'
                    ? t`Retry · ${line.title}`
                    : line.title
              }
              run={() => props.puzzle.open({ line, practice: true })}
            />
          )}
        </For>
      </Section>
      <Action
        purpose="alternative"
        label={
          props.puzzle.root === START
            ? t`Analyze from the start`
            : t`Analyze replay position`
        }
        run={() => props.puzzle.open(analysis(props.puzzle.root))}
      />
    </Section>
  );
}
function Library(props: {
  puzzle: ActiveProps;
  library: LibraryState;
}): JSX.Element {
  const library = props.library;
  const variations = createMemo(() =>
    library.results().filter((entry) => entry.result === 'branch')
  );
  return (
    <Section purpose="actions">
      <PracticeSet puzzle={props.puzzle} />
      <UndoRemoval book={props.puzzle.book} />
      <Show when={library.saved().length}>
        <Action
          purpose="support"
          label={
            library.expanded()
              ? t`Hide saved lines`
              : t`Saved lines (${library.saved().length})`
          }
          run={library.toggle}
        />
        <Show when={library.expanded()}>
          <SavedFilters library={library} />
          <Show when={library.filtering()}>
            <RehearsalStart
              filtered
              entries={variations()}
              side={library.progress() === 'all' ? undefined : library.side()}
              open={props.puzzle.open}
            />
          </Show>
          <For each={library.results().slice(0, library.count())}>
            {(entry) => <SavedRow puzzle={props.puzzle} entry={entry} />}
          </For>
          <Show when={library.count() < library.results().length}>
            <Action
              scope="item"
              purpose="support"
              label={t`Show more`}
              run={library.more}
            />
          </Show>
        </Show>
      </Show>
      <Show when={!props.puzzle.book.saveFailed()}>
        <Narrative purpose="metadata">
          {props.puzzle.book.persistent
            ? t`The latest 48 lines and results are saved on this device. Practice is unrated.`
            : t`Session only. Practice is unrated.`}
        </Narrative>
      </Show>
    </Section>
  );
}

function loadStudy(
  props: Pick<ActiveProps, 'book' | 'open'>,
  lines: Entry[] | null
) {
  const main = lines?.[0];
  if (!lines || !main) return 'invalid';
  const problem = props.book.importStudy(lines);
  if (problem) return problem;
  props.open(analysis(main.position, main.actions));
  return undefined;
}

type PgnProblem = ReturnType<typeof loadStudy> | 'export' | 'line';

function problemText(problem: PgnProblem) {
  if (problem === 'line')
    return t`This line could not be exported. Check the starting position and moves.`;
  if (problem === 'export')
    return t`The saved variations exceed ${MAX_MOVES} half-moves in total or contain an invalid move. Export a starting position or individual lines. Nothing was changed.`;
  if (problem === 'name')
    return t`A line name conflicts with another name or belongs to a shorter version of a saved line. Check the GamezillaLine tags or choose other games. Nothing was saved.`;
  if (problem === 'full')
    return t`Import fewer lines or remove saved lines to make room. Nothing was saved.`;
  if (problem === 'conflict')
    return t`A move has conflicting comments or symbols. Edit the PGN or the saved note and try again. Nothing was saved.`;
  return problem
    ? t`Check each game’s starting position, move numbers, SAN moves, variations, line names, comments and result. Import up to ${MAX_MOVES} half-moves across all games and variations. Nothing was saved.`
    : undefined;
}

function currentPgn(state: StudyState) {
  return exportLine(state.line.position, state.moves(), state.branch()?.notes);
}

type PgnProps = Pick<ActiveProps, 'book' | 'open' | 'state'>;

function StudyExports(props: {
  study: PgnProps;
  disabled: boolean;
  write: (text: string | null, failure?: PgnProblem) => void;
}): JSX.Element {
  const { book, state } = props.study;
  const branches = () => savedBranches(book.entries(), state.line.position);
  return (
    <>
      <Show when={state.moves().length}>
        <Action
          label={t`Export current line to PGN field`}
          disabled={props.disabled}
          run={() => props.write(currentPgn(state), 'line')}
        />
      </Show>
      <Show when={branches().length}>
        <Action
          label={t`Export all saved variations from this starting position`}
          disabled={props.disabled}
          run={() =>
            props.write(exportVariations(book.entries(), state.path()))
          }
        />
      </Show>
      <Show when={book.entries().some((line) => line.result === 'branch')}>
        <Action
          label={t`Export entire study`}
          disabled={props.disabled}
          run={() => props.write(exportStudy(book.entries()))}
        />
        <Show when={book.entries().some((line) => line.lineName)}>
          <Action
            purpose="alternative"
            label={t`Export entire study with line names`}
            disabled={props.disabled}
            run={() => props.write(exportStudy(book.entries(), 'include'))}
          />
          <Narrative purpose="metadata">
            <Trans>
              Only the export with line names includes them. Anyone with that
              PGN can read the names. Other chess apps may ignore these tags.
            </Trans>
          </Narrative>
        </Show>
        <Narrative purpose="metadata">
          <Trans>
            One game per starting position, including variations, comments and
            symbols. Practice results and review dates stay private.
          </Trans>
        </Narrative>
      </Show>
    </>
  );
}

function StudyPgn(props: PgnProps): JSX.Element {
  const [expanded, setExpanded] = createSignal(false);
  const [source, setSource] = createSignal('');
  const [problem, setProblem] = createSignal<PgnProblem>();
  const write = (text: string | null, failure: PgnProblem = 'export') => {
    setProblem(text === null ? failure : undefined);
    if (text !== null) setSource(text);
  };
  const picker = useGamePicker(setProblem);
  return (
    <Section purpose="form">
      <Action
        purpose="support"
        label={expanded() ? t`Hide PGN` : t`Import or export PGN`}
        run={() => setExpanded((v) => !v)}
      />
      <Show when={expanded()}>
        <Show when={!props.state.practice}>
          <StudyExports study={props} disabled={!!source()} write={write} />
        </Show>
        <ResponseField
          meaning="description"
          accessibleName={t`Study PGN`}
          placeholder={t`Paste PGN`}
          value={source()}
          limit={PGN_LIMIT + 1}
          onEdit={(value) => {
            picker.reset();
            setSource(value);
          }}
          help={t`Paste one or more games. For multiple games, end each with a result or * and start the next on a new line. Preview to choose games or import them all. Up to ${LIMIT} lines and ${MAX_MOVES} half-moves in total, including variations. Each move can have up to ${NAG_LIMIT} symbols and a ${COMMENT_LIMIT}-character comment. Clear the field before exporting another line.`}
          invalid={!!problem()}
          error={problemText(problem())}
        />
        <Show when={source().trim() && source()} keyed>
          {(text) => <StudyCopy format="PGN" text={text} />}
        </Show>
        <StudyImport
          picker={picker}
          source={source()}
          load={(lines) => setProblem(loadStudy(props, lines))}
        />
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
        <Show when={!library.filtering()}>
          <RehearsalStart entries={branches()} open={props.open} />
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
      <StudyFen fen={s.fen()} analyze={(fen) => props.open(analysis(fen))} />
      <StudyPgn book={props.book} open={props.open} state={s} />
      <Show when={!s.rehearsal}>
        <Library puzzle={props} library={library} />
      </Show>
    </Section>
  );
}

function Workspace(
  props: StudyProps & { session: Session; onExit: () => void }
): JSX.Element {
  const s = useStudySession(props.session, props.book);
  const [leaving, setLeaving] = createSignal(false);
  return (
    <GameActivity
      activity="study"
      name={s.branch()?.lineName ?? s.line.title}
      finish={() => props.book.finish(props.onExit, () => setLeaving(true))}
    >
      <GuidedPlay
        task="study"
        objective={
          <StudyStatus
            state={s}
            book={props.book}
            leave={leaving() ? props.onExit : undefined}
          />
        }
        commands={
          <Show
            when={s.practice}
            fallback={
              <BranchControls
                open={props.open}
                book={props.book}
                deck={props.deck}
                root={props.root}
                state={s}
              />
            }
          >
            <DrillControls
              open={props.open}
              book={props.book}
              deck={props.deck}
              root={props.root}
              state={s}
            />
          </Show>
        }
        explanation={
          <StudyAside
            open={props.open}
            book={props.book}
            deck={props.deck}
            root={props.root}
            state={s}
          />
        }
      >
        <StudyBoard state={s} />
      </GuidedPlay>
    </GameActivity>
  );
}

export function ChessStudy(props: GameStudyProps): JSX.Element {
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
    const first = deck().find((line) => !builtIn.includes(line));
    if (first) return { line: first, practice: true };
    const root = props.position ?? props.exercises?.[0]?.position;
    if (root) return analysis(root);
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
                open={setSession}
                book={book}
                deck={deck()}
                root={props.position ?? props.exercises?.[0]?.position ?? START}
                onExit={props.onExit}
              />
            )}
          </Show>
        );
      }}
    </Show>
  );
}
