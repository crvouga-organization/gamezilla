import { createTimedValue } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { TableCue } from '@platform/turn-game-shared/game-cue';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import {
  gameSessionOutcomeReason,
  gameSessionWinners,
} from '@product/game-session-shared/game-session-outcome';
import {
  type GameSession,
  gameSessionPlayingSide,
} from '@product/game-session-shared/game-session-state';
import { gameSessionTimeLeft } from '@product/game-session-shared/game-session-times';
import { gameSessionEarlyEndOf } from '@product/game-session-shared/game-session-withdrawal';
import {
  type GameCueEnding,
  type GameCueMoment,
  type GameCuePhase,
  IDLE_MOMENT,
} from '@product/turn-game-client/game-cue-moments';
import {
  clockCountdownCue,
  useGameCuePort,
} from '@product/turn-game-client/game-cue-port';
import { useGameCues } from '@product/turn-game-client/use-game-cues';
import { type Accessor, createMemo, createSignal, untrack } from 'solid-js';
import { gameSessionDrawToAnswer } from './game-frame-play';
import { sessionClockActive } from './game-session-status';
import { awayOpponent } from './use-frame-play';
import type { GameSessionScreenModel } from './use-game-session-screen';

export type SessionFacts = {
  readonly game: GameSession | null;
  readonly side: GameSide | null;
  readonly simulationPosition: string | null;
  readonly drawToAnswer: boolean;
  readonly rematchToAnswer: boolean;
  readonly opponentAway: boolean;
  readonly watchers: number;
};

const PHASES: Readonly<Record<GameSession['status'], GameCuePhase>> = {
  configuring: 'preparing',
  active: 'playing',
  completed: 'over',
  cancelled: 'idle',
};

function lossEnding(outcome: string): GameCueEnding {
  if (outcome.endsWith('by resignation')) return 'resign';
  return outcome.endsWith('on time') ? 'time-expired' : 'lose';
}

export function sessionEnding(
  game: GameSession,
  side: GameSide | null
): GameCueEnding | null {
  if (game.status !== 'completed') return null;
  if (side === null) return 'game-end';
  const early = gameSessionEarlyEndOf(game, null);
  if (early !== null)
    return early.how === 'timeout' && early.side === side
      ? 'time-expired'
      : 'game-end';
  if (game.outcome === 'draw') return 'draw';
  const winners = gameSessionWinners(game);
  if (winners.length === 0) return 'game-end';
  return winners.includes(side) ? 'win' : lossEnding(game.outcome);
}

export function sessionEndingEvent(game: GameSession): TableCue | null {
  if (game.status !== 'completed') return null;
  const reason = game.outcomeReason || gameSessionOutcomeReason(game.outcome);
  if (reason === 'checkmate') return 'checkmate';
  if (reason === 'stalemate') return 'stalemate';
  return null;
}

const COUNTDOWN_WINDOW_MS = 5000;
const MAX_WARNED_SESSIONS = 64;

function sessionLowOnTimeThresholdMs(minutes: number): number {
  if (minutes <= 2) return 10_000;
  if (minutes <= 5) return 20_000;
  if (minutes <= 15) return 30_000;
  return 60_000;
}

type SessionClockArgs = {
  readonly game: Accessor<GameSession | null>;
  readonly side: Accessor<GameSide | null>;
};

function useSessionLowOnTime(args: SessionClockArgs): void {
  const cues = useGameCuePort();
  const warned = new Set<string>();
  const lowGame = createTimedValue<string | null>(
    (now) => {
      const game = args.game();
      const side = args.side();
      if (!sessionClockActive(game, side) || side === null) return null;
      const left = gameSessionTimeLeft(game, side, now);
      return left > 0 && left <= sessionLowOnTimeThresholdMs(game.minutes)
        ? `${game.id}:${side}`
        : null;
    },
    (value, now) => {
      const game = args.game();
      const side = args.side();
      if (value !== null || !sessionClockActive(game, side) || side === null)
        return null;
      const left = gameSessionTimeLeft(game, side, now);
      const threshold = sessionLowOnTimeThresholdMs(game.minutes);
      return left <= threshold ? null : now + (left - threshold);
    }
  );
  createSteadyEffect(lowGame, (gameId) => {
    if (gameId === null || warned.has(gameId)) return;
    if (warned.size >= MAX_WARNED_SESSIONS) warned.clear();
    warned.add(gameId);
    untrack(() => cues.play('low-on-time'));
  });
}

function useSessionClockCountdown(args: SessionClockArgs): void {
  const cues = useGameCuePort();
  const tick = createTimedValue<{
    readonly key: string;
    readonly sec: number | null;
  }>(
    (now) => {
      const game = args.game();
      const side = args.side();
      if (!sessionClockActive(game, side) || side === null)
        return { key: '', sec: null };
      const left = gameSessionTimeLeft(game, side, now);
      if (left <= 0 || left > COUNTDOWN_WINDOW_MS)
        return { key: '', sec: null };
      const sec = Math.ceil(left / 1000);
      return { key: `${game.id}:${String(game.revision)}:${side}:${sec}`, sec };
    },
    (_value, now) => {
      const game = args.game();
      const side = args.side();
      if (!sessionClockActive(game, side) || side === null) return null;
      const left = gameSessionTimeLeft(game, side, now);
      if (left <= 0) return null;
      if (left > COUNTDOWN_WINDOW_MS) return now + (left - COUNTDOWN_WINDOW_MS);
      const mod = left % 1000;
      return now + (mod === 0 ? 1000 : mod);
    }
  );
  const key = createMemo(() => tick().key);
  createSteadyEffect(key, (currentKey, beforeKey) => {
    if (currentKey === '' || currentKey === beforeKey) return;
    const sec = untrack(() => tick().sec);
    const cue = sec === null ? null : clockCountdownCue(sec);
    if (cue !== null) untrack(() => cues.play(cue));
  });
}

export function useSessionClockCues(args: SessionClockArgs): void {
  useSessionLowOnTime(args);
  useSessionClockCountdown(args);
}

function viewerToMove(
  game: GameSession,
  side: GameSide | null,
  simulated: boolean
): boolean | null {
  const alone = game.sides.some((seat) => game[seat].kind === 'local');
  if (game.status !== 'active' || side === null || simulated || alone)
    return null;
  if (game.standIns.includes(side)) return null;
  return game.awaiting.length > 0
    ? game.awaiting.includes(side)
    : game.turn === side;
}

export function sessionMoment(facts: SessionFacts): GameCueMoment {
  const game = facts.game;
  if (game === null) return IDLE_MOMENT;
  const simulated = facts.simulationPosition !== null;
  return {
    gameId: game.id,
    phase: PHASES[game.status],
    position: facts.simulationPosition ?? game.fen,
    action: simulated ? null : (game.moves.at(-1)?.uci ?? null),
    watching: facts.side === null,
    viewerToMove: viewerToMove(game, facts.side, simulated),
    ending: sessionEnding(game, facts.side),
    endingEvent: sessionEndingEvent(game),
    drawOffered: facts.drawToAnswer,
    rematchOffered: facts.rematchToAnswer,
    opponentAway: facts.opponentAway,
    watchers: facts.watchers,
  };
}

export function useSessionCues(
  model: GameSessionScreenModel,
  watchers: Accessor<number>
) {
  useSessionClockCues({
    game: model.current,
    side: () => {
      const game = model.current();
      return game && model.mySide() !== null
        ? gameSessionPlayingSide(game, model.myId())
        : null;
    },
  });
  const [sample, setSample] = createSignal<GameCueMoment>();
  const arrival = useGameCues(
    createMemo(() =>
      sessionMoment({
        game: model.current(),
        side: model.mySide(),
        simulationPosition: model.simulation.active()
          ? model.simulation.position()
          : null,
        drawToAnswer: gameSessionDrawToAnswer(model),
        rematchToAnswer: model.aftermath.rematch()?.state === 'answer',
        opponentAway: awayOpponent(model, 'presence') !== null,
        watchers: watchers(),
      })
    ),
    (now, cues) => {
      if (
        model.simulation.active() &&
        cues.some(
          (cue) =>
            cue === 'serve' ||
            cue === 'point' ||
            cue === 'crash' ||
            cue === 'bounce-paddle'
        )
      )
        setSample(now);
    }
  );
  const position = () => {
    const game = model.current();
    const shown = sample();
    return model.simulation.active() && shown && shown.gameId === game?.id
      ? shown.position
      : game?.fen;
  };
  return { arrival, position };
}
