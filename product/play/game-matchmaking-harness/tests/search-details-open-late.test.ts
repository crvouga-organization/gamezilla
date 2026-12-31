import { expect, test } from 'bun:test';
import { shownMultiplayerSearch } from '@product/game-matchmaking-harness/multiplayer-presentation';
import { partialProductHarness } from './partial-harness-fixture';

function search(details: { opensLate: boolean; opponentCame?: boolean }) {
  let tapped = false;
  let open = false;
  const taps: string[] = [];
  const ui = {
    activate: async () => {},
    get: (id: string) => ({
      isVisible: async () => {
        if (id === 'multiplayer-search-description') return open;
        return (
          id === 'multiplayer-search-details' ||
          id === 'multiplayer-waiting-seconds'
        );
      },
      tap: async () => {
        taps.push(id);
        tapped = true;
        open = !details.opensLate;
      },
      wait: async () => {
        open = tapped && details.opponentCame !== true;
      },
      text: async () =>
        id === 'multiplayer-waiting-seconds' ? '40' : 'Searching at 5+0',
    }),
  };
  return {
    s: partialProductHarness({ actors: new Map([['alice', { ui }]]) }),
    taps,
  };
}

// regression: search-details-read-before-they-opened
test.each([true, false])(
  'the details of a search are read once they are open (late: %p)',
  async (opensLate) => {
    const { s, taps } = search({ opensLate });
    expect(await shownMultiplayerSearch(s, 'alice')).toEqual({
      message: 'Searching at 5+0',
      elapsedSeconds: 40,
    });
    expect(taps).toEqual(['multiplayer-search-details']);
  }
);

test('an opponent who comes first leaves no details to read', async () => {
  const { s } = search({ opensLate: true, opponentCame: true });
  expect((await shownMultiplayerSearch(s, 'alice')).message).toBeNull();
});
