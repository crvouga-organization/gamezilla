import type { DistanceFormula } from '@platform/matchmaking-shared/types';
import {
  ModeAttr,
  NameAttr,
  RatingAttr,
  RegionAttr,
  ratingWithin,
} from './attrs';
import type { PersonDevice } from './devices';
import { deviceAt } from './devices';
import { waitOverHttp } from './http';
import type { Asked } from './matchmaking-ledger';
import { waitsOf } from './matchmaking-ledger';
import type { MatchmakingWorld } from './matchmaking-world';
import { finishAct, nextRequest, serverAt } from './matchmaking-world';

type Route = {
  readonly server?: number;
  readonly place?: string;
  readonly via?: 'server' | 'http';
};
export type Begin = PersonDevice &
  Route & {
    readonly rating: number | null;
    readonly range: number;
    readonly pool?: string | null;
    readonly groupSize?: number;
    readonly ref?: string;
    readonly requestId?: string;
    readonly region?: string;
    readonly mode?: string;
  };
export type WaitRef = { readonly of: string; readonly back: number };
export type TargetWait = PersonDevice & {
  readonly server?: number;
  readonly via?: 'server';
  readonly whose?: WaitRef;
  readonly participantId?: string;
};

function formulasFor(
  range: number,
  pool: string | null
): readonly DistanceFormula[] {
  return [
    {
      ...ratingWithin(range),
      ...(pool === null ? {} : { partition: [{ tag: RegionAttr }] }),
    },
  ];
}

async function send(
  world: MatchmakingWorld,
  requestId: string,
  asked: Asked,
  route: Route
): Promise<string | undefined> {
  const { person } = asked;
  const mm = serverAt(world, route.server ?? 0);
  const device =
    route.via === undefined
      ? deviceAt(world, { person, place: route.place ?? 'phone' })
      : null;
  if (device !== null) world.deviceServer = mm;
  const { last } = world;
  if (asked.kind === 'begin') {
    const { input } = asked;
    const answer = await world.database.persist(() => {
      if (route.via === 'http') return waitOverHttp(world, mm, input);
      return device === null ? mm.join(input) : device.begin(input);
    });
    last.begin = answer;
    last.offline = answer === null;
    return answer?.participantId ?? undefined;
  }
  const request = { ownerId: person, participantId: asked.waitId, requestId };
  if (asked.kind === 'stop') {
    last.leave = await world.database.persist(() =>
      device === null ? mm.leave(request) : device.stop(request)
    );
    last.leavePerson = person;
    last.offline = last.leave === null;
    return undefined;
  }
  const pool = world.ledger.waits.get(asked.waitId)?.wait.pool ?? null;
  const formulas = formulasFor(asked.range, pool);
  last.update = await world.database.persist(() =>
    device === null
      ? mm.updateFormulas(request, formulas)
      : device.change(request, formulas)
  );
  last.updatePerson = person;
  last.offline = last.update === null;
  return undefined;
}

export async function begin(
  world: MatchmakingWorld,
  spec: Begin
): Promise<void> {
  const {
    person,
    rating,
    range,
    pool = null,
    groupSize = 2,
    requestId = nextRequest(world),
  } = spec;
  const data: Record<string, unknown> = {
    ...NameAttr(person),
    ...(rating === null ? {} : RatingAttr(rating)),
    ...(pool === null ? {} : RegionAttr(pool)),
    ...(spec.region === undefined ? {} : RegionAttr(spec.region)),
    ...(spec.mode === undefined ? {} : ModeAttr(spec.mode)),
  };
  const input = {
    ownerId: person,
    requestId,
    data,
    formulas: formulasFor(range, pool),
    ...(spec.groupSize === undefined ? {} : { groupSize }),
  };
  const partition = world.schema.partitionKeys?.map((key) => data[key]);
  const wish = {
    rating,
    range,
    pool: partition === undefined ? pool : JSON.stringify(partition),
    groupSize,
  };
  const asked: Asked = { kind: 'begin', person, input, wish };
  world.ledger.asked.set(requestId, asked);
  const id = await send(world, requestId, asked, spec);
  if (id !== undefined) world.refs.set(spec.ref ?? person, id);
  await finishAct(world);
}

function selectedWait(
  world: MatchmakingWorld,
  spec: TargetWait
): string | undefined {
  if (spec.participantId !== undefined) return spec.participantId;
  if (spec.whose !== undefined) {
    const { of, back } = spec.whose;
    return waitsOf(world.ledger, of).at(-1 - back)?.wait.id ?? 'nobody-s-wait';
  }
  return undefined;
}

export async function updateWait(
  world: MatchmakingWorld,
  spec: TargetWait & { readonly range?: number }
): Promise<void> {
  const { person, range } = spec;
  let waitId = selectedWait(world, spec);
  if (waitId === undefined) {
    const device = deviceAt(world, spec);
    await device.refresh();
    waitId = device.view()?.participantId ?? 'unknown-wait';
  }
  const requestId = nextRequest(world);
  const asked: Asked =
    range === undefined
      ? { kind: 'stop', person, waitId }
      : { kind: 'change', person, waitId, range };
  world.ledger.asked.set(requestId, asked);
  await send(world, requestId, asked, spec);
  await finishAct(world);
}

export async function repeatRequest(
  world: MatchmakingWorld,
  back: number,
  index: number,
  place?: string
): Promise<void> {
  const { answers, asked } = world.ledger;
  const requestId = [...answers.keys()].at(-1 - back);
  if (requestId === undefined) return;
  const request = asked.get(requestId);
  if (request === undefined) return;
  await send(
    world,
    requestId,
    request,
    place === undefined
      ? { via: 'server', server: index }
      : { place, server: index }
  );
  if (place === undefined || !world.last.offline) world.last.redelivered++;
  await finishAct(world);
}

export function lastBegin(s: MatchmakingWorld) {
  return s.last.begin;
}
export function lastOffline(s: MatchmakingWorld) {
  return s.last.offline;
}

export function lastLeave(s: MatchmakingWorld, person: string) {
  if (person !== s.last.leavePerson)
    throw new Error(`No leave result for ${person}`);
  return s.last.leave;
}

export function lastUpdate(s: MatchmakingWorld, person: string) {
  if (person !== s.last.updatePerson)
    throw new Error(`No update result for ${person}`);
  return s.last.update;
}
