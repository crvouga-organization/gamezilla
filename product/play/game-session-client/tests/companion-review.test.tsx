import { describe, expect, test } from 'bun:test';
import {
  type CompanionReview,
  notableGrade,
  reviewRead,
} from '@product/game-session-client/companion-review-view';
import { retryLines } from '@product/game-session-client/retry-lines';
import {
  currentReviewQuery,
  reviewQuery,
  useCompanionReview,
} from '@product/game-session-client/use-companion-review';
import type {
  MoveGrade,
  MoveVerdict,
} from '@platform/turn-game-shared/game-companion';
import { createRoot, createSignal, flush } from 'solid-js';

function verdict(
  ply: number,
  grade: MoveGrade,
  over: Partial<MoveVerdict> = {}
): MoveVerdict {
  return {
    ply,
    side: ply % 2 === 1 ? 'white' : 'black',
    label: `m${ply}`,
    grade,
    firstSeatShare: 0.5,
    score: '0.0',
    accuracy: 100,
    better: null,
    message: '',
    mood: 'calm',
    remarks: [],
    ...over,
  };
}

function review(over: Partial<CompanionReview> = {}): CompanionReview {
  return {
    id: 'g',
    total: 2,
    verdicts: [verdict(1, 'best'), verdict(2, 'good')],
    sides: [
      { side: 'white', name: 'You', you: true },
      { side: 'black', name: 'Bot', you: false },
    ],
    summary: { message: 'A clean win.', mood: 'delighted' },
    pointed: null,
    onPoint: () => undefined,
    ...over,
  };
}

const slip = verdict(4, 'mistake', {
  better: { action: 'x', label: 'X', reason: 'It wins the knight.' },
});

test('a replay retry translates the move number and opens the position before the mistake', () => {
  const moves = [1, 2, 3, 4].map((n) => ({
    label: `m${n}`,
    before: `p${n - 1}`,
    after: `p${n}`,
  }));
  const lines = retryLines(
    {
      id: 'g',
      position: 'p4',
      participants: [],
      result: 'draw',
      winners: [],
      reason: '',
      moves,
      setup: null,
      hand: null,
      endedAt: null,
      matched: false,
    },
    [slip],
    'black',
    4
  );
  expect(lines).toEqual([
    {
      position: 'p3',
      actions: ['x'],
      title: 'Retry move 2',
      explanation: 'It wins the knight.',
    },
  ]);
});

function watchedReview(dispose: () => void) {
  const [record, select] = createSignal('first');
  const sought: number[] = [];
  const other = verdict(4, 'mistake', {
    better: { action: 'y', label: 'Y', reason: 'Save the rook.' },
  });
  const reading = () => {
    const id = record();
    if (!id) return null;
    const firstThree = [1, 2, 3].map((ply) => verdict(ply, 'good'));
    return review({
      id,
      total: 4,
      verdicts: [...firstThree, id === 'first' ? slip : other],
    });
  };
  const companion = useCompanionReview(
    reading,
    record,
    () => [],
    (ply) => sought.push(ply)
  );
  return { companion, select, sought, dispose, other };
}

describe('the companion on a finished game', () => {
  test('is done when every move has been read', () => {
    expect(reviewRead(review({ verdicts: [verdict(1, 'best')] }))).toBe(false);
    expect(reviewRead(review())).toBe(true);
  });

  test('marks only the moves worth noticing', () => {
    expect(notableGrade(verdict(1, 'good'))).toBeUndefined();
    expect(notableGrade(verdict(1, 'miss'))).toBe('miss');
    expect(notableGrade(undefined)).toBeUndefined();
  });

  test('the better move is shown on the position before the one played, until another step', () => {
    const { companion, sought, dispose } = createRoot(watchedReview);
    companion.review()?.onPoint(slip);
    flush();
    expect(sought).toEqual([3]);
    expect(companion.pointed(3)).toBe('x');
    expect(companion.review()?.pointed).toMatchObject({
      ply: 3,
      label: 'X',
      reason: 'It wins the knight.',
    });
    expect(companion.pointed(4)).toBeNull();
    companion.seek(4);
    flush();
    expect(companion.pointed(3)).toBeNull();
    dispose();
  });
});

test('switching records or returning live clears Better move even at the same ply', () => {
  const { companion, select, sought, dispose, other } =
    createRoot(watchedReview);
  const first = companion.review();
  const switchTo = (id: string) => {
    select(id);
    flush();
    first?.onPoint(slip);
    flush();
    expect(companion.pointed(3)).toBeNull();
    if (id) {
      expect(companion.review()?.id).toBe(id);
      expect(companion.review()?.pointed).toBeNull();
    } else expect(companion.review()).toBeNull();
  };
  try {
    first?.onPoint(slip);
    flush();
    expect(companion.pointed(3)).toBe('x');
    switchTo('second');
    switchTo('first');
    switchTo('second');
    companion.review()?.onPoint(other);
    flush();
    expect(companion.pointed(3)).toBe('y');
    switchTo('');
    switchTo('second');
    expect(sought).toEqual([3, 3]);
  } finally {
    dispose();
  }
});

test('review facts distinguish the player, opponent and spectator', () => {
  const { sides } = review();
  const move = verdict(1, 'mistake');
  expect(reviewQuery(move, []).perspective).toBe('spectator');
  expect(reviewQuery(move, sides).perspective).toBe('player');
  expect(reviewQuery(verdict(2, 'blunder'), sides).perspective).toBe(
    'opponent'
  );
  expect(reviewQuery(verdict(1, 'great'), sides).mistake).toBe(false);
});

test('delayed review rechecks the current game, position, grade and tactical evidence', () => {
  const remark = {
    topic: 'slip free piece',
    tone: 'critique',
    minimumTurns: 1,
    mood: 'kind',
    lines: ['Look again.'],
  } as const;
  const current = review({
    verdicts: [verdict(1, 'mistake', { remarks: [remark] })],
  });
  expect(currentReviewQuery('old', 1, current)).toBeNull();
  expect(currentReviewQuery('g', 2, current)).toBeNull();
  expect(currentReviewQuery('g', 2, review())).toBeNull();
  expect(currentReviewQuery('g', 1, review())).toMatchObject({
    perspective: 'player',
    mistake: false,
  });
  expect(currentReviewQuery('g', 1, current)).toMatchObject({
    missedCapture: true,
    missedMate: false,
  });
});

test('replay practice names the move and starts before the reviewed mistake', () => {
  const record = {
    id: 'review',
    position: 'c4:1:06',
    participants: [],
    result: 'aborted' as const,
    winners: [],
    reason: '',
    moves: [
      { label: '1', before: 'c4:1:', after: 'c4:1:0' },
      { label: '7', before: 'c4:1:0', after: 'c4:1:06' },
    ],
    setup: null,
    hand: null,
    endedAt: null,
    matched: false,
  };
  const move = verdict(2, 'mistake', {
    better: { action: '3', label: '4', reason: 'Take the center.' },
  });
  expect(retryLines(record, [move], 'white', 2)).toEqual([]);
  expect(retryLines(record, [move], 'black', 2)).toEqual([
    {
      position: 'c4:1:0',
      actions: ['3'],
      title: 'Retry move 1',
      explanation: 'Take the center.',
    },
  ]);
});

test('a failed analysis clears a selected better move and invalidates its old callback', () => {
  const [failed, fail] = createSignal(false);
  const { companion, dispose } = createRoot((dispose) => ({
    companion: useCompanionReview(
      () => review(failed() ? { retry: () => undefined, verdicts: [] } : {}),
      () => 'g',
      () => [],
      () => undefined
    ),
    dispose,
  }));
  const original = companion.review();
  original?.onPoint(slip);
  flush();
  expect(companion.pointed(3)).toBe('x');
  fail(true);
  flush();
  expect(companion.pointed(3)).toBeNull();
  original?.onPoint(slip);
  flush();
  expect(companion.review()?.pointed).toBeNull();
  dispose();
});
