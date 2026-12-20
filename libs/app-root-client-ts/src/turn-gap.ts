// @io-wall-ok timers

export function yieldMacrotask(): Promise<void> {
  const scheduler = globalThis.scheduler;
  if (
    typeof scheduler !== 'undefined' &&
    typeof scheduler.yield === 'function'
  ) {
    return scheduler.yield();
  }
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export async function stageFullRuntime<Env, Client>(args: {
  readonly yieldTurn?: () => Promise<void>;
  readonly createEnv: () => Env;
  readonly createClient: (env: Env) => Client;
}): Promise<{ readonly env: Env; readonly client: Client }> {
  const yieldTurn = args.yieldTurn ?? yieldMacrotask;
  await yieldTurn();
  const env = args.createEnv();
  await yieldTurn();
  const client = args.createClient(env);
  await yieldTurn();
  return { env, client };
}

export async function stageTabImports(
  loads: readonly (() => Promise<unknown>)[],
  disposed: () => boolean,
  yieldTurn = yieldMacrotask
): Promise<void> {
  for (const load of loads) {
    await yieldTurn();
    if (disposed()) return;
    await Promise.resolve()
      .then(load)
      .catch(() => undefined);
  }
}
