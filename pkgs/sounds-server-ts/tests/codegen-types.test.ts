import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import ts from 'typescript';

const tempDirs: string[] = [];
const REPO_ROOT = path.resolve(import.meta.dir, '../../..');
const GENERATED_PATH = path.resolve(
  REPO_ROOT,
  'pkgs/sounds-shared-ts/src/sounds.generated'
);

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    removeTree(dir);
  }
});

async function typecheckSnippet(code: string): Promise<{
  readonly ok: boolean;
  readonly messages: readonly string[];
}> {
  const dir = await mkdtemp(path.join(tmpdir(), 'sound-types-test-'));
  tempDirs.push(dir);
  const entry = path.join(dir, 'fixture.ts');
  await writeFile(entry, code, 'utf8');
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    skipLibCheck: true,
    paths: {
      '@pkgs/turn-game-shared-ts/*': [
        path.resolve(REPO_ROOT, 'pkgs/turn-game-shared-ts/src/*.ts'),
      ],
      '@pkgs/ui-root-shared-ts/*': [
        path.resolve(REPO_ROOT, 'pkgs/ui-root-shared-ts/src/*.ts'),
      ],
    },
  };
  const program = ts.createProgram([entry], options);
  const diagnostics = ts
    .getPreEmitDiagnostics(program)
    .filter((d) => d.file?.fileName === entry);
  const messages = diagnostics.map((d) =>
    ts.flattenDiagnosticMessageText(d.messageText, '\n')
  );
  return { ok: messages.length === 0, messages };
}

describe('generated sound client compile-time safety', () => {
  test('valid lookups compile while removed IDs, invalid events, invalid themes, and unchecked nulls fail tsc', async () => {
    const valid = await typecheckSnippet(`
      import { sounds } from ${JSON.stringify(GENERATED_PATH)};
      const oak = sounds.get('tabletop.oak.move');
      const firstUrl: string = oak.variants[0].url;
      const move = sounds.forEvent('game.move', 'light');
      const maybeUrl: string | null = move === null ? null : move.variants[0].url;
      void firstUrl;
      void maybeUrl;
    `);
    expect(valid).toEqual({ ok: true, messages: [] });

    const invalidSnippets = [
      `import { sounds } from ${JSON.stringify(GENERATED_PATH)}; sounds.get('removed.legacy.sound');`,
      `import { sounds } from ${JSON.stringify(GENERATED_PATH)}; sounds.forEvent('game.nonexistent');`,
      `import { sounds } from ${JSON.stringify(GENERATED_PATH)}; sounds.forEvent('game.move', 'neon');`,
      `import { sounds } from ${JSON.stringify(GENERATED_PATH)}; const m = sounds.forEvent('game.move'); const u: string = m.variants[0].url; void u;`,
    ];
    for (const snippet of invalidSnippets) {
      expect((await typecheckSnippet(snippet)).ok).toBe(false);
    }
  }, 30_000);
});
