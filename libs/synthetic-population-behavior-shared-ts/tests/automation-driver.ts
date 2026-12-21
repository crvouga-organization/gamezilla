import { expect } from 'bun:test';
import type {
  Driver,
  DriverNode,
  WaitState,
  WaitTextCondition,
} from '@pkgs/ui-testing-root-shared-ts/driver';
import type { DriverKey } from '@pkgs/ui-testing-root-shared-ts/keys';

type Surface = {
  readonly visible: Set<string>;
  readonly attributes?: Map<string, string>;
  readonly texts?: Map<string, string>;
  readonly onTap?: (id: string) => void;
  readonly onInput?: (id: string, value: string) => void;
  readonly actions: string[];
};

function unsupported(): Promise<never> {
  return Promise.reject(new Error('Unexpected driver operation'));
}

function unsupportedGet(): never {
  throw new Error('Unexpected driver operation');
}

const unsupportedNode: DriverNode = {
  get: unsupportedGet,
  attribute: unsupported,
  isVisible: unsupported,
  text: unsupported,
  tap: unsupported,
  tapAt: unsupported,
  drag: unsupported,
  layout: unsupported,
  input: unsupported,
  selectFile: unsupported,
  clear: unsupported,
  key: unsupported,
  scroll: unsupported,
  wait: unsupported,
  expect: { visible: unsupported, hidden: unsupported, text: unsupported },
};

export function stubNode(overrides: Partial<DriverNode>): DriverNode {
  return { ...unsupportedNode, ...overrides };
}

export function stubDriver(get: (testId: string) => DriverNode): Driver {
  return {
    kind: 'automation-contract',
    get,
    launch: unsupported,
    close: unsupported,
    key: unsupported,
    snapshotHtml: () => Promise.resolve(null),
  };
}

class ScriptedNode implements DriverNode {
  readonly tapAt = unsupported;
  readonly drag = unsupported;
  readonly layout = unsupported;
  readonly selectFile = unsupported;
  readonly clear = unsupported;
  readonly scroll = unsupported;
  readonly expect: DriverNode['expect'];

  constructor(
    private readonly id: string,
    private readonly surface: Surface
  ) {
    this.expect = {
      visible: () =>
        new Promise<void>((resolve) => {
          expect(this.surface.visible.has(this.id)).toBe(true);

          resolve();
        }),
      hidden: () =>
        new Promise<void>((resolve) => {
          expect(this.surface.visible.has(this.id)).toBe(false);

          resolve();
        }),
      text: (text) =>
        new Promise<void>((resolve) => {
          expect(this.surface.texts?.get(this.id)).toBe(text);

          resolve();
        }),
    };
  }

  get(testId: string): DriverNode {
    return new ScriptedNode(testId, this.surface);
  }

  attribute(name: string): Promise<string | null> {
    return new Promise<string | null>((resolve) => {
      resolve(this.surface.attributes?.get(`${this.id}:${name}`) ?? null);
    });
  }

  isVisible(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      resolve(this.surface.visible.has(this.id));
    });
  }

  text(): Promise<string | null> {
    return new Promise<string | null>((resolve) => {
      resolve(this.surface.texts?.get(this.id) ?? null);
    });
  }

  tap(): Promise<void> {
    return new Promise<void>((resolve) => {
      expect(this.surface.visible.has(this.id)).toBe(true);
      this.surface.actions.push(this.id);
      this.surface.onTap?.(this.id);

      resolve();
    });
  }

  key(key: DriverKey): Promise<void> {
    return new Promise<void>((resolve) => {
      this.surface.actions.push(`${this.id}:${key}`);

      resolve();
    });
  }

  async wait(state: WaitState | WaitTextCondition): Promise<void> {
    expect(this.surface.visible.has(this.id)).toBe(
      state === 'visible' || state === 'enabled'
    );
    if (state === 'enabled')
      expect(await this.attribute('disabled')).toBeNull();
  }

  input(value: string): Promise<void> {
    return new Promise<void>((resolve) => {
      this.surface.actions.push(`${this.id}:${value}`);
      this.surface.onInput?.(this.id, value);

      resolve();
    });
  }
}

export function automationDriver(input: {
  visible: Set<string>;
  attributes?: Map<string, string>;
  texts?: Map<string, string>;
  onTap?: (id: string) => void;
  onInput?: (id: string, value: string) => void;
}) {
  const actions: string[] = [];
  const surface: Surface = { ...input, actions };
  const driver = stubDriver((id) => new ScriptedNode(id, surface));
  return { driver, actions };
}
