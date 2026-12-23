import { changeDestination } from '@pkgs/ui-semantic-client-ts/semantic-action';
import type { AppRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { useLocalSearchParams } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { type Accessor, createMemo } from 'solid-js';

export function spaceDetailHref(spaceId: string): string {
  return `/space/${spaceId}`;
}

export const SPACE_GAME_PARAM = 'game';

export const SPACE_PLAY_PARAM = 'play';

const QUICK_PLAY_KINDS = ['computer', 'person', 'puzzle'] as const;
export type QuickPlayKind = (typeof QUICK_PLAY_KINDS)[number];

export function quickPlayKind(value: unknown): QuickPlayKind | null {
  return QUICK_PLAY_KINDS.find((kind) => kind === value) ?? null;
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

export function closeSpaceDetail(router: AppRouter): void {
  changeDestination(router, { returnTo: '/' });
}

export function leaveForSpaces(router: AppRouter): void {
  changeDestination(router, { leaveFor: '/' });
}
