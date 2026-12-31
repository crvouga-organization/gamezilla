export function createInstallOffer() {
  let pending: (() => Promise<unknown>) | undefined;
  const changes = new EventTarget();
  const publish = (next?: () => Promise<unknown>) => {
    pending = next;
    changes.dispatchEvent(new Event('change'));
  };
  return {
    listen(host: EventTarget) {
      host.addEventListener('beforeinstallprompt', (event) => {
        if (!('prompt' in event) || typeof event.prompt !== 'function') return;
        event.preventDefault();
        const prompt = event.prompt;
        publish(() => prompt.call(event));
      });
      host.addEventListener('appinstalled', () => publish());
    },
    available: () => pending !== undefined,
    subscribe(listener: () => void) {
      changes.addEventListener('change', listener);
      return () => changes.removeEventListener('change', listener);
    },
    prompt() {
      const offer = pending;
      if (!offer) return;
      publish();
      void offer().catch(() => undefined);
    },
  };
}

export const installOffer = createInstallOffer();
