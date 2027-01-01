import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import { isLayoutStabilityError } from '@platform/layout-stability-shared/layout-stability';
import { defineProperty } from '@platform/test-runtime-shared/define-property';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { isMainThreadFreezeError } from '@platform/ui-testing-bun-webview-server/chrome-frame-watch';
import type { Driver } from '@platform/ui-testing-shared/driver';
import { STACK_BILLING_TEST_KEY } from '@product/app-module-shared/billing-fixtures';
import { HARNESS_SERVER_URL } from '@product/app-module-shared/harness-constants';
import { Handles } from '@product/test-ids-shared/handles';
import {
  closeApp,
  partition,
  resetActor,
  restartApp,
  restoreActorConnection,
  restoreNetwork,
  spawnActor,
  uiOp,
} from './actions';
import { describeWhereabouts } from './actor-whereabouts';
import { bunWebviewRuntime } from './bun-webview';
import type { HarnessComposition } from './composition';
import {
  type CreateHarnessOptions,
  createHarness,
  type Harness,
} from './create-harness';
import { expectShellShown, shellShown } from './driver-gestures';
import type { HarnessActor, ProductHarness, ProductSession } from './harness';
import { createProductHarness, productSessionOf } from './harness';
import { inProcessRuntime } from './in-process';
import type { ProductExtra, ProductUi } from './ports';
import { captureSnapshot } from './probes';
import { atConfiguredGoogleHandoff } from './provider-handoff';
import { firstRelease } from './release';
import { productServerActions } from './server-actions';
import { SHELL_SCENARIO_ACTIONS } from './shell-scenario-actions';
import { wireProductRuntime } from './wire-product-runtime';

const PRODUCT_EXTRA_KEYS = ['sql', 'ui', 'http', 'drainServerHttp'] as const;

function isProductExtra(value: unknown): value is ProductExtra {
  return (
    typeof value === 'object' &&
    value !== null &&
    PRODUCT_EXTRA_KEYS.every((key) => key in value)
  );
}

function extraOf(session: { readonly ports: unknown }): ProductExtra {
  const ports = session.ports;
  if (!isProductExtra(ports))
    throw new Error('product session is missing its product ports');
  return ports;
}

const noErrorBoundaryAnyActor = defineProperty({
  name: 'noErrorBoundary',
  check: async (s: ProductHarness) => {
    const covered: string[] = [];
    for (const [id, { ui }] of s.actors) {
      const screen = ui.get(Handles.rootErrorBoundary);
      if (await screen.isVisible())
        covered.push(`${id}: ${(await screen.text()) ?? ''}`);
    }
    if (covered.length > 0)
      throw new BrokenContract(
        'the fatal error screen covers the app',
        covered.join(' | ')
      );
  },
});

const WALL_TIME_SETTLE_MS = 30_000;
const RELEASE_VISITOR = 'release-visitor';

async function chromeVisible(
  ui: Pick<Driver, 'get'>,
  host: ProductUi['kind']
): Promise<boolean> {
  if (host === 'solid-dom') {
    if (await shellShown(ui)) return true;
    const boot = ui.get(Handles.bootLoading);
    if (await boot.isVisible())
      await boot.expect.hidden({ timeoutMs: WALL_TIME_SETTLE_MS });
    return await shellShown(ui);
  }
  return await expectShellShown(ui, WALL_TIME_SETTLE_MS).then(
    () => true,
    (error: unknown) => {
      if (isMainThreadFreezeError(error) || isLayoutStabilityError(error))
        throw error;
      return false;
    }
  );
}

type ChromeHarness = {
  readonly actors: ReadonlyMap<string, Pick<HarnessActor, 'browser' | 'ui'>>;
  readonly session: { readonly ports: Pick<ProductExtra, 'http' | 'ui'> };
};

async function isActorChromeVisible(
  handle: Pick<HarnessActor, 'browser' | 'ui'>,
  extra: Pick<ProductExtra, 'http' | 'ui'>
): Promise<boolean> {
  const handoff = () => atConfiguredGoogleHandoff(handle.browser, extra.http);
  if (await handoff()) return true;
  const controls =
    handle.browser?.documentControls(() => WALL_TIME_SETTLE_MS) ?? handle.ui;
  return (await chromeVisible(controls, extra.ui.kind)) || (await handoff());
}

async function describeActorPlace(
  handle: Pick<HarnessActor, 'browser' | 'ui'>,
  extra: Pick<ProductExtra, 'http'>
): Promise<string> {
  return describeWhereabouts({
    browser: handle.browser,
    appOrigin:
      extra.http.kind === 'in-process'
        ? null
        : new URL(extra.http.origin).origin,
    html: () => handle.ui.snapshotHtml(),
  });
}

export const globalActionMenuAlwaysVisible = defineProperty({
  name: 'globalActionMenuAlwaysVisible',
  check: async (s: ChromeHarness) => {
    const extra = s.session.ports;
    const activeId =
      extra.ui.kind === 'solid-dom'
        ? extra.ui.session?.activeActorId()
        : undefined;
    const missing: string[] = [];
    const places: string[] = [];
    for (const [id, handle] of s.actors) {
      if (activeId !== undefined && id !== activeId) continue;
      if (await isActorChromeVisible(handle, extra)) continue;
      missing.push(id);
      places.push(`${id} at ${await describeActorPlace(handle, extra)}`);
    }
    if (missing.length > 0) {
      throw new Error(
        `global action menu not visible for actor(s): ${missing.join(', ')} — ${places.join('; ')}`
      );
    }
  },
});

type ProductSystemOptions = Pick<
  CreateHarnessOptions,
  'secretValues' | 'sharedDataStore' | 'inProcessPubSub'
>;

async function createProductSurface(
  session: ProductSession,
  composition: HarnessComposition,
  { inProcessPubSub, ...options }: ProductSystemOptions
): Promise<ProductHarness> {
  const extra = extraOf(session);
  const harness = await createHarness(session, {
    ...options,
    ...(extra.http.kind === 'in-process' && inProcessPubSub !== undefined
      ? { inProcessPubSub }
      : {}),
    composition,
    serverSql: extra.sql,
    clientConfigOwner: extra.http.kind === 'stack' ? 'external' : 'this-server',
    ...(extra.serverRooms === undefined
      ? {}
      : { serverRooms: extra.serverRooms }),
    ...(extra.serverEvents === undefined
      ? {}
      : { serverEvents: extra.serverEvents }),
    ...(extra.http.kind === 'stack' && extra.stackStripe !== undefined
      ? {
          stackBilling: {
            origin: extra.http.billingOrigin,
            stripe: extra.stackStripe,
            secretKey: STACK_BILLING_TEST_KEY,
          },
        }
      : {}),
  });
  extra.drainServerHttp.current = async () => {
    await harness.idps.google.settled();
    await harness.idps.apple.settled();
    await harness.billing?.settled();
    await harness.drainServerFetch();
  };
  await harness.spawnServer();
  await composition.seedServer?.(harness.serverSql.sqlClient);
  if (extra.ui.kind === 'solid-dom') await openToRelease(harness);
  const surface = createProductHarness(session, harness);
  await composition.beforeScenario?.(surface);
  wireProductRuntime(surface);
  surface.session.onDispose(() => surface.runtime.disposeResources());
  return surface;
}

async function openToRelease(harness: Harness): Promise<void> {
  if (harness.composition.release === undefined) return;
  await publishServerConfig(harness);
  harness.setRelease(
    await firstRelease(harness.composition, {
      db: harness.serverSql.sqlClient,
      now: harness.clock.now,
    })
  );
}

async function publishServerConfig(harness: Harness): Promise<void> {
  const request = harness.loadBalancer.fetchFrom(RELEASE_VISITOR);
  await request(`${HARNESS_SERVER_URL}/api/query`, { method: 'POST' });
}

export function defineProductSystem(
  composition: HarnessComposition,
  options: ProductSystemOptions = {}
) {
  return defineSystem<ProductHarness>({
    name: `harness.${composition.name}`,
    runtimes: [
      defineRuntime({
        default: true,
        name: 'in-process',
        create: () => inProcessRuntime({ composition }),
      }),
      defineRuntime({
        name: 'bun-webview',
        create: () => bunWebviewRuntime({ composition }),
      }),
    ],
    properties: [
      noErrorBoundaryAnyActor,
      globalActionMenuAlwaysVisible,
      ...(composition.properties ?? []),
    ],
    actions: [
      spawnActor,
      resetActor,
      closeApp,
      restartApp,
      partition,
      restoreNetwork,
      restoreActorConnection,
      uiOp,
      captureSnapshot,
      ...productServerActions,
      ...SHELL_SCENARIO_ACTIONS,
      ...(composition.actions ?? []),
    ],
    create: (session) =>
      createProductSurface(productSessionOf(session), composition, options),
  });
}

export type ProductSystem = ReturnType<typeof defineProductSystem>;
