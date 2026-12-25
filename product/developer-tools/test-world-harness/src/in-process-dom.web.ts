type MultiAppSolidDomSessionFactory =
  typeof import('@platform/ui-testing-solid-dom-client/multi-app-solid-dom-session')['createMultiAppSolidDomSession'];

export function loadSolidDomSessionFactory(): Promise<MultiAppSolidDomSessionFactory> {
  return Promise.reject(
    new Error('Solid DOM session factory is bun:test-only')
  );
}
