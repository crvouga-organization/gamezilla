import { resolveUnlockRef } from '@platform/policy-shared/decision';
import { policyAt } from '@platform/policy-shared/policy';
import sql from '@platform/sql-shared/sql';
import type { MutateResult } from '@platform/sync-engine-shared/mutations-types';
import { MULTIPLAYER_MUTATIONS } from '@product/game-matchmaking-shared/multiplayer-mutations';
import { readPermissionPolicy } from '@product/permissions-shared/read-access';
import {
  actorUi,
  ensureActor,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  actorLocalSql,
  playerIdOf,
} from '@product/test-world-harness/identity';
import { sendDeviceMutation } from '@product/test-world-harness/webview-mutations';
import { describeCommandWait } from './multiplayer-command-wait';
import {
  multiplayerDeviceControl,
  standaloneDeviceControl,
} from './multiplayer-device-control';
import { multiplayerSpaceId } from './multiplayer-spaces';
import { holdOpponentPool } from './opponent-pool-hold';

export type MultiplayerCommand = {
  readonly name: string;
  readonly args: Record<string, unknown>;
};
const results = new WeakMap<
  ProductHarness,
  Map<string, { command: MultiplayerCommand; result: MutateResult }>
>();

async function isStandaloneWaitingSearch(
  s: ProductHarness,
  actor: string,
  command: MultiplayerCommand
): Promise<boolean> {
  if (command.name !== 'stopFindingChessOpponent') return false;
  const ownerId = await playerIdOf(s, actor);
  const searchId = command.args['searchId'];
  if (ownerId === null || typeof searchId !== 'string') return false;
  const rows = await s.harness.serverSql.sqlClient.query<{
    readonly space_id: string | null;
  }>(
    sql`SELECT space_id FROM chess_opponent_searches
      WHERE owner_id = ${ownerId} AND search_id = ${searchId}
        AND standing = 'waiting' AND deleted_at IS NULL LIMIT 1`
  );
  return rows[0] !== undefined && rows[0].space_id === null;
}

async function resolveCommandArgs(
  s: ProductHarness,
  actor: string,
  command: MultiplayerCommand
): Promise<Record<string, unknown>> {
  const explicitSpace = command.args['spaceId'];
  if (typeof explicitSpace === 'string' && explicitSpace.length > 0) {
    const spaceControl = await multiplayerDeviceControl(
      s,
      actor,
      explicitSpace
    );
    return { spaceControl, ...command.args };
  }
  if (await isStandaloneWaitingSearch(s, actor, command)) {
    const spaceControl = await standaloneDeviceControl(s, actor);
    return { spaceControl, ...command.args };
  }
  const spaceId = await multiplayerSpaceId(s, actor);
  if (spaceId === null) {
    const standalone = await standaloneDeviceControl(s, actor);
    if (standalone !== undefined) {
      return { spaceControl: standalone, ...command.args };
    }
    return { spaceId: 'no-space', spaceControl: undefined, ...command.args };
  }
  const spaceControl = await multiplayerDeviceControl(s, actor, spaceId);
  return { spaceId, spaceControl, ...command.args };
}

export const sendMultiplayerCommand = scenarioAction({
  name: 'sendMultiplayerCommand',
  act: async (s, actor: string, command: MultiplayerCommand) => {
    await holdOpponentPool(s);
    await ensureActor(s, actor);
    const mutation = MULTIPLAYER_MUTATIONS.find((m) => m.name === command.name);
    if (mutation === undefined)
      throw new Error(`Unknown game command ${command.name}`);
    const device = s.actors.get(actor)?.mutations;
    if (device === undefined)
      throw new Error(`${actor} has no launched device for ${command.name}`);
    const verdict = await sendDeviceMutation(
      device,
      command.name,
      await resolveCommandArgs(s, actor, command)
    );
    const result = await pollUntil(s, verdict, {
      maxMs: 5000,
      stepMs: 1,
      description: () =>
        describeCommandWait(
          actorLocalSql(s, actor),
          s.harness.serverSql.sqlClient,
          command
        ),
    });
    let bag = results.get(s);
    if (bag === undefined) {
      bag = new Map();
      results.set(s, bag);
    }
    bag.set(actor, { command, result });
  },
});

export function multiplayerCommandReply(s: ProductHarness, actor: string) {
  return results.get(s)?.get(actor) ?? null;
}

export function forgetMultiplayerReply(s: ProductHarness, actor: string): void {
  results.get(s)?.delete(actor);
}

export async function multiplayerRefusalCode(
  s: ProductHarness,
  actor: string
): Promise<string | null> {
  const reply = multiplayerCommandReply(s, actor);
  if (reply !== null)
    return reply.result.ok ? null : (reply.result.failures[0]?.code ?? null);
  const denial = (await actorUi(s, actor)).get('multiplayer-command-denial');
  if (!(await denial.isVisible())) return null;
  return await denial.attribute('data-reason');
}

function unlockRefOf(
  meta: Record<string, unknown> | undefined
): string | undefined {
  const decision = meta?.['decision'];
  if (typeof decision !== 'object' || decision === null) return undefined;
  if (!('unlockRef' in decision)) return undefined;
  return typeof decision.unlockRef === 'string'
    ? decision.unlockRef
    : undefined;
}

export async function multiplayerUsageOffered(
  s: ProductHarness,
  actor: string
): Promise<boolean> {
  const reply = multiplayerCommandReply(s, actor);
  if (reply !== null) {
    const unlockRef = reply.result.ok
      ? undefined
      : unlockRefOf(reply.result.failures[0]?.meta);
    if (unlockRef === undefined) return false;
    return (
      resolveUnlockRef(
        policyAt(
          await readPermissionPolicy(s.harness.serverSql.sqlClient),
          s.harness.clock.now()
        ),
        unlockRef
      )?.ctaTarget === 'usage'
    );
  }
  const denial = (await actorUi(s, actor)).get('multiplayer-command-denial');
  return (
    (await denial.isVisible()) &&
    ((await denial.text()) ?? '').includes('View usage')
  );
}
