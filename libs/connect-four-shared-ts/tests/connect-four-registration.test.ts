import { expect, test } from 'bun:test';
import { decodeConnectFour } from '@libs/connect-four-shared-ts/connect-four';
import { connectFourGameShared as game } from '@libs/connect-four-shared-ts/connect-four-game';
import { practiceStart } from '@libs/connect-four-shared-ts/connect-four-practice';
import { parseConnectFourColumn } from '@libs/connect-four-shared-ts/connect-four-rules';
import { evaluateVariantSteps } from '@libs/connect-four-shared-ts/connect-four-variant-bot';
import { present } from '@pkgs/assert-root-shared-ts/present';

const automation = game.automation.turns;
const rules = automation.rules;
const { history, matchmaking } = game.capabilities;
type Ui = Parameters<typeof automation.perform>[0];
function unexpected(): never {
  throw new Error('Unexpected Connect Four driver action');
}

function keyboard(events: string[]): Ui {
  return {
    kind: 'keyboard',
    launch: unexpected,
    close: unexpected,
    key: unexpected,
    snapshotHtml: unexpected,
    get: (id) => ({
      key(key) {
        return new Promise<void>((resolve) => {
          events.push(id + ' ' + key);

          resolve();
        });
      },
      wait(state) {
        return new Promise<void>((resolve) => {
          events.push(
            id +
              ' ' +
              (typeof state === 'string' ? state : JSON.stringify(state))
          );

          resolve();
        });
      },
      get: unexpected,
      tap: unexpected,
      attribute: unexpected,
      drag: unexpected,
      tapAt: unexpected,
      scroll: unexpected,
      expect: { text: unexpected, visible: unexpected, hidden: unexpected },
      isVisible: unexpected,
      layout: unexpected,
      text: unexpected,
      selectFile: unexpected,
      clear: unexpected,
      input: unexpected,
    }),
  };
}

const line = Array.from('200114333526');
test('automation selects a winning pop, changes mode before the column and stops on the win', async () => {
  const moves = line.map((c) => 'p71:' + c);
  const board = rules.replay(moves, moves.length);
  const chosen = present(
    automation.choose(board, () => 0, null),
    'winning pop'
  );
  expect(chosen).toBe('p71:p3');
  const events: string[] = [];
  await automation.perform(keyboard(events), 'match', chosen);
  expect(events).toEqual([
    'match-pop enter',
    'match-column-4 enabled',
    'match-column-4 enter',
  ]);
  const played = present(rules.play(board, chosen, '', moves), 'win');
  expect(played.winner).toBe('white');
  expect(played.label).toBe('Pop 4');
  expect(matchmaking.notice.ending(present(played.reason, 'reason'))).toBe(
    'Four in a row.'
  );
  expect(automation.choose(played.position, () => 0, null)).toBeNull();
  const practice = practiceStart(decodeConnectFour(played.position));
  expect(practice).toEqual(
    decodeConnectFour(rules.replay(moves, moves.length - 1))
  );
  const record = history.record(played.position, played.history, {
    participants: [
      { name: 'Red', rating: null },
      { name: 'Yellow', rating: null },
    ],
    outcome: 'white',
    reason: played.reason,
    timeControl: null,
  });
  expect(JSON.parse(record)).toMatchObject({
    game: 'connect-four',
    position: played.position,
    ruleset: 'pop-out-7x6-bo1-v2',
  });
});

test('the same pop wins a round but preserves the next opening in a best-of-three series', () => {
  const moves = line.map((c) => 'p72:' + c);
  const board = rules.replay(moves, moves.length);
  const choice = present(
    automation.choose(board, () => 0, null, 'hard'),
    'round-winning pop'
  );
  expect(choice).toBe('p72:p3');
  const evaluated = evaluateVariantSteps(decodeConnectFour(board));
  expect(evaluated[0]).toMatchObject({
    kind: 'pop',
    column: 3,
    forced: 'win',
    mateInPlies: 1,
  });
  expect(
    evaluated.filter((step) => step.forced === 'win' && step.mateInPlies === 1)
  ).toHaveLength(1);
  const next = present(rules.play(board, choice, '', moves), 'round');
  expect(next.winner).toBeNull();
  expect(next.reason).toBeNull();
  expect(decodeConnectFour(next.position)).toMatchObject({
    round: 2,
    scores: [1, 0],
    roundMoves: 0,
  });
  const order = rules.turnOrder;
  if (typeof order !== 'function')
    throw new Error('Expected variant turn order');
  expect(order(next.position)).toBe('rules');
  expect(order(rules.initial())).toBe('rotation');
  const opening = present(
    automation.choose(next.position, () => 0, null, 'hard'),
    'next opening'
  );
  expect(rules.legal(next.position)).toContain(opening);
  expect(rules.configuration?.apply('invalid', 'series-3')).toBeNull();
});

test('wide drops use one-based controls and malformed classic or pop actions emit no gestures', async () => {
  const events: string[] = [];
  const ui = keyboard(events);
  expect(parseConnectFourColumn('6')).toBe(6);
  for (const action of ['7', '08', 'p4', 'c71:0', 'p81:8', 'c91:p8']) {
    expect(parseConnectFourColumn(action)).toBeNull();
    await expect(automation.perform(ui, 'board', action)).rejects.toThrow(
      'Invalid automated Connect Four action'
    );
  }
  expect(events).toEqual([]);
  const wide = rules.replay(['p91:8'], 0);
  expect(rules.legal(wide)).toContain('p91:8');
  await automation.perform(ui, 'board', 'p91:8');
  expect(events).toEqual(['board-column-9 enabled', 'board-column-9 enter']);
});

test('classic exports retain one-based columns and notices label the correct clock owner', () => {
  const sequence = Array.from('0101010');
  const final = rules.replay(sequence, sequence.length);
  const record = history.record(final, sequence.join(''), {
    participants: [
      { name: 'Red', rating: null },
      { name: 'Yellow', rating: null },
    ],
    outcome: 'white',
    reason: 'four in a row',
    timeControl: null,
  });
  expect(JSON.parse(record)).toMatchObject({
    ruleset: 'classic-7x6-v1',
    columns: [1, 2, 1, 2, 1, 2, 1],
  });
  for (const [side, name] of [
    ['white', 'Red'],
    ['black', 'Yellow'],
  ] as const) {
    expect(matchmaking.notice.side(side)).toBe(name);
    expect(matchmaking.notice.timeoutDraw(side)).toBe(
      name + ' ran out of time, but the other side cannot win.'
    );
  }
  expect(matchmaking.notice.ending('checkmate')).toBeUndefined();
});

test('recognizes checks the c4 prefix before decoding non-Connect-Four positions', () => {
  expect(rules.recognizes(rules.initial())).toBe(true);
  expect(rules.recognizes('c4:not-valid')).toBe(false);
  expect(rules.recognizes('pong:{"phase":"playing"}')).toBe(false);
  expect(
    rules.recognizes(
      'lc:L1;40;28;2;15;2;c;0;1;0,0;-;-;9,6,R1/30,21,L1;;249.a620.b249.'
    )
  ).toBe(false);
  expect(
    rules.recognizes('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')
  ).toBe(false);
});
