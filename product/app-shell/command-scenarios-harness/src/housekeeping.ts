import type {
  Change,
  Contents,
  Row,
} from '@product/command-contents-harness/database';
import { APPLIED } from '@product/product-server-harness/product-server';
import type { Moment } from './moments';

const OWN_NOTES_OF_THE_SERVER =
  /^(sync_engine_(mutations_applied|write_rejections|observability_events|topic_seq)|client_config)$/;

type Then = Pick<Moment, 'untilMs' | 'after'> &
  Partial<Pick<Moment, 'before' | 'reactions'>>;
type Happened = Then & Pick<Moment, 'changes'>;

type Housekeeping = {
  readonly table: string;
  readonly reason: string;
  readonly isIt: (change: Change, then: Then) => boolean;
};

const isOver = (end: unknown, now: unknown): boolean =>
  typeof end === 'string' &&
  typeof now === 'string' &&
  Date.parse(end) <= Date.parse(now);

const DAY_MS = 24 * 60 * 60_000;

const isADayOld = (start: unknown, nowMs: number): boolean =>
  typeof start === 'string' && Date.parse(start) + DAY_MS <= nowMs;

function isStillIn(search: Row | null, stored: Contents): boolean {
  const { id, owner_id: owner } = search ?? {};
  const player = stored.get('matchmaking_owners')?.get(String(owner));
  return player?.['current_id'] === id;
}

function searchedAgain({ reactions = [] }: Then): ReadonlySet<string> {
  return new Set(
    reactions.flatMap(({ delivery, verdicts }) =>
      [...verdicts.values()].some(({ status }) => status === APPLIED)
        ? [delivery.device.member]
        : []
    )
  );
}

function isForgottenMatch({ before, after }: Change, then: Then): boolean {
  if (before === null || after !== null || isStillIn(before, then.after))
    return false;
  if (then.reactions === undefined) return true;
  const members = [
    ...(then.before?.get('matchmaking_matched')?.values() ?? []),
  ].filter((row) => row['match_id'] === before['match_id']);
  const senders = searchedAgain(then);
  return (
    members.some((row) => senders.has(String(row['owner_id']))) &&
    members.every((row) => !isStillIn(row, then.after))
  );
}

const IS_OVER = ['stopped_at', 'ended_at', 'deleted_at'] as const;

function isGivenUp(search: Row, { untilMs, after }: Then): boolean {
  const space = after.get('spaces')?.get(String(search['space_id']));
  const isOpen =
    space !== undefined && IS_OVER.every((column) => space[column] === null);
  return !isOpen || Number(search['lease_until_ms'] ?? 0) <= untilMs;
}

function searchIn(stored: Contents, id: unknown): Row | undefined {
  const searches = stored.get('chess_opponent_searches')?.values() ?? [];
  return [...searches].find((search) => search['search_id'] === id);
}

const PARTS_OF_AN_UPLOAD = [
  'sync_engine_blob_chunks',
  'sync_engine_blob_refs',
  'sync_engine_blobs',
] as const;

export const HOUSEKEEPING: readonly Housekeeping[] = [
  ...PARTS_OF_AN_UPLOAD.map((table) => ({
    table,
    reason: `Whoever asks for work that only the server does also removes uploads that are no longer needed after a day: ${table}`,
    isIt: ({ before, after }: Change, { untilMs }: { untilMs: number }) =>
      after === null && isADayOld(before?.['created_at'], untilMs),
  })),
  {
    table: 'sync_engine_operations',
    reason:
      'Whoever asks for work that only the server does also closes the work of anybody whose time is over.',
    isIt: ({ before, after }) =>
      after?.['error_code'] === 'OPERATION_EXPIRED' &&
      isOver(before?.['expires_at'], after['updated_at']),
  },
  {
    table: 'sync_engine_operations',
    reason:
      'Whoever asks for work that only the server does also removes every link whose time is over.',
    isIt: ({ before, after }) =>
      after?.['action'] === null &&
      before?.['status'] === after['status'] &&
      isOver(before?.['action_expires_at'], after['updated_at']),
  },
  {
    table: 'matchmaking_owners',
    reason:
      'A row without a search only makes two saves about the same player wait for each other.',
    isIt: ({ before, after }) =>
      before === null && after?.['current_id'] === null,
  },
  {
    table: 'matchmaking_matched',
    reason:
      'Whoever is the last to leave an earlier pairing for a new search also removes what is left of it for the others.',
    isIt: isForgottenMatch,
  },
  {
    table: 'chess_opponent_searches',
    reason:
      'Whoever looks for an opponent also ends every search that its device no longer keeps up.',
    isIt: ({ before, after }, then) =>
      before?.['standing'] === 'waiting' &&
      after?.['standing'] === 'ended' &&
      isGivenUp(before, then),
  },
  {
    table: 'matchmaking_waiting',
    reason:
      'Whoever looks for an opponent also gives up the place in the queue of such a search.',
    isIt: ({ before, after }, then) => {
      const search = searchIn(then.after, before?.['id']);
      return (
        search?.['standing'] === 'ended' &&
        before?.['deleted_at'] === null &&
        typeof after?.['deleted_at'] === 'string' &&
        isGivenUp(search, then)
      );
    },
  },
];

export const isOwnNote = (change: Change, then: Then): boolean =>
  OWN_NOTES_OF_THE_SERVER.test(change.table) ||
  HOUSEKEEPING.some(
    ({ table, isIt }) => table === change.table && isIt(change, then)
  );

export const effectsIn = (happened: Happened): readonly Change[] =>
  happened.changes.filter((change) => !isOwnNote(change, happened));
