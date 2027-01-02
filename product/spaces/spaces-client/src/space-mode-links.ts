import { createSteadyEffect } from '@platform/clock-client/steady';
import {
  useLocalSearchParams,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { quickPlayKind } from '@product/quick-play-client/quick-play-kind';
import { useTellStillPlaying } from '@product/quick-play-client/quick-start-context';
import type { GameClientDefinition } from '@product/spaces-shared/game';
import {
  GAME_HOME_SCREEN,
  type SelectedGameId,
} from '@product/spaces-shared/games';
import type {
  SpaceModeCatalog,
  SpaceModeOutline,
} from '@product/spaces-shared/space-mode';
import { type Accessor, untrack } from 'solid-js';
import { useQuickMatchVisit } from './quick-match-visit';
import { recentGameForMode } from './space-home-actions';
import { useSpaceOpenRooms } from './space-open-rooms-store';
import {
  SPACE_GAME_PARAM,
  SPACE_PLAY_PARAM,
  spaceDetailHref,
} from './space-routes';
import { useSpaceArrivalHold } from './space-screen-frame';
import { useSpaceSessionUi } from './space-session-ui-context';
import { useStartingLink } from './starting-link';

const SPACE_MODE_PARAM = 'mode';

export type LinkParams = Readonly<Record<string, string | undefined>>;

type ResolvedLink = {
  readonly modeId: string;
  readonly gameId: string;
  readonly stripParams: boolean;
  readonly openLinkedHistory?: boolean;
};

function resolveExplicitModeLink(
  params: LinkParams,
  catalog: SpaceModeCatalog,
  shownGame: SelectedGameId,
  recentKeys: readonly string[]
): ResolvedLink | null {
  const gameParam = params[SPACE_GAME_PARAM];
  const play = quickPlayKind(params[SPACE_PLAY_PARAM]);
  if (play !== null && gameParam !== undefined) {
    const mode = catalog.resolveQuickPlay(gameParam, play);
    return mode
      ? { modeId: mode.id, gameId: gameParam, stripParams: false }
      : null;
  }
  const modeParam = params[SPACE_MODE_PARAM];
  if (modeParam === undefined) return null;
  const entry = catalog.entry(modeParam);
  if (entry === undefined) return null;
  const game = catalog.defaultGame(
    entry.mode.id,
    gameParam ?? shownGame,
    recentGameForMode(
      recentKeys,
      entry.mode.id,
      entry.mode.subScreens,
      (gameId) => entry.hasGame(gameId)
    )
  );
  return game
    ? { modeId: entry.mode.id, gameId: game.id, stripParams: true }
    : null;
}

function resolveFeatureLink(
  params: LinkParams,
  catalog: SpaceModeCatalog,
  shownGame: SelectedGameId
): ResolvedLink | null {
  const matched = catalog.resolveLink(params);
  if (matched === undefined) return null;
  const game = catalog.defaultGame(
    matched.mode.id,
    params[SPACE_GAME_PARAM] ?? shownGame
  );
  return game
    ? {
        modeId: matched.mode.id,
        gameId: game.id,
        stripParams: matched.stripParams,
        openLinkedHistory: matched.openLinkedHistory,
      }
    : null;
}

function resolveLinkedDestination(
  params: LinkParams,
  catalog: SpaceModeCatalog,
  shownGame: SelectedGameId,
  recentKeys: readonly string[]
): ResolvedLink | null {
  return (
    resolveExplicitModeLink(params, catalog, shownGame, recentKeys) ??
    resolveFeatureLink(params, catalog, shownGame)
  );
}

export function hasAnyDeepLink(
  params: LinkParams,
  outlineCatalog: {
    readonly resolveLink: SpaceModeCatalog<SpaceModeOutline>['resolveLink'];
  }
): boolean {
  return (
    params[SPACE_MODE_PARAM] !== undefined ||
    params[SPACE_PLAY_PARAM] !== undefined ||
    outlineCatalog.resolveLink(params) !== undefined
  );
}

export function useOpenLinkedMode(args: {
  readonly games: readonly GameClientDefinition[];
  readonly catalog: Accessor<SpaceModeCatalog>;
  readonly shownScreen: Accessor<string>;
  readonly shownGame: Accessor<SelectedGameId>;
  readonly recentKeys: Accessor<readonly string[]>;
  readonly canSelect: Accessor<boolean>;
  readonly underWay: Accessor<SelectedGameId>;
  readonly openMode: (modeId: string, gameId: string) => void;
}): void {
  const params = useLocalSearchParams<LinkParams>();
  const session = useSpaceSessionStatus();
  const router = useRouter();
  const sessionUi = useSpaceSessionUi();
  const rooms = useSpaceOpenRooms();
  const tellStillPlaying = useTellStillPlaying();
  const refuse = (playing: string): void => {
    const running = args.games.find((game) => game.id === playing);
    if (running !== undefined) tellStillPlaying(running.title);
    router.replace(spaceDetailHref(sessionUi.spaceId));
  };
  createSteadyEffect(
    () => {
      if (!args.canSelect() || session?.readOnly || session?.checking)
        return null;
      return resolveLinkedDestination(
        params(),
        args.catalog(),
        args.shownGame(),
        args.recentKeys()
      );
    },
    (target) => {
      if (target === null) return;
      const toPlay = untrack(() => quickPlayKind(params()[SPACE_PLAY_PARAM]));
      const playing = toPlay === null ? null : untrack(args.underWay);
      if (playing !== null && playing !== target.gameId) {
        untrack(() => refuse(playing));
        return;
      }
      if (target.openLinkedHistory) {
        rooms.history.openLinked(
          sessionUi.spaceId,
          target.gameId,
          target.modeId
        );
      }
      if (
        untrack(args.shownScreen) !== target.modeId ||
        untrack(args.shownGame) !== target.gameId
      ) {
        untrack(() => args.openMode(target.modeId, target.gameId));
      }
      if (target.stripParams) {
        untrack(() => router.replace(spaceDetailHref(sessionUi.spaceId)));
      }
    }
  );
}

export function useArenaSelection(chooseGame: (game: string) => void) {
  const visit = useQuickMatchVisit();
  const session = useSpaceSessionUi();
  const router = useRouter();
  let pending: { game: string; arena: string } | undefined;
  const chooseModeGame = (game: string, arena?: string) => {
    const match = visit?.target(session.spaceId);
    pending = arena === undefined ? undefined : { game, arena };
    chooseGame(game);
    if (match && game !== match.gameId) {
      visit?.drop(match);
      router.replace(spaceDetailHref(match.spaceId));
    }
  };
  const takeArena = (game: string) => {
    const choice = pending;
    pending = undefined;
    return choice && choice.game === game ? choice.arena : undefined;
  };
  return { chooseModeGame, takeArena };
}

export function useLinkedModeOnItsWay(args: {
  readonly games: readonly GameClientDefinition[];
  readonly allowed: Accessor<boolean>;
  readonly shownScreen: Accessor<string>;
  readonly shownGame: Accessor<string | undefined>;
}): void {
  const link = useStartingLink(args.allowed);
  useSpaceArrivalHold(() => {
    const target = link();
    if (target === null) return false;
    if (!args.games.some((each) => each.id === target.game)) return false;
    if (
      args.shownGame() !== target.game ||
      args.shownScreen() === GAME_HOME_SCREEN
    )
      return true;
    return target.kind !== 'person';
  });
}
