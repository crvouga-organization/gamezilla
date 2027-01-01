export type SocketHandlers = {
  readonly onOpen: () => void;
  readonly onMessage: (raw: string) => void;
  readonly onClose: (code?: number) => void;
};

export type SocketConnection = {
  send(raw: string): void;
  close(): void;
};

export type OpenSocket = (
  url: string,
  handlers: SocketHandlers
) => SocketConnection;

type WebSocketConstructor = new (
  url: string
) => {
  send(data: string): void;
  close(code?: number): void;
  addEventListener(
    type: 'open' | 'message' | 'close' | 'error',
    listener: (event: {
      readonly data?: unknown;
      readonly code?: number;
    }) => void
  ): void;
};

export function platformSocket(
  WebSocketImpl: WebSocketConstructor
): OpenSocket {
  return (url, handlers) => {
    const ws = new WebSocketImpl(url);
    let finished = false;
    const finish = (event?: { readonly code?: number }) => {
      if (finished) return;
      finished = true;
      const code =
        event !== undefined && typeof event.code === 'number'
          ? event.code
          : undefined;
      handlers.onClose(code);
    };
    ws.addEventListener('open', () => handlers.onOpen());
    ws.addEventListener('message', (event) => {
      if (typeof event.data === 'string') handlers.onMessage(event.data);
    });
    ws.addEventListener('close', finish);
    ws.addEventListener('error', () => finish());
    return {
      send: (raw) => ws.send(raw),
      close: () => {
        finished = true;
        ws.close(1000);
      },
    };
  };
}
