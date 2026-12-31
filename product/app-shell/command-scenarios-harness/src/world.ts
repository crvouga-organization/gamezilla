// @io-wall-ok process
import { present } from '@platform/assert-shared/present';
import {
  createFaultRecorder,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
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
import type { Verdict } from '@product/product-server-harness/product-server';
import type { Envelope } from '@product/product-server-harness/requests';
import { saving, tokenOf } from '@product/product-server-harness/requests';
import type { Setting, Stage } from '@product/product-server-harness/stage';
import { openStage } from '@product/product-server-harness/stage';
import { FIRST_SIGN_IN_MS } from '@product/product-server-harness/starting-point';
import type { Moment } from './moments';
import type { Farewell } from './personal-data';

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
  heard: number;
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
      heard: 0,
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
