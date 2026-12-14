import {
  ContentKindChip,
  ContentRowCaption,
  ContentStatusChip,
} from '@libs/puzzle-publication-client-ts/content-chips';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Library } from '@pkgs/ui-records-client-ts/library';
import { Continuation } from '@pkgs/ui-records-client-ts/listing';
import { Summary } from '@pkgs/ui-records-client-ts/summary';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Empty, Restriction } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  type ContentAttemptList,
  ContentAttemptSection,
} from './content-library-attempts';
import {
  ContentCreateRows,
  ContentPlaytestsRow,
} from './content-library-hub-view';
import type {
  ContentLibraryAttempt,
  PuzzlePacksHomeScreenViewProps,
} from './puzzle-packs-home-screen-view';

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
              body={t`Create a puzzle or a pack above. Drafts stay private until you publish them.`}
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
        {(denial) => <Restriction denial={denial()} scope="task" />}
      </Show>
      <ContentPlaytestsRow view={props.view} />
    </Section>
  );
}

function AttemptPage(props: {
  view: View;
  list: ContentAttemptList;
  attempts: readonly ContentLibraryAttempt[];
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
        <ContentAttemptSection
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
        loadedCount={props.attempts.length}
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

function HistoryFigures(props: { view: View }): JSX.Element {
  const { t } = useLingui();
  const packs = () =>
    props.view.bundledPacks.filter(
      (pack) =>
        pack.progress !== undefined &&
        pack.progress.total > 0 &&
        pack.progress.completed === pack.progress.total
    ).length;
  return (
    <Summary
      state="ready"
      label={t`Your puzzle figures`}
      testId="content-history-figures"
      figures={[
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
          label: t`Packs`,
          value: String(packs()),
          testId: 'content-history-packs',
        },
      ]}
    />
  );
}

/**
 * History and stats: the person's figures, then what they left unfinished
 * (each row opening at the move they left it) and what they solved (each
 * to play again), a page at a time.
 */
export function ContentHistoryView(props: { view: View }): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="chapter" dataSet={{ testid: 'content-library-history' }}>
      <HistoryFigures view={props.view} />
      <Show
        when={props.view.attempts.length > 0}
        fallback={
          <Show when={!props.view.more.attempts && !props.view.syncing}>
            <Empty
              scope="page"
              subject="history"
              title={t`Nothing played yet`}
              body={t`Puzzles you play wait here at the move you left them, and the ones you solve are kept.`}
            />
          </Show>
        }
      >
        <Show when={attemptsDone(props.view, false).length > 0}>
          <Section
            purpose="unit"
            dataSet={{ testid: 'content-library-continue' }}
          >
            <ContentAttemptSection
              list="unfinished"
              attempts={attemptsDone(props.view, false)}
              renderPreview={props.view.renderPreview}
              onOpenAttempt={props.view.onOpenAttempt}
            />
          </Section>
        </Show>
        <Show when={attemptsDone(props.view, true).length > 0}>
          <Section
            purpose="unit"
            dataSet={{ testid: 'content-library-solved' }}
          >
            <ContentAttemptSection
              list="finished"
              attempts={attemptsDone(props.view, true)}
              renderPreview={props.view.renderPreview}
              onOpenAttempt={props.view.onOpenAttempt}
            />
          </Section>
        </Show>
      </Show>
      <Continuation
        page={{
          hasMore: () => props.view.more.attempts,
          more: () => props.view.onMoreAttempts(),
        }}
        loadedCount={props.view.attempts.length}
        syncing={props.view.syncing}
        label={t`Loading earlier attempts`}
      />
    </Section>
  );
}

/** `playtests`: the practice runs of the person's own drafts. */
export function ContentLibraryPlaytestsView(props: {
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
        />
      }
    />
  );
}
