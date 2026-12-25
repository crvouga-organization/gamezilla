import { expect } from 'bun:test';
import type { AppWorld, Path } from '@libs/runtime-harness-ts/journey-route';
import { type Transition, via } from '@libs/runtime-harness-ts/journey-route';
import { SAFETY_INDEX } from '@pkgs/db-indexes-root-harness-ts/index-safety-fixtures';
import {
  INDEX_SAFETY_TARGET,
  resumeSafetyReconcile,
  runSafetyPlan,
  runSafetyReconcile,
  safetySnapshot,
  selectSafetyFixture,
  setWriteInterruption,
} from '@pkgs/db-indexes-root-harness-ts/index-safety-system';
import { exampleSetup } from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';
import {
  AddOne,
  ClaimRoom,
  MATCH_STATUS,
  readMatchStatus,
  readOwner,
  readTally,
  readWinner,
  StartMatch,
} from '@pkgs/room-root-harness-ts/game-room';
import { inSync } from '@pkgs/room-root-harness-ts/observations';
import { readClient, readServer } from '@pkgs/room-root-harness-ts/read-state';
import {
  dispatch,
  addClient as join,
} from '@pkgs/room-root-harness-ts/room-actions';
import { ROOM_TARGET, roomSetup } from '@pkgs/room-root-harness-ts/system';
import { syncCommands } from '@pkgs/sync-engine-harness-ts/device-actions';
import { deleteNote, setNote } from '@pkgs/sync-engine-harness-ts/mutations';
import { liveNote, liveNotes } from '@pkgs/sync-engine-harness-ts/reads';
import { SYNC_TARGET, syncSetup } from '@pkgs/sync-engine-harness-ts/system';
import { openTools } from './model-tools';

export async function independent<T extends AsyncDisposable>(
  w: AppWorld,
  run: Promise<T>
) {
  const instance = await run;
  (await w.s.read((s) => s)).session.onDispose(async () =>
    instance[Symbol.asyncDispose]()
  );
  return instance;
}
const devices = ['phone', 'tablet'];
async function noteReplicas(w: AppWorld) {
  const r = await independent(w, SYNC_TARGET.open(syncSetup()));
  const note = { id: 'Groceries', title: 'Groceries', body: 'milk' };
  const read = (id: string) => r.read(liveNote, id, note.id);
  const messages = () =>
    r.read((s) =>
      (s.session.trace?.records() ?? []).filter(
        (e) => e.type === 'network' && e.to === 'pubsub:tablet'
      )
    );
  const deleted = async () => {
    for (const id of ['server', ...devices]) {
      expect((await read(id))?.deletedAt).toBeString();
      expect(await r.read(liveNotes, id)).toEqual([]);
    }
  };
  const delivery = { earlier: 0 };
  return { w, r, read, note, messages, delivery, deleted };
}

function sendOfflineNote({
  w,
  r,
  read,
  note,
  messages,
  delivery,
}: Awaited<ReturnType<typeof noteReplicas>>): Transition[] {
  return [
    openTools(w),
    via('Opens the notes example', 'Tools: Notes example', async () => {
      for (const id of devices) {
        await r.apply(syncCommands.addClient, { id, actorId: 'alice' });
        expect(await read(id)).toBeNull();
      }
    }),
    via('Writes an allowed note offline', 'Notes: Offline note', async () => {
      await r.apply(syncCommands.offline, 'phone');
      await r.apply(syncCommands.disconnect, 'phone');
      await r.apply(syncCommands.domain, {
        clientId: 'phone',
        mutation: setNote.name,
        args: note,
      });
      expect(await read('phone')).toMatchObject({
        body: note.body,
        deletedAt: null,
      });
      expect(await read('server')).toBeNull();
    }),
    via(
      'Connection returns and accepts the note',
      'Notes: Saved note',
      async () => {
        await r.apply(syncCommands.pauseNetwork, 'tablet', 'live');
        await r.apply(syncCommands.connect, 'phone');
        await r.apply(syncCommands.online, 'phone');
        await r.until((s) => liveNote(s, 'server', note.id), {
          maxMs: 15000,
          pred: (row) => row?.body === note.body && row.deletedAt === null,
        });
        await r.advanceTime(250);
        for (const event of await messages()) {
          if (
            event.type === 'network' &&
            event.op === 'hold.enqueue' &&
            typeof event.detail === 'object' &&
            event.detail !== null &&
            'messageId' in event.detail
          )
            delivery.earlier = Number(event.detail['messageId']);
        }
        expect(delivery.earlier).toBeGreaterThan(0);
      }
    ),
  ];
}

export async function notes(w: AppWorld): Promise<Path> {
  const ctx = await noteReplicas(w);
  const { r, read, note, messages, delivery, deleted } = ctx;
  return {
    steps: [
      ...sendOfflineNote(ctx),
      via('Removes the note', 'Notes: Removed note', async () => {
        await r.apply(syncCommands.domain, {
          clientId: 'phone',
          mutation: deleteNote.name,
          args: { id: note.id },
        });
        await r.until((s) => liveNote(s, 'server', note.id), {
          maxMs: 15000,
          pred: (row) => row?.deletedAt != null,
        });
        expect((await read('phone'))?.deletedAt).toBeString();
      }),
      via('An earlier copy arrives', 'Notes: Removed note', async () => {
        await r.apply(syncCommands.resumeNetwork, 'tablet', 'live');
        await r.advanceTime(1000);
        expect(
          (await messages()).some(
            (e) =>
              e.type === 'network' &&
              e.op === 'deliver' &&
              e.detail === delivery.earlier
          )
        ).toBe(true);
        await r.until((s) => liveNote(s, 'tablet', note.id), {
          maxMs: 15000,
          pred: (row) => row?.deletedAt != null,
        });
      }),
    ],
    ends: { 'Notes: Removed note': deleted },
  };
}
export async function room(w: AppWorld): Promise<Path> {
  const r = await independent(w, ROOM_TARGET.open(roomSetup(w.ctx.testId)));
  const state = () => readServer(r);
  const settle = () => r.until(inSync, { stepMs: 25, maxMs: 15000 });
  const verify = async () => {
    for (const position of [
      await state(),
      await readClient(r, 'white'),
      await readClient(r, 'black'),
    ]) {
      expect(readOwner(position)).toBe('white');
      expect(readTally(position)).toBe(1);
      expect(readMatchStatus(position)).toBe(MATCH_STATUS.over);
      expect(readWinner(position)).toBe('black');
    }
  };
  return {
    steps: [
      openTools(w),
      via('Opens the room example', 'Tools: Room example', async () => {
        for (const id of ['white', 'black'])
          await r.apply(join, { id, identity: id });
        await settle();
        expect(readOwner(await state())).toBeNull();
        expect(readTally(await state())).toBe(0);
      }),
      via('Claims the unowned example room', 'Room: Owned room', async () => {
        await r.apply(dispatch, {
          clientId: 'white',
          payload: ClaimRoom({}),
        });
        await settle();
        expect(readOwner(await state())).toBe('white');
      }),
      via('Changes the shared tally', 'Room: Owned room', async () => {
        await r.apply(dispatch, { clientId: 'white', payload: AddOne({}) });
        await settle();
        expect(readTally(await readClient(r, 'black'))).toBe(1);
      }),
      via('Starts the example timed match', 'Room: Timed match', async () => {
        await r.apply(dispatch, {
          clientId: 'white',
          payload: StartMatch({ whiteMs: 5000, blackMs: 5000 }),
        });
        await settle();
        expect(readMatchStatus(await state())).toBe(MATCH_STATUS.playing);
      }),
      via('The example match clock expires', 'Room: Match over', async () => {
        await r.advanceTime(5100);
        await settle();
        expect(readWinner(await state())).toBe('black');
      }),
      via('Returns to the example room', 'Room: Owned room', async () => {
        expect(readOwner(await readClient(r, 'white'))).toBe('white');
      }),
    ],
    ends: { 'Room: Owned room': verify },
  };
}
async function maintenanceDatabase(w: AppWorld) {
  const r = await independent(
    w,
    INDEX_SAFETY_TARGET.open(exampleSetup(w.ctx.testId))
  );
  const indexes = () => r.read((s) => s.db.introspectIndexes());
  return { r, indexes };
}

function interruptMaintenance({
  r,
}: Awaited<ReturnType<typeof maintenanceDatabase>>): Transition[] {
  return [
    via('Opens environment information', 'Tools: Environment', async () => {
      expect(await r.read((s) => s.deadlineMs)).toBeGreaterThan(0);
      expect(await r.read((s) => s.clock.now())).toBeNumber();
    }),
    via(
      'Opens maintenance evidence',
      'Tools: Database maintenance',
      async () => {
        await r.apply(selectSafetyFixture, 'mixed reconciliation');
        expect(await r.read(safetySnapshot)).toBeTruthy();
      }
    ),
    via(
      'Eligible index work is planned',
      'Database Maintenance: Planned maintenance',
      async () => {
        await r.apply(runSafetyPlan);
        expect(await r.read((s) => s.plan?.actions.length)).toBeGreaterThan(1);
      }
    ),
    via(
      'Index work begins',
      'Database Maintenance: Running maintenance',
      async () => {
        await r.apply(setWriteInterruption, 1, true);
        await r.apply(runSafetyReconcile);
        expect(await r.read((s) => s.writes.length)).toBe(1);
      }
    ),
    via(
      'Index work is interrupted',
      'Database Maintenance: Interrupted maintenance',
      async () => {
        expect(
          await r.read(
            (s) => s.error !== null || (s.report?.remaining.length ?? 0) > 0
          )
        ).toBe(true);
        expect(await r.read(safetySnapshot)).not.toBe(
          await r.read((s) => s.before)
        );
      }
    ),
  ];
}

function resumeMaintenance({
  r,
  indexes,
}: Awaited<ReturnType<typeof maintenanceDatabase>>): Transition[] {
  return [
    via(
      'Maintenance resumes from its persisted outcome',
      'Database Maintenance: Planned maintenance',
      async () => {
        await r.apply(runSafetyPlan);
        expect(await r.read((s) => s.plan?.actions.length)).toBeGreaterThan(0);
      }
    ),
    via(
      'Index work begins',
      'Database Maintenance: Running maintenance',
      async () => {
        await r.apply(resumeSafetyReconcile);
        expect(await r.read((s) => s.writes.length)).toBeGreaterThan(0);
      }
    ),
    via(
      'Index work completes',
      'Database Maintenance: Completed maintenance',
      async () => {
        const owned = (await indexes()).filter((i) => i.isOwned);
        expect(owned.map((i) => i.columns[0]).sort()).toEqual([
          'body',
          'owner_id',
          'user_id',
        ]);
        expect(owned.every((i) => i.isValid)).toBe(true);
        expect(await r.read((s) => s.report?.remaining)).toEqual([]);
        expect(await r.read((s) => s.report?.failed)).toEqual([]);
      }
    ),
  ];
}

export async function maintenance(w: AppWorld): Promise<Path> {
  const ctx = await maintenanceDatabase(w);
  const { r, indexes } = ctx;
  let keep: string[] = [];
  const verify = async () => {
    expect((await indexes()).map((i) => i.name).sort()).toEqual(keep);
    expect(await r.read((s) => s.report?.remaining)).toEqual([]);
    expect(await r.read((s) => s.report?.failed)).toEqual([]);
  };
  return {
    steps: [
      openTools(w),
      ...interruptMaintenance(ctx),
      ...resumeMaintenance(ctx),
      via(
        'Another maintenance cycle begins',
        'Database Maintenance: Maintenance evidence',
        async () => {
          await r.apply(selectSafetyFixture, 'expired retirement');
          const before = await indexes();
          expect(before.some((i) => i.name === SAFETY_INDEX && i.isOwned)).toBe(
            true
          );
          keep = before
            .filter((i) => i.name !== SAFETY_INDEX)
            .map((i) => i.name)
            .sort();
        }
      ),
      via(
        'Unused owned indexes are selected for retirement',
        'Database Maintenance: Retiring maintenance',
        async () => {
          await r.apply(runSafetyPlan);
          expect(await r.read((s) => s.plan?.actions)).toContainEqual(
            expect.objectContaining({ name: SAFETY_INDEX, kind: 'drop' })
          );
        }
      ),
      via(
        'Owned unused indexes finish retiring',
        'Database Maintenance: Maintenance evidence',
        async () => {
          await r.apply(runSafetyReconcile);
          expect((await indexes()).some((i) => i.name === SAFETY_INDEX)).toBe(
            false
          );
        }
      ),
    ],
    ends: { 'Database Maintenance: Maintenance evidence': verify },
  };
}
