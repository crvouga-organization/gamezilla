import { beforeAll, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { wordTilesGameClient } from '@product/word-tiles-client/word-tiles-game-client';
import {
  DEFAULT_LEXICON_KEY,
  loadLexicon,
} from '@product/word-tiles-shared/word-tiles-lexicon';
import {
  encodePuzzle,
  readPuzzle,
  wordTilesPuzzlePacks,
} from '@product/word-tiles-shared/word-tiles-puzzle';
import { wordTilesSeedPacks } from '@product/word-tiles-shared/word-tiles-seed-packs';

beforeAll(async () => {
  await loadLexicon(DEFAULT_LEXICON_KEY);
});

const relay = present(wordTilesSeedPacks[0]?.puzzles[0], 'opening relay');
const { rules } = wordTilesPuzzlePacks;
function start(definition: string) {
  const first = rules.initial(definition);
  if (!first.accepted) throw new Error('Cannot open the puzzle');
  return first.state;
}
function step(definition: string, before: string, action: string) {
  const result = rules.apply(definition, before, action);
  if (!result.accepted) throw new Error('Invalid test placement');
  return { definition, before, action, after: result.state };
}
function frameHint() {
  return present(
    wordTilesGameClient.puzzlePacks?.frame?.explainHint,
    'puzzle hint detail'
  );
}
function firstTwoRacks() {
  const { definition, witness } = relay;
  const first = step(
    definition,
    start(definition),
    present(witness[0], 'first rack')
  );
  const second = step(
    definition,
    first.after,
    present(witness[1], 'second rack')
  );
  return { first, second };
}

test('a finishing hint explains the actual board multiplier in a one-rack puzzle', () => {
  const d = readPuzzle(relay.definition);
  if (!d.valid) throw new Error('Invalid relay');
  const definition = encodePuzzle({
    ...d.value,
    rack: 'CAT',
    nextRacks: undefined,
    target: 5,
  });
  const before = start(definition);
  const action = present(
    wordTilesPuzzlePacks.hint?.(definition, before),
    'a playable hint'
  );
  const move = step(definition, before, action);
  expect(rules.complete(definition, move.after)).toBeTrue();
  expect(frameHint()(move)).toBe('Across from f8 · CAT 11 × 2 = 22 points.');
});

test('relay clues count only this rack and include existing letters in the word', () => {
  const { first, second } = firstTwoRacks();
  const last = step(
    relay.definition,
    second.after,
    present(relay.witness[2], 'third rack')
  );
  const explain = frameHint();
  expect(explain(first)).toBe('Across from g8 · CAT 5 × 2 = 10 points.');
  expect(explain(second)).toBe('Down from i8 · TOE 4 = 4 points.');
  expect(explain(last)).toBe('Across from g8 · CATS 8 = 8 points.');
  expect(explain({ ...second, after: last.after })).toBeNull();
  expect(
    explain({ ...last, action: 'rewind', after: second.after })
  ).toBeNull();
});

test('a blank makes two crossings without adding any face value', () => {
  const { second } = firstTwoRacks();
  const crossed = step(relay.definition, second.after, 'play:h9=6S');
  const explain = frameHint();
  expect(explain(crossed)).toBe(
    'Across from h9 · SO 1 + AS 1 = 2 points. Blank as S on h9.'
  );
  expect(explain({ ...crossed, definition: '?' })).toBeNull();
  expect(explain({ ...crossed, action: 'play:h9=0' })).toBeNull();
});
