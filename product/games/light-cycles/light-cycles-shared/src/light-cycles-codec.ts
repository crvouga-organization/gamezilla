import { present } from '@platform/assert-shared/present';
import type { SimulationCodec } from '@platform/turn-game-shared/simulation';
import { driveSchema } from './light-cycles-arcade';
import {
  LIGHT_CYCLES_SEAT_ORDER,
  LIGHT_CYCLES_SEATS,
  type LightCyclesConfig,
  type LightCyclesSeat,
  type LightCyclesSpeed,
} from './light-cycles-config';
import type { ArenaPreset, Course } from './light-cycles-course';
import type { LightCyclesHeading } from './light-cycles-heading';
import { decodeTrailRuns, encodeTrailRuns } from './light-cycles-rle';
import type {
  LightCyclesCrash,
  LightCyclesCrashCause,
  LightCyclesPhase,
  LightCyclesResult,
  LightCyclesRider,
  LightCyclesState,
} from './light-cycles-state';
import { isValidLightCyclesState } from './light-cycles-validate';

const COURSES = new Map<string, Course>([
  ['L1', {}],
  ['L2C', { circuit: true }],
  ['L2G', { gates: true }],
  ['L2B', { circuit: true, gates: true }],
  ['L2O', { overtime: true }],
  ['L2CO', { circuit: true, overtime: true }],
  ['L2GO', { gates: true, overtime: true }],
  ['L2BO', { circuit: true, gates: true, overtime: true }],
]);

const ARENA_TOKENS: Readonly<Record<ArenaPreset, string>> = {
  labyrinth: 'l',
  portals: 'p',
  storm: 's',
  speedway: 'b',
  tour: 't',
};

const TOKEN_ARENAS = invert(ARENA_TOKENS);

const SPEED_TOKENS: Readonly<Record<LightCyclesSpeed, string>> = {
  chill: 'c',
  hyper: 'h',
};

const TOKEN_SPEEDS = invert(SPEED_TOKENS);

type CourseHeader = Course & { readonly storm?: number | undefined };

function hasExtendedCourse(state: CourseHeader): boolean {
  return Boolean(
    state.powers ||
      state.arena ||
      state.torus ||
      state.speed ||
      state.trailLimit !== undefined ||
      (state.storm ?? 0) > 0
  );
}

function encodeLegacyVersion(state: Course): string {
  if (!state.circuit && !state.gates && !state.overtime) return 'L1';
  for (const [key, course] of COURSES)
    if (
      course.circuit === state.circuit &&
      course.gates === state.gates &&
      course.overtime === state.overtime
    )
      return key;
  throw new Error('Unknown Light Cycles course');
}

function encodeExtendedVersion(state: CourseHeader): string {
  const parts = ['L3'];
  if (state.circuit) parts.push('C');
  else if (state.arena) parts.push(`A${ARENA_TOKENS[state.arena]}`);
  if (state.gates) parts.push('G');
  else if (state.torus) parts.push('W');
  if (state.overtime) parts.push('O');
  return parts.join('') + encodeModifiers(state);
}
function encodeModifiers(state: CourseHeader) {
  const parts: string[] = [];
  if (state.speed) parts.push(`S${SPEED_TOKENS[state.speed]}`);
  if (state.trailLimit !== undefined) parts.push(`T${state.trailLimit}`);
  if (state.storm !== undefined && state.storm > 0)
    parts.push(`Z${state.storm}`);
  if (state.powers) parts.push(state.powers === 'standard' ? 'P' : 'X');
  return parts.join('');
}

function encodeVersion(state: CourseHeader): string {
  return hasExtendedCourse(state)
    ? encodeExtendedVersion(state)
    : encodeLegacyVersion(state);
}

function parsedCount(token: string | undefined): number | null | undefined {
  if (token === undefined) return undefined;
  const value = Number(token);
  return Number.isSafeInteger(value) ? value : null;
}

function decodeArenaHeader(
  arenaToken: string | undefined,
  presetToken: string | undefined
): Pick<Course, 'circuit' | 'arena'> {
  if (arenaToken === 'C') return { circuit: true };
  const arena =
    presetToken === undefined ? undefined : TOKEN_ARENAS.get(presetToken);
  return arena ? { arena } : {};
}

function decodeEdgeHeader(
  token: string | undefined
): Pick<Course, 'gates' | 'torus'> {
  if (token === 'G') return { gates: true };
  if (token === 'W') return { torus: true };
  return {};
}

function decodePaceHeader(
  speedToken: string | undefined,
  limitToken: string | undefined
): Pick<Course, 'speed' | 'trailLimit'> | null {
  const trailLimit = parsedCount(limitToken);
  if (trailLimit === null) return null;
  const speed =
    speedToken === undefined ? undefined : TOKEN_SPEEDS.get(speedToken);
  return {
    ...(speed ? { speed } : {}),
    ...(trailLimit !== undefined ? { trailLimit } : {}),
  };
}

function decodeExtendedVersion(token: string): CourseHeader | null {
  const match =
    /^L3(C|A([lpsbt]))?([GW])?(O)?(?:S([ch]))?(?:T([1-9][0-9]*))?(?:Z([1-9][0-9]*))?([PX])?$/.exec(
      token
    );
  if (match === null) return null;
  const storm = parsedCount(match[7]);
  const pace = decodePaceHeader(match[5], match[6]);
  if (storm === null || pace === null) return null;
  const parsed: CourseHeader = {
    ...decodeArenaHeader(match[1], match[2]),
    ...decodeEdgeHeader(match[3]),
    ...pace,
    ...(match[8]
      ? {
          powers:
            match[8] === 'P' ? ('standard' as const) : ('overdrive' as const),
        }
      : {}),
    ...(match[4] === 'O' ? { overtime: true } : {}),
    ...(storm !== undefined ? { storm } : {}),
  };
  return hasExtendedCourse(parsed) ? parsed : null;
}

function decodeVersion(token: string): CourseHeader | null {
  return COURSES.get(token) ?? decodeExtendedVersion(token);
}
const FIELDS = 15;
export const GLIDE_STEPS = 1000;
const PHASES: Readonly<Record<LightCyclesPhase, string>> = {
  countdown: 'c',
  running: 'r',
  'round-over': 'o',
  completed: 'x',
};
const HEADINGS: Readonly<Record<LightCyclesHeading, string>> = {
  up: 'U',
  right: 'R',
  down: 'D',
  left: 'L',
};
const CAUSES: Readonly<Record<LightCyclesCrashCause, string>> = {
  wall: 'w',
  trail: 't',
  contested: 'c',
  retired: 'r',
};
const REASONS: Readonly<Record<LightCyclesResult['reason'], string>> = {
  'target score': 't',
  'round limit': 'l',
};

function keysOf<K extends string>(table: Readonly<Record<K, string>>): K[] {
  return Object.keys(table).filter((key): key is K => key in table);
}

function invert<K extends string>(
  table: Readonly<Record<K, string>>
): ReadonlyMap<string, K> {
  const inverse = new Map<string, K>();
  for (const key of keysOf(table)) inverse.set(table[key], key);
  return inverse;
}

const PHASE_TOKENS = invert(PHASES);
const HEADING_TOKENS = invert(HEADINGS);
const CAUSE_TOKENS = invert(CAUSES);
const REASON_TOKENS = invert(REASONS);

function seatToken(seat: LightCyclesSeat | 'draw' | null): string {
  if (seat === null) return '-';
  return seat === 'draw' ? 'd' : String(LIGHT_CYCLES_SEAT_ORDER.indexOf(seat));
}

function encodeRider(rider: LightCyclesRider): string {
  const turns = rider.turns.map((turn) => HEADINGS[turn]).join('');
  return `${rider.x},${rider.y},${HEADINGS[rider.heading]}${rider.alive ? 1 : 0}${turns}${rider.drive ? '~' + JSON.stringify(rider.drive) : ''}`;
}

function encodeCrash(crash: LightCyclesCrash): string {
  return `${seatToken(crash.seat)},${crash.x},${crash.y},${CAUSES[crash.cause]}`;
}

function encodeTails(tails: readonly (readonly number[])[]): string {
  return tails.map((history) => history.join(',')).join('/');
}

function encodeState(state: LightCyclesState, runs: string): string {
  const result =
    state.result === null
      ? '-'
      : `${seatToken(state.result.winner)}${REASONS[state.result.reason]}`;
  return [
    encodeVersion(state),
    state.width,
    state.height,
    state.targetScore,
    state.maxRounds,
    state.seats.length,
    PHASES[state.phase],
    state.phaseTick,
    state.round,
    state.scores.join(','),
    seatToken(state.roundWinner),
    result,
    state.riders.map(encodeRider).join('/'),
    state.crashes.map(encodeCrash).join('/'),
    runs,
    ...(state.tails === undefined ? [] : [encodeTails(state.tails)]),
    ...(state.glide === undefined
      ? []
      : [Math.round(state.glide * GLIDE_STEPS)]),
  ].join(';');
}

function natural(token: string | undefined): number | null {
  if (token === undefined || !/^(0|[1-9][0-9]*)$/.test(token)) return null;
  const value = Number(token);
  return Number.isSafeInteger(value) ? value : null;
}

function seatOf(
  token: string | undefined,
  seats: readonly LightCyclesSeat[]
): LightCyclesSeat | null {
  const index = natural(token);
  return index === null ? null : (seats[index] ?? null);
}

function decodeWinner(
  token: string,
  seats: readonly LightCyclesSeat[]
): LightCyclesSeat | 'draw' | null | undefined {
  if (token === '-') return null;
  if (token === 'd') return 'draw';
  return seatOf(token, seats) ?? undefined;
}

function decodeResult(
  token: string,
  seats: readonly LightCyclesSeat[]
): LightCyclesResult | null | undefined {
  if (token === '-') return null;
  const winner = decodeWinner(token.slice(0, -1), seats);
  const reason = REASON_TOKENS.get(token.slice(-1));
  if (winner === null || winner === undefined || reason === undefined)
    return undefined;
  return { winner, reason };
}

function decodeTurns(token: string): LightCyclesHeading[] | null {
  const turns: LightCyclesHeading[] = [];
  for (const char of token) {
    const turn = HEADING_TOKENS.get(char);
    if (turn === undefined) return null;
    turns.push(turn);
  }
  return turns;
}

function decodeRider(
  token: string,
  seat: LightCyclesSeat
): LightCyclesRider | null {
  const [base, extra, ...rest] = token.split('~');
  if (!base || rest.length) return null;
  const rider = decodeBasicRider(base, seat);
  if (!rider || extra === undefined) return rider;
  if (extra.length > 200) return null;
  try {
    const parsed = driveSchema.safeParse(JSON.parse(extra));
    return parsed.success && JSON.stringify(parsed.data) === extra
      ? { ...rider, drive: parsed.data }
      : null;
  } catch {
    return null;
  }
}
function decodeBasicRider(
  token: string,
  seat: LightCyclesSeat
): LightCyclesRider | null {
  const match = /^([0-9]+),([0-9]+),([URDL])([01])([URDL]*)$/.exec(token);
  if (match === null) return null;
  const x = natural(match[1]);
  const y = natural(match[2]);
  const heading = HEADING_TOKENS.get(present(match[3], 'match[3]'));
  const turns = decodeTurns(present(match[5], 'match[5]'));
  if (x === null || y === null || heading === undefined || turns === null)
    return null;
  return { seat, x, y, heading, alive: match[4] === '1', turns };
}

function decodeCrash(
  token: string,
  seats: readonly LightCyclesSeat[]
): LightCyclesCrash | null {
  const [seatIndex, xToken, yToken, causeToken, ...rest] = token.split(',');
  const seat = seatOf(seatIndex, seats);
  const x = natural(xToken);
  const y = natural(yToken);
  const cause = CAUSE_TOKENS.get(causeToken ?? '');
  if (rest.length > 0 || seat === null || x === null || y === null) return null;
  return cause === undefined ? null : { seat, x, y, cause };
}

function decodeList<T>(
  token: string,
  decodeItem: (item: string, index: number) => T | null
): T[] | null {
  if (token === '') return [];
  const items: T[] = [];
  for (const [index, item] of token.split('/').entries()) {
    const decoded = decodeItem(item, index);
    if (decoded === null) return null;
    items.push(decoded);
  }
  return items;
}

function decodeSeats(token: string | undefined): readonly LightCyclesSeat[] {
  const count = natural(token);
  return count === 2 || count === 3 || count === 4
    ? LIGHT_CYCLES_SEATS[count]
    : [];
}

type DecodedNumbers = Pick<
  LightCyclesState,
  'width' | 'height' | 'targetScore' | 'maxRounds' | 'phaseTick' | 'round'
>;

function decodeNumbers(fields: readonly string[]): DecodedNumbers | null {
  const [, width, height, target, maxRounds, count, , tick, round] =
    fields.map(natural);
  if ([width, height, target, maxRounds, count, tick, round].includes(null))
    return null;
  return {
    width: present(width, 'width'),
    height: present(height, 'height'),
    targetScore: present(target, 'target'),
    maxRounds: present(maxRounds, 'maxRounds'),
    phaseTick: present(tick, 'tick'),
    round: present(round, 'round'),
  };
}

function decodeScores(token: string): number[] | null {
  const scores: number[] = [];
  for (const item of token.split(',')) {
    const score = natural(item);
    if (score === null) return null;
    scores.push(score);
  }
  return scores;
}

type DecodedBoard = Pick<
  LightCyclesState,
  | 'riders'
  | 'crashes'
  | 'scores'
  | 'roundWinner'
  | 'result'
  | 'trails'
  | 'phase'
>;

function decodeBoard(
  fields: readonly string[],
  seats: readonly LightCyclesSeat[],
  config: LightCyclesConfig
): DecodedBoard | null {
  const riders = decodeList(present(fields[12], 'fields[12]'), (item, index) =>
    seats[index] === undefined ? null : decodeRider(item, seats[index])
  );
  const crashes = decodeList(present(fields[13], 'fields[13]'), (item) =>
    decodeCrash(item, seats)
  );
  const scores = decodeScores(present(fields[9], 'fields[9]'));
  const roundWinner = decodeWinner(present(fields[10], 'fields[10]'), seats);
  const result = decodeResult(present(fields[11], 'fields[11]'), seats);
  const trails = decodeTrailRuns(
    present(fields[14], 'fields[14]'),
    config.width * config.height
  );
  const phase = PHASE_TOKENS.get(present(fields[6], 'fields[6]'));
  if (
    riders === null ||
    crashes === null ||
    scores === null ||
    roundWinner === undefined ||
    result === undefined ||
    trails === null ||
    phase === undefined
  )
    return null;
  return { riders, crashes, scores, roundWinner, result, trails, phase };
}

function decodeTails(token: string | undefined): number[][] | null {
  if (token === undefined || token === '') return null;
  return decodeList(token, (item) => {
    if (item === '') return null;
    const cells: number[] = [];
    for (const part of item.split(',')) {
      const cell = natural(part);
      if (cell === null) return null;
      cells.push(cell);
    }
    return cells;
  });
}

function decodeFields(
  fields: readonly string[],
  config: LightCyclesConfig
): LightCyclesState | null {
  const seats = decodeSeats(fields[5]);
  const numbers = decodeNumbers(fields);
  const course = decodeVersion(fields[0] ?? '');
  if (course === null || numbers === null || seats.length === 0) return null;
  return decodePayload(fields, config, seats, { ...course, ...numbers });
}
function decodePayload(
  fields: readonly string[],
  config: LightCyclesConfig,
  seats: readonly LightCyclesSeat[],
  course: CourseHeader & NonNullable<ReturnType<typeof decodeNumbers>>
): LightCyclesState | null {
  const baseFields = course.trailLimit === undefined ? FIELDS : FIELDS + 1;
  if (fields.length !== baseFields && fields.length !== baseFields + 1)
    return null;
  const board = decodeBoard(fields, seats, config);
  if (board === null) return null;
  const tails =
    course.trailLimit === undefined ? undefined : decodeTails(fields[FIELDS]);
  if (course.trailLimit !== undefined && tails === null) return null;
  return {
    seats,
    ...course,
    ...board,
    ...(tails ? { tails } : {}),
  };
}
function withGlide(state: LightCyclesState, token: string | undefined) {
  if (token === undefined) return state;
  const glide = natural(token);
  return glide === null || glide > GLIDE_STEPS
    ? null
    : { ...state, glide: glide / GLIDE_STEPS };
}

type BoardPayload = {
  readonly fields: readonly string[];
  readonly state: LightCyclesState;
};

// Only the clock and optional fractional glide change between moves. Check
// every other field verbatim, including commands, crashes and decaying tails.
function sameBoard(fields: readonly string[], last: BoardPayload): boolean {
  const size = last.state.tails ? FIELDS + 1 : FIELDS;
  if (fields.length !== size && fields.length !== size + 1) return false;
  for (let i = 0; i < size; i++)
    if (i !== 7 && fields[i] !== last.fields[i]) return false;
  return true;
}

function readBoard(
  fields: readonly string[],
  config: LightCyclesConfig,
  last: BoardPayload | undefined
): LightCyclesState | null {
  if (!last || !sameBoard(fields, last)) return decodeFields(fields, config);
  const phaseTick = natural(fields[7]);
  if (phaseTick === null) return null;
  return phaseTick === last.state.phaseTick
    ? last.state
    : { ...last.state, phaseTick };
}

export function lightCyclesCodec(
  config: LightCyclesConfig
): SimulationCodec<LightCyclesState> {
  let last: BoardPayload | undefined;
  let trails: string | undefined;
  let runs = '';
  return {
    encode: (state) => {
      if (!isValidLightCyclesState(state, config))
        throw new Error('refusing to encode an invalid Light Cycles state');
      if (state.trails !== trails) {
        runs = encodeTrailRuns(state.trails);
        trails = state.trails;
      }
      return encodeState(state, runs);
    },
    decode: (encoded) => {
      const fields = encoded.split(';');
      if (fields.length < FIELDS || fields.length > FIELDS + 2) return null;
      const board = readBoard(fields, config, last);
      if (board === null || !isValidLightCyclesState(board, config))
        return null;
      const state = withGlide(board, fields[board.tails ? FIELDS + 1 : FIELDS]);
      if (state !== null) last = { fields, state: board };
      return state;
    },
  };
}
