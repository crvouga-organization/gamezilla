const GIVE_UP_MS = 30_000;

type Tappable = { click(): void };

export type ReplayPorts<T extends Tappable = Tappable> = {
  readonly find: () => T | null;
  readonly watch: (changed: () => void) => () => void;
  readonly after: (ms: number, run: () => void) => void;
};

/** The first control that is not on the given screen: the one of the app behind it. */
export function controlBehind<T extends Element>(
  screen: Element | null,
  controls: Iterable<T>
): T | null {
  for (const control of controls) {
    if (!screen?.contains(control)) return control;
  }
  return null;
}

export function replayOnReplacement<T extends Tappable>(
  cold: T | null,
  ports: ReplayPorts<T>,
  replay: (target: T) => void = (target) => target.click()
): void {
  let done = false;
  let unwatch: () => void = () => undefined;
  const finish = (): void => {
    done = true;
    unwatch();
  };
  const attempt = (): void => {
    const target = ports.find();
    if (done || target === null || target === cold) return;
    finish();
    replay(target);
  };
  unwatch = ports.watch(attempt);
  ports.after(GIVE_UP_MS, finish);
  attempt();
}
