import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';

type OutcomeTable = {
  readonly seats: readonly GameSide[];
  readonly outcomes: readonly string[];
};

export const FOUR_SEAT_OUTCOMES: readonly string[] = [
  'white',
  'black',
  'red',
  'blue',
  'white,black',
  'white,red',
  'white,blue',
  'black,red',
  'black,blue',
  'red,blue',
  'white,black,red',
  'white,black,blue',
  'white,red,blue',
  'black,red,blue',
  'draw',
];

export const OUTCOME_TABLES: readonly OutcomeTable[] = [
  { seats: ['white', 'black'], outcomes: ['white', 'black', 'draw'] },
  {
    seats: ['white', 'black', 'red'],
    outcomes: [
      'white',
      'black',
      'red',
      'white,black',
      'white,red',
      'black,red',
      'draw',
    ],
  },
  { seats: ['white', 'black', 'red', 'blue'], outcomes: FOUR_SEAT_OUTCOMES },
];

export const MALFORMED_OUTCOMES: readonly string[] = [
  '',
  ',',
  'white,',
  ',white',
  ' white',
  'White',
  'green',
  'white,green',
  'white, black',
  'white;black',
  'white,white',
  'white,black,black',
  'black,white',
  'red,white,black',
  'white,black,red,blue',
  'draw,white',
];
