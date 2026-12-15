import type { Recipe } from './kit';
import { bars, bells, click, cloth, key, recipe, softs } from './kit';
import { brasses, chimes, plucks, woodKnock } from './parts-harmonic';

const MISC: readonly Recipe[] = [
  recipe('misc.uploadComplete', 'feedback', 'An upload finished', [
    ...chimes(['D5', 'A5'], 65, 130, { gain: 0.78 }),
    cloth(130, 48, 720, { gain: 0.35 }),
  ]),
  recipe('misc.archive', 'control', 'An item is archived', [
    cloth(110, 120, 900, { gain: 0.75 }),
    ...plucks(['A4', 'E4'], 55, 95, { startMs: 16, gain: 0.55 }),
  ]),
  recipe('misc.delete', 'control', 'An item is deleted', [
    key(110, 75, 0, 0.82),
    cloth(88, 110, 800, { gain: 0.62 }),
    ...softs(['E4', 'D4'], 55, 85, { startMs: 12, gain: 0.55 }),
  ]),
];

const COMMERCE: readonly Recipe[] = [];

const GAMEPLAY: readonly Recipe[] = [
  recipe('gameplay.turnStart', 'play', 'It becomes your turn', [
    ...plucks(['D5', 'A5'], 68, 125, { gain: 0.85, brightness: 0.82 }),
    cloth(125, 42, 700, { gain: 0.35 }),
  ]),
  recipe('gameplay.move', 'play', 'A piece slides to a new cell', [
    woodKnock(225, 62, 0, 0.88),
    cloth(125, 58, 780, { gain: 0.55 }),
  ]),
  recipe('gameplay.capture', 'play', 'A piece is taken', [
    woodKnock(152, 94, 0, 0.96),
    cloth(92, 100, 920, { gain: 0.7 }),
    key(245, 42, 8, 0.45),
  ]),
  recipe('gameplay.place', 'play', 'A piece is set down', [
    woodKnock(250, 58, 0, 0.88),
    key(180, 44, 0, 0.55),
  ]),
  recipe('gameplay.select', 'touch', 'A piece is picked up', [
    ...plucks(['A5'], 0, 42, { gain: 0.45, brightness: 0.75 }),
    key(210, 30, 0, 0.68),
  ]),
  recipe('gameplay.deselect', 'touch', 'A piece is put back', [
    cloth(105, 38, 620, { gain: 0.68 }),
    key(140, 32, 0, 0.58),
  ]),
  recipe('gameplay.clockTick', 'play', 'One tick of a running game clock', [
    click(3600, 0, 0.72),
    woodKnock(420, 52, 0, 0.9),
    key(310, 46, 0, 0.65),
  ]),
  recipe('gameplay.timerWarning', 'feedback', 'The clock is running low', [
    click(3400, 0, 0.55),
    ...bells(['A5', 'A5'], 135, 130, { startMs: 6, gain: 0.9 }),
    ...bars(['E5', 'E5'], 135, 95, { startMs: 6, gain: 0.5 }),
  ]),
  recipe('gameplay.timerExpired', 'message', 'The clock ran out', [
    woodKnock(115, 115, 0, 0.68),
    ...bells(['E5', 'D5', 'B4'], 145, 280, { startMs: 12, gain: 0.82 }),
    ...brasses(['D4', 'B3'], 180, 320, { startMs: 25, gain: 0.6 }),
  ]),
  recipe('gameplay.victory', 'reward', 'You won', [
    ...brasses(['D4', 'A4'], 0, 560, {
      startMs: 0,
      gain: 0.48,
      brightness: 0.75,
    }),
    ...bars(['D5', 'F#5', 'A5', 'D6'], 95, 220, { gain: 0.8 }),
    ...chimes(['F#5', 'A5', 'D6', 'F#6'], 105, 420, {
      startMs: 290,
      gain: 0.9,
    }),
    ...bells(['D6'], 0, 520, { startMs: 620, gain: 0.65 }),
  ]),
  recipe('gameplay.defeat', 'message', 'You lost', [
    ...brasses(['A3', 'F#3', 'D3'], 185, 340, { gain: 0.62, brightness: 0.52 }),
    ...softs(['A4', 'F#4', 'E4', 'D4'], 155, 290, { startMs: 15, gain: 0.72 }),
    cloth(86, 220, 820, { gain: 0.35 }),
  ]),
  recipe('gameplay.draw', 'message', 'The game is drawn', [
    ...bells(['D5', 'A5'], 120, 360, { gain: 0.78 }),
    ...softs(['E5'], 0, 380, { startMs: 200, gain: 0.52 }),
  ]),
  recipe('gameplay.scoreIncrease', 'play', 'Points are scored', [
    ...chimes(['D5', 'A5'], 62, 130, { gain: 0.82 }),
    ...plucks(['F#5'], 0, 90, { startMs: 62, gain: 0.45 }),
  ]),
  recipe('gameplay.combo', 'feedback', 'A combo builds', [
    ...chimes(['F#5', 'A5', 'D6'], 56, 175, { gain: 0.88 }),
    ...bars(['D5', 'A5'], 56, 110, { gain: 0.48 }),
  ]),
  recipe('gameplay.invalidMove', 'feedback', 'A move is not allowed', [
    woodKnock(115, 78, 0, 0.82),
    ...softs(['E4', 'D4'], 62, 105, { startMs: 14, gain: 0.68 }),
  ]),
];

const CHESS: readonly Recipe[] = [
  recipe('chess.move', 'play', 'A piece moves to an empty square', [
    woodKnock(210, 68, 0, 0.92),
    cloth(118, 62, 760, { gain: 0.55 }),
  ]),
  recipe('chess.capture', 'play', 'A piece takes another', [
    woodKnock(155, 96, 0, 1.0),
    cloth(88, 105, 940, { gain: 0.72 }),
    key(260, 40, 6, 0.42),
  ]),
  recipe('chess.check', 'feedback', 'A move gives check', [
    woodKnock(190, 65, 0, 0.55),
    ...bells(['E5', 'B5'], 85, 165, { startMs: 35, gain: 0.82 }),
    ...brasses(['E4'], 0, 210, { startMs: 35, gain: 0.42, brightness: 0.65 }),
  ]),
  recipe('chess.checkmate', 'message', 'A move delivers checkmate', [
    woodKnock(130, 110, 0, 0.9),
    cloth(82, 120, 900, { gain: 0.55 }),
    ...brasses(['D4', 'A4', 'D5'], 0, 420, {
      startMs: 70,
      gain: 0.65,
      brightness: 0.8,
    }),
    ...bells(['A5', 'D6'], 150, 420, { startMs: 130, gain: 0.85 }),
    ...chimes(['F#6'], 0, 380, { startMs: 310, gain: 0.55 }),
  ]),
  recipe('chess.stalemate', 'message', 'The game ends in stalemate', [
    woodKnock(155, 85, 0, 0.72),
    ...bells(['D5', 'A5'], 95, 340, { startMs: 55, gain: 0.72 }),
    ...softs(['E5'], 0, 380, { startMs: 150, gain: 0.58 }),
  ]),
  recipe('chess.castle', 'play', 'The king and rook castle', [
    woodKnock(215, 58, 0, 0.88),
    cloth(120, 52, 760, { gain: 0.48 }),
    woodKnock(178, 66, 115, 0.92),
    cloth(105, 58, 760, { atMs: 115, gain: 0.52 }),
  ]),
  recipe('chess.promote', 'feedback', 'A pawn promotes', [
    woodKnock(210, 56, 0, 0.65),
    ...chimes(['D5', 'F#5', 'A5', 'D6'], 58, 185, { startMs: 28, gain: 0.85 }),
    ...bars(['D5', 'A5'], 70, 140, { startMs: 28, gain: 0.45 }),
  ]),
  recipe('chess.illegal', 'feedback', 'A move is not allowed', [
    woodKnock(110, 82, 0, 0.78),
    ...softs(['E4', 'D4'], 65, 110, { startMs: 15, gain: 0.7 }),
  ]),
  recipe('chess.gameEnd', 'message', 'The game ends', [
    woodKnock(135, 100, 0, 0.55),
    ...bells(['A4', 'D5'], 135, 360, { startMs: 35, gain: 0.82 }),
    ...softs(['D4', 'A4'], 0, 340, { startMs: 165, gain: 0.5 }),
  ]),
];

const PUZZLES: readonly Recipe[] = [
  {
    id: 'gameplay.puzzleCorrect',
    layer: 'play',
    tags: ['puzzle', 'correct'],
    usage: 'A puzzle move is right and the line continues',
    parts: [
      ...plucks(['F#5', 'A5'], 48, 105, { gain: 0.85 }),
      ...chimes(['A5'], 0, 130, { startMs: 48, gain: 0.5 }),
    ],
  },
  {
    id: 'gameplay.puzzleWrong',
    layer: 'feedback',
    tags: ['puzzle', 'wrong'],
    usage: 'A puzzle move is wrong',
    parts: [
      woodKnock(130, 75, 0, 0.72),
      ...softs(['F#4', 'D4'], 88, 145, { startMs: 12, gain: 0.78 }),
    ],
  },
  {
    id: 'gameplay.puzzleSolved',
    layer: 'reward',
    tags: ['puzzle', 'solved', 'stinger'],
    usage: 'A puzzle is solved',
    parts: [
      ...bars(['D5', 'F#5', 'A5', 'D6'], 78, 190, { gain: 0.78 }),
      ...chimes(['A5', 'D6', 'F#6'], 95, 340, { startMs: 210, gain: 0.88 }),
      ...brasses(['D4', 'A4'], 0, 420, { startMs: 160, gain: 0.36 }),
    ],
  },
  {
    id: 'gameplay.packCompleted',
    layer: 'reward',
    tags: ['puzzle', 'pack', 'solved', 'stinger'],
    usage: 'Every puzzle in a pack is solved',
    parts: [
      ...brasses(['D4', 'A4'], 0, 680, {
        startMs: 0,
        gain: 0.46,
        brightness: 0.75,
      }),
      ...bars(['D5', 'E5', 'F#5', 'A5', 'B5', 'D6'], 82, 220, {
        startMs: 10,
        gain: 0.75,
      }),
      ...chimes(['D5', 'F#5', 'A5', 'D6', 'F#6'], 105, 520, {
        startMs: 420,
        gain: 0.92,
      }),
      ...brasses(['D4', 'F#4', 'A4', 'D5'], 0, 720, {
        startMs: 560,
        gain: 0.55,
        brightness: 0.82,
      }),
      ...bells(['A5', 'D6'], 90, 620, { startMs: 680, gain: 0.78 }),
    ],
  },
  {
    id: 'gameplay.puzzleHint',
    layer: 'play',
    tags: ['puzzle', 'hint'],
    usage: 'A hint reveals the next idea',
    parts: [
      ...chimes(['E5', 'A5'], 75, 145, { gain: 0.82, brightness: 0.78 }),
      ...plucks(['D5'], 0, 95, { startMs: 0, gain: 0.45 }),
    ],
  },
  {
    id: 'gameplay.ratingGain',
    layer: 'message',
    tags: ['rating', 'gain'],
    usage: 'A completed puzzle raises the rating',
    parts: [
      ...chimes(['A5', 'B5', 'D6'], 78, 250, { gain: 0.88 }),
      ...bars(['D5', 'A5'], 78, 160, { gain: 0.45 }),
    ],
  },
  {
    id: 'gameplay.ratingLoss',
    layer: 'message',
    tags: ['rating', 'loss'],
    usage: 'A completed puzzle lowers the rating',
    parts: [
      ...softs(['D5', 'B4', 'A4'], 115, 220, { gain: 0.82 }),
      cloth(105, 130, 780, { atMs: 0, gain: 0.35 }),
    ],
  },
  {
    id: 'gameplay.resign',
    layer: 'message',
    tags: ['lifecycle', 'resign'],
    usage: 'A player resigns the game',
    parts: [
      woodKnock(130, 92, 0, 0.65),
      ...softs(['A4', 'F#4', 'D4'], 135, 240, { startMs: 35, gain: 0.78 }),
      ...brasses(['D3'], 0, 320, { startMs: 95, gain: 0.42, brightness: 0.48 }),
    ],
  },
  {
    id: 'gameplay.drawOffer',
    layer: 'message',
    tags: ['lifecycle', 'draw'],
    usage: 'A draw is offered or answered',
    parts: [
      ...bars(['D5', 'E5', 'A5'], 95, 175, { gain: 0.8 }),
      ...plucks(['D5'], 0, 120, { startMs: 0, gain: 0.45 }),
    ],
  },
  {
    id: 'gameplay.rematch',
    layer: 'message',
    tags: ['lifecycle', 'rematch'],
    usage: 'A rematch is offered or accepted',
    parts: [
      ...chimes(['E5', 'A5', 'D6'], 72, 185, { gain: 0.85 }),
      ...bars(['E5', 'A5'], 72, 125, { gain: 0.48 }),
    ],
  },
  {
    id: 'multiplayer.searching',
    layer: 'control',
    tags: ['lifecycle', 'matchmaking'],
    usage: 'Searching for an opponent begins',
    parts: [...plucks(['A4', 'E5'], 95, 120, { gain: 0.82, brightness: 0.75 })],
  },
];

const MUSIC: readonly Recipe[] = [
  {
    id: 'music.battleshipOcean',
    layer: 'music',
    tags: ['music', 'battleship', 'ocean', 'ambience'],
    usage: 'Looping ambient naval soundtrack during Battleship setup and play',
    parts: [
      {
        atMs: 0,
        gain: 1,
        voice: {
          kind: 'oceanMusic',
          durationMs: 16000,
        },
      },
    ],
  },
];

export const PLAY_RECIPES: readonly Recipe[] = [
  ...MISC,
  ...COMMERCE,
  ...GAMEPLAY,
  ...PUZZLES,
  ...CHESS,
  ...MUSIC,
];
