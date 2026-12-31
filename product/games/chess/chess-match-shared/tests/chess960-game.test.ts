import { expect, setDefaultTimeout, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import type { GameRecordMetadata } from '@platform/turn-game-shared/game-rules';
import { createHarnessIds } from '@platform/uuid-shared/seeded-create-id';
import { chooseChessAction } from '@product/chess-match-shared/automated-move';
import {
  chessBots,
  chessGameRecord,
  chessPositionDraw,
  chessRules,
  chessRulesOf,
} from '@product/chess-match-shared/chess-rules';
import { line960 } from '@product/chess-rules-shared/chess960';
import {
  chess960Fen,
  chess960Initial,
  chess960Start,
} from '@product/chess-rules-shared/chess960-position';
import { readNotation } from '@product/chess-rules-shared/notation';
import fc from 'fast-check';

setDefaultTimeout(60_000);

const start = fc.integer({ min: 0, max: 959 });
const picks = fc.array(
  fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true }),
  { maxLength: 60 }
);

type Step = {
  readonly action: string;
  readonly position: string;
  readonly history: string;
  readonly label: string;
  readonly winner: unknown;
};

function playedFrom(seed: number, drawn: readonly number[]) {
  const initial = chess960Initial(seed);
  const actions: string[] = [];
  const steps: Step[] = [];
  let position = initial;
  for (const pick of drawn) {
    const legal = chessRules.legal(position);
    const castles = legal.filter((action) =>
      line960(chess960Fen(position), [])?.castles.some(
        ({ uci }) => uci === action
      )
    );
    const from = pick > 0.5 && castles.length > 0 ? castles : legal;
    const action = present(from[Math.floor(pick * from.length)], position);
    const played = present(
      chessRules.play(position, action, '', actions),
      `${action} in ${position}`
    );
    const { history, label, winner } = played;
    actions.push(action);
    steps.push({ action, position: played.position, history, label, winner });
    position = played.position;
    if (winner !== null) break;
  }
  return { initial, actions, steps, position };
}

const RESULTS = new Map<unknown, string | null>([
  ['white', 'w'],
  ['black', 'b'],
  ['draw', 'draw'],
  [null, null],
]);

test('a Chess960 game agrees with the reference rules on every move, name and ending', () => {
  assertProperty(
    'the match rules and the independent reference play the same Chess960 game',
    fc.property(start, picks, (seed, drawn) => {
      const { initial, actions, steps } = playedFrom(seed, drawn);
      const reference = present(
        line960(chess960Fen(initial), actions),
        'the reference game'
      );
      expect(steps.map(({ action, label }) => [action, label])).toEqual(
        reference.moves.map(({ uci, san }) => [uci, san])
      );
      const last = steps.at(-1);
      if (last === undefined) return;
      expect(chess960Fen(last.position)).toBe(reference.fen);
      expect(chess960Start(last.position)).toBe(seed);
      expect(RESULTS.get(last.winner)).toBe(reference.result);
    })
  );
});

test('a Chess960 game replays, reads back and refuses every other game’s history', () => {
  assertProperty(
    'Chess960 replay, stored moves and tampering',
    fc.property(start, picks, (seed, drawn) => {
      const { initial, actions, steps, position } = playedFrom(seed, drawn);
      expect(chessRules.recognizes(position)).toBe(true);
      expect(chessRules.replay(actions, 0, position)).toBe(initial);
      for (const [ply, step] of steps.entries())
        expect(chessRules.replay(actions, ply + 1, position)).toBe(
          step.position
        );
      const last = steps.at(-1);
      if (last === undefined) return;
      const moves = chessRules.moves(position, '', actions);
      expect(moves.map((move) => move.after)).toEqual(
        steps.map((step) => step.position)
      );
      expect(moves[0]?.before).toBe(initial);
      expect(chessRules.moves(position, last.history, [])).toEqual(moves);
      const other = position.replace(/960:\d+$/, `960:${(seed + 1) % 960}`);
      expect(() => {
        if (chessRules.replay(actions, actions.length, other) !== other)
          throw new Error('another game');
      }).toThrow();
      expect(() => chessRules.moves(other, '', actions)).toThrow();
      expect(() => chessRules.moves(other, last.history, [])).toThrow();
      expect(chessRules.play(other, 'a7a6', '', actions)).toBeNull();
      expect(chessRules.play(other, 'a7a6', last.history, [])).toBeNull();
    })
  );
});

test('only legal actions are accepted, whatever a client sends', () => {
  const square = fc
    .tuple(fc.constantFrom(...'abcdefgh'), fc.constantFrom(...'12345678'))
    .map((parts) => parts.join(''));
  const sent = fc
    .tuple(square, square, fc.constantFrom('', 'q', 'n', 'k', ' '))
    .map((parts) => parts.join(''));
  assertProperty(
    'Chess960 authority',
    fc.property(start, picks, fc.array(sent), (seed, drawn, strangers) => {
      const { actions, position } = playedFrom(seed, drawn);
      const legal = chessRules.legal(position);
      for (const action of [...strangers, '', 'O-O', 'e1g1x'])
        expect(chessRules.play(position, action, '', actions) !== null).toBe(
          legal.includes(action)
        );
    })
  );
});

const STANDARD = chessRules.initial();
const CASTLE_READY =
  'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w HAha - 0 9 960:518';

test('a castle is the king taking its own rook in Chess960 and a two-square step in standard chess', () => {
  expect(chessRules.recognizes(CASTLE_READY)).toBe(true);
  const standard = CASTLE_READY.replace(' HAha', ' KQkq').slice(0, -8);
  expect(chessRules.recognizes(standard)).toBe(true);
  const castled = (position: string, action: string) =>
    chessRules.play(position, action, '', [])?.label ?? null;
  expect(castled(CASTLE_READY, 'e1h1')).toBe('O-O');
  expect(castled(CASTLE_READY, 'e1a1')).toBe('O-O-O');
  expect(castled(CASTLE_READY, 'e1g1')).toBeNull();
  expect(castled(CASTLE_READY, 'e1c1')).toBeNull();
  expect(castled(standard, 'e1g1')).toBe('O-O');
  expect(castled(standard, 'e1h1')).toBeNull();
  expect(castled(standard, 'e1a1')).toBeNull();
});

const HOME = 'R3K2R w HA - 0 9 960:518';
const CORNERED = 'rRK4R w HB - 0 9 960:249';
test.each([
  ['nothing is attacked', `8/8/${HOME}`, 'O-O', 'O-O-O'],
  ['the king is in check', `4r3/8/${HOME}`, null, null],
  ['the king would cross an attack', `5r2/8/${HOME}`, null, 'O-O-O'],
  ['the king would land in check', `6r1/8/${HOME}`, null, 'O-O-O'],
  ['only the rook crosses an attack', `1r6/8/${HOME}`, 'O-O', 'O-O-O'],
  ['the rook uncovers a check', `8/8/${CORNERED}`, 'O-O', null],
])('castling in Chess960 when %s', (_, rest, short, long) => {
  const position = `4k3/8/8/8/8/${rest}`;
  expect(chessRules.recognizes(position)).toBe(true);
  const king = position.includes('960:249') ? 'c1' : 'e1';
  const label = (action: string) =>
    chessRules.play(position, action, '', [])?.label ?? null;
  expect(label(`${king}h1`)).toBe(short);
  expect(label(king === 'c1' ? 'c1b1' : 'e1a1')).toBe(long);
});

test.each([
  ['a start number out of range', '960:518', '960:960'],
  ['a start number with a leading zero', '960:518', '960:0518'],
  ['no start number', ' 960:518', ''],
  ['words after the start number', '960:518', '960:518 x'],
  ['standard rights', 'HAha', 'KQkq'],
  ['rights in another order', 'HAha', 'AHha'],
  ['a right for a rook that is not there', 'HAha', 'GAha'],
  ['a start whose king stands elsewhere', '960:518', '960:0'],
  ['a king that already moved', '/R3K2R', '/R2K3R'],
  ['another board on move one', '- 0 9', '- 0 1'],
  ['a rook that already moved', '/R3K2R', '/R3K1R1'],
])('a Chess960 position with %s is not recognized', (_, from, to) => {
  expect(CASTLE_READY).toContain(from);
  const tampered = CASTLE_READY.replace(from, to);
  expect(chessRules.recognizes(tampered)).toBe(false);
  expect(chessRules.legal(tampered)).toEqual([]);
  expect(chessRules.play(tampered, 'a2a3', '', [])).toBeNull();
});

test('a table picks the rules before the first move and never after it', () => {
  const setup = present(chessRules.configuration, 'chess configuration');
  const chosen = present(setup.apply(STANDARD, 'chess960', 'table'), 'a start');
  expect(chess960Start(chosen)).not.toBeNull();
  expect(setup.apply(STANDARD, 'chess960', 'table')).toBe(chosen);
  expect(setup.apply(chosen, 'chess960', 'another table')).toBe(chosen);
  expect(setup.apply(chosen, 'standard')).toBe(STANDARD);
  expect(setup.apply(STANDARD, 'atomic')).toBeNull();
  for (const position of [STANDARD, chosen]) {
    const action = present(chessRules.legal(position)[0], 'an opening move');
    const moved = present(chessRules.play(position, action, '', []), action);
    for (const choice of ['standard', 'chess960'])
      expect(setup.apply(moved.position, choice, 'table')).toBeNull();
  }
});

test('different tables get different starts, and every start can be drawn', () => {
  const setup = present(chessRules.configuration, 'chess configuration');
  const drawn = new Set<number | null>();
  for (let table = 0; table < 20_000; table++)
    drawn.add(
      chess960Start(setup.apply(STANDARD, 'chess960', `table-${table}`) ?? '')
    );
  expect(drawn.size).toBe(960);
  expect(drawn.has(null)).toBe(false);
});

test('a rematch keeps the variant and deals a new start, and a standard rematch stays standard', () => {
  const setup = present(chessRules.configuration, 'chess configuration');
  const { initial, position } = playedFrom(77, [0.1, 0.2, 0.3, 0.4]);
  expect(setup.restart(initial)).toBe(initial);
  const next = setup.restart(position);
  expect(chess960Start(next)).not.toBeNull();
  expect(next).toBe(chess960Initial(chess960Start(next) ?? 0));
  expect(next).not.toBe(initial);
  expect(setup.restart(STANDARD)).toBe(STANDARD);
  const moved = present(chessRules.play(STANDARD, 'e2e4', '', []), 'e4');
  expect(setup.restart(moved.position)).toBe(STANDARD);
});

const ONLY_CASTLE = 'k7/8/b7/8/4n3/7p/7P/6KR w H - 0 40 960:0';

test('a player whose only legal move is to castle is not in stalemate', () => {
  expect(chessRules.recognizes(ONLY_CASTLE)).toBe(true);
  expect(chessRules.legal(ONLY_CASTLE)).toEqual(['g1h1']);
  expect(chessPositionDraw(ONLY_CASTLE)).toBeNull();
  for (const difficulty of chessBots.difficulties)
    expect(chessBots.choose(ONLY_CASTLE, difficulty, () => 0.5, null)).toBe(
      'g1h1'
    );
  expect(chessRules.play(ONLY_CASTLE, 'g1h1', '', [])).toMatchObject({
    label: 'O-O',
    winner: null,
  });
  const lost = ONLY_CASTLE.replace(' H ', ' - ');
  expect(chessRules.legal(lost)).toEqual([]);
  expect(chessPositionDraw(lost)).toBe('stalemate');
});

test('every computer level answers any Chess960 position with a legal move', () => {
  for (let seed = 0; seed < 960; seed += 137) {
    const random = createHarnessIds(seed + 1).random;
    const { position, steps } = playedFrom(seed, [0.9, 0.9, 0.7, 0.3, 0.6]);
    if (steps.at(-1)?.winner !== null) continue;
    const legal = chessRules.legal(position);
    for (const difficulty of chessBots.difficulties)
      expect(legal).toContain(
        chessBots.choose(position, difficulty, random, null) ?? 'no move'
      );
    expect(legal).toContain(chooseChessAction(position, random) ?? 'no move');
  }
});

const METADATA: GameRecordMetadata = {
  outcome: 'white',
  reason: 'resignation',
  mode: 'space',
  participants: [
    { name: 'Ada', rating: null },
    { name: 'Bo', rating: null },
  ],
  timeControl: null,
};

test('an exported Chess960 game names its variant and start and opens in Study again', () => {
  const { initial, actions, steps, position } = playedFrom(
    3,
    [0.6, 0.6, 0.1, 0.2, 0.3]
  );
  const history = present(steps.at(-1), 'a move').history;
  const turnTimes = actions.map((_, ply) => ({
    side: ply % 2 === 0 ? ('white' as const) : ('black' as const),
    remainingMs: 300_000 - ply * 1000,
    spentMs: 1000,
  }));
  for (const metadata of [METADATA, { ...METADATA, turnTimes }]) {
    const pgn = chessGameRecord(position, history, metadata);
    expect(pgn).toContain('[Variant "Chess960"]');
    expect(pgn).toContain(`[FEN "${chess960Fen(initial)}"]`);
    expect(pgn).toContain('[White "Ada"]');
    expect(pgn).toEndWith(' 1-0');
    expect(readNotation(pgn, 20)).toEqual({
      variant: 'Chess960',
      position: chess960Fen(initial),
      actions,
    });
  }
});

function storedAfter(actions: readonly string[]) {
  let position = chess960Initial(405);
  let history = '';
  for (const [ply, action] of actions.entries()) {
    const played = present(
      chessRules.play(position, action, '', actions.slice(0, ply)),
      action
    );
    ({ position, history } = played);
  }
  return { position, history };
}

const OPENING = ['e2e4', 'e7e5', 'e1d3', 'e8d6', 'f1e3', 'f8e6', 'g1h1'];

test('a stored game reads the same after another game was played', () => {
  const { position, history } = storedAfter(OPENING);
  const kept = chessRules.moves(position, history, OPENING);
  storedAfter(['a2a3']);
  expect(chessRules.moves(position, history, OPENING)).toEqual(kept);
  storedAfter(['a2a3']);
  expect(chessRules.moves(position, history, [])).toEqual(kept);
  storedAfter(['a2a3']);
  expect(chessRules.play(position, 'g8h8', history, OPENING)?.label).toBe(
    'O-O'
  );
  expect(kept.at(-1)).toMatchObject({ action: 'g1h1', label: 'O-O' });
});

test('a stored game whose moves, record or ending were altered is refused', () => {
  const { position, history } = storedAfter(OPENING);
  const refused = (text: string, actions: readonly string[] = []) => {
    storedAfter(['a2a3']);
    expect(() => chessRules.moves(position, text, actions)).toThrow();
    storedAfter(['a2a3']);
    expect(chessRules.play(position, 'g8h8', text, actions)).toBeNull();
  };
  refused(history, [...OPENING.slice(0, -1), 'h2h3']);
  refused(history, OPENING.slice(0, -1));
  refused(history.replace('O-O', 'O-O-O'));
  refused(history.replace('1. e4', '1. e5'));
  refused(`${history} `);
  refused(history.replace(/\[FEN "[^"]+"\]/, '[FEN "none"]'));
});

test('a replay cannot ask for a move the game does not have', () => {
  const { position } = storedAfter(OPENING);
  for (const ply of [-1, 0.5, OPENING.length + 1])
    expect(() => chessRules.replay(OPENING, ply, position)).toThrow();
});

test.each([
  {
    reason: 'checkmate',
    winner: 'white',
    position: '6k1/5ppp/8/8/8/8/8/R3K3 w A - 0 30 960:518',
    action: 'a1a8',
    label: 'Ra8#',
  },
  {
    reason: 'checkmate',
    winner: 'black',
    position: 'r3k3/8/8/8/8/8/5PPP/6K1 b a - 0 30 960:518',
    action: 'a8a1',
    label: 'Ra1#',
  },
  {
    reason: 'stalemate',
    winner: 'draw',
    position: '7k/8/6K1/8/8/8/8/5Q2 w - - 0 60 960:518',
    action: 'f1f7',
    label: 'Qf7',
  },
])(
  'a Chess960 game ends by $reason: $winner',
  ({ position, action, ...end }) => {
    const played = chessRules.play(position, action, '', []);
    expect(played).toMatchObject(end);
    const over = present(played, 'the last move');
    for (const difficulty of chessBots.difficulties)
      expect(
        chessBots.choose(over.position, difficulty, () => 0.5, null)
      ).toBeNull();
  }
);

test('nothing is played on in a drawn game', () => {
  const position = '4k3/8/8/8/8/8/8/R3K3 w A - 100 90 960:518';
  expect(chessRules.play(position, 'a1a2', '', [])).toBeNull();
  expect(chessRulesOf(position)).toBe('chess960');
  expect(chessRulesOf(STANDARD)).toBe('standard');
});
