import { createSteadyEffect } from '@platform/clock-client/steady';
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
import { type Accessor, createMemo, createSignal, untrack } from 'solid-js';
import { usePuzzleInteractions } from './puzzle-feed-play-queries';
import { type LinkHold, waitForLinkedPuzzle } from './puzzle-link-answer';

export type PuzzleLinkOpening =
  | { readonly kind: 'opening' }
  | { readonly kind: 'offline' }
  | { readonly kind: 'failed' }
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

type LinkRefusal = (
  id: string,
  hold: LinkHold,
  showConnection: (online: boolean) => void
) => Promise<PuzzleLinkOpening | null>;

function usePuzzleLinkRefusal(): LinkRefusal {
  const engine = useSyncEngineInstance();
  const checkConnection = useCheckConnection();
  return async (id, hold, showConnection) => {
    if (!(await checkConnection())) return { kind: 'offline' };
    if (!(await waitForLinkedPuzzle({ engine, id, hold, showConnection })))
      return {
        kind: engine.status.getSnapshot().online ? 'failed' : 'offline',
      };
    const [row] = await engine.db.query(sql<PuzzleRow>`
      SELECT id, deleted_at FROM chess_puzzles WHERE id = ${id}
    `);
    return row === undefined || row.deleted_at !== null
      ? { kind: 'unavailable' }
      : null;
  };
}

type LinkOpenPorts = {
  readonly gameId: string;
  readonly dailyNumber: number | undefined;
  readonly router: ReturnType<typeof useRouter>;
  readonly hosted: ReturnType<typeof useHostedSpaceId>;
  readonly attempts: ReturnType<typeof usePuzzleInteractions>;
  readonly refusal: LinkRefusal;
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
  const refused = await ports.refusal(id, hold, (online) => {
    if (live()) setOpening({ kind: online ? 'opening' : 'offline' });
  });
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
  createSteadyEffect(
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
          (handle) => {
            if (live) held.push(handle);
            else handle.unsubscribe();
          }
        )
      ).catch(() => {
        if (live) setOpening({ kind: 'failed' });
      });
      return () => {
        live = false;
        for (const handle of held) handle.unsubscribe();
      };
    }
  );
  return { opening, retry: () => setTries((count) => count + 1) };
}
