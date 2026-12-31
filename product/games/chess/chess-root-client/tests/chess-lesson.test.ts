import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { chessGameShared } from '@product/chess-game-shared/chess-game';
import { chessLesson } from '@product/chess-root-client/chess-lesson';

const chessRules = chessGameShared.turnGame.rules;

function lesson(id: string) {
  return present(
    chessLesson.find((step) => step.id === id),
    id
  );
}

function finish(id: string, actions: readonly string[]): string {
  const step = lesson(id);
  return actions.reduce((position, action, index) => {
    const next = present(step.play(position, action, index), action);
    expect(step.reachedGoal?.(next, index + 1) ?? true).toBe(
      index === actions.length - 1
    );
    return next;
  }, step.initial());
}

test('the queen moves straight and then diagonally to win a piece', () => {
  const after = finish('use-the-queen', ['d1d4', 'd4a7']);
  expect(chessRules.recognizes(after)).toBe(true);
  expect(after.startsWith('6k1/Q4pp1/')).toBe(true);
});

test('promotion asks for a queen and says why each lesser piece falls short', () => {
  const step = lesson('promote-a-pawn');
  for (const [action, reason] of [
    ['b7b8r', 'queen moves like a rook and a bishop'],
    ['b7b8b', 'draw'],
    ['b7b8n', 'draw'],
  ] as const) {
    expect(step.play(step.initial(), action, 0)).toBeNull();
    expect(step.mistakePrompt?.(action, step.initial(), 0)).toContain(reason);
  }
  expect(finish('promote-a-pawn', ['b7b8q']).startsWith('1Q6/')).toBe(true);
});

test('every checkmate finishes the stalemate check, and both stalemates are named as draws', () => {
  const step = lesson('avoid-stalemate');
  const start = step.initial();
  const endings = new Map(
    chessRules
      .legal(start)
      .map((action) => [
        action,
        chessRules.play(start, action, '', [])?.reason ?? null,
      ])
  );
  expect([...endings.values()]).toContain('checkmate');
  expect([...endings.values()]).toContain('stalemate');
  for (const [action, ending] of endings) {
    expect(step.play(start, action, 0) !== null).toBe(ending === 'checkmate');
    if (ending !== 'checkmate')
      expect(
        step.mistakePrompt?.(action, start, 0)?.includes('stalemate') ?? false
      ).toBe(ending === 'stalemate');
  }
});

test('the drawing checks repeat one position until the rules call a draw', () => {
  const checks = ['h5e8', 'e8h5', 'h5e8', 'e8h5'];
  const step = lesson('save-a-draw');
  finish(step.id, checks);

  const line = checks.flatMap((check) => [
    check,
    check === 'h5e8' ? 'g8h7' : 'h7g8',
  ]);
  let position = step.initial();
  let history = '';
  const results = line.map((action) => {
    const played = present(
      chessRules.play(position, action, history, []),
      action
    );
    position = played.position;
    history = played.history;
    return played.reason;
  });
  expect(results.slice(0, -1).every((reason) => reason === null)).toBe(true);
  expect(results.at(-1)).toBe('repetition');
});

test('Black has only the scripted replies to the drawing checks, and wins if the checks stop', () => {
  const start = lesson('save-a-draw').initial();
  const checked = present(chessRules.play(start, 'h5e8', '', []), 'check');
  expect(chessRules.legal(checked.position)).toEqual(['g8h7']);
  const quiet = present(chessRules.play(start, 'h2h3', '', []), 'quiet move');
  expect(chessRules.play(quiet.position, 'c2g2', '', [])?.reason).toBe(
    'checkmate'
  );
});

test('the first move explains a short push without taking the pawn away', () => {
  const pawn = chessLesson[0];
  const start = pawn.initial();
  expect(pawn.play(start, 'e2e3', 0)).toBeNull();
  expect(pawn.mistakePrompt?.('e2e3', start, 0)).toContain('one square');
  expect(pawn.play(start, 'e2e4', 0)).toBeTruthy();
});

test('the king can take a checking pawn and both elementary mates end the game', () => {
  expect(finish('move-the-king', ['e4d5'])).toContain('3K4');
  for (const [id, action] of [
    ['mate-with-a-rook', 'b1b8'],
    ['mate-with-a-queen', 'f4c7'],
    ['mate-with-a-queen', 'f4f8'],
  ] as const) {
    const start = lesson(id).initial();
    const played = present(chessRules.play(start, action, '', []), action);
    expect(played.reason).toBe('checkmate');
    expect(finish(id, [action])).toBe(played.position);
  }
});

test('a pinned rook cannot move and a skewer wins the rook behind the king', () => {
  const pinned = finish('pin-a-rook', ['f1c4']);
  expect(chessRules.legal(pinned).some((move) => move.startsWith('e6'))).toBe(
    false
  );
  expect(finish('skewer-a-rook', ['b1e1', 'e1e8'])).toStartWith('4R3/');
});

test('Learn recognizes live opportunities and lets an en passant chance expire', () => {
  const suggested = (position: string) =>
    chessLesson.find((step) => step.suggest?.(position))?.id;
  expect(suggested(chessRules.initial())).toBeUndefined();
  for (const id of [
    'escape-check',
    'castle-your-king',
    'promote-a-pawn',
    'capture-en-passant',
  ]) {
    expect(suggested(lesson(id).initial())).toBe(id);
  }
  const passed = chessRules.replay(
    ['e2e4', 'a7a6', 'e4e5', 'd7d5', 'a2a3', 'a6a5'],
    6
  );
  expect(suggested(passed)).toBeUndefined();
});

test('a rook sliding from e1 to g1 is not an invitation to castle', () => {
  const position = '7k/8/8/8/8/8/8/K3R3 w - - 0 1';
  expect(chessRules.legal(position)).toContain('e1g1');
  expect(lesson('castle-your-king').suggest?.(position)).toBe(false);
});

test('Learn offers escape from check for either side to move', () => {
  const escape = lesson('escape-check');
  expect(escape.suggest?.(escape.initial())).toBe(true);
  expect(escape.suggest?.('8/5k2/8/5R2/8/8/8/1K6 b - - 0 1')).toBe(true);
  expect(escape.suggest?.(chessRules.initial())).toBe(false);
});
