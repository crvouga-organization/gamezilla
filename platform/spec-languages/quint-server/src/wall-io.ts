// @io-wall-ok timers network
import { connect, createServer } from 'node:net';

const AFTER_BUN_MS = 1_000;

export function traceTimeout(timeoutMs: number | undefined): {
  readonly signal: AbortSignal | undefined;
  clear(): void;
} {
  if (timeoutMs === undefined) return { signal: undefined, clear: () => {} };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs + AFTER_BUN_MS);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

export async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port =
        typeof address === 'object' && address !== null ? address.port : 0;
      server.close(() => {
        if (port === 0) reject(new Error('quint verify: no free port'));
        else resolve(port);
      });
    });
  });
}

export function connectOnce(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => {
      socket.destroy();
      resolve(false);
    });
  });
}
