import { heartsTable } from './hearts-tables';

export const HEARTS_BROKEN_TABLE = heartsTable(
  {
    white: '2C 3C 4C 5C 6C AD KD QD AH KH QH JH TH',
    black: 'AC 2D 3D 4D 8D 2S 3S 4S 5S 6S 3H 4H 5H',
    red: '7C 8C 9C 5D 6D 7D 9D TD JD 7S 8S 6H 7H',
    blue: 'TC JC QC KC 9S TS JS QS KS AS 2H 8H 9H',
  },
  '2C AC 7C TC 2D 5D 9S AD KD 3D 6D 2H QD 4D 7D TS',
  { 'south leads fifth': 17 }
);

export const HEARTS_UNBROKEN_TABLE = heartsTable(
  {
    white: '2C 3C 4C 5C 6C AD KD QD AH KH QH JH TH',
    black: 'AC 2D QS 2S 3S 4S 5S 6S 7S 3H 4H 5H 6H',
    red: '7C 8C 9C 3D 4D 5D 6D 7D 8D 8S 9S 7H 8H',
    blue: 'TC JC QC KC 9D TD JD TS JS KS AS 2H 9H',
  },
  '2C AC 7C TC 2D 3D 9D AD KD QS 4D TD QD 2S 5D JD',
  { 'south leads fifth': 17 }
);

export const SOUTH_HEARTS_TABLE = heartsTable(
  {
    white: '2C AD KD QD 5H 6H 7H 8H 9H TH JH QH KH',
    black: 'AC 2D QS 2S 3S 4S 5S 6S 7S 2H 3H 4H AH',
    red: '3C 4C 5C 6C 7C 8C 3D 4D 5D 6D 7D 8S 9S',
    blue: '9C TC JC QC KC 8D 9D TD JD TS JS KS AS',
  },
  '2C AC 3C 9C 2D 3D 8D AD KD QS 4D 9D QD 2S 5D TD',
  { 'south leads fifth': 17 }
);

export const SOUTH_SIXTEEN_TABLE = heartsTable(
  {
    white: '2C 3S 4S 5S 6S 7S 8S 9S TS JS QS KS AS',
    black: '3C 3D 4D 5D 6D 7D 8D 2H 3H 4H 5H 6H 7H',
    red: '4C 5C 6C 7C 8C 9C TC JC QC KC AC 2S 2D',
    blue: '9D TD JD QD KD AD 8H 9H TH JH QH KH AH',
  },
  [
    '2C 3C AC 9D',
    '4C TD 3S 3D',
    '5C JD 4S 4D',
    '6C QD 5S 5D',
    '7C KD 6S 6D',
    '8C AD 7S 7D',
    '9C 8H 8S 2H',
    'TC 9H 9S 3H',
    'JC TH TS 4H',
    'QC JH JS 5H',
    'KC QH KS 6H',
    '2S KH QS 7H',
    'AS 8D 2D',
  ].join(' '),
  { 'last card': 52 }
);

export const NORTH_MOON_TABLE = heartsTable(
  {
    white: '2D 3D 4D 5D 6D 7D 8D 9D TD JD QD KD AD',
    black: '2S 3S 4S 5S 6S 7S 8S 9S TS JS QS KS AS',
    red: '2C 3C 4C 5C 6C 7C 8C 9C TC JC QC KC AC',
    blue: '2H 3H 4H 5H 6H 7H 8H 9H TH JH QH KH AH',
  },
  [
    '2C 2H 2D 2S',
    '3C 3H 3D 3S',
    '4C 4H 4D 4S',
    '5C 5H 5D 5S',
    '6C 6H 6D 6S',
    '7C 7H 7D 7S',
    '8C 8H 8D 8S',
    '9C 9H 9D 9S',
    'TC TH TD TS',
    'JC JH JD JS',
    'QC QH QD QS',
    'KC KH KD KS',
    'AC AH AD',
  ].join(' '),
  { 'last card': 52 }
);

export const NORTH_TWENTY_FIVE_TABLE = heartsTable(
  {
    white: '2C QS 3H 4D 5D 6D 7D 8D 9D TD JD QD KD',
    black: '2H 2S 3S 4S 5S 6S 7S 8S 9S TS JS KS AS',
    red: '3C 4C 5C 6C 7C 8C 9C TC JC QC KC AC 2D',
    blue: '3D AD 4H 5H 6H 7H 8H 9H TH JH QH KH AH',
  },
  [
    '2C 2S AC 3D',
    '3C 4H QS 3S',
    '4C 5H 3H 4S',
    '5C 6H 4D 5S',
    '6C 7H 5D 6S',
    '7C 8H 6D 7S',
    '8C 9H 7D 8S',
    '9C TH 8D 9S',
    'TC JH 9D TS',
    'JC QH TD JS',
    'QC KH JD KS',
    'KC AH QD AS',
    '2D AD KD',
  ].join(' '),
  { 'last card': 52 }
);
