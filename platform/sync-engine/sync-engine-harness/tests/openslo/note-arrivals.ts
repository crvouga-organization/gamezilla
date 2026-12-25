import type { SystemScript } from '@platform/deterministic-scenario-shared/system-script';
import { syncCommands } from '@platform/sync-engine-harness/device-actions';
import {
  createSpace,
  joinSpace,
  setSpaceNote,
} from '@platform/sync-engine-harness/membership-mutations';
import { hasTopic, liveNote } from '@platform/sync-engine-harness/reads';
import {
  clock,
  subscribedTopics,
} from '@platform/sync-engine-harness/sync-observations';
import type { SyncWorld } from '@platform/sync-engine-harness/sync-writes';
import { roomTopic } from '@platform/sync-engine-harness/topics';

const PEOPLE = ['alice', 'bob', 'carol'] as const;
const SPACE = 'trip';
const NOTE_COUNT = 100;
const POLL_MS = 5;
const GIVE_UP_MS = 2_000;
const GIVE_UP_POLLS = GIVE_UP_MS / POLL_MS;
const SETTLE_MS = 15_000;

export type Arrival = {
  readonly writtenAtMs: number;
  readonly tookMs: number;
};

async function inSpace(
  s: SystemScript<SyncWorld>,
  person: string
): Promise<void> {
  await s.until((h) => subscribedTopics(h, person), {
    maxMs: SETTLE_MS,
    pred: hasTopic(roomTopic(SPACE)),
  });
}

async function shareSpace(s: SystemScript<SyncWorld>): Promise<void> {
  for (const person of PEOPLE) {
    await s.apply(syncCommands.addClient, {
      id: person,
      actorId: person,
      inSpaces: true,
    });
  }
  const [host, ...guests] = PEOPLE;
  await s.apply(syncCommands.domain, {
    clientId: host,
    mutation: createSpace.name,
    args: { id: SPACE, title: SPACE },
  });
  await inSpace(s, host);
  for (const guest of guests) {
    await s.apply(syncCommands.domain, {
      clientId: guest,
      mutation: joinSpace.name,
      args: { spaceId: SPACE },
    });
    await inSpace(s, guest);
  }
  for (const person of PEOPLE) {
    await s.apply(syncCommands.setFaults, person, 'live', 'slow');
    await s.apply(syncCommands.setFaults, person, 'sync', 'slow');
  }
}

async function arrivalTimes(
  s: SystemScript<SyncWorld>,
  note: { readonly id: string; readonly writtenAtMs: number },
  others: readonly string[]
): Promise<readonly number[]> {
  const took = new Map<string, number>();
  for (let poll = 0; poll <= GIVE_UP_POLLS; poll += 1) {
    const elapsed = (await s.read(clock)) - note.writtenAtMs;
    for (const other of others) {
      if (took.has(other)) continue;
      if ((await s.read(liveNote, other, note.id)) !== null) {
        took.set(other, elapsed);
      }
    }
    if (took.size === others.length || elapsed >= GIVE_UP_MS) break;
    await s.advanceTime(POLL_MS);
  }
  return others.map((other) => took.get(other) ?? GIVE_UP_MS);
}

async function writeInTurn(
  s: SystemScript<SyncWorld>,
  index: number
): Promise<readonly Arrival[]> {
  const writer = PEOPLE[index % PEOPLE.length] ?? PEOPLE[0];
  const id = `note-${String(index)}`;
  const writtenAtMs = await s.read(clock);
  await s.apply(syncCommands.domain, {
    clientId: writer,
    mutation: setSpaceNote.name,
    args: {
      id,
      spaceId: SPACE,
      title: id,
      body: id,
    },
  });
  const others = PEOPLE.filter((person) => person !== writer);
  const times = await arrivalTimes(s, { id, writtenAtMs }, others);
  return times.map((tookMs) => ({ writtenAtMs, tookMs }));
}

export async function noteArrivals(
  open: () => Promise<SystemScript<SyncWorld>>
): Promise<{ readonly arrivals: readonly Arrival[]; readonly endMs: number }> {
  await using s = await open();
  await shareSpace(s);
  const arrivals: Arrival[] = [];
  for (let i = 0; i < NOTE_COUNT; i += 1) {
    arrivals.push(...(await writeInTurn(s, i)));
  }
  return { arrivals, endMs: await s.read(clock) };
}
