import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { Observation } from '@platform/ui-evidence-client/testing';
import { createMultiplayerLinkClient } from '@product/game-matchmaking-client/multiplayer-link-client';
import { useProfileScreenSlots } from '@product/profile-client/profile-screen-slots';
import { cleanup, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { fakeSyncEngine } from './fake-sync-engine';

afterEach(cleanup);

function SlotsUnderTest() {
  const slots = useProfileScreenSlots();
  return (
    <Observation subject="sequence">
      {slots.headToHead?.('morgan', () => 'Morgan')}
      {slots.matchActivity?.()}
      {slots.leaderboard?.()}
    </Observation>
  );
}

// regression: layout-shift-profile-match-slots-pop-in
test('the profile match sections hold their place while their code and rules download', () => {
  const rulesNeverArrive = (): Promise<TurnGames> =>
    new Promise<TurnGames>(() => undefined);
  const client = createMultiplayerLinkClient(rulesNeverArrive);
  const stillReading = fakeSyncEngine({
    openQuery: () => ({
      getSnapshot: () => ({ availability: 'reading' }),
      subscribe: () => () => undefined,
    }),
  });
  const { container } = renderWithI18n(() => (
    <SyncEngineProvider value={stillReading}>
      {client.chrome?.({
        get children() {
          return <SlotsUnderTest />;
        },
      })}
    </SyncEngineProvider>
  ));
  flush();
  const view = within(container);
  expect(view.getByText('You and Morgan')).toBeDefined();
  expect(view.getByText('Match stats')).toBeDefined();
  expect(view.getByText('Recent match activity')).toBeDefined();
  expect(view.getByTestId('profile-match-leaderboard')).toBeDefined();
});
