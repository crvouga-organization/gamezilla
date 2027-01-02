export const RESCUE_EVERY_MS = 10_000;

type WorkerRegistration = {
  readonly installing: unknown;
  readonly waiting: unknown;
  readonly update: () => Promise<unknown>;
};

export type RescuePorts = {
  readonly running: string | null | undefined;
  readonly read: (path: string) => Promise<string>;
  readonly worker: () => Promise<WorkerRegistration | undefined>;
  readonly startWaiting: () => Promise<void>;
  readonly lastTried: {
    readonly get: () => string | null | undefined;
    readonly set: (release: string) => void;
  };
  readonly reload: () => void;
};

export function createRescue(ports: RescuePorts): () => Promise<boolean> {
  const running = ports.running?.split('.')[0] ?? '';
  const publishedClient = async (): Promise<string | undefined> => {
    const published = await ports.read('/release.json');
    const release = /"client":"([a-f0-9]{32})"/.exec(published)?.[1];
    if (release === undefined || release === running) return undefined;
    const page = await ports.read('/');
    return page.includes(`content="${release}.`) ? release : undefined;
  };
  return async () => {
    if (running === '') return false;
    const next = await publishedClient();
    if (next === undefined || ports.lastTried.get() === next) return false;
    const worker = await ports.worker();
    if (worker !== undefined) {
      if (!worker.waiting && !worker.installing) await worker.update();
      if (worker.installing) return false;
      if (worker.waiting) await ports.startWaiting();
    }
    ports.lastTried.set(next);
    ports.reload();
    return true;
  };
}
