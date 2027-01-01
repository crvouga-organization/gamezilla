import { describe, expect, test } from 'bun:test';
import { i18n } from '@lingui/core';
import {
  type MoveVerdict,
  sideReview,
} from '@platform/turn-game-shared/game-companion';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import {
  type ChessVerdict,
  reviewPhase,
} from '@product/chess-companion-shared/game-review';
import { chessTurnGame } from '@product/chess-game-shared/chess-game';
import { chessCompanion } from '../src/chess-companion';
import { chessStoryMoves } from '../src/chess-companion-demo.example';
import { praiseRemarks } from '../src/chess-live-praise';
import { slipRemarks } from '../src/chess-live-slips';
import { ChessReviewer } from '../src/chess-review-lines';

i18n.loadAndActivate({ locale: 'en', messages: {} });

const SCHOLARS_MATE = ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7'];

function readReview(
  actions: readonly string[],
  viewer: GameSide | null,
  from: number
): MoveVerdict[] {
  const reviewer = chessCompanion.review({
    moves: chessStoryMoves(actions),
    viewer,
    from,
  });
  const verdicts: MoveVerdict[] = [];
  for (let left = reviewer.total; left > 0; left -= 1) {
    const verdict = reviewer.next();
    if (verdict !== null) verdicts.push(verdict);
  }
  return verdicts;
}

const reviews = new Map<string, readonly MoveVerdict[]>();

function reviewed(
  actions: readonly string[],
  viewer: GameSide | null,
  from = 0
): readonly MoveVerdict[] {
  const key = JSON.stringify([actions, viewer, from]);
  const known = reviews.get(key);
  if (known !== undefined) return known;
  const verdicts = readReview(actions, viewer, from);
  reviews.set(key, verdicts);
  return verdicts;
}

const SLIP_PLY = 5;
const LIVE_WORDS = 100;
const REVIEW_WORDS = 130;

describe('the chess companion on a game', () => {
  test('names the mistake, the cost of it and the move that was better', () => {
    const slip = reviewed(SCHOLARS_MATE, 'black')[5];
    expect(slip?.grade).toBe('blunder');
    expect(slip?.mood).toBe('alarmed');
    expect(slip?.message).toContain('This walks into checkmate next move.');
    expect(slip?.message).toContain('4. Qxf7#');
    expect(slip?.better).not.toBeNull();
    expect(slip?.message).toContain(String(slip?.better?.label));
  });

  test("sees a chance in the opponent's mistake, and names no side to a watcher", () => {
    const [slip] = reviewed(SCHOLARS_MATE, 'white', SLIP_PLY);
    expect(slip?.ply).toBe(SLIP_PLY + 1);
    expect(slip?.mood).toBe('surprised');
    expect(slip?.message).toBe(
      'This walks into checkmate next move. One finish is 4. Qxf7#.'
    );
    const [watched] = reviewed(SCHOLARS_MATE, null, SLIP_PLY);
    expect(watched?.message).toContain('checkmate');
    expect(watched?.message).not.toContain('your');
  });

  test('a missed mate shows the winning line once and keeps quick live comments free of the answer', () => {
    const actions = ['f2f3', 'e7e5', 'g2g4', 'b8c6'];
    const [miss] = reviewed(actions, 'black', 3);
    expect(miss?.message).toContain('2... Qh4#');
    expect(miss?.message.split('Qh4#')).toHaveLength(2);
    const live = chessCompanion
      .review({
        moves: chessStoryMoves(SCHOLARS_MATE),
        viewer: 'white',
        from: SLIP_PLY,
        quick: true,
      })
      .next();
    expect(live?.grade).toBe('blunder');
    expect(live?.message).not.toContain('Qxf7#');
    for (const word of live?.remarks ?? []) {
      expect(word.lines.join(' ')).not.toContain('Qxf7#');
      expect(word.repeatLines?.join(' ') ?? '').not.toContain('Qxf7#');
    }
  });

  test('speaks of every move, never twice the same, and of the mate as a mate', () => {
    const verdicts = reviewed(SCHOLARS_MATE, 'white');
    expect(verdicts.map((verdict) => verdict.ply)).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
    const words = verdicts.map((verdict) => verdict.message);
    expect(words).not.toContain('');
    expect(new Set(words).size).toBe(words.length);
    for (const said of words)
      expect(said.length).toBeLessThanOrEqual(REVIEW_WORDS);
    expect(words.at(-1)).toBe('Checkmate. A clean finish.');
  });

  test('can look at the last two moves alone, under their own numbers', () => {
    const verdicts = reviewed(SCHOLARS_MATE, 'white', 5);
    expect(verdicts.map((verdict) => verdict.ply)).toEqual([6, 7]);
    expect(verdicts[0]?.side).toBe('black');
  });
});

describe('what is worth saying during a game', () => {
  test('a slip is a critique, and the same slip by the bot is a chance', () => {
    const own = reviewed(SCHOLARS_MATE, 'black')[5]?.remarks[0];
    expect(own).toMatchObject({ tone: 'critique', mood: 'alarmed' });
    const theirs = reviewed(SCHOLARS_MATE, 'white')[5]?.remarks[0];
    expect(theirs).toMatchObject({ tone: 'guide', topic: 'gift mate' });
  });

  test('an everyday move is worth no words', () => {
    const quiet = reviewed(['e2e4', 'e7e5', 'd2d3'], 'white');
    expect(quiet.at(-1)?.remarks).toEqual([]);
  });

  test('every line fits the bubble', () => {
    const positions = chessStoryMoves(SCHOLARS_MATE).map((move) => move.before);
    const said = [
      chessCompanion.greet({}),
      ...reviewed(SCHOLARS_MATE, 'white').flatMap(({ remarks }) => remarks),
      ...reviewed(SCHOLARS_MATE, 'black').flatMap(({ remarks }) => remarks),
      ...positions.flatMap((position) => [
        ...chessCompanion.watch(position),
        chessCompanion.outlook(position, 'white'),
        chessCompanion.outlook(position, 'black'),
      ]),
    ].flatMap(({ lines, repeatLines }) => [...lines, ...(repeatLines ?? [])]);
    expect(said.length).toBeGreaterThan(20);
    for (const line of said)
      expect(line.length).toBeLessThanOrEqual(LIVE_WORDS);
  });

  test('greets a habit from the last game by name', () => {
    const [plain] = chessCompanion.greet({}).lines;
    const reminded = chessCompanion.greet({ 'slip loose piece': 2 }).lines[0];
    expect(reminded).toContain('well guarded');
    expect(reminded).not.toBe(plain);
  });
});

describe('the chess companion on a finished game', () => {
  const story = (viewer: GameSide, outcome: 'won' | 'lost') =>
    chessCompanion.recap({
      id: 'game',
      viewer,
      outcome,
      verdicts: reviewed(SCHOLARS_MATE, viewer),
    });

  test('tells the loser where it turned and what to try', () => {
    const { message, mood } = story('black', 'lost');
    expect(mood).toBe('kind');
    expect(message).toContain('It turned on move 3, with Nf6.');
    expect(message).toContain('Next time: keep an escape square');
  });

  test('is glad for the winner', () => {
    const { message, mood } = story('white', 'won');
    expect(['pleased', 'delighted']).toContain(mood);
    expect(message).not.toContain('Next time: keep an escape square');
  });

  test('resigning with the better moves does not credit the opponent with sharper play', () => {
    const verdicts = reviewed(['e2e4', 'b7b5', 'f1b5', 'c8b7'], 'white');
    for (const id of ['a', 'b']) {
      const { message } = chessCompanion.recap({
        id,
        viewer: 'white',
        outcome: 'lost',
        verdicts,
      });
      expect(message).toMatch(/accurate moves|good play/);
    }
  });
});

describe('the chess companion on a position', () => {
  const beforeMate =
    'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';

  test('a hint starts with the idea, then the piece, then the move', () => {
    const hint = chessCompanion.suggest(beforeMate);
    expect(hint?.action).toBe('h5f7');
    expect(hint?.steps.map((step) => step.message)).toEqual([
      'Checkmate is on the board. Can you spot it? Look in the marked area: columns d to h, rows 1 to 5.',
      'Look at your queen on h5.',
      "Try Qxf7#. It's checkmate.",
    ]);
    expect(hint?.steps.map((step) => step.cells.length)).toEqual([25, 1, 2]);
    expect(hint?.steps.at(-1)?.cells).toEqual(['h5', 'f7']);
  });

  test('warns of a piece left to be taken, and is quiet when all is well', () => {
    const loose =
      'rnbqkb1r/pppp1ppp/5n2/4p1B1/3PP3/8/PPP2PPP/RN1QKBNR w KQkq - 0 3';
    expect(chessCompanion.watch(loose)).toEqual([]);
    expect(
      chessCompanion.watch('4k3/8/8/8/3r4/8/8/K2N4 w - - 0 1')[0]?.lines[0]
    ).toContain('Your knight on d1');
  });

  test('has nothing to suggest once the game is over', () => {
    expect(
      chessCompanion.suggest(
        'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4'
      )
    ).toBeNull();
  });
});

function verdictFixture(over: Partial<ChessVerdict>): ChessVerdict {
  return {
    side: 'white',
    grade: 'best',
    whiteShare: 0.55,
    shareBefore: 0.5,
    shareAfter: 0.55,
    retakes: false,
    opening: null,
    score: '+0.4',
    accuracy: 98,
    better: null,
    faults: [],
    merits: [],
    ...over,
  };
}

describe('calibrated chess feedback', () => {
  test('praises a non-recapture best move with a concrete positional merit', () => {
    const remarked = praiseRemarks(
      verdictFixture({
        grade: 'best',
        merits: [{ kind: 'develops', piece: 'n' }],
      })
    );
    expect(remarked.length).toBeGreaterThan(0);
    expect(remarked[0]).toMatchObject({ tone: 'praise', topic: 'strong' });
  });

  test('stays quiet on minor inaccuracies while catching critical inaccuracies', () => {
    expect(
      slipRemarks(
        verdictFixture({
          grade: 'inaccuracy',
          shareBefore: 0.55,
          shareAfter: 0.5,
          faults: [{ kind: 'moves again' }],
        })
      )
    ).toEqual([]);

    const blunderedPiece = slipRemarks(
      verdictFixture({
        grade: 'inaccuracy',
        shareBefore: 0.55,
        shareAfter: 0.4,
        faults: [
          {
            kind: 'loses piece',
            piece: 'n',
            square: 'c3',
            unguarded: true,
          },
        ],
      })
    );
    expect(blunderedPiece).toHaveLength(1);
    expect(blunderedPiece[0]?.topic).toBe('slip loose piece');
  });

  test('explains why a stronger review alternative mattered when concise', () => {
    const reviewer = new ChessReviewer('white');
    const comment = reviewer.comment(
      verdictFixture({
        grade: 'mistake',
        faults: [{ kind: 'loosens king' }],
        better: {
          uci: 'e1g1',
          san: 'O-O',
          merits: [{ kind: 'castles' }],
        },
      })
    );
    expect(comment).toContain('O-O was stronger: it gets the king to safety.');
    expect(comment.length).toBeLessThanOrEqual(REVIEW_WORDS);
  });
});

test('review phases use the position, including low-material setups before turn ten', () => {
  const start = chessTurnGame.rules.initial();
  expect(reviewPhase(start)).toBe('opening');
  expect(reviewPhase(start.replace(/ 1$/, ' 11'))).toBe('middlegame');
  expect(reviewPhase('7k/8/8/8/8/8/1p6/4K3 b - - 0 1')).toBe('endgame');
});

test('phase accuracy is side-specific and mate scores never enter centipawn averages', () => {
  const verdicts = reviewed(SCHOLARS_MATE, 'white');
  const first = verdicts[0];
  if (!first) throw new Error('Missing first move');
  expect(first.phase).toBe('opening');
  expect(first.centipawnLoss).toBeGreaterThanOrEqual(0);
  expect(verdicts.at(-1)?.centipawnLoss).toBeUndefined();
  const white = sideReview(verdicts, 'white');
  if (white.accuracy === null) throw new Error('Missing White accuracy');
  expect(white.phaseAccuracy).toEqual({ opening: white.accuracy });
  const mixed = sideReview(
    [
      { ...first, centipawnLoss: 21, accuracy: 85 },
      { ...first, centipawnLoss: 0, accuracy: 100, phase: 'middlegame' },
      { ...first, centipawnLoss: undefined, accuracy: 55, phase: 'endgame' },
      { ...first, centipawnLoss: 100, side: 'black' },
    ],
    'white'
  );
  expect(mixed.averageLoss).toBe(11);
  expect(mixed.phaseAccuracy).toEqual({
    opening: 85,
    middlegame: 100,
    endgame: 55,
  });
});
