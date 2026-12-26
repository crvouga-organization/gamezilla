import type { ActorRef } from '@platform/actor-shared/actor';
import type {
  GameHistoryRow,
  GameHistoryScreenViewProps,
} from './game-history-screen-view';
import { byType, type GameType } from './history-filter';

export type NameChange = readonly [string, string | null];
export type IndexedGame = { token: number; row: GameHistoryRow };
export type Lookup = {
  kind: 'find';
  term: string;
  type: GameType;
  bot: string;
  local: string;
};
type Request =
  | { kind: 'add'; games: IndexedGame[] }
  | { kind: 'order'; tokens: Uint32Array }
  | { kind: 'names'; changes: NameChange[] }
  | Lookup;
export type Hits = {
  pairs: Uint32Array;
  totals: GameHistoryScreenViewProps['statistics'];
};
export type ArchiveActor = ActorRef<Request, Hits | null>;
export const ARCHIVE_PAGE = 256;

function playerFlags(value: object) {
  return (
    'bot' in value &&
    typeof value.bot === 'boolean' &&
    'local' in value &&
    typeof value.local === 'boolean'
  );
}
function player(value: unknown) {
  if (!value || typeof value !== 'object') return false;
  return (
    'plainName' in value &&
    typeof value.plainName === 'string' &&
    'person' in value &&
    typeof value.person === 'string' &&
    playerFlags(value) &&
    (!('rating' in value) ||
      value.rating == null ||
      typeof value.rating === 'string')
  );
}

function record(value: unknown) {
  if (!value || typeof value !== 'object') return false;
  if (!('label' in value) || typeof value.label !== 'string') return false;
  if (
    !('players' in value) ||
    !Array.isArray(value.players) ||
    !value.players.every(player)
  )
    return false;
  return (
    !('notation' in value) ||
    (Array.isArray(value.notation) &&
      value.notation.every((move: unknown) => typeof move === 'string'))
  );
}

function game(value: unknown) {
  return (
    !!value &&
    typeof value === 'object' &&
    'token' in value &&
    Number.isSafeInteger(value.token) &&
    'row' in value &&
    record(value.row)
  );
}

function change(value: unknown) {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'string' &&
    (value[1] === null || typeof value[1] === 'string')
  );
}

function lookup(value: object) {
  return (
    'term' in value &&
    typeof value.term === 'string' &&
    'type' in value &&
    typeof value.type === 'string' &&
    (value.type === 'all' || Object.hasOwn(byType, value.type)) &&
    'bot' in value &&
    typeof value.bot === 'string' &&
    'local' in value &&
    typeof value.local === 'string'
  );
}

function page(values: unknown, check: (value: unknown) => boolean) {
  return (
    Array.isArray(values) &&
    values.length <= ARCHIVE_PAGE &&
    values.every(check)
  );
}

function hasKind(value: unknown): value is { kind: unknown } {
  return !!value && typeof value === 'object' && 'kind' in value;
}
function request(value: unknown): value is Request {
  if (!hasKind(value)) return false;
  switch (value.kind) {
    case 'add':
      return 'games' in value && page(value.games, game);
    case 'order':
      return 'tokens' in value && value.tokens instanceof Uint32Array;
    case 'names':
      return 'changes' in value && page(value.changes, change);
    case 'find':
      return lookup(value);
    default:
      return false;
  }
}

function totals(value: unknown) {
  return (
    !!value &&
    typeof value === 'object' &&
    'wins' in value &&
    Number.isSafeInteger(value.wins) &&
    'draws' in value &&
    Number.isSafeInteger(value.draws) &&
    'losses' in value &&
    Number.isSafeInteger(value.losses)
  );
}

export const archiveContract = {
  name: 'archive-search',
  input: request,
  output: (value: unknown): value is Hits | null =>
    value === null ||
    (!!value &&
      typeof value === 'object' &&
      'pairs' in value &&
      value.pairs instanceof Uint32Array &&
      value.pairs.length % 2 === 0 &&
      'totals' in value &&
      totals(value.totals)),
};
