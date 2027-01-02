import { GAME_CAPABILITY_ID } from '@product/game-menu-client/game-capabilities';
import { preloadGameMenu } from '@product/game-menu-client/game-menu-downloads';
import type { GameOutline } from '@product/spaces-client/game-registry-source';
import { capabilityIdsMap } from '@product/spaces-shared/capability';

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

const TABLE_CAPS: readonly string[] = [
  GAME_CAPABILITY_ID.matchmaking,
  GAME_CAPABILITY_ID.vsHuman,
  GAME_CAPABILITY_ID.vsBot,
  GAME_CAPABILITY_ID.tournaments,
  GAME_CAPABILITY_ID.history,
  GAME_CAPABILITY_ID.lesson,
  GAME_CAPABILITY_ID.settings,
];

const PUZZLE_ONLY_CAPS: readonly string[] = [
  GAME_CAPABILITY_ID.puzzlePacks,
  GAME_CAPABILITY_ID.puzzleBuild,
  GAME_CAPABILITY_ID.dailyPuzzle,
  GAME_CAPABILITY_ID.history,
  GAME_CAPABILITY_ID.lesson,
  GAME_CAPABILITY_ID.settings,
];

function table(
  id: string,
  title: string,
  players: number,
  options: {
    readonly first?: readonly Action[];
    readonly extraCaps?: readonly string[];
    readonly offlineDisabledModes?: ReadonlySet<string>;
  } = {}
): GameOutline {
  return {
    id,
    title,
    players,
    bots: true,
    family: id,
    actions: [...(options.first ?? [MATCH]), ...TABLE],
    capabilities: capabilityIdsMap([
      ...TABLE_CAPS,
      ...(options.extraCaps ?? []),
    ]),
    offlineDisabledModes: options.offlineDisabledModes,
  };
}

function modeOf(
  family: string,
  game: string,
  name: string,
  mode: GameOutline
): GameOutline {
  return { ...mode, family, mode: { game, name } };
}

function puzzle(id: string, title: string): GameOutline {
  return {
    id,
    title,
    players: 1,
    bots: false,
    actions: PUZZLES,
    capabilities: capabilityIdsMap(PUZZLE_ONLY_CAPS),
  };
}

export const GAME_OUTLINES: readonly GameOutline[] = [
  table('chess', 'Chess', 2, {
    first: [FEED, FEATURED_MATCH],
    extraCaps: [
      GAME_CAPABILITY_ID.puzzleFeed,
      GAME_CAPABILITY_ID.dailyPuzzle,
      GAME_CAPABILITY_ID.study,
    ],
  }),
  table('connect-four', 'Connect Four', 2, {
    first: [FEATURED_MATCH],
    extraCaps: [GAME_CAPABILITY_ID.study],
  }),
  {
    ...table('battleship', 'Battleship', 2, {
      offlineDisabledModes: new Set(['vs-bot']),
    }),
    actions: [MATCH, FRIENDS, { ...BOTS, requiresConnection: true }, LEARN],
  },
  puzzle('numberlink', 'Numberlink'),
  puzzle('sokoban', 'Sokoban'),
  modeOf(
    'quoridor',
    'Quoridor',
    'Classic',
    table('quoridor', 'Classic Quoridor', 2, {
      extraCaps: [GAME_CAPABILITY_ID.study],
    })
  ),
  modeOf(
    'quoridor',
    'Quoridor',
    'Four-Player',
    table('quoridor-four', 'Four-Player Quoridor', 4, {
      extraCaps: [GAME_CAPABILITY_ID.study],
    })
  ),
  modeOf(
    'quoridor',
    'Quoridor',
    'King of the Hill',
    table('quoridor-hill', 'Quoridor: King of the Hill', 4, {
      extraCaps: [GAME_CAPABILITY_ID.study],
    })
  ),
  modeOf(
    'word-tiles',
    'Word Tiles',
    '2 players',
    table('word-tiles', 'Word Tiles', 2, {
      first: [MATCH, PACKS, BUILD],
      extraCaps: [
        GAME_CAPABILITY_ID.puzzlePacks,
        GAME_CAPABILITY_ID.puzzleBuild,
        GAME_CAPABILITY_ID.dailyPuzzle,
      ],
    })
  ),
  modeOf(
    'word-tiles',
    'Word Tiles',
    '3 players',
    table('word-tiles-3', 'Word Tiles for three', 3)
  ),
  modeOf(
    'word-tiles',
    'Word Tiles',
    '4 players',
    table('word-tiles-4', 'Word Tiles for four', 4)
  ),
  table('hearts', 'Hearts', 4),
  table('pong', 'Pong', 2),
  modeOf(
    'light-cycles',
    'Light Cycles',
    '2 players',
    table('light-cycles', 'Light Cycles Duel', 2, { first: [FEATURED_MATCH] })
  ),
  modeOf(
    'light-cycles',
    'Light Cycles',
    '3 players',
    table('light-cycles-3', 'Light Cycles Trio', 3)
  ),
  modeOf(
    'light-cycles',
    'Light Cycles',
    '4 players',
    table('light-cycles-4', 'Light Cycles Quad', 4)
  ),
];

export const SPACE_GAME_OUTLINES: readonly GameOutline[] = GAME_OUTLINES.map(
  (game) => ({ ...game, preloadMenu: () => preloadGameMenu(game) })
);
