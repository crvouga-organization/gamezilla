import { expect, test } from 'bun:test';
import { ATTR } from '@platform/observability-shared/attributes';
import {
  IndexedTraceStore,
  wholeLoad,
} from '@platform/observability-shared/indexed';
import type { NarrateSpan } from '@platform/observability-shared/narrate';
import { createObservabilityMcpTools } from '../src/observability-mcp';

function span(
  traceId: string,
  user: string,
  status: NarrateSpan['status']
): NarrateSpan {
  return {
    traceId,
    spanId: traceId + '-root',
    name: 'purchase',
    startTimeMs: 110,
    durationMs: 20,
    status,
    attributes: {
      [ATTR.USER_ID]: user,
      [ATTR.APP_TEST_ID]: 'purchase-flow',
      [ATTR.SESSION_ID]: user + '-session',
      [ATTR.APP_DEVICE_ID]: user + '-device',
    },
  };
}

const store = new IndexedTraceStore('fixture', async () =>
  wholeLoad([
    span('failed-trace', 'alice', 'error'),
    span('healthy-trace', 'bob', 'ok'),
  ])
);
const tools = createObservabilityMcpTools(store);
const range = { startMs: 100, endMs: 200 };

test('activity lookups isolate the requested user, device and session', async () => {
  const results = await Promise.all([
    tools.find_user_activity({ ...range, userId: 'alice' }),
    tools.find_device_activity({ ...range, deviceId: 'alice-device' }),
    tools.find_session_activity({ ...range, sessionId: 'alice-session' }),
  ]);
  for (const answer of results) {
    expect(answer.content[0].text).toContain('failed-trace');
    expect(answer.content[0].text).not.toContain('healthy-trace');
  }
});

test('failure lists exclude passing traces from the same test', async () => {
  const byTest = await tools.find_failing_test_trace({
    testId: 'purchase-flow',
  });
  const recent = await tools.recent_activity({ ...range, errorsOnly: true });
  for (const answer of [byTest, recent]) {
    expect(answer.content[0].text).toContain('failed-trace');
    expect(answer.content[0].text).not.toContain('healthy-trace');
  }
});

test('narration links to the failed span and distinguishes missing traces', async () => {
  const answer = await tools.narrate_trace({ traceId: 'failed-trace' });
  expect(answer.content[0].text).toContain('failed-trace-root');
  const missing = await tools.get_trace({ traceId: 'missing' });
  expect(missing.isError).toBe(true);
  expect(missing.content[0].text).toContain('No trace missing');
});
