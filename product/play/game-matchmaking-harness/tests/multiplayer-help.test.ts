import { expect, test } from 'bun:test';
import { shownMultiplayerText } from '@product/game-matchmaking-harness/multiplayer-reads';
import { partialProductHarness } from './partial-harness-fixture';

for (const { timed, start } of [
  { timed: true, start: 0 },
  { timed: true, start: 1 },
  { timed: true, start: 2 },
  { timed: false, start: 0 },
]) {
  test(`reading a ${timed ? 'speed' : 'game'} rating restores dialog depth ${start}`, async () => {
    const target = timed
      ? 'multiplayer-rating-blitz-value'
      : 'multiplayer-rating-game-value';
    const path = timed
      ? ['multiplayer-clock-select', 'multiplayer-clock-guide']
      : ['multiplayer-guide'];
    const actions: string[] = [];
    let depth = start;
    const ui = {
      activate: async () => {},
      get: (id: string) => ({
        attribute: async () => 'idle',
        isVisible: async () =>
          id === 'multiplayer-screen' || id === (path[depth] ?? target),
        tap: async () => {
          actions.push(id);
          depth++;
        },
        text: async () => '1623',
      }),
      key: async (key: string) => {
        actions.push(key);
        depth--;
      },
    };
    const s = partialProductHarness({ actors: new Map([['alice', { ui }]]) });
    expect(await shownMultiplayerText(s, 'alice', target)).toBe('1623');
    const opened = path.slice(start);
    expect(actions).toEqual([...opened, ...opened.map(() => 'escape')]);
    expect(depth).toBe(start);
  });
}
