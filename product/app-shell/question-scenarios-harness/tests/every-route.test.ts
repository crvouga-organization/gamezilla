import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { createRng } from '@platform/test-runtime-shared/rng';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { GUESTS, MODERATOR } from '@product/command-contents-harness/people';
import { recipeFor } from '@product/product-server-harness/arguments';
import { DOORS } from '@product/product-server-harness/doors';
import {
  openStage,
  PRODUCTION_PARTS,
} from '@product/product-server-harness/stage';
import {
  START_MS,
  startingPoint,
} from '@product/product-server-harness/starting-point';
import { questionsTarget } from '../src/question-target';
import { questionNamed, recipeOf } from '../src/questions';

const NOT_ASKED_HERE: Readonly<Record<string, string>> = {
  'ALL /api/auth/*': 'services/sign-in explores the provider behind it',
  'POST /api/billing/callback/:provider': 'services/subscription explores it',
  'GET /api/health/ready': 'only the monitor of the running product asks',
  'GET /api/pubsub/health': 'only the monitor of the running product asks',
  'POST /api/identity/anon/synthetic':
    'only the monitor of the running product asks',
  'GET /api/tts/audio/:file': 'a file that never changes',
  'GET /api/tts/audio/index.json': 'a file that never changes',
  'POST /api/observability/v1/:signal': 'telemetry, which no app waits for',
  'POST /api/withdraw/mutations':
    'the handler of /api/mutations for one withdrawal: withdrawal.test.ts sends it',
};

async function routesOfTheServer(): Promise<readonly string[]> {
  const point = await startingPoint();
  const session = await virtualTimeRuntime({ startTime: START_MS }).open(
    'every-route'
  );
  try {
    const { server } = await openStage(
      { point, parts: PRODUCTION_PARTS },
      session,
      { database: point.image, rooms: point.rooms, files: point.files }
    );
    return server.service.routes;
  } finally {
    await session.dispose();
  }
}

const atEveryDoor = (): readonly JsonValue[] =>
  [...DOORS].map(([name, { schema }]) => [
    name,
    recipeFor({ name, schema }, createRng(name)),
  ]);

async function askedInOneScenario(): Promise<readonly string[]> {
  const asked = new Set<string>();
  const target = questionsTarget({
    parts: {
      ...PRODUCTION_PARTS,
      request: (request) => {
        asked.add(`${request.method} ${new URL(request.url).pathname}`);
        return request;
      },
    },
  });
  const { failure } = await replayScenario(
    target,
    {
      target: target.id,
      fidelity: 'in-process',
      seed: 1,
      input: { leaver: null, open: [MODERATOR] },
      network: null,
      decisions: null,
      steps: [
        { action: 'ensureProfile', args: [MODERATOR, {}] },
        { action: 'knocks', args: [MODERATOR, [...atEveryDoor()]] },
        { action: 'knocks', args: [GUESTS[0], [...atEveryDoor()]] },
      ],
    },
    null
  );
  expect(failure).toBeNull();
  return [...asked];
}

function isAt(route: string, request: string): boolean {
  const parts = route.split('/').map((part) => {
    if (part === '*') return '.*';
    return part.startsWith(':') ? '[^/]+' : RegExp.escape(part);
  });
  return new RegExp(`^${parts.join('/')}$`).test(request);
}

test('every address of the server is asked by an exploration, or says why not', async () => {
  const [routes, asked] = await Promise.all([
    routesOfTheServer(),
    askedInOneScenario(),
  ]);
  const unasked = routes.filter(
    (route) => !asked.some((request) => isAt(route, request))
  );
  expect(unasked).toEqual(Object.keys(NOT_ASKED_HERE).toSorted());
});

test('the moderator puzzle screen draws a page below the exclusive upper bound', () => {
  const question = questionNamed('chessPuzzlePool');
  const recipe = recipeOf(question, createRng('chessPuzzlePool 0'));
  expect(question.isValid(recipe)).toBe(true);
});
