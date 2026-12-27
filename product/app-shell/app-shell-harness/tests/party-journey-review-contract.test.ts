import '@product/test-world-harness/preload';

import { expect, test } from 'bun:test';
import {
  observeGameSessionPartyJourney,
  type PublicGameSession,
  playGameSessionPartyJourney,
} from '@product/app-shell-harness/game-session-party-journey';
import { harnessJourneyHost } from '@product/app-shell-harness/journey-harness-host';
import type { JourneyHost } from '@product/app-shell-harness/journey-types';
import { requirePresent } from '@product/app-shell-harness/present-value';
import { QUORIDOR_HILL_PLAYABLE } from '@product/quoridor-harness/quoridor-playable';
import { openHarness } from './open-app-harness';

function readPartyView(
  raw: string
): Pick<PublicGameSession, 'ply' | 'position'> {
  const view: unknown = JSON.parse(raw);
  if (
    typeof view !== 'object' ||
    view === null ||
    !('ply' in view) ||
    !('position' in view)
  )
    throw new Error('the party board state has no ply or position');
  const { ply, position } = view;
  if (typeof ply !== 'number' || typeof position !== 'string')
    throw new Error('the party board state has a malformed ply or position');
  return { ply, position };
}

// regression: quoridor-party-wall-stops-at-preview
// regression: party-journey-plays-reviewed-position
test('the Hill party returns a real reviewed board to the live position', async () => {
  await using s = await openHarness();
  const base = harnessJourneyHost({ s });
  let reviewed = false;
  const host: JourneyHost = {
    ...base,
    act: (name, gestures) =>
      base.act(name, async (ui) => {
        if (name === 'startPartyGame') {
          for (const side of ['black', 'red', 'blue'] as const) {
            const medium = ui.get(`play-bots-${side}-difficulty-medium`);
            if (await medium.isVisible()) await medium.tap();
          }
        }
        if (name === 'readPartyBoard' && !reviewed) {
          const raw = await ui
            .get('game-session-public')
            .attribute('data-state');
          const view = readPartyView(
            requirePresent(raw, 'the party board state')
          );
          if (view.ply === 16) {
            expect(view.position).toBe(
              'quoridor:1:hill:e2,b5,e8,h5,e3,c5,e7,g5,e4,e4h,e6,e5h,d4,d5,d5v,f5'
            );
            await ui.get('board-moves').tap();
            await ui.get('game-session-review-move-15').tap();
            reviewed = true;
          }
        }
        await gestures(ui);
      }),
  };
  const finished = await playGameSessionPartyJourney(
    host,
    QUORIDOR_HILL_PLAYABLE
  );
  expect(reviewed).toBe(true);
  expect(finished.status).toBe('completed');
  expect(finished.outcome).not.toBe('');
  await observeGameSessionPartyJourney(host, finished);
}, 240_000);
