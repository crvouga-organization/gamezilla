import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import type {
  CompanionSuggestion,
  MoveVerdict,
} from '@platform/turn-game-shared/game-companion';
import entry from '@product/connect-four-shared/connect-four-analysis.actor';
import {
  connectFourBots,
  connectFourRules,
} from '@product/connect-four-shared/connect-four-rules';
import { connectFourPresentation } from '../src/connect-four-presentation';
import { connectFourCompanion } from '../src/connect-four-review';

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

test('an exact Pop Out recommendation keeps the action distinct from the drop', () => {
  const record =
    'c4:2:p71:' + '0,1,p0,p1,'.repeat(17) + '2,0,0,1,1,4,3,3,3,5,2,6,6,6,3,1';
  const moves = connectFourRules.moves(record, '', []);
  const verdict = connectFourCompanion
    .review({ moves, viewer: null, from: 82 })
    .next();
  expect(verdict?.message).toContain('Win Pop 4');
  expect(verdict?.better).toMatchObject({
    action: 'p71:p3',
    label: 'Pop column 4',
  });
});

test('review proves a five-turn win and gives full credit when every reply loses', () => {
  const moves = history('20460260146065235014555522264436134101133');
  const review = connectFourCompanion.review({ moves, viewer: null, from: 36 });
  expect(review.next()).toMatchObject({
    score: 'Forced win',
    grade: 'great',
    message: 'With best play · Win 1 · Loss 2, 4',
    firstSeatShare: 1,
  });
  expect(review.next()).toMatchObject({
    score: 'Forced loss',
    accuracy: 100,
    better: null,
    firstSeatShare: 1,
  });
});

test('actor review and hint match local results from a resumed position', async () => {
  const moves = history('0010203');
  const tasks = connectFourCompanion.tasks;
  const position = moves.at(-2)?.before;
  if (!tasks || !position) throw new Error('Missing analysis fixture');
  const release = installActorHost((name) => {
    if (name !== 'connect-four-analysis') return null;
    const [client, worker] = localPorts();
    entry(worker);
    return client;
  });
  try {
    for (const quick of [false, true]) {
      const input = { moves, from: moves.length - 2, viewer: null, quick };
      const expected = connectFourCompanion.review(input);
      const actual: MoveVerdict[] = [];
      const complete = await new Promise<boolean>((resolve) => {
        expect(
          tasks.review(input, (v) => actual.push(v), resolve)
        ).toBeFunction();
      });
      expect(complete).toBe(true);
      expect([expected.next(), expected.next()]).toEqual(actual);
    }
    const hint = await new Promise<CompanionSuggestion | null>((resolve) => {
      expect(tasks.suggest(position, resolve)).toBeFunction();
    });
    expect(hint).toEqual(connectFourCompanion.suggest(position));

    for (const strength of ['medium', 'hard'] as const) {
      let draws = 0;
      const random = () => {
        draws++;
        return 0.77;
      };
      const expected = connectFourBots.choose(position, strength, random, null);
      const count = draws;
      draws = 0;
      const action = await new Promise<string | null>((resolve) => {
        expect(tasks.reply(position, strength, random, resolve)).toBeFunction();
      });
      expect(action).toBe(expected);
      expect(draws).toBe(count);
    }
  } finally {
    release();
  }
});

test('stopping review after one verdict closes the actor and skips subsequent positions', async () => {
  const tasks = connectFourCompanion.tasks;
  if (!tasks) throw new Error('Missing analysis tasks');
  const request = { moves: history('11212'), viewer: null };
  expect(
    tasks.review(
      request,
      () => {},
      () => {}
    )
  ).toBeNull();
  let closed = false;
  let sent = 0;
  const release = installActorHost(() => {
    const [client, worker] = localPorts();
    entry(worker);
    return {
      ...client,
      post(value) {
        sent++;
        client.post(value);
      },
      close() {
        closed = true;
        client.close();
      },
    };
  });
  try {
    const seen: number[] = [];
    await new Promise<void>((resolve, reject) => {
      const stop = tasks.review(
        request,
        (v) => {
          seen.push(v.ply);
          stop?.();
          resolve();
        },
        () => {
          seen.push(-1);
          reject(new Error('unexpected completion'));
        }
      );
    });
    await Promise.resolve();
    expect(closed).toBe(true);
    expect(sent).toBe(1);
    expect(seen).toEqual([1]);
  } finally {
    release();
  }
});
