import { expect, test } from 'bun:test';
import {
  isStorybookSource,
  previewAnnotations,
} from '../storybook/entrypoints';

// regression: registered-storybook-preview-classified-as-production
test('registered product-shell preview may compose its Storybook fixture', () => {
  expect(
    isStorybookSource('apps/stack/src/storybook-preview.example.tsx')
  ).toBe(true);
  expect(previewAnnotations).toContain(
    'product/games/chess/chess-board-client/src/chess-board/space-preview.example.tsx'
  );
  for (const path of previewAnnotations)
    expect(isStorybookSource(path)).toBe(true);
});

test('unregistered app entrypoints and preview lookalikes remain production', () => {
  for (const path of [
    'apps/stack/src/main.ts',
    'apps/client/src/storybook-preview.ts',
    'product/play/game-session-client/src/storybook-preview.ts',
  ])
    expect(isStorybookSource(path)).toBe(false);
});
