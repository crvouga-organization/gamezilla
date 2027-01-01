import type { PortraitPurpose } from '@platform/ui-semantic-client/semantic-identity';
import type { JSX } from '@solidjs/web';
export type SpacePerson = {
  readonly id: string;
  readonly name: string;
  readonly avatarConfig: string | null;
  readonly bot: boolean;
};

type SpaceCardBadge = 'current' | 'live' | 'none';

export type SpaceCardData = {
  readonly spaceId: string;
  readonly title: string;
  readonly host: SpacePerson | null;
  readonly hostUsername: string | null;
  readonly badge: SpaceCardBadge;
  readonly active: boolean;
  readonly stopped?: boolean;
  readonly hostedByViewer: boolean;
  readonly localOnly?: boolean;
  readonly viewerId?: string | undefined;
  readonly hostHere: boolean;
  readonly guests: readonly SpacePerson[];
  readonly gameTitle?: string | null | undefined;
  readonly gameId?: string | null | undefined;
  readonly startedAt?: string | null | undefined;
  readonly canStop?: boolean | undefined;
  readonly canLeave?: boolean | undefined;
  readonly canRename?: boolean | undefined;
};

export type SpaceCardQuickActions = {
  readonly onStop?: ((spaceId: string) => void) | undefined;
  readonly onLeave?: ((spaceId: string) => void) | undefined;
  readonly onRename?: ((spaceId: string) => void) | undefined;
  readonly prepareCopyLink?:
    | ((spaceId: string) => (() => Promise<void>) | undefined)
    | undefined;
  readonly onCopyLink?: ((spaceId: string) => Promise<void> | void) | undefined;
};

export type SpaceCardDetailsData = {
  readonly spaceId: string;
  readonly title: string;
  readonly gameTitle?: string | null | undefined;
  readonly startedAt?: string | null | undefined;
  readonly canStop?: boolean | undefined;
  readonly canLeave?: boolean | undefined;
  readonly canRename?: boolean | undefined;
};

export const SpaceCardTestIds = {
  game: (spaceId: string) => `space-lobby-game-${spaceId}`,
  startedAt: (spaceId: string) => `space-lobby-started-at-${spaceId}`,
  menu: (spaceId: string) => `space-lobby-menu-${spaceId}`,
  stop: (spaceId: string) => `space-lobby-stop-${spaceId}`,
  leave: (spaceId: string) => `space-lobby-leave-${spaceId}`,
  rename: (spaceId: string) => `space-lobby-rename-${spaceId}`,
  copyLink: (spaceId: string) => `space-lobby-copy-link-${spaceId}`,
} as const;

export function nonEmptyCardFact(
  value: string | null | undefined
): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export type SpaceAccess = 'open' | 'join';
export type Directory = {
  readonly spaces: readonly SpaceCardData[];
  readonly onOpenSpace: (spaceId: string) => void;
  readonly cardActions?: SpaceCardQuickActions | undefined;
  readonly access: (space: SpaceCardData) => SpaceAccess;
  readonly member: (
    person: SpacePerson,
    purpose: PortraitPurpose
  ) => JSX.Element;
  readonly identify: (space: SpaceCardData) => string | undefined;
  readonly recordId: (spaceId: string) => string;
};
export type Listing = {
  readonly space: SpaceCardData;
  readonly directory: Directory;
};
