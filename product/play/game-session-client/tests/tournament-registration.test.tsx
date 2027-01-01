import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  type Tournament,
  type TournamentRequest,
  tournamentRevision,
} from '@product/game-session-shared/space-tournament';
import { AVERY, SAM } from '@product/spaces-client/spaces-story.example';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createRoot, createSignal, flush } from 'solid-js';
import { useRegistrationCancellation } from '../src/tournament-registration';
import {
  STORY_NOW,
  TournamentStory,
  tournament,
} from '../src/tournament-story.example';
import { tournamentActions } from './tournament-controls-fixture';

afterEach(cleanup);

function registration(
  options: readonly string[] | undefined,
  host = true,
  width = 390,
  setup: Partial<Pick<Tournament, 'startsAt' | 'players'>> = {}
) {
  const time = createHarnessClock({ startMs: STORY_NOW });
  const viewport = { width, height: 844 };
  const [synced, setSynced] = createSignal(true);
  const [error, setError] = createSignal('');
  const sent: TournamentRequest[] = [];
  const entry = tournament({
    options: options?.slice(),
    format: 'arena',
    durationMinutes: 5,
    startsAt: STORY_NOW,
    ...setup,
  });
  const args = {
    entries: [entry],
    games: [],
    current: null,
    host,
    me: host ? AVERY.id : SAM.id,
    fourSeats: false,
    get synced() {
      return synced();
    },
    pending: false,
    get error() {
      return error();
    },
    onSend: (request: TournamentRequest) => sent.push(request),
    onSelect: () => {},
  };
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext collection={viewport} viewport={viewport}>
        <TournamentStory args={args} />
      </TaskContext>
    </ClockProvider>
  ));
  return { entry, sent, setSynced, setError, clock: time.clock };
}

test('the host can start on time without being told to wait for the host', () => {
  const { clock, entry, sent } = registration([], true, 390, {
    startsAt: STORY_NOW + 60_000,
  });
  const start = screen.getByTestId('tournament-start');
  expect(start).toBeDisabled();
  expect(start).toHaveAccessibleDescription(
    'Waiting for the scheduled start time.'
  );
  fireEvent.click(start);
  expect(sent).toEqual([]);
  clock.advance(60_000);
  flush();
  expect(start).toBeEnabled();
  expect(start).not.toHaveAttribute('aria-describedby');
  expect(screen.queryByText(/Waiting for the host/)).toBeNull();
  fireEvent.click(start);
  expect(sent).toEqual([
    { operation: 'start', id: entry.id, expected: tournamentRevision(entry) },
  ]);
});

test('a short roster explains why the host cannot start after the scheduled time', () => {
  registration([], true, 390, { players: [AVERY.id] });
  const start = screen.getByTestId('tournament-start');
  expect(start).toBeDisabled();
  expect(start).toHaveAccessibleDescription('Waiting for one more player.');
  expect(screen.queryByText(/Waiting for the host/)).toBeNull();
  expect(screen.getByTestId('tournament-share')).toBeEnabled();
});

test('the host can invite the first entrant while keeping every seat free', () => {
  const { sent } = registration([], true, 390, { players: [] });
  expect(screen.getByTestId('tournament-join')).toBeEnabled();
  expect(screen.getByTestId('tournament-share')).toBeEnabled();
  expect(screen.getByTestId('tournament-start')).toBeDisabled();
  expect(sent).toEqual([]);
});

test('registered guests wait for the host once the scheduled start arrives', () => {
  const { clock } = registration([], false, 1440, {
    players: [AVERY.id, SAM.id],
    startsAt: STORY_NOW + 60_000,
  });
  expect(screen.queryByText(/Waiting for the host/)).toBeNull();
  clock.advance(60_000);
  flush();
  expect(screen.getByText(/Waiting for the host to start/)).toBeVisible();
  expect(screen.queryByTestId('tournament-start')).toBeNull();
  expect(screen.getByTestId('tournament-leave')).toBeEnabled();
});

function openCancellation() {
  const manage = screen.getByRole('button', { name: 'Manage registration' });
  expect(manage).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(manage);
  flush();
  const cancel = screen.getByRole('button', { name: 'Cancel registration' });
  expect(cancel).toHaveAttribute('aria-haspopup', 'dialog');
  cancel.focus();
  fireEvent.click(cancel);
  flush();
  const dialog = screen.getByRole('dialog', {
    name: 'Cancel registration for everyone?',
  });
  expect(dialog).toHaveFocus();
  expect(dialog).toHaveTextContent('Everyone loses their place.');
  return cancel;
}

test.each([390, 1440])(
  'only the cancellation decision is actionable until the host goes back at width %i',
  (width) => {
    const { sent } = registration(['target-5'], true, width);
    const start = screen.getByTestId('tournament-start');
    const leave = screen.getByTestId('tournament-leave');
    const invite = screen.getByTestId('tournament-share');
    expect(start).toBeEnabled();
    const cancel = openCancellation();
    expect(start).toBeDisabled();
    expect(leave).toBeDisabled();
    expect(invite).toBeDisabled();
    fireEvent.click(start);
    fireEvent.click(leave);
    fireEvent.click(screen.getByRole('button', { name: 'Go back' }));
    flush();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(cancel).toHaveFocus();
    expect(start).toBeEnabled();
    expect(leave).toBeEnabled();
    expect(invite).toBeEnabled();
    expect(sent).toEqual([]);
  }
);

test('losing the connection dismisses the decision and explains how to retry', () => {
  const { sent, setSynced } = registration([]);
  const cancel = openCancellation();
  setSynced(false);
  flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByTestId('tournament-feedback')).toHaveTextContent(
    /Reconnect/
  );
  expect(cancel).toBeDisabled();
  setSynced(true);
  flush();
  expect(cancel).toBeEnabled();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(sent).toEqual([]);
});

test('a refused cancellation keeps the roster and offers a fresh decision', () => {
  const { entry, sent, setError } = registration([]);
  const cancel = openCancellation();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel for everyone' }));
  setError('Check the roster and space permissions, then try again.');
  flush();
  expect(sent).toEqual([
    { operation: 'close', id: entry.id, expected: tournamentRevision(entry) },
  ]);
  expect(screen.getByTestId('tournament-feedback')).toHaveTextContent(
    /space permissions/
  );
  expect(screen.getByTestId('tournament-registration')).toHaveTextContent(
    '4/8 players'
  );
  expect(screen.getByTestId('tournament-start')).toBeEnabled();
  expect(cancel).toBeEnabled();
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('a changed roster invalidates cancellation even if the same people rejoin', () => {
  const sent: TournamentRequest[] = [];
  const original = tournament();
  const [entry, update] = createSignal(original);
  const { decision, dispose } = createRoot((dispose) => ({
    decision: useRegistrationCancellation(entry, tournamentActions({}, sent)),
    dispose,
  }));
  decision.ask();
  flush();
  update({ ...original, players: [...original.players] });
  flush();
  expect(decision.open()).toBe(true);
  update({ ...original, players: original.players.slice(1) });
  flush();
  expect(decision.open()).toBe(false);
  update(original);
  flush();
  decision.confirm();
  expect(sent).toEqual([]);
  dispose();
});

test('a host can leave and cancel an obsolete Arena but cannot start its clock', () => {
  const { entry, sent } = registration(['target-9']);
  expect(screen.getByTestId('tournament-start')).toBeDisabled();
  expect(screen.queryByTestId('tournament-share')).toBeNull();
  expect(screen.getByRole('contentinfo')).toHaveTextContent(
    /rules are unavailable/i
  );
  expect(screen.queryByText(/Waiting for the host/)).toBeNull();
  expect(screen.queryByTestId('tournament-share')).toBeNull();
  fireEvent.click(screen.getByTestId('tournament-start'));
  fireEvent.click(screen.getByTestId('tournament-leave'));
  openCancellation();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel for everyone' }));
  expect(sent).toEqual([
    { operation: 'leave', id: entry.id },
    { operation: 'close', id: entry.id, expected: tournamentRevision(entry) },
  ]);
});

test('guests cannot join a saved variant that now scores cooperatively', () => {
  const { sent } = registration(['team'], false);
  const join = screen.getByTestId('tournament-join');
  expect(join).toBeDisabled();
  expect(join).toHaveAccessibleDescription(/rules are unavailable/i);
  expect(screen.getByRole('contentinfo')).toHaveTextContent(
    /rules are unavailable/i
  );
  fireEvent.click(join);
  expect(sent).toEqual([]);
});

test.each([{ options: undefined }, { options: [] }, { options: ['target-5'] }])(
  'the host can start a playable Arena with options %j',
  ({ options }) => {
    const { entry, sent } = registration(options);
    fireEvent.click(screen.getByTestId('tournament-start'));
    expect(sent).toEqual([
      { operation: 'start', id: entry.id, expected: tournamentRevision(entry) },
    ]);
  }
);

test('guests can join a playable fixed variant', () => {
  const { entry, sent } = registration(['target-5'], false);
  expect(screen.queryByTestId('tournament-manage')).toBeNull();
  expect(screen.queryByTestId('tournament-share')).toBeNull();
  expect(screen.queryByTestId('tournament-start')).toBeNull();
  fireEvent.click(screen.getByTestId('tournament-join'));
  expect(sent).toEqual([{ operation: 'join', id: entry.id }]);
});
