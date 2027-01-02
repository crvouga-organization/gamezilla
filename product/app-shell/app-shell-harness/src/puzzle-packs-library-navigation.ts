import type { Driver } from '@platform/ui-testing-shared/driver';
import {
  type ContentJourneySection,
  openContentSection,
} from '@product/game-puzzle-harness/content-journey-device';
import { dismissGameResult } from '@product/spaces-harness/space-bar-gestures';
import { Handles } from '@product/test-ids-shared/handles';
import { JOURNEY_WAIT_MS } from './journey-gestures';
import type { JourneyHost } from './journey-types';
import { takeSpaceControlIfNeeded } from './space-gestures';
import { selectSpaceGameInMode } from './space-mode-gestures';

const RESTORED = [
  'content-library',
  'content-author',
  'content-attempt',
  'content-edition',
] as const;

const WAITING_FOR_HOST = 'content-waiting-for-host';
const WATCHING_ATTEMPT = 'content-attempt-watching';
const TAKE_CONTROL = 'space-use-this-device';
const RESULT_CLOSE = 'game-result-close';

const GAME_OPEN = [Handles.spaceModes, ...RESTORED] as const;

async function waitForTakeoverOrControl(ui: Driver): Promise<void> {
  const ready = [
    Handles.spaceModes,
    'content-open-progress',
    'content-attempt-progress',
  ];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await dismissGameResult(ui, JOURNEY_WAIT_MS);
    if (await ui.get(TAKE_CONTROL).isVisible()) return;
    await ui.get(TAKE_CONTROL).wait('visible', {
      timeoutMs: JOURNEY_WAIT_MS,
      description: 'space control takeover on following device',
      visibleOr: [RESULT_CLOSE, ...ready],
    });
    if (!(await ui.get(RESULT_CLOSE).isVisible())) return;
  }
  await dismissGameResult(ui, JOURNEY_WAIT_MS);
  if (!(await ui.get(TAKE_CONTROL).isVisible())) {
    await ui.get(TAKE_CONTROL).wait('visible', {
      timeoutMs: JOURNEY_WAIT_MS,
      description: 'space control takeover on following device',
      visibleOr: ready,
    });
  }
}

export async function openPuzzlePacksLibrary(
  ui: Driver,
  gameId: string,
  section: ContentJourneySection
): Promise<void> {
  await ui.get(Handles.spaceModes).wait('visible', {
    timeoutMs: JOURNEY_WAIT_MS,
    description: 'space modes or restored puzzle content',
    visibleOr: [...RESTORED, WAITING_FOR_HOST],
  });
  await dismissGameResult(ui, JOURNEY_WAIT_MS);
  const attemptWithoutProgress =
    (await ui.get('content-attempt').isVisible()) &&
    !(await ui.get('content-open-progress').isVisible()) &&
    !(await ui.get('content-attempt-progress').isVisible());
  const wasFollowing =
    (await ui.get(WAITING_FOR_HOST).isVisible()) ||
    (await ui.get(WATCHING_ATTEMPT).isVisible()) ||
    attemptWithoutProgress;
  if (wasFollowing && !(await ui.get(TAKE_CONTROL).isVisible()))
    await waitForTakeoverOrControl(ui);
  await takeSpaceControlIfNeeded(ui);
  if (wasFollowing) {
    await ui.get(Handles.spaceModes).wait('visible', {
      timeoutMs: JOURNEY_WAIT_MS,
      description: 'space modes or puzzle content after taking control',
      visibleOr: [...GAME_OPEN],
    });
  }
  await dismissGameResult(ui, JOURNEY_WAIT_MS);
  await openContentSection({ ui, timeoutMs: JOURNEY_WAIT_MS }, section, () =>
    selectSpaceGameInMode(ui, gameId)
  );
  if (await ui.get(Handles.spaceGameSelect).isVisible()) {
    await selectSpaceGameInMode(ui, gameId);
  }
}

export async function openContentSpace(
  host: Pick<JourneyHost, 'openLink' | 'act'>,
  link: string,
  gameId: string,
  section: ContentJourneySection
): Promise<void> {
  await host.openLink(link);
  await host.act(`open-${gameId}-${section}-after-space-navigation`, (ui) =>
    openPuzzlePacksLibrary(ui, gameId, section)
  );
}
