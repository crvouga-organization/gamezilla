import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { OFFLINE_STATUS, readable } from '@platform/room-client/room-client';
import {
  type AnyRoomClient,
  RoomClientsProvider,
} from '@platform/room-client/room-clients-context';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  ArenaDuration,
  ArenaTime,
  ArenaWithdrawal,
  useArenaExpired,
} from '@product/game-session-client/tournament-arena';
import {
  type GameSession,
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import type {
  Tournament,
  TournamentRequest,
} from '@product/game-session-shared/space-tournament';
import { SpacesNavProvider } from '@product/spaces-client/spaces-nav-context';
import { SPACE_ROOM_NAME } from '@product/spaces-client/use-space-room-selector';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { SyncedClock } from './synced-clock-fixture';

afterEach(cleanup);

test('the host can choose each Arena duration in minutes', () => {
  const [minutes, change] = createSignal(15);
  renderWithI18n(() => (
    <TaskContext>
      <ArenaDuration minutes={minutes()} change={change} />
    </TaskContext>
  ));
  const trigger = screen.getByTestId('tournament-duration');
  expect(trigger).toHaveAttribute('aria-haspopup', 'listbox');
  for (const value of [5, 15, 30, 60]) {
    fireEvent.click(trigger);
    const option = screen.getByTestId(`tournament-duration-${value}`);
    expect(option.textContent).toContain(`${value} min`);
    fireEvent.click(option);
    flush();
    expect(minutes()).toBe(value);
    expect(trigger.textContent).toContain(`${value} min`);
  }
});

function arena(initial?: number, serverAheadMs = 0) {
  const { clock, timers } = createHarnessClock();
  const [endsAt, setEnd] = createSignal(initial);
  const [closed, close] = createSignal(false);
  let expired = () => false;
  function Arena() {
    expired = useArenaExpired(endsAt);
    return <ArenaTime endsAt={endsAt()} minutes={15} closed={closed()} />;
  }
  const view = renderWithI18n(() => (
    <SyncedClock time={{ clock, timers }} serverAheadMs={serverAheadMs}>
      <TaskContext scope="content">
        <Arena />
      </TaskContext>
    </SyncedClock>
  ));
  const time = () => screen.getByTestId('tournament-arena-time').textContent;
  return { clock, setEnd, close, expired, time, unmount: view.unmount };
}

test('only phase changes are announced as the Arena counts down to the exact deadline', () => {
  const { clock, setEnd, expired, time } = arena();
  const status = screen.getByRole('status');
  expect(time()).toContain('15 min');
  expect(expired()).toBe(false);
  expect(clock.nextDueAt()).toBeNull();
  setEnd(60_250);
  flush();
  expect(time()).toContain('1:01 remaining');
  expect(status.textContent).toBe('Arena in progress.');
  clock.advance(250);
  flush();
  expect(time()).toContain('1:00 remaining');
  clock.advance(59_999);
  flush();
  expect(time()).toContain('0:01 remaining');
  expect(status.textContent).toBe('Arena in progress.');
  expect(expired()).toBe(false);
  clock.advance(1);
  flush();
  expect(expired()).toBe(true);
  expect(status.textContent).toContain('No new games can start');
  expect(status.textContent).toContain('Games already underway still count');
  expect(time()).not.toContain('remaining');
  expect(clock.nextDueAt()).toBeNull();
});

test('replacing or removing the deadline cancels stale timers', () => {
  const { clock, setEnd, expired, time, unmount } = arena(0);
  expect(expired()).toBe(true);
  expect(time()).toContain('No new games');
  setEnd(1_000);
  flush();
  setEnd(61_000);
  flush();
  clock.advance(1_000);
  flush();
  expect(expired()).toBe(false);
  expect(time()).toContain('1:00 remaining');
  setEnd(undefined);
  flush();
  expect(expired()).toBe(false);
  expect(time()).toContain('15 min');
  expect(clock.nextDueAt()).toBeNull();
  setEnd(30_000);
  flush();
  unmount();
  expect(clock.nextDueAt()).toBeNull();
});

test('the Arena countdown is right on a device half a minute slow', () => {
  const { clock, time, expired } = arena(90_000, 30_000);
  expect(time()).toContain('1:00 remaining');
  clock.advance(59_999);
  flush();
  expect(expired()).toBe(false);
  clock.advance(1);
  flush();
  expect(expired()).toBe(true);
});

test('early closure stops the countdown even before the deadline', () => {
  const { clock, time, close } = arena(300_000);
  close(true);
  flush();
  expect(time()).toContain('No new games');
  expect(time()).not.toContain('remaining');
  expect(clock.nextDueAt()).toBe(300_000);
});

const event: Tournament = {
  id: 'arena',
  game: 'race',
  format: 'arena',
  durationMinutes: 5,
  createdAt: 0,
  endsAt: 300_000,
  seats: 2,
  players: ['alice', 'bob', 'dan'],
  first: 0,
  limit: null,
};

function fixed<T>(value: T) {
  return readable(
    () => value,
    () => () => {}
  );
}

function rooms(current: GameSession | null) {
  const room: AnyRoomClient = {
    state: fixed(GameSessionsAttr({ current, history: [] })),
    status: fixed(OFFLINE_STATUS),
    history: fixed([]),
    roster: fixed([]),
    command: () => {
      throw new Error('Unexpected room command');
    },
  };
  return new Map([[SPACE_ROOM_NAME, room]]);
}

function controls() {
  const [entry, update] = createSignal(event);
  const [me, viewer] = createSignal('alice');
  const [current, game] = createSignal<GameSession | null>(null);
  const [disabled, disable] = createSignal(false);
  const sent: TournamentRequest[] = [];
  const actions = {
    disabled,
    async send(request: TournamentRequest) {
      sent.push(request);
    },
  };
  renderWithI18n(() => (
    <TaskContext scope="content">
      <RoomClientsProvider rooms={rooms(current())}>
        <SpacesNavProvider>
          <ArenaWithdrawal entry={entry()} me={me()} actions={actions} />
        </SpacesNavProvider>
      </RoomClientsProvider>
    </TaskContext>
  ));
  return { sent, update, viewer, game, disable };
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
  flush();
}

test('pairings follow my confirmed state and send the current revision', () => {
  const { sent, update, disable } = controls();
  expect(screen.getByRole('status').textContent).toContain('keep your points');
  expect(screen.getByRole('status').textContent).toContain(
    'timer keeps running'
  );
  disable(true);
  flush();
  expect(screen.getByTestId('tournament-arena-pause')).toBeDisabled();
  disable(false);
  flush();
  click('Pause pairings');
  expect(sent).toEqual([{ operation: 'pause', id: 'arena', revision: 0 }]);
  expect(screen.queryByTestId('tournament-arena-resume')).toBeNull();
  update({
    ...event,
    pauses: [{ person: 'alice', first: 0, limit: null }],
    pauseRevision: 3,
  });
  flush();
  expect(screen.getByRole('status').textContent).toContain('Pairings paused');
  expect(screen.queryByTestId('tournament-arena-pause')).toBeNull();
  expect(screen.getByTestId('tournament-arena-resume')).toBeEnabled();
  click('Resume pairings');
  expect(sent[1]).toEqual({ operation: 'resume', id: 'arena', revision: 3 });
  update({
    ...event,
    pauses: [{ person: 'bob', first: 0, limit: null }],
    pauseRevision: 4,
  });
  flush();
  click('Pause pairings');
  expect(sent[2]).toEqual({ operation: 'pause', id: 'arena', revision: 4 });
});

test('withdrawal confirmation replaces pairing controls and can leave me paused', () => {
  const { sent, update } = controls();
  update({
    ...event,
    pauses: [{ person: 'alice', first: 0, limit: null }],
    pauseRevision: 1,
  });
  flush();
  click('Withdraw from Arena');
  expect(screen.queryByTestId('tournament-arena-resume')).toBeNull();
  expect(screen.queryByTestId('tournament-arena-pause')).toBeNull();
  click('Stay in Arena');
  expect(screen.getByTestId('tournament-arena-resume')).toBeEnabled();
  expect(sent).toEqual([]);
  click('Withdraw from Arena');
  click('Confirm withdrawal');
  expect(sent).toEqual([{ operation: 'withdraw', id: 'arena' }]);
});

test('only entrants without a setup or ongoing assignment can manage pairings', () => {
  const { viewer, game, update } = controls();
  const paired = {
    ...newGameSession({ id: 'game', creator: 'bob', position: 'race' }),
    tournamentPairing: event.id,
    tournamentSeats: ['alice', 'bob'],
  };
  game(paired);
  flush();
  expect(screen.queryAllByRole('button')).toHaveLength(0);
  game({ ...paired, status: 'active' });
  flush();
  expect(screen.queryAllByRole('button')).toHaveLength(0);
  viewer('dan');
  flush();
  expect(screen.getByTestId('tournament-arena-pause')).toBeEnabled();
  viewer('spectator');
  flush();
  expect(screen.queryAllByRole('button')).toHaveLength(0);
  viewer('alice');
  game({ ...paired, status: 'completed' });
  flush();
  expect(screen.getByTestId('tournament-arena-pause')).toBeEnabled();
  update({ ...event, withdrawals: [{ person: 'alice', first: 1 }] });
  flush();
  expect(screen.queryAllByRole('button')).toHaveLength(0);
});
