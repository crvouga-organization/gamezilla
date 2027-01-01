import type {
  GameNoticeText,
  GameSide,
} from '@platform/turn-game-shared/game-rules';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  DRAWN_BY_ABSENCE,
  EVERYONE_LEFT,
  STAYED_AWAY,
} from '@product/game-matchmaking-shared/match-presence';
import type { MultiplayerNoticeResult } from '@product/game-matchmaking-shared/multiplayer-notices';

type EndedGame = Pick<MultiplayerGame, 'reason' | 'white_ms'> &
  Partial<Pick<MultiplayerGame, 'black_ms' | 'red_ms' | 'blue_ms'>>;

export function flaggedSide(game: EndedGame): GameSide | null {
  if (
    game.reason !== 'timeout' &&
    game.reason !== 'timeout vs insufficient material'
  )
    return null;
  return (
    (['white', 'black', 'red', 'blue'] as const).find(
      (side) => game[`${side}_ms`] === 0
    ) ?? 'black'
  );
}

const REASONS: Readonly<Record<string, string>> = {
  resignation: 'By resignation.',
  'participant withdrew': 'A player left the round.',
  agreement: 'Drawn by agreement.',
  [EVERYONE_LEFT]: 'Everyone else left.',
  [STAYED_AWAY]: 'The other player stayed away.',
  [DRAWN_BY_ABSENCE]: 'Drawn because a player stayed away.',
  'first move missed': "The first move wasn't made in time.",
  'account deletion': 'An account was deleted.',
};

export function resultReasonText(
  game: EndedGame,
  text: GameNoticeText | undefined
): string | undefined {
  const flagged = flaggedSide(game);
  if (flagged !== null) {
    const side = text?.side(flagged) ?? 'A player';
    return game.reason === 'timeout'
      ? `${side} ran out of time.`
      : (text?.timeoutDraw?.(flagged) ??
          `${side} ran out of time, but the other side cannot win.`);
  }
  return game.reason === null
    ? undefined
    : (REASONS[game.reason] ?? text?.ending(game.reason));
}

export function resultNoticeTitle(
  result: MultiplayerNoticeResult,
  opponent: string
): string {
  if (result === 'won') return `You won your daily game against ${opponent}`;
  if (result === 'lost') return `You lost your daily game against ${opponent}`;
  if (result === 'drawn') return `Your daily game against ${opponent} is drawn`;
  return `Your daily game against ${opponent} was aborted`;
}

export function turnNoticeTitle(opponent: string): string {
  return `It's your turn in your daily game against ${opponent}`;
}

export function turnReminderTitle(opponent: string): string {
  return `Turn reminder for your daily game against ${opponent}`;
}
