import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import {
  readDomErrors,
  readDomInventory,
} from '@pkgs/ui-testing-root-shared-ts/dom-inventory';
import type {
  ActiveFocus,
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';
import type { Inventory } from '@pkgs/ui-testing-root-shared-ts/inventory';
import type { DriverKey } from '@pkgs/ui-testing-root-shared-ts/keys';
import { DRIVER_KEY_TO_DOM } from '@pkgs/ui-testing-root-shared-ts/keys';
import type { RenderedApp } from '@pkgs/ui-testing-root-shared-ts/render-adapter';
import type { JSX } from '@solidjs/web';
import type { LayoutProvider } from './dom-layout';
import type { WaitPump } from './dom-wait';
import { DEFAULT_WAIT_TIMEOUT_MS, microtaskPump } from './dom-wait';
import { mountSolidApp } from './mount-solid-app';
import { SolidDomDriverNode } from './solid-dom-driver-node';

type SolidAppHooks<TContext> = {
  readonly createRoot?: ((ctx: TContext) => () => JSX.Element) | undefined;
  readonly mount?: ((ctx: TContext) => Promise<RenderedApp>) | undefined;
  readonly teardown?: ((ctx: TContext) => Promise<void>) | undefined;
};

export type SolidAppHarness<TContext = void> =
  | (SolidAppHooks<TContext> & {
      readonly setup: () => Promise<TContext>;
    })
  | (SolidAppHooks<void> & { readonly setup?: undefined });

export type SolidDomDriverOptions<TContext = void> = {
  readonly harness: SolidAppHarness<TContext>;
  readonly clock: Clock;
  readonly pump?: WaitPump | undefined;
  readonly defaultTimeoutMs?: number | undefined;
  readonly document?: Document | undefined;
  readonly layoutProvider?: LayoutProvider | undefined;
};

function requireGlobalDocument(): Document {
  if (typeof document === 'undefined') {
    throw new Error(
      'solid-dom: no global document — pass `document` (happy-dom) explicitly'
    );
  }
  return document;
}

export class SolidDomDriver<TContext = void> implements Driver {
  readonly kind = 'solid-dom';
  readonly clock: Clock;
  readonly pump: WaitPump;
  readonly defaultTimeoutMs: number;
  readonly document: Document;

  private readonly harness: SolidAppHarness<TContext>;
  private readonly layoutProvider: LayoutProvider | undefined;
  private releaseContext: (() => Promise<void>) | undefined;
  private app: RenderedApp | undefined;

  constructor(options: SolidDomDriverOptions<TContext>) {
    assert.defined(options.clock, 'solid dom driver requires a clock');
    this.harness = options.harness;
    this.clock = options.clock;
    this.pump = options.pump ?? microtaskPump;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS;
    assert.positive(
      this.defaultTimeoutMs,
      'solid dom driver defaultTimeoutMs must be positive'
    );
    this.document = options.document ?? requireGlobalDocument();
    this.layoutProvider = options.layoutProvider;
  }

  async launch(): Promise<void> {
    assert.defined(
      this.harness,
      'solid dom driver requires a harness to launch'
    );
    await this.close();
    const harness = this.harness;
    if (harness.setup) {
      const ctx = await harness.setup();
      this.app = await this.mountWith(harness, ctx);
    } else {
      this.app = await this.mountWith(harness, undefined);
    }
  }

  async close(): Promise<void> {
    assert.defined(this.document, 'solid dom driver requires a document');
    await this.app?.unmount();
    this.app = undefined;
    await this.releaseContext?.();
    this.releaseContext = undefined;
  }

  private mountWith<T>(hooks: SolidAppHooks<T>, ctx: T): Promise<RenderedApp> {
    return new Promise<RenderedApp>((resolve) => {
      assert.defined(hooks, 'solid dom driver mount requires app hooks');
      const teardown = hooks.teardown;
      this.releaseContext =
        teardown && ctx !== undefined ? () => teardown(ctx) : undefined;
      if (hooks.mount) {
        resolve(hooks.mount(ctx));
        return;
      }
      if (hooks.createRoot) {
        resolve(
          mountSolidApp(hooks.createRoot(ctx), {
            document: this.document,
            layoutProvider: this.layoutProvider,
          })
        );
        return;
      }
      throw new Error(
        'SolidAppHarness must provide createRoot() or mount() for launch'
      );
    });
  }

  get(testId: string): DriverNode {
    return new SolidDomDriverNode(this, [testId]);
  }

  async inventory(): Promise<Inventory> {
    await this.activate();
    const inventory = readDomInventory(this.document);
    const pressables = [];
    for (const item of inventory.pressables)
      if (await this.get(item.testId).isVisible()) pressables.push(item);
    return { ...inventory, pressables };
  }

  async errorTexts(): Promise<readonly string[]> {
    await this.activate();
    return readDomErrors(this.document);
  }

  async key(key: DriverKey): Promise<void> {
    await this.activate();
    await this.requireApp().pressKey(DRIVER_KEY_TO_DOM[key]);
  }

  async snapshotHtml(options?: {
    readonly stylesheetHref?: string;
  }): Promise<string | null> {
    const app = this.app;
    if (!app?.snapshotHtml) return null;
    await this.activate();
    return (
      app.snapshotHtml(
        options?.stylesheetHref !== undefined
          ? { stylesheetHref: options.stylesheetHref }
          : undefined
      ) ?? null
    );
  }

  requireApp(): RenderedApp {
    if (!this.app) {
      throw new Error('Driver not launched. Call launch() first.');
    }
    return this.app;
  }

  async activate(): Promise<void> {
    await this.requireApp().activate?.();
  }

  async activeFocus(): Promise<ActiveFocus | null> {
    await this.activate();
    const active = this.document.activeElement;
    if (
      active === null ||
      active === this.document.body ||
      active === this.document.documentElement
    ) {
      return null;
    }
    return {
      testId: active.getAttribute('data-testid'),
      screen:
        active.closest('[data-screen]')?.getAttribute('data-screen') ?? null,
      tagName: active.tagName.toLowerCase(),
      role: active.getAttribute('role'),
    };
  }
}

export function createSolidDomDriver<TContext = void>(
  options: SolidDomDriverOptions<TContext>
): SolidDomDriver<TContext> {
  return new SolidDomDriver(options);
}
