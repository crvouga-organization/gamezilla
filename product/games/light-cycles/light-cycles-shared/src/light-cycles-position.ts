import type { SimulationCodec } from '@platform/turn-game-shared/simulation';
import { GLIDE_STEPS, lightCyclesCodec } from './light-cycles-codec';
import {
  LIGHT_CYCLES_SEATS,
  type LightCyclesRiderCount,
  lightCyclesConfig,
} from './light-cycles-config';
import { ARENA_SIZES } from './light-cycles-spawns';
import {
  initialLightCyclesState,
  type LightCyclesState,
  lightCyclesRoundStart,
} from './light-cycles-state';

const LIGHT_CYCLES_TARGETS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

const LIGHT_CYCLES_MODES = Object.freeze({
  2: 'light-cycles',
  3: 'light-cycles-3',
  4: 'light-cycles-4',
}) satisfies Readonly<Record<LightCyclesRiderCount, string>>;

export type LightCyclesMode = {
  readonly id: string;
  readonly count: LightCyclesRiderCount;
  readonly width: number;
  readonly height: number;
  readonly maxRounds: number;
  readonly movementTicks?: number;
};

export function lightCyclesMode(
  mode: LightCyclesRiderCount | LightCyclesMode
): LightCyclesMode {
  if (typeof mode !== 'number') return mode;
  const config = lightCyclesConfig();
  return {
    id: LIGHT_CYCLES_MODES[mode],
    count: mode,
    width: config.width,
    height: config.height,
    maxRounds: config.maxRounds,
  };
}

export function lightCyclesModeConfig(mode: LightCyclesMode, targetScore = 3) {
  return lightCyclesConfig({
    targetScore,
    width: mode.width,
    height: mode.height,
    maxRounds: mode.maxRounds,
    ...(mode.movementTicks === undefined
      ? {}
      : { movementTicks: mode.movementTicks }),
  });
}

function allowedDimensions(mode: LightCyclesMode) {
  const base = { width: mode.width, height: mode.height };
  if (
    mode.width === ARENA_SIZES.standard.width &&
    mode.height === ARENA_SIZES.standard.height
  )
    return [ARENA_SIZES.compact, ARENA_SIZES.standard, ARENA_SIZES.grand];
  return [base];
}

function codecKey(width: number, height: number, targetScore: number): string {
  return `${width}x${height}:${targetScore}`;
}

function codecs(
  mode: LightCyclesMode
): ReadonlyMap<string, SimulationCodec<LightCyclesState>> {
  const entries: [string, SimulationCodec<LightCyclesState>][] = [];
  for (const dim of allowedDimensions(mode))
    for (const targetScore of LIGHT_CYCLES_TARGETS)
      entries.push([
        codecKey(dim.width, dim.height, targetScore),
        lightCyclesCodec(
          lightCyclesModeConfig(
            { ...mode, width: dim.width, height: dim.height },
            targetScore
          )
        ),
      ]);
  return new Map(entries);
}

export function lightCyclesPositionCodec(
  selected: LightCyclesRiderCount | LightCyclesMode
): SimulationCodec<LightCyclesState> {
  const mode = lightCyclesMode(selected);
  const byKey = codecs(mode);
  const prefix = `${mode.id}:`;
  return {
    encode: (state) => {
      const codec = byKey.get(
        codecKey(state.width, state.height, state.targetScore)
      );
      if (codec === undefined || state.seats.length !== mode.count)
        throw new Error('invalid Light Cycles state for this mode');
      return prefix + codec.encode(state);
    },
    decode: (position) => {
      if (!position.startsWith(prefix)) return null;
      const encoded = position.slice(prefix.length);
      const [, width, height, target] = encoded.split(';', 4).map(Number);
      const state =
        byKey
          .get(codecKey(width ?? 0, height ?? 0, target ?? 0))
          ?.decode(encoded) ?? null;
      return state !== null && state.seats.length === mode.count ? state : null;
    },
  };
}

export function lightCyclesStart(
  selected: LightCyclesRiderCount | LightCyclesMode,
  targetScore: number,
  options?: {
    readonly width?: number | undefined;
    readonly height?: number | undefined;
    readonly trailLimit?: number | undefined;
  }
): LightCyclesState {
  const mode = lightCyclesMode(selected);
  const sized = {
    ...mode,
    width: options?.width ?? mode.width,
    height: options?.height ?? mode.height,
  };
  const cfg = lightCyclesModeConfig(sized, targetScore);
  const base = initialLightCyclesState(cfg, LIGHT_CYCLES_SEATS[mode.count]);
  if (options?.trailLimit === undefined) return base;
  return {
    ...base,
    trailLimit: options.trailLimit,
    ...lightCyclesRoundStart(base.seats, cfg, 1, options.trailLimit),
  };
}

function createBoardReader() {
  let latest:
    | { key: string; codec: SimulationCodec<LightCyclesState> }
    | undefined;
  return (position: string): LightCyclesState | null => {
    const split = position.indexOf(':');
    if (split < 1) return null;
    const encoded = position.slice(split + 1);
    const [, width, height, targetScore, maxRounds] = encoded
      .split(';', 5)
      .map(Number);
    if (
      width === undefined ||
      height === undefined ||
      targetScore === undefined ||
      maxRounds === undefined
    )
      return null;
    const key = codecKey(width, height, targetScore) + ':' + maxRounds;
    try {
      if (latest?.key !== key) {
        const config = lightCyclesConfig({
          width,
          height,
          targetScore,
          maxRounds,
        });
        latest = { key, codec: lightCyclesCodec(config) };
      }
      return latest.codec.decode(encoded);
    } catch {
      return null;
    }
  };
}

export function lightCyclesSimulationCodec(
  mode: LightCyclesMode
): SimulationCodec<LightCyclesState> {
  const codec = lightCyclesPositionCodec(mode);
  return {
    decode: codec.decode,
    encode(state) {
      const position = codec.encode(state);
      const glide = state.glide;
      positions.remember(
        position,
        glide === undefined
          ? state
          : { ...state, glide: Math.round(glide * GLIDE_STEPS) / GLIDE_STEPS }
      );
      return position;
    },
  };
}

function createLightCyclesPositionDecoder() {
  let latest: { position: string; state: LightCyclesState } | undefined;
  let previous: typeof latest;
  const readBoard = createBoardReader();

  function remember(position: string, state: LightCyclesState) {
    if (position !== latest?.position) previous = latest;
    latest = { position, state };
  }

  function decode(position: string): LightCyclesState | null {
    if (position === latest?.position) return latest.state;
    if (position === previous?.position) return previous.state;
    const decoded = readBoard(position);
    if (decoded !== null) remember(position, decoded);
    return decoded;
  }

  return { remember, decode };
}

const positions = createLightCyclesPositionDecoder();
export const decodeLightCyclesPosition = positions.decode;
