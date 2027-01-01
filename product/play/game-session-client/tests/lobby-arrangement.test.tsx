import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  frameProps,
  hostSetup,
  mountFrame,
  setupProps,
  setupSeat,
} from './frame-fixture';

afterEach(cleanup);

const CLOCK = {
  players: null,
  groups: [],
  position: 'fixture',
  editable: true,
  clock: { minutes: 5, increment: 3 },
};

function follows(earlier: Element, later: Element): boolean {
  return (
    (earlier.compareDocumentPosition(later) &
      Node.DOCUMENT_POSITION_FOLLOWING) !==
    0
  );
}

test.each([390, 1440])(
  'at %ipx players and settings share one column above Start',
  (width) => {
    mountFrame(
      () => setupProps({ setup: hostSetup({ options: CLOCK }) }),
      width
    );
    const seats = screen.getByTestId('game-session-setup-seats');
    const settings = screen.getByTestId('game-session-setup-clock');
    expect(screen.queryByTestId('game-session-cancel')).toBeNull();
    const start = screen.getByTestId('game-session-start');
    const body = seats.closest('[data-component="ScrollView"]');
    expect(body?.contains(settings)).toBe(true);

    expect(follows(seats, settings)).toBe(true);
    expect(follows(settings, start)).toBe(true);
    expect(start.closest('[data-component="GameLobbyDock"]')).not.toBeNull();
    expect(
      document.querySelector('[data-component="GameLobbyScreen"] > aside')
    ).toBeNull();
  }
);

test("the viewer's own seat says You, for the host as for a guest", () => {
  mountFrame(() => setupProps());
  expect(screen.getByTestId('game-session-white-you').textContent).toBe('You');
  expect(screen.getByTestId('game-session-white-host')).toBeDefined();
  expect(screen.queryByTestId('game-session-black-you')).toBeNull();
});

test('reconnecting before the host presses Start leaves the table in setup', () => {
  const [connected, setConnected] = createSignal(false);
  const choices: string[] = [];
  mountFrame(() =>
    setupProps({
      connection: connected() ? 'online' : 'needed',
      onChoose: async (choice) => {
        choices.push(choice.operation);
      },
    })
  );
  const notice = () => screen.queryByTestId('game-session-connection-needed');
  expect(notice()).toHaveTextContent('This game needs a connection to start.');
  expect(
    screen.getByRole('button', { name: 'Start when back online' })
  ).toBeEnabled();
  setConnected(true);
  flush();
  expect(notice()).toBeNull();
  expect(choices).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Start game' }));
  expect(choices).toEqual(['start']);
});

test('lobby readiness stays available without a pre-game private setup board', () => {
  mountFrame(() =>
    setupProps({
      setup: hostSetup({
        start: {
          reason: { kind: 'unready', count: 1 },
          hostStarts: false,
          readiness: { ready: false, blocked: false },
          canStart: true,
        },
      }),
    })
  );
  expect(
    screen.getByTestId('game-session-ready').hasAttribute('disabled')
  ).toBe(false);
  expect(screen.queryByTestId('game-session-setup')).toBeNull();
});

test('setup keeps the roster and targeted invitations in space People', () => {
  mountFrame(() =>
    frameProps({
      phase: 'none',
      status: null,
      viewerSide: null,
      play: FRAME_NO_PLAY,
      record: null,
      canCreate: true,
      opponents: [{ person: 'bob-id', plainName: 'bob', disabled: false }],
    })
  );
  expect(screen.queryByTestId('play-friend-opponents')).toBeNull();
  expect(screen.queryByTestId('play-friend-challenge')).toBeNull();
  expect(screen.getByTestId('game-session-create')).toHaveTextContent(
    "I'm ready"
  );
});

test('at a bot table shared with another person, readiness can still be taken back', () => {
  mountFrame(
    () =>
      setupProps({
        setup: hostSetup({
          seats: [
            setupSeat(
              'white',
              { kind: 'person', person: 'avery-id' },
              'avery',
              {
                host: true,
                own: true,
                ready: true,
              }
            ),
            setupSeat('black', { kind: 'person', person: 'jo-id' }, 'jo', {
              ready: true,
            }),
          ],
        }),
      }),
    390,
    'vs-bot'
  );
  expect(screen.getByTestId('game-session-ready').textContent).toBe(
    "I'm not ready"
  );
});

test.each([390, 1440])(
  'at %ipx inviting leads until the last open seat fills',
  (width) => {
    const [open, setOpen] = createSignal(true);
    let shares = 0;
    mountFrame(
      () =>
        setupProps({
          onShare: () => {
            shares += 1;
          },
          setup: hostSetup({
            options: CLOCK,
            start: {
              ...hostSetup().start,
              reason: open()
                ? { kind: 'open-seats', count: 1 }
                : { kind: 'invitations', count: 1 },
            },
            seats: [
              setupSeat('white', { kind: 'person', person: 'avery' }, 'Avery', {
                host: true,
                own: true,
                ready: true,
              }),
              open()
                ? setupSeat('black', { kind: 'open' }, 'Open')
                : setupSeat(
                    'black',
                    { kind: 'invitation', person: 'jordan' },
                    'Jordan'
                  ),
            ],
          }),
        }),
      width
    );
    const share = () => screen.getByTestId('game-session-share-table');
    expect(share().closest('[data-component="GameLobbyDock"]')).not.toBeNull();
    expect(share().dataset['variant']).toBe('solid');
    expect(screen.queryByTestId('game-session-start')).toBeNull();
    expect(screen.getByTestId('game-session-ready')).toHaveTextContent(
      "I'm not ready"
    );
    fireEvent.click(share());
    expect(shares).toBe(1);
    setOpen(false);
    flush();
    expect(screen.queryByTestId('game-session-share-table')).toBeNull();
    expect(screen.queryByText('No open seats')).toBeNull();
    expect(screen.getByTestId('game-session-ready')).toBeEnabled();
    setOpen(true);
    flush();
    fireEvent.click(share());
    expect(shares).toBe(2);
  }
);

test('the host reserves Start above the readiness command through a live update', () => {
  const [ready, setReady] = createSignal(false);
  mountFrame(() =>
    setupProps({
      setup: hostSetup({
        start: {
          ...hostSetup().start,
          readiness: { ready: ready(), blocked: false },
        },
      }),
    })
  );
  const commandRow = () =>
    screen.getByTestId('game-session-ready').closest('[data-reserve-start]');
  const row = commandRow();
  expect(row).not.toBeNull();
  expect(screen.queryByTestId('game-session-start')).toBeNull();
  setReady(true);
  flush();
  expect(commandRow()).toBe(row);
  expect(row?.contains(screen.getByTestId('game-session-start'))).toBe(true);
  expect(screen.getByTestId('game-session-ready').textContent).toBe(
    "I'm not ready"
  );
});

test('an invited player answers the invitation before taking another open seat', () => {
  mountFrame(() =>
    setupProps({
      viewerSide: null,
      play: FRAME_NO_PLAY,
      setup: hostSetup({
        takeSeat: 'red',
        seats: [
          setupSeat('white', { kind: 'person', person: 'a' }, 'Avery'),
          setupSeat('black', { kind: 'invitation', person: 'j' }, 'Jordan', {
            invitation: {
              mine: true,
              inviter: 'a',
              inviterName: 'Avery',
              canAnswer: true,
              canRevoke: false,
            },
          }),
          setupSeat('red', { kind: 'open' }, 'Open', { canSit: true }),
        ],
        start: {
          canStart: false,
          hostStarts: false,
          readiness: null,
          reason: { kind: 'open-seats', count: 1 },
        },
      }),
    })
  );
  expect(screen.getByTestId('game-session-black-accept')).toBeEnabled();
  expect(screen.getByTestId('game-session-black-decline')).toBeEnabled();
  expect(screen.queryByTestId('game-session-take-seat')).toBeNull();
});
