import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';

type TextOptions = { readonly exact?: boolean } | undefined;

export type JourneyScreens = {
  readonly start: string;
  readonly screens: Readonly<Record<string, readonly string[]>>;
  readonly leads: Readonly<Record<string, string>>;
  readonly scrolls?: Readonly<Record<string, string>>;
  readonly arrives?: Readonly<Record<string, string>>;
  readonly attribute?: (id: string, name: string) => string | null;
  readonly textArrives?: Readonly<Record<string, string>>;
  readonly expectText?: (
    at: { readonly id: string; readonly screen: string },
    value: string,
    options: TextOptions
  ) => void;
};

type ScreenState = {
  current: string;
  readonly taps: string[];
  readonly scrolls: string[];
};

const unused = (): never => {
  throw new Error('Unexpected driver operation');
};

function shownOn(
  model: JourneyScreens,
  state: ScreenState,
  id: string
): boolean {
  return id === 'nav-back' || (model.screens[state.current] ?? []).includes(id);
}

function requireVisible(
  model: JourneyScreens,
  state: ScreenState,
  id: string
): void {
  if (!shownOn(model, state, id))
    throw new Error(`${id} is unavailable on ${state.current}`);
}

function settle(model: JourneyScreens, state: ScreenState): void {
  state.current = model.arrives?.[state.current] ?? state.current;
}

function tapNode(model: JourneyScreens, state: ScreenState, id: string) {
  return (): Promise<void> =>
    new Promise<void>((resolve) => {
      requireVisible(model, state, id);
      const next = model.leads[`${state.current}:${id}`];
      if (next === undefined)
        throw new Error(`${id} leads nowhere from ${state.current}`);
      state.taps.push(id);
      state.current = next;

      resolve();
    });
}

function textNode(model: JourneyScreens, state: ScreenState, id: string) {
  return (value: string, options: TextOptions): Promise<void> =>
    new Promise<void>((resolve) => {
      requireVisible(model, state, id);
      model.expectText?.({ id, screen: state.current }, value, options);
      state.current =
        model.textArrives?.[`${state.current}:${id}`] ?? state.current;

      resolve();
    });
}

function scrollNode(model: JourneyScreens, state: ScreenState, id: string) {
  return (direction: string): Promise<void> =>
    new Promise<void>((resolve) => {
      requireVisible(model, state, id);
      const next = model.scrolls?.[`${state.current}:${id}:${direction}`];
      if (next === undefined)
        throw new Error(`Cannot scroll ${id} ${direction}`);
      state.scrolls.push(id);
      state.current = next;

      resolve();
    });
}

function waitNode(
  model: JourneyScreens,
  state: ScreenState,
  id: string
): DriverNode['wait'] {
  return (condition, options) =>
    new Promise<void>((resolve) => {
      const satisfied = (): boolean =>
        (options?.visibleOr?.some((other) => shownOn(model, state, other)) ??
          false) ||
        (condition === 'hidden'
          ? !shownOn(model, state, id)
          : shownOn(model, state, id));
      if (satisfied()) {
        resolve();
        return;
      }
      settle(model, state);
      if (satisfied()) {
        resolve();
        return;
      }
      if (condition === 'hidden') throw new Error(`${id} is still visible`);
      requireVisible(model, state, id);

      resolve();
    });
}

function expectVisibleNode(
  model: JourneyScreens,
  state: ScreenState,
  id: string
) {
  return (): Promise<void> =>
    new Promise<void>((resolve) => {
      if (shownOn(model, state, id)) {
        resolve();
        return;
      }
      settle(model, state);
      requireVisible(model, state, id);

      resolve();
    });
}

function driverNode(
  model: JourneyScreens,
  state: ScreenState,
  id: string
): DriverNode {
  return {
    get: unused,
    tapAt: unused,
    drag: unused,
    layout: unused,
    selectFile: unused,
    input: unused,
    clear: unused,
    key: unused,
    scroll: scrollNode(model, state, id),
    text: unused,
    attribute: (name) =>
      new Promise((resolve) => {
        resolve(model.attribute?.(id, name) ?? null);
      }),
    isVisible: () =>
      new Promise((resolve) => {
        resolve(shownOn(model, state, id));
      }),
    wait: waitNode(model, state, id),
    tap: tapNode(model, state, id),
    expect: {
      visible: expectVisibleNode(model, state, id),
      hidden: unused,
      text: textNode(model, state, id),
    },
  };
}

export function journeyScreensDriver(model: JourneyScreens) {
  const state: ScreenState = { current: model.start, taps: [], scrolls: [] };
  const ui: Driver = {
    kind: 'script',
    launch: unused,
    close: unused,
    key: unused,
    snapshotHtml: unused,
    get: (id) => driverNode(model, state, id),
  };
  return {
    ui,
    taps: state.taps,
    scrolls: state.scrolls,
    screen: () => state.current,
  };
}
