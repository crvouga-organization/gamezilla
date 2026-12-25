import { expect, test } from 'bun:test';
import { heartsGameShared as game } from '@libs/hearts-shared-ts/hearts-game';
import { selectAndPassHeartsCards } from '@libs/hearts-shared-ts/hearts-pass-controls';
import {
  decodeHearts,
  encodeHearts,
} from '@libs/hearts-shared-ts/hearts-position';
import { heartsHands } from '@libs/hearts-shared-ts/hearts-rules';
import { playedBy, seatsOfPlays } from '@libs/hearts-shared-ts/hearts-tricks';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { SUITS_DEAL, SUITS_HANDS } from './hearts-deals';
import { handOf, newTable, pass, play, playBots, turn } from './hearts-table';

const automation = game.automation.turns;
const rules = automation.rules;
type Ui = Parameters<typeof automation.perform>[0];
function unexpected(): never {
  throw new Error('Unexpected Hearts driver call');
}

function controls(selected: string[], stuck = '') {
  const pressed = new Set(selected);
  const events: string[] = [];
  const ui: Ui = {
    kind: 'hearts',
    launch: unexpected,
    close: unexpected,
    key: unexpected,
    snapshotHtml: unexpected,
    get(id) {
      const card = id.replace('table-card-', '');
      return {
        get: unexpected,
        tapAt: unexpected,
        drag: unexpected,
        layout: unexpected,
        input: unexpected,
        selectFile: unexpected,
        clear: unexpected,
        key: unexpected,
        scroll: unexpected,
        text: unexpected,
        expect: { visible: unexpected, hidden: unexpected, text: unexpected },
        async isVisible() {
          return SUITS_HANDS.white.includes(card);
        },
        async attribute(name) {
          expect(name).toBe('aria-pressed');
          return String(pressed.has(card));
        },
        async wait(state, options) {
          events.push([state, id, options?.timeoutMs].join('/'));
        },
        async tap(options) {
          events.push(['tap', id, options?.timeoutMs].join('/'));
          if (card === stuck || id === 'table-pass') return;
          if (!pressed.delete(card)) pressed.add(card);
        },
      };
    },
  };
  return { ui, pressed, events };
}

test('automated passing reconciles the visible selection, preserves selected cards and commits once', async () => {
  const table = newTable(SUITS_DEAL);
  const hand = handOf(table, 'white');
  expect(automation.choose(table.position, () => 0, null)).toBeNull();
  const choice = present(
    automation.choose(table.position, () => 0, hand),
    'choice'
  );
  expect(choice).toBe('QCKCAC');
  const { ui, pressed, events } = controls(['2C', 'QC']);
  await automation.perform(ui, 'table', choice);
  expect([...pressed]).toEqual(['QC', 'KC', 'AC']);
  expect(events).toEqual([
    'tap/table-card-2C/',
    'enabled/table-card-QC/',
    'enabled/table-card-KC/',
    'tap/table-card-KC/',
    'enabled/table-card-AC/',
    'tap/table-card-AC/',
    'enabled/table-pass/',
    'tap/table-pass/',
  ]);
  expect(pass(table, 'white', choice)).toBe(true);
  expect(pass(table, 'white', choice)).toBe(false);
});

test('failed selection stops before passing or touching the next card', async () => {
  const { ui, events } = controls([], 'KC');
  await expect(
    selectAndPassHeartsCards(ui, 'table', ['QC', 'KC', 'AC'], { timeoutMs: 80 })
  ).rejects.toThrow('Hearts did not select KC for the pass');
  expect(events).toEqual([
    'enabled/table-card-QC/80',
    'tap/table-card-QC/80',
    'enabled/table-card-KC/80',
    'tap/table-card-KC/80',
  ]);
});

test('the public table leads with two of clubs after four valid passes and ignores an undecodable gesture', async () => {
  const table = newTable(SUITS_DEAL);
  for (const side of ['white', 'black', 'red', 'blue'] as const) {
    const hand = handOf(table, side);
    const offered = heartsHands.proposals(table.position, hand);
    expect(offered).toHaveLength(11);
    expect(heartsHands.proposals(table.position, hand.slice(2))).toEqual([]);
    expect(pass(table, side, present(offered[0], 'pass'))).toBe(true);
  }
  const choice = present(
    automation.choose(table.position, () => 0, handOf(table, turn(table))),
    'lead'
  );
  expect(choice).toBe('2C');
  const { ui, events } = controls([]);
  await automation.perform(ui, 'table', '2C2C');
  expect(events).toEqual([]);
  await automation.perform(ui, 'table', choice);
  expect(events).toEqual(['enabled/table-card-2C/', 'tap/table-card-2C/']);
  expect(play(table, choice)).toBe(true);
});

test('a complete single deal exports a public score sheet and assigns all 52 moves to the right hands', () => {
  const start = present(
    rules.configuration?.apply(rules.initial(), 'single'),
    'single deal'
  );
  const table = newTable(SUITS_DEAL, start);
  playBots(table, () => 0);
  const finish = present(table.steps.at(-1), 'result');
  expect(finish.winner).toBe('black');
  const final = present(decodeHearts(table.position), 'final position');
  expect(seatsOfPlays(final).slice(0, 8)).toEqual([0, 1, 2, 3, 1, 2, 3, 0]);
  for (const seat of [0, 1, 2, 3] as const)
    expect(playedBy(final, seat)).toHaveLength(13);
  const record = game.capabilities.history.record(
    table.position,
    table.history,
    {
      participants: ['Amy', 'Ben', 'Cam', 'Dan'].map((name) => ({
        name,
        rating: null,
      })),
      outcome: present(finish.winner, 'winner'),
      reason: finish.reason,
      timeControl: null,
    }
  );
  expect(record.split('\n')).toEqual([
    '[Game "Hearts"]',
    '[Clock "-"]',
    '[South "Amy"]',
    '[West "Ben"]',
    '[North "Cam"]',
    '[East "Dan"]',
    '[Result "West"]',
    '[Scores "11, 0, 14, 1"]',
    '',
    table.steps.map((step) => step.label).join(' '),
  ]);
  expect(record).toContain('Cards passed left 2♣ Q♣ A♠ J♠');
  expect(record).not.toContain(SUITS_HANDS.white);
});

test('a matched game gives each card 30 seconds, and its winner is the lowest score among those who stayed', () => {
  const limit = present(
    game.registration.capabilities.matchmaking?.turnLimit,
    'the time limit of a matched Hearts turn'
  );
  expect(limit.seconds).toBe(30);
  const start = present(decodeHearts(rules.initial()), 'the first deal');
  const position = encodeHearts({ ...start, deal: 2, scores: [12, 4, 4, 6] });
  expect(limit.winners(position, ['white', 'black', 'red', 'blue'])).toEqual([
    'black',
    'red',
  ]);
  expect(limit.winners(position, ['white', 'red', 'blue'])).toEqual(['red']);
  expect(limit.winners(position, ['white', 'blue'])).toEqual(['blue']);
});
