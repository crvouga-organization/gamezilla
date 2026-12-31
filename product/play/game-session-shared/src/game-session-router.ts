import { createAttrNamespace } from '@platform/attribute-shared/attribute';
import { createMessageRouter } from '@platform/message-shared/router';
import type { HandleResult, RoomState } from '@platform/room-shared/types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { GAME_PLATFORM_NAMESPACE } from '@product/game-matchmaking-shared/durable-names';
import type { GameCommandContext } from '@product/spaces-shared/game';
import * as z from 'zod';
import {
  GameSessionAbsenceAttr,
  resetClaimPausesAtKickoff,
} from './game-session-absence';
import { GameSessionAvailableAttr } from './game-session-availability';
import {
  ChangeGameSession,
  ChangeLocalGameSession,
  type ChangeLocalGameSessionPayload,
  EndGameSessionOnTime,
  EndLocalGameSessionOnTime,
  GameSessionAbsencePaused,
  GameSessionAvailabilityChanged,
  GameSessionProgressed,
  GameSessionsChanged,
  gameSessionCmdNs,
  gameSessionEvtNs,
  PlayGameSessionBot,
  StandInGameSession,
} from './game-session-commands';
import {
  GameSessionCommitmentChosen,
  GameSessionCommitmentsAttr,
  keptGameSessionCommitments,
  reduceGameSessionCommitment,
} from './game-session-commitments';
import {
  handleGameSessionChoice,
  handleGameSessionWake,
  prepareTournamentGame,
} from './game-session-handler';
import {
  GameSessionHandShown,
  GameSessionHandsAttr,
  GameSessionHiddenDealt,
  gameSessionHandsRules,
  gameSessionHidden,
  keptGameSessionHands,
  reduceGameSessionHand,
  reduceGameSessionHidden,
} from './game-session-hands';
import { localGameSessionChoiceAllowed } from './game-session-local';
import {
  compactGameSessionResult,
  preservesSessionHistory,
  progressedGameSessions,
} from './game-session-progress';
import {
  GameSessionRematchAttr,
  GameSessionRematchChanged,
  keptGameSessionRematch,
} from './game-session-rematch';
import { refuseGameSession } from './game-session-result';
import {
  GameSessionSetupChosen,
  GameSessionSetupsAttr,
  keptGameSessionSetups,
  reduceGameSessionSetup,
} from './game-session-setup';
import {
  handleGameSessionStandIn,
  withStandInEffects,
} from './game-session-stand-in';
import {
  EMPTY_GAME_SESSIONS,
  type GameSessions,
  GameSessionsAttr,
} from './game-session-state';
import { trackTurn } from './game-session-times';
import {
  GameSessionWithdrew,
  reduceGameSessionWithdrawal,
} from './game-session-withdrawal';
import {
  ChangeTournament,
  handleTournament,
  reduceTournament,
  TournamentChanged,
  type TournamentRequest,
} from './space-tournament';

const noticeSchema = z
  .object({ commandId: z.string(), reason: z.string() })
  .strict();
const ns = createAttrNamespace(GAME_PLATFORM_NAMESPACE, 'custom');
export const GameSessionNoticeAttr = ns.json('notice', (v) =>
  v === undefined ? { commandId: '', reason: '' } : noticeSchema.parse(v)
);

function soloChoiceContext(
  state: RoomState,
  ctx: GameCommandContext,
  payload: ChangeLocalGameSessionPayload,
  rules: TurnGames
): GameCommandContext {
  const at = { ...ctx, ts: Math.min(ctx.ts, payload.at) };
  const game = GameSessionsAttr.from(state).current;
  if (game === null || gameSessionHandsRules(game, rules) === undefined)
    return at;
  const draws = [...(payload.draws ?? [])];
  const dealt = gameSessionHidden(state, game) !== null;
  if (!dealt && payload.draws === undefined) return at;
  return {
    ...at,
    authority: true,
    random: () => draws.shift() ?? ctx.random(),
  };
}

function settledResult(
  state: RoomState,
  result: HandleResult,
  rules: TurnGames
): HandleResult {
  return compactGameSessionResult(
    state,
    withStandInEffects(state, result, rules)
  );
}

function localChoiceResult(
  state: RoomState,
  ctx: GameCommandContext,
  payload: ChangeLocalGameSessionPayload,
  rules: TurnGames
): HandleResult {
  if (
    !localGameSessionChoiceAllowed(
      GameSessionsAttr.from(state).current,
      payload.choice,
      rules
    )
  )
    return refuseGameSession('connection needed');
  return compactGameSessionResult(
    state,
    handleGameSessionChoice(
      state,
      soloChoiceContext(state, ctx, payload, rules),
      payload.choice,
      rules
    )
  );
}

function tournamentDecision(
  state: RoomState,
  ctx: GameCommandContext,
  choice: TournamentRequest,
  rules: TurnGames
) {
  if (choice.operation === 'pair')
    return settledResult(
      state,
      prepareTournamentGame(state, ctx, choice, rules),
      rules
    );
  return handleTournament(state, ctx, choice, rules);
}

export function createGameSessionCommandRouter(rules: TurnGames) {
  const settled = (state: RoomState, result: HandleResult) =>
    settledResult(state, result, rules);

  return createMessageRouter<RoomState, GameCommandContext, HandleResult>(
    gameSessionCmdNs
  )
    .on(ChangeTournament, (state, ctx, command) =>
      tournamentDecision(state, ctx, command.payload, rules)
    )
    .on(ChangeGameSession, (state, ctx, command) =>
      settled(
        state,
        handleGameSessionChoice(state, ctx, command.payload, rules)
      )
    )
    .on(ChangeLocalGameSession, (state, ctx, command) =>
      localChoiceResult(state, ctx, command.payload, rules)
    )
    .on(PlayGameSessionBot, (state, ctx, command) =>
      settled(
        state,
        handleGameSessionWake(
          state,
          ctx,
          { wake: command.payload, bot: true },
          rules
        )
      )
    )
    .on(EndLocalGameSessionOnTime, (state, ctx, command) =>
      compactGameSessionResult(
        state,
        handleGameSessionWake(
          state,
          ctx,
          { wake: command.payload, bot: false },
          rules
        )
      )
    )
    .on(EndGameSessionOnTime, (state, ctx, command) =>
      settled(
        state,
        handleGameSessionWake(
          state,
          ctx,
          { wake: command.payload, bot: false },
          rules
        )
      )
    )
    .on(StandInGameSession, (state, ctx, command) =>
      settled(
        state,
        handleGameSessionStandIn(state, ctx, command.payload, rules)
      )
    );
}

function withGameSessions(
  state: RoomState,
  games: GameSessions,
  answer: { readonly commandId: string; readonly reason: string }
): RoomState {
  if (!preservesSessionHistory(GameSessionsAttr.from(state), games))
    return state;
  return keptCommitmentsAndHands(
    keptGameSessionRematch(
      keptGameSessionSetups(
        {
          ...state,
          ...GameSessionsAttr(games),
          ...resetClaimPausesAtKickoff(state, games.current),
          ...trackTurn(state, games.current),
          ...GameSessionNoticeAttr({
            commandId: answer.commandId,
            reason: answer.reason,
          }),
        },
        games
      ),
      games.current
    ),
    games
  );
}

function keptCommitmentsAndHands(
  state: RoomState,
  games: Parameters<typeof keptGameSessionHands>[1]
): RoomState {
  return keptGameSessionCommitments(keptGameSessionHands(state, games), games);
}

export const gameSessionEventReducer = createMessageRouter<
  RoomState,
  void,
  RoomState
>(gameSessionEvtNs)
  .on(TournamentChanged, (state, _ctx, event) =>
    reduceTournament(state, event.payload)
  )
  .on(GameSessionsChanged, (state, _ctx, event) =>
    withGameSessions(state, event.payload.games, event.payload)
  )
  .on(GameSessionProgressed, (state, _ctx, event) =>
    withGameSessions(
      state,
      progressedGameSessions(GameSessionsAttr.from(state), event.payload),
      event.payload
    )
  )
  .on(GameSessionSetupChosen, (state, _ctx, event) =>
    reduceGameSessionSetup(state, event.payload)
  )
  .on(GameSessionHiddenDealt, (state, _ctx, event) =>
    reduceGameSessionHidden(state, event.payload)
  )
  .on(GameSessionHandShown, (state, _ctx, event) =>
    reduceGameSessionHand(state, event.payload)
  )
  .on(GameSessionCommitmentChosen, (state, _ctx, event) =>
    reduceGameSessionCommitment(state, event.payload)
  )
  .on(GameSessionRematchChanged, (state, _ctx, event) => ({
    ...state,
    ...GameSessionRematchAttr(event.payload),
  }))
  .on(GameSessionWithdrew, (state, _ctx, event) =>
    reduceGameSessionWithdrawal(state, event.payload)
  )
  .on(GameSessionAvailabilityChanged, (state, _ctx, event) => ({
    ...state,
    ...GameSessionAvailableAttr(event.payload.available),
    ...GameSessionAbsenceAttr(event.payload.absence),
  }))
  .on(GameSessionAbsencePaused, (state, _ctx, event) => ({
    ...state,
    ...GameSessionAbsenceAttr(event.payload.absence),
  }));

export function gameSessionInitialAttrs(): RoomState {
  return {
    ...GameSessionsAttr(EMPTY_GAME_SESSIONS),
    ...GameSessionNoticeAttr({ commandId: '', reason: '' }),
    ...GameSessionSetupsAttr({}),
    ...GameSessionHandsAttr({}),
    ...GameSessionCommitmentsAttr({}),
  };
}
