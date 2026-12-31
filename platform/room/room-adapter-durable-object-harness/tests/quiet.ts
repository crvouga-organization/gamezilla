const TURNS_UNTIL_QUIET = 30;

const sealing = watchSealing();

function watchSealing(): ReadonlySet<Promise<unknown>> {
  const running = new Set<Promise<unknown>>();
  const { subtle } = crypto;
  const watched = new Proxy(subtle, {
    get(_, name) {
      const member: unknown = Reflect.get(subtle, name);
      if (typeof member !== 'function') return member;
      return (...args: unknown[]): Promise<unknown> => {
        const sealed = Promise.resolve(Reflect.apply(member, subtle, args));
        const forget = (): void => {
          running.delete(done);
        };
        const done: Promise<void> = sealed.then(forget, forget);
        running.add(done);
        return sealed;
      };
    },
  });
  Object.defineProperty(crypto, 'subtle', {
    configurable: true,
    value: watched,
  });
  return running;
}

export async function untilQuiet(): Promise<void> {
  for (let turn = 0; turn < TURNS_UNTIL_QUIET; turn += 1) {
    await Promise.all(sealing);
    await new Promise<void>((done) => {
      setImmediate(done);
    });
  }
}
