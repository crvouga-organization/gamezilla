import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { createMultiplayerLinkClient } from '@product/game-matchmaking-client/multiplayer-link-client';
import { useProfileScreenSlots } from '@product/profile-client/profile-screen-slots';
import { cleanup, within } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';
import { fakeSyncEngine } from './fake-sync-engine';

afterEach(cleanup);

type Slots = ReturnType<typeof useProfileScreenSlots>;

function SlotsUnderTest(props: { show: (slots: Slots) => JSX.Element }) {
  const slots = useProfileScreenSlots();
  return <Observation subject="sequence">{props.show(slots)}</Observation>;
}

function whileRulesDownload(show: (slots: Slots) => JSX.Element) {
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
    <TaskContext viewport={{ width: 390, height: 844 }}>
      <SyncEngineProvider value={stillReading}>
        {client.chrome?.({
          get children() {
            return <SlotsUnderTest show={show} />;
          },
        })}
      </SyncEngineProvider>
    </TaskContext>
  ));
  flush();
  return container;
}

// regression: layout-shift-profile-match-slots-pop-in
test('the profile match sections hold their place while their code and rules download', () => {
  const view = within(
    whileRulesDownload((slots) => (
      <>
        {slots.headToHead?.('morgan', () => 'Morgan')}
        {slots.matchActivity?.()}
        {slots.leaderboard?.()}
      </>
    ))
  );
  expect(view.getByText('You and Morgan')).toBeDefined();
  expect(view.getByText('Match stats')).toBeDefined();
  expect(view.getByText('Recent match activity')).toBeDefined();
  expect(view.getByTestId('profile-match-leaderboard')).toBeDefined();
});

// regression: the-match-section-stood-in-for-a-game-picture
test('a game picture in the activity list holds only its own square on the way', () => {
  const container = whileRulesDownload((slots) =>
    slots.gameArt?.('fixture-game')
  );
  expect(container.querySelectorAll('[data-size="md"]')).toHaveLength(1);
  expect(container.textContent).toBe('');
});
