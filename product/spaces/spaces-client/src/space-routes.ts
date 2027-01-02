import { changeDestination } from '@platform/ui-semantic-client/semantic-action';
import {
  type AppRouter,
  normalizePath,
  useLocalSearchParams,
} from '@platform/ui-semantic-client/semantic-navigation';
import type { QuickPlayKind } from '@product/quick-play-client/quick-play-kind';
import { type Accessor, createMemo } from 'solid-js';

export function spaceDetailHref(spaceId: string): string {
  return `/space/${spaceId}`;
}

export function isSpaceDetailHref(href: string, spaceId: string): boolean {
  if (spaceId.length === 0) return false;
  const path = normalizePath(href.split(/[?#]/, 1)[0] ?? '');
  return path === spaceDetailHref(spaceId);
}

export const SPACE_GAME_PARAM = 'game';

export const SPACE_MODE_PARAM = 'mode';

export const SPACE_PLAY_PARAM = 'play';

export function spaceModeHref(spaceId: string, modeId: string): string {
  const query = new URLSearchParams({ [SPACE_MODE_PARAM]: modeId });
  return `${spaceDetailHref(spaceId)}?${query.toString()}`;
}

export function quickPlayHref(
  spaceId: string,
  game: string,
  kind: QuickPlayKind
): string {
  return spaceGameHref(spaceId, game, { [SPACE_PLAY_PARAM]: kind });
}

export function spaceGameHref(
  spaceId: string,
  game: string,
  extra: Readonly<Record<string, string>> = {}
): string {
  const query = new URLSearchParams({ [SPACE_GAME_PARAM]: game, ...extra });
  return `${spaceDetailHref(spaceId)}?${query.toString()}`;
}

function normalizeSpaceRouteParam(id: string | string[] | undefined): string {
  if (typeof id === 'string') return id;
  if (Array.isArray(id)) {
    for (const entry of id) {
      if (typeof entry === 'string' && entry.length > 0) return entry;
    }
  }
  return '';
}

export function useSpaceRouteId(): Accessor<string> {
  const params = useLocalSearchParams<{ id?: string | undefined }>();
  return createMemo<string>((last) => {
    const fromParams = normalizeSpaceRouteParam(params().id);
    return fromParams.length > 0 ? fromParams : (last ?? '');
  });
}

export function openSpaceDetail(router: AppRouter, spaceId: string): void {
  changeDestination(router, { visit: spaceDetailHref(spaceId) });
}

export function openSpaceDetailWithMode(
  router: AppRouter,
  spaceId: string,
  modeId: string
): void {
  changeDestination(router, { visit: spaceModeHref(spaceId, modeId) });
}

export function closeSpaceDetail(router: AppRouter): void {
  changeDestination(router, { returnTo: '/' });
}

export function leaveForSpaces(router: AppRouter): void {
  changeDestination(router, { leaveFor: '/' });
}
