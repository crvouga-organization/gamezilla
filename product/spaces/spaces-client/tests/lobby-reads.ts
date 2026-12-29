import type { Sql } from '@platform/sql-shared/sql';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { flush } from 'solid-js';
import { watchRows } from './sync-engine-double';

type LobbyRead = 'hosted' | 'list' | 'other';

type LobbyRow = Readonly<Record<string, unknown>>;

function lobbyRead(query: Sql<unknown>): LobbyRead {
  if (/AS hosted\b/.test(query.sql)) return 'hosted';
  if (query.sql.includes('AS hosted_by_viewer')) return 'list';
  return 'other';
}

export type LobbyReads = {
  readonly watch: SyncEngine['watch'];
  readonly answerHosted: (count: number) => void;
  readonly answerHostedCard: () => void;
  readonly answerListEmpty: () => void;
};

export function lobbyReads(): LobbyReads {
  const listeners = new Set<() => void>();
  const answers: Record<LobbyRead, readonly LobbyRow[] | undefined> = {
    hosted: undefined,
    list: undefined,
    other: [],
  };
  const answer = (read: LobbyRead, rows: readonly LobbyRow[]): void => {
    answers[read] = rows;
    for (const listener of listeners) listener();
    flush();
  };
  return {
    watch: watchRows((query) => {
      const read = lobbyRead(query);
      return {
        rows: () => answers[read] ?? [],
        hydrated: () => answers[read] !== undefined,
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      };
    }),
    answerHosted: (count) => answer('hosted', [{ hosted: count }]),
    answerHostedCard: () =>
      answer('list', [{ id: 'space-host-1', hosted_by_viewer: 1 }]),
    answerListEmpty: () => answer('list', []),
  };
}
