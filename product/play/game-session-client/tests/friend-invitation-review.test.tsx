import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import type {
  FrameOptions,
  FrameSetupSeat,
} from '@product/game-session-client/game-frame-view-types';
import { useGameSessionChoices } from '@product/game-session-client/use-game-session-choices';
import type {
  GameSessionChoice,
  GameSessionInput,
} from '@product/game-session-shared/game-session-choice';
import { configureGameSession } from '@product/game-session-shared/game-session-configuration';
import { gameSessionRefusal } from '@product/game-session-shared/game-session-refusal';
import {
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createMemo, createRoot, createSignal, flush } from 'solid-js';
import {
  hostSetup,
  mountFrame,
  setupProps,
  setupSeat,
  status,
} from './frame-fixture';

afterEach(cleanup);

function invited(side: FrameSetupSeat['side'], sideLabel: string) {
  return setupSeat(side, { kind: 'invitation', person: 'bob' }, 'Bob', {
    sideLabel,
    invitation: {
      mine: true,
      inviter: 'alice',
      inviterName: 'Alice',
      canAnswer: true,
      canRevoke: false,
    },
  });
}

function offer(side: 'white' | 'black' = 'black') {
  const white = side === 'white';
  const host = (side: 'white' | 'black') =>
    setupSeat(side, { kind: 'person', person: 'alice' }, 'Alice', {
      host: true,
    });
  return setupProps({
    gameKey: 'table',
    title: 'Chess',
    viewerSide: null,
    play: FRAME_NO_PLAY,
    status: status({
      variant: 'Chess960',
      minutes: white ? 3 : 7,
      increment: white ? 2 : 11,
    }),
    setup: hostSetup({
      seats: white
        ? [invited('white', 'White'), host('black')]
        : [host('white'), invited('black', 'Black')],
      start: {
        reason: { kind: 'invitations', count: 1 },
        readiness: null,
        canStart: false,
        hostStarts: false,
      },
    }),
  });
}

function invitation(initial = offer()) {
  const [session, update] = createSignal(initial);
  const sent: GameSessionInput[] = [];
  mountFrame(() => ({
    ...session(),
    onChoose: async (choice) => {
      sent.push(choice);
    },
  }));
  return { sent, update };
}

test('both answers describe the confirmed offer and an unchanged invitation takes one click', () => {
  const { sent } = invitation();
  for (const name of ['Accept', 'Decline']) {
    expect(screen.getByRole('button', { name })).toHaveAccessibleDescription(
      'Alice invites you to play Black. Chess960 · 7 min + 11 sec'
    );
  }
  expect(screen.getByTestId('game-session-black-person')).toHaveTextContent(
    'Bob'
  );
  expect(screen.getByTestId('game-session-black-you')).toHaveTextContent('You');
  fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
  expect(sent).toEqual([{ operation: 'accept', side: 'black' }]);
});

test('a stale answer for Black at 7+11 cannot accept White at 3+2', () => {
  const { sent, update } = invitation();
  const accept = screen.getByRole('button', { name: 'Accept' });
  update(offer('white'));
  flush();
  fireEvent.click(accept);
  expect(sent).toEqual([]);
  expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
  const review = screen.getByRole('button', { name: 'Review changes' });
  expect(review).toHaveAccessibleDescription(/White.*3 min \+ 2 sec/);
  expect(review).toHaveAccessibleDescription(/Black.*7 min \+ 11 sec/);
  fireEvent.click(review);
  expect(sent).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
  expect(sent).toEqual([{ operation: 'accept', side: 'white' }]);
});

const button = (name: string) => screen.getByRole('button', { name });
const review = () => button('Review changes');

test('a second edit invalidates the previous review even when the side stays the same', () => {
  const { sent, update } = invitation();
  const decline = button('Decline');
  update({ ...offer(), status: status({ variant: 'Chess960', minutes: 5 }) });
  flush();
  const oldReview = review();
  expect(oldReview).toHaveAccessibleDescription(
    /5 min.*Previously 7 min \+ 11 sec/
  );
  update({ ...offer(), status: status({ variant: 'Standard', minutes: 5 }) });
  flush();
  fireEvent.click(oldReview);
  fireEvent.click(decline);
  expect(sent).toEqual([]);
  expect(review()).toHaveAccessibleDescription(/Standard.*Previously Chess960/);
  fireEvent.click(review());
  expect(button('Decline')).toHaveAccessibleDescription(
    /Black.*Standard · 5 min/
  );
  fireEvent.click(button('Decline'));
  expect(sent).toEqual([{ operation: 'decline', side: 'black' }]);
});

test('a new table cannot inherit permission to answer the old invitation', () => {
  const { sent, update } = invitation();
  const accept = button('Accept');
  update({ ...offer(), gameKey: 'other-table' });
  flush();
  fireEvent.click(accept);
  expect(sent).toEqual([]);
  expect(review()).toHaveAccessibleDescription(/New invitation/);
});

test('removing a time limit is explicit and leaves no clock on the new offer', () => {
  const { sent, update } = invitation();
  update({ ...offer(), status: status({ variant: 'Chess960' }) });
  flush();
  expect(review()).toHaveAccessibleDescription(
    'Alice invites you to play Black. Chess960 · Now untimed'
  );
  fireEvent.click(review());
  expect(button('Accept')).toHaveAccessibleDescription(/Now untimed/);
  expect(
    screen.getByTestId('game-session-invitation-terms').textContent
  ).not.toMatch(/min|sec/);
  expect(sent).toEqual([]);
});

test('no answer while disconnected, awaiting confirmation or after revocation', () => {
  const { sent, update } = invitation();
  const accept = button('Accept');
  for (const connection of ['needed', 'waiting', 'offline-local'] as const) {
    update({ ...offer(), connection });
    flush();
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    expect(screen.getByText('Reconnect to answer.')).toBeVisible();
  }
  update({
    ...offer('white'),
    status: status({
      sending: true,
      minutes: 3,
      increment: 2,
      variant: 'Chess960',
    }),
  });
  flush();
  expect(screen.queryByRole('button', { name: 'Decline' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Review changes' })).toBeNull();
  update(offer('white'));
  flush();
  fireEvent.click(accept);
  expect(sent).toEqual([]);
  fireEvent.click(review());
  const decline = button('Decline');
  update({ ...offer(), setup: hostSetup() });
  flush();
  fireEvent.click(decline);
  expect(sent).toEqual([]);
  expect(screen.queryByTestId('game-session-white-invitation')).toBeNull();
  expect(screen.queryByTestId('game-session-invitation-terms')).toBeNull();
});

function publicOptions(position: string, laps: number): FrameOptions {
  return {
    position,
    editable: false,
    clock: null,
    players: null,
    groups: [
      {
        kind: 'choice',
        id: 'arena',
        label: () => 'Arena',
        options: [
          { value: 'open', label: () => 'Open field' },
          { value: 'maze', label: () => 'Labyrinth' },
        ],
        default: 'open',
        read: () => 'maze',
        encode: (value) => value,
      },
      {
        kind: 'count',
        id: 'laps',
        label: () => 'Laps',
        default: 3,
        min: 1,
        max: 8,
        read: () => laps,
        encode: String,
      },
    ],
  };
}

function fourSeats(position: string, laps: number, ready: boolean) {
  const other = setupSeat(
    'black',
    { kind: 'invitation', person: 'carol' },
    'Carol',
    {
      invitation: {
        mine: false,
        canAnswer: false,
        canRevoke: false,
        inviter: 'alice',
        inviterName: 'Alice',
      },
    }
  );
  return setupProps({
    title: 'Race',
    gameKey: 'race',
    viewerSide: null,
    play: FRAME_NO_PLAY,
    entry: { clock: false, local: false, levels: [] },
    sides: ['white', 'black', 'red', 'blue'],
    status: status({ target: 'Labyrinth · First to 11' }),
    setup: hostSetup({
      seats: [
        setupSeat('white', { kind: 'person', person: 'alice' }, 'Alice', {
          host: true,
          ready,
        }),
        other,
        setupSeat('red', { kind: 'open' }, 'Open', { canSit: true }),
        invited('blue', 'East'),
      ],
      takeSeat: 'red',
      options: publicOptions(position, laps),
      start: {
        reason: { kind: 'invitations', count: 2 },
        hostStarts: false,
        canStart: false,
        readiness: null,
      },
    }),
  });
}

test('the invitee sees their own seat, selected rules and score without a timer or position', () => {
  const { sent, update } = invitation(fourSeats('hidden-layout-1', 3, false));
  const accept = button('Accept');
  expect(accept).toHaveAccessibleDescription(
    'Alice invites you to play East. Labyrinth · 4 players · First to 11'
  );
  expect(screen.queryByTestId('game-session-black-accept')).toBeNull();
  expect(screen.queryByTestId('game-session-black-you')).toBeNull();
  expect(screen.queryByTestId('game-session-take-seat')).toBeNull();
  expect(screen.getByTestId('game-session-invitation-terms')).toHaveAttribute(
    'aria-live',
    'polite'
  );
  expect(document.body.textContent).not.toContain('hidden-layout');
  update(fourSeats('hidden-layout-2', 3, true));
  flush();
  expect(button('Accept')).toBe(accept);
  fireEvent.click(accept);
  expect(sent).toEqual([{ operation: 'accept', side: 'blue' }]);
});

test('a change to a secondary public rule is explained at the buttons', () => {
  const { sent, update } = invitation(fourSeats('original', 3, false));
  update(fourSeats('updated', 4, false));
  flush();
  expect(review()).toHaveAccessibleDescription(/Laps 4.*Previously Laps 3/);
  fireEvent.click(review());
  expect(button('Accept')).toHaveAccessibleDescription(/Laps 4/);
  expect(sent).toEqual([]);
});

test('a format and its matching public score are each announced once', () => {
  function table(format: string, points: number) {
    const game = fourSeats('table', points, false);
    const options = publicOptions('table', points);
    const groups: FrameOptions['groups'] = options.groups.map((group) =>
      group.kind === 'choice'
        ? {
            ...group,
            options: [{ value: format, label: () => `${format} · ${points}` }],
            read: () => format,
          }
        : { ...group, label: (): string => 'Target score' }
    );
    return {
      ...game,
      status: status({ target: `${format} · Play to ${points}` }),
      setup: {
        ...present(game.setup, 'table'),
        options: { ...options, groups },
      },
    };
  }
  const { update } = invitation(table('Classic', 7));
  update(table('Quick', 3));
  flush();
  expect(review()).toHaveAccessibleDescription(
    'Alice invites you to play East. Quick · 4 players · Play to 3. Previously Classic · Play to 7.'
  );
});

function hostChoice(game: GameSession, input: GameSessionInput) {
  return configureGameSession(
    game,
    {
      ...input,
      gameId: game.id,
      revision: game.revision,
    },
    game.creator
  );
}

function offers() {
  const table = newGameSession({
    id: 'table',
    creator: 'alice',
    position: 'initial',
  });
  const timed = hostChoice(table, {
    operation: 'clock',
    minutes: 7,
    increment: 11,
  });
  const first = hostChoice(timed, {
    operation: 'invite',
    side: 'black',
    person: 'bob',
  });
  const swapped = hostChoice(first, { operation: 'swap' });
  const latest = hostChoice(swapped, {
    operation: 'clock',
    minutes: 3,
    increment: 2,
  });
  return { first, latest };
}

function mountRoomInvitation() {
  const { first, latest } = offers();
  let room = first;
  const [shown, setShown] = createSignal(first);
  const display = (game: GameSession) => {
    room = game;
    setShown(game);
  };
  const sent: GameSessionChoice[] = [];
  const { choose, dispose } = createRoot((dispose) => ({
    dispose,
    choose: useGameSessionChoices({
      myId: () => 'bob',
      gameId: () => 'counting-race',
      current: shown,
      latest: () => room,
      privateSetup: {
        has: () => false,
        draft: createMemo(() => ''),
        complete: () => false,
      },
      send: async (choice) => {
        sent.push(choice);
        return null;
      },
    }).choose,
  }));
  mountFrame(() => ({
    ...offer(shown().white.kind === 'invitation' ? 'white' : 'black'),
    gameKey: shown().id,
    status: status({ minutes: shown().minutes, increment: shown().increment }),
    onChoose: choose,
  }));
  return { first, latest, display, sent, dispose };
}

test('an answer in transit keeps its expected revision and only the reviewed offer makes Bob ready', () => {
  const { first, latest, display, sent, dispose } = mountRoomInvitation();
  const refusal = (choice: GameSessionChoice) =>
    gameSessionRefusal(latest, choice, 'bob', {
      members: ['alice', 'bob'],
      restricted: () => false,
      awaySince: () => null,
      now: 0,
    });
  try {
    fireEvent.click(button('Accept'));
    const stale = present(sent[0], 'first answer');
    expect(stale).toEqual({
      operation: 'accept',
      side: 'black',
      gameId: first.id,
      revision: first.revision,
    });
    expect(refusal(stale)).toBe('choices changed');
    display(latest);
    flush();
    fireEvent.click(review());
    expect(sent).toHaveLength(1);
    fireEvent.click(button('Accept'));
    const confirmed = present(sent[1], 'reviewed answer');
    expect(confirmed).toEqual({
      operation: 'accept',
      side: 'white',
      gameId: latest.id,
      revision: latest.revision,
    });
    expect(refusal(confirmed)).toBe('');
    const accepted = configureGameSession(latest, confirmed, 'bob');
    expect(accepted.white).toEqual({ kind: 'person', person: 'bob' });
    expect(accepted.ready).toEqual(['white']);
    expect(sent).toHaveLength(2);
  } finally {
    dispose();
  }
});

test.each(['Accept', 'Decline'])(
  'an update racing %s cannot upgrade an old answer to the new revision',
  (name) => {
    const { first, display, sent, dispose } = mountRoomInvitation();
    try {
      const oldButton = button(name);
      display(
        hostChoice(first, { operation: 'clock', minutes: 3, increment: 2 })
      );
      fireEvent.click(oldButton);
      flush();
      expect(sent).toEqual([]);
      expect(review()).toHaveAccessibleDescription(/Black.*3 min \+ 2 sec/);
    } finally {
      dispose();
    }
  }
);
