import { expect, test } from 'bun:test';
import { collectProductionDiagnostics } from '../src/production-diagnostics-io';
import { archiveTraces, attribute, otlpSpan } from './archive-fixture';

const end = '2026-12-07T00:37:15Z';
const now = Date.parse(end);
const base = now - 60_000;
const slowId = 'cd'.repeat(16);
const quickId = 'ef'.repeat(16);

function tap(traceId: string, durationMs: number, target: string) {
  return otlpSpan({
    traceId,
    spanId: '01',
    name: 'interaction.slow',
    startMs: base,
    endMs: base + durationMs,
    attributes: [
      attribute('app.interaction.type', 'click'),
      attribute('app.interaction.target', target),
      attribute('code.function.name', 'drawAvatar'),
      attribute('code.file.path', 'https://private.example/assets/play-a1.js'),
    ],
  });
}

test('slow taps name their script and function without free text', async () => {
  const traces = await archiveTraces(
    [
      tap(slowId, 450, 'component:board'),
      tap(quickId, 90, 'component:board'),
      tap('ab'.repeat(16), 300, 'private label'),
    ],
    now
  );
  const { text } = await collectProductionDiagnostics({
    env: { DIAGNOSTICS_WINDOW_END: end },
    traces,
    now,
    signal: new AbortController().signal,
    fetch: async () => new Response('', { status: 500 }),
  });
  const section = text.split('## Slow-tap trace samples')[1] ?? '';
  const report: unknown = JSON.parse(
    section.split('```json')[1]?.split('```')[0] ?? ''
  );
  expect(report).toMatchObject({
    windows: [
      {
        source: 'interaction.slow',
        found: 2,
        taps: [
          {
            id: slowId,
            spans: [
              {
                durationMs: 450,
                kind: 'click',
                target: 'component:board',
                function: 'drawAvatar',
                script: 'play-a1.js',
              },
            ],
          },
          { id: 'ab'.repeat(16), spans: [{ durationMs: 300 }] },
        ],
      },
      { source: 'interaction.timing', found: 0 },
      { source: 'main_thread.stall', found: 0 },
    ],
  });
  expect(text).not.toContain('private');
});
