import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { readUtf8 } from '@platform/object-store-shared/helpers';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { FEEDBACK_PRIVACY } from '@product/feedback-shared/account-privacy';
import { FEEDBACK_TABLES } from '@product/feedback-shared/tables';
import type {
  BugReport,
  BugReportRecords,
} from '@product/feedback-shared/types';
import {
  createPostgresBugReportRecords,
  type PostgresBugReportInner,
} from '../src/postgres-bug-report-records';

type RoomsArg = Parameters<typeof FEEDBACK_PRIVACY.snapshot>[1];
function unexpectedRoomAccess(): never {
  throw new Error('feedback privacy does not access rooms');
}
const NO_ROOMS: RoomsArg = {
  read: unexpectedRoomAccess,
  hasAuthority: unexpectedRoomAccess,
  setAvailability: unexpectedRoomAccess,
  send: unexpectedRoomAccess,
  disconnect: unexpectedRoomAccess,
  sendAndDisconnect: unexpectedRoomAccess,
  eraseIdentity: unexpectedRoomAccess,
};

function sequentialIds() {
  let seq = 0;
  return () => `report-${++seq}`;
}

function reportSink(
  record: PostgresBugReportInner['record']
): PostgresBugReportInner {
  return {
    find: async () => null,
    countOnDay: async () => ({ fromDevice: 0, total: 0 }),
    listOnDay: async () => [],
    record,
    check: async () => undefined,
  };
}
const ALICE = '22222222-2222-4222-8222-222222222222';
const BOB = '33333333-3333-4333-8333-333333333333';
const USER_ALICE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DAY = '2026-12-31';

const authAccountDevices = defineTable({
  domain: 'auth',
  name: 'auth_account_devices',
  columns: { user_id: 'text', device_id: 'text' },
});

function reportOf(index: number, reporterId = ALICE): BugReport {
  return {
    schema: 'bug-report/v1',
    id: `11111111-1111-4111-8111-${String(index).padStart(12, '0')}`,
    reporterId,
    description: `Bug number ${index}`,
    createdAt: `${DAY}T10:00:00.000Z`,
    debugInfo: { events: [], details: [] },
    screenshots: [],
    attachments: [],
  };
}

async function openFeedbackDb() {
  const db = SqlClientImplBunSqlite.open(':memory:');
  await db.connect();
  await reconcileSqliteSchema(
    db,
    registerTables([...FEEDBACK_TABLES, authAccountDevices])
  );
  return db;
}

test('atomic reservation prevents two servers racing on the same report id and allows expired takeover', async () => {
  const db = await openFeedbackDb();
  try {
    const { clock } = createHarnessClock({
      startMs: Date.parse(`${DAY}T10:00:00.000Z`),
    });
    let seq = 0;
    const inner: PostgresBugReportInner = {
      find: async () => null,
      countOnDay: async () => ({ fromDevice: 0, total: 0 }),
      record: async (report) => ({ id: report.id }),
      check: async () => undefined,
    };
    const records = createPostgresBugReportRecords({
      db,
      inner,
      clock,
      createId: () => `owner-${String(++seq)}`,
    });
    const id = reportOf(1).id;
    const first = await records.reserve(id);
    const second = await records.reserve(id);
    expect(first).not.toBeNull();
    expect(second).toBeNull();

    clock.advance(5 * 60_000 + 1);
    const takeover = await records.reserve(id);
    expect(takeover).not.toBeNull();

    await first?.release();
    expect(await records.reserve(id)).toBeNull();

    await takeover?.release();
    const third = await records.reserve(id);
    expect(third).not.toBeNull();
    await third?.release();
  } finally {
    await db.disconnect();
  }
});

test('retries and concurrent record() calls never double-count bug_report_daily_limits and dual-write R2 mirror', async () => {
  const db = await openFeedbackDb();
  try {
    const { clock } = createHarnessClock({
      startMs: Date.parse(`${DAY}T10:00:00.000Z`),
    });
    const mirrorStore = new ObjectStoreImplInMemory();
    let seq = 0;
    let innerRecords = 0;
    const inner = reportSink(async () => {
      innerRecords += 1;
      return {
        id: String(innerRecords),
        url: `https://github.com/team/app/issues/${innerRecords}`,
      };
    });
    const records = createPostgresBugReportRecords({
      db,
      inner,
      mirrorStore,
      clock,
      createId: () => `id-${String(++seq)}`,
    });
    const report = reportOf(1, ALICE);
    expect(await records.countOnDay(DAY, ALICE)).toEqual({
      fromDevice: 0,
      total: 0,
    });

    const first = await records.record(report);
    expect(await records.record(report)).toEqual(first);
    expect(innerRecords).toBe(1);
    expect(await records.countOnDay(DAY, ALICE)).toEqual({
      fromDevice: 1,
      total: 1,
    });
    expect(await records.countOnDay(DAY, BOB)).toEqual({
      fromDevice: 0,
      total: 1,
    });

    expect(
      await readUtf8(mirrorStore, `reports/${report.id}/receipt.json`)
    ).not.toBeNull();
    expect(
      await mirrorStore.head(`limits/${DAY}/reporters/${ALICE}/${report.id}`)
    ).toBe(true);
    expect(await mirrorStore.head(`limits/${DAY}/all/${report.id}`)).toBe(true);

    const recordedLease = await records.reserve(report.id);
    expect(recordedLease).not.toBeNull();
    await recordedLease?.release();
    expect(await records.find(report.id)).toEqual({
      reporterId: ALICE,
      issue: first,
    });
  } finally {
    await db.disconnect();
  }
});

test('PG-first reader falls back for pre-deploy rows and baseline sync unions PG + GitHub without double-counting', async () => {
  const db = await openFeedbackDb();
  try {
    const { clock } = createHarnessClock({
      startMs: Date.parse(`${DAY}T10:00:00.000Z`),
    });
    const preDeploy = reportOf(99, ALICE);
    let listCalls = 0;
    let fallbackFinds = 0;
    const fallback: Pick<BugReportRecords, 'find' | 'countOnDay'> = {
      find: async (id) => {
        fallbackFinds += 1;
        return id === preDeploy.id
          ? { reporterId: ALICE, issue: { id: '99' } }
          : null;
      },
      countOnDay: async () => ({ fromDevice: 0, total: 0 }),
    };
    const inner: PostgresBugReportInner = {
      ...fallback,
      listOnDay: async () => {
        listCalls += 1;
        return [{ id: preDeploy.id, reporterId: ALICE }];
      },
      record: async (report) => ({ id: report.id }),
      check: async () => undefined,
    };
    const records = createPostgresBugReportRecords({
      db,
      inner,
      fallback,
      clock,
      createId: sequentialIds(),
    });

    expect(await records.find(preDeploy.id)).toEqual({
      reporterId: ALICE,
      issue: { id: '99' },
    });
    expect(fallbackFinds).toBe(1);

    await records.record(reportOf(1, ALICE));
    expect(await records.countOnDay(DAY, ALICE)).toEqual({
      fromDevice: 2,
      total: 2,
    });
    expect(listCalls).toBe(1);
    expect(await records.countOnDay(DAY, ALICE)).toEqual({
      fromDevice: 2,
      total: 2,
    });
    expect(listCalls).toBe(1);
  } finally {
    await db.disconnect();
  }
});

test('FEEDBACK_PRIVACY maps reporter_id via auth_account_devices and erases personal data while preserving aggregate counts', async () => {
  const db = await openFeedbackDb();
  try {
    const { clock } = createHarnessClock({
      startMs: Date.parse(`${DAY}T10:00:00.000Z`),
    });
    await db.run(sql`INSERT INTO auth_account_devices (
        id, user_id, device_id, created_at, updated_at, deleted_at
      ) VALUES (
        ${'link-1'}, ${USER_ALICE}, ${ALICE}, ${`${DAY}T09:00:00.000Z`}, ${`${DAY}T09:00:00.000Z`}, NULL
      )`);
    const inner = reportSink(async (report) => ({ id: report.id }));
    const records = createPostgresBugReportRecords({
      db,
      inner,
      clock,
      createId: sequentialIds(),
    });
    await records.record(reportOf(1, ALICE));
    await records.record(reportOf(2, BOB));

    const env = {
      actorId: USER_ALICE,
      deviceId: '',
      accountId: USER_ALICE,
      isAnon: false,
      now: () => new Date(clock.now()),
      serverNow: () => new Date(clock.now()),
      createId: () => 'erase-1',
    };
    const snap = await FEEDBACK_PRIVACY.snapshot({ tx: db, env }, NO_ROOMS);
    expect(snap).toMatchObject({ reports: [{ report_id: reportOf(1).id }] });

    await FEEDBACK_PRIVACY.erase({ tx: db, env }, NO_ROOMS);
    expect(await FEEDBACK_PRIVACY.snapshot({ tx: db, env }, NO_ROOMS)).toEqual({
      reports: [],
    });

    const rows = await db.query(
      sql<{
        report_id: string;
        reporter_id: string | null;
        description: string;
        report_json: string | null;
      }>`SELECT report_id, reporter_id, description, report_json FROM bug_reports ORDER BY report_id`
    );
    expect(rows[0]).toMatchObject({
      report_id: reportOf(1).id,
      reporter_id: null,
      description: '[erased]',
      report_json: null,
    });
    expect(rows[1]?.reporter_id).toBe(BOB);

    const allLimit = await db.query(sql<{ report_count: number }>`
      SELECT report_count FROM bug_report_daily_limits WHERE day = ${DAY} AND scope = ${'all'} AND reporter_id = ${''}
    `);
    expect(Number(allLimit[0]?.report_count)).toBe(2);
  } finally {
    await db.disconnect();
  }
});
