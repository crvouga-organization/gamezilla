import {
  type PackPuzzleProgress,
  packProgress,
} from '@libs/game-puzzle-shared-ts/pack-progress';
import {
  type ContentText,
  useContentText,
} from '@libs/moderation-client-ts/use-content-text';
import { useContentGame } from '@libs/puzzle-draft-client-ts/game-context';
import { useContentLibraryState } from '@libs/puzzle-draft-client-ts/library-context';
import { ContentUnavailable } from '@libs/puzzle-publication-client-ts/content-unavailable';
import { Challenges } from '@pkgs/game-board-ui-client-ts/composition';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Heading,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section, Task } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Progress } from '@pkgs/ui-semantic-client-ts/semantic-session';
import {
  Alert,
  Empty,
  Loading,
  Subject,
} from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { useNextPack } from './content-attempt-next';
import { packSegments } from './content-packs';
import { PackPlayFailure } from './pack-play-failure';
import { packSolvedLine } from './pack-solved-line';
import { useContentPlay } from './use-content-play';

function useStatusWord(): (value: PackPuzzleProgress['status']) => string {
  const { t } = useLingui();
  return (value) =>
    value === 'completed'
      ? t`Completed`
      : value === 'in-progress'
        ? t`In progress`
        : t`Unplayed`;
}

/**
 * The pack's puzzles as numbered tiles in its order: stars on each scored
 * one, the next puzzle to play filled. A tile puts the person straight on
 * that puzzle's board; a listener hears its place, name and where it stands.
 */
export function PackPuzzleGrid(props: {
  items: readonly ShownPackPuzzle[];
  next: ShownPackPuzzle | null;
  onOpen: (revisionId: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  const status = useStatusWord();
  return (
    <Challenges
      entries={props.items.map((item) => ({
        id: item.revisionId,
        title: item.title,
        stars: item.stars,
        progress:
          item.stars === undefined
            ? status(item.status)
            : t`Completed, ${item.stars} of 3 stars`,
        completed: item.status === 'completed',
        started: item.status === 'in-progress',
      }))}
      resume={props.next?.revisionId}
      open={props.onOpen}
    />
  );
}

export type ContentNextPack = {
  readonly title: string;
  readonly onOpen: () => void;
};

export type ShownPackPuzzle = Omit<PackPuzzleProgress, 'title'> & {
  readonly title: string;
};

export type ContentPackProgress = Omit<
  NonNullable<ReturnType<typeof packProgress>>,
  'items' | 'next'
> & {
  readonly items: readonly ShownPackPuzzle[];
  readonly next: ShownPackPuzzle | null;
};

function shownProgress(
  progress: ReturnType<typeof packProgress>,
  text: ContentText
): ContentPackProgress | null {
  if (progress === null) return null;
  const shown = (item: PackPuzzleProgress): ShownPackPuzzle => ({
    ...item,
    title: text.title({ id: item.puzzleId, title: item.title }),
  });
  return {
    ...progress,
    items: progress.items.map(shown),
    next: progress.next === null ? null : shown(progress.next),
  };
}

function PackNextButton(props: {
  next: ShownPackPuzzle | null;
  onOpen: (revisionId: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.next}>
      {(next) => (
        <Action
          purpose="primary"
          scope="step"
          task="play"
          label={
            next().status === 'unplayed'
              ? t`Play ${next().title}`
              : t`Continue ${next().title}`
          }
          run={() => props.onOpen(next().revisionId)}
          dataSet={{ testid: 'content-pack-next' }}
        />
      )}
    </Show>
  );
}

function PackWayOn(props: {
  nextPack: ContentNextPack | null;
  onReturn: (() => void) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.nextPack}
      fallback={
        <Show when={props.onReturn}>
          {(onReturn) => (
            <Action
              purpose="primary"
              scope="step"
              label={t`More puzzles`}
              task="advance"
              run={() => onReturn()()}
              dataSet={{ testid: 'content-pack-more-puzzles' }}
            />
          )}
        </Show>
      }
    >
      {(next) => (
        <Action
          purpose="primary"
          scope="step"
          label={t`Next pack: ${next().title}`}
          task="advance"
          run={() => next().onOpen()}
          dataSet={{ testid: 'content-pack-next-pack' }}
        />
      )}
    </Show>
  );
}

function PackStanding(props: {
  pack: ContentPackProgress;
  nextPack: ContentNextPack | null;
  onReturn: (() => void) | undefined;
  open: (revisionId: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  const earned = createMemo(() =>
    props.pack.items.reduce((sum, item) => sum + (item.stars ?? 0), 0)
  );
  return (
    <Task
      complete={props.pack.complete}
      dataSet={{ testid: 'content-pack-standing' }}
    >
      <Section purpose="item">
        <Show when={props.pack.complete}>
          <Subject subject="victory" use="preview" />
        </Show>
        <Section purpose="overview">
          <Show when={props.pack.complete}>
            <Heading purpose="topic">
              <Trans>Pack complete!</Trans>
            </Heading>
          </Show>
          <Narrative
            purpose="metadata"
            update="event"
            dataSet={{ testid: 'content-pack-progress' }}
          >
            {packSolvedLine(props.pack.completedCount, props.pack.total)}
          </Narrative>
          <Show when={earned() > 0}>
            <Narrative purpose="metadata" testId="content-pack-stars">
              {t`${earned()} of ${props.pack.total * 3} stars`}
            </Narrative>
          </Show>
          <Progress
            scope="sequence"
            state={props.pack.complete ? 'completed' : 'active'}
            name={t`Pack progress`}
            fraction={props.pack.completedCount / Math.max(1, props.pack.total)}
            segments={packSegments(props.pack)}
          />
        </Section>
      </Section>
      <PackNextButton next={props.pack.next} onOpen={props.open} />
      <Show when={props.pack.complete}>
        <PackWayOn nextPack={props.nextPack} onReturn={props.onReturn} />
      </Show>
    </Task>
  );
}

function EmptyPack(props: { onReturn: (() => void) | undefined }): JSX.Element {
  const { t } = useLingui();
  const title = () => t`This pack has no puzzles yet`;
  return (
    <Show
      when={props.onReturn}
      fallback={
        <Empty
          scope="section"
          subject="puzzle"
          title={title()}
          body={t`Its author has not added a puzzle. Go back and choose another pack.`}
          dataSet={{ testid: 'content-pack-empty' }}
        />
      }
    >
      {(onReturn) => (
        <Empty
          scope="section"
          subject="puzzle"
          title={title()}
          body={t`Its author has not added a puzzle.`}
          action={{
            label: t`Return to puzzles`,
            onClick: () => onReturn()(),
          }}
          dataSet={{ testid: 'content-pack-empty' }}
        />
      )}
    </Show>
  );
}

function PackUnavailable(props: {
  onReturn: (() => void) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.onReturn}
      fallback={
        <Alert severity="error">
          <Trans>
            This pack is not available on this device. Reconnect and open it
            again.
          </Trans>
        </Alert>
      }
    >
      {(onReturn) => (
        <ContentUnavailable
          cause="missing"
          scope="section"
          title={t`This pack has not reached this device`}
          onReturnToLibrary={onReturn()}
          testId="content-pack-unavailable"
        />
      )}
    </Show>
  );
}

function PackBody(props: {
  pack: ContentPackProgress;
  failure: string | null;
  nextPack: ContentNextPack | null;
  onReturn: (() => void) | undefined;
  onRetry: () => void;
  open: (revisionId: string) => void;
}): JSX.Element {
  return (
    <Section purpose="chapter">
      <Show when={props.pack.total > 0}>
        <PackStanding
          pack={props.pack}
          nextPack={props.nextPack}
          onReturn={props.onReturn}
          open={props.open}
        />
      </Show>
      <Show when={props.pack.items.length < props.pack.total}>
        <Alert severity="neutral">
          <Trans>
            Some puzzles have not reached this device. Reconnect to load the
            rest. Your progress stays saved.
          </Trans>
        </Alert>
      </Show>
      <PackPlayFailure failure={props.failure} onRetry={props.onRetry} />
      <Show
        when={props.pack.total > 0}
        fallback={<EmptyPack onReturn={props.onReturn} />}
      >
        <PackPuzzleGrid
          items={props.pack.items}
          next={props.pack.next}
          onOpen={props.open}
        />
      </Show>
    </Section>
  );
}

export type ContentPackOverviewViewProps = {
  /** The pack's progress; null when the pack has not reached this device. */
  readonly pack: ContentPackProgress | null;
  /** Its puzzles are still arriving: a spinner instead of a partial pack. */
  readonly loading: boolean;
  /** The next unfinished pack, offered once this one is finished. */
  readonly nextPack?: ContentNextPack | null | undefined;
  /** Why the last puzzle opened from here did not start, if it did not. */
  readonly failure: string | null;
  readonly onRetry: () => void;
  /**
   * The way back to the puzzles, offered where the pack gives nothing to
   * play: not on this device, empty, or finished with no next pack.
   */
  readonly onReturnToLibrary?: (() => void) | undefined;
  /** Starts or continues the puzzle `revisionId` inside this pack. */
  readonly onOpen: (revisionId: string) => void;
};

/**
 * A published pack's body, presentational: how many of its puzzles are
 * done, the next one to play (or, all done, the next pack or the way back
 * to more puzzles), its puzzles as numbered tiles — or loading,
 * not-on-this-device, partly-arrived, empty and failed-to-start states,
 * each with a way on.
 */
export function ContentPackOverviewView(
  props: ContentPackOverviewViewProps
): JSX.Element {
  return (
    <Show when={!props.loading} fallback={<Loading scope="page" />}>
      <Show
        when={props.pack}
        fallback={<PackUnavailable onReturn={props.onReturnToLibrary} />}
      >
        {(pack) => (
          <PackBody
            pack={pack()}
            nextPack={props.nextPack ?? null}
            onReturn={props.onReturnToLibrary}
            failure={props.failure}
            onRetry={props.onRetry}
            open={props.onOpen}
          />
        )}
      </Show>
    </Show>
  );
}

export function ContentPackOverview(props: {
  revisionId: string;
}): JSX.Element {
  const data = useContentLibraryState();
  const text = useContentText();
  const progress = createMemo(() =>
    shownProgress(
      packProgress({
        content: data.content(),
        play: data.play(),
        packRevisionId: props.revisionId,
      }),
      text
    )
  );
  const available = createMemo(() => {
    const pack = progress();
    return pack !== null && pack.items.length === pack.total;
  });
  const player = useContentPlay();
  const game = useContentGame();
  const following = useNextPack(() =>
    progress()?.complete === true ? props.revisionId : null
  );
  const nextPack = createMemo<ContentNextPack | null>(() => {
    const pack = following();
    return pack === null
      ? null
      : {
          title: text.title(pack),
          onOpen: () =>
            game.open({
              kind: 'edition',
              revisionId: pack.id,
              packRevisionId: null,
            }),
        };
  });
  return (
    <ContentPackOverviewView
      pack={progress()}
      nextPack={nextPack()}
      loading={!available() && data.isFetching()}
      failure={player.failure()?.message ?? null}
      onRetry={player.retry}
      onReturnToLibrary={() => game.open({ kind: 'library' })}
      onOpen={(revisionId) => player.play(revisionId, props.revisionId)}
    />
  );
}
