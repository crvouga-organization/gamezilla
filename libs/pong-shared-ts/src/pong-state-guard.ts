import { type Arcade, paddleSize, powers } from './pong-arcade';
import { PORTAL_WARP_COOLDOWN_TICKS } from './pong-arena';
import type { PongConfig } from './pong-config';
import type { PongBall, PongInput, PongPaddle, PongState } from './pong-state';

type Fields = Readonly<Record<string, unknown>>;

const PADDLE_KEYS = ['y', 'input', 'inputTick'] as const;
const BALL_KEYS = ['x', 'y', 'vx', 'vy'] as const;
const SIDE_KEYS = ['left', 'right'] as const;
const FEEDBACK_KEYS = ['walls', 'paddles', 'points', 'serves'] as const;
const STATE_KEYS = [
  'targetScore',
  'phase',
  'countdown',
  'servingToward',
  'paddles',
  'ball',
  'score',
  'winner',
  'feedback',
] as const;
const DIRECTION_KEYS = ['kind', 'direction'] as const;
const TARGET_KEYS = ['kind', 'target'] as const;

function hasExactly(value: unknown, keys: readonly string[]): value is Fields {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    return false;
  const own = Object.keys(value);
  if (own.length !== keys.length) return false;
  for (const key of own) if (!keys.includes(key)) return false;
  return true;
}

function hasAllowedKeys(
  value: unknown,
  required: readonly string[],
  optional: readonly string[]
): value is Fields {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    return false;
  const own = Object.keys(value);
  for (const key of required) if (!own.includes(key)) return false;
  for (const key of own)
    if (!required.includes(key) && !optional.includes(key)) return false;
  return true;
}

function finiteIn(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max
  );
}

function count(value: unknown, max = Number.MAX_SAFE_INTEGER): boolean {
  return Number.isSafeInteger(value) && finiteIn(value, 0, max);
}

function isSide(value: unknown): value is 'left' | 'right' {
  return value === 'left' || value === 'right';
}

function serveInput(value: unknown): PongInput | null {
  if (hasExactly(value, ['kind', 'point']) && value['kind'] === 'serve') {
    const point = value['point'];
    return typeof point === 'number' && count(point)
      ? { kind: 'serve', point }
      : null;
  }
  return null;
}

export function pongInputOf(value: unknown): PongInput | null {
  if (hasExactly(value, DIRECTION_KEYS)) {
    const direction = value['direction'];
    if (value['kind'] !== 'direction') return null;
    if (direction !== -1 && direction !== 0 && direction !== 1) return null;
    return { kind: 'direction', direction };
  }
  if (!hasExactly(value, TARGET_KEYS) || value['kind'] !== 'target')
    return serveInput(value);
  const target = value['target'];
  return finiteIn(target, 0, 1) ? { kind: 'target', target } : null;
}

function paddleHeightFor(config: PongConfig, paddleSize: unknown): number {
  if (paddleSize === 'large') return Math.round((config.paddleHeight * 4) / 3);
  if (paddleSize === 'small') return Math.round((config.paddleHeight * 2) / 3);
  return config.paddleHeight;
}

function isPaddle(
  value: unknown,
  config: PongConfig,
  paddleHeight: number
): value is PongPaddle {
  if (!hasExactly(value, PADDLE_KEYS)) return false;
  const input = pongInputOf(value['input']);
  const half = paddleHeight / 2;
  return (
    finiteIn(value['y'], half, config.height - half) &&
    input !== null &&
    input.kind !== 'serve' &&
    count(value['inputTick'])
  );
}

function isBall(value: unknown, config: PongConfig): value is PongBall {
  if (!hasExactly(value, BALL_KEYS)) return false;
  const r = config.ballRadius;
  return (
    finiteIn(value['x'], -r, config.width + r) &&
    finiteIn(value['y'], r, config.height - r) &&
    finiteIn(value['vx'], -Infinity, Infinity) &&
    finiteIn(value['vy'], -Infinity, Infinity)
  );
}

function hasScalars(value: Fields, config: PongConfig): boolean {
  const phase = value['phase'];
  return (
    count(value['targetScore'], 99) &&
    Number(value['targetScore']) >= 1 &&
    (phase === 'countdown' || phase === 'playing' || phase === 'completed') &&
    count(value['countdown'], config.countdownTicks) &&
    isSide(value['servingToward']) &&
    (value['winner'] === null || isSide(value['winner']))
  );
}

function hasPaddles(
  value: unknown,
  config: PongConfig,
  paddleHeight: number,
  arcade: Arcade | undefined
): boolean {
  return (
    hasExactly(value, SIDE_KEYS) &&
    isPaddle(value['left'], config, paddleSize(paddleHeight, arcade, 'left')) &&
    isPaddle(value['right'], config, paddleSize(paddleHeight, arcade, 'right'))
  );
}

function hasTallies(value: Fields): boolean {
  const score = value['score'];
  const feedback = value['feedback'];
  return (
    hasExactly(score, SIDE_KEYS) &&
    count(score['left'], 104) &&
    count(score['right'], 104) &&
    hasExactly(feedback, FEEDBACK_KEYS) &&
    FEEDBACK_KEYS.every((key) => count(feedback[key]))
  );
}

const EXTENDED_KEYS = [...STATE_KEYS, 'variant'] as const;
const VARIANT_REQUIRED_KEYS = [
  'scoring',
  'spin',
  'curve',
  'rally',
  'best',
] as const;
const VARIANT_OPTIONAL_KEYS = [
  'arcade',
  'training',
  'acceleration',
  'arena',
  'pace',
  'paddle',
  'superSpin',
  'arenaTick',
  'warpCooldown',
  'obstacles',
] as const;

const NON_CLASSIC_ARENAS = new Set([
  'bumpers',
  'portals',
  'barriers',
  'vortex',
]);
const NON_CLASSIC_PACES = new Set(['chill', 'turbo']);
const NON_CLASSIC_PADDLES = new Set(['large', 'small']);
const VALID_SCORINGS = new Set(['classic', 'deuce', 'rally', 'survival']);

function optionalInSet(value: unknown, allowed: ReadonlySet<string>): boolean {
  return (
    value === undefined || (typeof value === 'string' && allowed.has(value))
  );
}

function validOptionalSettings(variant: Fields): boolean {
  const superSpin = variant['superSpin'];
  return (
    optionalInSet(variant['training'], new Set(['casual', 'unbeatable'])) &&
    optionalInSet(variant['acceleration'], new Set(['flat', 'fast'])) &&
    optionalInSet(variant['arena'], NON_CLASSIC_ARENAS) &&
    optionalInSet(variant['pace'], NON_CLASSIC_PACES) &&
    optionalInSet(variant['paddle'], NON_CLASSIC_PADDLES) &&
    (superSpin === undefined ||
      (superSpin === true && variant['spin'] === true))
  );
}

function positiveInt(value: unknown, max = Number.MAX_SAFE_INTEGER): boolean {
  return count(value, max) && Number(value) >= 1;
}

function validWarpCooldown(
  arena: unknown,
  phase: unknown,
  cooldown: unknown
): boolean {
  if (cooldown === undefined) return true;
  return (
    arena === 'portals' &&
    phase === 'playing' &&
    positiveInt(cooldown, PORTAL_WARP_COOLDOWN_TICKS)
  );
}

function validArenaCounters(variant: Fields, phase: unknown): boolean {
  const arena = variant['arena'];
  const arenaTick = variant['arenaTick'];
  const tickOk =
    arenaTick === undefined || (arena === 'barriers' && positiveInt(arenaTick));
  const obstacles = variant['obstacles'];
  const obstaclesOk =
    obstacles === undefined ||
    (arena !== undefined && arena !== 'vortex' && positiveInt(obstacles));
  return (
    tickOk &&
    obstaclesOk &&
    validWarpCooldown(arena, phase, variant['warpCooldown'])
  );
}

function validMode(variant: Fields): boolean {
  const { spin, scoring, arena, pace, paddle, superSpin } = variant;
  if (typeof spin !== 'boolean') return false;
  if (typeof scoring !== 'string' || !VALID_SCORINGS.has(scoring)) return false;
  return (
    ['arcade', 'training', 'acceleration'].some(
      (key) => variant[key] !== undefined
    ) ||
    scoring !== 'classic' ||
    spin ||
    arena !== undefined ||
    pace !== undefined ||
    paddle !== undefined ||
    superSpin !== undefined
  );
}

function validFlight(variant: Fields, phase: unknown): boolean {
  const { curve, spin, best, rally, arena } = variant;
  const allowsCurve =
    variant['arcade'] !== undefined || spin === true || arena === 'vortex';
  return (
    finiteIn(curve, -1, 1) &&
    (curve === 0 || (allowsCurve && phase === 'playing')) &&
    count(best) &&
    count(rally, Number(best))
  );
}

function hasVariant(value: unknown): value is Fields {
  if (!hasAllowedKeys(value, EXTENDED_KEYS, ['stats'])) return false;
  const variant = value['variant'];
  if (!hasAllowedKeys(variant, VARIANT_REQUIRED_KEYS, VARIANT_OPTIONAL_KEYS))
    return false;
  return (
    validMode(variant) &&
    validOptionalSettings(variant) &&
    validArenaCounters(variant, value['phase']) &&
    validFlight(variant, value['phase'])
  );
}

function variantPaddleSize(value: Fields): unknown {
  const variant = value['variant'];
  if (variant === null || typeof variant !== 'object' || Array.isArray(variant))
    return undefined;
  return Object.getOwnPropertyDescriptor(variant, 'paddle')?.value;
}

const POWER_SET: ReadonlySet<string> = new Set(powers);
const STATS_KEYS = [
  'peak',
  'rally',
  'best',
  'collected',
  'serveWins',
  'freeze',
  'impact',
  'x',
  'y',
] as const;
const ARCADE_KEYS = [
  'frequency',
  'clock',
  'index',
  'owner',
  'pickup',
  'active',
  'remaining',
  'beneficiary',
  'held',
  'extra',
] as const;
const PICKUP_KEYS = ['kind', 'x', 'y', 'ready'] as const;
const EXTRA_KEYS = ['x', 'y', 'vx', 'vy', 'cooldown'] as const;

function isPower(value: unknown): value is Arcade['active'] {
  return typeof value === 'string' && POWER_SET.has(value);
}

function isStats(value: unknown): boolean {
  if (!hasExactly(value, STATS_KEYS)) return false;
  return (
    count(value['peak'], 2000) &&
    count(value['rally']) &&
    count(value['best']) &&
    count(value['collected']) &&
    count(value['serveWins']) &&
    count(value['freeze'], 3) &&
    count(value['impact'], 30) &&
    finiteIn(value['x'], -Infinity, Infinity) &&
    finiteIn(value['y'], -Infinity, Infinity)
  );
}

function isPickup(value: unknown): boolean {
  if (value === null) return true;
  if (!hasExactly(value, PICKUP_KEYS)) return false;
  return (
    isPower(value['kind']) &&
    finiteIn(value['x'], 0, 1200) &&
    finiteIn(value['y'], 0, 800) &&
    count(value['ready'])
  );
}

function isExtra(value: unknown): boolean {
  if (value === null) return true;
  if (!hasExactly(value, EXTRA_KEYS)) return false;
  return (
    finiteIn(value['x'], -10, 1210) &&
    finiteIn(value['y'], 10, 790) &&
    finiteIn(value['vx'], -Infinity, Infinity) &&
    finiteIn(value['vy'], -Infinity, Infinity) &&
    count(value['cooldown'], 60)
  );
}

function isNullableSide(value: unknown): boolean {
  return value === null || isSide(value);
}

function isNullablePower(value: unknown): boolean {
  return value === null || isPower(value);
}

function hasArcadeScalars(value: Fields): boolean {
  const freq = value['frequency'];
  return (
    (freq === 'standard' || freq === 'mayhem') &&
    count(value['clock']) &&
    count(value['index']) &&
    isNullableSide(value['owner']) &&
    isSide(value['beneficiary'])
  );
}

function hasArcadeTimers(value: Fields): boolean {
  const active = value['active'];
  const remaining = value['remaining'];
  const held = value['held'];
  const extra = value['extra'];
  if (!isNullablePower(active) || !count(remaining, 1440) || !count(held, 120))
    return false;
  return (
    (active !== null) === Number(remaining) > 0 &&
    (active === 'split') === (extra !== null) &&
    (!held || active === 'magnet')
  );
}

function isArcade(value: unknown): value is Arcade {
  return (
    hasExactly(value, ARCADE_KEYS) &&
    hasArcadeScalars(value) &&
    isPickup(value['pickup']) &&
    isExtra(value['extra']) &&
    hasArcadeTimers(value)
  );
}

function variantArcade(value: Fields): Arcade | undefined | null {
  const variant = value['variant'];
  if (!variant) return undefined;
  const raw: unknown = Object.getOwnPropertyDescriptor(
    variant,
    'arcade'
  )?.value;
  if (raw === undefined) return undefined;
  return isArcade(raw) ? raw : null;
}

export function isPongStateShape(
  value: unknown,
  config: PongConfig
): value is PongState {
  if (!hasAllowedKeys(value, STATE_KEYS, ['stats']) && !hasVariant(value))
    return false;
  if (value['stats'] !== undefined && !isStats(value['stats'])) return false;
  const arcade = variantArcade(value);
  if (arcade === null) return false;
  const paddleHeight = paddleHeightFor(config, variantPaddleSize(value));
  return (
    hasScalars(value, config) &&
    hasPaddles(value['paddles'], config, paddleHeight, arcade) &&
    isBall(value['ball'], config) &&
    hasTallies(value)
  );
}
