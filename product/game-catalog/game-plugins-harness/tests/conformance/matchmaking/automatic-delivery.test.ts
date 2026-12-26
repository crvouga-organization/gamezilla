import { expect, test } from 'bun:test';
import { automaticMatchMs } from '../../automatic-match';
import { forEveryGame } from '../game-suite';

forEveryGame(import.meta.path, (game) => {
  test('the final search delivers the same match automatically to every seat within five seconds', async () => {
    expect(await automaticMatchMs(game)).toBeLessThanOrEqual(5000);
  });
});
