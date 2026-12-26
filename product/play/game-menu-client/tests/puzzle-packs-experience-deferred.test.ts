import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const menuChoices = readFileSync(
  new URL('../src/game-menu-choices.tsx', import.meta.url),
  'utf8'
);

// regression: game-menu-deferred-chunk
test('puzzle pack screens load apart from the game menu', () => {
  const experience = '@product/game-puzzle-client/puzzle-packs-experience';
  expect(menuChoices).not.toMatch(
    new RegExp(
      String.raw`import\s*\{[^}]*PuzzlePacksExperience[^}]*\}\s*from\s*['"]${experience}['"]`
    )
  );
  expect(menuChoices.replace(/\s+/g, '')).toContain(`import('${experience}')`);
  expect(menuChoices).toContain('deferredComponent(');
});
