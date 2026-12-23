import { afterEach, expect, test } from 'bun:test';
import {
  frameOpenSides,
  useFrameViewer,
} from '@libs/game-session-client-ts/game-frame-viewer';
import { frameReservedChoices } from '@libs/game-session-client-ts/use-frame-seats';
import type { GameSessionInput } from '@libs/game-session-shared-ts/game-session-choice';
import { configureGameSession } from '@libs/game-session-shared-ts/game-session-configuration';
import {
  type GameSession,
  newGameSession,
  OPEN_GAME_SESSION_SIDE,
} from '@libs/game-session-shared-ts/game-session-state';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createRoot, createSignal, flush, untrack } from 'solid-js';
import { hostSetup, mountFrame, setupProps, setupSeat } from './frame-fixture';

afterEach(cleanup);

const casual = newGameSession({
  id: 'game',
  creator: 'avery',
  position: 'start',
  sides: ['white', 'black', 'red', 'blue'],
});

const paired: GameSession = {
  ...casual,
  tournamentPairing: 'round-1',
  tournamentSeats: ['jordan', 'avery', 'sky', 'sam'],
  white: OPEN_GAME_SESSION_SIDE,
  black: OPEN_GAME_SESSION_SIDE,
  red: { kind: 'person', person: 'sky' },
  blue: { kind: 'invitation', person: 'sam' },
};

const host = {
  myId: () => 'avery',
  canInvite: () => true,
  members: () => ['avery', 'jordan', 'sky', 'sam', 'alex'],
  inviteeNames: () => new Map([['jordan', 'Jordan']]),
};

test('only the player assigned to a released seat gets a join action, including the host', () => {
  const { viewer, setPerson, setGame, dispose } = createRoot((close) => {
    const [person, setPerson] = createSignal('spectator');
    const [game, setGame] = createSignal(paired);
    const viewer = useFrameViewer({
      current: game,
      myId: person,
      mySide: () => null,
      canJoin: () => true,
      canConfigure: () => person() === game().creator,
    });
    return { viewer, setPerson, setGame, dispose: close };
  });
  try {
    expect(viewer.role()).toBe('watcher');
    expect(viewer.openSides()).toEqual([]);
    setPerson('sam');
    flush();
    expect(viewer.openSides()).toEqual([]);
    setPerson('jordan');
    flush();
    expect(viewer.role()).toBe('member');
    expect(viewer.openSides()).toEqual(['white']);
    setPerson('avery');
    flush();
    expect(viewer.role()).toBe('member');
    expect(viewer.openSides()).toEqual(['black']);
    setGame(casual);
    flush();
    expect(viewer.role()).toBe('host');
    expect(viewer.openSides()).toEqual(frameOpenSides(casual));
  } finally {
    dispose();
  }
});

test('a tournament host can invite only the assigned member into a released seat', () => {
  const chosen: unknown[] = [];
  const choices = frameReservedChoices(paired, 'white', host);
  mountFrame(() =>
    setupProps({
      onShare: () => {},
      onChoose: (input) =>
        new Promise<void>((resolve) => {
          chosen.push(input);

          resolve();
        }),
      setup: hostSetup({
        seats: [
          setupSeat('white', { kind: 'open' }, '', { reserved: true, choices }),
          setupSeat('black', { kind: 'person', person: 'avery' }, 'Avery', {
            reserved: true,
            canLeave: true,
            own: true,
            host: true,
          }),
        ],
      }),
    })
  );
  expect(screen.queryByTestId('game-session-share-table')).toBeNull();
  expect(
    screen.getByTestId('game-session-white-choices').textContent
  ).toContain('Reserved');
  fireEvent.click(screen.getByTestId('game-session-white-choices'));
  for (const op of ['claim', 'take', 'local', 'close', 'open', 'search']) {
    expect(screen.queryByTestId(`game-session-white-${op}`)).toBeNull();
  }
  const invite = screen.getByTestId('game-session-white-invitable');
  expect(invite.textContent).toContain('Jordan');
  fireEvent.click(invite);
  expect(chosen).toEqual([
    { operation: 'invite', side: 'white', person: 'jordan' },
  ]);
});

test('the host cannot replace a seated player, a pending invitation or their own seat', () => {
  for (const side of ['black', 'red', 'blue'] as const) {
    expect(frameReservedChoices(paired, side, host)).toBeNull();
  }
  expect(
    frameReservedChoices(paired, 'white', { ...host, canInvite: () => false })
  ).toBeNull();
  expect(
    frameReservedChoices(paired, 'white', {
      ...host,
      members: () => ['avery', 'alex'],
    })
  ).toBeNull();
  expect(
    frameOpenSides({ ...paired, tournamentSeats: undefined }, 'alex')
  ).toEqual([]);
});

function jordanSeat(game: GameSession) {
  const holder = game.white;
  if (holder.kind === 'open') {
    return setupSeat('white', { kind: 'open' }, '', {
      reserved: true,
      canSit: frameOpenSides(game, 'jordan').includes('white'),
    });
  }
  if (holder.kind === 'invitation') {
    return setupSeat(
      'white',
      { kind: 'invitation', person: 'jordan' },
      'Jordan',
      {
        reserved: true,
        invitation: {
          mine: true,
          inviter: 'avery',
          inviterName: 'Avery',
          canAnswer: true,
          canRevoke: false,
        },
      }
    );
  }
  return setupSeat('white', { kind: 'person', person: 'jordan' }, 'Jordan', {
    reserved: true,
    own: true,
    canLeave: true,
  });
}

test('declining a pairing leaves the same seat available to reclaim and release', () => {
  const [game, setGame] = createSignal<GameSession>({
    ...paired,
    white: { kind: 'invitation', person: 'jordan' },
  });
  const chosen: unknown[] = [];
  const onChoose = (input: GameSessionInput) =>
    new Promise<void>((resolve) => {
      chosen.push(input);
      setGame((last) =>
        configureGameSession(
          last,
          { ...input, gameId: last.id, revision: last.revision },
          'jordan'
        )
      );
      resolve();
    });
  untrack(() =>
    mountFrame(() =>
      setupProps({
        onChoose,
        setup: hostSetup({
          seats: [
            jordanSeat(game()),
            setupSeat('black', { kind: 'open' }, '', { reserved: true }),
          ],
          takeSeat: frameOpenSides(game(), 'jordan')[0] ?? null,
          start: {
            reason: { kind: 'reserved-seats' },
            readiness: null,
            canStart: false,
            hostStarts: false,
          },
        }),
      })
    )
  );
  expect(screen.queryByTestId('game-session-white-choices')).toBeNull();
  expect(screen.queryByTestId('game-session-take-seat')).toBeNull();
  fireEvent.click(screen.getByTestId('game-session-white-decline'));
  expect(screen.getByTestId('game-session-white-person').textContent).toContain(
    'Your tournament seat'
  );
  expect(screen.queryByTestId('game-session-black-choices')).toBeNull();
  fireEvent.click(screen.getByTestId('game-session-take-seat'));
  fireEvent.click(screen.getByTestId('game-session-white-choices'));
  fireEvent.click(screen.getByTestId('game-session-white-release'));
  expect(chosen).toEqual([
    { operation: 'decline', side: 'white' },
    { operation: 'claim', side: 'white' },
    { operation: 'release', side: 'white' },
  ]);
  expect(frameOpenSides(untrack(game), 'jordan')).toEqual(['white']);
  expect(frameOpenSides(untrack(game), 'alex')).toEqual([]);
});
