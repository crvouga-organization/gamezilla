import { FriendshipRepository } from '@product/friends-shared/friendship-repository';
import { joinSpaceFromLink } from '@product/spaces-harness/space-link';
import {
  actorUi,
  ensureActor,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { playerIdOf } from '@product/test-world-harness/identity';
import { bringToFront } from '@product/test-world-harness/observations';
import {
  forgetMultiplayerReply,
  sendMultiplayerCommand,
} from './multiplayer-commands';
import { multiplayerFixture } from './multiplayer-fixtures-core';
import { multiplayerView } from './multiplayer-reads';
import { multiplayerSpaceId } from './multiplayer-spaces';

export type MultiplayerBoardShown = {
  readonly gameId: string | null;
  readonly fen: string | null;
  readonly revision: number;
  readonly outcome: string | null;
  readonly canMove: boolean;
  readonly boardTakesMoves: boolean;
};

export async function multiplayerBoardShown(
  s: ProductHarness,
  actor: string
): Promise<MultiplayerBoardShown> {
  const ui = await actorUi(s, actor);
  await bringToFront(s, actor);
  const html = await ui.snapshotHtml();
  const tag = html?.match(/<[^>]*data-testid="multiplayer-game"[^>]*>/)?.[0];
  const attribute = (name: string) =>
    tag?.match(new RegExp(`${name}="([^"]+)"`))?.[1] ?? null;
  return {
    gameId: attribute('data-game-id'),
    fen: attribute('data-fen'),
    revision: Number(attribute('data-revision') ?? -1),
    outcome: attribute('data-outcome'),
    canMove: attribute('data-can-move') === 'true',
    boardTakesMoves: attribute('data-board-takes-moves') === 'true',
  };
}

async function befriendHost(s: ProductHarness, watcher: string, host: string) {
  await ensureActor(s, watcher);
  const viewer = await playerIdOf(s, watcher);
  if (!viewer) throw new Error('Missing watcher identity');
  await multiplayerFixture(s, host, async (tx, env) => {
    await new FriendshipRepository(tx).insert({
      userA: viewer,
      userB: env.actorId,
      sourceRequestId: s.session.ports.createId(),
      now: env.now().toISOString(),
    });
    return [viewer, env.actorId];
  });
}

export const joinMultiplayerSpace = scenarioAction({
  name: 'joinMultiplayerSpace',
  act: async (
    s,
    watcher: string,
    host: string,
    relationship: 'friend' | 'stranger' = 'friend'
  ) => {
    const spaceId = await multiplayerSpaceId(s, host);
    if (spaceId === null) throw new Error('The multiplayer host has no space');
    if (relationship === 'friend') await befriendHost(s, watcher, host);
    const { opened, afterJoin } = await joinSpaceFromLink(
      s,
      watcher,
      `/space/${spaceId}`,
      'enter'
    );
    if (relationship === 'stranger') return;
    const arrival =
      afterJoin === undefined ? opened : `${opened} → ${afterJoin}`;
    const gameId = (await multiplayerView(s, host)).game?.id ?? null;
    for (const actor of [host, watcher]) {
      const ui = await actorUi(s, actor);
      await bringToFront(s, actor);
      const board = ui.get('multiplayer-game');
      await pollUntil(
        s,
        async () => {
          const shown = (await board.isVisible())
            ? await board.attribute('data-game-id')
            : null;
          return shown === gameId ? true : null;
        },
        {
          maxMs: 5000,
          description: `${actor} sees the shared multiplayer board ${gameId ?? 'after pairing'} (${watcher}: ${arrival})`,
          actor,
        }
      );
    }
  },
});

export type MatchedGameMove = {
  readonly gameId: string;
  readonly revision: number;
  readonly uci: string;
  readonly requestId: string;
};

export async function sendMoveFromBoard(
  s: ProductHarness,
  actor: string,
  move: MatchedGameMove
): Promise<'sent' | 'reviewing'> {
  await ensureActor(s, actor);
  if (
    await (await actorUi(s, actor)).get('multiplayer-reviewing').isVisible()
  ) {
    forgetMultiplayerReply(s, actor);
    return 'reviewing';
  }
  await Promise.resolve(
    sendMultiplayerCommand.act(s, actor, {
      name: 'playMultiplayerMove',
      args: { ...move },
    })
  );
  return 'sent';
}
