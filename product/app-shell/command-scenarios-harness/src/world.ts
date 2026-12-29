// @io-wall-ok process
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import {
  createFaultRecorder,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import type { Trouble } from '@product/command-contents-harness/connection';
import { NO_TROUBLE } from '@product/command-contents-harness/connection';
import type {
  Contents,
  Table,
  Trace,
} from '@product/command-contents-harness/database';
import type { Device } from '@product/command-contents-harness/people';
import type { People } from '@product/command-contents-harness/people-concerned';
import { peopleAmong } from '@product/command-contents-harness/people-concerned';
import type { Phone } from '@product/command-contents-harness/phones';
import { type Fields, fieldsIn } from './commands';
import type { Moment } from './moments';
import type { Farewell } from './personal-data';
import type { Envelope, Verdict } from './product-server';
import { saving, tokenOf } from './product-server';
import { argumentsFrom } from './recipes';
import type { Setting, Stage } from './stage';
import { nowOn, openStage } from './stage';
import { FIRST_SIGN_IN_MS } from './starting-point';

export type SignIn = { readonly session: number; readonly atMs: number };

export type Delivery = {
  readonly device: Device;
  readonly signIn: SignIn | null;
  readonly envelopes: readonly Envelope[];
  readonly isModified: boolean;
};

type Gathering = {
  readonly deliveries: Delivery[];
  readonly over: Promise<void>;
};

type Ending = {
  readonly refusals: Table | null;
  readonly unfinished: readonly Trace[];
  readonly altered: readonly Trace[];
  readonly farewell: Farewell | null;
  readonly lists: readonly Trace[];
};

export type NextTrouble =
  | (Trouble & { readonly stopOnRetry?: boolean })
  | { readonly kind: 'arrives twice' };

type RetryableFault = Exclude<Trouble, { kind: 'none' }> & {
  readonly stopOnRetry?: false;
};

export function canStopRetry(next: NextTrouble): next is RetryableFault {
  return (
    next.kind !== 'none' && next.kind !== 'arrives twice' && !next.stopOnRetry
  );
}

export function troubleFor(
  { memory }: World,
  deliveries: readonly Delivery[]
): NextTrouble {
  if (deliveries.length > 1) return NO_TROUBLE;
  const { next } = memory;
  memory.next = NO_TROUBLE;
  return next;
}

type Memory = {
  contents: Contents;
  made: number;
  sent: number;
  next: NextTrouble;
  gathering: Gathering | null;
  ending: Ending;
};

export type World = Setting & {
  readonly stage: Stage;
  readonly leaver: string | null;
  readonly signIns: Map<string, SignIn>;
  readonly offline: Map<string, Envelope[]>;
  readonly moments: Moment[];
  readonly faults: FaultRecorder;
  readonly answered: Map<string, Verdict>;
  readonly unheard: string[];
  readonly people: People;
  readonly touched: Set<string>;
  readonly gone: Set<string>;
  readonly phones: Map<string, Phone>;
  readonly unannounced: Trace[];
  readonly memory: Memory;
};

const NOT_ENDED: Ending = {
  refusals: null,
  unfinished: [],
  altered: [],
  farewell: null,
  lists: [],
};

function rejectionsNobodyHears(session: Session): string[] {
  const reasons: string[] = [];
  const remember = (reason: unknown): void => {
    reasons.push(String(reason));
  };
  process.on('unhandledRejection', remember);
  session.onDispose(() => {
    process.off('unhandledRejection', remember);
  });
  return reasons;
}

export async function openWorld(
  session: Session,
  setting: Setting,
  leaver: string | null
): Promise<World> {
  const { point } = setting;
  const stage = await openStage(setting, session, {
    database: point.image,
    rooms: point.rooms,
    files: point.files,
  });
  return {
    ...setting,
    stage,
    leaver,
    signIns: new Map(),
    offline: new Map(),
    moments: [],
    faults: createFaultRecorder(),
    answered: new Map(),
    unheard: rejectionsNobodyHears(session),
    people: peopleAmong(point.devices),
    touched: new Set(),
    gone: new Set(),
    phones: new Map(),
    unannounced: [],
    memory: {
      contents: point.contents,
      made: 0,
      sent: 0,
      next: { kind: 'none' },
      gathering: null,
      ending: NOT_ENDED,
    },
  };
}

export function requestFor(
  { parts }: Setting,
  { device, signIn, envelopes }: Delivery
): Request {
  const token = signIn === null ? null : tokenOf(device.person, signIn.session);
  return parts.request(saving({ id: device.id, token }, envelopes));
}

export function deviceNamed(
  { point }: Pick<Setting, 'point'>,
  name: string
): Device {
  return present(
    point.devices.find((device) => device.name === name),
    `a device named ${name}`
  );
}

const AT_FIRST: SignIn = { session: 0, atMs: FIRST_SIGN_IN_MS };

export function signInOf(
  { signIns }: World,
  { hasAccount, person }: Device
): SignIn | null {
  return hasAccount ? (signIns.get(person) ?? AT_FIRST) : null;
}

const FIRST_NUMBER = 1_000;

export type FieldChange = 'nul' | readonly string[];

export function isFieldChange(value: unknown): value is FieldChange {
  return (
    value === 'nul' ||
    (Array.isArray(value) && value.every((key) => typeof key === 'string'))
  );
}

export type Asked = {
  readonly change?: FieldChange;
  readonly name: string;
  readonly recipe: JsonValue;
};

export function envelopeFor(
  world: World,
  device: Device,
  { name, recipe, change }: Asked
): Envelope {
  const { memory, point, stage } = world;
  memory.sent += 1;
  const args = argumentsFrom(
    {
      contents: memory.contents,
      known: point.known,
      nextNumber: () => {
        memory.made += 1;
        return memory.made;
      },
    },
    device,
    recipe
  );
  const envelope = {
    id: stage.session.ports.createId(),
    name,
    args: JSON.stringify(args),
    clientId: `app-on-${device.name}`,
    seq: FIRST_NUMBER + memory.sent,
    createdAt: new Date(nowOn(stage)).toISOString(),
    originTraceparent: null,
  };
  return change === undefined
    ? envelope
    : {
        ...envelope,
        args: JSON.stringify(changedFields(world, envelope, change)),
      };
}

function changedFields(
  world: World,
  envelope: Envelope,
  change: FieldChange
): Fields {
  const fields = fieldsIn(envelope.args);
  if (change === 'nul')
    return Object.fromEntries(
      Object.entries(fields).map(([key, value]) => [
        key,
        typeof value === 'string' ? `${value}\0` : value,
      ])
    );
  const previous = present(
    world.moments.at(-1)?.reactions[0]?.delivery.envelopes[0],
    'an earlier request'
  );
  assert.ok(
    previous.name === envelope.name,
    'only reuse fields of the same command'
  );
  const earlier = fieldsIn(previous.args);
  return {
    ...fields,
    ...Object.fromEntries(change.map((key) => [key, earlier[key]])),
  };
}
