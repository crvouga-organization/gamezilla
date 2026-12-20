import { journey, spaceRoutes } from './catalog';
import type { Scenario } from './contracts';

type Duel = Pick<
  Scenario,
  'id' | 'title' | 'description' | 'states' | 'sources'
>;
export const duels = {
  newOpponent: {
    id: 'draw',
    title: 'Decline, agree and move on',
    description:
      'Answer two different draw offers and search for a new opponent instead of taking a rematch.',
    states: ['declined', 'offered', 'agreement', 'draw', 'requeued'],
    sources: [
      'games/matched-game-draw-offers',
      'games/matched-game-over',
      'games/matched-game-rematch',
    ],
  },
  rematch: {
    id: 'rematch',
    title: 'A return game with swapped colours',
    description:
      'Finish by agreement, decline the first invitation and accept the second from the other side.',
    states: [
      'draw',
      'rematch offered',
      'declined',
      'rematch accepted',
      'swapped sides',
    ],
    sources: [
      'games/matched-game-draw-offers',
      'games/matched-game-rematch',
      'games/matched-game-sides',
    ],
  },
  review: {
    id: 'review-board',
    title: 'Inspect the opening',
    description:
      'Flip a board, revisit the first move and resume the live position without moving the other player’s board.',
    states: ['flipped', 'review', 'current position'],
    sources: [
      'chess/multiplayer-flip-board',
      'games/matched-game-review',
      'chess-board/board-independence',
    ],
  },
  firstMove: {
    id: 'first-move',
    title: 'Keep playing or call it off',
    description:
      'Inspect both choices in the abort dialog after the first move and before the reply.',
    states: ['pending reply', 'confirmation', 'cancelled', 'aborted'],
    sources: ['games/matched-game-abort', 'games/matched-game-rematch'],
  },
  daily: {
    id: 'daily',
    title: 'One day per move',
    description:
      'Begin a correspondence game and reopen it with the turn and previous moves intact.',
    states: ['daily', 'opening', 'reload', 'resumed'],
    sources: [
      'games/matched-game-daily',
      'games/matched-game-daily-clock',
      'runtime/multiplayer-return',
    ],
  },
  record: {
    id: 'game-record',
    title: 'Take a game record home',
    description:
      'Compare the moves, draw and final position on both devices, then copy the game record.',
    states: ['agreed', 'record', 'position', 'copied'],
    sources: ['games/matched-game-record', 'chess/multiplayer-game-record'],
  },
} satisfies Record<string, Duel>;

type File = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h';
type Square = `${File}${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;
export type Line = Duel & {
  moves: [from: Square, to: Square, notation: string][];
  ends: 'repetition' | 'ongoing' | 'stalemate';
};
export const lines: Line[] = [
  {
    id: 'promotions',
    title: 'A knight for White and a queen for Black',
    description:
      'Race opposite pawns down the board. Pause at each promotion choice before capturing the other player’s rook.',
    states: ['promotion pending', 'underpromotion', 'queen promotion'],
    sources: [
      'chess-board/board-promotion',
      'chess-board/board-black-promotion',
      'chess/play-multiplayer-chess',
    ],
    ends: 'ongoing',
    moves: [
      ['a2', 'a4', 'a4'],
      ['h7', 'h5', 'h5'],
      ['a4', 'a5', 'a5'],
      ['h5', 'h4', 'h4'],
      ['a5', 'a6', 'a6'],
      ['h4', 'h3', 'h3'],
      ['a6', 'b7', 'axb7'],
      ['h3', 'g2', 'hxg2'],
      ['b7', 'a8', 'bxa8=N'],
      ['g2', 'h1', 'gxh1=Q'],
    ],
  },
  {
    id: 'stalemate',
    title: 'A king with no legal move',
    description:
      'Play through a queen raid and trap Black without giving check. Check both players’ final boards and the reason for the draw.',
    states: ['captures', 'check', 'stalemate', 'draw'],
    sources: ['games/matched-game-rules-draw', 'chess/play-multiplayer-chess'],
    ends: 'stalemate',
    moves: [
      ['e2', 'e3', 'e3'],
      ['a7', 'a5', 'a5'],
      ['d1', 'h5', 'Qh5'],
      ['a8', 'a6', 'Ra6'],
      ['h5', 'a5', 'Qxa5'],
      ['h7', 'h5', 'h5'],
      ['h2', 'h4', 'h4'],
      ['a6', 'h6', 'Rah6'],
      ['a5', 'c7', 'Qxc7'],
      ['f7', 'f6', 'f6'],
      ['c7', 'd7', 'Qxd7+'],
      ['e8', 'f7', 'Kf7'],
      ['d7', 'b7', 'Qxb7'],
      ['d8', 'd3', 'Qd3'],
      ['b7', 'b8', 'Qxb8'],
      ['d3', 'h7', 'Qh7'],
      ['b8', 'c8', 'Qxc8'],
      ['f7', 'g6', 'Kg6'],
      ['c8', 'e6', 'Qe6'],
    ],
  },
  {
    id: 'castling',
    title: 'Castle on both boards',
    description:
      'Open the center, develop the kingside pieces and castle as White and Black.',
    states: ['open file', 'development', 'white castles', 'black castles'],
    sources: [
      'chess-board/board-special-moves',
      'chess/play-multiplayer-chess',
    ],
    ends: 'ongoing',
    moves: [
      ['e2', 'e4', 'e4'],
      ['e7', 'e5', 'e5'],
      ['g1', 'f3', 'Nf3'],
      ['b8', 'c6', 'Nc6'],
      ['f1', 'c4', 'Bc4'],
      ['g8', 'f6', 'Nf6'],
      ['e1', 'g1', 'O-O'],
      ['f8', 'e7', 'Be7'],
      ['d2', 'd3', 'd3'],
      ['e8', 'g8', 'O-O'],
    ],
  },
  {
    id: 'en-passant',
    title: 'Capture en passant',
    description:
      'Advance to e5, answer with the two-square pawn push and use the one-turn capture on d6.',
    states: ['advanced pawn', 'double push', 'en passant'],
    sources: [
      'chess-board/board-special-moves',
      'chess/play-multiplayer-chess',
    ],
    ends: 'ongoing',
    moves: [
      ['e2', 'e4', 'e4'],
      ['a7', 'a6', 'a6'],
      ['e4', 'e5', 'e5'],
      ['d7', 'd5', 'd5'],
      ['e5', 'd6', 'exd6'],
    ],
  },
  {
    id: 'repetition',
    title: 'A draw by repetition',
    description:
      'Return both knights to their original squares twice, then check the automatic draw on both devices.',
    states: ['opening', 'repeated position', 'automatic draw'],
    sources: ['games/matched-game-rules-draw', 'chess/play-multiplayer-chess'],
    ends: 'repetition',
    moves: [
      ['g1', 'f3', 'Nf3'],
      ['g8', 'f6', 'Nf6'],
      ['f3', 'g1', 'Ng1'],
      ['f6', 'g8', 'Ng8'],
      ['g1', 'f3', 'Nf3'],
      ['g8', 'f6', 'Nf6'],
      ['f3', 'g1', 'Ng1'],
      ['f6', 'g8', 'Ng8'],
    ],
  },
];

export const noticeJourneys = [
  {
    id: 'daily-turn',
    title: 'Your move in a daily game',
    description:
      'Leave the board with Black before White plays. Check the turn notice in the waiting inbox and the absence of that notice for an independent host.',
    states: [
      'daily match',
      'empty inbox',
      'move',
      'turn notification',
      'isolated',
    ],
    sources: ['games/matched-game-turn-notices', 'games/matched-game-daily'],
  },
  {
    id: 'daily-result',
    title: 'A daily result for both players',
    description:
      'Abort an unplayed daily game and follow both participants to their result notices. Compare the independent host’s inbox.',
    states: ['daily match', 'aborted', 'result notice', 'isolated'],
    sources: ['games/matched-game-result-notices', 'games/matched-game-abort'],
  },
].map((details) =>
  journey({
    ...details,
    roles: ['Host', 'Opponent', 'Independent host'],
    features: ['games', 'matchmaking', 'social'],
    routes: [...spaceRoutes, '/notifications', '/more/account', '/profile'],
  })
);
export function chessMatch(details: Duel) {
  return journey({
    features: ['games', 'matchmaking', 'chess'],
    roles: ['First host', 'Second host'],
    routes: spaceRoutes,
    ...details,
  });
}
export function square(name: Square, orientation: 'white' | 'black') {
  const flipped = orientation === 'black';
  const x = 'abcdefgh'.indexOf(name.charAt(0));
  const y = 8 - Number(name.charAt(1));
  return {
    xRatio: ((flipped ? 7 - x : x) + 0.5) / 8,
    yRatio: ((flipped ? 7 - y : y) + 0.5) / 8,
  };
}

export const recoverySpec = journey({
  id: 'recovery',
  title: 'Catch up after a lost connection',
  description:
    'White misses Black’s reply while offline. The accepted move must reach both boards on reconnect.',
  features: ['matchmaking', 'games', 'presence'],
  roles: ['Player', 'Opponent'],
  routes: spaceRoutes,
  states: ['matched', 'move', 'offline', 'stale board', 'recovered'],
  sources: [
    'games/matched-game-recovery',
    'games/matched-game-offline',
    'games/matched-game-turns',
  ],
});

export const timeoutSpec = journey({
  id: 'timeout',
  title: 'Miss the opening deadline',
  description:
    'A blitz match starts and neither player moves before the first-move deadline.',
  features: ['matchmaking', 'games'],
  roles: ['Player', 'Opponent'],
  routes: spaceRoutes,
  states: ['matched', 'countdown', 'aborted'],
  sources: ['games/matched-game-abort', 'games/matched-game-clock'],
});

export const profileMatches = [
  {
    id: 'standings',
    title: 'From the board to the leaderboard',
    description:
      'Compare both profiles after a decisive game. Check recent activity and the winner’s place in the ranking.',
    states: ['won', 'lost', 'match stats', 'ranked'],
  },
  {
    id: 'void-result',
    title: 'An abort leaves no score',
    description:
      'Check both empty match histories and rankings after aborting before the opening move.',
    states: ['aborted', 'empty history', 'unranked'],
  },
].map((x) =>
  journey({
    ...x,
    features: ['games', 'matchmaking', 'profile'],
    roles: ['First host', 'Opponent'],
    routes: [...spaceRoutes, '/profile', '/more/account'],
    sources: ['games/matched-game-profile'],
  })
);
