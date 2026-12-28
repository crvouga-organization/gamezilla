import type { Timers } from '@platform/clock-shared/types';
import type {
  PreparedStatement,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';

export type DatabaseTab = {
  readonly announcing: (db: SqlClient) => SqlClient;
  readonly onSavedByAnotherTab: (listener: () => void) => () => void;
  readonly close: () => void;
};

export type DatabaseTabs = { readonly open: () => DatabaseTab };

type OpenTab = {
  readonly listeners: Set<() => void>;
  isNewsUnderWay: boolean;
};

function announcingClient(db: SqlClient, announce: () => void): SqlClient {
  const announced = <T>(save: Promise<T>): Promise<T> => {
    void save.then(announce, () => undefined);
    return save;
  };
  return {
    connect: () => db.connect(),
    disconnect: () => db.disconnect(),
    query: (query) => db.query(query),
    run: (query) => announced(db.run(query)),
    prepare: <T extends Record<string, unknown>>(query: Sql<T>) => {
      const statement = db.prepare(query);
      const announcing: PreparedStatement<T> = {
        query: (params) => statement.query(params),
        run: (params) => announced(statement.run(params)),
      };
      return announcing;
    },
    transaction: (body, mode) => {
      const work = db.transaction(body);
      return mode === 'read-only-snapshot' ? work : announced(work);
    },
  };
}

export function createDatabaseTabs(timers: Timers): DatabaseTabs {
  const openTabs = new Set<OpenTab>();

  const deliverTo = (tab: OpenTab): void => {
    tab.isNewsUnderWay = false;
    if (!openTabs.has(tab)) return;
    for (const listener of tab.listeners) listener();
  };

  const tellTheOthers = (author: OpenTab): void => {
    for (const tab of openTabs) {
      if (tab === author || tab.isNewsUnderWay) continue;
      tab.isNewsUnderWay = true;
      timers.setTimeout(() => deliverTo(tab), 0);
    }
  };

  return {
    open: () => {
      const tab: OpenTab = { listeners: new Set(), isNewsUnderWay: false };
      openTabs.add(tab);
      return {
        announcing: (db) => announcingClient(db, () => tellTheOthers(tab)),
        onSavedByAnotherTab: (listener) => {
          tab.listeners.add(listener);
          return () => {
            tab.listeners.delete(listener);
          };
        },
        close: () => {
          openTabs.delete(tab);
        },
      };
    },
  };
}
