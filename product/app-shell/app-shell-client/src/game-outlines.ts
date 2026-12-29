import { preloadGameMenu } from '@product/game-menu-client/game-menu-downloads';
import type { GameOutline } from '@product/spaces-client/game-registry-source';

type Action = NonNullable<GameOutline['actions']>[number];

const FEED: Action = { kind: 'puzzle-feed', screen: 'puzzle', featured: true };
const MATCH: Action = { kind: 'matchmaking', screen: 'multiplayer' };
const FEATURED_MATCH: Action = { ...MATCH, featured: true };
const PACKS: Action = { kind: 'puzzle-packs', screen: 'puzzle-library' };
const FEATURED_PACKS: Action = { ...PACKS, featured: true };
const BUILD: Action = { kind: 'puzzle-build', screen: 'puzzle-build' };
const FRIENDS: Action = { kind: 'vs-human', screen: 'vs-human' };
const BOTS: Action = { kind: 'vs-bot', screen: 'vs-bot' };
const LEARN: Action = { kind: 'learn', screen: 'classroom' };

const TABLE = [FRIENDS, BOTS, LEARN] as const;
const PUZZLES = [FEATURED_PACKS, BUILD, LEARN] as const;

function table(
  id: string,
  title: string,
  players: number,
  first: readonly Action[] = [MATCH]
): GameOutline {
  return {
    id,
    title,
    players,
    bots: true,
    family: id,
    actions: [...first, ...TABLE],
  };
}

function modeOf(family: string, game: string, mode: GameOutline): GameOutline {
  return { ...mode, family, mode: { game } };
}

function puzzle(id: string, title: string): GameOutline {
  return { id, title, players: 1, bots: false, actions: PUZZLES };
}

export const GAME_OUTLINES: readonly GameOutline[] = [
  table('chess', 'Chess', 2, [FEED, FEATURED_MATCH]),
  table('connect-four', 'Connect Four', 2, [FEATURED_MATCH]),
  {
    ...table('battleship', 'Battleship', 2),
    actions: [MATCH, FRIENDS, { ...BOTS, requiresConnection: true }, LEARN],
  },
  puzzle('numberlink', 'Numberlink'),
  puzzle('sokoban', 'Sokoban'),
  ...[
    table('quoridor', 'Classic Quoridor', 2),
    table('quoridor-four', 'Four-Player Quoridor', 4),
    table('quoridor-hill', 'Quoridor: King of the Hill', 4),
  ].map((mode) => modeOf('quoridor', 'Quoridor', mode)),
  ...[
    table('word-tiles', 'Word Tiles', 2, [MATCH, PACKS, BUILD]),
    table('word-tiles-3', 'Word Tiles for three', 3),
    table('word-tiles-4', 'Word Tiles for four', 4),
  ].map((mode) => modeOf('word-tiles', 'Word Tiles', mode)),
  table('hearts', 'Hearts', 4),
  table('pong', 'Pong', 2),
  ...[
    table('light-cycles', 'Light Cycles Duel', 2, [FEATURED_MATCH]),
    table('light-cycles-3', 'Light Cycles Trio', 3),
    table('light-cycles-4', 'Light Cycles Quad', 4),
  ].map((mode) => modeOf('light-cycles', 'Light Cycles', mode)),
];

export const SPACE_GAME_OUTLINES: readonly GameOutline[] = GAME_OUTLINES.map(
  (game) => ({ ...game, preloadMenu: () => preloadGameMenu(game) })
);
