import {
  type Entry,
  type StudyBook,
  sameLine,
  type TrainingSide,
} from '@libs/chess-study-client-ts/study-book';
import { START } from '@libs/chess-study-client-ts/study-lines';
import {
  analysis,
  lineNotation,
  type Session,
  type StudyState,
} from '@libs/chess-study-client-ts/study-session';
import { t } from '@lingui/core/macro';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { PracticeLine } from '@pkgs/turn-game-shared-ts/game-presentation';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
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
export function Library(props: {
  puzzle: StudyProps & { readonly state: StudyState };
  library: LibraryState;
}): JSX.Element {
  const variations = createMemo(() =>
    props.library.results().filter((entry) => entry.result === 'branch')
  );
  return (
    <Section purpose="actions">
      <Challenges options={props.puzzle} />
      <PracticeSet puzzle={props.puzzle} />
      <UndoRemoval book={props.puzzle.book} />
      <Show when={props.library.saved().length}>
        <Action
          purpose="support"
          expanded={props.library.expanded()}
          label={
            props.library.expanded()
              ? t`Hide saved lines`
              : t`Saved lines (${props.library.saved().length})`
          }
          run={props.library.toggle}
        />
        <Show when={props.library.expanded()}>
          <SavedFilters library={props.library} />
          <Show when={props.library.filtering()}>
            <RehearsalStart
              filtered
              entries={variations()}
              side={
                props.library.progress() === 'all'
                  ? undefined
                  : props.library.side()
              }
              open={props.puzzle.open}
            />
          </Show>
          <For each={props.library.results().slice(0, props.library.count())}>
            {(entry) => <SavedRow puzzle={props.puzzle} entry={entry} />}
          </For>
          <Show when={props.library.count() < props.library.results().length}>
            <Action
              scope="item"
              purpose="support"
              label={t`Show more`}
              run={props.library.more}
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
