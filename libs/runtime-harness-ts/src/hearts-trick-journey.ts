import { type Card, DECK } from '@libs/hearts-shared-ts/hearts-cards';
import { selectAndPassHeartsCards } from '@libs/hearts-shared-ts/hearts-pass-controls';
import { decodeHearts } from '@libs/hearts-shared-ts/hearts-position';
import type { Driver } from '@pkgs/ui-testing-root-shared-ts/driver';
import { observeBotGameJourney, startBotGameJourney } from './bot-game-journey';
import { check, JOURNEY_WAIT_MS } from './journey-gestures';
import type { JourneyHost } from './journey-types';

const BOARD = 'game-session-board';
const TURN_LINE = `${BOARD}-center`;

async function handShown(ui: Driver): Promise<Card[]> {
  const shown: Card[] = [];
  for (const card of DECK)
    if (await ui.get(`${BOARD}-card-${card}`).isVisible()) shown.push(card);
  return shown;
}

async function awaitPersonToPlay(ui: Driver): Promise<void> {
  await ui
    .get(TURN_LINE)
    .wait(
      { text: ['Your turn.', 'You took the trick'], exact: false },
      { timeoutMs: JOURNEY_WAIT_MS }
    );
}

export async function passThreeHeartsCards(ui: Driver): Promise<void> {
  const hand = await handShown(ui);
  check(hand.length === 13, `Hearts dealt ${hand.length} cards, not 13`);
  await selectAndPassHeartsCards(ui, BOARD, hand.slice(0, 3), {
    timeoutMs: JOURNEY_WAIT_MS,
  });
  await ui.get(`${BOARD}-pass`).expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
}

async function playFirstAllowed(ui: Driver): Promise<void> {
  await awaitPersonToPlay(ui);
  const hand = await handShown(ui);
  check(hand.length === 13, `Alice holds ${hand.length} cards before playing`);
  for (const card of hand) {
    const control = ui.get(`${BOARD}-card-${card}`);
    if ((await control.attribute('aria-disabled')) !== 'false') continue;
    await control.tap({ timeoutMs: JOURNEY_WAIT_MS });
    await control.expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
    return;
  }
  throw new Error('Hearts allowed Alice no card on her turn');
}

export async function playHeartsFirstTrick(host: JourneyHost): Promise<void> {
  await startBotGameJourney(host, 'Hearts');
  await observeBotGameJourney(host, 'Hearts');
  await host.act('passThreeHeartsCards', passThreeHeartsCards);
  await host.act('playHeartsFirstTrick', playFirstAllowed);
}

async function awaitFirstTrickTaken(ui: Driver): Promise<void> {
  await awaitPersonToPlay(ui);
  const position = decodeHearts(
    (await ui.get(BOARD).attribute('data-position')) ?? ''
  );
  check(position !== null, 'The Hearts board did not expose a valid position');
  check(
    position.plays.length >= 4 && position.plays.length < 8,
    'Expected exactly one completed trick'
  );
}

export async function observeHeartsFirstTrick(
  host: Pick<JourneyHost, 'act'>
): Promise<void> {
  await host.act('observeHeartsFirstTrick', async (ui) => {
    await awaitFirstTrickTaken(ui);
    const hand = await handShown(ui);
    check(hand.length === 12, `Alice holds ${hand.length} cards, not 12`);
  });
}
