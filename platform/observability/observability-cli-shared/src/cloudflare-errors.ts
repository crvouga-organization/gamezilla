import type { HttpClient } from '@platform/http-client-shared/types';
import { ATTR } from '@platform/observability-shared/attributes';
import { allowlistedAttributes } from '@platform/observability-shared/redaction';
import type { TimeRange } from '@platform/observability-shared/types';
import type { Fields } from './untrusted-fields';
import { fieldsOf, numberOf, recordsOf, textOf } from './untrusted-fields';

type ReadArgs = {
  readonly http: HttpClient;
  readonly accountId: string;
  readonly token: string;
  readonly service: string;
  readonly range: TimeRange;
  readonly signal: AbortSignal;
};

function telemetryQuery(args: Pick<ReadArgs, 'service' | 'range'>) {
  return {
    queryId: 'runtime-failure-investigation',
    view: 'events',
    timeframe: { from: args.range.startMs, to: args.range.endMs },
    limit: 100,
    parameters: {
      datasets: ['cloudflare-workers'],
      filterCombination: 'and',
      filters: [
        {
          key: '$metadata.service',
          operation: 'eq',
          type: 'string',
          value: args.service,
        },
        {
          kind: 'group',
          filterCombination: 'or',
          filters: [
            { key: '$metadata.error', operation: 'exists', type: 'string' },
            {
              key: '$workers.outcome',
              operation: 'not_in',
              type: 'string',
              value: 'ok,canceled',
            },
            {
              key: 'level',
              operation: 'in',
              type: 'string',
              value: 'warn,error',
            },
          ],
        },
      ],
    },
  };
}

export async function readCloudflareErrors(
  args: ReadArgs
): Promise<{ readonly count: number; readonly records: readonly unknown[] }> {
  const response = await args.http.fetch(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(args.accountId)}/workers/observability/telemetry/query`,
    {
      method: 'POST',
      signal: args.signal,
      headers: {
        Authorization: `Bearer ${args.token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(telemetryQuery(args)),
    }
  );
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(
      `Cloudflare runtime errors unavailable: HTTP ${response.status}`
    );
  }
  const events = eventsOf(fieldsOf(await response.json()));
  if (events === undefined)
    throw new Error('Cloudflare runtime query returned no event result');
  return {
    count: events.count ?? events.list.length,
    records: events.list.map(nativeDiagnostic),
  };
}

function eventsOf(
  payload: Fields | undefined
):
  | { readonly count: number | undefined; readonly list: readonly Fields[] }
  | undefined {
  if (payload === undefined || !payload['success']) return undefined;
  const events = fieldsOf(fieldsOf(payload['result'])?.['events']);
  if (events === undefined) return undefined;
  return {
    count: numberOf(events['count']),
    list: recordsOf(events['events']),
  };
}

const ANY_ID = /\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi;

function loggedProblem(event: Fields): string | undefined {
  const logged = fieldsOf(event['source']) ?? {};
  const said = textOf(logged['msg']);
  if (said === undefined) return undefined;
  const cause = textOf(fieldsOf(logged['error'])?.['message']);
  return [textOf(logged['name']), said, cause]
    .filter((part) => part !== undefined)
    .join(': ')
    .replace(ANY_ID, '[id]');
}

function nativeDiagnostic(event: Fields): unknown {
  const metadata = fieldsOf(event['$metadata']) ?? {};
  const workers = fieldsOf(event['$workers']) ?? {};
  return {
    eventId: textOf(metadata['id']),
    timestampMs: numberOf(event['timestamp']),
    service: textOf(metadata['service']) ?? textOf(workers['scriptName']),
    requestId: textOf(metadata['requestId']),
    build: textOf(fieldsOf(workers['scriptVersion'])?.['id']),
    eventType: textOf(workers['eventType']),
    outcome: textOf(workers['outcome']),
    diagnostic: allowlistedAttributes({
      [ATTR.EXCEPTION_MESSAGE]:
        loggedProblem(event) ??
        textOf(metadata['error']) ??
        textOf(metadata['message']) ??
        textOf(workers['outcome']) ??
        'Runtime failure',
    }),
  };
}
