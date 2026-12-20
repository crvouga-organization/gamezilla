import { expect, test } from 'bun:test';
import { PRODUCT_NAME } from '@libs/product-identity-shared-ts/product-identity';
import { flush } from 'solid-js';
import {
  type AnalysisSource,
  createAnalysisLine,
} from '../src/companion-analysis';
import { decodeVariation, encodeVariation } from '../src/variation-transfer';

const longest = 'x'.repeat(64);
const oversized = longest + 'x';

function fixture(id = 'trail', before = 'root'): AnalysisSource {
  const actions = ['open', 'step', 'reply', 'finish', longest, oversized, ''];
  return {
    notebook: { owner: 'alice', record: 'private-record' },
    viewer: 'black',
    suggest: () => null,
    game: {
      id,
      Board: () => null,
      canFlip: false,
      sideLabel: (side) => side,
      endingDescription: (reason) => reason,
    },
    moves: [
      { before: 'start', action: 'open', after: before, label: 'Opening' },
      {
        before,
        action: 'step',
        after: before + '.step',
        label: 'Recorded move',
      },
    ],
    rules: {
      initial: () => 'start',
      legal: () => actions,
      play(position, action, history, prefix) {
        if (action === 'error') throw new Error('Invalid move');
        if (!actions.includes(action)) return null;
        if (
          action === 'reply' &&
          (position !== before + '.step' ||
            history !== 'step' ||
            prefix.join() !== 'open,step')
        )
          return null;
        return {
          position: action === 'open' ? before : position + '.' + action,
          history: action,
          label: action.toUpperCase(),
          turn: prefix.length % 2 ? 'white' : 'black',
          winner: action === 'finish' ? 'draw' : null,
          reason: null,
        };
      },
    },
  };
}

function packet(...fields: unknown[]) {
  return PRODUCT_NAME + '/1 ' + JSON.stringify(fields);
}

test('shares only the game, position, ply and moves across notebooks', () => {
  const source = fixture();
  const actions = ['step', 'reply', 'finish'];
  const raw = packet('trail', 1, 'root', actions);
  expect(encodeVariation(source, 1, actions)).toBe(raw);
  const other = { ...source, notebook: { owner: 'bob', record: 'other' } };
  const entry = decodeVariation(other, raw);
  if (!entry) throw new Error('Expected a shared line');
  expect(entry.index).toBe(1);
  expect(entry.before).toBe('root');
  expect(entry.path.map((move) => move.action)).toEqual(actions);
  const line = createAnalysisLine(other, 1, () => null);
  expect(line?.restore(entry)).toBe(true);
  flush();
  expect(line?.position()).toBe('root.step.reply.finish');
  expect(line?.canPlay()).toBe(false);
});

test('a checked line cannot be applied to another source, index or changed position', () => {
  const source = fixture();
  const entry = decodeVariation(source, packet('trail', 1, 'root', ['step']));
  if (!entry) throw new Error('Expected a shared line');
  const other = createAnalysisLine(fixture(), 1, () => null);
  const earlier = createAnalysisLine(source, 0, () => null);
  expect(other?.restore(entry)).toBe(false);
  expect(earlier?.restore(entry)).toBe(false);
  const moves = source.moves.map((move) => ({ ...move }));
  const changed = { ...source, moves };
  const line = createAnalysisLine(changed, 1, () => null);
  const stale = decodeVariation(changed, packet('trail', 1, 'root', ['step']));
  const recorded = moves[1];
  if (!recorded || !line || !stale) throw new Error('Expected a shared line');
  recorded.before = 'another position';
  expect(line.restore(stale)).toBe(false);
  flush();
  expect(line.replies()).toHaveLength(0);
});

test('private hands and private setups prevent both export and import', () => {
  const source = fixture();
  const hidden: AnalysisSource['rules'][] = [
    {
      ...source.rules,
      hands: {
        deal: () => 'secret',
        hand: () => 'secret',
        resolve: () => ({ refusal: 'hidden' }),
        proposals: () => [],
      },
    },
    {
      ...source.rules,
      setup: {
        accept: () => null,
        random: () => 'secret',
        resolve: () => null,
      },
    },
  ];
  for (const rules of hidden) {
    const game = { ...source, rules };
    expect(encodeVariation(game, 1, ['step'])).toBeNull();
    expect(
      decodeVariation(game, packet('trail', 1, 'root', ['step']))
    ).toBeNull();
  }
});

test('requires a supported game, matching position and recorded ply', () => {
  const source = fixture();
  const raw = packet('trail', 1, 'root', ['step']);
  expect(decodeVariation(fixture('other-trail'), raw)).toBeNull();
  expect(decodeVariation(fixture('trail', 'other'), raw)).toBeNull();
  expect(
    decodeVariation(source, packet('trail', 0, 'root', ['step']))
  ).toBeNull();
  expect(encodeVariation(fixture(''), 1, ['step'])).toBeNull();
  expect(
    decodeVariation(fixture(''), packet('', 1, 'root', ['step']))
  ).toBeNull();
  for (const index of [-1, 0.5, 2]) {
    expect(encodeVariation(source, index, ['step'])).toBeNull();
    expect(
      decodeVariation(source, packet('trail', index, 'root', ['step']))
    ).toBeNull();
  }
});

test('rejects malformed data, unknown versions and injected review metadata', () => {
  const source = fixture();
  const fields = ['trail', 1, 'root', ['step']];
  for (const raw of [
    '',
    PRODUCT_NAME + '/1 [',
    PRODUCT_NAME + '/1 null',
    PRODUCT_NAME + '/1 {}',
    JSON.stringify(fields),
    PRODUCT_NAME + '/2 ' + JSON.stringify(fields),
    packet(...fields, { practice: { white: { due: 0 } } }),
    packet('trail', '1', 'root', ['step']),
    packet('trail', 1, 'root'),
    packet('trail', 1, 'root', 'step'),
    packet('trail', 1, 'root', ['step', null]),
    packet('trail', 1, 'root', [1]),
  ])
    expect(decodeVariation(source, raw)).toBeNull();
});

test('checks the entire line for illegal actions and stops at a terminal result', () => {
  const source = fixture();
  const steps = Array.from({ length: 7 }, () => 'step');
  for (const actions of [
    [],
    [''],
    ['reply'],
    [...steps, 'illegal'],
    [...steps, 'error'],
    [...steps, 'finish', 'step'],
  ]) {
    expect(encodeVariation(source, 1, actions)).toBeNull();
    expect(
      decodeVariation(source, packet('trail', 1, 'root', actions))
    ).toBeNull();
  }
});

test('accepts 128 moves of 64 characters and rejects either excess', () => {
  const source = fixture();
  const limit = Array.from({ length: 128 }, () => longest);
  const raw = packet('trail', 0, 'start', limit);
  expect(encodeVariation(source, 0, limit)).toBe(raw);
  expect(decodeVariation(source, raw)?.path.map((move) => move.action)).toEqual(
    limit
  );
  for (const actions of [[...limit, 'step'], [oversized]]) {
    expect(encodeVariation(source, 0, actions)).toBeNull();
    expect(
      decodeVariation(source, packet('trail', 0, 'start', actions))
    ).toBeNull();
  }
});

test('counts the entire transfer including the version prefix toward the size limit', () => {
  const moves = ['step'];
  const before = 'x'.repeat(16_384 - packet('trail', 1, '', moves).length);
  const raw = packet('trail', 1, before, moves);
  const source = fixture('trail', before);
  expect(encodeVariation(source, 1, moves)).toBe(raw);
  expect(decodeVariation(source, raw)?.before).toBe(before);
  expect(decodeVariation(source, raw + '\n')).toBeNull();
  const over = fixture('trail', before + 'x');
  expect(encodeVariation(over, 1, moves)).toBeNull();
  expect(
    decodeVariation(over, packet('trail', 1, before + 'x', moves))
  ).toBeNull();
});
