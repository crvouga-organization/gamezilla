import type { Driver } from '@platform/ui-testing-shared/driver';
import {
  publicJourneyText,
  publicJourneyVisible,
} from './journey-failure-context';
import { JOURNEY_WAIT_MS, settlesWithin, tap } from './journey-gestures';

export const OWN_BLACK_SEAT = 'game-session-black-you';
const BLACK_INVITATION = 'game-session-black-invitation';

// The invitation already marks its recipient as “You” before they accept.
async function blackAccepted(ui: Driver): Promise<boolean> {
  return (
    (await ui.get(OWN_BLACK_SEAT).isVisible()) &&
    !(await ui.get(BLACK_INVITATION).isVisible())
  );
}

async function waitForBlack(ui: Driver, timeoutMs: number): Promise<void> {
  await ui.get(OWN_BLACK_SEAT).expect.visible({ timeoutMs });
  await ui.get(BLACK_INVITATION).expect.hidden({ timeoutMs });
}

async function expectBlackAccepted(ui: Driver): Promise<void> {
  try {
    await waitForBlack(ui, JOURNEY_WAIT_MS);
  } catch (cause) {
    const participant = await publicJourneyVisible(ui, OWN_BLACK_SEAT);
    const invited = await publicJourneyVisible(ui, BLACK_INVITATION);
    const context = {
      choiceFailure: await publicJourneyText(ui, 'game-session-error'),
      role:
        invited === true
          ? 'invited to black'
          : participant === true
            ? 'black participant'
            : 'unknown',
      connectionNeeded: await publicJourneyVisible(
        ui,
        'game-session-connection-needed'
      ),
      status: await publicJourneyText(ui, 'game-session-status'),
    };
    throw new Error(
      `${String(cause)}; ${OWN_BLACK_SEAT} expect.visible, ${BLACK_INVITATION} expect.hidden; ${JSON.stringify(context)}`,
      { cause }
    );
  }
}

const TAKE_ATTEMPTS = 3;
const TAKE_SETTLE_MS = 5_000;

async function chooseWhenConnected(ui: Driver, control: string): Promise<void> {
  await ui.get(control).expect.visible({ timeoutMs: JOURNEY_WAIT_MS });
  await ui
    .get('game-session-connection-needed')
    .expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
  await tap(ui, control);
}

export async function takeBlack(ui: Driver, control: string): Promise<void> {
  for (let attempt = 1; attempt < TAKE_ATTEMPTS; attempt += 1) {
    if (await blackAccepted(ui)) return;
    await chooseWhenConnected(ui, control);
    if (await settlesWithin(() => waitForBlack(ui, TAKE_SETTLE_MS))) return;
  }
  if (!(await blackAccepted(ui))) await chooseWhenConnected(ui, control);
  await expectBlackAccepted(ui);
}
