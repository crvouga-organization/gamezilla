import { defineGame } from '@libs/game-session-shared-ts/game-definition';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  type GameRecordMetadata,
  type GameSide,
  gameClockTime,
  winningSides,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { replayHearts, replayStart } from './hearts-actions';
import { chooseHeartsDecision, heartsBots } from './hearts-bot';
import { DECK, parseCards } from './hearts-cards';
import { selectAndPassHeartsCards } from './hearts-pass-controls';
import { decodeHearts, HEARTS_SIDES, sideOfSeat } from './hearts-position';
import { heartsRules } from './hearts-rules';
import { seatToPlay } from './hearts-tricks';

export function heartsSideLabel(side: GameSide): string {
  if (side === 'white') return 'South';
  if (side === 'black') return 'West';
  return side === 'red' ? 'North' : 'East';
}

function validTime(ms: number): boolean {
  return Number.isSafeInteger(ms) && ms >= 0;
}

function recordedCards(
  actions: readonly string[],
  times: GameRecordMetadata['turnTimes']
) {
  const steps = replayHearts(actions);
  const aligned =
    times?.length === actions.length && steps.length === actions.length;
  return steps
    .map(({ label }, index) => {
      const time = aligned ? times[index] : null;
      if (!time) return label;
      const before = steps[index - 1]?.position ?? replayStart(actions);
      const seat = seatToPlay(before);
      if (seat === null || sideOfSeat(seat) !== time.side) return label;
      if (!validTime(time.remainingMs) || !validTime(time.spentMs))
        return label;
      return `${label} {[%clk ${gameClockTime(time.remainingMs)}] [%emt ${gameClockTime(time.spentMs)}]}`;
    })
    .join(' ');
}

function clockText(clock: GameRecordMetadata['timeControl']) {
  if (!clock) return '-';
  return clock.daysPerMove > 0
    ? `${clock.daysPerMove}d`
    : `${clock.minutes}+${clock.incrementSeconds}`;
}

export function heartsRecord(
  position: string,
  history: string,
  metadata: GameRecordMetadata
): string {
  const final = decodeHearts(position);
  const actions = history === '' ? [] : history.split(' ');
  const winners = winningSides(metadata.outcome, HEARTS_SIDES).map(
    heartsSideLabel
  );
  return [
    '[Game "Hearts"]',
    `[Clock "${clockText(metadata.timeControl)}"]`,
    ...HEARTS_SIDES.map(
      (side, seat) =>
        `[${heartsSideLabel(side)} "${metadata.participants[seat]?.name ?? ''}"]`
    ),
    `[Result "${winners.join(', ')}"]`,
    `[Scores "${final?.scores.join(', ') ?? ''}"]`,
    '',
    recordedCards(actions, metadata.turnTimes),
  ].join('\n');
}

const MATCHED_TURN_SECONDS = 30;

export function heartsWinnersAmong(
  position: string,
  sides: readonly GameSide[]
): readonly GameSide[] {
  const scores = present(decodeHearts(position), 'a Hearts position').scores;
  const scoreOf = (side: GameSide): number =>
    present(scores[HEARTS_SIDES.indexOf(side)], 'the score of a Hearts seat');
  const lowest = Math.min(...sides.map(scoreOf));
  return sides.filter((side) => scoreOf(side) === lowest);
}

export const heartsGameShared = defineGame({
  rules: heartsRules,
  capabilities: {
    'vs-human': {},
    'vs-bot': { bots: heartsBots },
    matchmaking: {
      namespace: 'hearts/',
      turnLimit: { seconds: MATCHED_TURN_SECONDS, winners: heartsWinnersAmong },
      notice: {
        side: heartsSideLabel,
        ending: (reason) =>
          reason === 'lowest score' ? 'The lowest score wins.' : undefined,
      },
    },
    history: { record: heartsRecord },
  },
  turnAutomation: {
    choose: (position, random, hand, strength = 'medium') =>
      chooseHeartsDecision(position, strength, random, hand),
    async perform(ui, board, action) {
      if (action.startsWith('moon:')) {
        const target = ui.get(`${board}-${action.replace(':', '-')}`);
        await target.wait('enabled');
        await target.tap();
        return;
      }
      const cards = parseCards(action) ?? [];
      if (cards.length <= 1 && !(await ui.get(`${board}-pass`).isVisible())) {
        for (const card of cards) {
          const target = ui.get(`${board}-card-${card}`);
          await target.wait('enabled');
          await target.tap();
        }
        return;
      }
      for (const card of DECK) {
        if (cards.includes(card)) continue;
        const other = ui.get(`${board}-card-${card}`);
        if (
          (await other.isVisible()) &&
          (await other.attribute('aria-pressed')) === 'true'
        )
          await other.tap();
      }
      await selectAndPassHeartsCards(ui, board, cards);
    },
  },
});
