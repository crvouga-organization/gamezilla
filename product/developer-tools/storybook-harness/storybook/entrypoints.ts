export const previewAnnotations = [
  'product/games/chess/chess-board-client/src/chess-board/space-preview.example.tsx',
  'apps/stack/src/storybook-preview.example.tsx',
  'product/game-catalog/game-plugins-client/src/game-menu-preview.example.tsx',
];

export function isStorybookSource(path: string): boolean {
  return (
    previewAnnotations.includes(path) ||
    path.endsWith('.stories.tsx') ||
    path.endsWith('.example.tsx') ||
    path.includes('/tests/') ||
    path.includes('/storybook/') ||
    path.includes('/scripts/')
  );
}
