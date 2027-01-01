import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';

const PUZZLE_BY_ID_QUERY_NAME = 'chessPuzzleById';

export type LinkHold = (handle: { readonly unsubscribe: () => void }) => void;

export async function waitForLinkedPuzzle(args: {
  readonly engine: Pick<
    SyncEngine,
    'subscribeQueries' | 'waitForFirstSync' | 'status'
  >;
  readonly id: string;
  readonly hold: LinkHold;
  readonly showConnection: (online: boolean) => void;
}): Promise<boolean> {
  const { engine, hold } = args;
  const puzzle = engine.subscribeQueries([
    { name: PUZZLE_BY_ID_QUERY_NAME, params: { id: args.id } },
  ]);
  hold(puzzle);
  const show = (): void =>
    args.showConnection(engine.status.getSnapshot().online);
  const unsubscribe = engine.status.subscribe(show);
  hold({ unsubscribe });
  show();
  try {
    if (!(await puzzle.ready)) return false;
    await engine.waitForFirstSync();
    return true;
  } finally {
    unsubscribe();
  }
}
