// @io-wall-ok random

import { webServiceWorkers } from '@platform/browser-client/web-service-workers';
import {
  HARNESS_EMULATOR_DASHBOARD_PATH,
  type HarnessEmulator,
} from '@product/test-world-harness/emulators';

const WORKER_URL = '/emulator-gateway-sw.js';
const PREFIX = '/__emulators';

type EmulatorRequest = {
  readonly type: 'harness-emulator-request';
  readonly page: string;
  readonly emulator: string;
  readonly method: string;
  readonly path: string;
  readonly headers: readonly (readonly [string, string])[];
  readonly body: ArrayBuffer | null;
};

export type EmulatorGateway = {
  dashboardUrl(emulator: string): string | null;
  dispose(): void;
};

function isHttpToken(value: unknown): value is string {
  return typeof value === 'string' && /^[!#$%&'*+.^_`|~0-9a-z-]+$/i.test(value);
}

function isHeader(entry: unknown): entry is readonly [string, string] {
  return (
    Array.isArray(entry) &&
    entry.length === 2 &&
    isHttpToken(entry[0]) &&
    typeof entry[1] === 'string' &&
    !entry[1].includes('\0') &&
    !/[\r\n]/.test(entry[1])
  );
}

function hasHeaders(data: object): boolean {
  if (!('headers' in data) || !Array.isArray(data.headers)) return false;
  for (const header of data.headers) if (!isHeader(header)) return false;
  return true;
}

function hasDestination(data: object): boolean {
  return (
    'page' in data &&
    typeof data.page === 'string' &&
    data.page.length > 0 &&
    'emulator' in data &&
    typeof data.emulator === 'string' &&
    data.emulator.length > 0
  );
}

function hasRequestFields(data: object): boolean {
  return (
    'method' in data &&
    isHttpToken(data.method) &&
    'path' in data &&
    typeof data.path === 'string' &&
    data.path.startsWith('/') &&
    'body' in data &&
    (data.body === null ||
      (data.body instanceof ArrayBuffer && !/^(get|head)$/i.test(data.method)))
  );
}

export function isEmulatorRequest(data: unknown): data is EmulatorRequest {
  return (
    typeof data === 'object' &&
    data !== null &&
    'type' in data &&
    data.type === 'harness-emulator-request' &&
    hasDestination(data) &&
    hasRequestFields(data) &&
    hasHeaders(data)
  );
}

const NO_GATEWAY: EmulatorGateway = {
  dashboardUrl: () => null,
  dispose: () => undefined,
};

export function openEmulatorGateway(
  emulators: () => readonly HarnessEmulator[]
): EmulatorGateway {
  const workers = webServiceWorkers();
  if (workers === null) return NO_GATEWAY;
  const page = crypto.randomUUID();
  const answer = async (request: EmulatorRequest, port: MessagePort) => {
    const emulator = emulators().find((each) => each.id === request.emulator);
    if (emulator === undefined) {
      port.postMessage({ status: 404, headers: [], body: null });
      return;
    }
    try {
      const response = await emulator.fetch(
        `${emulator.origin}${request.path}`,
        {
          method: request.method,
          headers: request.headers.map(([name, value]): [string, string] => [
            name,
            value,
          ]),
          ...(request.body === null ? {} : { body: request.body }),
        }
      );
      const body = await response.arrayBuffer();
      port.postMessage(
        { status: response.status, headers: [...response.headers], body },
        [body]
      );
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      port.postMessage({
        status: 502,
        headers: [['content-type', 'text/plain; charset=utf-8']],
        body: new TextEncoder().encode(text).buffer,
      });
    }
  };
  const onMessage = (event: MessageEvent): void => {
    const port = event.ports[0];
    if (!isEmulatorRequest(event.data) || port === undefined) return;
    if (event.data.page !== page) return;
    void answer(event.data, port);
  };
  workers.addEventListener('message', onMessage);
  void workers.register(WORKER_URL).catch(() => undefined);
  return {
    dashboardUrl: (emulator) =>
      `${PREFIX}/${page}/${encodeURIComponent(emulator)}${HARNESS_EMULATOR_DASHBOARD_PATH}`,
    dispose: () => {
      workers.removeEventListener('message', onMessage);
    },
  };
}
