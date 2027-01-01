import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action, Activate } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
  EntryOperation,
} from '@platform/ui-semantic-client/semantic-collection';
import { Heading, Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import {
  Related,
  Section,
  Task,
} from '@platform/ui-semantic-client/semantic-section';
import { Progress } from '@platform/ui-semantic-client/semantic-session';
import {
  Empty,
  Loading,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import type { ContentKind } from '@product/game-puzzle-shared/content-types';
import {
  ContentDifficultyChip,
  ContentKindChip,
  ContentRowCaption,
} from '@product/puzzle-publication-client/content-chips';
import { Catalogue, Publication } from '@product/ui-records-client/library';
import { Continuation } from '@product/ui-records-client/listing';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { PuzzlePackPracticeChoices } from './puzzle-pack-practice-choices';
import { packSolvedLine } from './puzzle-pack-solved-line';
import type {
  PuzzlePacksHomeScreenViewProps,
  PuzzlePacksLibraryEdition,
} from './puzzle-packs-home-screen-view';
import type { PuzzlePacksLibraryProgress } from './puzzle-packs-library-card';
import { puzzleSearch } from './puzzle-search';

type View = PuzzlePacksHomeScreenViewProps;

function creating(view: View): boolean {
  return view.create.status === 'creating';
}

function isComplete(progress: PuzzlePacksLibraryProgress | undefined): boolean {
  return (
    progress !== undefined &&
    progress.total > 0 &&
    progress.completed >= progress.total
  );
}

function isStarted(progress: PuzzlePacksLibraryProgress | undefined): boolean {
  return (
    progress !== undefined &&
    (progress.completed > 0 || progress.started === true)
  );
}

function standingOf(edition: PuzzlePacksLibraryEdition) {
  return isStarted(edition.progress) ? 'started' : 'waiting';
}

function PackSolved(props: {
  progress: PuzzlePacksLibraryProgress;
  scope: 'item' | 'sequence';
  difficulty?: string | undefined;
}): JSX.Element {
  const started = () => isStarted(props.progress);
  const label = () =>
    started()
      ? packSolvedLine(props.progress.completed, props.progress.total)
      : plural(props.progress.total, { one: '# puzzle', other: '# puzzles' });
  return (
    <Section purpose="sequence">
      <Phrase purpose="byline" meaning="inactive">
        <Phrase
          purpose="citation"
          testId={props.scope === 'item' ? 'content-pack-solved' : undefined}
        >
          {label()}
        </Phrase>
        {props.difficulty ? ` · ${props.difficulty}` : ''}
      </Phrase>
      <Show when={started()}>
        <Progress
          scope={props.scope}
          state={isComplete(props.progress) ? 'completed' : 'active'}
          name={label()}
          fraction={
            props.progress.total > 0
              ? props.progress.completed / props.progress.total
              : 0
          }
          segments={
            props.scope === 'sequence' ? props.progress.segments : undefined
          }
        />
      </Show>
    </Section>
  );
}

function EditionDetails(props: {
  edition: PuzzlePacksLibraryEdition;
  showKind?: boolean;
}): JSX.Element {
  return (
    <Show
      when={props.showKind}
      fallback={
        <Show when={props.edition.description}>
          <Phrase purpose="description">{props.edition.description}</Phrase>
        </Show>
      }
    >
      <ContentRowCaption description={props.edition.description}>
        <ContentKindChip kind={props.edition.kind} />
        <Show when={props.edition.difficulty}>
          {(difficulty) => <ContentDifficultyChip difficulty={difficulty()} />}
        </Show>
      </ContentRowCaption>
    </Show>
  );
}

function EditionFacts(props: {
  edition: PuzzlePacksLibraryEdition;
  showKind: boolean;
}): JSX.Element {
  const progress = () => {
    if (props.edition.kind !== 'pack') return undefined;
    return (props.edition.progress?.total ?? 0) > 0
      ? props.edition.progress
      : { completed: 0, total: 0 };
  };
  return (
    <Section purpose="overview">
      <Section purpose="sequence">
        <Phrase purpose="listing">{props.edition.title}</Phrase>
        <EditionDetails edition={props.edition} showKind={props.showKind} />
      </Section>
      <Show when={progress()}>
        {(solved) => (
          <PackSolved
            progress={solved()}
            scope="item"
            difficulty={props.showKind ? undefined : props.edition.difficulty}
          />
        )}
      </Show>
    </Section>
  );
}

function EditionCard(props: {
  view: View;
  edition: PuzzlePacksLibraryEdition;
  testid: string;
  showKind?: boolean;
}): JSX.Element {
  return (
    <Section purpose="results">
      <Activate
        intent="open-edition"
        disabled={
          props.view.starting !== undefined &&
          props.view.starting === props.edition.id
        }
        run={() =>
          props.edition.kind === 'pack'
            ? props.view.onOpenEdition(props.edition.id)
            : props.view.onPlay(props.edition.id)
        }
        testId={props.testid}
      >
        <Publication
          kind={props.edition.kind}
          purpose="edition"
          preview={props.edition.preview}
          renderPreview={props.view.renderPreview}
        />
        <EditionFacts
          edition={props.edition}
          showKind={props.showKind === true}
        />
        <Show
          when={isComplete(props.edition.progress)}
          fallback={<EntryOperation operation="visit" />}
        >
          <EntryOperation operation="completed" />
        </Show>
      </Activate>
    </Section>
  );
}

function EditionSection(props: {
  title: JSX.Element;
  testid?: string | undefined;
  view: View;
  editions: readonly PuzzlePacksLibraryEdition[];
  source: 'bundled' | 'published';
}): JSX.Element {
  return (
    <Section purpose="collection" testId={props.testid}>
      <Heading purpose="section">{props.title}</Heading>
      <Catalogue items={props.editions} standing={standingOf}>
        {(editions) => (
          <Related relationship="catalog">
            <For each={editions()} keyed={(edition) => edition.id}>
              {(edition) => (
                <EditionCard
                  view={props.view}
                  edition={edition()}
                  testid={
                    props.source === 'bundled'
                      ? `content-bundled-${edition().document_id}`
                      : `content-published-${edition().id}`
                  }
                  showKind={props.source === 'published'}
                />
              )}
            </For>
          </Related>
        )}
      </Catalogue>
    </Section>
  );
}

export function packToContinue(
  packs: readonly PuzzlePacksLibraryEdition[]
): PuzzlePacksLibraryEdition | undefined {
  const unfinished = packs.filter(
    (pack) =>
      pack.progress !== undefined &&
      pack.progress.total > 0 &&
      !isComplete(pack.progress)
  );
  return (
    unfinished.find((pack) => pack.resume) ??
    unfinished.find((pack) => (pack.progress?.completed ?? 0) > 0) ??
    unfinished[0]
  );
}

function ContinueDescription(props: {
  pack: PuzzlePacksLibraryEdition;
}): JSX.Element {
  return (
    <Show
      when={props.pack.resume}
      fallback={
        <Show when={props.pack.description}>
          {(description) => (
            <Phrase purpose="description">{description()}</Phrase>
          )}
        </Show>
      }
    >
      {(saved) => (
        <Phrase purpose="listing">
          <Trans>In progress · {saved().title}</Trans>
        </Phrase>
      )}
    </Show>
  );
}

function ContinuePack(props: { view: View }): JSX.Element {
  return (
    <Show
      when={
        props.view.bundledPacks.length > 1 || props.view.bundledPacks[0]?.resume
          ? packToContinue(props.view.bundledPacks)
          : undefined
      }
    >
      {(pack) => (
        <Task dataSet={{ testid: 'content-pack-continue-card' }}>
          <Section purpose="setting">
            <Section purpose="record">
              <Publication
                kind={pack().resume ? 'puzzle' : 'pack'}
                purpose="edition"
                preview={pack().resume?.preview ?? pack().preview}
                renderPreview={props.view.renderPreview}
              />
              <Section purpose="overview">
                <Section purpose="unit">
                  <Heading purpose="topic">{pack().title}</Heading>
                  <ContinueDescription pack={pack()} />
                </Section>
                <Show when={pack().progress}>
                  {(progress) => (
                    <PackSolved progress={progress()} scope="sequence" />
                  )}
                </Show>
              </Section>
            </Section>
            <Action
              purpose="primary"
              scope="task"
              label={
                pack().resume || (pack().progress?.completed ?? 0) > 0 ? (
                  <Trans>Continue</Trans>
                ) : (
                  <Trans>Start</Trans>
                )
              }
              task="play"
              disabled={props.view.starting !== undefined}
              run={() =>
                (props.view.onContinuePack ?? props.view.onOpenEdition)(
                  pack().id
                )
              }
              dataSet={{ testid: 'content-pack-continue' }}
            />
          </Section>
        </Task>
      )}
    </Show>
  );
}

function NothingPublished(props: { view: View }): JSX.Element {
  const { t } = useLingui();
  const title = () => t`No published puzzles yet`;
  return (
    <Show
      when={props.view.createDenial === undefined}
      fallback={
        <Empty
          scope="page"
          subject="books"
          title={title()}
          body={t`Puzzles and packs other people publish appear here.`}
        />
      }
    >
      <Empty
        scope="page"
        subject="books"
        title={title()}
        body={t`Puzzles and packs other people publish appear here. You can make the first one.`}
        action={{
          label: t`Build a puzzle`,
          onClick: () => props.view.onOpen({ screen: 'creations' }),
          dataSet: { testid: 'content-library-build-first' },
        }}
      />
    </Show>
  );
}

function useLibrarySearch(props: { view: View }) {
  const [query, setQuery] = createSignal('');
  const search = createMemo(() => puzzleSearch(query()));
  function matching(editions: readonly PuzzlePacksLibraryEdition[]) {
    const matches = search();
    return matches
      ? editions.filter((row) =>
          matches([row.title, row.description, row.difficulty].join(' '))
        )
      : editions;
  }
  const bundled = createMemo(() => matching(props.view.bundledPacks));
  const published = createMemo(() => matching(props.view.published));
  return { query, setQuery, search, bundled, published };
}

function PublishedPacks(props: {
  view: View;
  results: ReturnType<typeof useLibrarySearch>;
}): JSX.Element {
  const { t } = useLingui();
  const settledEmpty = () =>
    props.results.bundled().length === 0 &&
    props.results.published().length === 0 &&
    !props.view.more.published &&
    !props.view.syncing;
  return (
    <Section purpose="workflow" dataSet={{ testid: 'content-library-browse' }}>
      <Show when={props.results.published().length > 0}>
        <EditionSection
          title={<Trans>From other players</Trans>}
          view={props.view}
          editions={props.results.published()}
          source="published"
        />
      </Show>
      <Show when={settledEmpty()}>
        <Show
          when={props.results.search()}
          fallback={<NothingPublished view={props.view} />}
        >
          <Empty
            scope="section"
            subject="search"
            announce
            title={t`No matching packs or puzzles`}
            body={t`Try a different name or difficulty.`}
            action={{
              label: t`Clear search`,
              onClick: () => props.results.setQuery(''),
            }}
          />
        </Show>
      </Show>
      <Continuation
        testId="content-more-published"
        reserveTestId="content-published-end"
        page={{
          hasMore: () => props.view.more.published,
          more: () => props.view.onMorePublished(),
        }}
        loadedCount={props.view.published.length}
        syncing={props.view.syncing}
        label={t`Loading more puzzles and packs`}
      />
    </Section>
  );
}

function BrowsePacks(props: { view: View }): JSX.Element {
  const { t } = useLingui();
  const results = useLibrarySearch(props);
  const suggestions = (
    <PuzzlePackPracticeChoices renderPreview={props.view.renderPreview}>
      <ContinuePack view={props.view} />
    </PuzzlePackPracticeChoices>
  );
  return (
    <>
      <Show
        when={
          results.query() ||
          props.view.bundledPacks.length ||
          props.view.published.length
        }
      >
        <Field
          meaning="search"
          name="content-library-search"
          accessibleName={t`Search packs and puzzles`}
          placeholder={t`Name, description or difficulty`}
          value={results.query()}
          onEdit={results.setQuery}
          dataSet={{ testid: 'content-library-search', sensitive: 'true' }}
        />
      </Show>
      <Show when={!results.search()}>{suggestions}</Show>
      <Show when={results.bundled().length > 0}>
        <EditionSection
          title={<Trans>Packs</Trans>}
          testid="content-starter-packs"
          view={props.view}
          editions={results.bundled()}
          source="bundled"
        />
      </Show>
      <PublishedPacks view={props.view} results={results} />
    </>
  );
}

/**
 * Play: the pack to go on with, the named packs, the game's own first, then
 * what other people published. A pack opens its grid; a puzzle on its own opens its board.
 * Until the game's own packs are known the list waits whole, so they never
 * push down what other people published.
 */
export function ContentPlayPacksView(props: { view: View }): JSX.Element {
  const { t } = useLingui();
  const known = createMemo<boolean>(
    (was) => was === true || !props.view.syncing
  );
  return (
    <Section purpose="chapter" dataSet={{ testid: 'content-play-packs' }}>
      <Show
        when={known()}
        fallback={
          <Continuation
            testId="content-more-packs"
            page={{ hasMore: () => false, more: () => undefined }}
            loadedCount={0}
            syncing
            label={t`Loading more puzzles and packs`}
          />
        }
      >
        <BrowsePacks view={props.view} />
      </Show>
    </Section>
  );
}

function CreateRow(props: { view: View; kind: ContentKind }): JSX.Element {
  const { t } = useLingui();
  const mine = () =>
    props.view.create.status === 'creating' &&
    props.view.create.kind === props.kind;
  return (
    <Entry
      behavior="perform"
      topic={props.kind === 'pack' ? 'pack' : 'collection'}
      title={props.kind === 'pack' ? t`Create pack` : t`Create puzzle`}
      description={
        props.kind === 'pack'
          ? t`A private draft of puzzles to play in a row`
          : t`A private draft on an empty board`
      }
      control={
        <Show when={mine()} fallback={<EntryOperation operation="create" />}>
          <Loading scope="operation" label={t`Creating…`} />
        </Show>
      }
      disabled={creating(props.view)}
      run={() => props.view.onCreate(props.kind)}
      dataSet={{
        testid:
          props.kind === 'pack'
            ? 'content-create-pack'
            : 'content-create-puzzle',
      }}
    />
  );
}

/** Making something new: a puzzle (when the game has an editor) or a pack. */
export function ContentCreateRows(props: { view: View }): JSX.Element {
  return (
    <Show
      when={props.view.createDenial}
      fallback={
        <Collection
          scope="topic"
          title={<Trans>New</Trans>}
          note={<Trans>Drafts stay private until you publish them.</Trans>}
        >
          <Show when={props.view.canCreatePuzzle}>
            <CreateRow view={props.view} kind="puzzle" />
          </Show>
          <CreateRow view={props.view} kind="pack" />
        </Collection>
      }
    >
      {(denial) => <Restriction denial={denial()} scope="task" />}
    </Show>
  );
}

/** An earlier page of attempts may contain the first playtest. */
export function ContentPlaytestsRow(props: { view: View }): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.view.playtests.length > 0 || props.view.more.attempts}>
      <Collection scope="topic">
        <Entry
          behavior="open"
          topic="playtests"
          title={t`Playtests`}
          description={t`Practice runs of your drafts`}
          value={
            props.view.more.attempts
              ? undefined
              : String(props.view.playtests.length)
          }
          disabled={creating(props.view)}
          run={() => props.view.onOpen({ screen: 'playtests' })}
          dataSet={{ testid: 'content-library-tab-playtests' }}
        />
      </Collection>
    </Show>
  );
}
