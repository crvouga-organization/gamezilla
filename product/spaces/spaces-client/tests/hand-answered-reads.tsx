import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import {
  createSqlWatchRegistry,
  isRowRecords,
} from '@pkgs/sync-engine-client-ts/shared-watch-registry';
import { queryTableNames } from '@pkgs/sync-engine-client-ts/sql-watch';
import { INITIAL_SYNC_STATUS } from '@pkgs/sync-engine-client-ts/sync-status';
import { createTableChangeBus } from '@pkgs/sync-engine-client-ts/table-change-bus';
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
