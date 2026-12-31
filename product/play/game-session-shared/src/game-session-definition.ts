import {
  findPositionRules,
  positionReaders,
} from '@platform/turn-game-shared/game-capabilities';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { GameDefinition } from '@product/spaces-shared/game';
import { createGameSessionAvailabilityChange } from './game-session-availability';
import { gameSessionCmdNs, gameSessionEvtNs } from './game-session-commands';
import { gameSessionCommitmentAudience } from './game-session-commitments';
import {
  gameSessionEffects,
  localGameSessionEffects,
} from './game-session-effects';
import { gameSessionFeedProjector } from './game-session-feed';
import { gameSessionHandsAudience } from './game-session-hands';
import {
  prepareLocalGameSessionCommand,
  startScheduledBot,
} from './game-session-local';
import { gameSessionCommandPermission } from './game-session-permissions';
import { gameSessionGroupedSaves } from './game-session-progress';
import {
  createGameSessionCommandRouter,
  gameSessionEventReducer,
  gameSessionInitialAttrs,
} from './game-session-router';
import { gameSessionSetupAudience } from './game-session-setup';
import { reactGameSessionToSpaceEvent } from './game-session-space-events';
import { gameSessionStandInEffects } from './game-session-stand-in';
import { GameSessionsAttr } from './game-session-state';

function audienceOf(rules: TurnGames): Pick<GameDefinition, 'audience'> {
  const isPrivate = positionReaders(rules.games).some(
    (g) =>
      g.setup !== undefined ||
      rules.turnsForPosition(g.initial())?.hands !== undefined
  );
  if (!isPrivate) return {};
  return {
    audience: (event) =>
      gameSessionSetupAudience(event) ??
      gameSessionHandsAudience(event) ??
      gameSessionCommitmentAudience(event),
  };
}

export function withGameSessions(
  game: GameDefinition,
  rules: TurnGames
): GameDefinition {
  return {
    ...game,
    ...audienceOf(rules),
    groupedSaves: gameSessionGroupedSaves,
    availabilityChange: createGameSessionAvailabilityChange(rules),
    startScheduledCommand: (state, payload, turn) =>
      startScheduledBot(state, payload, turn, rules),
    prepareLocalCommand: (state, payload, at, random) =>
      prepareLocalGameSessionCommand(state, payload, { at, random }, rules),
    recoverLocalEffects: (state) =>
      localGameSessionEffects(GameSessionsAttr.from(state).current, rules),
    recoverEffects: (state) => [
      ...game.recoverEffects(state),
      ...gameSessionEffects(GameSessionsAttr.from(state).current, rules),
      ...gameSessionStandInEffects(
        state,
        GameSessionsAttr.from(state).current,
        rules
      ),
    ],
    reactToSpaceEvent: (state, ctx, event) =>
      reactGameSessionToSpaceEvent(state, ctx, event, rules),
    holdsSpace: (state) => {
      const game = GameSessionsAttr.from(state).current;
      if (game?.status !== 'active') return null;
      const known = findPositionRules(rules, game.fen);
      return { game: known?.id ?? null, screen: game.mode };
    },
    permissionForCommand: gameSessionCommandPermission,
    feed: gameSessionFeedProjector,
    commandRouters: [
      ...game.commandRouters,
      {
        namespace: gameSessionCmdNs,
        router: createGameSessionCommandRouter(rules),
      },
    ],
    eventRouters: [
      ...game.eventRouters,
      { namespace: gameSessionEvtNs, router: gameSessionEventReducer },
    ],
    initialState: () => ({
      ...game.initialState?.(),
      ...gameSessionInitialAttrs(),
    }),
  };
}
