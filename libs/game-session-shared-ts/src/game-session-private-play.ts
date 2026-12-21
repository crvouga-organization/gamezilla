import type { GameCommandContext } from '@libs/spaces-shared-ts/game';
import type { Message } from '@pkgs/message-shared-ts/message';
import type { HandleResult, RoomState } from '@pkgs/room-root-shared-ts/types';
import type {
  PrivateSetupRules,
  TurnGames,
} from '@pkgs/turn-game-shared-ts/game-rules';
import type { GameSessionChoice } from './game-session-choice';
import {
  playGameSessionChoice,
  playGameSessionMove,
} from './game-session-play';
import { changedGameSessions, refuseGameSession } from './game-session-result';
import {
  gameSessionSetupChosen,
  gameSessionSetupRules,
  gameSessionSetups,
} from './game-session-setup';
import type { GameSession } from './game-session-state';
import {
  GameSessionsAttr,
  gameSessionAwaitingSetup,
  gameSessionPersonSide,
  gameSessionSetupReadySides,
} from './game-session-state';

type Decision = {
  readonly state: RoomState;
  readonly ctx: GameCommandContext;
  readonly game: GameSession;
  readonly rules: TurnGames;
};

function changed(
  decision: Decision,
  current: GameSession,
  setups: readonly Message[]
): HandleResult {
  return changedGameSessions(
    { ...GameSessionsAttr.from(decision.state), current },
    decision.ctx,
    decision.rules,
    { privately: setups }
  );
}

function chooseSetup(
  decision: Decision,
  setup: PrivateSetupRules,
  choice: Extract<GameSessionChoice, { operation: 'setup' }>
): HandleResult {
  const { game, ctx } = decision;
  if (game.status !== 'active' || game.setupReady === undefined)
    return refuseGameSession('not started');
  const side = gameSessionPersonSide(game, ctx.identity);
  if (side === null) return refuseGameSession('not a participant');
  const ready = gameSessionSetupReadySides(game);
  if (ready.includes(side))
    return refuseGameSession('your setup is already chosen');
  const accepted = setup.accept(choice.setup, game.fen);
  if (accepted === null) return refuseGameSession('the setup is not complete');
  const setupReady = game.sides.filter((s) => s === side || ready.includes(s));
  const next: GameSession = {
    ...game,
    setupReady,
    turnStartedAt:
      setupReady.length === game.sides.length
        ? Math.floor(ctx.ts)
        : game.turnStartedAt,
  };
  return changed(decision, next, [
    gameSessionSetupChosen(game, side, accepted),
  ]);
}

function start(
  decision: Decision,
  setup: PrivateSetupRules,
  choice: GameSessionChoice
): HandleResult | null {
  const { game, ctx, rules } = decision;
  if (game.status !== 'configuring' || !ctx.authority) return null;
  const started = playGameSessionChoice(
    game,
    choice,
    { actor: ctx.identity, now: ctx.ts },
    rules
  );
  if (started === null) return null;
  return changed(
    decision,
    started,
    game.sides
      .filter((side) => game[side].kind === 'bot')
      .map((side) =>
        gameSessionSetupChosen(game, side, setup.random(ctx.random, game.fen))
      )
  );
}

export function publicGameSessionMove(args: {
  readonly state: RoomState;
  readonly game: GameSession;
  readonly proposal: string;
  readonly rules: TurnGames;
  readonly random?: () => number;
}): string | null {
  const { state, game, proposal, rules, random } = args;
  const setup = gameSessionSetupRules(game, rules);
  if (setup === undefined) return proposal;
  const setups = gameSessionSetups(state, game);
  return setups === null
    ? null
    : setup.resolve(game.fen, proposal, setups, {
        review: 'reveal-on-victory',
        ...(random === undefined ? {} : { random }),
      });
}

function move(
  decision: Decision,
  choice: Extract<GameSessionChoice, { operation: 'move' }>
): HandleResult {
  const { game, ctx, rules, state } = decision;
  const setup = gameSessionSetupRules(game, rules);
  if (game.status !== 'active') return refuseGameSession('move is illegal');
  if (gameSessionAwaitingSetup(game))
    return refuseGameSession('every side chooses a setup first');
  const allowed =
    setup?.canPropose !== undefined
      ? setup.canPropose(game.fen, choice.uci)
      : (rules.turnsForPosition(game.fen)?.legal(game.fen) ?? []).includes(
          choice.uci
        );
  if (!allowed) {
    const reason = setup?.rejection?.(game.fen, choice.uci);
    return refuseGameSession(reason ?? 'move is illegal');
  }
  if (!ctx.authority) return { ok: true, events: [] };
  const action = publicGameSessionMove({
    state,
    game,
    proposal: choice.uci,
    rules,
    random: ctx.random,
  });
  if (action === null) return refuseGameSession('move is illegal');
  const next = playGameSessionMove(game, action, ctx.ts, rules);
  return next === null
    ? refuseGameSession('move is illegal')
    : changed(decision, next, []);
}

export function privateSetupChoice(
  decision: Decision,
  choice: GameSessionChoice
): HandleResult | null {
  const setup = gameSessionSetupRules(decision.game, decision.rules);
  if (setup === undefined)
    return choice.operation === 'setup'
      ? refuseGameSession('the game has no setup')
      : null;
  if (choice.operation === 'setup') return chooseSetup(decision, setup, choice);
  if (choice.operation === 'start') return start(decision, setup, choice);
  if (choice.operation === 'move') return move(decision, choice);
  return null;
}
