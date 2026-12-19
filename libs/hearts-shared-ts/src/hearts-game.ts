import { defineGame } from '@libs/game-session-shared-ts/game-definition';
import type {
  GameRecordMetadata,
  GameSide,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { winningSides } from '@pkgs/turn-game-shared-ts/game-rules';
import { replayHearts } from './hearts-actions';
import { chooseHeartsDecision, heartsBots } from './hearts-bot';
import { DECK, parseCards } from './hearts-cards';
import { selectAndPassHeartsCards } from './hearts-pass-controls';
import { decodeHearts, HEARTS_SIDES } from './hearts-position';
import { heartsRules } from './hearts-rules';

export function heartsSideLabel(side: GameSide): string {
  if (side === 'white') return 'South';
  if (side === 'black') return 'West';
  return side === 'red' ? 'North' : 'East';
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
    replayHearts(actions)
      .map((step) => step.label)
      .join(' '),
  ].join('\n');
}

export const heartsGameShared = defineGame({
  rules: heartsRules,
  capabilities: {
    'vs-human': {},
    'vs-bot': { bots: heartsBots },
    matchmaking: {
      namespace: 'hearts/',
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
