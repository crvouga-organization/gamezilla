const GIVE_UP_MS = 30_000;

type Tappable = { click(): void };

export type ReplayPorts = {
  readonly find: () => Tappable | null;
  readonly watch: (changed: () => void) => () => void;
  readonly after: (ms: number, run: () => void) => void;
};

export function replayOnReplacement(
  cold: Tappable | null,
  ports: ReplayPorts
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
    target.click();
  };
  unwatch = ports.watch(attempt);
  ports.after(GIVE_UP_MS, finish);
  attempt();
}
