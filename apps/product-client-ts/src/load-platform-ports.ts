// @io-wall-ok build
export async function loadPlatformPorts() {
  if (import.meta.env.MODE !== 'mobile') return undefined;
  return (await import('./wall-capacitor')).createPlatformPorts();
}
