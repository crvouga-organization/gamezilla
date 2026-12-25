import type { GameSessionChoice } from '@product/game-session-shared/game-session-choice';
import { ChangeGameSession } from '@product/game-session-shared/game-session-commands';
import { ApplySpaceMembership } from '@product/spaces-shared/space-service-command';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';

type Acknowledged = { commandId: string; choice: GameSessionChoice };
const acknowledged = new WeakMap<ProductHarness, Map<string, Acknowledged>>();

export const repeatGameSessionAcknowledgement = scenarioAction({
  name: 'repeatGameSessionAcknowledgement',
  act: async (s, spaceId: string, initialMember: string) => {
    const topic = `space:${spaceId}`;
    const known = acknowledged.get(s)?.get(spaceId);
    if (known !== undefined) {
      await s.harness.roomNode.services.send(
        topic,
        known.commandId,
        ChangeGameSession(known.choice)
      );
      return;
    }
    const outcomes = s.harness.roomNode.exportTopic(topic)?.dedup ?? {};
    const joined = Object.entries(outcomes).find(
      ([, result]) =>
        result.kind === 'committed' &&
        result.entries.some(
          (entry) =>
            entry.event.payload !== null &&
            typeof entry.event.payload === 'object' &&
            'memberId' in entry.event.payload &&
            entry.event.payload.memberId === initialMember
        )
    );
    if (joined === undefined)
      throw new Error('No acknowledged membership request');
    await s.harness.roomNode.services.send(
      topic,
      joined[0],
      ApplySpaceMembership({ memberId: initialMember, change: 'joined' })
    );
  },
});
