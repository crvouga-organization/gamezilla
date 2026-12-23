// @io-wall-ok network
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function assertLocal(address: string | URL): void {
  const { protocol, hostname } = new URL(address, 'http://localhost');
  if (protocol === 'data:' || protocol === 'blob:' || LOCAL.has(hostname))
    return;
  throw new Error(`a simulated scenario may not reach ${hostname}`);
}

export function refuseOutsideNetwork(): void {
  const { fetch: realFetch, WebSocket: RealSocket } = globalThis;
  globalThis.fetch = Object.assign(
    async (...[input, init]: Parameters<typeof fetch>) => {
      assertLocal(input instanceof Request ? input.url : input);
      return realFetch(input, init);
    },
    { preconnect: realFetch.preconnect }
  );
  globalThis.WebSocket = new Proxy(RealSocket, {
    construct: (Socket, [address, ...rest]) => {
      assertLocal(address);
      return new Socket(address, ...rest);
    },
  });
}
