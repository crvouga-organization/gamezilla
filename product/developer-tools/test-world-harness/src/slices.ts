import type { SubscriptionOffer } from '@platform/payments-shared/offer';
import type { SubscriptionProviders } from '@platform/payments-shared/providers';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { ExternalReads } from '@platform/sync-engine-server/external-reads';
import type {
  CatalogAction,
  CatalogProperty,
} from '@platform/test-runtime-shared/effect';
import { clientConfig } from '@product/app-config-shared/client-config-query';
import { CLIENT_CONFIG_SUB } from '@product/app-config-shared/sub';
import type { SubClient } from '@product/app-module-client/client';
import { composeSubs } from '@product/app-module-shared/compose';
import type { SubManifest } from '@product/app-module-shared/manifest';
import type { SubServer } from '@product/app-module-shared/server';
import type { EnvTime } from '@product/app-module-shared/sync';
import { AUTH_SUB } from '@product/auth-shared/sub';
import { PERMISSIONS_CLIENT } from '@product/permissions-client/sub-client';
import { membershipRulePreviewRunner } from '@product/permissions-server/membership-rule-preview';
import { PERMISSIONS_SUB } from '@product/permissions-shared/sub';
import { withHome } from './bare-home-client';
import type {
  HarnessComposition,
  HarnessEmailLinks,
  HarnessRoomGateway,
  HarnessRoomNode,
} from './composition';
import type { ProductHarness } from './harness';

export type HarnessSlice = {
  readonly name: SliceName;
  readonly sub?: SubManifest;
  readonly client?: SubClient;
  readonly server?: (deps: {
    readonly billing: SubscriptionProviders | null;
    readonly rooms: RoomServicePort;
    readonly externalReads?: () => ExternalReads | null;
    readonly app: ReturnType<typeof composeSubs>;
  }) => SubServer;
  readonly roomNode?: (
    env: EnvTime,
    gateway: HarnessRoomGateway
  ) => HarnessRoomNode;
  readonly pushOn?: HarnessComposition['pushOn'];
  readonly seedServer?: (sqlClient: SqlClient) => Promise<void>;
  readonly beforeScenario?: (s: ProductHarness) => Promise<void>;
  readonly billingOffer?: SubscriptionOffer;
  readonly emailLinks?: HarnessEmailLinks;
  readonly properties?: readonly CatalogProperty<ProductHarness>[];
  readonly actions?: readonly CatalogAction<ProductHarness>[];
};

const SLICE_ORDER = [
  'auth',
  'profile',
  'account-privacy',
  'client-config',
  'spaces',
  'friends',
  'notifications',
  'search',
  'game-puzzle',
  'puzzle-catalogue',
  'games',
  'game-session',
  'billing',
  'permissions',
  'observatory',
] as const;

type GameSliceName = `game:${string}`;

type SliceName = Exclude<(typeof SLICE_ORDER)[number], 'games'> | GameSliceName;

const isGameSlice = (name: SliceName): name is GameSliceName =>
  name.startsWith('game:');

const AUTH_HARNESS_SLICE: HarnessSlice = {
  name: 'auth',
  sub: AUTH_SUB,
};

const CLIENT_CONFIG_HARNESS_SLICE: HarnessSlice = {
  name: 'client-config',
  sub: CLIENT_CONFIG_SUB,
};

const PERMISSIONS_HARNESS_SLICE: HarnessSlice = {
  name: 'permissions',
  sub: PERMISSIONS_SUB,
  client: PERMISSIONS_CLIENT,
  server: () => ({
    name: 'permissions',
    queryRunners: [membershipRulePreviewRunner],
  }),
};

export const PLATFORM_HARNESS_SLICES: readonly HarnessSlice[] = [
  AUTH_HARNESS_SLICE,
  CLIENT_CONFIG_HARNESS_SLICE,
  PERMISSIONS_HARNESS_SLICE,
];

function only<T>(
  slices: readonly HarnessSlice[],
  pick: (slice: HarnessSlice) => T | undefined,
  what: string
): T | undefined {
  const found = slices
    .map(pick)
    .filter((value): value is T => value !== undefined);
  if (found.length > 1) {
    throw new Error(
      `composeHarnessSlices: more than one slice provides ${what}`
    );
  }
  return found[0];
}

function inOrder(slices: readonly HarnessSlice[]): readonly HarnessSlice[] {
  const byName = new Map<SliceName, HarnessSlice>(
    PLATFORM_HARNESS_SLICES.map((slice) => [slice.name, slice])
  );
  const listed = new Set<SliceName>();
  for (const slice of slices) {
    if (listed.has(slice.name)) {
      throw new Error(`composeHarnessSlices: duplicate slice '${slice.name}'`);
    }
    listed.add(slice.name);
    byName.set(slice.name, slice);
  }
  return SLICE_ORDER.flatMap((key) => {
    if (key === 'games')
      return [...byName.values()].filter((slice) => isGameSlice(slice.name));
    const slice = byName.get(key);
    return slice === undefined ? [] : [slice];
  });
}

export function composeHarnessSlices(
  name: string,
  slices: readonly HarnessSlice[]
): HarnessComposition {
  const ordered = inOrder(slices);
  const roomNode = only(ordered, (s) => s.roomNode, 'a room node');
  const pushOn = only(ordered, (s) => s.pushOn, 'browsers that take pushes');
  const billingOffer = only(ordered, (s) => s.billingOffer, 'a billing offer');
  const emailLinks = only(
    ordered,
    (s) => s.emailLinks,
    'emailed sign-in links'
  );
  const seeds = ordered.flatMap((s) =>
    s.seedServer === undefined ? [] : [s.seedServer]
  );
  const baselines = ordered.flatMap((s) =>
    s.beforeScenario === undefined ? [] : [s.beforeScenario]
  );
  const app = composeSubs(
    ordered.flatMap((s) => (s.sub === undefined ? [] : [s.sub]))
  );
  return {
    name,
    app,
    release: { questions: [{ name: clientConfig.name, params: {} }] },
    clients: withHome(
      ordered.flatMap((s) => (s.client === undefined ? [] : [s.client]))
    ),
    servers: (deps) =>
      ordered.flatMap((s) =>
        s.server === undefined ? [] : [s.server({ ...deps, app })]
      ),
    ...(roomNode === undefined ? {} : { roomNode }),
    ...(pushOn === undefined ? {} : { pushOn }),
    ...(billingOffer === undefined ? {} : { billingOffer }),
    ...(emailLinks === undefined ? {} : { emailLinks }),
    seedServer: async (sqlClient) => {
      for (const seed of seeds) await seed(sqlClient);
    },
    beforeScenario: async (surface) => {
      for (const baseline of baselines) await baseline(surface);
    },
    properties: ordered.flatMap((s) => s.properties ?? []),
    actions: ordered.flatMap((s) => s.actions ?? []),
  };
}
