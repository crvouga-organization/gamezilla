import type { AbstractState } from './abstract-state';
import type { LedgerWrite } from './write-ledger';

export type NotesShown = ReadonlyMap<string, ReadonlyMap<string, string>>;

export type ShownBefore = Map<
  string,
  { readonly storage: object | undefined; readonly pieces: ReadonlySet<string> }
>;

export type Look = {
  readonly shown: NotesShown;
  readonly storageOf: (device: string) => object | undefined;
  readonly state: AbstractState;
  readonly writes: readonly LedgerWrite[];
  readonly excused?: (
    storage: object | undefined,
    mutationId: string
  ) => boolean;
};

function decidedForGood({ state, writes }: Look): readonly LedgerWrite[] {
  const waiting = [...state.pending.values()];
  return writes.filter(
    ({ mutationId }) =>
      (state.effects.get(mutationId) ?? 0) > 0 &&
      !waiting.some((queue) => queue.has(mutationId))
  );
}

export function textTakenBack(before: ShownBefore, look: Look): string | null {
  const onServer = decidedForGood(look);
  for (const [device, notes] of look.shown) {
    const storage = look.storageOf(device);
    const known = before.get(device);
    if (known === undefined || known.storage !== storage) continue;
    const gone = onServer.find(
      ({ mutationId, noteId, piece }) =>
        known.pieces.has(mutationId) &&
        look.excused?.(storage, mutationId) !== true &&
        notes.get(noteId)?.includes(piece) === false
    );
    if (gone !== undefined)
      return `${device} shows ${gone.noteId} as "${notes.get(gone.noteId) ?? ''}" and showed ${gone.piece} before`;
  }
  return null;
}

export function rememberShown(
  before: ShownBefore,
  { shown, storageOf, writes }: Look
): void {
  for (const [device, notes] of shown) {
    const visible = writes.filter(
      ({ noteId, piece }) => notes.get(noteId)?.includes(piece) === true
    );
    before.set(device, {
      storage: storageOf(device),
      pieces: new Set(visible.map(({ mutationId }) => mutationId)),
    });
  }
}
