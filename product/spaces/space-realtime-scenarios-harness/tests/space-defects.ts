import type { Clock } from '@platform/clock-shared/types';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import type { MessageTag } from '@platform/message-shared/message';
import { plainDeepEqual } from '@platform/room-shared/plain-deep-equal';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { CounterIncremented } from '@product/spaces-shared/counter';
import { GameScreenShown } from '@product/spaces-shared/games';
import { NoteActivity } from '@product/spaces-shared/space-activity';
import {
  SpaceDeviceCommand,
  SpaceDeviceControlAttr,
  UseSpaceDevice,
} from '@product/spaces-shared/space-device-control';
import { SpaceEnded } from '@product/spaces-shared/space-log-messages';
import { SpaceSeatLeft } from '@product/spaces-shared/space-members-messages';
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
const SHORT_SESSIONS = [
  { guests: ['bob'], devices: 2, aheadMs: {}, sessionMs: 15_000 },
];

function defect(
  name: string,
  breaks: readonly string[],
  replaced: (parts: SpaceParts, clock: Clock) => Partial<SpaceParts>,
  spaces: readonly JsonValue[] = CLOCKS_AGREE
): readonly KnownDefect[] {
  const faulty = {
    ...spaceTarget((clock) => {
      const parts = productionSpaceParts(clock);
      return { ...parts, ...replaced(parts, clock) };
    }),
    inputs: fc.constantFrom(...spaces),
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

const missesItsFirstTap = (module: ServerModule): ServerModule => {
  const memory = { taps: 0 };
  return {
    ...module,
    reduce: (state, event) => {
      if (CounterIncremented.is(event)) memory.taps += 1;
      return CounterIncremented.is(event) && memory.taps === 1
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

const anyClaimWins = (module: ServerModule): ServerModule => ({
  ...module,
  decide: (state, command, identity) => {
    const control = SpaceDeviceControlAttr.controls.from(state)[identity];
    const { payload } = command;
    if (!UseSpaceDevice.is(payload))
      return module.decide(state, command, identity);
    const { clientId } = payload.payload;
    return module.decide(
      state,
      {
        ...command,
        payload: UseSpaceDevice({
          clientId,
          expectedToken: control?.token ?? null,
        }),
      },
      identity
    );
  },
});

const saysNothingWhenNothingChanges = (module: ServerModule): ServerModule => ({
  ...module,
  decide: (state, command, identity) => {
    const result = module.decide(state, command, identity);
    if (!result.ok) return result;
    const after = result.events.reduce(module.reduce, state);
    return plainDeepEqual(after, state) ? { ...result, events: [] } : result;
  },
});

function keepingControl<Module extends Pick<ServerModule, 'reduce'>>(
  module: Module
): Module {
  return {
    ...module,
    reduce: (state, event) =>
      SpaceSeatLeft.is(event)
        ? {
            ...module.reduce(state, event),
            ...SpaceDeviceControlAttr.controls(
              SpaceDeviceControlAttr.controls.from(state)
            ),
          }
        : module.reduce(state, event),
  };
}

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
    ({ serverModule }) => ({ serverModule: missesItsFirstTap(serverModule) })
  ),
  ...defect(
    'gives no answer to a choice that changes nothing',
    ['crash'],
    ({ serverModule }) => ({
      serverModule: saysNothingWhenNothingChanges(serverModule),
    })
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
    [
      'spaces.quiet-space-stays-quiet',
      'spaces.closed-space-rests',
      'spaces.nothing-ticks-after-closing',
    ],
    (_parts, clock) => ({
      opened: (room, device, timers) => {
        timers.setInterval(() => {
          room.command(NoteActivity({ clientId: device, at: clock.now() }));
        }, 1_000);
      },
    })
  ),
];

export const DEVICE_DEFECTS: readonly KnownDefect[] = [
  ...defect(
    'forgets which device is in control',
    ['spaces.only-the-controlling-device-acts'],
    ({ serverModule }) => ({ serverModule: anyDeviceActs(serverModule) })
  ),
  ...defect(
    'lets people who left and came back use their old control',
    ['spaces.only-the-controlling-device-acts'],
    ({ serverModule, clientModule }) => ({
      serverModule: keepingControl(serverModule),
      clientModule: (clock) => keepingControl(clientModule(clock)),
    })
  ),
  ...defect(
    'hands control over to an outdated request',
    ['spaces.one-handoff-wins'],
    ({ serverModule }) => ({ serverModule: anyClaimWins(serverModule) })
  ),
  ...defect(
    'overlooks that a session has ended',
    ['spaces.ended-session-changes-nothing'],
    () => ({
      sessionGrant: () => `session-until:${String(Number.MAX_SAFE_INTEGER)}`,
    }),
    SHORT_SESSIONS
  ),
  ...defect(
    'waits on a silent connection without opening it afresh',
    ['spaces.silent-connection-is-replaced'],
    () => ({ openAfresh: () => undefined })
  ),
];
