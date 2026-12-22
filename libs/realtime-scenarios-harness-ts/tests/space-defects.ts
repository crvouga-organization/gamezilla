import { CounterIncremented } from '@libs/spaces-shared-ts/counter';
import { GameScreenShown } from '@libs/spaces-shared-ts/games';
import { NoteActivity } from '@libs/spaces-shared-ts/space-activity';
import {
  SpaceDeviceCommand,
  SpaceDeviceControlAttr,
} from '@libs/spaces-shared-ts/space-device-control';
import { SpaceEnded } from '@libs/spaces-shared-ts/space-log-messages';
import { SpaceSeatLeft } from '@libs/spaces-shared-ts/space-members-messages';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { KnownDefect } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import type { MessageTag } from '@pkgs/message-shared-ts/message';
import fc from 'fast-check';
import { grantsOf } from '../src/space-people';
import { SPACE_ROOMS_TARGET, spaceTarget } from '../src/space-target';
import type { SpaceParts } from '../src/space-world';
import { productionSpaceParts } from '../src/space-world';

type ServerModule = SpaceParts['serverModule'];

const CLOCKS_AGREE = [
  { guests: ['bob'], devices: 5, aheadMs: {} },
  { guests: [], devices: 3, aheadMs: {} },
];

function defect(
  name: string,
  breaks: readonly string[],
  replaced: (parts: SpaceParts, clock: Clock) => Partial<SpaceParts>
): readonly KnownDefect[] {
  const faulty = {
    ...spaceTarget((clock) => {
      const parts = productionSpaceParts(clock);
      return { ...parts, ...replaced(parts, clock) };
    }),
    inputs: fc.constantFrom(...CLOCKS_AGREE),
  };
  return breaks.map((invariant) => ({
    name,
    breaks: invariant,
    faulty,
    correct: SPACE_ROOMS_TARGET,
  }));
}

function overlooking<Module extends Pick<ServerModule, 'reduce'>>(
  module: Module,
  event: MessageTag
): Module {
  return {
    ...module,
    reduce: (state, next) =>
      event.is(next) ? state : module.reduce(state, next),
  };
}

const countsFromMemory = (module: ServerModule): ServerModule => {
  const memory = { taps: 0 };
  return {
    ...module,
    reduce: (state, event) => {
      if (CounterIncremented.is(event)) memory.taps += 1;
      return CounterIncremented.is(event) && memory.taps % 2 === 0
        ? state
        : module.reduce(state, event);
    },
  };
};

const anyDeviceActs = (module: ServerModule): ServerModule => ({
  ...module,
  decide: (state, command, identity) => {
    const control = SpaceDeviceControlAttr.controls.from(state)[identity];
    const { payload } = command;
    if (control === undefined || !SpaceDeviceCommand.is(payload))
      return module.decide(state, command, identity);
    return module.decide(
      state,
      {
        ...command,
        clientId: control.clientId,
        payload: SpaceDeviceCommand({ ...payload.payload, ...control }),
      },
      identity
    );
  },
});

export const SPACE_DEFECTS: readonly KnownDefect[] = [
  ...defect(
    'lets everybody send any command',
    [
      'spaces.only-the-host-leads',
      'spaces.only-the-service-changes-membership',
    ],
    () => ({ authorize: () => Promise.resolve({ ok: true }) })
  ),
  ...defect(
    'gives everybody the rights of the host',
    ['spaces.host-is-the-founder', 'spaces.outsiders-change-nothing'],
    () => ({ grantsOf: () => grantsOf('host') })
  ),
  ...defect(
    'forgets which device is in control',
    ['spaces.only-the-controlling-device-acts'],
    ({ serverModule }) => ({ serverModule: anyDeviceActs(serverModule) })
  ),
  ...defect(
    'keeps the seat of people who left',
    ['spaces.one-membership-per-person'],
    ({ serverModule }) => ({
      serverModule: overlooking(serverModule, SpaceSeatLeft),
    })
  ),
  ...defect(
    'overlooks that the space was stopped',
    ['spaces.stopped-stays-stopped'],
    ({ serverModule }) => ({
      serverModule: overlooking(serverModule, SpaceEnded),
    })
  ),
  ...defect(
    'shows a counter its log does not explain',
    ['spaces.room-keeps-its-log'],
    ({ serverModule }) => ({ serverModule: countsFromMemory(serverModule) })
  ),
  ...defect(
    'leaves the shown screen out on devices',
    ['spaces.members-agree-after-recovery'],
    ({ clientModule }) => ({
      clientModule: (clock) =>
        overlooking(clientModule(clock), GameScreenShown),
    })
  ),
  ...defect(
    'reports activity every second, even after closing',
    ['spaces.quiet-space-stays-quiet', 'spaces.nothing-ticks-after-closing'],
    (_parts, clock) => ({
      opened: (room, device, timers) => {
        timers.setInterval(() => {
          room.command(NoteActivity({ clientId: device, at: clock.now() }));
        }, 1_000);
      },
    })
  ),
];
