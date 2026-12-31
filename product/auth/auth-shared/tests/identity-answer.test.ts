import { describe, expect, test } from 'bun:test';
import { ensureAnonAuth } from '@product/auth-shared/ensure-anon-auth-fetch';
import {
  IdentityAnswerError,
  mayAnswerLater,
  readIdentityAnswer,
} from '@product/auth-shared/identity-answer';
import { refreshAuth } from '@product/auth-shared/refresh-auth-fetch';

const GUEST_ID = '11111111-1111-4111-8111-111111111111';

function brokenOff(): Response {
  const body = new ReadableStream({
    start: (controller) => {
      controller.enqueue(new TextEncoder().encode('{"userId":'));
      controller.error(new TypeError('the connection broke off'));
    },
  });
  return new Response(body, { status: 200 });
}

async function failureOf(work: Promise<unknown>): Promise<unknown> {
  return await work.then(
    () => null,
    (error: unknown) => error
  );
}

function askForGuest(answer: () => Response): Promise<unknown> {
  return ensureAnonAuth({
    apiUrl: 'https://api.test/',
    deviceId: 'device-1',
    userId: GUEST_ID,
    fetchFn: async () => answer(),
  });
}

function askForSession(answer: () => Response): Promise<unknown> {
  return refreshAuth({
    apiUrl: 'https://api.test/',
    bearerToken: 'token-1',
    deviceId: 'device-1',
    deviceSnapshot: {},
    fetchFn: async () => answer(),
  });
}

describe('what the server says about who somebody is', () => {
  test('its fields are read', async () => {
    const answer = await readIdentityAnswer(
      'who am I',
      Response.json({ userId: GUEST_ID })
    );
    expect(answer).toEqual({ fields: { userId: GUEST_ID }, problem: null });
  });

  test('a problem is told in the words of the server, or by what came back', async () => {
    const told = await readIdentityAnswer(
      'who am I',
      Response.json({ error: 'try later' }, { status: 503 })
    );
    expect(told).toEqual({ fields: null, problem: 'try later' });
    const page = `<html>${'x'.repeat(5_000)}</html>`;
    const { problem } = await readIdentityAnswer(
      'who am I',
      new Response(page, { status: 502 })
    );
    expect(problem).toContain('who am I got no usable answer (status 502');
    expect(problem?.length ?? 0).toBeLessThan(400);
  });

  test.each([
    ['an empty page', () => new Response('', { status: 502 })],
    ['a page of a proxy', () => new Response('<p>Busy</p>', { status: 504 })],
    ['a bare word', () => Response.json('busy', { status: 500 })],
    ['a full queue', () => Response.json({ error: 'x' }, { status: 429 })],
    ['a slow request', () => Response.json({ error: 'x' }, { status: 408 })],
    ['success without content', () => new Response('', { status: 200 })],
    ['a connection that breaks off', brokenOff],
  ])('%s can be followed by an answer', async (_name, answer) => {
    expect(mayAnswerLater(await failureOf(askForGuest(answer)))).toBe(true);
    expect(mayAnswerLater(await failureOf(askForSession(answer)))).toBe(true);
  });

  test.each([400, 401, 403, 404, 410])(
    'a refusal with %i is final',
    async (status) => {
      const refuse = (): Response => Response.json({ error: 'no' }, { status });
      const guest = await failureOf(askForGuest(refuse));
      expect(guest).toBeInstanceOf(IdentityAnswerError);
      expect(mayAnswerLater(guest)).toBe(false);
      const session = await failureOf(askForSession(refuse));
      expect(session).toBeInstanceOf(IdentityAnswerError);
      expect(mayAnswerLater(session)).toBe(false);
    }
  );

  test('a mistake in the code is no answer, so nobody waits for a better one', () => {
    expect(mayAnswerLater(new Error('a mistake in the code'))).toBe(false);
  });
});
