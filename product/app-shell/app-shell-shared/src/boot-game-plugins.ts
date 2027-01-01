import {
  type ComposedSubs,
  composeSubs,
} from '@product/app-module-shared/compose';
import { registerChessHistoryCodecLoader } from '@product/match-projection-shared/multiplayer-session-query';
import type { LOADED_GAME_PLUGINS } from './game-plugins-loader';
import { loadAfterWarmup } from './game-warmup';

type TurnGames = ComposedSubs['turnGames'];
type PuzzlePacksCatalog = ComposedSubs['puzzlePacksCatalog'];

type LoadedBootGames = Pick<
  typeof LOADED_GAME_PLUGINS,
  'turnGames' | 'puzzlePacksCatalog' | 'loadChessHistoryCodec'
>;

const EMPTY_COMPOSED = composeSubs([]);
const EMPTY_TURN_GAMES: TurnGames = EMPTY_COMPOSED.turnGames;

const bootPluginsState: {
  loaded: LoadedBootGames | null;
  pending: Promise<LoadedBootGames> | null;
} = {
  loaded: null,
  pending: null,
};

function currentTurnGames(): TurnGames {
  return bootPluginsState.loaded?.turnGames ?? EMPTY_TURN_GAMES;
}

export function loadBootGamePlugins(): Promise<LoadedBootGames> {
  if (bootPluginsState.loaded !== null) {
    return Promise.resolve(bootPluginsState.loaded);
  }
  bootPluginsState.pending ??= loadAfterWarmup(
    () => import('./game-plugins-loader')
  ).then(
    ({ LOADED_GAME_PLUGINS: loaded }) => {
      registerChessHistoryCodecLoader(loaded.loadChessHistoryCodec);
      bootPluginsState.loaded = {
        turnGames: loaded.turnGames,
        puzzlePacksCatalog: loaded.puzzlePacksCatalog,
        loadChessHistoryCodec: loaded.loadChessHistoryCodec,
      };
      return bootPluginsState.loaded;
    },
    (error: unknown) => {
      bootPluginsState.pending = null;
      throw error;
    }
  );
  return bootPluginsState.pending;
}

export const BOOT_TURN_GAMES: TurnGames = {
  get games() {
    return currentTurnGames().games;
  },
  turnsForPosition: (position) => currentTurnGames().turnsForPosition(position),
  simulation: (id) => currentTurnGames().simulation(id),
  offers: (id, capability) => currentTurnGames().offers(id, capability),
  capability: (id, capability) => currentTurnGames().capability(id, capability),
  byId: (id) => currentTurnGames().byId(id),
  forPosition: (position) => currentTurnGames().forPosition(position),
  forControl: (control) => currentTurnGames().forControl(control),
};

export const BOOT_PUZZLE_PACKS_CATALOG: PuzzlePacksCatalog = {
  byId: (id) => bootPluginsState.loaded?.puzzlePacksCatalog.byId(id),
};
