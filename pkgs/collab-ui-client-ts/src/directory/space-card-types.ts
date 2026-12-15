import type { PortraitPurpose } from '@pkgs/ui-semantic-client-ts/semantic-identity';
import type { JSX } from '@solidjs/web';
export type SpacePerson = {
  readonly id: string;
  readonly name: string;
  readonly avatarConfig: string | null;
  readonly bot: boolean;
};

export type SpaceCardBadge = 'current' | 'live' | 'none';

export type SpaceCardData = {
  readonly spaceId: string;
  readonly title: string;
  readonly host: SpacePerson | null;
  readonly hostUsername: string | null;
  readonly badge: SpaceCardBadge;
  readonly active: boolean;
  readonly stopped?: boolean;
  readonly hostedByViewer: boolean;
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

export function nonEmptyCardFact(
  value: string | null | undefined
): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function hasSpaceCardFacts(space: SpaceCardDetailsData): boolean {
  return (
    nonEmptyCardFact(space.gameTitle) !== null ||
    nonEmptyCardFact(space.startedAt) !== null
  );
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
