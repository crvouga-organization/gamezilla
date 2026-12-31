import { t } from '@lingui/core/macro';
import type { GamePlayerName } from '@platform/turn-game-shared/game-frame';
import type { GamePresentation } from '@platform/turn-game-shared/game-presentation';
import type { BotDifficulty } from '@platform/turn-game-shared/game-rules';
import { soloGameSession } from '@product/game-session-shared/game-session-local';
import {
  gameSessionOutcomeReason,
  gameSessionWinners,
} from '@product/game-session-shared/game-session-outcome';
import type {
  GameSession,
  GameSessionSide,
} from '@product/game-session-shared/game-session-state';
import {
  gameSessionAwaitingSetup,
  gameSessionCommitting,
  gameSessionSetupReadySides,
  gameSessionSharesBoard,
  gameSessionStartable,
} from '@product/game-session-shared/game-session-state';
import { gameSessionTimeLeft } from '@product/game-session-shared/game-session-times';
import type { NextActor } from '@product/game-ui-client/game-command';
import { useModeration } from '@product/moderation-client/moderation-context';
import { usernameText } from '@product/moderation-shared/display';
import type { AppModeration } from '@product/moderation-shared/policy';
import type { UserWritten } from '@product/moderation-shared/user-written';
import { useProfileUsername } from '@product/profile-client/use-profile-column';
import {
  useGamePresentation,
  useTurnGames,
} from '@product/turn-game-client/turn-games-context';
import { useGameSideLabel } from '@product/turn-game-client/use-game-side-label';
import { type Accessor, createMemo } from 'solid-js';
import { rulesDrawDetail } from './draw-detail';
import type {
  FrameClock,
  FrameConnection,
  FrameStatus,
} from './game-frame-view-types';
import { drawnDescription } from './game-record-label';
import { botName } from './game-session-bot-name';
import { useBotLevel } from './game-session-person';
import { sideRecord } from './game-session-side-record';
import { createServerTimedValue } from './server-time';
import { sideNames } from './side-names';
import type {
  GameSessionFrameModel,
  GameSessionScreenModel,
} from './use-game-session-screen';

function shownName(
  moderation: AppModeration,
  username: UserWritten<'username'> | null,
  profileId: string
): string | null {
  const text = usernameText(moderation, username, profileId);
  return text.length > 0 ? text : null;
}

function participantName(
  game: GameSession,
  side: GameSessionSide,
  name: string | null,
  level: BotDifficulty | undefined
): string {
  switch (game[side].kind) {
    case 'person':
      return name ?? t`Person`;
    case 'invitation':
      return t`Invited person: ${name ?? t`Person`}`;
    case 'bot':
      return botName(level);
    case 'local':
      return t`Player on this device`;
    case 'open':
      return t`Open place`;
    case 'closed':
      return t`Closed place`;
  }
}

function realTimeDescription(
  game: GameSession,
  presentation: GamePresentation,
  viewer: GameSessionSide | null,
  nameOf: GamePlayerName
): string {
  if (game.execution?.phase === 'paused')
    return t`Paused while a player returns.`;
  return (
    presentation.frame.turnStatus(game.fen, viewer, game.committed, nameOf) ??
    t`Game in progress.`
  );
}

function secretChoiceDescription(
  game: GameSession,
  viewer: GameSessionSide | null
): string {
  const chosen = game.committed.length;
  const total = game.awaiting.length + chosen;
  return viewer !== null &&
    game.awaiting.includes(viewer) &&
    !game.standIns.includes(viewer)
    ? t`Secret choices: ${chosen} of ${total} made. Make yours on the board.`
    : t`Secret choices: ${chosen} of ${total} made.`;
}

function activeGameDescription(
  game: GameSession,
  presentation: GamePresentation,
  viewer: GameSessionSide | null,
  nameOf: GamePlayerName
): string {
  if (gameSessionAwaitingSetup(game))
    return t`The players are choosing their private setups.`;
  if (game.awaiting.length > 0) return secretChoiceDescription(game, viewer);
  if (game.execution !== undefined)
    return realTimeDescription(game, presentation, viewer, nameOf);
  const player = presentation.sideLabel(game.turn);
  if (gameSessionSharesBoard(game)) {
    const detail = presentation.frame.turnStatus(
      game.fen,
      game.turn,
      game.committed,
      nameOf
    );
    return detail ? t`${player} to move. ${detail}` : t`${player} to move.`;
  }
  if (game.standIns.includes(game.turn))
    return t`${player} to move, played by a stand-in bot.`;
  return (
    presentation.frame.turnStatus(game.fen, viewer, game.committed, nameOf) ??
    t`${player} to move.`
  );
}

function finishedGameDescription(
  game: GameSession,
  presentation: GamePresentation
): string {
  if (game.status === 'cancelled') return t`Game cancelled.`;
  if (game.outcome === 'draw')
    return (
      rulesDrawDetail(game.fen, game.outcomeReason, presentation) ??
      drawnDescription(game.outcomeReason)
    );
  return completedGameDescription(game, presentation);
}

function gameStateDescription(
  game: GameSession,
  presentation: GamePresentation,
  viewer: GameSessionSide | null,
  nameOf: GamePlayerName
): string {
  if (game.status === 'cancelled' || game.status === 'completed')
    return finishedGameDescription(game, presentation);
  if (game.status === 'active')
    return activeGameDescription(game, presentation, viewer, nameOf);
  return gameSessionStartable(game)
    ? t`Ready to start.`
    : t`Waiting for participants and readiness.`;
}

function useSeatName(
  model: GameSessionFrameModel,
  side: GameSessionSide
): () => string {
  const person = () => model.current()?.[side].person ?? '';
  const name = useProfileUsername(person);
  const moderation = useModeration();
  const level = useBotLevel({ model, side });
  return () => {
    const game = model.current();
    if (game === null || name.isLoading()) return '';
    return participantName(
      game,
      side,
      shownName(moderation(), name.value(), person()),
      level()
    );
  };
}

export function useSeatNames(
  model: GameSessionFrameModel
): Readonly<Record<GameSessionSide, () => string>> {
  return sideRecord((side) => useSeatName(model, side));
}

function useLineupDescription(model: GameSessionFrameModel): () => string {
  const gameSideLabel = useGameSideLabel();
  const names = useSeatNames(model);
  return createMemo(() => {
    const game = model.current();
    return game === null
      ? ''
      : game.sides
          .map((side) => `${gameSideLabel(game.fen, side)}: ${names[side]()}.`)
          .join(' ');
  });
}

function completedGameDescription(
  game: GameSession,
  presentation: GamePresentation
): string {
  const winners = gameSessionWinners(game);
  const reason = game.outcome.includes('resignation')
    ? t`resignation`
    : game.outcome.includes('time')
      ? t`time`
      : game.outcome.includes('stayed away')
        ? t`opponent staying away`
        : presentation.endingLabel(gameSessionOutcomeReason(game.outcome));
  if (winners.length > 1) {
    const names = sideNames(winners.map(presentation.sideLabel));
    return t`${names} win by ${reason}.`;
  }
  const winner = presentation.sideLabel(winners[0] ?? 'white');
  return t`${winner} wins by ${reason}.`;
}

function clockLabel(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function secondsLeft(
  game: GameSession | null,
  side: GameSessionSide,
  now: number
): number {
  if (game === null || game.minutes <= 0 || !game.sides.includes(side))
    return 0;
  return game.status === 'configuring'
    ? game.minutes * 60
    : Math.ceil(gameSessionTimeLeft(game, side, now) / 1000);
}

export function sessionClockActive(
  game: GameSession | null,
  side: GameSessionSide | null
): game is GameSession {
  return (
    game !== null &&
    side !== null &&
    game.status === 'active' &&
    game.minutes > 0 &&
    game.turn === side &&
    game.turnStartedAt !== null &&
    !gameSessionCommitting(game) &&
    !gameSessionAwaitingSetup(game)
  );
}

export function useSideClock(
  model: Pick<GameSessionScreenModel, 'current'>,
  side: GameSessionSide
): Accessor<FrameClock | null> {
  const rules = useTurnGames();
  const seconds = createServerTimedValue(
    (now) => secondsLeft(model.current(), side, now),
    (left, now) => {
      const game = model.current();
      return left > 0 && sessionClockActive(game, side)
        ? now + gameSessionTimeLeft(game, side, now) - (left - 1) * 1000
        : null;
    },
    () => !soloGameSession(model.current(), rules)
  );
  return () => {
    const game = model.current();
    if (game === null || game.minutes <= 0) return null;
    return {
      value: clockLabel(seconds()),
      active: sessionClockActive(game, side),
    };
  };
}

export function useSideClocks(
  model: GameSessionScreenModel
): Readonly<Record<GameSessionSide, Accessor<FrameClock | null>>> {
  return sideRecord((side) => useSideClock(model, side));
}

function plainTurnLine(
  game: GameSession,
  presentation: GamePresentation,
  viewer: GameSessionSide | null,
  nameOf: GamePlayerName
): boolean {
  return (
    game.status === 'active' &&
    !gameSessionAwaitingSetup(game) &&
    game.awaiting.length === 0 &&
    game.execution?.phase !== 'paused' &&
    !game.standIns.includes(game.turn) &&
    presentation.frame.turnStatus(game.fen, viewer, game.committed, nameOf) ===
      null
  );
}

export function useFrameStatus(
  model: GameSessionFrameModel
): Accessor<FrameStatus | null> {
  const lineup = useLineupDescription(model);
  const names = useSeatNames(model);
  const nameOf: GamePlayerName = (side) => names[side]() || null;
  const presentation = useGamePresentation();
  return createMemo(() => {
    const game = model.current();
    if (game === null) return null;
    const plainTurn = plainTurnLine(
      game,
      presentation(game.fen),
      model.mySide(),
      nameOf
    );
    const turnOffline =
      plainTurn &&
      game.turn === model.mySide() &&
      frameConnection(model) === 'needed';
    return {
      lineup: lineup(),
      description: turnOffline
        ? t`Your move, once you are back online.`
        : gameStateDescription(
            game,
            presentation(game.fen),
            model.mySide(),
            nameOf
          ),
      plainTurn: plainTurn && !turnOffline,
      actor: frameViewerHeld(model) ? 'none' : nextActor(game, model.mySide()),
      ready: game.status === 'configuring' && gameSessionStartable(game),
      sending: model.submitting(),
      minutes: game.minutes,
      increment: game.increment,
      target: presentation(game.fen).frame.target?.(game.fen),
      variant: presentation(game.fen).frame.variant?.(game.fen),
    };
  });
}

export function frameConnection(
  model: Pick<GameSessionScreenModel, 'connected' | 'waiting' | 'canSubmit'>
): FrameConnection {
  if (model.connected()) return 'online';
  if (model.waiting()) return 'waiting';
  return model.canSubmit() ? 'offline-local' : 'needed';
}

export function frameViewerHeld(
  model: Pick<
    GameSessionScreenModel,
    'submitting' | 'connected' | 'waiting' | 'canSubmit'
  >
): boolean {
  if (model.submitting()) return true;
  const connection = frameConnection(model);
  return connection === 'needed' || connection === 'waiting';
}

function setupActor(game: GameSession, mySide: GameSessionSide): NextActor {
  return gameSessionSetupReadySides(game).includes(mySide)
    ? 'opponent'
    : 'viewer';
}

function nextActor(
  game: GameSession,
  mySide: GameSessionSide | null
): NextActor {
  if (game.status !== 'active' || mySide === null) return 'none';
  if (gameSessionAwaitingSetup(game)) return setupActor(game, mySide);
  if (game[game.turn].kind === 'local' && game.execution === undefined)
    return 'viewer';
  const mine =
    game.awaiting.length > 0
      ? game.awaiting.includes(mySide)
      : game.turn === mySide;
  if (mine && game.standIns.includes(mySide)) return 'none';
  return mine ? 'viewer' : 'opponent';
}

export function usePersonName(person: () => string): () => string {
  const name = useProfileUsername(person);
  const moderation = useModeration();
  return () => {
    if (name.isLoading()) return '';
    return shownName(moderation(), name.value(), person()) ?? '';
  };
}
