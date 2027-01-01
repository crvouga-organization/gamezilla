import { createSteadyEffect } from '@platform/clock-client/steady';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useMutationFeedback } from '@platform/sync-engine-client/use-mutation-feedback';
import { LiveQueryScope } from '@platform/sync-engine-snapshots-client/screen-query-opening';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { useMyId } from '@product/auth-client/use-current-user';
import { SHARED_MATCHMAKING_SCREEN } from '@product/game-matchmaking-shared/multiplayer-link';
import {
  type GameReturnScope,
  ResumeGame,
} from '@product/game-ui-client/return-to-game';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { UserProfileAvatar } from '@product/profile-client/user-profile-avatar';
import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import {
  useGameScreen,
  useOpenSpaceGameScreen,
  useSelectedSpaceGame,
} from '@product/spaces-client/use-game-screen';
import { useHostedSpaceId } from '@product/spaces-client/use-hosted-space-id';
import { useSpaceCan } from '@product/spaces-client/use-space-can';

import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, Show } from 'solid-js';
import {
  useMultiplayerHost,
  useMultiplayerSpaceWarming,
} from './use-multiplayer-data';
import { pairedGameHref } from './use-paired-game-navigation';
import { useSearchRecovery } from './use-search-admission';
import { useShownName } from './use-shown-name';
import {
  type DailyMatchPreview,
  type LiveMatchPreview,
  type UnfinishedGame,
  useUnfinishedGame,
} from './use-unfinished-game';

const SEEKS: readonly string[] = [
  'findChessOpponent',
  'findNewChessOpponent',
  'preparedOpponentSearch@v1',
];
const FINISH_FIRST: readonly string[] = ['limit_reached', 'restricted'];

export const RETURN_TO_GAME = 'return-to-game';

function useRefusedSeek() {
  const seeks = SEEKS.map((name) => useMutationFeedback(name));
  const [heard, setHeard] = createSignal<ReadonlySet<string>>(new Set());
  const refused = createMemo(() =>
    seeks.flatMap((feedback) => {
      const latest = feedback();
      return latest?.status === 'rejected' &&
        latest.code !== null &&
        FINISH_FIRST.includes(latest.code) &&
        !heard().has(latest.mutationId)
        ? [latest.mutationId]
        : [];
    })
  );
  return {
    told: () => refused().length > 0,
    hear: () => setHeard((was) => new Set([...was, ...refused()])),
  };
}

type OfferProps = {
  /** Which game waits. */
  readonly game: UnfinishedGame;
  readonly scope: GameReturnScope;
  readonly finishFirst: boolean;
  readonly onReturn: () => void;
};

export function ReturnOffer(props: OfferProps): JSX.Element {
  const opponent = () =>
    props.game.kind === 'matched'
      ? (props.game.daily ?? props.game.live)
      : undefined;
  return (
    <Show
      when={opponent()}
      fallback={
        <ResumeGame
          scope={props.scope}
          required={props.finishFirst}
          kind={props.game.kind}
          testId={RETURN_TO_GAME}
          onReturn={props.onReturn}
        />
      }
    >
      {(match) => (
        <MatchReturn
          match={match()}
          scope={props.scope}
          finishFirst={props.finishFirst}
          onReturn={props.onReturn}
        />
      )}
    </Show>
  );
}

function MatchReturn(
  props: Omit<OfferProps, 'game'> & {
    match: LiveMatchPreview | DailyMatchPreview;
  }
): JSX.Element {
  const name = useShownName(() => props.match.playerId);
  const clock = () =>
    'timeControl' in props.match
      ? { pace: 'live' as const, timeControl: props.match.timeControl }
      : {
          pace: 'daily' as const,
          figures: props.match.figures,
          lastMove: props.match.lastMove,
        };
  const rival = {
    get name() {
      return props.match.playerId ? name() : '';
    },
    get profile() {
      return (
        <UserProfileAvatar
          profileId={props.match.playerId || null}
          purpose="invitation"
        />
      );
    },
    get game() {
      return props.match.game;
    },
    get myTurn() {
      return props.match.myTurn;
    },
    get clock() {
      return clock();
    },
  };
  return (
    <ResumeGame
      kind="matched"
      required={props.finishFirst}
      scope={props.scope}
      rival={rival}
      testId={RETURN_TO_GAME}
      onReturn={props.onReturn}
    />
  );
}

function useTabReturn(
  game: Accessor<UnfinishedGame | null>,
  hear: () => void
): () => void {
  const router = useRouter();
  const myId = useMyId();
  const hosted = useHostedSpaceId(myId);
  return () => {
    const target = game();
    if (target === null) return;
    hear();
    const spaceId = hosted.id();
    if (target.kind === 'matched' && spaceId !== null) {
      router.push(pairedGameHref(spaceId, target.gameId));
      return;
    }
    router.push(target.href);
  };
}

function useSpaceReturn(
  game: Accessor<UnfinishedGame | null>,
  hear: () => void
): () => void {
  const router = useRouter();
  const spaceId = useSpaceRoomSessionId();
  const showsScreen = useSpaceCan(
    () => spaceId() ?? '',
    PERMISSION.spacesShowScreen
  );
  const sync = useSyncEngine();
  const selected = useSelectedSpaceGame();
  const openGameScreen = useOpenSpaceGameScreen();
  return () => {
    const target = game();
    if (target === null) return;
    hear();
    const id = spaceId();
    if (
      target.kind === 'matched' &&
      id !== null &&
      showsScreen() &&
      sync.status().online
    ) {
      if (selected() === target.gameId)
        openGameScreen(target.gameId, SHARED_MATCHMAKING_SCREEN);
      else router.replace(pairedGameHref(id, target.gameId));
      return;
    }
    router.replace(target.href);
  };
}

/**
 * Docked above the tab bar, wherever the person is outside a space: the
 * way back to their unfinished game, on every device of theirs.
 */
export function ReturnToActiveGame(): JSX.Element {
  const { game } = useUnfinishedGame();
  const seek = useRefusedSeek();
  const onReturn = useTabReturn(game, seek.hear);
  return (
    <Show when={game()} keyed>
      {(waiting) => (
        <ReturnOffer
          game={waiting}
          scope="application"
          finishFirst={seek.told()}
          onReturn={onReturn}
        />
      )}
    </Show>
  );
}

export function matchedGameToRestore(input: {
  readonly waiting: UnfinishedGame | null;
  readonly hosting: boolean;
  readonly readOnly: boolean;
  readonly canShow: boolean;
  readonly online: boolean;
  readonly sameGame: boolean;
  readonly onBoard: boolean;
}): string | null {
  const { waiting } = input;
  return waiting?.kind === 'matched' &&
    waiting.daily === null &&
    waiting.seatLeft !== true &&
    input.hosting &&
    !input.readOnly &&
    input.canShow &&
    input.online &&
    input.sameGame &&
    !input.onBoard
    ? waiting.gameId
    : null;
}

/**
 * In a space, over whatever it shows, unless it shows the game's own board:
 * the game session's own space stays on it, and a space showing finding an
 * opponent shows the matched game (or offers it there, in place of
 * seeking). A seek refused for the game is told even on its board.
 */
export function ConnectedReturnToGameInSpace(): JSX.Element {
  useSearchRecovery();
  return <ReturnToGameInSpace />;
}

export function ReturnToGameInSpace(): JSX.Element {
  const watched = useMultiplayerSpaceWarming();
  return (
    <LiveQueryScope value={true}>
      <MatchReturnController watched={watched} />
    </LiveQueryScope>
  );
}

function MatchReturnController(props: {
  readonly watched: ReturnType<typeof useMultiplayerSpaceWarming>;
}): JSX.Element {
  const hosting = useMultiplayerHost();
  const { game } = useUnfinishedGame();
  const seek = useRefusedSeek();
  const onReturn = useSpaceReturn(game, seek.hear);
  const spaceId = useSpaceRoomSessionId();
  const screen = useGameScreen().screen;
  const selected = useSelectedSpaceGame();
  const device = useSpaceSessionStatus();
  const sync = useSyncEngine();
  const canShow = useSpaceCan(
    () => spaceId() ?? '',
    PERMISSION.spacesShowScreen
  );
  const open = useOpenSpaceGameScreen('restore');
  const alreadyShown = (waiting: UnfinishedGame): boolean => {
    if (waiting.kind === 'custom') return waiting.spaceId === spaceId();
    if (screen() !== SHARED_MATCHMAKING_SCREEN) return false;
    const shown = props.watched.boards();
    if (selected() !== waiting.gameId || shown.length === 0)
      return hosting() || props.watched.standalone();
    return shown.some((row) => row.id === waiting.matchId);
  };
  const restore = createMemo(() => {
    const waiting = game();
    return matchedGameToRestore({
      waiting,
      hosting: hosting(),
      readOnly: Boolean(device?.readOnly),
      canShow: canShow(),
      online: sync.status().online,
      sameGame: waiting?.kind === 'matched' && selected() === waiting.gameId,
      onBoard: screen() !== 'choices',
    });
  });
  createSteadyEffect(restore, (id) => {
    if (id) open(id, SHARED_MATCHMAKING_SCREEN);
  });
  const shown = createMemo(() => {
    const waiting = game();
    if (waiting === null) return null;
    return seek.told() || !alreadyShown(waiting) ? waiting : null;
  });
  return (
    <Show when={shown()} keyed>
      {(waiting) => (
        <ReturnOffer
          game={waiting}
          scope="space"
          finishFirst={seek.told()}
          onReturn={onReturn}
        />
      )}
    </Show>
  );
}

export function useReturnInsteadOfSeeking(
  game: Accessor<UnfinishedGame | null>
): () => void {
  const seek = useRefusedSeek();
  return useSpaceReturn(game, seek.hear);
}
