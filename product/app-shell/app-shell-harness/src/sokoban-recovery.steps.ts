import { stepsFor } from '@platform/gherkin-shared/registry';
import {
  hostSpace,
  JOURNEY_WAIT_MS,
} from '@product/app-shell-harness/journey-gestures';
import type { JourneyWorld } from '@product/app-shell-harness/journey-types';
import { openSokobanLibrary } from '@product/app-shell-harness/sokoban-authoring-journey';
import { contentTap } from '@product/game-puzzle-harness/content-journey-device';
import {
  startJourneyAttempt,
  waitForJourneyPosition,
} from '@product/game-puzzle-harness/content-journey-playing';
import { observeSokobanJourneyCounts } from '@product/sokoban-harness/sokoban-journey-board';
import { refuseStepSave, reopenAttempt } from './sokoban-retry';

type World = JourneyWorld & { memo: Map<string, unknown> };
type RecoveryDatabase<W extends World> = (
  world: W
) => Promise<Parameters<typeof refuseStepSave>[0]>;

const timeoutMs = JOURNEY_WAIT_MS;
const refused = 'Your previous position is still saved on this device.';

async function startStarterAttempt(w: World): Promise<void> {
  await w.journey.open('anonymous');
  await w.journey.act('startSokoban', async (ui) => {
    const device = { ui, timeoutMs };
    await hostSpace(ui);
    await openSokobanLibrary(ui, 'play');
    await contentTap(device, 'content-bundled-bundled:sokoban:sokoban-starter');
    await contentTap(device, 'content-pack-next');
    w.memo.set('attempt', await startJourneyAttempt(device));
    await ui.get('sokoban-board').expect.visible(device);
    await observeSokobanJourneyCounts(device, 0, 0);
  });
}

async function refuseFirstStep<W extends World>(
  database: RecoveryDatabase<W>,
  w: W
): Promise<void> {
  await refuseStepSave(await database(w), async () => {
    await w.journey.act('stepRight', async (ui) => {
      await ui.get('sokoban-board').key('arrowRight');
      await ui
        .get('content-position-save-status')
        .expect.text(refused, { timeoutMs });
    });
  });
}

async function observeRefusal(w: World): Promise<void> {
  await w.journey.act('observeRefusal', (ui) =>
    ui.get('content-position-save-status').expect.text(refused, { timeoutMs })
  );
}

async function retrySavedStep(w: World): Promise<void> {
  await w.journey.act('retrySokobanStep', async (ui) => {
    await ui.get('content-retry-position').tap({ timeoutMs });
    await waitForJourneyPosition({ ui, timeoutMs });
  });
}

async function observeSavedStep(w: World): Promise<void> {
  await w.journey.act('observeSavedStep', (ui) =>
    observeSokobanJourneyCounts({ ui, timeoutMs }, 1, 0)
  );
}

async function reopenStarterAttempt(w: World): Promise<void> {
  const id = w.memo.get('attempt');
  if (typeof id !== 'string') throw new Error('Missing starter attempt');
  await w.journey.act('reopenSokobanAttempt', async (ui) => {
    const device = { ui, timeoutMs };
    await reopenAttempt(device, id);
    await observeSokobanJourneyCounts(device, 1, 0);
  });
}

export function registerSokobanRecovery<W extends World>(
  database: RecoveryDatabase<W>
) {
  const { Given, When, Then } = stepsFor<W>();
  const refuseStep = (w: W) => refuseFirstStep(database, w);

  Given(
    'Alice is playing the first puzzle of the Sokoban starter pack',
    startStarterAttempt
  );
  When('her device cannot save her first step to the right', refuseStep);
  Given('her device could not save her first step to the right', refuseStep);
  Then('Alice is told her previous position is still saved', observeRefusal);
  When('Alice chooses Retry once', retrySavedStep);
  Then('her puzzle shows one move and zero pushes', observeSavedStep);
  Then(
    'reopening that attempt shows one move and zero pushes',
    reopenStarterAttempt
  );
}
