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
  'at %ipx players, settings and cancel share one column above Start',
  (width) => {
    mountFrame(
      () => setupProps({ setup: hostSetup({ options: CLOCK }) }),
      width
    );
    const seats = screen.getByTestId('game-session-setup-seats');
    const settings = screen.getByTestId('game-session-options');
    const cancel = screen.getByTestId('game-session-cancel');
    const start = screen.getByTestId('game-session-start');
    const body = seats.closest('[data-component="ScrollView"]');
    expect(body?.contains(settings)).toBe(true);
    expect(body?.contains(cancel)).toBe(true);
    expect(follows(seats, settings)).toBe(true);
    expect(follows(settings, cancel)).toBe(true);
    expect(follows(cancel, start)).toBe(true);
    expect(cancel.dataset['variant']).toBeUndefined();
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
    'Create game'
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

test('the host keeps a read-only row above settings until a seat reopens', () => {
  const [open, setOpen] = createSignal(true);
  let shares = 0;
  mountFrame(() =>
    setupProps({
      onShare: () => {
        shares += 1;
      },
      setup: hostSetup({
        options: CLOCK,
        seats: [
          setupSeat('white', { kind: 'person', person: 'avery' }, 'Avery', {
            host: true,
            own: true,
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
    })
  );
  const share = () => screen.getByTestId('game-session-share-table');
  fireEvent.click(share());
  expect(shares).toBe(1);
  setOpen(false);
  flush();
  const status = screen.getByText('No open seats');
  expect(follows(status, screen.getByTestId('game-session-options'))).toBe(
    true
  );
  fireEvent.click(status);
  expect(shares).toBe(1);
  setOpen(true);
  flush();
  fireEvent.click(share());
  expect(shares).toBe(2);
});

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
