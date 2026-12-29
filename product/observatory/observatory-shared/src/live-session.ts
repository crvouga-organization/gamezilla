import * as z from 'zod';

const LIVE_PLACES = [
  'spaces',
  'space',
  'people-search',
  'sign-in-methods',
  'settings',
  'profile',
  'notifications',
  'observatory',
  'other',
] as const;
export const livePlaceSchema = z.enum(LIVE_PLACES);
export type LivePlace = z.infer<typeof livePlaceSchema>;

export const liveSessionIdSchema = z.uuid();

const LIVE_ACTIVITIES = ['browsing', 'looking', 'playing'] as const;
export const liveActivitySchema = z.enum(LIVE_ACTIVITIES);
export type LiveActivity = z.infer<typeof liveActivitySchema>;

export const liveHeartbeatSchema = z.object({
  place: livePlaceSchema,
  activity: liveActivitySchema,
  game: z.string().min(1).max(64).nullable(),
});
export type LiveHeartbeat = z.infer<typeof liveHeartbeatSchema>;

export type LiveHeartbeatAnswer = {
  readonly watched: false;
  readonly full?: true;
};

export const LIVE_SESSIONS_KEPT = 1_200;
export const LIVE_FULL_RETRY_MS = 60 * 60_000;
export const LIVE_LONGEST_RETRY_MS = 16 * 24 * LIVE_FULL_RETRY_MS;

interface RouteRule {
  readonly place: LivePlace;
  readonly exact: readonly string[];
  readonly prefixes: readonly string[];
}

const ROUTE_RULES: readonly RouteRule[] = [
  { place: 'spaces', exact: ['/', ''], prefixes: [] },
  { place: 'space', exact: [], prefixes: ['/space/'] },
  { place: 'people-search', exact: ['/search'], prefixes: ['/search/'] },
  {
    place: 'sign-in-methods',
    exact: ['/more/account', '/more/account/providers'],
    prefixes: [],
  },
  { place: 'settings', exact: ['/more'], prefixes: ['/more/'] },
  { place: 'profile', exact: ['/profile'], prefixes: ['/profile/'] },
  { place: 'notifications', exact: [], prefixes: ['/notifications'] },
  { place: 'observatory', exact: [], prefixes: ['/admin/'] },
];

function routeMatchesRule(route: string, rule: RouteRule): boolean {
  return (
    rule.exact.includes(route) ||
    rule.prefixes.some((prefix) => route.startsWith(prefix))
  );
}

export function placeOfRoute(path: string): LivePlace {
  const route = path.split(/[?#]/)[0] ?? '';
  const rule = ROUTE_RULES.find((candidate) =>
    routeMatchesRule(route, candidate)
  );
  return rule?.place ?? 'other';
}
