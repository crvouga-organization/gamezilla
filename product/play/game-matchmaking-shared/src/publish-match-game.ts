import { Outbox } from '@pkgs/outbox-shared-ts/outbox';
import type { OutboxSendCtx } from '@pkgs/outbox-shared-ts/types';
import type { MultiplayerGame } from './game-state';
import { MultiplayerGameChanged, matchRoomGameSchema } from './match-room';

const publishedGameSchema = matchRoomGameSchema.omit({
  turn_times: true,
  record_revision: true,
});

export async function publishMatchGame(
  ctx: OutboxSendCtx,
  game: MultiplayerGame
): Promise<void> {
  await new Outbox(ctx).send({
    id: ctx.env.createId(),
    message: MultiplayerGameChanged(publishedGameSchema.parse(game)),
  });
}
