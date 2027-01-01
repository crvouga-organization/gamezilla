import { games } from '@product/game-ui-client/testing/examples/game-ids';
import { FRAME_NO_PLAY } from './game-frame-empty';
import { HEARTS_SESSION } from './game-frame-hearts.example';
import {
  AVERY,
  BOT,
  JORDAN,
  PEOPLE,
  person,
  RULE_OPTIONS,
  record,
  seat,
  setup,
  setupSeat,
  status,
} from './game-frame-story.example';
import type {
  FrameSeatChoices,
  FrameSetup,
  FrameSetupSeat,
} from './game-frame-view-types';
import type { GameSessionScreenViewProps } from './game-session-screen-view';

export const HOST_CHOICES: FrameSeatChoices = {
  localPlayers: true,
  bots: false,
  difficulties: [],
  difficulty: undefined,
  invitees: [
    { person: PEOPLE.avery, plainName: 'avery', disabled: true },
    { person: PEOPLE.jordan, plainName: 'jordan_plays', disabled: false },
    { person: PEOPLE.morgan, plainName: 'morgan', disabled: false },
  ],
};

export const BOT_CHOICES: FrameSeatChoices = {
  ...HOST_CHOICES,
  localPlayers: false,
  bots: true,
  difficulties: ['easy', 'medium', 'hard'],
  difficulty: 'medium',
};

export const OPEN_SEAT = seat('black', { kind: 'open' }, 'Open place');

export const HOST_SEAT: FrameSetupSeat = setupSeat(AVERY, {
  host: true,
  own: true,
  ready: true,
  canLeave: true,
  choices: HOST_CHOICES,
});

export const BOT_SEAT: FrameSetupSeat = setupSeat(BOT, {
  ready: true,
  choices: BOT_CHOICES,
});

const FRIEND_SEAT: FrameSetupSeat = setupSeat(JORDAN, {
  ready: true,
  choices: {
    ...HOST_CHOICES,
    invitees: [
      { person: PEOPLE.avery, plainName: 'avery', disabled: true },
      { person: PEOPLE.jordan, plainName: 'jordan_plays', disabled: true },
      { person: PEOPLE.morgan, plainName: 'morgan', disabled: false },
    ],
  },
});

export const INVITED_SEAT: FrameSetupSeat = setupSeat(
  seat('black', { kind: 'invitation', person: PEOPLE.jordan }, 'jordan_plays'),
  {
    invitation: {
      mine: false,
      inviter: PEOPLE.avery,
      inviterName: 'avery',
      canAnswer: false,
      canRevoke: true,
    },
    choices: HOST_CHOICES,
  }
);

export const HOST_OPTIONS: NonNullable<FrameSetup['options']> = {
  players: { count: 2, min: 2, max: 4 },
  groups: RULE_OPTIONS,
  position: 'fixture',
  editable: true,
  clock: { minutes: 5, increment: 3 },
};

export const HOST_CLOCK_ONLY: NonNullable<FrameSetup['options']> = {
  players: null,
  groups: [],
  position: 'fixture',
  editable: true,
  clock: { minutes: 0, increment: 0 },
};

export const FRAME_CONFIGURING: Partial<GameSessionScreenViewProps> = {
  phase: 'configuring',
  status: status({
    lineup: 'Red circle: avery. Yellow diamond: jordan_plays.',
    description: 'Ready to start.',
    actor: 'none',
    ready: true,
  }),
  setup: setup([HOST_SEAT, FRIEND_SEAT], { options: HOST_CLOCK_ONLY }),
  play: { ...FRAME_NO_PLAY, canCancel: true },
  record: record([]),
};

export const FRAME_BOT_CONFIGURING: Partial<GameSessionScreenViewProps> = {
  ...FRAME_CONFIGURING,
  status: status({
    lineup: 'Red circle: avery. Yellow diamond: Bot (medium).',
    description: 'Ready to start.',
    actor: 'none',
    ready: true,
  }),
  setup: setup([HOST_SEAT, BOT_SEAT], { options: HOST_CLOCK_ONLY }),
};

export const FRAME_WITH_OPTIONS: Partial<GameSessionScreenViewProps> = {
  ...FRAME_CONFIGURING,
  setup: setup([HOST_SEAT, FRIEND_SEAT], { options: HOST_OPTIONS }),
};

export const FRAME_GUEST: Partial<GameSessionScreenViewProps> = {
  ...FRAME_CONFIGURING,
  viewerSide: 'black',
  play: FRAME_NO_PLAY,
  setup: setup(
    [
      setupSeat(AVERY, { host: true, ready: true }),
      setupSeat(JORDAN, { visiting: true, own: true, canLeave: true }),
    ],
    {
      start: {
        reason: { kind: 'unready', count: 1 },
        hostStarts: true,
        readiness: { ready: false, blocked: false },
        canStart: false,
      },
    }
  ),
};

export function secondSeat(
  kind: 'local' | 'closed'
): Partial<GameSessionScreenViewProps> {
  const local = kind === 'local';
  const name = local ? 'Player on this device' : 'Closed seat';
  const invites = local ? null : HOST_CHOICES.invitees;
  return {
    status: status({
      lineup: `Red circle: avery. Yellow diamond: ${name}.`,
      description: local
        ? 'Ready to start.'
        : 'Choose a player for the closed seat.',
      actor: 'none',
      ready: local,
    }),
    setup: setup(
      [
        {
          ...HOST_SEAT,
          choices: { ...HOST_CHOICES, localPlayers: false, invitees: invites },
        },
        setupSeat(seat('black', { kind }, name), {
          ready: local,
          choices: { ...HOST_CHOICES, invitees: invites },
        }),
      ],
      {
        options: HOST_CLOCK_ONLY,
        start: {
          reason: local ? null : { kind: 'incomplete', count: 1 },
          hostStarts: false,
          readiness: { ready: true, blocked: false },
          canStart: true,
        },
      }
    ),
  };
}

function heartsSetupSeats(seats: FrameSetupSeat[]): FrameSetupSeat[] {
  const labels = { white: 'South', black: 'West', red: 'North', blue: 'East' };
  const taken = seats.flatMap(({ holder }) =>
    holder.kind === 'person' ? [holder.person] : []
  );
  return seats.map((player) => ({
    ...player,
    sideLabel: labels[player.side],
    participant: { gameId: games.hearts, side: player.side },
    choices: player.choices && {
      ...player.choices,
      localPlayers: false,
      invitees:
        player.choices.invitees?.map((friend) => ({
          ...friend,
          disabled: taken.includes(friend.person),
        })) ?? null,
    },
  }));
}

function botSeat(
  side: 'black' | 'red' | 'blue',
  level: 'easy' | 'medium' | 'hard'
): FrameSetupSeat {
  return setupSeat(seat(side, { kind: 'bot', level }, `Bot (${level})`), {
    ready: true,
    choices: { ...BOT_CHOICES, difficulty: level },
  });
}

export function heartsWithBots(
  mode: 'solo' | 'friends'
): Partial<GameSessionScreenViewProps> {
  const seats = heartsSetupSeats([
    HOST_SEAT,
    mode === 'solo' ? botSeat('black', 'easy') : FRIEND_SEAT,
    botSeat('red', mode === 'solo' ? 'medium' : 'easy'),
    botSeat('blue', 'hard'),
  ]);
  return {
    ...HEARTS_SESSION,
    status: status({
      lineup: seats
        .map((player) => `${player.sideLabel}: ${player.plainName}.`)
        .join(' '),
      description: 'Ready to start.',
      actor: 'none',
      ready: true,
    }),
    setup: setup(seats),
  };
}

export const FRAME_FOUR_SEATS: Partial<GameSessionScreenViewProps> = {
  ...FRAME_CONFIGURING,
  ...HEARTS_SESSION,
  status: status({
    lineup: 'South: avery. West: jordan_plays. North: morgan. East: Open seat.',
    description: 'Waiting for participants and readiness.',
    actor: 'none',
  }),
  setup: setup(
    heartsSetupSeats([
      HOST_SEAT,
      FRIEND_SEAT,
      setupSeat(seat('red', person('morgan'), 'morgan'), {
        choices: HOST_CHOICES,
      }),
      setupSeat(seat('blue', { kind: 'open' }, 'Open place'), {
        choices: HOST_CHOICES,
      }),
    ]),
    {
      options: HOST_CLOCK_ONLY,
      start: {
        reason: { kind: 'open-seats', count: 1 },
        hostStarts: false,
        readiness: { ready: true, blocked: false },
        canStart: true,
      },
    }
  ),
};

const FULL_CLOCK = { value: '10:00', active: false };

export const FRAME_TIMED: Partial<GameSessionScreenViewProps> = {
  status: status({
    lineup: 'Red circle: avery. Yellow diamond: jordan_plays.',
    description: 'Ready to start.',
    actor: 'none',
    ready: true,
    minutes: 10,
    increment: 5,
  }),
  setup: setup(
    [
      setupSeat(
        seat('white', person('avery'), 'avery', {
          value: '10:00',
          active: false,
        }),
        { host: true, own: true, ready: true, choices: HOST_CHOICES }
      ),
      setupSeat(
        seat('black', person('jordan'), 'jordan_plays', {
          value: '10:00',
          active: false,
        }),
        { ready: true, choices: HOST_CHOICES }
      ),
    ],
    {
      options: {
        players: null,
        groups: [],
        position: 'fixture',
        editable: true,
        clock: { minutes: 10, increment: 5 },
      },
    }
  ),
};

export const FRAME_TIMED_GUEST: Partial<GameSessionScreenViewProps> = {
  ...FRAME_GUEST,
  status: status({
    lineup: 'Red circle: avery. Yellow diamond: jordan_plays.',
    description: 'Waiting for participants and readiness.',
    actor: 'none',
    minutes: 10,
    increment: 5,
  }),
  setup: setup(
    [
      setupSeat({ ...AVERY, clock: FULL_CLOCK }, { host: true, ready: true }),
      setupSeat(
        { ...JORDAN, clock: FULL_CLOCK },
        { visiting: true, own: true, canLeave: true }
      ),
    ],
    {
      start: {
        reason: { kind: 'unready', count: 1 },
        hostStarts: true,
        readiness: { ready: false, blocked: false },
        canStart: false,
      },
    }
  ),
};
