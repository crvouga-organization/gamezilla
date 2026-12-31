import { type ActorDefinition, openActor } from '@platform/actor-shared/actor';
import {
  type ChessLine,
  readNotation,
  writePgn,
} from '@product/chess-rules-shared/notation';
import { parseUci } from '@product/chess-rules-shared/uci';
import { type Entry, isBook, LIMIT, MAX_PLIES } from './study-entries';
import {
  MAX_MOVES,
  PGN_LIMIT,
  type PgnGame,
  parseGames,
  pgnHeader,
} from './study-pgn';
import { visitStudy } from './study-pgn-export';
import { FEN_LIMIT } from './study-position';

export type PgnJob =
  | { kind: 'parse' | 'variant'; source: string }
  | { kind: 'export'; book: readonly Entry[]; names: 'include' | 'private' }
  | { kind: 'writeVariant'; line: ChessLine };

type Job = PgnJob | { kind: 'validateStandard'; source: string };
type Result = PgnGame[] | ChessLine | number | boolean | null;

function standardGame(source: string) {
  const line = readNotation(source, MAX_PLIES);
  return line && !line.variant && line.actions.length ? line : null;
}

function openPgnValidation() {
  const worker = openActor(studyPgn);
  return {
    validate: async (source: string, signal: AbortSignal) =>
      (await worker.ask({ kind: 'validateStandard', source }, { signal })) ===
      true,
    stop: worker.stop,
  };
}

function boundedText(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.length <= limit;
}

function variantLine(value: unknown): value is ChessLine {
  if (
    !value ||
    typeof value !== 'object' ||
    !('variant' in value) ||
    !('actions' in value) ||
    !('position' in value)
  )
    return false;
  const { position, actions, variant } = value;
  return (
    (variant === 'Chess960' ||
      variant === 'King of the Hill' ||
      variant === 'Three-check') &&
    boundedText(position, FEN_LIMIT) &&
    validMoves(actions)
  );
}

function validMoves(actions: unknown) {
  return (
    Array.isArray(actions) &&
    actions.length <= MAX_PLIES &&
    actions.every((move: unknown) => boundedText(move, 5) && !!parseUci(move))
  );
}

function validExport(value: object) {
  return (
    'book' in value &&
    isBook(value.book) &&
    'names' in value &&
    (value.names === 'include' || value.names === 'private')
  );
}

function readsPgn(kind: unknown) {
  return kind === 'parse' || kind === 'variant' || kind === 'validateStandard';
}

function validJob(value: unknown): value is Job {
  if (!value || typeof value !== 'object' || !('kind' in value)) return false;
  if (value.kind === 'export') return validExport(value);
  if (value.kind === 'writeVariant')
    return 'line' in value && variantLine(value.line);
  return (
    readsPgn(value.kind) &&
    'source' in value &&
    boundedText(value.source, PGN_LIMIT)
  );
}

function validGame(game: unknown): game is PgnGame {
  return (
    !!game &&
    typeof game === 'object' &&
    'event' in game &&
    (game.event === undefined || boundedText(game.event, PGN_LIMIT)) &&
    'opening' in game &&
    boundedText(game.opening, 100) &&
    'entries' in game &&
    validEntries(game.entries)
  );
}

function validEntries(entries: unknown) {
  return (
    isBook(entries) &&
    entries.length > 0 &&
    entries.every(
      (entry) => entry.result === 'branch' && entry.actions.length <= MAX_MOVES
    )
  );
}

function execute(job: Job, emit: (game: string) => void): Result {
  switch (job.kind) {
    case 'validateStandard':
      return standardGame(job.source) !== null;
    case 'parse':
      return parseGames(job.source);
    case 'variant': {
      const line = readNotation(job.source, MAX_MOVES);
      return line?.variant ? line : null;
    }
    case 'writeVariant':
      emit(writePgn(job.line));
      return 1;
    case 'export':
      return visitStudy(job.book, job.names, emit);
  }
}

function validGames(value: unknown): value is PgnGame[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= LIMIT &&
    value.every(validGame) &&
    value.flatMap((game) => game.entries).length <= LIMIT
  );
}

export const studyPgn: ActorDefinition<Job, Result, string> = {
  name: 'study-pgn',
  input: validJob,
  event: (value): value is string =>
    typeof value === 'string' && !!value && value.length <= PGN_LIMIT,
  output: (value): value is Result =>
    value === null ||
    typeof value === 'boolean' ||
    (typeof value === 'number' &&
      Number.isInteger(value) &&
      value > 0 &&
      value <= LIMIT) ||
    validGames(value) ||
    variantLine(value),
  create:
    () =>
    (job, { emit }) =>
      execute(job, emit),
};

export function createPgnRunner() {
  let cancel = () => {};
  function run(
    job: PgnJob,
    done: (result: PgnGame[] | ChessLine | string | null) => void
  ) {
    cancel();
    const actor = openActor(studyPgn);
    let active = true;
    cancel = () => {
      active = false;
      actor.stop();
    };
    const games: string[] = [];
    let length = 0;
    function collect(game: string) {
      length += game.length + (games.length ? 2 : 0);
      if (length > PGN_LIMIT || games.length >= LIMIT)
        throw new Error('Oversized study');
      games.push(game);
    }
    function finish(result: Result) {
      if (!active) return;
      cancel();
      if (job.kind === 'parse')
        return done(Array.isArray(result) ? result : null);
      if (job.kind === 'variant')
        return done(variantLine(result) ? result : null);
      done(result === games.length ? games.join('\n\n') : null);
    }
    if (actor.remote) {
      void actor
        .ask(job, { onEvent: collect })
        .then(finish, () => finish(null));
      return;
    }
    let result: Result;
    try {
      result = validJob(job) ? execute(job, collect) : null;
    } catch {
      result = null;
    }
    finish(result);
  }
  return { run, cancel: () => cancel() };
}

export const studyPgnReader = { pgnHeader, standardGame, openPgnValidation };
