import { expect, test } from 'bun:test';
import {
  decodeConnectFour,
  encodeConnectFour,
  newConnectFour,
  playStep,
  winningDrops,
} from '@libs/connect-four-shared-ts/connect-four';
import { connectFourNoticeText } from '@libs/connect-four-shared-ts/connect-four-notice-text';
import { connectFourRules as rules } from '@libs/connect-four-shared-ts/connect-four-rules';
import { legalSteps } from '@libs/connect-four-shared-ts/connect-four-variants';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { type Frame, match, reasonFor, variants } from './match-oracle';

test('replay refuses invalid ply offsets instead of clamping or rounding them', () => {
  for (const actions of [
    ['0', '1'],
    ['p92:8', 'p92:6'],
  ]) {
    for (const ply of [-1, 0.5, 3, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => rules.replay(actions, ply)).toThrow(
        'Invalid Connect Four replay position'
      );
    }
  }
});

test('a corrupt suffix cannot be played, but an earlier valid prefix remains replayable', () => {
  const actions = ['p92:8', 'p92:6'];
  const position = 'c4:2:p92:8,6';
  for (const bad of [
    'p92:9',
    'p92:08',
    'p92:p6',
    'p92:',
    'p91:8',
    'p92:8,0',
    '8',
  ]) {
    const corrupt = [...actions, bad];
    expect(rules.play(position, bad, 'p92:8,6', actions)).toBeNull();
    expect(() => rules.replay(corrupt, corrupt.length)).toThrow();
    expect(rules.replay(corrupt, actions.length)).toBe(position);
  }
  for (const bad of ['9', '08', 'p6', '', 'p92:8', '8,0,']) {
    expect(rules.recognizes(position + ',' + bad)).toBe(false);
  }
});

function readToken(token: string) {
  const pop = token.startsWith('p');
  const column = Number(token.slice(pop ? 1 : 0));
  const label = (pop ? 'Pop ' : '') + String(column + 1);
  const step = pop
    ? ({ kind: 'pop', column } as const)
    : ({ kind: 'drop', column } as const);
  return { step, label };
}

function checkOptions(game: ReturnType<typeof newConnectFour>, frame: Frame) {
  expect(legalSteps(game)).toEqual(
    frame.tokens.map((token) => readToken(token).step)
  );
  expect([winningDrops(game, 1), winningDrops(game, 2)]).toEqual(frame.threats);
}

function checkState(game: ReturnType<typeof newConnectFour>, frame: Frame) {
  expect(game.board).toEqual(frame.board);
  expect(game.winning).toEqual(frame.winning);
  expect(game.turn).toBe(frame.turn);
  expect(game.scores).toEqual(frame.scores);
  expect(game.round).toBe(frame.round);
  expect(game.roundMoves).toBe(frame.roundMoves);
  expect(game.result).toBe(frame.result);
}

for (const spec of variants) {
  test(`independent mask model and public replay agree for ${spec.tag}`, () => {
    const { config, prefix } = spec;
    const version = prefix === '' ? 'c4:1:' : 'c4:2:';
    const tokens: string[] = [];
    const actions: string[] = [];
    const records = [];
    let game = newConnectFour(config);
    let position = version + prefix;
    let history = '';
    expect(encodeConnectFour(game)).toBe(position);
    for (const frame of match(spec)) {
      const { step, label } = readToken(frame.token);
      const action = prefix + frame.token;
      const before = position;
      const priorHistory = history;
      const checkpoint =
        frame.count === 1 || frame.ends || frame.count % 16 === 0;
      checkOptions(game, frame);
      tokens.push(frame.token);
      history = prefix + tokens.join(prefix ? ',' : '');
      position = version + history;
      game = present(playStep(game, step), action);
      expect(encodeConnectFour(game)).toBe(position);
      checkState(game, frame);
      if (checkpoint) {
        expect(rules.legal(before)).toEqual(
          frame.tokens.map((token) => prefix + token)
        );
        const played = present(
          rules.play(before, action, priorHistory, actions),
          action
        );
        expect(played.position).toBe(position);
        expect(played.history).toBe(history);
        expect(played.turn).toBe(frame.turn === 1 ? 'white' : 'black');
        expect(played.winner).toBe(
          ([null, 'white', 'black', 'draw'] as const)[frame.result]
        );
        expect(played.label).toBe(label);
        expect(played.reason).toBe(reasonFor(spec, frame));
        expect(rules.replay([...actions, action], actions.length + 1)).toBe(
          position
        );
      }
      actions.push(action);
      records.push({ action, label, before, after: position });
    }
    expect(game.result).not.toBe(0);
    expect(decodeConnectFour(position)).toEqual(game);
    expect(rules.moves(position, history, actions)).toEqual(records);
    expect(rules.replay(actions, 0)).toBe(version + prefix);
    expect(rules.legal(position)).toEqual([]);
    const extra = prefix + '0';
    expect(rules.play(position, extra, history, actions)).toBeNull();
    expect(() =>
      rules.replay([...actions, extra], actions.length + 1)
    ).toThrow();
    expect(rules.recognizes(position + (prefix ? ',0' : '0'))).toBe(false);
  });
}

test('a repeated Pop Out cycle draws at the round limit and cannot continue the series past eight draws', () => {
  const cycle = ['0', '1', 'p0', 'p1'];
  const tokens = Array.from({ length: 21 * 8 }, () => cycle).flat();
  const position = 'c4:2:p72:' + tokens.slice(0, -1).join(',');
  const before = decodeConnectFour(position);
  expect(before.round).toBe(8);
  expect(before.roundMoves).toBe(83);
  expect(before.scores).toEqual([0, 0]);
  expect(before.result).toBe(0);
  const played = present(rules.play(position, 'p72:p1', '', []), 'final pop');
  expect(played.winner).toBe('draw');
  expect(played.reason).toBe('round limit');
  expect(
    rules.replay(
      tokens.map((token) => 'p72:' + token),
      tokens.length
    )
  ).toBe(played.position);
  expect(rules.legal(played.position)).toEqual([]);
});

const draw = '151104336246566510422062333440311400225556';

function scriptedEnding(tag: string, tokens: string[]) {
  const spec = present(
    variants.find((variant) => variant.tag === tag),
    tag
  );
  const choices = tokens.values();
  const frames = [
    ...match(spec, () => present(choices.next().value, 'action')),
  ];
  expect(frames).toHaveLength(tokens.length);
  const final = present(frames.at(-1), 'final frame');
  const actions = tokens.map((token) => spec.prefix + token);
  const before = rules.replay(actions, actions.length - 1);
  const action = present(actions.at(-1), 'final action');
  const played = present(
    rules.play(before, action, '', actions.slice(0, -1)),
    action
  );
  expect(played.position).toBe(rules.replay(actions, actions.length));
  const game = decodeConnectFour(played.position);
  checkState(game, final);
  expect(played.reason).toBe(reasonFor(spec, final));
  return { game, played };
}

test('an unclinched series ends at its round limit even on a seven-disc winning line', () => {
  const { game, played } = scriptedEnding(
    'c72',
    Array.from(draw.repeat(7) + '0101010')
  );
  expect(game.round).toBe(8);
  expect(game.roundMoves).toBe(7);
  expect(game.board.filter(Boolean)).toHaveLength(7);
  expect(game.scores).toEqual([0, 1]);
  expect(played.winner).toBe('draw');
  expect(played.reason).toBe('round limit');
  expect(
    connectFourNoticeText.ending(present(played.reason, 'draw reason'))
  ).toBe('Round limit reached. Series drawn.');
});

test('a clinching point in the final round wins the series', () => {
  const { game, played } = scriptedEnding(
    'c72',
    Array.from(draw.repeat(6) + '01010121' + '0101010')
  );
  expect(game.round).toBe(8);
  expect(game.scores).toEqual([0, 2]);
  expect(played.winner).toBe('black');
  expect(played.reason).toBe('match series');
});

test('single-round draws distinguish a full board from the Pop Out move limit', () => {
  const cycle = ['0', '1', 'p0', 'p1'];
  const tokens = Array.from({ length: 21 }, () => cycle).flat();
  expect(scriptedEnding('c71', Array.from(draw)).played.reason).toBe(
    'full board'
  );
  expect(scriptedEnding('p71', tokens).played.reason).toBe('move limit');
});
