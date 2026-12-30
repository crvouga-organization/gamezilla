import { heartsTable } from './hearts-tables';

export const TRICK_TABLE = heartsTable(
  {
    white: '2C 3C 4C 5C 2D 3D 4D 2S 3S 4S 2H 3H 4H',
    black: '9C AD KD QD JD KS JS TS AH KH QH JH TH',
    red: 'KC AC TC 8C 7C 6C 5D 6D 7D 5S 6S 7S 5H',
    blue: 'JC QC 8D 9D TD 8S 9S QS AS 6H 7H 8H 9H',
  },
  '2C',
  { passed: 1, 'south led': 2 }
);

export const NORTH_TWO_TABLE = heartsTable(
  {
    white: '4C 5C 6C 7C 5D 6D 7D 5S 6S 7S 6H 7H 8H',
    black: '8C 9C TC 8D 9D TD JD 8S 9S TS 9H TH JH',
    red: '2C 3C AC 2D 3D 4D 2S 3S 4S 2H 3H 4H 5H',
    blue: 'JC QC KC QD KD AD JS QS KS AS QH KH AH',
  },
  '',
  { passed: 1 }
);

export const WEST_VOID_TABLE = heartsTable(
  {
    white: '2C 3C 4C 5C 2D 3D 4D 2S 3S 4S 2H 3H 4H',
    black: 'AD KD QD JD TD QS KS JS TS AH KH QH JH',
    red: '6C 7C 8C 9C TC 5D 6D 7D 5S 6S 7S 5H 6H',
    blue: 'JC QC KC AC 8D 9D 8S 9S AS 7H 8H 9H TH',
  },
  '2C',
  { 'south led': 2 }
);

export const WEST_HEARTS_TABLE = heartsTable(
  {
    white: '2C 3C 4C 5C 6C 2D 3D 4D 5D 2S 3S 4S 2H',
    black: 'QS 3H 4H 5H 6H 7H 8H 9H TH JH QH KH AH',
    red: '7C 8C 9C TC JC 6D 7D 8D 9D 5S 6S 7S 8S',
    blue: 'QC KC AC TD JD QD KD AD 9S TS JS KS AS',
  },
  '2C',
  { 'south led': 2 }
);

export const WEST_LEADS_SECOND_TABLE = heartsTable(
  {
    white: '2C 3C 4C 2D 3D 4D 2S 3S 4S 2H 3H 4H 5H',
    black: 'AC KC QC AD KD QD KS JS TS AH KH QH JH',
    red: '5C 6C 7C 8C 5D 6D 7D 5S 6S 7S 6H 7H 8H',
    blue: '9C TC JC 8D 9D TD JD 8S 9S QS AS 9H TH',
  },
  '2C AC 5C 9C KC',
  { 'west led second': 6 }
);

export const NORTH_LEADS_THIRD_TABLE = heartsTable(
  {
    white: '2C 4C 6C 7C 4D 5D 6D 5S 6S 7S 7H 8H 9H',
    black: '3C 8C 9C TC JC QC 7D 8D 9D 8S 9S TS TH',
    red: 'AC KC 5C 2D 3D 2S 3S 4S 2H 3H 4H 5H 6H',
    blue: 'TD JD QD KD AD JS QS KS AS JH QH KH AH',
  },
  '2C 3C AC TD KC JD 4C 8C 5C',
  { 'north led third': 10 }
);

export const WEST_LEADS_FOURTH_TABLE = heartsTable(
  {
    white: '2C 3C 4C JD 2D 3D 5D 2S 3S 4S 2H 3H 4H',
    black: 'AC KC QC TD 9D 8D JS TS 9S AH KH QH JH',
    red: '5C 6C 7C 8C KD AD QD 4D 6D 7D 5S 6S 7S',
    blue: '9C TC JC 8S QS KS AS 5H 6H 7H 8H 9H TH',
  },
  '2C AC 5C 9C KC 6C TC 3C QC 7C JC 4C TD KD AS',
  { 'west led fourth': 14, 'north and east played': 16 }
);
