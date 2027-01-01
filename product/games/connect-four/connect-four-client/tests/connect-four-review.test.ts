import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { decodeConnectFour } from '@product/connect-four-shared/connect-four';
import { exactEndgame } from '@product/connect-four-shared/connect-four-endgame';
import { connectFourRules } from '@product/connect-four-shared/connect-four-rules';
import { parseRulesAction } from '@product/connect-four-shared/connect-four-steps';
import { connectFourPresentation } from '../src/connect-four-presentation';
import {
  columnRatings,
  connectFourCompanion,
  practiceEndgame,
} from '../src/connect-four-review';

function history(drops: string) {
  return connectFourRules.moves('c4:1:' + drops, '', [...drops]);
}

test('the game review grades a missed block, points at a playable alternative and credits the finish', async () => {
  const guide = await connectFourPresentation.companion?.();
  expect(guide).toBe(connectFourCompanion);
  const reviewer = connectFourCompanion.review({
    moves: history('0010203'),
    viewer: 'black',
    from: 5,
  });
  expect(reviewer.think()).toBe(true);
  const missed = reviewer.next();
  expect(missed).toMatchObject({
    ply: 6,
    side: 'black',
    grade: 'blunder',
    firstSeatShare: 1,
    better: { action: '3', label: 'column 4' },
  });
  expect(missed?.better?.reason).toContain('closes the gap');
  expect(missed?.accuracy).toBeLessThan(100);
  expect(reviewer.next()).toMatchObject({
    ply: 7,
    side: 'white',
    grade: 'great',
    firstSeatShare: 1,
    accuracy: 100,
    better: null,
  });
  expect(reviewer.next()).toBeNull();
});

test('a fork is explained with both winning columns, including in quick review', () => {
  for (const quick of [true, false]) {
    const reviewer = connectFourCompanion.review({
      moves: history('11212'),
      viewer: 'white',
      from: 4,
      quick,
    });
    const verdict = reviewer.next();
    expect(verdict?.grade).toBe('miss');
    expect(verdict?.better?.action).toBe('3');
    expect(verdict?.better?.reason).toContain('Columns 1 and 5');
  }
});

test('hints reveal the best drop in stages, suppressing moves on completed boards', () => {
  const hint = connectFourCompanion.suggest('c4:1:00102');
  expect(hint?.action).toBe('3');
  expect(hint?.steps[0]).toEqual({
    message: 'They can win next turn. Look at columns 3 to 5.',
    cells: ['column-2', 'column-3', 'column-4'],
  });
  expect(hint?.steps[1]?.cells).toEqual(['column-3']);
  expect(hint?.steps.at(-1)?.message).toContain('Column 4');
  expect(connectFourCompanion.suggest('c4:1:0010203')).toBeNull();
});

test('a disc that gives the other player a winning platform is flagged', () => {
  const reviewer = connectFourCompanion.review({
    moves: history('01001223'),
    viewer: null,
    from: 7,
  });
  expect(reviewer.next()?.message).toContain('above it in column 4');
});

test('review and staged hints preserve the winning pop and five-disc rules', () => {
  for (const [position, action] of [
    ['c4:2:p71:2,0,0,1,1,4,3,3,3,5,2,6', 'p71:p3'],
    ['c4:2:c91:2,0,3,0,4,0,5,0', 'c91:6'],
  ] as const) {
    const end = connectFourRules.play(position, action, '', []);
    if (!end) throw new Error('missing finish');
    const moves = connectFourRules.moves(end.position, '', []);
    const guide = connectFourCompanion.review({
      moves,
      viewer: null,
      from: moves.length - 1,
    });
    expect(guide.next()?.firstSeatShare).toBe(1);
    expect(guide.next()).toBeNull();
    const suggestion = connectFourCompanion.suggest(position);
    expect(suggestion?.action.startsWith(action.slice(0, 4))).toBe(true);
    expect(
      connectFourRules.play(position, suggestion?.action ?? '', '', [])?.winner
    ).toBe('white');
  }
});

function reviewPop(record: string, quick = false) {
  const moves = connectFourRules.moves('c4:2:' + record, '', []);
  return connectFourCompanion
    .review({ moves, viewer: null, from: moves.length - 1, quick })
    .next();
}

const bothLines = '2,0,0,1,1,4,3,3,3,5,2,6';
const tieBreak =
  'Both players make a line. The player who popped wins the round.';

test('review explains simultaneous lines, including a point that clears the series rack', () => {
  for (const quick of [false, true]) {
    for (const config of ['p71:', 'p72:']) {
      expect(reviewPop(config + bothLines + ',p3', quick)).toMatchObject({
        firstSeatShare: 1,
        message: tieBreak,
      });
    }
  }
  const hint = connectFourCompanion.suggest('c4:2:p71:' + bothLines);
  expect(hint?.steps[0]?.message).not.toContain(tieBreak);
  expect(hint?.steps[1]?.message).not.toContain(tieBreak);
  expect(hint?.steps[2]?.message).toBe('Pop column 4. ' + tieBreak);
});

test('a losing pop needs no reply and the review still offers the winning drop', () => {
  for (const config of ['p71:', 'p72:']) {
    const loss = reviewPop(config + '3,0,4,1,6,2,4,3,p3');
    expect(loss).toMatchObject({
      grade: 'blunder',
      firstSeatShare: 0,
      message:
        'The pop completes only the opponent’s line. They win the round.',
      better: { action: config + '5' },
    });
  }
});

test('an ordinary pop credits the shift, even when the bottom disc is not part of the line', () => {
  expect(reviewPop('p71:2,0,0,1,1,4,3,3,3,5,2,4,p3')?.message).toBe(
    'The shift connects four of your discs.'
  );
  expect(reviewPop('p91:2,0,0,1,1,5,4,4,4,6,2,7,3,7,3,6,p4')?.message).toBe(
    'The shift connects five of your discs.'
  );
});

test('an exact line explains the pop and keeps the legal results, while the series limit still draws', () => {
  const cycle = '0,1,p0,p1,';
  const last = cycle.repeat(17) + bothLines + ',6,6,p3';
  const exact = reviewPop('p71:' + last);
  expect(exact?.message).toContain(tieBreak);
  expect(exact?.message).toContain('Popping column 4 wins');
  const drawn = reviewPop('p72:' + cycle.repeat(147) + last);
  expect(drawn?.message).not.toContain(tieBreak);
  expect(drawn?.score).toBe('Draw');
});

test('review identifies a winning pop and a legal defensive pop by their actual columns', () => {
  const before = 'c4:2:p71:2,0,0,1,1,4,3,3,3,5,2';
  const moves = connectFourRules.moves(before + ',6,p3', '', []);
  const review = connectFourCompanion.review({
    moves,
    viewer: 'black',
    from: moves.length - 2,
  });
  const mistake = review.next();
  expect(mistake?.message).toContain('popping column 4');
  expect(mistake?.better?.action).toBe('p71:p1');
  const defense = connectFourRules.play(before, 'p71:p1', '', []);
  expect(defense?.winner).toBeNull();
  expect(
    connectFourRules.play(defense?.position ?? '', 'p71:p3', '', [])?.winner
  ).not.toBe('white');
});

test('a Pop Out hint distinguishes the winning pop from the defensive column and saves the action for the last step', () => {
  const before = 'c4:2:p71:2,0,0,1,1,4,3,3,3,5,2';
  const hint = connectFourCompanion.suggest(before);
  expect(hint?.steps[0]).toEqual({
    message: 'They can win with a pop. Look at columns 1 to 3.',
    cells: ['column-0', 'column-1', 'column-2'],
  });
  expect(hint?.steps[1]?.message).toBe(
    'Look at column 2. Would you drop or pop there?'
  );
  expect(hint?.steps[2]?.message).toBe(
    'Pop column 2. Now popping column 4 won’t complete their line.'
  );
  expect(hint?.action).toBe('p71:p1');
  expect(connectFourCompanion.watch(before)[0]).toMatchObject({
    topic: 'discBlock',
    cells: ['column-3'],
  });
});

test('both winning ends are credited on larger boards and explained to the player', () => {
  for (const [position, a, b, size] of [
    ['c4:2:c81:1,7,2,7,3,6', 0, 4, 'four'],
    ['c4:2:c91:2,0,3,0,4,0,5,0', 1, 6, 'five'],
  ] as const) {
    for (const [played, other] of [
      [a, b],
      [b, a],
    ] as const) {
      const end = connectFourRules.play(
        position,
        position.slice(5, 9) + played,
        '',
        []
      );
      if (!end) throw new Error('missing win');
      expect(end.winner).toBe('white');
      const moves = connectFourRules.moves(end.position, '', []);
      const verdict = connectFourCompanion
        .review({ moves, viewer: 'white', from: moves.length - 1 })
        .next();
      expect(verdict?.grade).toBe('best');
      expect(verdict?.score).toContain('Winning line · 1 turn');
      expect(verdict?.score).not.toContain('1 turns');
      expect(verdict?.message).toContain(size + ' in a row');
      expect(verdict?.message).toContain(
        'column ' + (other + 1) + ' also wins'
      );
    }
  }
});

test('review credits the only forcing pop and explains the reply', () => {
  const record =
    'c4:2:p71:4,0,0,1,1,0,3,1,0,1,4,4,0,4,1,3,5,2,4,6,3,3,4,1,0,2,5,p1';
  const moves = connectFourRules.moves(record, '', []);
  const verdict = connectFourCompanion
    .review({ moves, viewer: 'black', from: moves.length - 1 })
    .next();
  expect(verdict?.grade).toBe('great');
  expect(verdict?.score).toContain('Winning line · 3 turns');
  expect(verdict?.message).toContain('After any reply');
});

test('the last allowed round can draw the series even with four in a row', () => {
  const position = 'c4:2:p72:' + '0,1,p0,p1,'.repeat(147) + '2,0,3,0,6,6,4,0,1';
  const moves = connectFourRules.moves(position, '', []);
  const review = connectFourCompanion.review({
    moves,
    viewer: null,
    from: moves.length - 3,
  });
  expect(review.next()?.score).toBe('');
  review.next();
  expect(review.next()?.message).toContain('draw at the round limit');
});

test('only full review of a finished record reports exact choices', () => {
  const draw = '611523561222603364514146102042630440033555';
  const moves = history(draw);
  const review = (length: number, quick = false) =>
    connectFourCompanion.review({
      moves: moves.slice(0, length),
      viewer: null,
      from: 36,
      quick,
    });
  expect(review(37).next()?.message).not.toContain('With best play');
  expect(review(42, true).next()?.message).not.toContain('With best play');
  const full = review(42);
  expect(full.next()).toMatchObject({
    score: 'Draw',
    grade: 'miss',
    firstSeatShare: 0.5,
    better: { action: '5', reason: 'This move forces a win.' },
  });
  expect(full.next()).toMatchObject({
    score: 'Forced loss',
    grade: 'blunder',
    firstSeatShare: 1,
    better: { action: '5', reason: 'This move secures a draw with best play.' },
  });
});

function outcomeAfter(position: string, action: string) {
  const played = present(
    connectFourRules.play(position, action, '', []),
    'legal action'
  );
  const next = decodeConnectFour(played.position);
  if (next.result === 3) return 'draw';
  if (next.result !== 0)
    return next.result === decodeConnectFour(position).turn ? 'win' : 'loss';
  const reply = present(exactEndgame(next)?.[0], 'best reply');
  if (reply.forced === 'draw') return 'draw';
  return reply.forced === 'win' ? 'loss' : 'win';
}

for (const { position, summary, outcomes } of [
  {
    position:
      'c4:2:c91:' +
      Array.from(
        '4387558804063727850638638287055446627372664322371052501014'
      ).join(','),
    summary: 'Column 2 draws · Column 5 loses',
    outcomes: { 'c91:1': 'draw', 'c91:4': 'loss' },
  },
  {
    position: 'c4:1:611523561222603364514146102042630440',
    summary: 'Column 6 wins · Column 1 draws · Column 4 loses',
    outcomes: { '0': 'draw', '3': 'loss', '5': 'win' },
  },
  {
    position: 'c4:1:204602601460652350145555222644361341',
    summary: 'Column 1 wins · Columns 2, 4 lose',
    outcomes: { '0': 'win', '1': 'loss', '3': 'loss' },
  },
  {
    position: 'c4:2:p71:' + '0,1,p0,p1,'.repeat(17) + bothLines + ',6,6',
    summary:
      'Popping column 4 wins · Dropping in columns 1, 2, 3, 4, 5, 6, 7 draws · Popping column 3 draws',
    outcomes: {
      'p71:p3': 'win',
      'p71:p2': 'draw',
      'p71:0': 'draw',
      'p71:1': 'draw',
      'p71:2': 'draw',
      'p71:3': 'draw',
      'p71:4': 'draw',
      'p71:5': 'draw',
      'p71:6': 'draw',
    },
  },
]) {
  test('each named result matches the legal move for ' + summary, () => {
    const actual = connectFourRules
      .legal(position)
      .map((action) => [action, outcomeAfter(position, action)]);
    expect(Object.fromEntries(actual)).toEqual(outcomes);
    expect(practiceEndgame(decodeConnectFour(position))?.summary).toBe(
      'With best play · ' + summary
    );
  });
}

test('the Pop Out estimate chart distinguishes every legal drop and pop, including both actions in column four', () => {
  const position = 'c4:2:p71:2,0,0,1,1,4,3,3,3,5,2,6';
  const game = decodeConnectFour(position);
  const estimates = columnRatings(game);
  const actions = connectFourRules.legal(position);
  expect(actions).toHaveLength(9);
  expect(estimates.map((item) => item.short)).toEqual([
    'Drop 1',
    'Drop 2',
    'Drop 3',
    'Pop 3',
    'Drop 4',
    'Pop 4',
    'Drop 5',
    'Drop 6',
    'Drop 7',
  ]);
  for (const action of actions) {
    const step = present(parseRulesAction(action, game.config), 'legal step');
    const number = step.column + 1;
    const isPop = step.kind === 'pop';
    const label = isPop ? `Pop column ${number}` : `Drop in column ${number}`;
    const short = isPop ? `Pop ${number}` : `Drop ${number}`;
    const rating = present(
      estimates.find((item) => item.label === label),
      label
    );
    expect(rating.short).toBe(short);
    const played = present(
      connectFourRules.play(position, action, '', []),
      'legal play'
    );
    const result = decodeConnectFour(played.position).result;
    if (result === game.turn) expect(rating.result).toBe('Win');
    if (number === 4) expect(result).toBe(isPop ? game.turn : 0);
  }
  expect(estimates.find((item) => item.short === 'Pop 4')?.value).toBe(100);
  expect(columnRatings(decodeConnectFour('c4:1:'))[0]).toMatchObject({
    label: 'Column 1',
    short: '1',
  });
});

test('an exact Pop Out recommendation keeps the action distinct from the drop', () => {
  const record =
    'c4:2:p71:' + '0,1,p0,p1,'.repeat(17) + '2,0,0,1,1,4,3,3,3,5,2,6,6,6,3,1';
  const moves = connectFourRules.moves(record, '', []);
  const verdict = connectFourCompanion
    .review({ moves, viewer: null, from: 82 })
    .next();
  expect(verdict?.message).toContain('Popping column 4 wins');
  expect(verdict?.better).toMatchObject({
    action: 'p71:p3',
    label: 'Pop column 4',
    reason: tieBreak,
  });
});

test('review proves a five-turn win and gives full credit when every reply loses', () => {
  const moves = history('20460260146065235014555522264436134101133');
  const review = connectFourCompanion.review({ moves, viewer: null, from: 36 });
  expect(review.next()).toMatchObject({
    score: 'Forced win',
    grade: 'great',
    message: 'With best play · Column 1 wins · Columns 2, 4 lose',
    firstSeatShare: 1,
  });
  expect(review.next()).toMatchObject({
    score: 'Forced loss',
    accuracy: 100,
    better: null,
    firstSeatShare: 1,
  });
});
