import { t } from '@lingui/core/macro';
import { ChessPosition } from '@pkgs/chess-board-root-client-ts/position';
import { formatUci } from '@pkgs/chess-rules-shared-ts/uci';
import { useClipboard } from '@pkgs/device-client-ts/solid';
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
import {
  createMemo,
  createSignal,
  For,
  Match,
  Show,
  Switch,
  untrack,
} from 'solid-js';
import { useChessBoardLook } from './chess-board-preferences';
import { moveLabel, StudyAnnotation } from './study-annotation';
import {
  type Entry,
  MAX_PLIES,
  type StudyBook,
  sameLine,
  useStudyBook,
} from './study-book';
import { START, squares, tactics, trace } from './study-lines';
import { COMMENT_LIMIT, indexNotes, NAG_LIMIT } from './study-notes';
import {
  exportLine,
  exportVariations,
  importPgn,
  PGN_LIMIT,
  savedBranches,
} from './study-pgn';
import {
  type Session,
  type StudyState,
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
      onBrowse={s.waiting() ? undefined : s.browse}
      candidates={candidates()}
      lastMove={squares(s.moves().at(-1)?.uci ?? '')}
      onMove={(move) => s.attempt(formatUci(move))}
      testId={'chess-study-board'}
    />
  );
}

function StudyStatus(props: { state: StudyState }): JSX.Element {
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
      <Narrative purpose="instruction">{message()}</Narrative>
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
        <Action label={t`Next tactic`} run={next} />
      </Show>
      <Action
        purpose="alternative"
        label={t`Analyze`}
        run={() => {
          const path = s.path();
          if (path.actions.length)
            props.book.save({ ...path, result: 'branch' });
          props.open(analysis(path.position, path.actions));
        }}
      />
    </>
  );
}

function BranchControls(props: ActiveProps): JSX.Element {
  const s = props.state;
  const train = (reply: boolean) => {
    const path = s.path();
    const line = {
      position: reply ? (s.moves()[0]?.fen ?? path.position) : path.position,
      actions: reply ? path.actions.slice(1) : path.actions,
      title: t`My line`,
      explanation: t`You reproduced your variation.`,
    };
    props.book.save({ ...line, result: 'retry' });
    props.open({ line, practice: true });
  };
  return (
    <>
      <Action
        scope="item"
        label={t`Practice line`}
        disabled={!s.moves().length}
        run={() => train(false)}
      />
      <Show when={s.moves().length >= 2}>
        <Action
          scope="item"
          purpose="alternative"
          label={t`Practice replies`}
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
          <Trans>Jump to a move</Trans>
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

function SavedRow(
  props: { readonly puzzle: StudyProps } & { entry: Entry }
): JSX.Element {
  const entry = props.entry;
  const moves = trace(entry.position, entry.actions);
  const name = moves.map((m) => m.san).join(' ');
  const line = {
    ...entry,
    title: t`Saved line`,
    explanation: t`You found the saved continuation.`,
  };
  return (
    <Section purpose="exercise">
      <Narrative purpose="instruction">{name || t`Unavailable line`}</Narrative>
      <Section purpose="tools">
        <Action
          scope="item"
          disabled={!moves.length}
          label={
            entry.result === 'branch'
              ? t`Resume`
              : entry.result === 'retry'
                ? t`Retry`
                : t`Practice again`
          }
          run={() =>
            props.puzzle.open({
              line,
              practice: entry.result !== 'branch',
              resume: entry.result === 'branch',
            })
          }
        />
        <Action
          scope="item"
          purpose="support"
          label={t`Remove`}
          run={() => props.puzzle.book.remove(entry)}
        />
      </Section>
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
function Library(props: { readonly puzzle: StudyProps }): JSX.Element {
  const [expanded, setExpanded] = createSignal(false);
  const saved = () =>
    props.puzzle.book
      .entries()
      .filter(
        (entry) =>
          entry.result === 'branch' ||
          !props.puzzle.deck.some((line) => sameLine(line, entry))
      );
  const [count, setCount] = createSignal(4);
  return (
    <Section purpose="actions">
      <PracticeSet puzzle={props.puzzle} />{' '}
      <Show when={saved().length}>
        <Action
          purpose="support"
          label={
            expanded()
              ? t`Hide saved lines`
              : t`Saved lines (${saved().length})`
          }
          run={() => setExpanded((v) => !v)}
        />
        <Show when={expanded()}>
          <For each={saved().slice(0, count())}>
            {(entry) => <SavedRow puzzle={props.puzzle} entry={entry} />}
          </For>
          <Show when={count() < saved().length}>
            <Action
              scope="item"
              purpose="support"
              label={t`Show more`}
              run={() => setCount((n) => n + 4)}
            />
          </Show>
        </Show>
      </Show>
      <Narrative purpose="metadata">
        {props.puzzle.book.persistent
          ? t`The latest 48 lines and results are saved on this device. Practice is unrated.`
          : t`Session only. Practice is unrated.`}
      </Narrative>
    </Section>
  );
}

function loadStudy(props: Pick<ActiveProps, 'book' | 'open'>, source: string) {
  const lines = importPgn(source);
  const main = lines?.[0];
  if (!lines || !main) return 'invalid';
  if (!indexNotes([...props.book.entries(), ...lines])) return 'conflict';
  if (!props.book.importLines(lines)) return 'full';
  props.open(analysis(main.position, main.actions));
  return undefined;
}

type PgnProblem = ReturnType<typeof loadStudy> | 'export' | 'line';

function problemText(problem: PgnProblem) {
  if (problem === 'line')
    return t`This line could not be exported. Check the starting position and moves.`;
  if (problem === 'export')
    return t`The saved variations exceed the PGN limits or contain an invalid move. Export individual lines instead. Nothing was changed.`;
  if (problem === 'full')
    return t`Remove saved lines to make room for this game.`;
  if (problem === 'conflict')
    return t`A move has conflicting comments or symbols. Edit the PGN or the saved note and try again. Nothing was saved.`;
  return problem
    ? t`Check the starting position, move numbers, SAN moves, variations and comments. Nothing was saved.`
    : undefined;
}

function currentPgn(state: StudyState) {
  return exportLine(state.line.position, state.moves(), state.branch()?.notes);
}

type PgnProps = Pick<ActiveProps, 'book' | 'open' | 'state'>;

function StudyCopyPgn(props: { readonly text: string }): JSX.Element {
  const clipboard = useClipboard();
  const [status, setStatus] = createSignal<
    'ready' | 'pending' | 'copied' | 'failed'
  >('ready');
  async function copy() {
    if (status() === 'pending') return;
    setStatus('pending');
    try {
      await clipboard.writeText(props.text);
      setStatus('copied');
    } catch {
      setStatus('failed');
    }
  }
  return (
    <>
      <Action
        purpose="alternative"
        label={status() === 'pending' ? t`Copying PGN…` : t`Copy PGN`}
        disabled={status() === 'pending'}
        run={() => void copy()}
      />
      <Narrative purpose="metadata" update="event">
        <Switch>
          <Match when={status() === 'copied'}>
            <Trans>PGN copied.</Trans>
          </Match>
          <Match when={status() === 'failed'}>
            <Trans>
              Couldn’t copy PGN. Try again or select the text above and copy it
              manually.
            </Trans>
          </Match>
        </Switch>
      </Narrative>
    </>
  );
}

function hasSavedBranches(props: PgnProps) {
  return (
    !props.state.practice &&
    savedBranches(props.book.entries(), props.state.line.position).length > 0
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
  const load = () => setProblem(loadStudy(props, source()));
  return (
    <Section purpose="form">
      <Action
        purpose="support"
        label={expanded() ? t`Hide PGN` : t`Import or export PGN`}
        run={() => setExpanded((v) => !v)}
      />
      <Show when={expanded()}>
        <Show when={!props.state.practice && props.state.moves().length}>
          <Action
            label={t`Export current line to PGN field`}
            disabled={!!source()}
            run={() => write(currentPgn(props.state), 'line')}
          />
        </Show>
        <Show when={hasSavedBranches(props)}>
          <Action
            label={t`Export all saved variations from this starting position`}
            disabled={!!source()}
            run={() =>
              write(exportVariations(props.book.entries(), props.state.path()))
            }
          />
        </Show>
        <ResponseField
          meaning="description"
          accessibleName={t`Study PGN`}
          placeholder={t`Paste PGN`}
          value={source()}
          limit={PGN_LIMIT + 1}
          onEdit={(value) => {
            setSource(value);
            setProblem(undefined);
          }}
          help={t`Paste one game with variations. Up to 64 half-moves per line and 256 total. Each move can have up to ${NAG_LIMIT} symbols and a ${COMMENT_LIMIT}-character comment. Clear the field before exporting another line.`}
          invalid={!!problem()}
          error={problemText(problem())}
        />
        <Show when={source().trim() && source()} keyed>
          {(text) => <StudyCopyPgn text={text} />}
        </Show>
        <Action
          label={t`Import and analyze`}
          disabled={!source().trim()}
          run={load}
        />
      </Show>
    </Section>
  );
}

function StudyAside(props: ActiveProps): JSX.Element {
  const s = props.state;
  return (
    <Section purpose="workflow">
      <Show when={!s.practice}>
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
      <StudyPgn book={props.book} open={props.open} state={s} />
      <Library puzzle={props} />
    </Section>
  );
}

function Workspace(
  props: StudyProps & { session: Session; onExit: () => void }
): JSX.Element {
  const s = useStudySession(props.session, props.book);
  return (
    <GameActivity activity="study" name={s.line.title} finish={props.onExit}>
      <GuidedPlay
        task="study"
        objective={<StudyStatus state={s} />}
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
    <Show when={book.ready()}>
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
