export const PRODUCT_COMPONENT_PACKAGES: ReadonlySet<string> = new Set([
  '@pkgs/battleship-board-client-ts',
  '@pkgs/chess-board-root-client-ts',
  '@pkgs/collab-ui-client-ts',
  '@pkgs/feedback-client-ts',
  '@pkgs/game-board-ui-client-ts',
  '@pkgs/game-companion-client-ts',
  '@pkgs/game-sensory-client-ts',
  '@pkgs/game-ui-client-ts',
  '@pkgs/harness-console-client-ts',
  '@pkgs/hearts-board-client-ts',
  '@pkgs/quoridor-board-client-ts',
  '@pkgs/sokoban-board-client-ts',
  '@pkgs/space-ui-client-ts',
  '@pkgs/turn-game-client-ts',
  '@pkgs/ui-records-client-ts',
  '@pkgs/ui-shell-client-ts',
]);

type PackageIdentity = { readonly name: string; readonly tier: string };

export function isComponentPackage({ name, tier }: PackageIdentity): boolean {
  return tier === 'platform' || PRODUCT_COMPONENT_PACKAGES.has(name);
}

export function isFeaturePackage(owner: PackageIdentity): boolean {
  return owner.tier === 'product' && !isComponentPackage(owner);
}
