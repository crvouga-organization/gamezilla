import { asKeyword } from '@platform/keyword-shared/keyword';
import {
  deviceTransaction,
  deviceTurn,
} from '@platform/kv-client/device-transaction';
import type { Kv, KvRecord } from '@platform/kv-shared/interface';

export const SOLO_SPACES_KEY = asKeyword('spaces.local-solo/v1');

export type LocalSoloSpaceEntry = {
  readonly accountId: string;
  readonly title: string | null;
  readonly stopped?: true | undefined;
  readonly sharing?: true | undefined;
};

export type SoloEntries = ReadonlyMap<string, LocalSoloSpaceEntry>;

const SOLO_SPACES_ATTR = asKeyword('spaces.local-solo/entries');

function readOwnField(value: object, key: string): unknown {
  return Object.getOwnPropertyDescriptor(value, key)?.value;
}

function isPlainRecord(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function markedAs(
  value: unknown,
  mark: 'stopped' | 'sharing'
): { readonly stopped?: true; readonly sharing?: true } {
  return value === true ? { [mark]: true } : {};
}

function parseEntry(value: unknown): LocalSoloSpaceEntry | null {
  if (!isPlainRecord(value)) return null;
  const accountId = readOwnField(value, 'accountId');
  const title = readOwnField(value, 'title');
  const validTitle = title === null || typeof title === 'string';
  if (typeof accountId !== 'string' || accountId.length === 0) return null;
  if (!validTitle) return null;
  return {
    accountId,
    title,
    ...markedAs(readOwnField(value, 'stopped'), 'stopped'),
    ...markedAs(readOwnField(value, 'sharing'), 'sharing'),
  };
}

function parseLocalSoloEntries(
  raw: KvRecord | null
): ReadonlyMap<string, LocalSoloSpaceEntry> {
  if (raw === null) return new Map();
  const payload = raw[SOLO_SPACES_ATTR];
  if (
    typeof payload !== 'object' ||
    payload === null ||
    Array.isArray(payload)
  ) {
    return new Map();
  }
  const parsed = new Map<string, LocalSoloSpaceEntry>();
  for (const [spaceId, rawEntry] of Object.entries(payload)) {
    const entry = spaceId.length > 0 ? parseEntry(rawEntry) : null;
    if (entry !== null) parsed.set(spaceId, entry);
  }
  return parsed;
}

/** `true` is shorter than `false`, so a full device can still set a mark. */
function withRoomForMarks({ stopped, sharing, ...entry }: LocalSoloSpaceEntry) {
  return { ...entry, stopped: stopped === true, sharing: sharing === true };
}

type Change = (
  known: LocalSoloSpaceEntry | undefined
) => LocalSoloSpaceEntry | null;

export type SoloSpaceList = {
  readonly read: () => Promise<void>;
  readonly save: (spaceId: string, change: Change) => Promise<void>;
  /** Does the work unless the space is on the server, or may be. */
  readonly whileKept: (
    spaceId: string,
    work: () => Promise<void>
  ) => Promise<boolean>;
  readonly share: (
    spaceId: string,
    upload: (title: string | null) => Promise<void>
  ) => Promise<void>;
  readonly close: () => void;
};

export const marked =
  (mark: Partial<LocalSoloSpaceEntry>): Change =>
  (known) =>
    known === undefined ? null : { ...known, ...mark };

const forgotten: Change = () => null;

/** Changes a space here, or on the server if it is there or on its way. */
export async function changeWhereItLives(
  spaceId: string,
  change: {
    readonly whileKept: SoloSpaceList['whileKept'] | undefined;
    readonly here: () => Promise<void>;
    readonly finishSharing: () => Promise<void>;
    readonly onServer: () => Promise<void>;
  }
): Promise<void> {
  const isDoneHere = async (): Promise<boolean> =>
    (await change.whileKept?.(spaceId, change.here)) === true;
  if (await isDoneHere()) return;
  await change.finishSharing();
  if (await isDoneHere()) return;
  await change.onServer();
}

function replaced(
  entries: SoloEntries,
  spaceId: string,
  change: Change
): SoloEntries {
  const next = new Map(entries);
  const entry = change(entries.get(spaceId));
  if (entry === null) next.delete(spaceId);
  else next.set(spaceId, entry);
  return next;
}

/**
 * The spaces that only this device keeps, shared by all of its tabs. Every
 * change starts from what is stored, never from what this tab remembers.
 */
export function openSoloSpaceList(args: {
  readonly kv: Kv | null;
  readonly isMine: (entry: LocalSoloSpaceEntry) => boolean;
  readonly hear: (entries: SoloEntries) => void;
}): SoloSpaceList {
  const { kv, isMine } = args;
  let known: SoloEntries = new Map();
  const learn = (entries: SoloEntries): void => {
    known = entries;
    args.hear(entries);
  };
  const read = async (): Promise<void> => {
    if (kv === null) return;
    learn(parseLocalSoloEntries(await kv.get(SOLO_SPACES_KEY)));
  };
  const save = async (spaceId: string, change: Change): Promise<void> => {
    if (kv === null) {
      learn(replaced(known, spaceId, change));
      return;
    }
    await deviceTransaction(kv, SOLO_SPACES_KEY, async (tx) => {
      const stored = parseLocalSoloEntries(await tx.get(SOLO_SPACES_KEY));
      const next = replaced(stored, spaceId, change);
      await tx.put(SOLO_SPACES_KEY, {
        [SOLO_SPACES_ATTR]: Object.fromEntries(
          [...next].map(([id, entry]) => [id, withRoomForMarks(entry)])
        ),
      });
      learn(next);
    });
  };
  const inTurn = <T>(
    spaceId: string,
    work: (entry: LocalSoloSpaceEntry | undefined) => Promise<T>
  ): Promise<T> =>
    deviceTurn(`solo-space:${spaceId}`, async () => {
      await read().catch(() => undefined);
      const entry = known.get(spaceId);
      return work(entry !== undefined && isMine(entry) ? entry : undefined);
    });
  return {
    read,
    save,
    whileKept: (spaceId, work) =>
      inTurn(spaceId, async (entry) => {
        if (entry === undefined || entry.sharing === true) return false;
        await work();
        return true;
      }),
    share: (spaceId, upload) =>
      inTurn(spaceId, async (entry) => {
        if (entry === undefined || entry.stopped === true) return;
        await save(spaceId, marked({ sharing: true }));
        try {
          await upload(entry.title);
        } catch (refusal) {
          await save(spaceId, marked({ sharing: undefined })).catch(
            () => undefined
          );
          throw refusal;
        }
        await save(spaceId, forgotten).catch(() =>
          learn(replaced(known, spaceId, forgotten))
        );
      }),
    close:
      kv?.onChangeElsewhere?.(SOLO_SPACES_KEY, () => {
        void read().catch(() => undefined);
      }) ?? (() => undefined),
  };
}
