import type { GameSessionChoice } from '@product/game-session-shared/game-session-choice';
import { shownSpaceLink } from '@product/spaces-harness/take-space-link';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { bringToFront } from '@product/test-world-harness/observations';
import { waitGameSessionChoice } from './game-session-ui';

export const raceGameSessionChoices = scenarioAction({
  name: 'raceGameSessionChoices',
  act: async (
    s,
    args: {
      spaceId: string;
      choices: readonly { actor: string; choice: GameSessionChoice }[];
    }
  ) => {
    const requests = new Map<string, string>();
    const prepared = [];
    for (const { actor, choice } of args.choices) {
      const raw = JSON.stringify(choice);
      const prior = requests.get(actor);
      if (prior !== undefined && prior !== raw)
        throw new Error('one device cannot prepare two different choices');
      const ui = await actorUi(s, actor);
      await bringToFront(s, actor);
      if (!(await shownSpaceLink(s, actor))?.endsWith(`/space/${args.spaceId}`))
        throw new Error(`${actor} is not viewing the racing game space`);
      await ui.get('game-session-command-input').clear();
      await ui.get('game-session-command-input').input(raw);
      requests.set(actor, raw);
      prepared.push({ actor, raw, ui });
    }
    for (const { actor, ui } of prepared) {
      await bringToFront(s, actor);
      await ui.get('game-session-command-send').key('enter');
    }
    for (const { actor, raw } of prepared)
      await waitGameSessionChoice(s, actor, raw);
    await s.session.advanceTime(0);
  },
});
