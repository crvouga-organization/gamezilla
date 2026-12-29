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

export function armOpeningDownload(args: {
  readonly loaded: boolean;
  readonly whenLoaded: (arm: () => void) => void;
  readonly landingShown: () => Promise<unknown>;
  readonly download: () => void;
}): () => void {
  let asked = false;
  const download = (): void => {
    if (asked) return;
    asked = true;
    args.download();
  };
  const arm = (): void => {
    void args.landingShown().then(download);
  };
  if (args.loaded) arm();
  else args.whenLoaded(arm);
  return download;
}
