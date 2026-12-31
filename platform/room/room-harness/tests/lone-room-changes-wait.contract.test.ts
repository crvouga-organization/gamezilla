import { afterEach, describe, expect, test } from 'bun:test';
import {
  ANSWER_AWAITED_AT_MOST_MS,
  COMMANDS_WAIT_AT_MOST_MS,
  COMMANDS_WAITING_AT_MOST,
  COMPANY_KNOWN_WITHIN_MS,
} from '@platform/room-client/patient-transport';
import { rejectedFrame } from '@platform/room-shared/room-server-types';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import { committed, tallyEntry } from './client-rig';
import { type LoneRoom, openLoneRoom, PHONE, VISITOR } from './lone-room';

const open: LoneRoom[] = [];
const byBob = (seq: number) => tallyEntry(seq, VISITOR.id, 1);

afterEach(() => {
  for (const rig of open.splice(0)) rig.room.close();
});

async function beforeEntering(): Promise<LoneRoom> {
  const rig = await openLoneRoom();
  open.push(rig);
  return rig;
}

async function alone(): Promise<LoneRoom> {
  const rig = await beforeEntering();
  rig.enter();
  return rig;
}

describe('changes of somebody who is alone in their room', () => {
  test('show at once and go out together after a while', async () => {
    const rig = await alone();
    rig.changes(2);
    rig.pass(60_000);
    rig.changes(1);
    expect(rig.tally()).toBe(3);
    const made = rig.waiting();
    rig.pass(COMMANDS_WAIT_AT_MOST_MS - 60_001);
    expect(rig.messages()).toEqual([]);
    rig.pass(1);
    expect(rig.messages()).toEqual([[...made]]);
    expect(rig.waits()).toEqual([
      [
        COMMANDS_WAIT_AT_MOST_MS,
        COMMANDS_WAIT_AT_MOST_MS,
        COMMANDS_WAIT_AT_MOST_MS - 60_000,
      ],
    ]);
    rig.confirm();
    expect(rig.waiting()).toEqual([]);
    expect(rig.tally()).toBe(3);
    expect(rig.timers()).toBe(0);
  });

  test('go out as soon as somebody joins, and each later one at once', async () => {
    const rig = await alone();
    rig.changes(2);
    const made = rig.waiting();
    rig.present(VISITOR);
    expect(rig.messages()).toEqual([[...made]]);
    rig.change();
    expect(rig.messages()).toEqual([[...made], [...rig.waiting().slice(2)]]);
    expect(rig.waits().at(-1)).toEqual([undefined]);
  });

  test('wait again once everybody else has left', async () => {
    const rig = await alone();
    rig.present(VISITOR);
    rig.present();
    rig.change();
    expect(rig.messages()).toEqual([]);
    rig.pass(COMMANDS_WAIT_AT_MOST_MS);
    expect(rig.messages()).toHaveLength(1);
  });

  test('do not wait while another device of the same person is there', async () => {
    const rig = await alone();
    rig.present(PHONE);
    rig.change();
    expect(rig.messages()).toHaveLength(1);
  });

  test('do not wait longer because the room says again that nobody is there', async () => {
    const rig = await alone();
    rig.change();
    rig.pass(COMMANDS_WAIT_AT_MOST_MS - 1);
    rig.present();
    rig.pass(1);
    expect(rig.messages()).toHaveLength(1);
  });
});

describe('changes somebody made while alone in their room', () => {
  test('go out before the app is put away, and at once while it is away', async () => {
    const rig = await alone();
    rig.changes(2);
    rig.attention.turn('background');
    expect(rig.messages()).toHaveLength(1);
    rig.change();
    expect(rig.messages()).toHaveLength(2);
    rig.attention.turn('foreground');
    rig.change();
    expect(rig.messages()).toHaveLength(2);
  });

  test('go out as soon as somebody waits for the answer to one of them', async () => {
    const rig = await alone();
    rig.change();
    const receipt = rig.change();
    expect(rig.messages()).toEqual([]);
    const answer = receipt.wait();
    expect(rig.messages()).toEqual([[...rig.waiting()]]);
    rig.confirm();
    expect(await answer).toMatchObject({ kind: 'committed', throughSeq: 2 });
  });

  test('go out once enough of them wait', async () => {
    const rig = await alone();
    rig.changes(COMMANDS_WAITING_AT_MOST - 1);
    expect(rig.messages()).toEqual([]);
    rig.changes(2);
    expect(rig.messages().map((group) => group.length)).toEqual([
      COMMANDS_WAITING_AT_MOST,
    ]);
  });

  test('go out when the screen asks for them', async () => {
    const rig = await alone();
    rig.change();
    rig.room.sendWaiting();
    expect(rig.messages()).toHaveLength(1);
    rig.room.sendWaiting();
    expect(rig.messages()).toHaveLength(1);
  });
});

describe('changes still waiting when a room is closed', () => {
  test('go out before the room is closed, which hangs up once they are answered', async () => {
    const rig = await alone();
    rig.changes(3);
    const made = rig.waiting();
    rig.room.close();
    expect(rig.messages()).toEqual([[...made]]);
    expect(rig.attention.listeners()).toBe(0);
    for (const [index, id] of made.entries()) {
      expect(rig.wire.isConnected).toBe(true);
      rig.wire.deliver(
        index === 1
          ? rejectedFrame(id, { type: ROOM_ERROR_TYPE.conflict, reason: 'no' })
          : committed([tallyEntry(index + 1, PHONE.id, 1)], id)
      );
    }
    expect(rig.wire.isConnected).toBe(false);
    expect(rig.timers()).toBe(0);
  });

  test('do not keep a closed room on the line for longer than two seconds, nor without need', async () => {
    const silent = await alone();
    silent.change();
    silent.room.close();
    silent.pass(ANSWER_AWAITED_AT_MOST_MS - 1);
    expect(silent.wire.isConnected).toBe(true);
    silent.pass(1);
    expect(silent.wire.isConnected).toBe(false);
    const idle = await alone();
    idle.room.close();
    expect(idle.wire.isConnected).toBe(false);
    expect([silent.timers(), idle.timers()]).toEqual([0, 0]);
  });
});

describe('changes made before a connection', () => {
  test('wait no longer in all when they were made just before it', async () => {
    const rig = await beforeEntering();
    rig.changes(2);
    rig.pass(3_000);
    rig.enter();
    rig.change();
    const made = rig.waiting();
    rig.pass(COMMANDS_WAIT_AT_MOST_MS - 3_001);
    expect(rig.messages()).toEqual([]);
    rig.pass(1);
    expect(rig.messages()).toEqual([[...made]]);
  });

  test('go out with it when they were made long before it', async () => {
    const rig = await beforeEntering();
    rig.changes(3);
    const made = rig.waiting();
    rig.pass(COMMANDS_WAIT_AT_MOST_MS);
    rig.enter();
    rig.pass(0);
    expect(rig.messages()).toEqual([[...made]]);
  });

  test('go out with it when somebody already waits for the answer', async () => {
    const rig = await beforeEntering();
    rig.change();
    const answer = rig.change().wait();
    rig.enter();
    expect(rig.messages()).toEqual([[...rig.waiting()]]);
    rig.confirm();
    expect(await answer).toMatchObject({ kind: 'committed', throughSeq: 2 });
  });

  test('do not hurry for an answer nobody waits for any more', async () => {
    const rig = await beforeEntering();
    const answer = rig.change().wait({ timeoutMs: 1_000 });
    rig.pass(1_000);
    expect(await answer).toEqual({ kind: 'unknown', reason: 'timeout' });
    rig.enter();
    rig.pass(1_000);
    expect(rig.messages()).toEqual([]);
  });
});

describe('changes waiting for a room whose connection was interrupted', () => {
  test('go out exactly once more after it was lost and came back', async () => {
    const rig = await alone();
    rig.changes(2);
    const made = rig.waiting();
    rig.wire.close();
    rig.pass(COMMANDS_WAIT_AT_MOST_MS);
    expect(rig.messages()).toEqual([]);
    rig.wire.connect();
    rig.enter();
    rig.pass(0);
    expect(rig.messages()).toEqual([[...made]]);
    rig.pass(COMMANDS_WAIT_AT_MOST_MS);
    expect(rig.messages()).toHaveLength(1);
  });

  test('wait only shortly until the room says who is there', async () => {
    const rig = await alone();
    rig.wire.close();
    rig.wire.connect();
    rig.wire.deliver({
      v: 1,
      kind: 'welcome',
      fromSeq: 0,
      lastSeq: 0,
      entries: [],
    });
    rig.change();
    rig.pass(COMPANY_KNOWN_WITHIN_MS - 1);
    expect(rig.messages()).toEqual([]);
    rig.pass(1);
    expect(rig.messages()).toHaveLength(1);
    rig.change();
    expect(rig.messages()).toHaveLength(2);
    rig.present();
    rig.change();
    expect(rig.messages()).toHaveLength(2);
  });

  test('go out after a gap in what the room told, none lost and none twice', async () => {
    const rig = await alone();
    rig.changes(2);
    const made = rig.waiting();
    rig.wire.deliver({ v: 1, kind: 'committed', entries: [byBob(3)] });
    expect(rig.messages()).toEqual([]);
    rig.wire.deliver({
      v: 1,
      kind: 'welcome',
      fromSeq: 0,
      lastSeq: 3,
      entries: [byBob(1), byBob(2), byBob(3)],
      commandsPerFrame: 128,
    });
    rig.pass(COMMANDS_WAIT_AT_MOST_MS);
    expect(rig.messages()).toEqual([[...made]]);
  });
});
