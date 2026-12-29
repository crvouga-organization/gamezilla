import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import { moverName } from '@product/game-session-client/game-frame-play-line';
import type { FrameSetup } from '@product/game-session-client/game-frame-view-types';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  HOST_CHOICES,
  hostSetup,
  mountFrame,
  playSeat,
  setupProps,
  setupSeat,
} from './frame-fixture';

afterEach(cleanup);

function openTable(declined: { person: string; plainName: string }[]) {
  mountFrame(() =>
    setupProps({
      setup: hostSetup({
        declined,
        seats: [
          setupSeat('white', { kind: 'person', person: 'avery-id' }, 'avery', {
            host: true,
            own: true,
            ready: true,
          }),
          setupSeat('black', { kind: 'open' }, 'Open seat', {
            choices: HOST_CHOICES,
          }),
        ],
      }),
    })
  );
}

// regression: declined-invitation-untold
test('the host is told who declined and that the seat is open again', () => {
  openTable([{ person: 'jordan-id', plainName: 'jordan' }]);
  const told = screen.getByTestId('game-session-declined');
  expect(told.textContent).toContain('jordan');
  expect(told.textContent).toContain(
    'declined your invitation. The seat is open again.'
  );
});

const AVERY = setupSeat('white', { kind: 'person', person: 'a' }, 'avery', {
  host: true,
  ready: true,
});
const OPEN: FrameSetup = hostSetup({
  viewerNotice: 'Sit in an open seat to play, or stay to watch.',
  takeSeat: 'black',
  seats: [AVERY, setupSeat('black', { kind: 'open' }, 'Open seat')],
  start: {
    reason: { kind: 'open-seats', count: 1 },
    hostStarts: false,
    readiness: null,
    canStart: false,
  },
});
const INVITED: FrameSetup = {
  ...OPEN,
  viewerNotice: "You'll watch unless a seat opens.",
  takeSeat: null,
  seats: [
    AVERY,
    setupSeat('black', { kind: 'invitation', person: 'j' }, 'jordan', {
      invitation: {
        mine: true,
        inviter: 'a',
        inviterName: 'avery',
        canAnswer: true,
        canRevoke: false,
      },
    }),
  ],
  start: { ...OPEN.start, reason: { kind: 'invitations', count: 1 } },
};
const WATCHED: FrameSetup = {
  ...OPEN,
  viewerNotice: "All seats are taken. You'll watch.",
  takeSeat: null,
  seats: [
    AVERY,
    setupSeat('black', { kind: 'person', person: 's' }, 'sam', { ready: true }),
  ],
  start: { ...OPEN.start, reason: null },
};

function setupPage(first: FrameSetup) {
  const [setup, change] = createSignal(first);
  mountFrame(() =>
    setupProps({ viewerSide: null, play: FRAME_NO_PLAY, setup: setup() })
  );
  const seats = screen.getByTestId('game-session-setup-seats');
  return {
    page: () => [
      ...present(seats.parentElement, 'the page of the setup').children,
    ],
    told: () =>
      [
        ...present(
          document.querySelector(
            '[data-component="GameLobbyDock"] > :first-child'
          ),
          'the lines over the command'
        ).children,
      ].map((line) => line.textContent),
    become: (next: FrameSetup) => {
      change(next);
      flush();
    },
  };
}

// regression: setup-options-jump-when-invited
test('an invitation is told over its answer, so nothing on the page above it moves', () => {
  const table = setupPage(OPEN);
  const page = table.page();
  expect(table.told()).toEqual([
    'Sit in an open seat to play, or stay to watch.',
  ]);
  table.become(INVITED);
  expect(table.told()).toEqual(['avery invites you to play Second side.']);
  expect(screen.getByTestId('game-session-black-accept')).toBeEnabled();
  expect(table.page()).toEqual(page);
  table.become(WATCHED);
  expect(table.told()).toEqual([
    "All seats are taken. You'll watch.",
    'Waiting for the host to start.',
  ]);
  expect(table.page()).toEqual(page);
});

test('a table nobody declined says nothing about invitations', () => {
  openTable([]);
  expect(screen.queryByTestId('game-session-declined')).toBeNull();
});

test('a name too long for the turn line gives way to the side it plays', () => {
  const table = (name: string) => ({
    shape: 'strip' as const,
    near: playSeat('white', name, { deciding: true, sideLabel: 'White' }),
    others: [playSeat('black', 'jordan')],
  });
  expect(moverName(table('avery'))).toBe('avery');
  expect(moverName(table('TotalDonkey6491'))).toBe('White');
});
