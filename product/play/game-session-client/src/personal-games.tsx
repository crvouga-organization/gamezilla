import { useTimers } from '@platform/clock-client/solid';
import { createQuery } from '@platform/sync-engine-client/create-query';
import {
  useSyncEngine,
  useSyncEngineInstance,
} from '@platform/sync-engine-client/sync-engine-context';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  FINISHED_SESSIONS_START,
  finishedSessionsQuery,
} from '@product/game-session-app-module-shared/finished-sessions-query';
import { useQuickPlayGames } from '@product/quick-play-client/quick-play-games';
import { useSpaceNames } from '@product/spaces-client/use-space-people';
import { createContext, createMemo, Show, useContext } from 'solid-js';
import { PersonalGamesView } from './personal-games-view';
import type { PersonalGame } from './personal-history';
import { PersonalPosition } from './personal-position';
import {
  type HistoryCatalog,
  personalRecords,
  personalRecordsIndex,
} from './personal-records';

export const ImportedHistory = createContext<
  (owner: string) =>
    | {
        readonly rows: readonly (PersonalGame & {
          readonly imported: true;
        })[];
        readonly names: ReadonlyMap<string, string>;
      }
    | undefined
>(() => undefined);

type Source = {
  readonly catalog: Omit<HistoryCatalog, 'title'>;
  readonly friends: ReadonlySet<string>;
  readonly onBack: () => void;
};

const retained = new WeakMap<
  object,
  { scope: string; read: ReturnType<typeof personalRecordsIndex> }
>();

const HISTORY_WAIT_MS = 15_000;

function useArchiveGames() {
  const sync = useSyncEngine();
  const timers = useTimers();
  const catalog = useQuickPlayGames();
  const titles = createMemo(() =>
    catalog().flatMap((game) => [game, ...(game.variants ?? [])])
  );
  const games = createMemo(() =>
    titles()
      .filter((game) => game.kinds.includes('person'))
      .map((game) => ({ value: game.id, label: game.name }))
  );
  const load = (gameId: string) => {
    const request = sync.subscribeQueries([
      {
        name: finishedSessionsQuery.name,
        params: { gameId, ...FINISHED_SESSIONS_START },
      },
    ]);
    const timeout = timers.setTimeout(request.unsubscribe, HISTORY_WAIT_MS);
    return {
      ready: request.ready,
      unsubscribe() {
        timers.clearTimeout(timeout);
        request.unsubscribe();
      },
    };
  };
  const fromSpaces = () => {
    if (!games().length) return undefined;
    if (!sync.status().online) return 'offline' as const;
    return { games: games(), load };
  };
  return { titles, fromSpaces };
}

function OwnedGames(props: Source & { owner: string }) {
  const engine = useSyncEngineInstance();
  const source = useContext(ImportedHistory);
  const imported = createMemo(() => source(props.owner));
  const { titles, fromSpaces } = useArchiveGames();
  const query = createQuery(() => personalRecords(props.owner));
  const index = createMemo(() => {
    const names = new Map(titles().map((game) => [game.id, game.name]));
    const scope = JSON.stringify([props.owner, ...names]);
    const cached = retained.get(engine);
    if (cached?.scope === scope) return cached.read;
    const read = personalRecordsIndex(props.owner, {
      ...props.catalog,
      title: (id) => names.get(id) ?? id.replaceAll('-', ' '),
    });
    retained.set(engine, { scope, read });
    return read;
  });
  const view = createMemo(() =>
    query.isLoading() ? undefined : index()(query.rows(), imported()?.rows)
  );
  const local = useSpaceNames(() =>
    Array.from(view()?.groups.people.keys() ?? []).filter(
      (id) => !imported()?.names.has(id)
    )
  );
  const names = createMemo(() => {
    const extra = imported()?.names;
    return extra ? new Map([...extra, ...local()]) : local();
  });
  return (
    <PersonalGamesView
      history={view()}
      fromSpaces={fromSpaces()}
      friends={props.friends}
      names={names()}
      position={(game) =>
        game.imported ? null : (
          <PersonalPosition owner={props.owner} id={game.id} />
        )
      }
      onBack={props.onBack}
    />
  );
}

export function PersonalGames(props: Source) {
  const owner = useMyId();
  return (
    <Show when={owner()} keyed>
      {(id) => (
        <OwnedGames
          catalog={props.catalog}
          friends={props.friends}
          onBack={props.onBack}
          owner={id}
        />
      )}
    </Show>
  );
}
