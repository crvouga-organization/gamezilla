import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@libs/game-session-client-ts/game-frame-empty';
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

function side(): HTMLElement {
  const found = document.querySelector<HTMLElement>(
    '[data-component="GameLobbyScreen"] > aside'
  );
  if (found === null) throw new Error('The lobby has no second column');
  return found;
}

function follows(earlier: Element, later: Element): boolean {
  return (
    (earlier.compareDocumentPosition(later) &
      Node.DOCUMENT_POSITION_FOLLOWING) !==
    0
  );
}

test('on a wide screen the settings, Start and cancelling sit beside the players', () => {
  mountFrame(() => setupProps({ setup: hostSetup({ options: CLOCK }) }), 1440);
  const settings = screen.getByTestId('game-session-options');
  const start = screen.getByTestId('game-session-start');
  const cancel = screen.getByTestId('game-session-cancel');
  expect(side().contains(settings)).toBe(true);
  expect(side().contains(start)).toBe(true);
  expect(side().contains(cancel)).toBe(true);
  expect(side().contains(screen.getByTestId('game-session-setup-seats'))).toBe(
    false
  );
  expect(follows(settings, start)).toBe(true);
  expect(follows(start, cancel)).toBe(true);
});

test('on a phone cancelling closes the scrolling body, after the settings and out of the dock', () => {
  mountFrame(() => setupProps({ setup: hostSetup({ options: CLOCK }) }));
  const dock = document.querySelector('[data-component="GameLobbyDock"]');
  const cancel = screen.getByTestId('game-session-cancel');
  expect(dock?.contains(cancel)).toBe(false);
  expect(follows(screen.getByTestId('game-session-options'), cancel)).toBe(
    true
  );
  expect(cancel.dataset['variant']).toBeUndefined();
  expect(
    document.querySelector('[data-component="GameLobbyScreen"] > aside')
  ).toBeNull();
});

test("the viewer's own seat says You, for the host as for a guest", () => {
  mountFrame(() => setupProps());
  expect(screen.getByTestId('game-session-white-you').textContent).toBe('You');
  expect(screen.getByTestId('game-session-white-host')).toBeDefined();
  expect(screen.queryByTestId('game-session-black-you')).toBeNull();
});

test('a readiness held back by the private setup says so beside the command', () => {
  mountFrame(() =>
    setupProps({
      setup: hostSetup({
        privateSetup: { complete: false, locked: false },
        start: {
          reason: { kind: 'unready', count: 1 },
          hostStarts: false,
          readiness: { ready: false, blocked: true },
          canStart: true,
        },
      }),
    })
  );
  expect(
    screen.getByTestId('game-session-ready').hasAttribute('disabled')
  ).toBe(true);
  expect(screen.getByTestId('game-session-startable').textContent).toBe(
    'Finish your private setup to get ready.'
  );
});

test('the people to invite are named once over the list, and each row names its press', () => {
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
  const list = screen.getByTestId('play-friend-opponents');
  expect(list.textContent).toContain('Invite someone here to play');
  const row = screen.getByTestId('play-friend-challenge');
  expect(row.textContent).toContain('bob');
  expect(row.textContent).not.toContain('Invite');
  expect(row.getAttribute('aria-label')).toBe('Invite bob to play');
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

test('a ready host gets Start and the option to take readiness back in one command row', () => {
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
    screen
      .getByTestId('game-session-ready')
      .closest('[data-component="GameActions"]');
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
