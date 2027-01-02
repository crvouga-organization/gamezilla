import { useLingui } from '@platform/lingui-solid-client/macro';
import { Activity } from '@platform/ui-semantic-client/semantic-session';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import {
  Alerts,
  Failure,
  Loading,
} from '@platform/ui-semantic-client/semantic-state';
import type {
  ContentKind,
  ContentRevision,
} from '@product/game-puzzle-shared/content-types';
import type {
  ContentBuildPlace,
  ContentDailyPlace,
  ContentHistoryPlace,
  ContentPlayPlace,
} from '@product/puzzle-draft-client/content-places';
import { SpaceGameSelect } from '@product/spaces-client/game-setup-mode';
import { usePuzzleModeLabel } from '@product/spaces-client/mode-screens';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import { PuzzlePackDailyView } from './puzzle-pack-practice-choices';
import type { PuzzlePacksLibraryProgress } from './puzzle-packs-library-card';
import { ContentPlayPacksView } from './puzzle-packs-library-hub-view';
import {
  ContentCreationsView,
  ContentHistoryView,
  PuzzlePacksLibraryPlaytestsView,
} from './puzzle-packs-library-list-view';
import type { ContentCreateState } from './use-content-create';

type ContentPreviewSource = {
  readonly preview?: string | undefined;
};

export type PuzzlePacksLibraryEdition = Pick<
  ContentRevision,
  'id' | 'document_id' | 'kind' | 'difficulty'
> &
  ContentPreviewSource & {
    readonly title: string;
    readonly description: string;
    readonly shared?: true;
    readonly progress?: PuzzlePacksLibraryProgress | undefined;
    readonly resume?:
      | {
          readonly revisionId: string;
          readonly title: string;
          readonly preview: string;
        }
      | undefined;
  };

export type PuzzlePacksLibraryDraft = ContentPreviewSource & {
  readonly id: string;
  readonly kind: ContentKind;
  readonly title: string;
  readonly status: 'draft' | 'published' | 'withdrawn';
};

export type PuzzlePacksLibraryAttempt = ContentPreviewSource & {
  readonly id: string;
  readonly title: string;
  readonly completed: boolean;
  readonly difficulty?: string | undefined;
  readonly pack?:
    | (PuzzlePacksLibraryProgress & { readonly title: string })
    | undefined;
};

type PuzzlePacksLibraryMore = {
  readonly owned: boolean;
  readonly attempts: boolean;
  readonly published: boolean;
};

type PuzzlePacksLibraryPlace =
  | ContentPlayPlace
  | ContentDailyPlace
  | ContentBuildPlace
  | ContentHistoryPlace;

export type PuzzlePacksHomeScreenViewProps = {
  readonly bookmarks?:
    | {
        readonly available: boolean;
        readonly has: (id: string) => boolean;
        readonly ready: () => boolean;
        readonly loadFailed: () => boolean;
        readonly retry: () => void;
      }
    | undefined;
  /** `loading` until the stored library is read. */
  readonly status: 'loading' | 'ready';
  /** The small screen shown: the section's list, or one of build's lists. */
  readonly place: PuzzlePacksLibraryPlace;
  readonly gameId?: string | undefined;
  readonly onOpen: (place: PuzzlePacksLibraryPlace) => void;
  /** The game's name. */
  readonly title: string;
  /** Where creating a draft from the hub stands. */
  readonly create: ContentCreateState;
  /** Set when the person may not create content; replaces the create rows. */
  readonly createDenial?: DenialView | undefined;
  /** The game has a puzzle editor, so a puzzle (not only a pack) can be made. */
  readonly canCreatePuzzle: boolean;
  readonly onCreate: (kind: ContentKind) => void;
  readonly bundledPacks: readonly PuzzlePacksLibraryEdition[];
  /** Set when the person may not read their own content. */
  readonly personalDenial?: DenialView | undefined;
  readonly drafts: readonly PuzzlePacksLibraryDraft[];
  readonly attempts: readonly PuzzlePacksLibraryAttempt[];
  readonly playtests: readonly PuzzlePacksLibraryAttempt[];
  readonly published: readonly PuzzlePacksLibraryEdition[];
  readonly more: PuzzlePacksLibraryMore;
  /** The library is still receiving rows from the server. */
  readonly syncing: boolean;
  /** The game's own packs are on the device, so they show while syncing. */
  readonly packsStored?: boolean | undefined;
  /**
   * The game's board preview for a puzzle definition, drawn small at the
   * start of each row; without it a row shows what kind of thing it is.
   */
  readonly renderPreview?: ((definition: string) => JSX.Element) | undefined;
  /** Opens a pack's grid of puzzles. */
  readonly onContinuePack?: (revisionId: string) => void;
  readonly onOpenEdition: (revisionId: string) => void;
  /** Puts the person on a published puzzle's board, saved or new. */
  readonly onPlay: (revisionId: string) => void;
  /** The published puzzle being started, while its attempt is saved. */
  readonly starting?: string | undefined;
  /** Why the last puzzle could not be started, with its retry. */
  readonly playFailure?: string | undefined;
  readonly onRetryPlay?: (() => void) | undefined;
  readonly onOpenDraft: (documentId: string) => void;
  readonly onOpenAttempt: (attemptId: string) => void;
  readonly onMoreOwned: () => void;
  readonly onMoreAttempts: () => void;
  readonly onMorePublished: () => void;
};

function usePlaceTitle(props: PuzzlePacksHomeScreenViewProps): () => string {
  const modeLabel = usePuzzleModeLabel();
  const { t } = useLingui();
  return () =>
    ({
      packs: modeLabel('puzzle-packs'),
      daily: t`Daily Puzzle`,
      creations: t`Build puzzles`,
      playtests: t`Playtests`,
      history: t`History and stats`,
    })[props.place.screen];
}

function usePlaceSubtitle(
  props: PuzzlePacksHomeScreenViewProps
): () => string | undefined {
  const { t } = useLingui();
  return () => {
    const screen = props.place.screen;
    return screen === 'packs' || screen === 'daily'
      ? undefined
      : {
          creations: t`Make your own puzzles and packs.`,
          playtests: t`Practice runs of your own drafts.`,
          history: t`What you solved and what you left unfinished.`,
        }[screen];
  };
}

function LibraryNotices(props: {
  readonly collection: Pick<
    PuzzlePacksHomeScreenViewProps,
    'create' | 'playFailure' | 'onRetryPlay' | 'onCreate'
  >;
}): JSX.Element {
  const { t } = useLingui();
  const failed = () =>
    props.collection.create.status === 'failed'
      ? props.collection.create
      : undefined;
  return (
    <Alerts scope="page" lifetime="event">
      <Show when={props.collection.playFailure}>
        {(message) => (
          <Failure
            scope="section"
            title={t`The puzzle was not started`}
            body={message()}
            retry={{ onClick: () => props.collection.onRetryPlay?.() }}
            dataSet={{ testid: 'content-play-failed' }}
          />
        )}
      </Show>
      <Show when={failed()}>
        {(failure) => (
          <Failure
            scope="section"
            title={t`Your draft was not created`}
            body={failure().message}
            retry={{ onClick: () => props.collection.onCreate(failure().kind) }}
            dataSet={{ testid: 'content-create-failed' }}
          />
        )}
      </Show>
    </Alerts>
  );
}

function LibraryPlace(props: {
  readonly collection: PuzzlePacksHomeScreenViewProps;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.collection.place.screen === 'packs'}>
        <ContentPlayPacksView view={props.collection} />
      </Match>
      <Match when={props.collection.place.screen === 'daily'}>
        <PuzzlePackDailyView renderPreview={props.collection.renderPreview} />
      </Match>
      <Match when={props.collection.place.screen === 'creations'}>
        <ContentCreationsView view={props.collection} />
      </Match>
      <Match when={props.collection.place.screen === 'playtests'}>
        <PuzzlePacksLibraryPlaytestsView view={props.collection} />
      </Match>
      <Match when={props.collection.place.screen === 'history'}>
        <ContentHistoryView view={props.collection} />
      </Match>
    </Switch>
  );
}

/**
 * A game's puzzle sections' own lists, presentational. `packs` (Play
 * puzzles) is the named packs, the game's own first, then what others
 * published. `daily` holds today's puzzle. `creations` (Build puzzles) is making a puzzle or a pack and
 * the person's drafts, with `playtests` behind it; `history` (History and
 * stats) is the person's figures, what they left unfinished and what they
 * solved. Each list loads more on its own. A draft that could not be created
 * and a puzzle that could not be started are said first. Data arrives as
 * props; `PuzzlePacksLibraryScreen` reads it from the synced library.
 */
export function PuzzlePacksHomeScreenView(
  props: PuzzlePacksHomeScreenViewProps
): JSX.Element {
  const title = usePlaceTitle(props);
  const subtitle = usePlaceSubtitle(props);
  return (
    <Activity
      purpose={props.place.screen === 'packs' ? 'catalogue' : 'records'}
      route={`puzzle-packs-home-${props.place.screen}`}
      title={title()}
      description={subtitle()}
      recordId={
        props.gameId === undefined
          ? undefined
          : `puzzle-library:${props.gameId}:${props.place.screen}`
      }
      dataSet={{ testid: 'content-library', place: props.place.screen }}
    >
      <Show when={props.place.screen !== 'playtests'}>
        <SpaceGameSelect />
      </Show>
      <Show
        when={props.status === 'ready'}
        fallback={<Loading scope="page" awaiting="list" />}
      >
        <LibraryNotices collection={props} />
        <LibraryPlace collection={props} />
      </Show>
    </Activity>
  );
}
