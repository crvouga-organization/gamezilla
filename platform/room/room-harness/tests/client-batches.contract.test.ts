import { afterEach, describe, expect, test } from 'bun:test';
import { AddOne, readTally, TakeOne } from '@platform/room-harness/game-room';
import type { LogEntry } from '@platform/room-shared/types';
import {
  parseClientToServerWire,
  ROOM_WIRE_KIND,
  WIRE_VERSION,
} from '@platform/room-shared/wire';
import {
  type ClientRig,
  change,
  committed,
  nextSeq,
  openClient,
  tallyEntry,
  welcome,
} from './client-rig';

const open: ClientRig[] = [];

afterEach(() => {
  for (const rig of open.splice(0)) rig.room.close();
});

async function away(changes: number): Promise<ClientRig> {
  const rig = await openClient();
  open.push(rig);
  for (let made = 0; made < changes; made += 1) change(rig, 1);
  return rig;
}

function offering(commandsPerFrame: unknown) {
  return { ...welcome([]), commandsPerFrame };
}

function sentGroups(rig: ClientRig): readonly (readonly string[])[] {
  return rig.transport.sent.flatMap((raw) => {
    const frame = parseClientToServerWire(raw);
    if (frame?.kind === 'command') return [[frame.id]];
    if (frame?.kind === 'commands')
      return [frame.commands.map((command) => command.id)];
    return [];
  });
}

function waiting(rig: ClientRig): readonly string[] {
  return rig.room.diagnostics.pendingIds();
}

function answerTo(
  answers: readonly { readonly id: string; readonly by: readonly number[] }[],
  from: number
) {
  const entries: LogEntry[] = [];
  for (const { by } of answers)
    for (const amount of by)
      entries.push(tallyEntry(from + entries.length, 'alice', amount));
  return {
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.committed,
    commands: answers.map(({ id, by }) => ({ id, events: by.length })),
    entries,
  };
}

function tally(rig: ClientRig): number {
  return readTally(rig.room.state.read());
}

describe('changes made while away', () => {
  test('go out in as few messages as the room takes at once', async () => {
    const rig = await away(7);
    const ids = waiting(rig);
    rig.transport.deliver(offering(3));
    expect(sentGroups(rig)).toEqual([
      ids.slice(0, 3),
      ids.slice(3, 6),
      ids.slice(6),
    ]);
  });

  test.each([undefined, 0, 1, 'many'])(
    'go out one by one when the room offers %p',
    async (offer) => {
      const rig = await away(3);
      rig.transport.deliver(offering(offer));
      expect(sentGroups(rig)).toEqual(waiting(rig).map((id) => [id]));
    }
  );

  test('go out one by one again after the next welcome offers nothing', async () => {
    const rig = await away(2);
    rig.transport.deliver(offering(8));
    expect(sentGroups(rig)).toHaveLength(1);
    rig.transport.reconnect();
    rig.transport.deliver(welcome([]));
    expect(sentGroups(rig).slice(1)).toEqual(waiting(rig).map((id) => [id]));
  });

  test('never make a message larger than the room reads', async () => {
    const rig = await openClient();
    open.push(rig);
    const note = 'x'.repeat(100_000);
    for (let made = 0; made < 5; made += 1)
      rig.room.command({
        ...AddOne({}),
        payload: { note: `${note}${String(made)}` },
      });
    rig.transport.deliver(offering(128));
    for (const raw of rig.transport.sent)
      expect(JSON.stringify(raw).length).toBeLessThan(270_000);
    expect(sentGroups(rig).flat()).toEqual([...waiting(rig)]);
  });
});

describe('one answer for several commands', () => {
  test('settles each of them with its own events and replays nothing when it is as predicted', async () => {
    const rig = await openClient();
    open.push(rig);
    const receipts = [AddOne({}), TakeOne({}), AddOne({})].map((payload) =>
      rig.room.command(payload)
    );
    const by = [1, -1, 1];
    rig.transport.deliver(offering(8));
    const shown = rig.room.state.read();
    const decided = rig.handles();
    rig.transport.deliver(
      answerTo(
        waiting(rig).map((id, index) => ({
          id,
          by: by.slice(index, index + 1),
        })),
        1
      )
    );
    expect(waiting(rig)).toEqual([]);
    expect(rig.handles()).toBe(decided);
    expect(rig.room.state.read()).toBe(shown);
    for (const [index, receipt] of receipts.entries())
      expect(await receipt.wait()).toMatchObject({
        kind: 'committed',
        throughSeq: index + 1,
        entries: [{ seq: index + 1, event: { payload: { by: by[index] } } }],
      });
    await rig.room.persistence.flush();
    expect(rig.storage.queue).toEqual([]);
    expect(rig.storage.entries.map(({ seq }) => seq)).toEqual([1, 2, 3]);
  });

  test('leaves the commands it does not name waiting on top', async () => {
    const rig = await away(3);
    const ids = waiting(rig);
    rig.transport.deliver(offering(8));
    rig.transport.deliver(
      answerTo(
        ids.slice(0, 2).map((id) => ({ id, by: [1] })),
        1
      )
    );
    expect(waiting(rig)).toEqual(ids.slice(2));
    expect(tally(rig)).toBe(3);
  });
});

describe('one answer for several commands that was not expected', () => {
  test('that differs from the prediction is taken over, and what still waits is decided anew once', async () => {
    const rig = await away(4);
    const ids = waiting(rig);
    rig.transport.deliver(offering(8));
    const decided = rig.handles();
    rig.transport.deliver(
      answerTo(
        [
          { id: ids[0] ?? '', by: [1] },
          { id: ids[1] ?? '', by: [5, 5] },
          { id: ids[2] ?? '', by: [1] },
        ],
        1
      )
    );
    expect(waiting(rig)).toEqual(ids.slice(3));
    expect(rig.handles() - decided).toBe(1);
    expect(tally(rig)).toBe(13);
  });

  test('that skips an entry asks for the missing part and keeps everything waiting', async () => {
    const rig = await away(2);
    const ids = waiting(rig);
    rig.transport.deliver(offering(8));
    rig.transport.deliver(
      answerTo(
        ids.map((id) => ({ id, by: [1] })),
        4
      )
    );
    expect(waiting(rig)).toEqual(ids);
    expect(rig.room.status.read().isSynced).toBe(false);
    expect(rig.transport.sent.at(-1)).toEqual({
      v: WIRE_VERSION,
      kind: 'sync',
      fromSeq: 0,
      keepsEntries: true,
      entryLimit: 120,
    });
  });

  test('that arrives again changes nothing', async () => {
    const rig = await away(2);
    const answer = answerTo(
      waiting(rig).map((id) => ({ id, by: [1] })),
      1
    );
    rig.transport.deliver(offering(8));
    rig.transport.deliver(answer);
    rig.transport.deliver(answer);
    expect(tally(rig)).toBe(2);
    rig.transport.deliver(committed([tallyEntry(nextSeq(rig), 'bob', 1)]));
    expect(tally(rig)).toBe(3);
  });
});
