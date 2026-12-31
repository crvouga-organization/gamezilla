import { present } from '@platform/assert-shared/present';
import { serializeFormula } from '@platform/matchmaking-shared/formula-wire';
import type { Matchmaking } from '@platform/matchmaking-shared/matchmaking';
import type { JoinInput, JoinResult } from '@platform/matchmaking-shared/types';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { MiddlewareHandler } from 'hono';
import { noteBegin } from './matchmaking-ledger';
import type { MatchmakingWorld } from './matchmaking-world';
import { finishAct } from './matchmaking-world';
import { isJoinResult } from './result-guards';

const AUTH_HEADER = 'x-test-user';

const requireAuth: MiddlewareHandler = async (c, next) => {
  if (c.req.header(AUTH_HEADER) === undefined) {
    return c.json({ error: 'unauthorized' }, 401);
  }
  return await next();
};

function appFor({ apps }: MatchmakingWorld, server: Matchmaking) {
  const cached = apps.get(server);
  if (cached !== undefined) return cached;
  const app = server.app({
    requireAuth,
    ownerId: (c) => present(c.req.header(AUTH_HEADER), 'the owner of a wait'),
  });
  apps.set(server, app);
  return app;
}

export async function waitOverHttp(
  world: MatchmakingWorld,
  server: Matchmaking,
  input: JoinInput
): Promise<JoinResult> {
  const { ownerId, formulas, ...body } = input;
  const since = world.ports.clock.now();
  const response = await appFor(world, server).request('/join', {
    method: 'POST',
    headers: { [AUTH_HEADER]: ownerId, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, formulas: formulas.map(serializeFormula) }),
  });
  const answer: unknown = await response.json();
  world.last.http = { status: response.status, body: answer };
  if (!isJoinResult(answer)) throw new Error('unexpected HTTP join result');
  noteBegin(world.ledger, input.requestId, answer, since);
  return answer;
}

export const httpStatus = defineAction({
  name: 'httpStatus',
  pool: false,
  act: async (
    world: MatchmakingWorld,
    person: string,
    participantId: string
  ) => {
    const response = await appFor(world, world.mm).request(
      `/status/${participantId}`,
      {
        headers: { [AUTH_HEADER]: person },
      }
    );
    world.last.http = { status: response.status, body: await response.json() };
    await finishAct(world);
  },
});

export function lastHttp(s: MatchmakingWorld) {
  return s.last.http;
}
