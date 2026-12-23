import type { Timers } from '@pkgs/clock-shared-ts/types';
import { createDeadlineFetch } from '@pkgs/http-client-shared-ts/deadline-fetch';
import type { HttpClient } from '@pkgs/http-client-shared-ts/types';
import {
  pushFrameEvidence,
  syncRequestEvidence,
  syncResponseEvidence,
} from './browser-sync-evidence';

export type NetworkEvents = {
  addEventListener(type: string, listener: (event: unknown) => void): unknown;
};

export type CdpSession = {
  cdp(method: string, params?: Record<string, unknown>): Promise<unknown>;
};

function strProp(obj: object, key: string): string | undefined {
  const value: unknown = Reflect.get(obj, key);
  return typeof value === 'string' ? value : undefined;
}

function numProp(obj: object, key: string): number | undefined {
  const value: unknown = Reflect.get(obj, key);
  return typeof value === 'number' ? value : undefined;
}

function objProp(obj: object, key: string): object | null {
  const value: unknown = Reflect.get(obj, key);
  return typeof value === 'object' && value !== null ? value : null;
}

function onNetwork(
  view: NetworkEvents,
  type: `Network.${string}`,
  listener: (data: object) => void
): void {
  view.addEventListener(type, (event: unknown) => {
    if (typeof event !== 'object' || event === null) return;
    const data = objProp(event, 'data');
    if (data !== null) listener(data);
  });
}

type EvidenceRecorder = (entry: unknown) => void;

function socketLifecycleEvidence(
  view: NetworkEvents,
  record: EvidenceRecorder
): void {
  onNetwork(view, 'Network.webSocketCreated', (data) => {
    const rawUrl = strProp(data, 'url');
    if (rawUrl === undefined) return;
    const url = new URL(rawUrl);
    record({
      event: 'socket',
      id: strProp(data, 'requestId'),
      url: `${url.origin}${url.pathname}`,
    });
  });
  onNetwork(view, 'Network.webSocketClosed', (data) => {
    record({ event: 'socket-closed', id: strProp(data, 'requestId') });
  });
}

function socketEvidence(view: NetworkEvents, record: EvidenceRecorder): void {
  socketLifecycleEvidence(view, record);
  onNetwork(view, 'Network.webSocketFrameReceived', (data) => {
    const response = objProp(data, 'response');
    if (response === null || numProp(response, 'opcode') !== 1) return;
    const payloadData = strProp(response, 'payloadData');
    if (payloadData === undefined) return;
    const push = pushFrameEvidence(payloadData);
    if (push !== undefined)
      record({ event: 'push', id: strProp(data, 'requestId'), ...push });
  });
  onNetwork(view, 'Network.webSocketHandshakeResponseReceived', (data) => {
    const response = objProp(data, 'response');
    if (response === null) return;
    record({
      event: 'socket-response',
      id: strProp(data, 'requestId'),
      status: numProp(response, 'status'),
    });
  });
  onNetwork(view, 'Network.webSocketFrameError', (data) => {
    const errorMessage = strProp(data, 'errorMessage');
    if (errorMessage === undefined) return;
    record({
      event: 'socket-error',
      id: strProp(data, 'requestId'),
      error: errorMessage.replace(/\w+:\/\/\S+/g, '[url]'),
    });
  });
}

function requestEvidence(
  view: NetworkEvents,
  record: EvidenceRecorder,
  requests: Map<string, string>
): void {
  onNetwork(view, 'Network.requestWillBeSent', (data) => {
    const requestId = strProp(data, 'requestId');
    const request = objProp(data, 'request');
    const rawUrl = request === null ? undefined : strProp(request, 'url');
    if (requestId === undefined || request === null || rawUrl === undefined)
      return;
    const url = new URL(rawUrl);
    if (!url.pathname.startsWith('/api/')) return;
    const path = `${url.origin}${url.pathname}`;
    requests.set(requestId, path);
    record({
      event: 'request',
      id: requestId,
      url: path,
      names: syncRequestEvidence(path, strProp(request, 'postData')),
    });
  });
}

function responseEvidence(
  view: NetworkEvents,
  record: EvidenceRecorder,
  requests: Map<string, string>
): void {
  onNetwork(view, 'Network.responseReceived', (data) => {
    const requestId = strProp(data, 'requestId');
    const response = objProp(data, 'response');
    if (
      requestId === undefined ||
      response === null ||
      !requests.has(requestId)
    )
      return;
    const fromSw: unknown = Reflect.get(response, 'fromServiceWorker');
    const timing: unknown = Reflect.get(response, 'timing');
    record({
      event: 'response',
      id: requestId,
      status: numProp(response, 'status'),
      protocol: strProp(response, 'protocol'),
      peer: strProp(response, 'remoteIPAddress'),
      serviceWorker: typeof fromSw === 'boolean' ? fromSw : undefined,
      timing,
    });
  });
}

function completionEvidence(
  view: NetworkEvents,
  record: EvidenceRecorder,
  requests: Map<string, string>
): void {
  onNetwork(view, 'Network.loadingFailed', (data) => {
    const requestId = strProp(data, 'requestId');
    if (requestId === undefined || !requests.has(requestId)) return;
    const canceled: unknown = Reflect.get(data, 'canceled');
    record({
      event: 'failed',
      id: requestId,
      error: strProp(data, 'errorText'),
      blocked: strProp(data, 'blockedReason'),
      canceled: typeof canceled === 'boolean' ? canceled : undefined,
    });
    requests.delete(requestId);
  });
  onNetwork(view, 'Network.loadingFinished', (data) => {
    const requestId = strProp(data, 'requestId');
    if (requestId !== undefined) requests.delete(requestId);
  });
}

export function browserNetworkEvidence(view: NetworkEvents): string[] {
  const lines: string[] = [];
  const requests = new Map<string, string>();
  const record: EvidenceRecorder = (entry) => {
    lines.push(JSON.stringify(entry));
    if (lines.length > 200) lines.shift();
  };
  socketEvidence(view, record);
  requestEvidence(view, record, requests);
  responseEvidence(view, record, requests);
  completionEvidence(view, record, requests);
  return lines;
}

type SyncRecordLine = { event: string; id: string; url?: string };

function isSyncRecordLine(value: unknown): value is SyncRecordLine {
  return (
    typeof value === 'object' &&
    value !== null &&
    'event' in value &&
    typeof value.event === 'string' &&
    'id' in value &&
    typeof value.id === 'string' &&
    (!('url' in value) ||
      value.url === undefined ||
      typeof value.url === 'string')
  );
}

function isResponseBody(
  value: unknown
): value is { body: string; base64Encoded?: boolean } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'body' in value &&
    typeof value.body === 'string'
  );
}

function syncResponseTarget(
  line: string
): (SyncRecordLine & { url: string }) | null {
  const parsed: unknown = JSON.parse(line);
  if (!isSyncRecordLine(parsed) || parsed.url === undefined) return null;
  if (parsed.event !== 'request' || !/\/(query|mutations)$/.test(parsed.url))
    return null;
  return { ...parsed, url: parsed.url };
}

async function syncResponseSummary(
  view: CdpSession,
  target: SyncRecordLine & { url: string }
): Promise<string> {
  const response: unknown = await view.cdp('Network.getResponseBody', {
    requestId: target.id,
  });
  if (!isResponseBody(response))
    throw new TypeError('Network.getResponseBody returned no body');
  const body = response.base64Encoded
    ? Buffer.from(response.body, 'base64').toString('utf8')
    : response.body;
  return JSON.stringify({
    event: 'sync-response',
    id: target.id,
    summary: syncResponseEvidence(target.url, body),
  });
}

export async function readSyncResponseEvidence(
  view: CdpSession,
  lines: readonly string[]
): Promise<string[]> {
  const summaries: string[] = [];
  for (const line of [...lines]) {
    const target = syncResponseTarget(line);
    if (target === null) continue;
    try {
      summaries.push(await syncResponseSummary(view, target));
    } catch (error) {
      summaries.push(
        JSON.stringify({
          event: 'sync-response-unavailable',
          id: target.id,
          error: String(error),
        })
      );
    }
  }
  return summaries;
}

export async function nativeHealthEvidence(
  http: HttpClient,
  url: string,
  timers: Timers
): Promise<string> {
  const request = createDeadlineFetch({
    fetch: (input, init) => http.fetch(input, init),
    timers,
    timeoutMs: 5000,
  });
  try {
    const response = await request(url);
    return JSON.stringify({
      status: response.status,
      body: await response.text(),
    });
  } catch (error) {
    return JSON.stringify({ error: String(error) });
  }
}
