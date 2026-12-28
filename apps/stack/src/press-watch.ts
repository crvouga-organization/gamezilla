type PressWatch = {
  readonly released: () => Promise<void>;
  readonly stop: () => void;
};

export function watchPress(
  target: Pick<EventTarget, 'addEventListener'>,
  later: (run: () => void) => void
): PressWatch {
  let down = false;
  let held: PromiseWithResolvers<void> | null = null;
  const watching = new AbortController();
  const options = { capture: true, signal: watching.signal };
  const letGo = (): void => {
    if (down) return;
    held?.resolve();
    held = null;
  };
  const lift = (): void => {
    down = false;
    later(letGo);
  };
  const press = (event: Event): void => {
    if ('button' in event && event.button !== 0) return;
    down = true;
    held ??= Promise.withResolvers();
  };
  target.addEventListener('pointerdown', press, options);
  target.addEventListener('pointerup', lift, options);
  target.addEventListener('pointercancel', lift, options);
  return {
    released: async () => held?.promise,
    stop: () => {
      watching.abort();
      down = false;
      letGo();
    },
  };
}
