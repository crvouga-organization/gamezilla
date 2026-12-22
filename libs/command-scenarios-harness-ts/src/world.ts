// @io-wall-ok process
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { JsonValue } from '@pkgs/harness-root-shared-ts/json';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import type { Contents, Trace, Trouble } from './database';
import type { Moment } from './moments';
import type { Device, People } from './people';
import { peopleAmong } from './people';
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

export type Gathering = {
  readonly deliveries: Delivery[];
  readonly over: Promise<void>;
};

export type Ending = {
  readonly unfinished: readonly Trace[];
  readonly altered: readonly Trace[];
  readonly farewell: Farewell | null;
};

export type NextTrouble = Trouble | { readonly kind: 'arrives twice' };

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
  readonly answered: Map<string, Verdict>;
  readonly unheard: string[];
  readonly people: People;
  readonly touched: Set<string>;
  readonly gone: Set<string>;
  readonly memory: Memory;
};

const NOT_ENDED: Ending = { unfinished: [], altered: [], farewell: null };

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
    answered: new Map(),
    unheard: rejectionsNobodyHears(session),
    people: peopleAmong(point.devices),
    touched: new Set(),
    gone: new Set(),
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

export function deviceNamed({ point }: Setting, name: string): Device {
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

export type Asked = {
  readonly name: string;
  readonly recipe: JsonValue;
};

export function envelopeFor(
  { memory, point, stage }: World,
  device: Device,
  { name, recipe }: Asked
): Envelope {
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
  return {
    id: stage.session.ports.createId(),
    name,
    args: JSON.stringify(args),
    clientId: `app-on-${device.name}`,
    seq: FIRST_NUMBER + memory.sent,
    createdAt: new Date(nowOn(stage)).toISOString(),
    originTraceparent: null,
  };
}
