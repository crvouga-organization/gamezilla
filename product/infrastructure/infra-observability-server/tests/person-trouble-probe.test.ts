import { expect, test } from 'bun:test';
import { personProbeClock } from '@product/infra-observability-server/person-trouble-document';
import {
  plantPersonTrouble,
  readPersonTrouble,
} from '@product/infra-observability-server/person-trouble-probe';
import { memoryStore } from './memory-archive';

const NOW_MS = Date.parse('2026-09-29T02:00:00.000Z');
const EVENING = '6:33 in the evening Mountain time';

test('a planted person is found in the probe archive and nowhere else', async () => {
  const store = memoryStore();
  const at = personProbeClock(EVENING, EVENING, NOW_MS);
  const plant = {
    name: 'Alice',
    place: 'Gilbert, Arizona',
    at,
    nowMs: NOW_MS,
    userId: 'user-alice',
    crashTraceId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    crashSpanId: 'bbbbbbbbbbbbbbbb',
    requestTraceId: 'cccccccccccccccccccccccccccccccc',
    requestSpanId: 'dddddddddddddddd',
  };
  expect(await plantPersonTrouble({ store }, plant)).toBe(true);
  const report = await readPersonTrouble(
    { store },
    {
      name: 'Alice',
      place: 'Gilbert, Arizona',
      at,
      nowMs: NOW_MS,
      userId: 'user-alice',
    }
  );
  expect(report.sawTrouble).toBe(true);
  expect(report.text).toContain('Alice');
  expect(
    store.listed.every((prefix) => prefix.startsWith('telemetry/health-probe/'))
  ).toBe(true);
  const morning = await readPersonTrouble(
    { store },
    {
      name: 'Alice',
      place: 'Gilbert, Arizona',
      at: personProbeClock(
        '9:00 in the morning Mountain time',
        EVENING,
        NOW_MS
      ),
      nowMs: NOW_MS,
      userId: 'user-alice',
    }
  );
  expect(morning.sawTrouble).toBe(false);
});
