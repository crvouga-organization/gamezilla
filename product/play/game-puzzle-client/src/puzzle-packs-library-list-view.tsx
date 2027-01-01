import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import {
  type DenialView,
  Empty,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import {
  ContentKindChip,
  ContentRowCaption,
  ContentStatusChip,
} from '@product/puzzle-publication-client/content-chips';
import { usePuzzleModeLabel } from '@product/spaces-client/mode-screens';
import { Library } from '@product/ui-records-client/library';
import { Continuation } from '@product/ui-records-client/listing';
import { Summary } from '@product/ui-records-client/summary';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import type {
  PuzzlePacksHomeScreenViewProps,
  PuzzlePacksLibraryAttempt,
} from './puzzle-packs-home-screen-view';
import {
  type PuzzlePackAttemptList,
  PuzzlePackAttemptSection,
} from './puzzle-packs-library-attempts';
import {
  ContentCreateRows,
  ContentPlaytestsRow,
} from './puzzle-packs-library-hub-view';

type View = PuzzlePacksHomeScreenViewProps;

function OwnedCards(props: { view: View }): JSX.Element {
  const { t } = useLingui();
  return (
    <Library
      purpose="creations"
      title={<Trans>Your drafts and publications</Trans>}
      items={props.view.drafts}
      defaultTitle={t`Untitled draft`}
      renderPreview={props.view.renderPreview}
      describe={(draft) => (
        <ContentRowCaption>
          <ContentStatusChip status={draft.status} />
          <ContentKindChip kind={draft.kind} />
        </ContentRowCaption>
      )}
      onOpen={(id) => props.view.onOpenDraft(id)}
      testId={(id) => 'content-draft-' + id}
    />
  );
}

function OwnedList(props: { view: View }): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Show
        when={props.view.drafts.length > 0}
        fallback={
          <Show when={!props.view.more.owned && !props.view.syncing}>
            <Empty
              scope="page"
              subject="books"
              title={t`Nothing built yet`}
              body={t`Create a puzzle or a pack above. Everything you make is listed here.`}
            />
          </Show>
        }
      >
        <OwnedCards view={props.view} />
      </Show>
      <Continuation
        page={{
          hasMore: () => props.view.more.owned,
          more: () => props.view.onMoreOwned(),
        }}
        loadedCount={props.view.drafts.length}
        syncing={props.view.syncing}
        label={t`Loading more of your drafts and publications`}
      />
    </>
  );
}

function sameWayForward(
  create: DenialView | undefined,
  personal: DenialView
): boolean {
  return (
    create?.action !== undefined &&
    create.action.label === personal.action?.label
  );
}

/**
 * Build: making a new puzzle or pack, then the person's drafts and
 * publications a page at a time (or why they may not read them), and their
 * playtests. A draft opens on its board.
 */
export function ContentCreationsView(props: { view: View }): JSX.Element {
  return (
    <Section purpose="chapter" dataSet={{ testid: 'content-library-mine' }}>
      <ContentCreateRows view={props.view} />
      <Show
        when={props.view.personalDenial}
        fallback={<OwnedList view={props.view} />}
      >
        {(denial) => (
          <Show when={!sameWayForward(props.view.createDenial, denial())}>
            <Restriction denial={denial()} scope="task" />
          </Show>
        )}
      </Show>
      <ContentPlaytestsRow view={props.view} />
    </Section>
  );
}

function loadedAttemptCount(view: View): number {
  return view.attempts.length + view.playtests.length;
}

function AttemptPage(props: {
  view: View;
  list: PuzzlePackAttemptList;
  attempts: readonly PuzzlePacksLibraryAttempt[];
  empty: JSX.Element;
  testid: string;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="chapter" dataSet={{ testid: props.testid }}>
      <Show
        when={props.attempts.length > 0}
        fallback={
          <Show when={!props.view.more.attempts && !props.view.syncing}>
            {props.empty}
          </Show>
        }
      >
        <PuzzlePackAttemptSection
          list={props.list}
          attempts={props.attempts}
          renderPreview={props.view.renderPreview}
          onOpenAttempt={props.view.onOpenAttempt}
        />
      </Show>
      <Continuation
        page={{
          hasMore: () => props.view.more.attempts,
          more: () => props.view.onMoreAttempts(),
        }}
        loadedCount={loadedAttemptCount(props.view)}
        syncing={props.view.syncing}
        label={t`Loading earlier attempts`}
      />
    </Section>
  );
}

function attemptsDone(view: View, completed: boolean) {
  return view.attempts.filter((attempt) => attempt.completed === completed);
}

function countOf(count: number, more: boolean): string {
  return more ? `${count}+` : String(count);
}

function finishedPacks(view: View): number {
  return view.bundledPacks.filter(
    (pack) =>
      pack.progress !== undefined &&
      pack.progress.total > 0 &&
      pack.progress.completed === pack.progress.total
  ).length;
}

function HistoryFigures(props: { view: View }): JSX.Element {
  const { t } = useLingui();
  const figures = () => [
    {
      label: t`Solved`,
      value: countOf(
        attemptsDone(props.view, true).length,
        props.view.more.attempts
      ),
      testId: 'content-history-solved',
    },
    {
      label: t`In progress`,
      value: countOf(
        attemptsDone(props.view, false).length,
        props.view.more.attempts
      ),
      testId: 'content-history-unfinished',
    },
    {
      label: t`Packs finished`,
      value: String(finishedPacks(props.view)),
      testId: 'content-history-packs',
    },
  ];
  return (
    <Summary
      state="ready"
      label={t`Your puzzle figures`}
      testId="content-history-figures"
      figures={figures()}
    />
  );
}

type HistoryFilter = 'all' | 'unfinished' | 'solved';

function HistoryResults(props: {
  view: View;
  matches: readonly PuzzlePacksLibraryAttempt[];
  onShowAll: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const unfinished = createMemo(() =>
    props.matches.filter((attempt) => !attempt.completed)
  );
  const solved = createMemo(() =>
    props.matches.filter((attempt) => attempt.completed)
  );
  return (
    <>
      <Show
        when={
          !props.matches.length &&
          !props.view.more.attempts &&
          !props.view.syncing
        }
      >
        <Empty
          scope="page"
          subject="history"
          title={t`No matching puzzles`}
          body={t`Try another search, or show every puzzle you have played.`}
          action={{ label: t`Show all puzzles`, onClick: props.onShowAll }}
        />
      </Show>
      <Show when={unfinished().length > 0}>
        <Section
          purpose="unit"
          dataSet={{ testid: 'content-library-continue' }}
        >
          <PuzzlePackAttemptSection
            list="unfinished"
            attempts={unfinished()}
            renderPreview={props.view.renderPreview}
            onOpenAttempt={props.view.onOpenAttempt}
          />
        </Section>
      </Show>
      <Show when={solved().length > 0}>
        <Section purpose="unit" dataSet={{ testid: 'content-library-solved' }}>
          <PuzzlePackAttemptSection
            list="finished"
            attempts={solved()}
            renderPreview={props.view.renderPreview}
            onOpenAttempt={props.view.onOpenAttempt}
          />
        </Section>
      </Show>
    </>
  );
}

function BookmarkFilter(props: {
  view: View;
  active: boolean;
  toggle: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const marks = () => props.view.bookmarks;
  return (
    <Show when={marks()?.available}>
      <Section purpose="quickActions">
        <Action
          purpose="support"
          scope="item"
          label={
            marks()?.loadFailed()
              ? t`Retry loading bookmarks`
              : props.active
                ? t`Show all puzzles`
                : t`Bookmarked`
          }
          disabled={!marks()?.ready()}
          dataSet={{ testid: 'content-history-bookmarks' }}
          run={() =>
            marks()?.loadFailed() ? marks()?.retry() : props.toggle()
          }
        />
      </Section>
      <Show when={props.active}>
        <Narrative purpose="metadata">
          {props.view.more.attempts
            ? t`Bookmarks on this device. Load earlier attempts to find older bookmarks.`
            : t`Bookmarks on this device. Use Progress on a puzzle to add or remove a bookmark.`}
        </Narrative>
      </Show>
    </Show>
  );
}

function HistorySearch(props: { view: View }): JSX.Element {
  const { t } = useLingui();
  const [query, setQuery] = createSignal('');
  const [filter, setFilter] = createSignal<HistoryFilter>('all');
  const [saved, setSaved] = createSignal(false);
  const matches = createMemo(() => {
    const terms = query().trim().toLowerCase().split(/\s+/);
    return props.view.attempts.filter((attempt) => {
      if (saved() && !props.view.bookmarks?.has(attempt.id)) return false;
      if (filter() === 'unfinished' && attempt.completed) return false;
      if (filter() === 'solved' && !attempt.completed) return false;
      const title = attempt.title || t`Saved puzzle`;
      const text = [title, attempt.pack?.title, attempt.difficulty]
        .join(' ')
        .toLowerCase();
      return terms.every((term) => text.includes(term));
    });
  });
  return (
    <>
      <Field
        meaning="search"
        name="content-history-search"
        accessibleName={t`Search puzzle history`}
        placeholder={t`Puzzle, pack or difficulty`}
        value={query()}
        onEdit={setQuery}
        dataSet={{ testid: 'content-history-search', sensitive: 'true' }}
      />
      <Choice<HistoryFilter>
        purpose="classification"
        accessibleName={t`Show puzzles by progress`}
        options={[
          { key: 'all', label: t`All` },
          { key: 'unfinished', label: t`In progress` },
          { key: 'solved', label: t`Solved` },
        ]}
        value={filter()}
        change={setFilter}
      />
      <BookmarkFilter
        view={props.view}
        active={saved()}
        toggle={() => setSaved((value) => !value)}
      />
      <HistoryResults
        view={props.view}
        matches={matches()}
        onShowAll={() => {
          setQuery('');
          setFilter('all');
          setSaved(false);
        }}
      />
    </>
  );
}

/**
 * History and stats: the person's figures, then what they left unfinished
 * (each row opening at the move they left it) and what they solved (each
 * to play again), a page at a time. With nothing played the figures stay
 * away: the empty state says what will appear and leads to the puzzles,
 * and while the first rows arrive there is one spinner, never zeros.
 */
export function ContentHistoryView(props: { view: View }): JSX.Element {
  const modeLabel = usePuzzleModeLabel();
  const { t } = useLingui();
  const nothingPlayed = () =>
    props.view.attempts.length === 0 &&
    !props.view.more.attempts &&
    !props.view.syncing;
  return (
    <Section purpose="chapter" dataSet={{ testid: 'content-library-history' }}>
      <Show
        when={!nothingPlayed()}
        fallback={
          <Empty
            scope="page"
            subject="history"
            title={t`Nothing played yet`}
            body={t`Puzzles you play wait here at the move you left them, and the ones you solve are kept.`}
            action={{
              label: modeLabel('puzzle-packs'),
              onClick: () => props.view.onOpen({ screen: 'packs' }),
              dataSet: { testid: 'content-history-play' },
            }}
          />
        }
      >
        <Show when={props.view.attempts.length > 0}>
          <HistoryFigures view={props.view} />
          <HistorySearch view={props.view} />
        </Show>
      </Show>
      <Continuation
        page={{
          hasMore: () => props.view.more.attempts,
          more: () => props.view.onMoreAttempts(),
        }}
        loadedCount={loadedAttemptCount(props.view)}
        syncing={props.view.syncing}
        label={t`Loading earlier attempts`}
      />
    </Section>
  );
}

/** `playtests`: the practice runs of the person's own drafts. */
export function PuzzlePacksLibraryPlaytestsView(props: {
  view: View;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <AttemptPage
      view={props.view}
      list="playtest"
      attempts={props.view.playtests}
      testid="content-library-playtests"
      empty={
        <Empty
          scope="page"
          subject="puzzle"
          title={t`No playtests yet`}
          body={t`Start a playtest from a draft's Publish screen. Practice runs don't count toward your progress.`}
          action={{
            label: t`Open your drafts`,
            onClick: () => props.view.onOpen({ screen: 'creations' }),
            dataSet: { testid: 'content-playtests-drafts' },
          }}
        />
      }
    />
  );
}
