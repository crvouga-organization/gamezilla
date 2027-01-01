import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { PracticeLine } from '@platform/turn-game-shared/game-presentation';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  type Entry,
  type StudyBook,
  sameLine,
  type TrainingSide,
} from '@product/chess-study-client/study-book';
import { START } from '@product/chess-study-client/study-lines';
import {
  gameAnalysis,
  lineNotation,
  type Session,
  type StudyState,
} from '@product/chess-study-client/study-session';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { SavedFilters, SavedRow, UndoRemoval } from './study-annotation';
import { Challenges } from './study-challenge';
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

export function useLibrary(puzzle: {
  book: StudyBook;
  deck: readonly PracticeLine[];
}) {
  const [expanded, setExpanded] = createSignal(false);
  const [query, setQuery] = createSignal('');
  const [progress, setProgress] = createSignal<Progress>('all');
  const [side, setSide] = createSignal<TrainingSide>('white');
  const [count, setCount] = createSignal(PAGE_SIZE);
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
    expanded() &&
    saved().length > 0 &&
    (!!query().trim() || progress() !== 'all');
  const found = createMemo(() => {
    const term = normalize(query());
    return saved().filter((entry) => matches(entry, term));
  });
  const results = useTrainingFilter(found, progress, side);
  const reset = () => {
    setQuery('');
    setProgress('all');
    setSide('white');
    setCount(PAGE_SIZE);
  };
  return {
    saved,
    expanded,
    filtering,
    query,
    progress,
    side,
    results,
    reset,
    count,
    toggle: () => setExpanded((value) => !value),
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
      <Action
        purpose="alternative"
        dataSet={{ testid: 'study-analyze-root' }}
        label={
          props.puzzle.root === START
            ? t`Analyze from the start`
            : t`Analyze replay position`
        }
        run={() => props.puzzle.open(gameAnalysis(props.puzzle.root))}
      />
    </Section>
  );
}
export function Library(props: {
  puzzle: StudyProps & { readonly state: StudyState };
  library: LibraryState;
}): JSX.Element {
  const library = props.library;
  const variations = createMemo(() =>
    library.results().filter((entry) => entry.result === 'branch')
  );
  return (
    <Section purpose="actions">
      <Challenges options={props.puzzle} />
      <PracticeSet puzzle={props.puzzle} />
      <UndoRemoval book={props.puzzle.book} />
      <Show when={library.saved().length}>
        <Action
          purpose="support"
          expanded={library.expanded()}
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
