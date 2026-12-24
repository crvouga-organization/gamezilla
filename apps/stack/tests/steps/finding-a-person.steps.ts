// @io-wall-ok clock timers random

import { expect } from 'bun:test';
import type { PersonPlant } from '@product/infra-observability-server/person-trouble-document';
import { personProbeClock } from '@product/infra-observability-server/person-trouble-document';
import type {
  PersonProbeArchive,
  PersonRead,
  PersonReadResult,
} from '@product/infra-observability-server/person-trouble-probe';
import {
  plantPersonTrouble,
  readPersonTrouble,
} from '@product/infra-observability-server/person-trouble-probe';
import { wallClock } from '@platform/clock-shared/wall';
import { PROBE_ENVIRONMENT } from '@platform/observability-shared/deployment-environment';
import { eventually, Given, Then, When } from './define';
import type { LiveWorld } from './live-world';
import { traceArchive } from './trace-archive';
import { wallWait } from './wall-wait';

const TOKEN_WARMUP_MS = 3 * 60 * 1000;
const RETRY_MS = 10_000;
const PLANT = 'person-plant';
const REFERENCE_CLOCK = 'person-reference-clock';
const QUESTION = 'person-question';

type Question = {
  readonly at: string;
  readonly name: string;
  readonly place: string;
};

function probeArchive(w: LiveWorld): PersonProbeArchive {
  return { store: traceArchive(w.http, PROBE_ENVIRONMENT).store };
}

function hex(bytes: number): string {
  return crypto.randomUUID().replace(/-/g, '').slice(0, bytes);
}

Given(
  '{string} ran into trouble in {string} at {string}',
  async (w, name: string, place: string, at: string) => {
    const nowMs = wallClock.now();
    const plant: PersonPlant = {
      name,
      place,
      at: personProbeClock(at, at, nowMs),
      nowMs,
      userId: crypto.randomUUID(),
      crashTraceId: hex(32),
      crashSpanId: hex(16),
      requestTraceId: hex(32),
      requestSpanId: hex(16),
    };
    const accepted = await plantPersonTrouble(probeArchive(w), plant);
    expect(accepted, 'the trail did not accept what happened').toBe(true);
    w.memo.set(PLANT, plant);
    w.memo.set(REFERENCE_CLOCK, at);
  }
);

When(
  'the team follows the trail for {string} in {string} at {string}',
  (w, name: string, place: string, at: string) => {
    const question: Question = { name, place, at };
    w.memo.set(QUESTION, question);
  }
);

Then('the team sees what went wrong for {string}', async (w, name: string) => {
  const report = await untilSeen(w, readFor(w, questionOf(w)));
  expect(report?.sawTrouble, `nothing came back for ${name}`).toBe(true);
  expect(report?.text).toContain(name);
});

Then(
  'the team is told nothing happened for {string} at that time',
  async (w, name: string) => {
    const plant = plantOf(w);
    const visible = await untilSeen(w, {
      name: plant.name,
      place: plant.place,
      at: plant.at,
      nowMs: plant.nowMs,
      userId: plant.userId,
    });
    expect(visible?.sawTrouble, 'the evening trail was not readable yet').toBe(
      true
    );
    const report = await readPersonTrouble(
      probeArchive(w),
      readFor(w, questionOf(w))
    );
    expect(report.sawTrouble).toBe(false);
    expect(report.text).toContain(`Nothing happened for ${name} at that time.`);
  }
);

function plantOf(w: LiveWorld): PersonPlant {
  const value = w.memo.get(PLANT);
  if (!isPlant(value)) throw new Error('nobody has run into trouble yet');
  return value;
}

function questionOf(w: LiveWorld): Question {
  const value = w.memo.get(QUESTION);
  if (!isQuestion(value))
    throw new Error('the team has not followed the trail yet');
  return value;
}

function readFor(w: LiveWorld, question: Question): PersonRead {
  const plant = plantOf(w);
  const referenceAt = w.memo.get(REFERENCE_CLOCK);
  if (typeof referenceAt !== 'string')
    throw new Error('the reference clock is missing');
  return {
    name: question.name,
    place: question.place,
    at: personProbeClock(question.at, referenceAt, plant.nowMs),
    nowMs: plant.nowMs,
    userId: plant.userId,
  };
}

async function untilSeen(
  w: LiveWorld,
  question: PersonRead
): Promise<PersonReadResult | undefined> {
  let found: PersonReadResult | undefined;
  const visible = await eventually(
    async () => {
      const report = await readPersonTrouble(probeArchive(w), question);
      if (!report.sawTrouble) return false;
      found = report;
      return true;
    },
    { maxWaitMs: TOKEN_WARMUP_MS, retryMs: RETRY_MS, ...wallWait }
  );
  return visible ? found : undefined;
}

function isPlant(value: unknown): value is PersonPlant {
  if (value === null || typeof value !== 'object') return false;
  return (
    typeof Reflect.get(value, 'userId') === 'string' &&
    typeof Reflect.get(value, 'nowMs') === 'number' &&
    typeof Reflect.get(value, 'at') === 'string'
  );
}

function isQuestion(value: unknown): value is Question {
  if (value === null || typeof value !== 'object') return false;
  return (
    typeof Reflect.get(value, 'name') === 'string' &&
    typeof Reflect.get(value, 'place') === 'string' &&
    typeof Reflect.get(value, 'at') === 'string'
  );
}
