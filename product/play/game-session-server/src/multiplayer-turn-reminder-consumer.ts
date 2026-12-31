import { defineOutboxConsumer } from '@platform/outbox-shared/define-consumer';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import {
  clockLeftMs,
  clockLowOnTime,
  sideToMove,
} from '@product/game-matchmaking-shared/multiplayer-clock';
import {
  MultiplayerTurnReminderDue,
  multiplayerNotices,
} from '@product/game-matchmaking-shared/multiplayer-notices';
import { Notifications } from '@product/notifications-server/notifications-service';
import { ProfileReadRepository } from '@product/profile-shared/read-profile';
import { timeLeftText } from './multiplayer-notice-text';
import { noticeOpponent, sendTurnNotice } from './multiplayer-turn-notice';

export function createMultiplayerTurnReminderConsumer(rules: TurnGames) {
  return defineOutboxConsumer({
    id: 'chess.multiplayer-turn-reminder',
    delivery: 'unshared',
    on: MultiplayerTurnReminderDue,
    async handler({ tx, clock, createId }, payload) {
      const game = await new MultiplayerGameRepository(tx).byId(payload.gameId);
      if (game === null || game.revision !== payload.revision) return;
      const side = sideToMove(game);
      const nowMs = clock.now();
      const leftMs = clockLeftMs(game, side, nowMs);
      if (leftMs === 0 || !clockLowOnTime(game, side, nowMs)) return;
      const person = multiplayerNotices(game).find((p) => p.turn);
      if (person === undefined) return;
      const profiles = new ProfileReadRepository(tx);
      if ((await profiles.readCardById(person.userId)) === null) return;
      await sendTurnNotice(
        {
          tx,
          notifications: new Notifications({ tx, clock, createId }),
          game,
          gameType: rules.forPosition(game.fen).id,
          person,
          opponent: await noticeOpponent(profiles, person),
        },
        timeLeftText(leftMs)
      );
      return { notifyUserIds: [person.userId] };
    },
  });
}
