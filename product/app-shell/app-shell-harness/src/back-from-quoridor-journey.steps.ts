import { validation } from '@platform/assert-shared/singleton';
import { stepsFor } from '@platform/gherkin-shared/registry';
import { Handles } from '@product/test-ids-shared/handles';
import { observeBotGameJourney } from './bot-game-journey';
import { readPublicGameSession } from './game-session-party-turn';
import { expectVisible, JOURNEY_WAIT_MS, tap } from './journey-gestures';
import type { JourneyWorld } from './journey-types';

type World = JourneyWorld & { readonly memo: Map<string, unknown> };
const { When, Then } = stepsFor<World>();

When(
  'Alice goes back from playing Classic Quoridor and is asked whether to resign',
  async (w) => {
    await observeBotGameJourney(w.journey, 'Classic Quoridor');
    w.memo.set('board-space', await w.journey.spaceLink());
    await w.journey.act('askToLeaveBoard', async (ui) => {
      await ui
        .get('game-session-versus')
        .expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
      w.memo.set('board-position', (await readPublicGameSession(ui)).position);
      await tap(ui, Handles.navBack);
      await ui
        .get('game-back-confirm')
        .expect.text('Resign game', { timeoutMs: JOURNEY_WAIT_MS });
      await expectVisible(ui, 'game-back-stay');
    });
  }
);

When('Alice decides to keep playing Classic Quoridor', (w) =>
  w.journey.act('keepPlaying', async (ui) => {
    await tap(ui, 'game-back-stay');
    await ui
      .get('game-back-confirm')
      .expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
    const game = await readPublicGameSession(ui);
    validation.ok(
      game.status === 'active' &&
        game.position === w.memo.get('board-position'),
      'Staying must preserve the active position'
    );
  })
);

When('Alice confirms she wants to resign and go back', (w) =>
  w.journey.act('resignAndReturn', (ui) => tap(ui, 'game-back-confirm'))
);

When('Alice returns from the Classic Quoridor setup', (w) =>
  w.journey.act('leaveQuoridorSetup', async (ui) => {
    await expectVisible(ui, 'game-session-start');
    await tap(ui, Handles.navBack);
  })
);

Then("Alice sees the game's choices in the same space", async (w) => {
  await w.journey.act('observeGameChoices', async (ui) => {
    await expectVisible(ui, Handles.gameChoices);
    await ui
      .get('game-session-start')
      .expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
  });
  const currentSpace = await w.journey.spaceLink();
  validation.ok(
    currentSpace === w.memo.get('board-space'),
    "The game's choices opened outside the original space"
  );
});
