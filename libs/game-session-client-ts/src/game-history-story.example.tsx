import { GameSetupModeContext } from '@libs/spaces-client-ts/game-setup-mode';
import { games } from '@pkgs/game-ui-client-ts/testing/examples/game-ids';
import type { JSX } from '@solidjs/web';
import {
  connectFourBoardKey,
  connectFourMoves,
} from './connect-four-story-game.example';
import { PEOPLE } from './game-frame-story.example';
import {
  createHistoryControls,
  type GameHistoryPlayer,
  type GameHistoryRow,
  GameHistoryScreenView,
  type HistoryData,
} from './game-history-screen-view';
import { useHistoryMode } from './history-mode';

const DAY = 86_400_000;
const NOW = 1_700_000_000_000;

const player = (person: string, plainName: string): GameHistoryPlayer => ({
  person,
  plainName,
  bot: false,
  local: false,
});

const RIVALS = [
  { ...player(PEOPLE.jordan, 'jordan_plays'), rating: '1512' },
  { ...player(PEOPLE.morgan, 'morgan'), rating: '1688' },
  { ...player(PEOPLE.robin, 'robin'), rating: '1420?' },
] as const;

export const RIVAL_NAMES: ReadonlyMap<string, string> = new Map(
  RIVALS.map((rival) => [rival.person, rival.plainName])
);

/** Real Connect Four games; the first two and the last share a position by move 3. */
const PLAYED = [
  { columns: [3, 2, 4, 2, 5, 2, 6], winner: 'white' },
  { columns: [4, 2, 3, 2, 5, 1, 6], winner: 'white' },
  { columns: [3, 3, 2, 4, 1, 5, 0], winner: 'white' },
  { columns: [0, 3, 1, 3, 6, 3, 6, 3], winner: 'black' },
  { columns: [3, 2, 4, 5, 3, 2, 3, 2, 3], winner: 'white' },
  { columns: [4, 2, 3, 5, 0, 2, 0, 2, 6, 2], winner: 'black' },
] as const;

function ratedRow(index: number): GameHistoryRow {
  const game = PLAYED[index % PLAYED.length] ?? PLAYED[0];
  const side = index % 4 === 3 ? 'black' : 'white';
  const won = side === game.winner;
  const delta = won ? 8 + (index % 3) : -7 - (index % 4);
  const time = NOW - (index + 1) * DAY;
  return {
    id: `rated-${index + 1}`,
    matched: true,
    players: [RIVALS[index % RIVALS.length] ?? RIVALS[0]],
    outcome: won ? 'won' : 'lost',
    label: index % 5 === 4 ? 'By time' : 'By four in a row',
    side: side === 'white' ? 'Red circle' : 'Yellow diamond',
    variant: 'Standard board',
    clock: '5+0',
    clockShare: [0.62, 0.31, 0.07, 0][index % 4],
    turnUse: {
      ply: side === 'white' ? 3 : 4,
      spentMs: 14_000 + ((index * 7) % 11) * 4_350,
    },
    ratingChange: delta,
    ratingSample: {
      pool: 'connect-four:blitz',
      start: 1508 - index * 4,
      text: index > 9 ? `${1508 - index * 4}?` : String(1508 - index * 4),
      time,
      delta,
    },
    notation: connectFourMoves(game.columns).map((move) => move.label),
    positionKey: (ply) => connectFourBoardKey(game.columns.slice(0, ply)),
    endedAt: new Date(time).toISOString(),
  };
}

/** A person's rated games, newest first, with their moves, clocks and ratings. */
export function ratedGames(count: number): readonly GameHistoryRow[] {
  return Array.from({ length: count }, (_, index) => ratedRow(index));
}

/** One game's history as its container draws it, with its own controls. */
export function HistoryStory(props: {
  readonly history: HistoryData;
}): JSX.Element {
  const controls = createHistoryControls();
  return (
    <GameHistoryScreenView
      controls={controls}
      loading={props.history.loading}
      statistics={props.history.statistics}
      records={props.history.records}
      names={props.history.names}
      modeControl={props.history.modeControl}
      practice={props.history.practice}
      onSelect={props.history.onSelect}
      onPlay={props.history.onPlay}
    />
  );
}

const POP = `${games.connectFour}-pop`;

function ModeHistory(props: { readonly history: HistoryData }): JSX.Element {
  const mode = useHistoryMode(() => games.connectFour);
  const shown = () => (mode.gameId() === POP ? [] : props.history.records);
  return (
    <HistoryStory
      history={{
        ...props.history,
        modeControl: mode.control,
        get records() {
          return shown();
        },
        get statistics() {
          return shown().length > 0
            ? props.history.statistics
            : { wins: 0, losses: 0, draws: 0 };
        },
      }}
    />
  );
}

/** The history of a game that is played in two modes. */
export function ModedHistory(props: {
  readonly history: HistoryData;
}): JSX.Element {
  return (
    <GameSetupModeContext
      value={{
        gameName: 'Connect Four',
        segments: [
          { key: games.connectFour, label: 'Classic' },
          { key: POP, label: 'Pop out' },
        ],
        selected: games.connectFour,
        onSelect: undefined,
      }}
    >
      <ModeHistory history={props.history} />
    </GameSetupModeContext>
  );
}
