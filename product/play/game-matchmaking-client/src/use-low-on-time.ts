import { createSteadyEffect } from '@platform/clock-client/steady';
import type {
  MultiplayerGame,
  MultiplayerSide,
} from '@product/game-matchmaking-shared/game-state';
import {
  clockLeftMs,
  clockLowOnTime,
  clockRunning,
  lowOnTimeAtMs,
  sideToMove,
} from '@product/game-matchmaking-shared/multiplayer-clock';
import { multiplayerOwner } from '@product/game-matchmaking-shared/multiplayer-roster';
import { isDailyTimeControl } from '@product/game-matchmaking-shared/time-control';
import { createServerTimedValue } from '@product/game-session-client/server-time';
import {
  clockCountdownCue,
  useGameCuePort,
} from '@product/turn-game-client/game-cue-port';
import { type Accessor, createMemo, untrack } from 'solid-js';
import { useGameMark, WARNED_GAME } from './use-game-mark';
import { useOfflineSince } from './use-offline-since';

export type LowOnTime = {
  readonly side: MultiplayerSide;
  readonly leftMs: number;
};

type Seen = LowOnTime & { readonly turn: string };

export function useLowOnTime(
  game: Accessor<MultiplayerGame>
): Accessor<LowOnTime | null> {
  const offlineSince = useOfflineSince();
  const seen = createServerTimedValue<Seen | null>(
    (now) => {
      const at = offlineSince() ?? now;
      const current = game();
      const side = sideToMove(current);
      if (!clockLowOnTime(current, side, at)) return null;
      return {
        side,
        leftMs: clockLeftMs(current, side, at),
        turn: `${current.id}:${String(current.revision)}`,
      };
    },
    (value, now) => {
      if (value !== null || offlineSince() !== null) return null;
      const at = lowOnTimeAtMs(game());
      return at === null || at <= now ? null : at;
    }
  );
  return createMemo<Seen | null>(seen, {
    equals: (before, after) => before?.turn === after?.turn,
  });
}

export function useLowOnTimeWarning(args: {
  readonly game: Accessor<MultiplayerGame>;
  readonly myId: Accessor<string>;
  readonly low: Accessor<LowOnTime | null>;
}): void {
  const cues = useGameCuePort();
  const warned = useGameMark(WARNED_GAME);
  const due = createMemo((): string | null => {
    const low = args.low();
    const game = args.game();
    if (low === null || !warned.ready() || warned.marks(game.id)) return null;
    if (isDailyTimeControl(game.time_control)) return null;
    const owner = multiplayerOwner(game, low.side);
    return owner === args.myId() ? game.id : null;
  });
  createSteadyEffect(due, (gameId) => {
    if (gameId === null) return;
    warned.mark(gameId, true);
    untrack(() => cues.play('low-on-time'));
  });
}

const COUNTDOWN_WINDOW_MS = 5000;

export function useClockCountdown(args: {
  readonly game: Accessor<MultiplayerGame>;
  readonly myId: Accessor<string>;
}): void {
  const cues = useGameCuePort();
  const offlineSince = useOfflineSince();
  const tick = createServerTimedValue<{
    readonly key: string;
    readonly sec: number | null;
  }>(
    (now) => {
      if (offlineSince() !== null) return { key: '', sec: null };
      const current = args.game();
      if (isDailyTimeControl(current.time_control) || !clockRunning(current))
        return { key: '', sec: null };
      const side = sideToMove(current);
      if (multiplayerOwner(current, side) !== args.myId())
        return { key: '', sec: null };
      const left = clockLeftMs(current, side, now);
      if (left <= 0 || left > COUNTDOWN_WINDOW_MS)
        return { key: '', sec: null };
      const sec = Math.ceil(left / 1000);
      return {
        key: `${current.id}:${String(current.revision)}:${sec}`,
        sec,
      };
    },
    (_value, now) => {
      if (offlineSince() !== null) return null;
      const current = args.game();
      if (isDailyTimeControl(current.time_control) || !clockRunning(current))
        return null;
      const side = sideToMove(current);
      if (multiplayerOwner(current, side) !== args.myId()) return null;
      const left = clockLeftMs(current, side, now);
      if (left <= 0) return null;
      if (left > COUNTDOWN_WINDOW_MS) return now + (left - COUNTDOWN_WINDOW_MS);
      const mod = left % 1000;
      return now + (mod === 0 ? 1000 : mod);
    }
  );
  const shown = createMemo(tick, {
    equals: (before, after) => before.key === after.key,
  });
  createSteadyEffect(shown, (current, before) => {
    if (current.key === '' || current.key === before?.key) return;
    const cue = current.sec === null ? null : clockCountdownCue(current.sec);
    if (cue !== null) untrack(() => cues.play(cue));
  });
}
