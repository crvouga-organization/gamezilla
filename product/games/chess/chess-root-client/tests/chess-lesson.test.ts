import { expect, test } from 'bun:test';
import { chessGameShared } from '@libs/chess-game-shared-ts/chess-game';
import { chessLesson } from '@libs/chess-root-client-ts/chess-lesson';
import { present } from '@pkgs/assert-root-shared-ts/present';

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
