// @io-wall-ok network
import { expect, test } from 'bun:test';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { startObservabilityStack } from './start-observability-stack';

const TRACE_ID = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

test('the native collector stores traces, logs, and metrics as OTLP JSON', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'gz-obs-'));
  const stack = await startObservabilityStack({
    instanceId: 'obs-test',
    dataDir,
  });
  const tracesUrl = `${stack.endpoint}/v1/traces`;
  try {
    expect(stack.endpoint).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect((await post(tracesUrl, traceDocument())).status).toBe(200);
    expect(
      (await post(`${stack.endpoint}/v1/logs`, { resourceLogs: [] })).status
    ).toBe(200);
    expect(
      (await post(`${stack.endpoint}/v1/metrics`, { resourceMetrics: [] }))
        .status
    ).toBe(200);
    expect((await post(tracesUrl, {})).status).toBe(400);
    const protobuf = await fetch(tracesUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-protobuf' },
      body: 'nope',
    });
    expect(protobuf.status).toBe(415);
    const spans = await readFile(join(dataDir, 'spans.ndjson'), 'utf8');
    expect(spans).toContain('"name":"interaction.timing"');
    expect(spans).toContain(TRACE_ID);
    expect(await readFile(join(dataDir, 'logs.ndjson'), 'utf8')).toContain(
      '"resourceLogs":[]'
    );
    expect(await readFile(join(dataDir, 'metrics.ndjson'), 'utf8')).toContain(
      '"resourceMetrics":[]'
    );
    // regression: local-traces-undiscoverable-after-stack-exit
    const archived = JSON.parse(
      await readFile(join(dataDir, 'trace-source.json'), 'utf8')
    );
    expect(archived).toMatchObject({
      observabilityTraceDir: dataDir,
      instanceId: 'obs-test',
    });
  } finally {
    await stack.stop();
    removeTree(dataDir, { whenLocked: 'leave' });
  }
});

function traceDocument(): unknown {
  return {
    resourceSpans: [
      {
        scopeSpans: [
          {
            spans: [
              {
                traceId: TRACE_ID,
                spanId: 'bbbbbbbbbbbbbbbb',
                name: 'interaction.timing',
                startTimeUnixNano: '1700000000000000000',
                endTimeUnixNano: '1700000000180000000',
              },
            ],
          },
        ],
      },
    ],
  };
}

function post(url: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}
