import { expect, test } from 'bun:test';
import { rulesDrawDetail } from '@libs/game-session-client-ts/draw-detail';

test('rule draws recover older series-limit records and history-dependent repetition', () => {
  const game = {
    rulesDrawDescription: (position: string) =>
      position === 'limit' ? 'Round limit reached. Series drawn.' : undefined,
    endingDescription: (reason: string) =>
      reason === 'repetition' ? 'By repetition.' : undefined,
  };
  expect(rulesDrawDetail('limit', 'full board', game)).toBe(
    'Round limit reached. Series drawn.'
  );
  expect(rulesDrawDetail('start', 'repetition', game)).toBe('By repetition.');
  expect(rulesDrawDetail('start', 'draw', game)).toBeUndefined();
});

test('agreed and non-board endings take precedence over any position description', () => {
  for (const reason of ['agreement', 'participant withdrew', 'timeout']) {
    expect(
      rulesDrawDetail('limit', reason, {
        rulesDrawDescription: () => 'Round limit',
      })
    ).toBeUndefined();
  }
});
