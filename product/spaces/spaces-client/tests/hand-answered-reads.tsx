import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Sql } from '@platform/sql-shared/sql';
import {
  createSqlWatchRegistry,
  isRowRecords,
} from '@platform/sync-engine-client/shared-watch-registry';
import { queryTableNames } from '@platform/sync-engine-snapshots-client/sql-watch';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import { flush } from 'solid-js';
import { answeredEmpty, syncEngineDouble } from './sync-engine-double';

type Row = Record<string, unknown>;

const MOST_READS = 100;

export function handAnsweredReads(table: string) {
  const bus = createTableChangeBus();
  const { clock, timers } = createHarnessClock();
  const stored: Row[] = [];
  const underWay: (() => void)[] = [];
  const db = {
    ...syncEngineDouble().db,
    query: <T extends Row>(query: Sql<T>): Promise<T[]> => {
      const rows = queryTableNames(query.sql).has(table) ? [...stored] : [];
      return new Promise((answer, fail) => {
        underWay.push(() => {
          if (isRowRecords<T>(rows)) answer(rows);
          else fail(new TypeError('stored rows must be records'));
        });
      });
    },
  };
  const { watch } = createSqlWatchRegistry({
    db,
    bus,
    timers,
    scheduleNotify: undefined,
  });
  return {
    clock,
    timers,
    engine: syncEngineDouble({
      db,
      watch,
      mutationFeedback: () => answeredEmpty(),
      status: {
        getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, online: true }),
        subscribe: () => () => undefined,
      },
    }),
    startReadingAgain: (): void => bus.emit([table]),
    store: (row: Row): void => {
      stored.push(row);
      bus.emit([table]);
    },
    answerInTurn: async (afterEach: () => void): Promise<void> => {
      for (let read = 0; read < MOST_READS; read += 1) {
        const answer = underWay.shift();
        if (answer === undefined) return;
        answer();
        await new Promise((done) => setImmediate(done));
        flush();
        afterEach();
      }
      throw new Error('the reads never come to an end');
    },
  };
}
