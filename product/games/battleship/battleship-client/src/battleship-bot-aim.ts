import { useOptionalTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { BotDifficulty } from '@platform/turn-game-shared/game-rules';
import { battleshipBotScanCandidates } from '@product/battleship-shared/battleship-bot';
import { type Accessor, createSignal, onCleanup } from 'solid-js';

const INITIAL_SCAN_DELAY_MS = 380;
const BASE_DWELL_MS = 460;
const DWELL_SPREAD_MS = 280;

function positionHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createMulberry(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Steps a visual targeting reticle across plausible open squares on the
 * player's fleet while a Battleship bot is thinking. Uses only the public
 * position (never peeks at hidden ships) and clears immediately when the
 * turn ends.
 */
export function createBotAimPreview(options: {
  readonly active: Accessor<boolean>;
  readonly position: Accessor<string>;
  readonly difficulty: Accessor<BotDifficulty | undefined>;
}): Accessor<string | null> {
  const timers = useOptionalTimers();
  const [aim, setAim] = createSignal<string | null>(null);

  createSteadyEffect(
    () => {
      const difficulty = options.difficulty();
      if (!options.active() || difficulty === undefined || !timers) return null;
      return { position: options.position(), difficulty };
    },
    (turn) => {
      setAim(null);
      if (turn === null || !timers) return undefined;
      const random = createMulberry(
        positionHash(`${turn.position}:${turn.difficulty}`)
      );
      const candidates = battleshipBotScanCandidates(
        turn.position,
        turn.difficulty,
        random,
        4
      );
      if (candidates.length === 0) return undefined;

      let handle: ReturnType<typeof timers.setTimeout> | null = null;
      let step = 0;
      const stop = (): void => {
        if (handle !== null) timers.clearTimeout(handle);
        handle = null;
      };
      const advance = (): void => {
        const cell = candidates[step];
        if (cell === undefined) return;
        setAim(cell);
        step += 1;
        if (step < candidates.length) {
          const dwell = Math.round(BASE_DWELL_MS + random() * DWELL_SPREAD_MS);
          handle = timers.setTimeout(advance, dwell);
        }
      };
      handle = timers.setTimeout(advance, INITIAL_SCAN_DELAY_MS);
      return stop;
    }
  );

  onCleanup(() => setAim(null));
  return aim;
}
