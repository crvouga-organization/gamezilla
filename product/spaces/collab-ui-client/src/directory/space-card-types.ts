import type { PortraitPurpose } from '@platform/ui-semantic-client/semantic-identity';
import type { JSX } from '@solidjs/web';

export type SpacePerson = {
  readonly id: string;
  readonly name: string;
  readonly avatarConfig: string | null;
  readonly bot: boolean;
};

type SpaceCardBadge = 'current' | 'live' | 'none';

export type SpaceCardModeKind =
  | 'vs-human'
  | 'vs-bot'
  | 'multiplayer'
  | 'tournaments'
  | 'puzzle'
  | 'puzzle-library'
  | 'daily'
  | 'classroom'
  | 'history'
  | 'settings';

export type SpaceCardStatusKind =
  | 'playing'
  | 'lesson'
  | 'choosing'
  | 'waiting'
  | 'idle'
  | 'offline'
  | 'ready'
  | 'live';

export type SpaceCardControlState =
  | 'controlling'
  | 'spectating'
  | 'released'
  | 'none';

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
  readonly modeKind?: SpaceCardModeKind | null | undefined;
  readonly modeLabel?: string | null | undefined;
  readonly statusKind?: SpaceCardStatusKind | undefined;
  readonly statusLabel?: string | null | undefined;
  readonly controlState?: SpaceCardControlState | undefined;
  readonly realtime?: boolean | undefined;
  readonly previewSubscribed?: boolean | undefined;
  readonly startedAt?: string | null | undefined;
  readonly canStop?: boolean | undefined;
  readonly canLeave?: boolean | undefined;
  readonly canRename?: boolean | undefined;
};

export type SpaceCardQuickActions = {
  readonly onClose?: ((spaceId: string) => void) | undefined;
  readonly onStop?: ((spaceId: string) => void) | undefined;
  readonly onLeave?: ((spaceId: string) => void) | undefined;
  readonly onRename?: ((spaceId: string) => void) | undefined;
  readonly prepareCopyLink?:
    | ((spaceId: string) => (() => Promise<void>) | undefined)
    | undefined;
  readonly onCopyLink?: ((spaceId: string) => Promise<void> | void) | undefined;
  readonly onPreviewHover?:
    | ((spaceId: string, hovering: boolean) => void)
    | undefined;
  readonly onToggleSubscribe?: ((spaceId: string) => void) | undefined;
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
  mode: (spaceId: string) => `space-lobby-mode-${spaceId}`,
  status: (spaceId: string) => `space-lobby-status-${spaceId}`,
  control: (spaceId: string) => `space-lobby-control-${spaceId}`,
  preview: (spaceId: string) => `space-lobby-preview-${spaceId}`,
  liveToggle: (spaceId: string) => `space-lobby-live-${spaceId}`,
  close: (spaceId: string) => `space-lobby-close-${spaceId}`,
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
