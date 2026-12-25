import { describe, expect, test } from 'bun:test';
import { bannedWordViolations } from './banned-words';

function hits(text: string): number {
  return bannedWordViolations({ paths: [], files: [{ path: 'f.ts', text }] })
    .length;
}

describe('bannedWordViolations', () => {
  test('e2e is banned as a word, segment, constant or identifier part', () => {
    expect(hits('run the e2e suite')).toBe(1);
    expect(hits('"test:e2e": "bun run x"')).toBe(1);
    expect(hits('VITE_E2E=1')).toBe(1);
    expect(hits('const e2eHooks = true;')).toBe(1);
    expect(hits('function ChessPuzzleE2eHints() {}')).toBe(1);
    expect(hits('type ReviewE2E = {}')).toBe(1);
    expect(hits('End to end, E2E.')).toBe(1);
  });

  test('chess moves and hex digests are not the word', () => {
    expect(hits("play(FEN.start, 'e2e4', 'e7e5')")).toBe(0);
    expect(hits("parseUci('E2E4')")).toBe(0);
    expect(hits('"zh:9fbb857fe2edbfaf0f4d6bf4"')).toBe(0);
    expect(hits('"82ef2fe2e"')).toBe(0);
  });

  test('a path segment is reported with the replacement', () => {
    const out = bannedWordViolations({
      paths: ['tests/e2e/support/open.ts', 'tests/harness/open.ts'],
      files: [],
    });
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('tests/e2e/support/open.ts');
    expect(out[0]).toContain('test:spec');
  });

  test('each offending line is reported with its number', () => {
    const out = bannedWordViolations({
      paths: [],
      files: [{ path: 'a.md', text: 'fine\nan e2e test\nfine' }],
    });
    expect(out).toEqual([expect.stringContaining('a.md:2:')]);
  });

  test('debt markers, ledgers and baselines are banned', () => {
    expect(hits('// TODO: later')).toBe(1);
    expect(hits('/* FIXME */')).toBe(1);
    expect(hits('# HACK around it')).toBe(1);
    expect(hits('known technical debt')).toBe(1);
    expect(hits("category: 'FEATURE_DEBT'")).toBe(1);
    expect(hits('a hub grandfathered at 76 files')).toBe(1);
    expect(hits('the ledger has a pinned count')).toBe(1);
  });

  test('a todo list feature or a sentinel value is not a debt marker', () => {
    expect(hits("const title = 'todo/title';")).toBe(0);
    expect(hits("process.env.X = 'TODO';")).toBe(0);
    expect(hits('a customer in debt')).toBe(0);
  });

  test('the policy files may name the rule they enforce', () => {
    const out = bannedWordViolations({
      paths: [],
      files: [
        {
          path: 'platform/build/workspace-cli-harness/cache-hygiene.json',
          text: '"grandfathered": {}',
        },
      ],
    });
    expect(out).toEqual([]);
  });
});

describe('the former name of the companion', () => {
  test('the companion is never called by its former name', () => {
    expect(hits("import { x } from '@platform/game-coach-client/x';")).toBe(1);
    expect(hits('export type CoachState = {};')).toBe(1);
    expect(hits('const COACH_MEMORY = 1;')).toBe(1);
    expect(hits('function useCoach() {}')).toBe(1);
    expect(hits('[data-coach-focus]')).toBe(1);
    expect(hits('Then the coach says nothing')).toBe(1);
    expect(hits('const companion = useCompanion();')).toBe(0);
  });

  test('a path with the former name is reported', () => {
    const out = bannedWordViolations({
      paths: [
        'platform/db/game-coach-client/src/x.ts',
        'platform/db/a/companion.ts',
      ],
      files: [],
    });
    expect(out).toEqual([
      expect.stringContaining('platform/db/game-coach-client/src/x.ts'),
    ]);
  });

  test("Chess.com's own Coach and the word game's dictionary keep the word", () => {
    expect(hits("label: 'Chess.com coach beside the board',")).toBe(0);
    expect(hits("screenshot: 'chess-com-play-coach-2.png',")).toBe(0);
    expect(
      bannedWordViolations({
        paths: ['docs/captures/chess-com-play-coach-choose-coach-1.png'],
        files: [
          {
            path: 'product/games/word-tiles/word-tiles-shared/src/word-tiles-lexicon-enable-data.ts',
            text: "'coach','coached','coaches'",
          },
        ],
      })
    ).toEqual([]);
  });
});
