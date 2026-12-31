import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { useOptionalFramePort, useTimers } from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadyMemo,
} from '@platform/clock-client/steady';
import type { Timers } from '@platform/clock-shared/types';
import { createSignal, untrack } from 'solid-js';
import type { GameHistoryRow } from './game-history-screen-view';
import {
  type Choice,
  type ContinuationPage,
  type ContinuationQuery,
  type ContinuationRequest,
  matchReplies,
  type PlayedLine,
  readPositionKey,
} from './history-continuations';
import { openContinuationActor } from './replay-actor';

export const LOCAL_BATCH = 128;
export type Visits = Map<GameHistoryRow, number[]>;

type Boards = {
  readonly gameId: string;
  readonly at: (ply: number) => string | undefined;
};

export type PositionIndex = ((ply: number) => string | undefined) & {
  readonly boards?: Boards;
};

export function historyPositionIndex(
  key: ((position: string) => string | undefined) | undefined,
  moves: readonly { before?: string; after: string }[],
  gameId?: string
): PositionIndex | undefined {
  if (!key) return undefined;
  const keys = new Map<number, string | undefined>();
  const at = (ply: number) =>
    ply === 0 ? moves[0]?.before : moves[ply - 1]?.after;
  const lookup = (ply: number) => {
    if (!keys.has(ply)) keys.set(ply, readPositionKey(key, at(ply)));
    return keys.get(ply);
  };
  return gameId ? Object.assign(lookup, { boards: { gameId, at } }) : lookup;
}

type Candidate = GameHistoryRow & PlayedLine;
type Scan = { query: ContinuationQuery; rows: readonly Candidate[] };
type Cache = WeakMap<
  PositionIndex,
  {
    key: string;
    start: number | null;
    length: number;
    visits: readonly number[];
  }
>;
type Results = { groups: Map<string, Choice>; games: GameHistoryRow[] };
type Delivery = {
  timers: Timers;
  now: (() => number) | undefined;
  done: (result: Results) => void;
};

function cached(cache: Cache, row: Candidate, query: ContinuationQuery) {
  if (query.key === null) return [0];
  const hit = row.positionKey && cache.get(row.positionKey);
  if (hit?.key !== query.key || hit.length !== row.notation.length) return;
  if (hit.start === query.start) return hit.visits;
  if (hit.start === null && query.start !== null)
    return hit.visits.includes(query.start) ? [query.start] : [];
  return undefined;
}

function remember(
  cache: Cache,
  row: Candidate,
  query: ContinuationQuery,
  visits: readonly number[]
) {
  const { key, start } = query;
  if (!row.positionKey || key === null) return;
  const hit = cache.get(row.positionKey);
  if (
    hit?.key === key &&
    hit.start === null &&
    hit.length === row.notation.length
  )
    return;
  cache.set(row.positionKey, {
    key,
    start,
    length: row.notation.length,
    visits,
  });
}

function searchState({ rows, query }: Scan, cache: Cache) {
  const result: Results = { groups: new Map(), games: [] };
  let offset = 0;
  function record(
    row: Candidate,
    visits: readonly number[],
    first: number | null
  ) {
    remember(cache, row, query, visits);
    if (first !== null) result.games.push({ ...row, matchingPly: first });
    offset++;
  }
  function accept(page: ContinuationPage, count: number) {
    if (page.matches.length !== count)
      throw new Error('Incomplete continuation page');
    for (const [i, match] of page.matches.entries()) {
      const game = rows[offset + i];
      if (
        !game ||
        (match.first !== null && match.first > game.notation.length) ||
        match.visits.some((ply) => ply > game.notation.length)
      )
        throw new Error('Invalid continuation ply');
    }
    for (const match of page.matches) {
      record(present(rows[offset], 'history row'), match.visits, match.first);
    }
    for (const choice of page.choices) {
      const current = result.groups.get(choice.label);
      if (!current) result.groups.set(choice.label, choice);
      else {
        current.count += choice.count;
        current.won += choice.won;
        current.lost += choice.lost;
        current.draw += choice.draw;
      }
    }
  }
  return { rows, query, cache, result, offset: () => offset, record, accept };
}

type Search = ReturnType<typeof searchState>;

function localSearch(search: Search, delivery: Delivery) {
  const { cache, rows, query, result } = search;
  const { now, timers } = delivery;
  let ply = query.start ?? 0;
  let visits: number[] = [];
  function inspect(row: Candidate) {
    const known =
      ply === (query.start ?? 0) ? cached(cache, row, query) : undefined;
    if (!known) {
      if (row.positionKey?.(ply) === query.key) visits.push(ply);
      if (query.start === null && ply < row.notation.length) {
        ply++;
        return;
      }
    }
    const hits = known ?? visits;
    const first = matchReplies(result.groups, row, hits, query.suffix);
    search.record(row, hits, first);
    visits = [];
    ply = query.start ?? 0;
  }
  function resume() {
    const start = now?.();
    for (let i = 0; i < LOCAL_BATCH; i++) {
      const row = rows[search.offset()];
      if (!row) break;
      inspect(row);
      if (now && start !== undefined && now() - start >= 2) break;
    }
    if (search.offset() < rows.length) return false;
    delivery.done(result);
    return true;
  }
  if (resume()) return;
  const timer = timers.setInterval(() => {
    if (resume()) timers.clearInterval(timer);
  }, 1);
  return () => timers.clearInterval(timer);
}

function requestLine(
  search: Search,
  row: Candidate
): ContinuationRequest['games'][number] {
  const { query, cache } = search;
  const { outcome } = row;
  const visits = cached(cache, row, query);
  if (visits?.length === 0) return { outcome, notation: [], visits };
  const notation =
    query.start === null
      ? row.notation
      : row.notation.slice(0, query.start + query.suffix.length + 1);
  if (visits) return { outcome, notation, visits };
  const boards = present(row.positionKey?.boards, 'registered history boards');
  const position = (ply: number) => boards.at(ply) ?? '';
  const size = notation.length + 1;
  assert.nonNegativeInteger(
    size,
    'A history line includes its initial position'
  );
  const positions =
    query.start === null
      ? Array.from({ length: size }, (_, i) => position(i))
      : [position(query.start)];
  return { outcome, notation, gameId: boards.gameId, positions };
}

function* requests(search: Search): Generator<ContinuationRequest> {
  let games: ContinuationRequest['games'][number][] = [];
  let plies = 0;
  for (const row of search.rows) {
    const game = requestLine(search, row);
    games.push(game);
    plies += game.notation.length;
    if (games.length < 64 && plies < 512) continue;
    yield { kind: 'continuations', ...search.query, games };
    games = [];
    plies = 0;
  }
  if (games.length) yield { kind: 'continuations', ...search.query, games };
}

function load(search: Search, delivery: Delivery) {
  const { rows, query, cache } = search;
  const remote =
    query.key === null
      ? rows.length > LOCAL_BATCH
      : rows.some(
          (row) =>
            row.positionKey?.boards &&
            (rows.length > LOCAL_BATCH || !cached(cache, row, query))
        );
  const actor = remote ? openContinuationActor() : null;
  if (!actor) return localSearch(search, delivery);
  const controller = new AbortController();
  const { signal } = controller;
  let stopLocal: (() => void) | undefined;
  const run = async () => {
    for (const request of requests(search)) {
      const page = await actor.ask(request, { signal });
      signal.throwIfAborted();
      search.accept(page, request.games.length);
    }
  };
  void run().then(
    () => {
      actor.stop();
      if (!signal.aborted) delivery.done(search.result);
    },
    () => {
      actor.stop();
      if (!signal.aborted) stopLocal = localSearch(search, delivery);
    }
  );
  return () => {
    controller.abort();
    actor.stop();
    stopLocal?.();
  };
}

export function usePositionScan(request: () => Scan | undefined) {
  const timers = untrack(useTimers);
  const now = untrack(useOptionalFramePort)?.monotonicNow;
  const cache: Cache = new WeakMap();
  const active = createSteadyMemo(request);
  const [complete, setComplete] = createSignal<{
    scan: Scan;
    result: Results;
  }>();
  createSteadyEffect(active, (scan) => {
    if (!scan) {
      setComplete(undefined);
      return;
    }
    return load(searchState(scan, cache), {
      timers,
      now,
      done: (result) => setComplete({ scan, result }),
    });
  });
  return () => {
    const scan = active();
    if (!scan) return undefined;
    const page = complete();
    return page?.scan === scan ? page.result : null;
  };
}
