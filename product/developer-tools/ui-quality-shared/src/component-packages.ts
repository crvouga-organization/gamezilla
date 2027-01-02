export const PRODUCT_COMPONENT_PACKAGES: ReadonlySet<string> = new Set([
  '@product/battleship-board-client',
  '@product/chess-board-client',
  '@product/collab-ui-client',
  '@product/feedback-client',
  '@product/game-board-ui-client',
  '@product/game-companion-client',
  '@product/game-sensory-client',
  '@product/game-ui-client',
  '@product/test-console-client',
  '@product/hearts-board-client',
  '@product/quoridor-board-client',
  '@product/sokoban-board-client',
  '@product/space-setup-client',
  '@product/space-ui-client',
  '@product/turn-game-client',
  '@product/ui-records-client',
  '@product/ui-shell-client',
]);

type PackageIdentity = { readonly name: string; readonly tier: string };

export function isComponentPackage({ name, tier }: PackageIdentity): boolean {
  return tier === 'platform' || PRODUCT_COMPONENT_PACKAGES.has(name);
}

export function isFeaturePackage(owner: PackageIdentity): boolean {
  return owner.tier === 'product' && !isComponentPackage(owner);
}
