import { present } from '@pkgs/assert-root-shared-ts/present';
export function isSpaceMiniplayerHidden(args: {
  readonly activeSpaceCount: number;
  readonly pathname?: string | undefined;
}): boolean {
  return args.activeSpaceCount === 0 || args.pathname === '/';
}

export type MiniplayerMode =
  | { readonly mode: 'hidden'; readonly spaceIds: readonly [] }
  | {
      readonly mode: 'single';
      readonly spaceIds: readonly [string];
      readonly primarySpaceId: string;
    }
  | {
      readonly mode: 'stack';
      readonly spaceIds: readonly string[];
      readonly primarySpaceId: string;
    };

export function resolveMiniplayerMode(
  spaceIds: readonly string[],
  options?: { readonly pathname?: string | undefined }
): MiniplayerMode {
  if (
    isSpaceMiniplayerHidden({
      activeSpaceCount: spaceIds.length,
      pathname: options?.pathname,
    })
  ) {
    return { mode: 'hidden', spaceIds: [] };
  }
  const primarySpaceId = present(spaceIds[0], 'spaceIds[0]');
  if (spaceIds.length === 1) {
    return {
      mode: 'single',
      spaceIds: [primarySpaceId],
      primarySpaceId,
    };
  }
  return {
    mode: 'stack',
    spaceIds,
    primarySpaceId,
  };
}
