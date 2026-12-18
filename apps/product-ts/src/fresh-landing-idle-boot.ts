export const IDLE_BOOT_DELAY_MS = 500;

export function armIdleBoot(args: {
  readonly loaded: boolean;
  readonly whenLoaded: (arm: () => void) => void;
  readonly setTimer: (run: () => void, ms: number) => () => void;
  readonly started: () => boolean;
  readonly launch: () => void;
}): { readonly cancel: () => void } {
  let cancelTimer: (() => void) | undefined;
  const arm = (): void => {
    if (args.started()) return;
    cancelTimer = args.setTimer(args.launch, IDLE_BOOT_DELAY_MS);
  };
  if (args.loaded) arm();
  else args.whenLoaded(arm);
  return { cancel: () => cancelTimer?.() };
}
