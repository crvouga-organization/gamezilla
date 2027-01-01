import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  type TournamentRequest,
  tournamentRevision,
} from '@product/game-session-shared/space-tournament';
import { AVERY, SAM } from '@product/spaces-client/spaces-story.example';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import {
  STORY_NOW,
  TournamentStory,
  tournament,
} from '../src/tournament-story.example';

afterEach(cleanup);

function registration(options: readonly string[] | undefined, host = true) {
  const time = createHarnessClock({ startMs: STORY_NOW });
  const sent: TournamentRequest[] = [];
  const entry = tournament({
    options: options?.slice(),
    format: 'arena',
    durationMinutes: 5,
    startsAt: STORY_NOW,
  });
  const args = {
    entries: [entry],
    games: [],
    current: null,
    host,
    me: host ? AVERY.id : SAM.id,
    fourSeats: false,
    synced: true,
    pending: false,
    error: '',
    onSend: (request: TournamentRequest) => sent.push(request),
    onSelect: () => {},
  };
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext collection={{ width: 390, height: 720 }}>
        <TournamentStory args={args} />
      </TaskContext>
    </ClockProvider>
  ));
  return { entry, sent };
}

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
  expect(
    screen.getByRole('dialog', { name: 'Cancel registration for everyone?' })
  ).toHaveTextContent('Everyone loses their place.');
  return cancel;
}

test('only the cancellation decision is actionable until the host goes back', () => {
  const { sent } = registration(['target-5']);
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
});

test('a host can leave and cancel an obsolete Arena but cannot start its clock', () => {
  const { entry, sent } = registration(['target-9']);
  expect(screen.getByTestId('tournament-start')).toBeDisabled();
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
  expect(screen.queryByTestId('tournament-start')).toBeNull();
  fireEvent.click(screen.getByTestId('tournament-join'));
  expect(sent).toEqual([{ operation: 'join', id: entry.id }]);
});
