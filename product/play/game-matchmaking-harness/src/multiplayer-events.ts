import type { MatchFormation } from '@platform/matchmaking-sql-shared/match-pass';
import sql from '@platform/sql-shared/sql';
import { MutationError } from '@platform/sync-engine-shared/mutations-types';
import { acceptGameMatch } from '@product/game-matchmaking-shared/match-handoff';
import {
  OpponentRequested,
  OpponentRetryDue,
} from '@product/game-matchmaking-shared/opponent-requested';
import { authorizeAppMutation } from '@product/permissions-shared/authorize-app-mutation';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { multiplayerClient } from './multiplayer-client';
import type { MultiplayerCommand } from './multiplayer-commands';
import { sendMultiplayerCommand } from './multiplayer-commands';
import {
  multiplayerFixture,
  multiplayerTransaction,
} from './multiplayer-fixtures-core';
import { chooseKnownSetups } from './multiplayer-setups';
import { multiplayerSpaceId } from './multiplayer-spaces';
import { present } from './present-value';

export const controlledMultiplayerCommand = scenarioAction({
  name: 'controlledMultiplayerCommand',
  act: async (s, actor: string, command: MultiplayerCommand) => {
    const { env, engine } = await multiplayerClient(s, actor);
    if (!engine.status.getSnapshot().online) {
      await Promise.resolve(sendMultiplayerCommand.act(s, actor, command));
      return;
    }
    const session = env
      .createAuthClient(env.server)
      .session.getSnapshot().session;
    if (session === null) return;
    const app = s.harness.composition.app;
    const mutation = (await app.mutations())[command.name];
    if (mutation === undefined || mutation.execution === 'server')
      throw new Error(`Unknown command ${command.name}`);
    const parsed = await mutation.args['~standard'].validate({
      spaceId: (await multiplayerSpaceId(s, actor)) ?? 'no-space',
      ...command.args,
    });
    if (parsed.issues !== undefined)
      throw new Error('Invalid multiplayer command');
    await multiplayerFixture(s, actor, async (tx, serverEnv) => {
      const context = {
        tx,
        name: mutation.name,
        args: parsed.value,
        env: {
          ...serverEnv,
          ...(session.authenticatedAt === null
            ? {}
            : { authenticatedAtMs: session.authenticatedAt.getTime() }),
        },
        serverNow: serverEnv.now,
      };
      try {
        await authorizeAppMutation(context);
        await app.authorizeMutation(context);
        await s.harness.authorizeServerMutation()(context);
        await mutation.run(context, parsed.value);
      } catch (error) {
        if (!(error instanceof MutationError)) throw error;
      }
      const later = new Date(s.harness.clock.now() + 86_400_000).toISOString();
      await tx.run(sql`UPDATE outbox_events SET available_at = ${later}
          WHERE type IN (${OpponentRequested.type}, ${OpponentRetryDue.type})
            AND deleted_at IS NULL`);
      await tx.run(sql`UPDATE outbox_deliveries SET available_at = ${later}
          WHERE processed_at IS NULL AND event_id IN (
            SELECT id FROM outbox_events
             WHERE type IN (${OpponentRequested.type}, ${OpponentRetryDue.type})
               AND deleted_at IS NULL
          )`);
      return [serverEnv.actorId];
    });
  },
});

export const receiveMultiplayerMatch = scenarioAction<
  [fact: MatchFormation, firstIsWhite?: boolean]
>({
  name: 'receiveMultiplayerMatch',
  act: async (s, fact: MatchFormation, firstIsWhite = true) => {
    await receiveMatch(s, fact, firstIsWhite);
    await Promise.resolve(chooseKnownSetups.act(s, [...s.actors.keys()]));
  },
});

function receiveMatch(
  s: ProductHarness,
  fact: MatchFormation,
  firstIsWhite: boolean
) {
  return multiplayerTransaction(
    s,
    present(fact.participants[0], 'fact.participants[0]').ownerId,
    async (tx) => {
      await acceptGameMatch(
        tx,
        fact,
        {
          nowMs: s.harness.clock.now(),
          tieBreak: () => firstIsWhite,
          createId: s.harness.server.createId,
        },
        s.harness.composition.app.turnGames
      );
      return fact.participants.map((p) => p.ownerId);
    }
  );
}
