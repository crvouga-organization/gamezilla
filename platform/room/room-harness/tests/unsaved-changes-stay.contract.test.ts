import { afterEach, describe, expect, test } from 'bun:test';
import { readTally } from '@platform/room-harness/game-room';
import { RoomCacheInvalidated } from '@platform/room-shared/cache-invalidation';
import type { LogEntry } from '@platform/room-shared/types';
import {
  type ClientRig,
  change,
  commandId,
  committed,
  openClient,
  sentCommands,
  tallyEntry,
  welcome,
} from './client-rig';
import type { CountingClientStorage } from './memory-storage';

const open: ClientRig[] = [];

afterEach(() => {
  for (const rig of open.splice(0)) rig.room.close();
});

async function openPhone(storage?: CountingClientStorage): Promise<ClientRig> {
  const rig = await openClient(storage);
  open.push(rig);
  return rig;
}

function keep(after: number, ids: readonly string[]) {
  return { unsaved: { after, ids, seal: 'sealed' } };
}

function tally(rig: ClientRig): number {
  return readTally(rig.room.state.read());
}

function waiting(rig: ClientRig): readonly string[] {
  return rig.room.diagnostics.pendingIds();
}

async function keptOnThePhone(rig: ClientRig): Promise<readonly string[]> {
  await rig.room.persistence.flush();
  return (await rig.storage.loadQueued()).map(({ id }) => id);
}

const FIRST = tallyEntry(1, 'alice', 1);
const SECOND = tallyEntry(2, 'alice', 1);

async function confirmedUnsaved(): Promise<{
  readonly rig: ClientRig;
  readonly first: string;
}> {
  const rig = await openPhone();
  rig.transport.deliver(welcome([]));
  change(rig, 1);
  const first = commandId(rig, 1);
  rig.transport.deliver({
    ...committed([FIRST], first),
    ...keep(0, [first]),
  });
  return { rig, first };
}

function sentAgain(rig: ClientRig): readonly string[] {
  return sentCommands(rig)
    .slice(1)
    .map(({ id }) => id);
}

function forget(rig: ClientRig, known: readonly LogEntry[] = []): void {
  rig.transport.reconnect();
  rig.transport.deliver(welcome(known));
  rig.transport.deliver(welcome(known));
}

describe('a change the room confirmed before saving it', () => {
  test('no longer waits for an answer, but stays on the phone', async () => {
    const { rig, first } = await confirmedUnsaved();
    expect(waiting(rig)).toEqual([]);
    expect(tally(rig)).toBe(1);
    expect(await keptOnThePhone(rig)).toEqual([first]);
  });

  test('is made again, under its own name and once, when the room has forgotten it', async () => {
    const { rig, first } = await confirmedUnsaved();
    forget(rig);
    expect(sentAgain(rig)).toEqual([first]);
    expect(tally(rig)).toBe(1);
    rig.transport.deliver(committed([FIRST], first));
    expect(waiting(rig)).toEqual([]);
    expect(tally(rig)).toBe(1);
    expect(await keptOnThePhone(rig)).toEqual([]);
  });

  test('goes ahead of the changes made after it', async () => {
    const { rig, first } = await confirmedUnsaved();
    rig.transport.close();
    change(rig, 1);
    const [second = ''] = waiting(rig);
    expect(await keptOnThePhone(rig)).toEqual([first, second]);
    rig.transport.connect();
    rig.transport.deliver(welcome([]));
    rig.transport.deliver(welcome([]));
    expect(sentAgain(rig)).toEqual([first, second]);
    expect(tally(rig)).toBe(2);
  });

  test('is not made again when the room still knows it', async () => {
    const { rig } = await confirmedUnsaved();
    forget(rig, [FIRST]);
    expect(sentAgain(rig)).toEqual([]);
    expect(tally(rig)).toBe(1);
  });
});

describe('a phone lets go of a confirmed change', () => {
  test('once a later message no longer names it as unsaved', async () => {
    const { rig, first } = await confirmedUnsaved();
    change(rig, 1);
    const second = commandId(rig, 2);
    rig.transport.deliver({
      ...committed([SECOND], second),
      ...keep(0, [first, second]),
    });
    expect(await keptOnThePhone(rig)).toEqual([first, second]);
    rig.transport.deliver({
      ...committed([tallyEntry(3, 'bob', 1)]),
      ...keep(1, [second, 'by bob']),
    });
    expect(await keptOnThePhone(rig)).toEqual([second]);
    rig.transport.deliver(committed([tallyEntry(4, 'bob', 1)]));
    expect(await keptOnThePhone(rig)).toEqual([]);
    expect(tally(rig)).toBe(4);
  });

  test('when the room asks everybody to start over for good', async () => {
    const { rig } = await confirmedUnsaved();
    rig.transport.deliver(
      committed([{ seq: 2, event: RoomCacheInvalidated({}) }])
    );
    rig.transport.deliver(welcome([]));
    expect(sentAgain(rig)).toEqual([]);
    expect(await keptOnThePhone(rig)).toEqual([]);
    expect(tally(rig)).toBe(0);
  });

  test('but never of one that was not confirmed at all', async () => {
    const rig = await openPhone();
    rig.transport.deliver(welcome([]));
    change(rig, 1);
    const first = commandId(rig, 1);
    rig.transport.deliver({
      ...committed([tallyEntry(1, 'bob', 1)]),
      ...keep(0, ['by bob']),
    });
    expect(await keptOnThePhone(rig)).toEqual([first]);
    expect(waiting(rig)).toEqual([first]);
  });
});

describe('a phone that was closed with a confirmed but unsaved change', () => {
  async function reopened(): Promise<{
    readonly rig: ClientRig;
    readonly first: string;
  }> {
    const { rig: before, first } = await confirmedUnsaved();
    await before.room.persistence.flush();
    before.room.close();
    return { rig: await openPhone(before.storage), first };
  }

  test('shows it once and offers to bring it back', async () => {
    const { rig, first } = await reopened();
    expect(tally(rig)).toBe(1);
    expect(waiting(rig)).toEqual([]);
    expect(rig.transport.sent).toEqual([
      expect.objectContaining({
        kind: 'sync',
        fromSeq: 1,
        returns: { after: 0, ids: [first], seal: 'sealed', entries: [FIRST] },
      }),
    ]);
    rig.transport.deliver(welcome([FIRST]));
    expect(sentCommands(rig)).toEqual([]);
  });

  test('makes it again when the room has forgotten it', async () => {
    const { rig, first } = await reopened();
    rig.transport.deliver(welcome([]));
    rig.transport.deliver(welcome([]));
    expect(sentCommands(rig).map(({ id }) => id)).toEqual([first]);
    expect(tally(rig)).toBe(1);
  });
});
