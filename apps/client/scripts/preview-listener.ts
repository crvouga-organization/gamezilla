// @io-wall-ok network
import { assert } from '@platform/assert-shared/singleton';

export function previewPort(raw: string | undefined): number {
  const value = raw ?? '5173';
  const port = Number(value);
  assert.ok(
    /^\d+$/.test(value) && Number.isInteger(port) && port <= 65535,
    `invalid STATIC_WEB_PORT: ${value}`
  );
  return port;
}

function isAddrInUse(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    err.code === 'EADDRINUSE'
  );
}

export function startStaticServer(
  preferred: number,
  fetchHandler: (req: Request) => Promise<Response>
): ReturnType<typeof Bun.serve> {
  try {
    return Bun.serve({ port: preferred, fetch: fetchHandler });
  } catch (err) {
    if (!isAddrInUse(err) || preferred === 0) throw err;
    return Bun.serve({ port: 0, fetch: fetchHandler });
  }
}
