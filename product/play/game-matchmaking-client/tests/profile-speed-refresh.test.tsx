import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { QueryRegion } from '@platform/sync-engine-snapshots-client/query-region';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import type { MatchBoard } from '@product/game-matchmaking-shared/profile-match-queries';
import { boardOf } from '@product/game-matchmaking-shared/profile-match-standings';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  type MatchLeaderboardState,
  ProfileMatchLeaderboardView,
} from '../src/profile-match-leaderboard-view';

function chooseSpeed(name: string) {
  fireEvent.click(
    screen.getByRole('button', { name: /^Choose leaderboard speed(?: .+)?$/ })
  );
  fireEvent.click(screen.getByRole('option', { name }));
  flush();
}

const blitz = { white_id: 'alex', black_id: 'sam', outcome: 'white' };
const daily = { white_id: 'lee', black_id: 'alex', outcome: 'white' };
const combined = boardOf([blitz, daily]);

function mount() {
  const time = createHarnessClock();
  const [board, update] = createSignal<MatchLeaderboardState>({
    kind: 'ready',
    notice: null,
    values: {
      ...combined,
      games: [
        {
          id: 'game-a',
          name: 'Game A',
          speeds: ['blitz', 'daily'],
          ...combined,
        },
      ],
    },
  });
  const [fast, receiveFast] = createSignal<QueryRegion<MatchBoard>>({
    kind: 'reading',
  });
  const [slow, receiveSlow] = createSignal<QueryRegion<MatchBoard>>({
    kind: 'reading',
  });
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 320, height: 568 }}>
        <ProfileMatchLeaderboardView
          state={board()}
          myId="alex"
          name={(person) => person}
          onRetry={() => Promise.resolve()}
          readSpeed={({ speed }) => (speed === 'blitz' ? fast : slow)}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return { view, update, receiveFast, receiveSlow };
}

test('late speed results cannot replace the selected pool or resurrect standings after access changes', () => {
  const { view, update, receiveFast, receiveSlow } = mount();
  const row = (id: string) => view.queryByTestId('profile-standing-' + id);
  try {
    expect(view.getByText('Game A')).toBeVisible();
    expect(view.queryByTestId('profile-leaderboard-game')).toBeNull();
    expect(row('alex')).toBeTruthy();
    chooseSpeed('Blitz');
    expect(row('alex')).toBeNull();
    chooseSpeed('Daily');
    receiveSlow({ kind: 'ready', notice: null, values: boardOf([daily]) });
    flush();
    expect(row('lee')).toBeTruthy();
    expect(row('alex')?.textContent).toContain('#2');
    receiveFast({ kind: 'ready', notice: null, values: boardOf([blitz]) });
    flush();
    expect(row('sam')).toBeNull();
    expect(row('lee')).toBeTruthy();
    chooseSpeed('Blitz');
    expect(row('sam')).toBeTruthy();
    expect(row('lee')).toBeNull();
    receiveFast({ kind: 'denied' });
    flush();
    expect(row('alex')).toBeNull();
    expect(view.getByTestId('profile-leaderboard-denied')).toBeTruthy();
    update({ kind: 'denied' });
    receiveFast({ kind: 'ready', notice: null, values: boardOf([blitz]) });
    flush();
    expect(view.queryByTestId('profile-leaderboard-speed')).toBeNull();
    expect(view.queryAllByRole('listitem')).toHaveLength(0);
    expect(view.getByTestId('profile-leaderboard-denied')).toBeTruthy();
  } finally {
    view.unmount();
  }
});
