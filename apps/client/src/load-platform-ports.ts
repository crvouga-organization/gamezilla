// @io-wall-ok build dynamic

export const MOBILE_BUILD = {
  origin: import.meta.env.VITE_API_URL ?? '',
  commit: import.meta.env.VITE_COMMIT_HASH ?? '',
};

export async function loadPlatformPorts() {
  if (import.meta.env.MODE !== 'mobile') return undefined;
  return (await import('./wall-capacitor')).createPlatformPorts();
}

export function revealNativeSplash(): void {
  const cap: unknown = Reflect.get(globalThis, 'Capacitor');
  if (typeof cap !== 'object' || cap === null) return;
  const plugins: unknown = Reflect.get(cap, 'Plugins');
  if (typeof plugins !== 'object' || plugins === null) return;
  const chrome: unknown = Reflect.get(plugins, 'SystemChrome');
  if (typeof chrome !== 'object' || chrome === null) return;
  const reveal: unknown = Reflect.get(chrome, 'revealApp');
  if (typeof reveal === 'function') {
    void Promise.resolve(Reflect.apply(reveal, chrome, [])).catch(
      () => undefined
    );
  }
}
