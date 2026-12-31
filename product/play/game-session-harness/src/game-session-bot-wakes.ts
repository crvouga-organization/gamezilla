import { PlayGameSessionBot } from '@product/game-session-shared/game-session-commands';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import type { RoomServerApp } from '@product/space-server-harness/in-process-room-node';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import type { HarnessRoomNode } from '@product/test-world-harness/composition';
import { readGameSessionProbe } from './game-session-probe';

type SchedulerHost = HarnessRoomNode & Pick<RoomServerApp, 'dispatchScheduled'>;

function isSchedulerHost(node: HarnessRoomNode): node is SchedulerHost {
  return (
    'dispatchScheduled' in node && typeof node.dispatchScheduled === 'function'
  );
}

export const redeliverGameSessionBotWake = scenarioAction({
  name: 'redeliverGameSessionBotWake',
  act: async (s, observer: string, kind: 'wrong' | 'stale') => {
    const game = (await readGameSessionProbe(s, observer))?.current;
    const link = await readSpaceLink(s, observer);
    if (game === null || game === undefined || link === null)
      throw new Error('No Game Session to follow');
    const node = s.harness.roomNode;
    if (!isSchedulerHost(node))
      throw new Error('Captured scheduler wakes need the in-process room host');
    const topic = `space:${link.split('/space/')[1]}`;
    const committed = GameSessionsAttr.from(
      await node.services.read(topic)
    ).current;
    const wakeGame = committed ?? game;
    await node.dispatchScheduled(
      topic,
      PlayGameSessionBot({
        gameId:
          kind === 'stale' && wakeGame.moves.length === 0
            ? `${wakeGame.id}:earlier`
            : wakeGame.id,
        ply:
          kind === 'stale'
            ? Math.max(0, wakeGame.moves.length - 1)
            : wakeGame.moves.length,
        side: wakeGame.turn === 'white' ? 'black' : 'white',
      })
    );
  },
});
