import type { Decision } from '@platform/policy-shared/decision';
import sql from '@platform/sql-shared/sql';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useMyId } from '@product/auth-client/use-current-user';
import { LINKED_DAILY_PARAM } from '@product/game-puzzle-daily-shared/daily-puzzle-link';
import { hasPendingPlay } from '@product/game-puzzle-shared/derive';
import { LINKED_PUZZLE_PARAM } from '@product/game-puzzle-shared/puzzle-link';
import { spaceGameHref } from '@product/spaces-client/space-routes';
import { useCheckConnection } from '@product/spaces-client/use-check-connection';
import { useHostedSpaceId } from '@product/spaces-client/use-hosted-space-id';
import { useStartSpace } from '@product/spaces-client/use-start-space';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  untrack,
} from 'solid-js';
import { usePuzzleInteractions } from './puzzle-feed-play-queries';

const PUZZLE_BY_ID_QUERY_NAME = 'chessPuzzleById';

export type PuzzleLinkOpening =
  | { readonly kind: 'opening' }
  | { readonly kind: 'offline' }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'upcoming' }
  | { readonly kind: 'spaceLimited'; readonly decision: Decision };

type PuzzleRow = { readonly id: string; readonly deleted_at: unknown };

function linkedSpaceHref(
  spaceId: string,
  { gameId, dailyNumber }: LinkOpenPorts,
  puzzleId: string
): string {
  return spaceGameHref(spaceId, gameId, {
    [LINKED_PUZZLE_PARAM]: puzzleId,
    ...(dailyNumber === undefined
      ? {}
      : { [LINKED_DAILY_PARAM]: String(dailyNumber) }),
  });
}

function usePuzzleLinkRefusal(): (
  id: string,
  hold: (handle: { unsubscribe: () => void }) => void
) => Promise<PuzzleLinkOpening | null> {
  const engine = useSyncEngineInstance();
  const checkConnection = useCheckConnection();
  return async (id, hold) => {
    if (!(await checkConnection())) return { kind: 'offline' };
    const handle = engine.subscribeQueries([
      { name: PUZZLE_BY_ID_QUERY_NAME, params: { id } },
    ]);
    hold(handle);
    const ready = await handle.ready;
    await engine.waitForFirstSync();
    if (!ready) return { kind: 'offline' };
    const [row] = await engine.db.query(sql<PuzzleRow>`
      SELECT id, deleted_at FROM chess_puzzles WHERE id = ${id}
    `);
    return row === undefined || row.deleted_at !== null
      ? { kind: 'unavailable' }
      : null;
  };
}

type LinkHold = (handle: { unsubscribe: () => void }) => void;

type LinkOpenPorts = {
  readonly gameId: string;
  readonly dailyNumber: number | undefined;
  readonly router: ReturnType<typeof useRouter>;
  readonly hosted: ReturnType<typeof useHostedSpaceId>;
  readonly attempts: ReturnType<typeof usePuzzleInteractions>;
  readonly refusal: ReturnType<typeof usePuzzleLinkRefusal>;
  readonly ownSpace: () => Promise<string | PuzzleLinkOpening>;
  readonly setOpening: (opening: PuzzleLinkOpening) => void;
};

async function openPuzzleLink(
  ports: LinkOpenPorts,
  id: string,
  live: () => boolean,
  hold: LinkHold
): Promise<void> {
  const { router, hosted, attempts, setOpening } = ports;
  setOpening({ kind: 'opening' });
  const spaceOnBoard = untrack(hosted.id);
  if (spaceOnBoard !== null && hasPendingPlay(untrack(attempts.rows), id)) {
    router.replace(linkedSpaceHref(spaceOnBoard, ports, id));
    return;
  }
  const refused = await ports.refusal(id, hold);
  if (!live()) return;
  if (refused !== null) {
    setOpening(refused);
    return;
  }
  const space = await ports.ownSpace();
  if (!live()) return;
  if (typeof space === 'string')
    router.replace(linkedSpaceHref(space, ports, id));
  else setOpening(space);
}

export function useOwnSpace(
  hosted: ReturnType<typeof useHostedSpaceId>
): () => Promise<string | PuzzleLinkOpening> {
  const startSpace = useStartSpace();
  return async () => {
    const hostedId = hosted.id();
    if (hostedId !== null) return hostedId;
    const created = await startSpace();
    return created.kind === 'limited'
      ? { kind: 'spaceLimited', decision: created.decision }
      : created.spaceId;
  };
}

export function usePuzzleLinkOpening(
  puzzleId: Accessor<string>,
  gameId: string,
  dailyNumber?: number
): {
  readonly opening: Accessor<PuzzleLinkOpening>;
  readonly retry: () => void;
} {
  const myId = useMyId();
  const router = useRouter();
  const hosted = useHostedSpaceId(myId);
  const attempts = usePuzzleInteractions(puzzleId);
  const [opening, setOpening] = createSignal<PuzzleLinkOpening>({
    kind: 'opening',
  });
  const [tries, setTries] = createSignal(0);
  const ports: LinkOpenPorts = {
    gameId,
    dailyNumber,
    router,
    hosted,
    attempts,
    refusal: usePuzzleLinkRefusal(),
    ownSpace: useOwnSpace(hosted),
    setOpening,
  };

  const localReady = createMemo<boolean>(
    (was) => was === true || (hosted.ready() && attempts.ready())
  );
  createEffect(
    () => [puzzleId(), localReady(), tries()] as const,
    ([id, ready]) => {
      if (id.length === 0) {
        setOpening({ kind: 'unavailable' });
        return;
      }
      if (!ready) return;
      let live = true;
      const held: { unsubscribe: () => void }[] = [];
      void untrack(() =>
        openPuzzleLink(
          ports,
          id,
          () => live,
          (handle) => held.push(handle)
        )
      );
      return () => {
        live = false;
        for (const handle of held) handle.unsubscribe();
      };
    }
  );
  return { opening, retry: () => setTries((count) => count + 1) };
}
