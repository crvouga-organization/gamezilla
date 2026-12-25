import type {
  GameRules,
  GameSide,
} from '@platform/turn-game-shared/game-rules';

export type HintedTurn = {
  readonly what: string;
  readonly position: string;
  readonly hand?: string;
  readonly forced?: true;
};

type LaterTurn = Omit<HintedTurn, 'position'> &
  ({ readonly position: string } | { readonly played: readonly string[] });

const ZOO_THEN_A_PASS = ['play:g8Z.h8O.i8O', 'pass'];
const EVERYDAY_RACK = '0,17,36,47,53,70,80';
const RACK_WITH_A_BLANK = '0,17,36,47,53,70,98';
const RACK_WITHOUT_VOWELS = '11,12,67,90,91,92,93';

const TURNS: Readonly<Record<string, readonly LaterTurn[]>> = {
  chess: [
    {
      what: 'a checkmate in one',
      position:
        'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
    },
    {
      what: 'a piece in danger',
      position:
        'rnbqkb1r/pppp1ppp/5n2/4p3/4P1Q1/8/PPPP1PPP/RNB1KBNR w KQkq - 2 3',
    },
    {
      what: 'the only legal move',
      position: '7k/8/8/8/8/8/6q1/7K w - - 0 1',
      forced: true,
    },
  ],
  'connect-four': [
    { what: 'an opening reply', position: 'c4:2:c91:2,0,3,0' },
    { what: 'a win in one', position: 'c4:2:c91:2,0,3,0,4,0' },
    { what: 'a pop to weigh', position: 'c4:2:p71:2,0,0,1,1,4,3,3,3,5,2,6' },
  ],
  battleship: [
    {
      what: 'a hit to follow up',
      position: 'bs:2:streak:streak/single/a1:hit',
    },
    {
      what: 'a salvo with shots behind it',
      position:
        'bs:3:salvo:salvo/salvo/a1:hit+b1:hit+c1:miss+d1:miss+e1:miss,salvo/salvo/a1:miss+b1:miss+c1:miss+d1:miss+e1:miss',
    },
  ],
  quoridor: [
    {
      what: 'a race near the goal',
      position: 'quoridor:1:classic:e2,d9,e3,d8,e4,d7,e5,d6,e6,d5,e7,d4,e8,d3',
    },
    {
      what: 'a wall on the board',
      position: 'quoridor:1:classic:e2,e8,e3,e7,e4h,e6',
    },
  ],
  'quoridor-hill': [
    {
      what: 'the hill within reach',
      position: 'quoridor:1:hill:e2,b5,e8,h5,e3,c5,e7,g5',
    },
  ],
  'word-tiles': [
    {
      what: 'a word to join',
      played: ZOO_THEN_A_PASS,
      hand: EVERYDAY_RACK,
    },
    {
      what: 'a rack with a blank',
      played: ZOO_THEN_A_PASS,
      hand: RACK_WITH_A_BLANK,
    },
    {
      what: 'a rack that makes no word',
      played: [],
      hand: RACK_WITHOUT_VOWELS,
    },
  ],
};

export type VariantChoice = { readonly encoded: readonly string[] };

export function hintedTurns(
  rules: GameRules,
  choices: readonly VariantChoice[]
): readonly HintedTurn[] {
  const initial = rules.initial();
  const variants = choices.flatMap(({ encoded }) =>
    encoded.flatMap((choice) => {
      const position = rules.configuration?.apply(initial, choice) ?? initial;
      return position === initial
        ? []
        : [{ what: `the opening with ${choice}`, position }];
    })
  );
  return [
    { what: 'the opening', position: initial },
    ...variants,
    ...(TURNS[rules.id] ?? []).map((turn) => ({
      ...turn,
      position:
        'position' in turn
          ? turn.position
          : rules.replay(turn.played, turn.played.length),
    })),
  ];
}

export function dealtHand(
  rules: GameRules,
  position: string,
  side: GameSide
): string | null {
  const hands = rules.hands;
  return hands === undefined
    ? null
    : hands.hand(
        hands.deal(position, () => 0.37),
        side
      );
}
