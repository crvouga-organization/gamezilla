import {
  type frameWork,
  runFrameSlices,
} from '@platform/clock-shared/frame-work';
import {
  ARCHIVE_PAGE,
  type ArchiveActor,
  type Hits,
  type IndexedGame,
  type Lookup,
  type NameChange,
} from './archive-search';
import type { GameHistoryRow } from './game-history-screen-view';

type Rows = readonly GameHistoryRow[];
type Names = readonly ReadonlyMap<string, string>[];
export type ArchiveRequest = {
  rows: Rows;
  names: Names;
  moves: boolean;
  lookup: Lookup;
};
type Work = ReturnType<typeof frameWork> | undefined;
type Runner = { work: Work; signal: AbortSignal };

const WINDOW_SIZE = 8;

type Step = (yieldNow: () => boolean) => boolean;
function run({ work, signal }: Runner, step: Step) {
  if (work) return runFrameSlices(work, signal, step);
  for (let i = 0; i < WINDOW_SIZE; i++) {
    signal.throwIfAborted();
    if (step(() => false)) return Promise.resolve();
  }
  throw new Error('Incomplete archive batch');
}

type Page = { fill: Step; send: () => Promise<unknown> | undefined };

async function deliver(
  runner: Runner,
  limit: number,
  more: () => boolean,
  create: () => Page
) {
  const batches = Math.ceil(limit / WINDOW_SIZE);
  for (let i = 0; i < batches && more(); i++) {
    const replies: Promise<unknown>[] = [];
    let failed: Error | undefined;
    let page = create();
    let filled = false;
    function next(yieldNow: () => boolean) {
      if (failed) throw failed;
      if (!filled) {
        filled = page.fill(yieldNow);
        if (!filled || yieldNow()) return false;
      }
      const reply = page.send();
      if (reply !== undefined)
        replies.push(
          reply.catch((error: unknown) => {
            failed =
              error instanceof Error
                ? error
                : new Error('Archive update failed');
          })
        );
      if (!more() || replies.length >= WINDOW_SIZE) return true;
      page = create();
      filled = false;
      return false;
    }
    await run(runner, next);
    await Promise.all(replies);
    if (failed) throw failed;
  }
}

function project(row: GameHistoryRow, moves: boolean): GameHistoryRow {
  const {
    id,
    players,
    label,
    endedAt,
    outcome,
    clock,
    variant,
    ratingChange,
    rewound,
  } = row;
  const notation = moves ? row.notation : undefined;
  return {
    id,
    players,
    label,
    endedAt,
    outcome,
    clock,
    variant,
    ratingChange,
    rewound,
    matched: row.matched === true,
    numbered: row.numbered === true,
    ...(notation ? { notation } : {}),
  };
}

function gamePages(
  rows: Rows,
  previous: ReadonlyMap<GameHistoryRow, number>,
  moves: boolean
) {
  const next = new Map<GameHistoryRow, number>();
  const tokens = new Uint32Array(rows.length);
  let offset = 0;
  function page(
    games: IndexedGame[],
    allocate: () => number,
    yieldNow: () => boolean
  ) {
    let labels = 0;
    for (let i = offset; i < rows.length; i++) {
      const row = rows[offset];
      if (!row) throw new Error('Missing archive row');
      let token = previous.get(row) ?? next.get(row);
      if (!token) {
        token = allocate();
        const record = project(row, moves);
        games.push({ token, row: record });
        labels += record.notation?.length ?? 0;
      }
      tokens[offset++] = token;
      next.set(row, token);
      if (games.length >= ARCHIVE_PAGE || labels >= 4096) return true;
      if (offset % 16 === 0 && yieldNow()) break;
    }
    return offset === rows.length;
  }
  return { page, next, tokens, more: () => offset < rows.length };
}

function recordMirror(actor: ArchiveActor, runner: Runner) {
  let known = new Map<GameHistoryRow, number>();
  let serial = 0;
  let previous: Rows | undefined;
  let indexed = false;
  return async (rows: Rows, moves: boolean) => {
    if (rows === previous && (!moves || indexed)) return;
    const extend = moves && !indexed;
    const pages = gamePages(rows, extend ? new Map() : known, indexed || moves);
    await deliver(runner, rows.length, pages.more, () => {
      const games: IndexedGame[] = [];
      return {
        fill: (yieldNow) => pages.page(games, () => ++serial, yieldNow),
        send: () =>
          games.length ? actor.ask({ kind: 'add', games }) : undefined,
      };
    });
    await actor.ask({ kind: 'order', tokens: pages.tokens });
    known = pages.next;
    previous = rows;
    indexed ||= moves;
  };
}

function* profileChanges(before: Names, after: Names) {
  for (const [index, group] of before.entries()) {
    const next = after[index];
    if (next === group) continue;
    for (const id of group.keys())
      yield next?.has(id) ? undefined : ([id, null] as const);
  }
  for (const [index, group] of after.entries()) {
    const previous = before[index];
    if (previous === group) continue;
    for (const entry of group)
      yield previous?.get(entry[0]) === entry[1] ? undefined : entry;
  }
}

function namePages(actor: ArchiveActor, before: Names, after: Names) {
  const entries = profileChanges(before, after);
  const size = (groups: Names) =>
    groups.reduce((sum, page) => sum + page.size, 0);
  const total = size(before) + size(after) + 1;
  let done = false;
  function create(): Page {
    const changes: NameChange[] = [];
    function fill(yieldNow: () => boolean) {
      for (let i = 0; i < total; i++) {
        const entry = entries.next();
        if (entry.done) {
          done = true;
          return true;
        }
        if (entry.value) changes.push(entry.value);
        if (changes.length === ARCHIVE_PAGE) return true;
        if (i % 32 === 31 && yieldNow()) return false;
      }
      return true;
    }
    return {
      fill,
      send: () =>
        changes.length ? actor.ask({ kind: 'names', changes }) : undefined,
    };
  }
  return { total, more: () => !done, create };
}

function nameMirror(actor: ArchiveActor, runner: Runner) {
  let previous: Names = [];
  return async (names: Names) => {
    if (names === previous) return;
    const pages = namePages(actor, previous, names);
    await deliver(runner, pages.total, pages.more, pages.create);
    previous = names;
  };
}

function matchRows() {
  const cache = new WeakMap<GameHistoryRow, GameHistoryRow>();
  return (row: GameHistoryRow, ply: number) => {
    if (!ply) return row;
    const existing = cache.get(row);
    if (existing?.matchingPly === ply) return existing;
    const match = { ...row, matchingPly: ply };
    cache.set(row, match);
    return match;
  };
}

async function samePairs(
  previous: Uint32Array,
  next: Uint32Array,
  runner: Runner
) {
  let compared = 0;
  await run(runner, (yieldNow) => {
    for (let i = compared; i < next.length; i++) {
      if (previous[i] !== next[i]) return true;
      compared++;
      if (compared % 256 === 0 && yieldNow()) break;
    }
    return compared === next.length;
  });
  return compared === next.length;
}

function restoreResults() {
  const match = matchRows();
  let last:
    | { rows: Rows; pairs: Uint32Array; matches: GameHistoryRow[] }
    | undefined;
  return async (rows: Rows, hits: Hits, runner: Runner) => {
    const { pairs, totals } = hits;
    const cached =
      last?.rows === rows && last.pairs.length === pairs.length
        ? last
        : undefined;
    if (last?.rows !== rows) last = undefined;
    if (!pairs.length) return { matches: [], totals };
    if (cached && (await samePairs(cached.pairs, pairs, runner)))
      return { matches: cached.matches, totals };
    let index = 0;
    const matches: GameHistoryRow[] = [];
    await run(runner, (yieldNow) => {
      for (let n = index; n < pairs.length; n += 2) {
        const row = rows[pairs[index] ?? -1];
        const ply = pairs[index + 1];
        if (!row || ply === undefined)
          throw new Error('Invalid history result');
        matches.push(match(row, ply));
        index += 2;
        if (index % 32 === 0 && yieldNow()) break;
      }
      return index === pairs.length;
    });
    last = { rows, pairs, matches };
    return { matches, totals };
  };
}

export function archiveMirror(actor: ArchiveActor, work: Work) {
  const lifetime = new AbortController();
  const runner = { work, signal: lifetime.signal };
  const records = recordMirror(actor, runner);
  const profiles = nameMirror(actor, runner);
  const restore = restoreResults();
  let pending = Promise.resolve();
  async function search(request: ArchiveRequest, signal: AbortSignal) {
    pending = pending.then(async () => {
      if (signal.aborted) return;
      await records(request.rows, request.moves);
      if (!signal.aborted) await profiles(request.names);
    });
    await pending;
    signal.throwIfAborted();
    const hits = await actor.ask(request.lookup, { signal });
    if (!hits) throw new Error('Missing history search results');
    return restore(request.rows, hits, { work, signal });
  }
  return {
    search,
    stop() {
      lifetime.abort();
      actor.stop();
    },
  };
}
