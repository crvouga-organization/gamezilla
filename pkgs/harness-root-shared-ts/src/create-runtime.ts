import type { Capability, Ports, Runtime, Session } from './runtime-types';

type Opener<Q extends Ports> = (
  seed: number | bigint | string
) => Promise<Session<Q>>;

export function createRuntime<P extends Ports>(def: {
  readonly caps: ReadonlySet<Capability> | readonly Capability[];
  readonly open: Opener<P>;
}): Runtime<P> {
  const caps = def.caps instanceof Set ? def.caps : new Set(def.caps);
  return makeRuntime(def.open, caps);
}

function withExtraPorts<Q extends Ports, R extends Record<string, unknown>>(
  session: Session<Q>,
  added: R
): Session<Q & R> {
  return {
    ...session,
    ports: { ...session.ports, ...added },
    fork(name) {
      return withExtraPorts(session.fork(name), added);
    },
  };
}

function makeRuntime<Q extends Ports>(
  open: Opener<Q>,
  hostCaps: ReadonlySet<Capability>
): Runtime<Q> {
  return {
    caps: hostCaps,
    open,
    with<R extends Record<string, unknown>>(
      extra: (s: Session<Q>) => R | Promise<R>
    ): Runtime<Q & R> {
      return makeRuntime<Q & R>(async (seed) => {
        const session = await open(seed);
        return initializeSession(session, async () =>
          withExtraPorts(session, await extra(session))
        );
      }, hostCaps);
    },
  };
}

export async function initializeSession<T>(
  session: Session,
  start: () => Promise<T>
): Promise<T> {
  try {
    return await start();
  } catch (error) {
    try {
      await session.dispose();
    } catch (cleanup) {
      throw new AggregateError(
        [error, cleanup],
        'Session initialization and cleanup failed',
        { cause: error }
      );
    }
    throw error;
  }
}

export async function disposeHooks(
  hooks: readonly (() => void | Promise<void>)[]
): Promise<void> {
  const errors: unknown[] = [];
  for (const hook of hooks) {
    try {
      await hook();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1)
    throw new AggregateError(errors, 'Session cleanup failed');
}
