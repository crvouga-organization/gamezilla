import { assert } from '@platform/assert-shared/singleton';

export const GLICKO2_DEFAULT_RATING = 1500;
export const GLICKO2_DEFAULT_RD = 350;
export const GLICKO2_DEFAULT_VOLATILITY = 0.06;
export const GLICKO2_DEFAULT_TAU = 0.5;
const GLICKO2_DEFAULT_EPSILON = 0.000001;
const GLICKO2_SCALE = 173.7178;

const MAX_BRACKET_STEPS = 100;
const MAX_ILLINOIS_STEPS = 100;
const PI_SQUARED = Math.PI * Math.PI;

export type Glicko2Rating = {
  readonly rating: number;
  readonly rd: number;
  readonly volatility: number;
};

type Glicko2Score = number;

export type Glicko2Result = {
  readonly opponentRating: number;
  readonly opponentRd: number;
  readonly score: Glicko2Score;
};

export type Glicko2Options = {
  readonly tau?: number;
  readonly epsilon?: number;
  readonly maxRd?: number;
  readonly minRd?: number;
};

export const GLICKO2_DEFAULT: Glicko2Rating = {
  rating: GLICKO2_DEFAULT_RATING,
  rd: GLICKO2_DEFAULT_RD,
  volatility: GLICKO2_DEFAULT_VOLATILITY,
};

function assertRating(rating: Glicko2Rating, label: string): void {
  assert.ok(
    Number.isFinite(rating.rating),
    `glicko2 ${label} rating must be a finite number`
  );
  assert.ok(
    Number.isFinite(rating.rd) && rating.rd >= 0,
    `glicko2 ${label} rd must be a non-negative finite number`
  );
  assert.ok(
    Number.isFinite(rating.volatility) && rating.volatility >= 0,
    `glicko2 ${label} volatility must be a non-negative finite number`
  );
}

function assertResult(result: Glicko2Result): void {
  assert.ok(
    Number.isFinite(result.opponentRating),
    'glicko2 opponent rating must be a finite number'
  );
  assert.ok(
    Number.isFinite(result.opponentRd) && result.opponentRd >= 0,
    'glicko2 opponent rd must be a non-negative finite number'
  );
  assert.ok(
    result.score === 0 || result.score === 0.5 || result.score === 1,
    'glicko2 score must be 0, 0.5, or 1',
    { score: result.score }
  );
}

function assertOptions(options: Glicko2Options | undefined): void {
  if (options?.tau !== undefined)
    assert.positive(options.tau, 'glicko2 tau must be positive');
  if (options?.epsilon !== undefined)
    assert.positive(options.epsilon, 'glicko2 epsilon must be positive');
  if (
    options?.minRd !== undefined &&
    options?.maxRd !== undefined &&
    options.minRd > options.maxRd
  )
    assert.fail('glicko2 minRd must not exceed maxRd');
}

type Scaled = { readonly mu: number; readonly phi: number };

function toScaled(rating: Glicko2Rating): Scaled {
  return {
    mu: (rating.rating - GLICKO2_DEFAULT_RATING) / GLICKO2_SCALE,
    phi: rating.rd / GLICKO2_SCALE,
  };
}

function gOf(phi: number): number {
  const denominator = Math.sqrt(1 + (3 * phi * phi) / PI_SQUARED);
  assert.positive(denominator, 'glicko2 g(phi) denominator must be positive');
  return 1 / denominator;
}

function expectedScore(mu: number, opponent: Scaled): number {
  return 1 / (1 + Math.exp(-gOf(opponent.phi) * (mu - opponent.mu)));
}

export function glicko2ExpectedScore(
  player: Glicko2Rating,
  opponent: Glicko2Rating
): number {
  assertRating(player, 'player');
  assertRating(opponent, 'opponent');
  return expectedScore(toScaled(player).mu, toScaled(opponent));
}

type Accumulated = {
  readonly v: number;
  readonly sum: number;
};

function accumulate(
  mu: number,
  results: readonly Glicko2Result[]
): Accumulated {
  let inverseV = 0;
  let sum = 0;
  for (const result of results) {
    const opponent: Scaled = {
      mu: (result.opponentRating - GLICKO2_DEFAULT_RATING) / GLICKO2_SCALE,
      phi: result.opponentRd / GLICKO2_SCALE,
    };
    const g = gOf(opponent.phi);
    const e = expectedScore(mu, opponent);
    inverseV += g * g * e * (1 - e);
    sum += g * (result.score - e);
  }
  assert.positive(inverseV, 'glicko2 inverse variance must be positive');
  return { v: 1 / inverseV, sum };
}

type VolatilityArgs = {
  readonly phi: number;
  readonly v: number;
  readonly delta: number;
  readonly volatility: number;
  readonly tau: number;
  readonly epsilon: number;
};

function volatilityF(args: VolatilityArgs, x: number): number {
  const { phi, v, delta, volatility, tau } = args;
  const ex = Math.exp(x);
  const phiSq = phi * phi;
  const deltaSq = delta * delta;
  const denominator = 2 * (phiSq + v + ex) * (phiSq + v + ex);
  const tauSq = tau * tau;
  assert.positive(
    denominator,
    'glicko2 volatility denominator must be positive'
  );
  assert.positive(tauSq, 'glicko2 tau squared must be positive');
  const a = Math.log(volatility * volatility);
  return (ex * (deltaSq - phiSq - v - ex)) / denominator - (x - a) / tauSq;
}

function lowerBound(args: VolatilityArgs, a: number): number {
  for (let k = 1; k < MAX_BRACKET_STEPS; k += 1) {
    const bound = a - k * args.tau;
    if (volatilityF(args, bound) < 0) continue;
    return bound;
  }
  return a - MAX_BRACKET_STEPS * args.tau;
}

function solveVolatility(args: VolatilityArgs): number {
  const a = Math.log(args.volatility * args.volatility);
  const deltaSq = args.delta * args.delta;
  const phiSq = args.phi * args.phi;
  let lo = a;
  let hi =
    deltaSq > phiSq + args.v
      ? Math.log(deltaSq - phiSq - args.v)
      : lowerBound(args, a);
  let fLo = volatilityF(args, lo);
  let fHi = volatilityF(args, hi);
  for (let steps = 0; steps < MAX_ILLINOIS_STEPS; steps += 1) {
    if (Math.abs(hi - lo) <= args.epsilon) break;
    const fDelta = fHi - fLo;
    assert.ok(fDelta !== 0, 'glicko2 Illinois bracket values must differ');
    const mid = lo + ((lo - hi) * fLo) / fDelta;
    const fMid = volatilityF(args, mid);
    if (fMid * fHi <= 0) {
      lo = hi;
      fLo = fHi;
    } else {
      fLo /= 2;
    }
    hi = mid;
    fHi = fMid;
  }
  return Math.exp(hi / 2);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function glicko2Decay(
  player: Glicko2Rating,
  options?: Glicko2Options
): Glicko2Rating {
  assertRating(player, 'player');
  assertOptions(options);
  const { phi } = toScaled(player);
  const phiStar = Math.sqrt(phi * phi + player.volatility * player.volatility);
  return {
    rating: player.rating,
    rd: clamp(
      phiStar * GLICKO2_SCALE,
      options?.minRd ?? 0,
      options?.maxRd ?? GLICKO2_DEFAULT_RD
    ),
    volatility: player.volatility,
  };
}

export function glicko2Update(
  player: Glicko2Rating,
  results: readonly Glicko2Result[],
  options?: Glicko2Options
): Glicko2Rating {
  assertRating(player, 'player');
  assertOptions(options);
  for (const result of results) assertResult(result);
  if (results.length === 0) return glicko2Decay(player, options);
  const tau = options?.tau ?? GLICKO2_DEFAULT_TAU;
  const epsilon = options?.epsilon ?? GLICKO2_DEFAULT_EPSILON;
  const { mu, phi } = toScaled(player);
  const { v, sum } = accumulate(mu, results);
  const delta = v * sum;
  const volatility = solveVolatility({
    phi,
    v,
    delta,
    volatility: player.volatility,
    tau,
    epsilon,
  });
  const phiStar = Math.sqrt(phi * phi + volatility * volatility);
  const phiStarSq = phiStar * phiStar;
  assert.positive(phiStarSq, 'glicko2 phiStar squared must be positive');
  assert.positive(v, 'glicko2 variance v must be positive');
  const invPhiPrime = Math.sqrt(1 / phiStarSq + 1 / v);
  assert.positive(invPhiPrime, 'glicko2 inverse phiPrime must be positive');
  const phiPrime = 1 / invPhiPrime;
  const muPrime = mu + phiPrime * phiPrime * sum;
  return {
    rating: muPrime * GLICKO2_SCALE + GLICKO2_DEFAULT_RATING,
    rd: clamp(
      phiPrime * GLICKO2_SCALE,
      options?.minRd ?? 0,
      options?.maxRd ?? GLICKO2_DEFAULT_RD
    ),
    volatility,
  };
}
