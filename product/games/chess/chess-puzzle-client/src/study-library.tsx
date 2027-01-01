import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { PracticeLine } from '@platform/turn-game-shared/game-presentation';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section, Topics } from '@platform/ui-semantic-client/semantic-section';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import {
  type Entry,
  type StudyBook,
  type StudyPath,
  sameLine,
  startsWith,
  type TrainingSide,
} from '@product/chess-study-client/study-book';
import {
  analysis,
  lineNotation,
  type Session,
  type StudyState,
  savedBranches,
} from '@product/chess-study-client/study-session';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import {
  SavedFilters,
  SavedRow,
  StudySaveWarning,
  UndoRemoval,
} from './study-annotation';
import { Challenges } from './study-challenge';
import { StudyFen, StudyPgn } from './study-exchange';
import {
  type Progress,
  RehearsalStart,
  useTrainingFilter,
} from './study-lines';

export type StudyProps = {
  readonly open: (session: Session) => void;
  readonly book: StudyBook;
  readonly deck: readonly PracticeLine[];
  readonly root: string;
};

function normalize(value: string) {
  return value.trim().toLowerCase().replaceAll(/\s+/g, ' ');
}

function matches(entry: Entry, query: string) {
  return (
    !query ||
    normalize(entry.lineName ?? '').includes(query) ||
    normalize(lineNotation(entry).notation).includes(query)
  );
}

const PAGE_SIZE = 4;

export function useLibraryFilters() {
  const [query, setQuery] = createSignal('');
  const [progress, setProgress] = createSignal<Progress>('all');
  const [side, setSide] = createSignal<TrainingSide>('white');
  const [count, setCount] = createSignal(PAGE_SIZE);
  const reset = () => {
    setQuery('');
    setProgress('all');
    setSide('white');
    setCount(PAGE_SIZE);
  };
  return {
    query,
    progress,
    side,
    reset,
    count,
    more: () => setCount((value) => value + PAGE_SIZE),
    search: (value: string) => {
      setQuery(value);
      setCount(PAGE_SIZE);
    },
    select: (value: Progress) => {
      setProgress(value);
      setCount(PAGE_SIZE);
    },
    changeSide: (value: TrainingSide) => {
      setSide(value);
      setCount(PAGE_SIZE);
    },
  };
}

type Filters = ReturnType<typeof useLibraryFilters>;

function useLibrary(puzzle: StudyProps, filters: Filters) {
  const { query, progress, side } = filters;
  const saved = createMemo(() =>
    puzzle.book
      .entries()
      .filter(
        (entry) =>
          entry.result === 'branch' ||
          !puzzle.deck.some((line) => sameLine(line, entry))
      )
  );
  const filtering = () =>
    saved().length > 0 && (!!query().trim() || progress() !== 'all');
  const found = createMemo(() => {
    const term = normalize(query());
    return saved().filter((entry) => matches(entry, term));
  });
  const results = useTrainingFilter(found, progress, side);
  return { ...filters, saved, filtering, results };
}

export type LibraryState = ReturnType<typeof useLibrary>;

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
    </Section>
  );
}

type ActiveStudy = StudyProps & { readonly state: StudyState };

function SaveLine(props: {
  book: StudyBook;
  path: StudyPath;
  reset: () => void;
}) {
  const [error, setError] = createSignal('');
  const save = () => {
    const result = props.book.importStudy([
      { ...props.path, result: 'branch' },
    ]);
    if (!result) {
      props.reset();
      return;
    }
    setError(
      result === 'full'
        ? t`Remove a saved line to make room. Nothing was replaced.`
        : t`This line could not be added. Your saved lines are unchanged.`
    );
  };
  return (
    <Section purpose="actions">
      <Action purpose="alternative" label={t`Save current line`} run={save} />
      <Show when={error()}>
        <Narrative purpose="instruction" update="event">
          {error()}
        </Narrative>
      </Show>
    </Section>
  );
}

function unsaved(puzzle: ActiveStudy) {
  if (puzzle.state.variant || puzzle.state.practice) return;
  const path = puzzle.state.path();
  if (!path.actions.length) return;
  const saved = puzzle.book
    .entries()
    .some((entry) => entry.result === 'branch' && startsWith(entry, path));
  return saved ? undefined : path;
}

function SavedLines(props: { puzzle: ActiveStudy; library: LibraryState }) {
  const library = props.library;
  const variations = createMemo(() =>
    library.results().filter((entry) => entry.result === 'branch')
  );
  return (
    <>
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
    </>
  );
}

function EmptyLibrary(props: { state: StudyState }) {
  return (
    <Section purpose="sequence">
      <Narrative purpose="label">{t`No saved lines yet`}</Narrative>
      <Narrative purpose="instruction">
        {props.state.variant
          ? t`For a variant game, export PGN in Study tools. Standard analysis moves save automatically.`
          : props.state.practice
            ? t`Choose Analyze on the board, then make a move to save a line.`
            : t`Make a move on the analysis board to save a line automatically.`}
      </Narrative>
    </Section>
  );
}

export function Library(props: {
  readonly puzzle: ActiveStudy;
  readonly filters: Filters;
}): JSX.Element {
  const puzzle = props.puzzle;
  const library = useLibrary(puzzle, props.filters);
  const current = createMemo(() => unsaved(puzzle));
  return (
    <Section purpose="actions">
      <StudySaveWarning book={puzzle.book} retry />
      <Show
        when={!puzzle.state.rehearsal}
        fallback={
          <Narrative purpose="instruction">
            {t`Choose Analyze on the board to leave practice and see your saved lines.`}
          </Narrative>
        }
      >
        <UndoRemoval book={puzzle.book} />
        <Show when={current()} keyed>
          {(path) => (
            <SaveLine book={puzzle.book} path={path} reset={library.reset} />
          )}
        </Show>
        <Show
          when={library.saved().length}
          fallback={
            <Show when={!current()}>
              <EmptyLibrary state={puzzle.state} />
            </Show>
          }
        >
          <SavedLines puzzle={puzzle} library={library} />
        </Show>
        <Show when={!puzzle.book.saveFailed()}>
          <Narrative purpose="metadata">
            {puzzle.book.persistent
              ? t`The latest 48 lines and results are saved on this device. Practice is unrated.`
              : t`Session only. Practice is unrated.`}
          </Narrative>
        </Show>
      </Show>
    </Section>
  );
}

type Task = 'analysis' | 'exchange' | 'practice';
type Tasks = { readonly puzzle: ActiveStudy; readonly analysis: JSX.Element };

function Exchange(props: { puzzle: ActiveStudy }) {
  const s = props.puzzle.state;
  return (
    <Section purpose="workflow">
      <StudyFen
        fen={s.fen()}
        outcome={s.outcome()}
        analyze={(fen, variant) =>
          props.puzzle.open(analysis(fen, [], variant))
        }
      />
      <StudyPgn book={props.puzzle.book} open={props.puzzle.open} state={s} />
    </Section>
  );
}

function Practice(props: { puzzle: ActiveStudy }) {
  const branches = createMemo(() =>
    savedBranches(props.puzzle.book.entries(), props.puzzle.state.line.position)
  );
  return (
    <Section purpose="workflow">
      <Show when={!props.puzzle.state.practice && !props.puzzle.state.variant}>
        <RehearsalStart entries={branches()} open={props.puzzle.open} />
      </Show>
      <Challenges options={props.puzzle} />
      <PracticeSet puzzle={props.puzzle} />
    </Section>
  );
}

function TaskViews(props: Tasks) {
  const [task, choose] = createSignal<Task>('analysis');
  return (
    <Topics<Task>
      purpose="sections"
      label={t`Study tools`}
      topics={[
        { value: 'analysis', label: t`Analysis` },
        { value: 'exchange', label: t`Import/export` },
        { value: 'practice', label: t`Train` },
      ]}
      current={task()}
      choose={choose}
      keepMounted
    >
      {(value) => {
        if (value === 'analysis') return props.analysis;
        if (value === 'practice') return <Practice puzzle={props.puzzle} />;
        return <Exchange puzzle={props.puzzle} />;
      }}
    </Topics>
  );
}

export function StudyTasks(props: Tasks) {
  const [open, setOpen] = createSignal(false);
  const label = () =>
    props.puzzle.state.rehearsal ? t`Import/export` : t`Study tools`;
  return (
    <>
      <Action
        scope="item"
        purpose="alternative"
        opens="dialog"
        expanded={open()}
        label={label()}
        dataSet={{ testid: 'study-tools' }}
        run={() => setOpen(true)}
      />
      <Surface
        purpose="activity"
        visible={open()}
        title={label()}
        onClose={() => setOpen(false)}
        closeDataSet={{ testid: 'study-tools-close' }}
      >
        <Section purpose="workflow">
          <StudySaveWarning book={props.puzzle.book} retry />
          <Show
            when={!props.puzzle.state.rehearsal}
            fallback={<Exchange puzzle={props.puzzle} />}
          >
            <TaskViews puzzle={props.puzzle} analysis={props.analysis} />
          </Show>
        </Section>
      </Surface>
    </>
  );
}

export function useStudyExit(book: StudyBook, exit: () => void) {
  const [failure, setFailure] = createSignal<'blocked' | 'retrying'>();
  const close = () => setFailure(undefined);
  const leave = () => {
    close();
    exit();
  };
  const finish = () => book.finish(leave, () => setFailure('blocked'));
  const retry = () => {
    setFailure('retrying');
    book.retrySave();
    finish();
  };
  const discard = () => {
    book.discard();
    leave();
  };
  const pending = () => failure() === 'retrying';
  return {
    finish,
    recovery: () => (
      <Surface
        purpose="decision"
        visible={!!failure()}
        title={t`Study changes not saved`}
        onClose={close}
        pending={pending()}
      >
        <Section purpose="actions">
          <Narrative purpose="instruction">
            {t`Your changes are still here. Retry to save them before leaving, or close this message to keep studying.`}
          </Narrative>
          <Action
            purpose="primary"
            label={t`Retry save`}
            pendingLabel={t`Saving…`}
            pending={pending()}
            run={retry}
          />
          <Action
            purpose="alternative"
            label={t`Leave without saving`}
            disabled={pending()}
            run={discard}
          />
        </Section>
      </Surface>
    ),
  };
}
