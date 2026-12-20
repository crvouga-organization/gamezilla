import type { PuzzleBoardProps } from '@libs/game-puzzle-client-ts/puzzle-client';
import { PuzzleFeedContext } from '@libs/game-puzzle-client-ts/puzzle-feed-context';
import { PuzzleGameProvider } from '@libs/game-puzzle-client-ts/puzzle-game-context';
import type { SprintMode } from '@libs/game-puzzle-client-ts/puzzle-sprint';
import { PuzzleSprint } from '@libs/game-puzzle-client-ts/puzzle-sprint-view';
import { PuzzleSurvival } from '@libs/game-puzzle-client-ts/puzzle-survival';
import { DEFAULT_PUZZLE_FEED_CONFIG } from '@libs/game-puzzle-shared-ts/feed-config';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { TurnGamesProvider } from '@pkgs/turn-game-client-ts/turn-games-context';
import {
  boardOnly,
  fixedPlayers,
  standardSeats,
} from '@pkgs/turn-game-shared-ts/game-frame';
import type { GamePresentation } from '@pkgs/turn-game-shared-ts/game-presentation';
import {
  createTurnGames,
  type GameRules,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { Observation } from '@pkgs/ui-evidence-client-ts/testing';
import type { JSX } from '@solidjs/web';
import { StageProviders } from './puzzle-stage-providers';
import { PUZZLE_NAMESPACE, PUZZLE_TURN_GAMES } from './puzzle-turn-games';
import { slowLocalEngine } from './slow-local-engine';

const base = PUZZLE_TURN_GAMES.turnsForPosition('start');
if (!base) throw new Error('missing rules');
const rules: GameRules = {
  ...base,
  recognizes: (position) => position.startsWith('start'),
  play(position, action) {
    if (action === 'corrupt') throw new Error('bad position');
    if (action === 'illegal') return null;
    return {
      position: position + '-' + action,
      history: '',
      turn: 'white',
      label: action,
      winner: action === 'win' ? 'white' : null,
      reason: null,
    };
  },
};
const source = PUZZLE_TURN_GAMES.capability('puzzle-game', 'puzzles');
if (!source) throw new Error('puzzle game');
export const game = {
  rules,
  puzzles: source,
};
const games = createTurnGames([
  { rules, capabilities: { puzzles: game.puzzles } },
]);
const presentation: GamePresentation<JSX.Element> = {
  id: rules.id,
  name: () => rules.id,
  canFlip: false,
  Board: () => null,
  sideLabel: () => 'White',
  endingLabel: () => '',
  endingDescription: () => undefined,
  cues: 'board-owned',
  frame: {
    players: fixedPlayers(2),
    drawOffers: false,
    seats: standardSeats(),
    options: [],
    turnStatus: () => null,
    result: () => ({ scoreLabel: null, standings: [] }),
    createBoard: boardOnly(() => null),
  },
};

type PuzzleThemes = Readonly<Record<string, readonly string[]>>;
const themeLabels = {
  choices: ['fork', 'pin', 'short'],
  practice: ['fork', 'pin'],
  label: (theme: string) => theme.toUpperCase(),
};

function localData(themes?: PuzzleThemes) {
  const ids = [
    'a',
    'b',
    'c',
    'd',
    'duplicate',
    'unrated',
    'deleted',
    'removed',
    'other',
    'invalid',
    'corrupt',
    'outside',
  ];
  const rows = ids.map((id, i) => ({
    id: id === 'outside' ? id : PUZZLE_NAMESPACE + id,
    fen: 'start' + (id === 'duplicate' ? 1 : i),
    moves:
      id === 'a'
        ? 'open first reply finish'
        : id === 'invalid'
          ? 'illegal bad'
          : id === 'corrupt'
            ? 'corrupt line'
            : 'open right',
    themes: JSON.stringify(themes?.[id] ?? []),
    popularity: 90,
    nb_plays: 20,
    rating: 1400,
    rating_deviation: 70,
    deleted_at: id === 'deleted' ? '2026' : null,
  }));
  return slowLocalEngine({
    chess_puzzles: rows,
    chess_puzzle_rating_events: rows
      .filter((row) => !row.id.endsWith('unrated'))
      .map((row, i) => ({
        id: i,
        puzzle_id: row.id,
        owner_id: row.id.endsWith('other') ? 'bob' : 'alice',
        at: '2026',
        deleted_at: row.id.endsWith('removed') ? '2026' : null,
      })),
  });
}

export function mountSprint(
  owner = 'alice',
  storage = new KvImplInMemory(),
  mode: SprintMode = 'timed',
  themes?: PuzzleThemes
) {
  const Exercise = mode === 'timed' ? PuzzleSprint : PuzzleSurvival;
  const local = localData(themes);
  const time = createHarnessClock();
  let exited = false;
  let board: PuzzleBoardProps | undefined;
  function Board(props: PuzzleBoardProps) {
    board = props;
    return <Observation testId={props.testId}>{props.position}</Observation>;
  }
  const client = {
    Board,
    supportsMoveBrowsing: true,
    ...(themes && { themes: themeLabels }),
  };
  renderWithI18n(() => (
    <StageProviders time={time} viewport={{ width: 320, height: 667 }}>
      <TurnGamesProvider rules={games} presentations={[presentation]}>
        <local.Provider>
          <KvProvider value={storage}>
            <PuzzleGameProvider gameId={rules.id} client={client}>
              <PuzzleFeedContext.Provider
                value={{
                  config: () => DEFAULT_PUZZLE_FEED_CONFIG,
                  setConfig: () => undefined,
                  poolReady: () => true,
                  configReady: () => true,
                }}
              >
                <Exercise
                  owner={owner}
                  onExit={() => {
                    exited = true;
                  }}
                />
              </PuzzleFeedContext.Provider>
            </PuzzleGameProvider>
          </KvProvider>
        </local.Provider>
      </TurnGamesProvider>
    </StageProviders>
  ));
  return {
    local,
    clock: time.clock,
    storage,
    exited: () => exited,
    board: () => {
      if (!board) throw new Error('board not mounted');
      return board;
    },
  };
}
